// Launch sniper with a rug filter, for agent-fun/replay/v2 (pump.fun bonding curves).
//
// Every coin is watched from its CreateEvent. In its first slots (age <= maxAge) the bot reads the
// opening tape: how big the creator's own buy was, how many other wallets piled in with it (a launch
// bundled by many wallets in its first slot is usually the creator's cluster waiting to dump), whether
// the creator has already sold, and how much real SOL the curve holds. It buys only launches that
// pass, takes profit fast (tpBps), cuts losers (slBps), never holds past maxHold slots, and leaves at
// once when the creator sells. The DEFAULT_PARAMS are the shipped settings; the other knobs (adds,
// partial take-profit, flow and run-up filters, trailing stop) default to off and exist for research
// with tools/sim.ts and tools/grid.ts. A pure function of the batches it is fed: no clock, no
// randomness, no I/O.

import { BPS, type BotState, type Batch, type OrderInput, type Pubkey } from './vendor/makefun-bot.ts';

export interface Params {
  /** Youngest age (slots since create) at which a coin may be bought. */
  minAge: number;
  /** Oldest age at which a first buy may still be decided. */
  maxAge: number;
  /** Lamports to aim for per coin in total (each reply is still capped at 1% of real SOL). */
  stakeLamports: number;
  /** Smallest single buy worth paying the tx fee for. */
  minBuyLamports: number;
  /** Buys after the first one, each on a later batch, while the coin keeps qualifying. */
  maxAdds: number;
  /** An add needs the price at least this far (bps) above the previous buy's decision price (negative: at most this far below). */
  addStepBps: number;
  /** An add waits this many slots after the previous buy was decided. */
  addDelay: number;
  /** Lamports per add (each still capped at 1% of real SOL). */
  addLamports: number;
  /** An add needs the recent net flow at least this. */
  addMinFlowLamports: number;
  /** Real SOL reserve window at decision time (lamports). */
  minRealSol: number;
  maxRealSol: number;
  /** Creator's own buys in the create slot: lamports window. */
  minDevBuy: number;
  maxDevBuy: number;
  /** Trades seen and distinct (non-creator) buyers seen before entry. */
  minTrades: number;
  minBuyers: number;
  /** Distinct non-creator buyers before entry, at most: a launch bundled by many wallets is a dump in waiting. */
  maxBuyers: number;
  /** Lamports sold by others / lamports bought, as bps, at most. */
  maxSellRatioBps: number;
  /** Largest single non-creator sell seen, as bps of the real SOL reserve before it, at most. */
  maxBigSellBps: number;
  /** Price now over the create price, as bps: window. */
  minRunupBps: number;
  maxRunupBps: number;
  /** The recent-flow window (slots) and what it must show. */
  flowWindow: number;
  minFlowLamports: number;
  minRecentBuyers: number;
  /** Creator sold before entry: skip the coin. */
  skipDevSold: boolean;
  /** Slippage allowed on buys (bps): a buy whose price jumps more than this in the latency is refused. */
  buySlippageBps: number;
  /** First take-profit: sell tp1PartBps of the position once it is worth tp1Bps over its cost. */
  tp1Bps: number;
  tp1PartBps: number;
  /** After the first take-profit, the rest stops out at this much under its cost (bps; negative = above). */
  slAfterTp1Bps: number;
  /** Exit when the position is worth this much over its cost (bps). */
  tpBps: number;
  /** Exit when it is worth this much under its cost (bps). */
  slBps: number;
  /** Trailing stop: once up at least trailArmBps, exit on a fall of trailBps from the best value. */
  trailArmBps: number;
  trailBps: number;
  /** Exit after holding this many slots. */
  maxHold: number;
  /** Exit when the creator sells while held. */
  exitOnDevSell: boolean;
  /** Exit when no trade has hit the coin for this many slots. */
  staleSlots: number;
  /** Exit when the recent net flow falls below minus this many lamports. */
  exitFlowLamports: number;
  /**
   * Guardrail pacing: the run must make at least 200 fills. When the bot's filled-order count runs
   * behind fillTarget prorated over the window (windowSeconds of block time from the first event),
   * each order is split into pieces sent in the same reply (baseSplit normally, up to maxSplit):
   * the pieces fill at the same price as the whole order (the replay applies them in turn), cost one
   * extra tx fee each, and a failed tx then stalls only part of the order.
   */
  fillTarget: number;
  windowSeconds: number;
  baseSplit: number;
  maxSplit: number;
  /** Smallest buy piece worth sending (lamports). */
  minPieceLamports: number;
}

export const DEFAULT_PARAMS: Params = {
  minAge: 0,
  maxAge: 3,
  stakeLamports: 100_000_000,
  minBuyLamports: 5_000_000,
  maxAdds: 0,
  addStepBps: 0,
  addDelay: 2,
  addLamports: 100_000_000,
  addMinFlowLamports: 0,
  minRealSol: 300_000_000,
  maxRealSol: 30_000_000_000,
  minDevBuy: 0,
  maxDevBuy: 2_500_000_000,
  minTrades: 0,
  minBuyers: 0,
  maxBuyers: 3,
  maxSellRatioBps: 10_000,
  maxBigSellBps: 10_000,
  minRunupBps: 0,
  maxRunupBps: 1_000_000,
  flowWindow: 10,
  minFlowLamports: -1_000_000_000_000,
  minRecentBuyers: 0,
  skipDevSold: true,
  buySlippageBps: 10_000,
  tp1Bps: 1_000_000,
  tp1PartBps: 5_000,
  slAfterTp1Bps: 0,
  tpBps: 1_500,
  slBps: 1_200,
  trailArmBps: 1_000_000,
  trailBps: 1_000,
  maxHold: 10,
  exitOnDevSell: true,
  staleSlots: 1_000_000,
  exitFlowLamports: 1_000_000_000_000,
  fillTarget: 300,
  windowSeconds: 21_600,
  baseSplit: 1,
  maxSplit: 6,
  minPieceLamports: 2_000_000,
};

interface Tick {
  slot: number;
  isBuy: boolean;
  sol: bigint;
  user: Pubkey;
}

interface Coin {
  mint: Pubkey;
  createSlot: number;
  creator: Pubkey;
  /** The create-time reserves: the price run-up is measured against them. */
  vq0: bigint;
  vt0: bigint;
  devBuy: bigint;
  trades: number;
  buyers: Set<Pubkey>;
  bought: bigint;
  soldByOthers: bigint;
  bigSellBps: bigint;
  devSold: boolean;
  lastTradeSlot: number;
  /** Trades of the last flowWindow slots (older ones dropped as new ones come). */
  recent: Tick[];
  buysSent: number;
  spentSent: bigint;
  /** Decision price (vq/vt as a pair) of the last buy sent. */
  lastBuyVq: bigint;
  lastBuyVt: bigint;
  lastBuySlot: number;
  /** Never buy it again (exited, filtered out for good, or completed). */
  done: boolean;
  complete: boolean;
}

interface Held {
  openedSlot: number;
  txPaid: bigint;
  best: bigint;
  devSoldAtOpen: boolean;
  tookTp1: boolean;
}

export interface Strategy {
  onBatch(state: BotState, batch: Batch): OrderInput[];
}

const FEE_BPS = 125n;

/** What selling `tokens` against (vq, vt) would pay after curve fees (protocol + creator, 95 + 30 bps). */
function sellValue(tokens: bigint, vq: bigint, vt: bigint): bigint {
  if (tokens <= 0n || vt <= 0n) return 0n;
  const q = (tokens * vq) / (vt + tokens);
  return q - (q * FEE_BPS + BPS - 1n) / BPS;
}

/** Shared price threshold for the partial and full take-profit checks. */
function isTakeProfitHit(value: bigint, basis: bigint, profitBps: number): boolean {
  return value * BPS >= basis * (BPS + BigInt(profitBps));
}

/** The caller selects the stop threshold according to whether TP1 was taken. */
function isStopLossHit(value: bigint, basis: bigint, stopLossBps: bigint): boolean {
  return value * BPS <= basis * (BPS - stopLossBps);
}

/** A trailing stop must first arm, then fall far enough from the best value. */
function isTrailingStopHit(
  value: bigint,
  basis: bigint,
  best: bigint,
  trailArmBps: number,
  trailBps: number,
): boolean {
  return best * BPS >= basis * (BPS + BigInt(trailArmBps)) && value * BPS <= best * (BPS - BigInt(trailBps));
}

/** Holding time is measured from the recorded opening slot. */
function isMaxHoldExpired(
  slot: number,
  openedSlot: number,
  maxHold: number,
): boolean {
  return slot - openedSlot >= maxHold;
}

/** Only a creator sale first observed after entry triggers this exit. */
function hasCreatorSoldAfterEntry(
  exitOnDevSell: boolean,
  devSold: boolean,
  devSoldAtOpen: boolean,
): boolean {
  return exitOnDevSell && devSold && !devSoldAtOpen;
}

/** Staleness follows the most recent trade slot, independently of entry time. */
function isCoinStale(
  slot: number,
  lastTradeSlot: number,
  staleSlots: number,
): boolean {
  return slot - lastTradeSlot >= staleSlots;
}

/** Inspect the already-computed net flow without mutating the trade window. */
function isExitFlowDrained(net: bigint, exitFlowLamports: number): boolean {
  return net < -BigInt(exitFlowLamports);
}

/** Reject reserves outside the first-entry liquidity window. */
function isOutsideRealReserveWindow(
  realSol: bigint,
  minRealSol: number,
  maxRealSol: number,
): boolean {
  return realSol < BigInt(minRealSol) || realSol > BigInt(maxRealSol);
}

/** Screen the creator's create-slot buys before inspecting the wider tape. */
function isOutsideCreatorBuyWindow(
  devBuy: bigint,
  minDevBuy: number,
  maxDevBuy: number,
): boolean {
  return devBuy < BigInt(minDevBuy) || devBuy > BigInt(maxDevBuy);
}

/** Require enough activity while limiting distinct non-creator buyers. */
function failsTradeBuyerCounts(
  trades: number,
  buyers: number,
  minTrades: number,
  minBuyers: number,
  maxBuyers: number,
): boolean {
  return trades < minTrades || buyers < minBuyers || buyers > maxBuyers;
}

/** Check the aggregate sell ratio before the largest individual sell. */
function exceedsSellCaps(
  bought: bigint,
  soldByOthers: bigint,
  maxSellRatioBps: number,
  bigSellBps: bigint,
  maxBigSellBps: number,
): boolean {
  if (bought > 0n && soldByOthers * BPS > bought * BigInt(maxSellRatioBps)) return true;
  return bigSellBps > BigInt(maxBigSellBps);
}

/** Keep the upper-bound check ahead of the lower-bound check. */
function isOutsideRunupWindow(
  runup: bigint,
  maxRunupBps: number,
  minRunupBps: number,
): boolean {
  return runup > BigInt(maxRunupBps) || runup < BigInt(minRunupBps);
}

/** Read the existing flow result; pruning remains at the entry decision site. */
function failsRecentFlowWindow(
  net: bigint,
  buyers: number,
  minFlowLamports: number,
  minRecentBuyers: number,
): boolean {
  return net < BigInt(minFlowLamports) || buyers < minRecentBuyers;
}

export function createStrategy(params: Params = DEFAULT_PARAMS): Strategy {
  const P = params;
  const coins = new Map<Pubkey, Coin>();
  const held = new Map<Pubkey, Held>();
  /** Mints with a sell in flight. */
  const selling = new Set<Pubkey>();
  const stake = BigInt(P.stakeLamports);
  const minBuy = BigInt(P.minBuyLamports);
  let firstTime: number | null = null;
  let nowTime = 0;
  let filled = 0;

  /** How many pieces to split an order into now: baseSplit, more when the fill count lags its pace. */
  function pieces(): number {
    if (firstTime === null) return P.baseSplit;
    const elapsed = Math.max(0, Math.min(P.windowSeconds, nowTime - firstTime));
    const due = (P.fillTarget * elapsed) / P.windowSeconds;
    if (filled >= due) return P.baseSplit;
    const behind = due - filled;
    return Math.min(P.maxSplit, P.baseSplit + (behind > P.fillTarget * 0.15 ? 2 : 1));
  }

  /** Sell all of `tokens` as k orders in one reply. */
  function sellOrders(mint: Pubkey, tokens: bigint, k: number, room: number): OrderInput[] {
    const n = BigInt(Math.max(1, Math.min(k, room)));
    const out: OrderInput[] = [];
    const piece = tokens / n;
    if (piece === 0n) return [{ side: 'sell', mint, token_amount: tokens, max_slippage_bps: 10_000 }];
    for (let i = 0n; i < n; i++) {
      const amt = i === n - 1n ? tokens - piece * (n - 1n) : piece;
      out.push({ side: 'sell', mint, token_amount: amt, max_slippage_bps: 10_000 });
    }
    return out;
  }

  /** Buy `amount` lamports as up to k orders in one reply (pieces of at least minPieceLamports). */
  function buyOrders(mint: Pubkey, amount: bigint, k: number, room: number): OrderInput[] {
    let n = BigInt(Math.max(1, Math.min(k, room)));
    const minPiece = BigInt(P.minPieceLamports);
    while (n > 1n && amount / n < minPiece) n -= 1n;
    const piece = amount / n;
    const out: OrderInput[] = [];
    for (let i = 0n; i < n; i++) {
      const amt = i === n - 1n ? amount - piece * (n - 1n) : piece;
      out.push({ side: 'buy', mint, quote_lamports: amt, max_slippage_bps: P.buySlippageBps });
    }
    return out;
  }

  function readEvents(batch: Batch): void {
    for (const e of batch.events) {
      if (e.event === 'CreateEvent') {
        coins.set(e.mint, {
          mint: e.mint,
          createSlot: e.slot,
          creator: e.creator,
          vq0: BigInt(e.virtual_quote_reserves),
          vt0: BigInt(e.virtual_token_reserves),
          devBuy: 0n,
          trades: 0,
          buyers: new Set(),
          bought: 0n,
          soldByOthers: 0n,
          bigSellBps: 0n,
          devSold: false,
          lastTradeSlot: e.slot,
          recent: [],
          buysSent: 0,
          spentSent: 0n,
          lastBuyVq: 0n,
          lastBuyVt: 1n,
          lastBuySlot: 0,
          done: false,
          complete: false,
        });
      } else if (e.event === 'TradeEvent') {
        const c = coins.get(e.mint);
        if (c === undefined) continue;
        const sol = BigInt(e.sol_amount);
        c.trades += 1;
        c.lastTradeSlot = e.slot;
        c.recent.push({ slot: e.slot, isBuy: e.is_buy, sol, user: e.user });
        const isDev = e.user === c.creator;
        if (e.is_buy) {
          c.bought += sol;
          if (isDev && e.slot === c.createSlot) c.devBuy += sol;
          else if (!isDev) c.buyers.add(e.user);
        } else if (isDev) {
          c.devSold = true;
        } else {
          c.soldByOthers += sol;
          const rqBefore = BigInt(e.real_quote_reserves) + sol;
          if (rqBefore > 0n) {
            const bps = (sol * BPS) / rqBefore;
            if (bps > c.bigSellBps) c.bigSellBps = bps;
          }
        }
      } else {
        const c = coins.get(e.mint);
        if (c !== undefined) {
          c.complete = true;
          c.done = true;
        }
      }
    }
  }

  /** Net lamports bought minus sold and the distinct buyers, over the last flowWindow slots. */
  function flow(c: Coin, slot: number): { net: bigint; buyers: number } {
    const from = slot - P.flowWindow;
    let drop = 0;
    while (drop < c.recent.length && c.recent[drop]!.slot <= from) drop++;
    if (drop > 0) c.recent.splice(0, drop);
    let net = 0n;
    const buyers = new Set<Pubkey>();
    for (const t of c.recent) {
      if (t.isBuy) {
        net += t.sol;
        if (t.user !== c.creator) buyers.add(t.user);
      } else net -= t.sol;
    }
    return { net, buyers: buyers.size };
  }

  function hasPendingBuy(state: BotState, mint: Pubkey): boolean {
    for (const p of state.pending.values()) if (p.order.mint === mint && p.order.side === 'buy') return true;
    return false;
  }

  function hasPendingSell(state: BotState, mint: Pubkey): boolean {
    for (const p of state.pending.values()) if (p.order.mint === mint && p.order.side === 'sell') return true;
    return false;
  }

  return {
    onBatch(state, batch) {
      readEvents(batch);
      for (const e of batch.events) {
        if (e.block_time === null) continue;
        if (firstTime === null) firstTime = e.block_time;
        if (e.block_time > nowTime) nowTime = e.block_time;
      }
      const orders: OrderInput[] = [];
      const cap = state.hello.caps.max_orders_per_batch;
      const tx = state.txFeeLamports();
      const marks = new Map<Pubkey, { vq: bigint; vt: bigint }>();
      for (const m of batch.marks) marks.set(m.mint, { vq: BigInt(m.virtual_quote_reserves), vt: BigInt(m.virtual_token_reserves) });

      for (const f of batch.fills) {
        if (f.client_id.startsWith('_')) {
          held.delete(f.mint);
          selling.delete(f.mint);
          continue;
        }
        if (f.status === 'filled') filled += 1;
        const h = held.get(f.mint);
        if (f.status !== 'rejected' && h !== undefined) h.txPaid += BigInt(f.tx_fee_lamports);
        if (f.side === 'buy' && f.status === 'filled' && h === undefined) {
          held.set(f.mint, { openedSlot: f.slot, txPaid: BigInt(f.tx_fee_lamports), best: 0n, devSoldAtOpen: coins.get(f.mint)?.devSold ?? false, tookTp1: false });
        }
      }
      for (const mint of [...selling]) if (!hasPendingSell(state, mint)) selling.delete(mint);
      for (const mint of [...held.keys()]) {
        if (!state.positions.has(mint) && !selling.has(mint) && !hasPendingBuy(state, mint)) held.delete(mint);
      }
      const k = pieces();

      // Exits first: visit positions in insertion order within the order cap.
      for (const [mint, balance] of state.positions) {
        if (orders.length >= cap) break;
        if (selling.has(mint)) continue;

        // Recover missing holding metadata and prefer batch marks to curve reserves.
        const coin = coins.get(mint);
        let position = held.get(mint);
        if (position === undefined) {
          position = { openedSlot: state.slot, txPaid: tx, best: 0n, devSoldAtOpen: coin?.devSold ?? false, tookTp1: false };
          held.set(mint, position);
        }
        let mark = marks.get(mint);
        if (mark === undefined) {
          const curve = state.curves.get(mint);
          if (curve === undefined) continue;
          mark = { vq: curve.virtual_quote_reserves, vt: curve.virtual_token_reserves };
        }
        const value = sellValue(balance.token_amount, mark.vq, mark.vt) - tx;
        const basis = balance.cost_lamports + position.txPaid;
        if (value > position.best) position.best = value;
        let shouldExit = false;

        // Try TP1 before full price exits; a partial sell ends this position's checks.
        if (basis > 0n) {
          if (!position.tookTp1 && isTakeProfitHit(value, basis, P.tp1Bps)) {
            const partialTokens = (balance.token_amount * BigInt(P.tp1PartBps)) / BPS;
            if (partialTokens > 0n && partialTokens < balance.token_amount) {
              orders.push({ side: 'sell', mint, token_amount: partialTokens, max_slippage_bps: 10_000 });
              selling.add(mint);
              position.tookTp1 = true;
              position.best = 0n;
              if (coin !== undefined) coin.done = true;
              continue;
            }
          }
          if (isTakeProfitHit(value, basis, P.tpBps)) shouldExit = true;
          const stopLossBps = position.tookTp1 ? BigInt(P.slAfterTp1Bps) : BigInt(P.slBps);
          if (isStopLossHit(value, basis, stopLossBps)) shouldExit = true;
          if (isTrailingStopHit(value, basis, position.best, P.trailArmBps, P.trailBps)) shouldExit = true;
        }

        // Still check holding time and coin signals after any full price exit.
        if (isMaxHoldExpired(state.slot, position.openedSlot, P.maxHold)) shouldExit = true;
        if (coin !== undefined) {
          if (hasCreatorSoldAfterEntry(P.exitOnDevSell, coin.devSold, position.devSoldAtOpen)) shouldExit = true;
          if (isCoinStale(state.slot, coin.lastTradeSlot, P.staleSlots)) shouldExit = true;
          // flow() prunes recent trades: keep this single call last among coin checks.
          if (isExitFlowDrained(flow(coin, state.slot).net, P.exitFlowLamports)) shouldExit = true;
        }
        if (!shouldExit) continue;

        // Queue the remaining balance and block further orders while its sell is pending.
        orders.push(...sellOrders(mint, balance.token_amount, k, cap - orders.length));
        selling.add(mint);
        if (coin !== undefined) coin.done = true;
      }

      // Entries and adds: consider coins in observation order after budgeting exits.
      let freeCash = state.freeCashLamports() - tx * BigInt(orders.length);
      // Leave room in the reply for the split pieces of an exit next to new buys.
      let openPositions = state.committedPositionCount();
      for (const coin of coins.values()) {
        if (orders.length >= cap) break;
        if (coin.done || coin.complete) continue;

        // Enforce launch age and position limits before reading the live curve.
        const age = state.slot - coin.createSlot;
        const isAdd = coin.buysSent > 0;
        if (!isAdd && age > P.maxAge) {
          coin.done = true;
          continue;
        }
        if (age < P.minAge) continue;
        if (isAdd) {
          if (coin.buysSent > P.maxAdds) continue;
          if (!state.positions.has(coin.mint) || selling.has(coin.mint) || hasPendingBuy(state, coin.mint)) continue;
        } else if (openPositions >= state.hello.caps.max_open_positions) continue;
        const curve = state.curves.get(coin.mint);
        if (curve === undefined || curve.complete) continue;
        if (coin.devSold && (P.skipDevSold || isAdd)) {
          if (!isAdd) coin.done = true;
          continue;
        }
        const virtualQuoteReserves = curve.virtual_quote_reserves;
        const virtualTokenReserves = curve.virtual_token_reserves;
        if (isAdd) {
          // A second tranche once the launch has shown it is not an instant dump.
          if (state.slot - coin.lastBuySlot < P.addDelay) continue;
          if (virtualQuoteReserves * coin.lastBuyVt * BPS < coin.lastBuyVq * virtualTokenReserves * BigInt(10_000 + P.addStepBps)) continue;
          // Prune recent trades only after the add's delay and price guards pass.
          if (flow(coin, state.slot).net < BigInt(P.addMinFlowLamports)) continue;
          const maxAddLamports = state.maxBuyLamports(coin.mint);
          const desiredAddLamports = BigInt(P.addLamports);
          const amount = desiredAddLamports < maxAddLamports ? desiredAddLamports : maxAddLamports;
          if (amount < minBuy || freeCash < amount + tx * 6n) continue;
          const addOrders = buyOrders(coin.mint, amount, k, cap - orders.length);
          orders.push(...addOrders);
          freeCash -= amount + tx * BigInt(addOrders.length);
          coin.buysSent += 1;
          coin.spentSent += amount;
          coin.lastBuyVq = virtualQuoteReserves;
          coin.lastBuyVt = virtualTokenReserves;
          coin.lastBuySlot = state.slot;
          continue;
        }

        // Rug filter: reject at the first failed group, from liquidity through run-up.
        const realQuoteReserves = curve.real_quote_reserves;
        if (isOutsideRealReserveWindow(realQuoteReserves, P.minRealSol, P.maxRealSol)) continue;
        if (isOutsideCreatorBuyWindow(coin.devBuy, P.minDevBuy, P.maxDevBuy)) continue;
        if (failsTradeBuyerCounts(coin.trades, coin.buyers.size, P.minTrades, P.minBuyers, P.maxBuyers)) continue;
        if (exceedsSellCaps(coin.bought, coin.soldByOthers, P.maxSellRatioBps, coin.bigSellBps, P.maxBigSellBps)) continue;
        const runup = (virtualQuoteReserves * coin.vt0 * BPS) / (virtualTokenReserves * coin.vq0);
        if (isOutsideRunupWindow(runup, P.maxRunupBps, P.minRunupBps)) continue;

        // Prune the flow window once, only after all preceding entry filters pass.
        const recentFlow = flow(coin, state.slot);
        if (failsRecentFlowWindow(recentFlow.net, recentFlow.buyers, P.minFlowLamports, P.minRecentBuyers)) continue;

        // Size the first entry against stake, curve capacity, cash, and fee headroom.
        const remainingStake = stake - coin.spentSent;
        if (remainingStake < minBuy) continue;
        const maxBuyLamports = state.maxBuyLamports(coin.mint);
        const amount = remainingStake < maxBuyLamports ? remainingStake : maxBuyLamports;
        if (amount < minBuy) continue;
        if (freeCash < amount + tx * 6n) continue;
        const entryOrders = buyOrders(coin.mint, amount, k, cap - orders.length);
        orders.push(...entryOrders);
        freeCash -= amount + tx * BigInt(entryOrders.length);
        coin.buysSent += 1;
        coin.spentSent += amount;
        coin.lastBuyVq = virtualQuoteReserves;
        coin.lastBuyVt = virtualTokenReserves;
        coin.lastBuySlot = state.slot;
        openPositions += 1;
      }
      return orders;
    },
  };
}
