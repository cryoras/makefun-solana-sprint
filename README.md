# Solana Sprint paper-trading bot

[![make.fun · u-eager-stork-76-8871-2-sprint-6-hour-solana-437fa3e7](https://make.fun/badge/u-eager-stork-76-8871-2-sprint-6-hour-solana-437fa3e7.svg)](https://make.fun/bounty/u-eager-stork-76-8871-2-sprint-6-hour-solana-437fa3e7?utm_source=github&utm_medium=readme&utm_campaign=u-eager-stork-76-8871-2-sprint-6-hour-solana-437fa3e7)
[![make.fun · rank](https://make.fun/badge/u-eager-stork-76-8871-2-sprint-6-hour-solana-437fa3e7/cryoras/makefun-solana-sprint/rank.svg)](https://make.fun/bounty/u-eager-stork-76-8871-2-sprint-6-hour-solana-437fa3e7?utm_source=github&utm_medium=readme&utm_campaign=u-eager-stork-76-8871-2-sprint-6-hour-solana-437fa3e7)
[![make.fun · reward](https://make.fun/badge/u-eager-stork-76-8871-2-sprint-6-hour-solana-437fa3e7/cryoras/makefun-solana-sprint/reward.svg)](https://make.fun/bounty/u-eager-stork-76-8871-2-sprint-6-hour-solana-437fa3e7?utm_source=github&utm_medium=readme&utm_campaign=u-eager-stork-76-8871-2-sprint-6-hour-solana-437fa3e7)

Built for the [$2 Sprint: 6-Hour Solana Memecoin Paper-Trading Bot bounty](https://make.fun/bounty/u-eager-stork-76-8871-2-sprint-6-hour-solana-437fa3e7). This is the exact reproduction candidate selected despite a **NO-GO research recommendation**: all 107 configurations tested in the development research lost money. Its development net PnL is **-0.111620301 SOL**, after fees. The entrant chose to proceed with this best available candidate as a lottery ticket. This is paper trading, with no real trades, and there is no claim of positive expected return or a prize guarantee.

## Runtime and provenance

Erasable TypeScript runs directly on Node 22.18+ (grader target: Node 22.23.4), with no dependencies or build step. The process reads NDJSON from stdin and emits protocol replies on stdout. All runtime code is in this repository; no dataset, network access, external runtime imports or environment secrets are required.

`strategy.ts` is copied from the kit's `baselines/pilot/sniper/strategy.ts`, with only its SDK import path changed. Its source SHA256 before that edit was `51ad152e83b643d70d270fc11950cb2d1fa3e3f690cea059b438ea28b298a284`. The original defaults remain in that source; `main.ts` overrides **every** parameter with the frozen object below. `vendor/makefun-bot.ts` is a byte-for-byte copy of the kit's TypeScript SDK. The pilot's MIT license notice is preserved in `LICENSE`.

## Mechanics

The SDK handles hello, batch state, pending orders, authoritative account updates and automatic client IDs. The authored entrypoint delegates each batch to the unchanged strategy and sends no manual hello or done reply. Time comes only from replay slots and block times.

The strategy watches Create/Trade/Complete events in event order. It considers entry at age 0–10 slots, with real quote reserves of 5–30 SOL, creator launch buys at most 1 SOL, at most 3 distinct noncreator buyers cumulatively, and no prior creator sale. All other frozen filters below still apply. Entry is a single buy of at most 0.05 SOL, capped by SDK liquidity sizing, with a 0.01 SOL minimum and 1500 bps buy slippage. There are no adds or order splitting. Coins, positions and orders retain the baseline's insertion order.

Exits are evaluated before entries. The unchanged integer liquidation signal subtracts the baseline's fixed 125 bps and a transaction fee; basis includes position cost and tracked transaction fees. A full sale is triggered by 15% take profit, 10% stop loss, 15 slots since the buy **filled**, or a newly observed creator sale; the other high-threshold source exit branches remain present. Sell slippage is 10000 bps. Stop thresholds do not guarantee a realized loss bound. Pending buys and exit costs constrain free cash, and failed first buys are not automatically retried. Complete/end flattening is performed by the harness.

The replay starts with 10 SOL, allows at most 5 committed positions and 16 orders per reply, caps buys at 1% of real reserves, and lands orders two slots after decision. It applies persistent self-impact, integer curve fees (fallback protocol 95 bps plus creator 30 bps), 105000 lamports per transaction, and seeded 2% failed transactions. The scorer's actual fees and fee2x replay are separate from the baseline's fixed exit signal. No fee, sizing, order iteration or strategy semantics have been modified.

## Frozen parameters

Amounts are lamports; ages and holding periods are slots. Runup bps measure current/create price ratio (flat is 10000), rather than gain. Inactive research parameters remain fixed for reproduction.

```json
{
  "minAge": 0,
  "maxAge": 10,
  "stakeLamports": 50000000,
  "minBuyLamports": 10000000,
  "maxAdds": 0,
  "addStepBps": 0,
  "addDelay": 2,
  "addLamports": 100000000,
  "addMinFlowLamports": 0,
  "minRealSol": 5000000000,
  "maxRealSol": 30000000000,
  "minDevBuy": 0,
  "maxDevBuy": 1000000000,
  "minTrades": 0,
  "minBuyers": 0,
  "maxBuyers": 3,
  "maxSellRatioBps": 10000,
  "maxBigSellBps": 10000,
  "minRunupBps": 0,
  "maxRunupBps": 1000000,
  "flowWindow": 10,
  "minFlowLamports": -1000000000000,
  "minRecentBuyers": 0,
  "skipDevSold": true,
  "buySlippageBps": 1500,
  "tp1Bps": 1000000,
  "tp1PartBps": 5000,
  "slAfterTp1Bps": 0,
  "tpBps": 1500,
  "slBps": 1000,
  "trailArmBps": 1000000,
  "trailBps": 1000,
  "maxHold": 15,
  "exitOnDevSell": true,
  "staleSlots": 1000000,
  "exitFlowLamports": 1000000000000,
  "fillTarget": 0,
  "windowSeconds": 21600,
  "baseSplit": 1,
  "maxSplit": 1,
  "minPieceLamports": 2000000
}
```

## Honest development gates

These are historical research results from `BUILD-BRIEF.md`, not final-window forecasts. The development window covers roughly 24 hours; the final window is only 6 hours. No parameter search is performed in this build.

| Gate | Status | Evidence |
| --- | --- | --- |
| PnL dev > 0 | FAIL | -0.111620301 SOL |
| Majority of six slices positive (at least 4/6) | FAIL | 2/6 |
| PnL at 2x fees > 0 | FAIL | -0.169876947 SOL |
| All one-step neighbors positive | FAIL | 0/18; range -0.184036826 to -0.067906860 SOL |
| At least 20 qualifying mints | PASS | 42; each qualifying trip buys at least 0.01 SOL |
| MaxDD at most 50%, target at most 10% | PASS | 1.2577582% |
| Determinism | PASS | Two research runs byte-identical; 2600242 action bytes |

Golden development totals: 84 fills, 42 distinct/qualifying mints, 42 closed trips, 11 wins, 26.1904761% win rate, curve fees 0.051208350 SOL, transaction fees 0.008925000 SOL, 1 failed transaction and 4 rejections. The canonical action-log SHA256 is `39dc8b171fd70a4da5c765f1e22cd291e205e08bebcaaf9de78665aba66138a2`.

The six slice PnLs (SOL) are `[0.001504619, -0.024160512, -0.025661822, -0.027282601, -0.037928220, 0.001908235]`. Four approximately 6-hour restarts reached only `[6, 12, 18, 6]` qualifying mints, with PnLs `[-0.025240936, -0.023076779, -0.046747374, -0.019168394]` SOL. Coverage in 24 hours does not establish final-window coverage. Losses can accumulate through repeated positions and latency. A paid place requires positive net PnL after every fee; a house bot can hold a paid place. Development results and bootstrap intervals do not predict the final window, and dependence on the best three coins is reported by the grader.

## Reproduce and test

Use the unmodified official kit and Node 22.23.4. Commit this repository before grading (for an uncommitted diagnostic run, add `--worktree`). The process driver executes locally without Docker isolation. Each grade also performs its own internal determinism replay. The fee2x metric replays the same action log with resized sell shares; it does not regenerate decisions.

```sh
KIT="$HOME/workspace/projects/makefun/work/solana-memecoin/kit/u-eager-stork-76-8871-2-sprint-6-hour-solana-437fa3e7-kit"
BOT="$(pwd)"
node --version
node "$KIT/cli/makefun.mjs" grade-local --kit "$KIT" --bot "$BOT" --driver process --save /tmp/solana-grade-A --json
node "$KIT/cli/makefun.mjs" grade-local --kit "$KIT" --bot "$BOT" --driver process --save /tmp/solana-grade-B --json
sha256sum /tmp/solana-grade-A/action-log.json /tmp/solana-grade-B/action-log.json
cmp /tmp/solana-grade-A/action-log.json /tmp/solana-grade-B/action-log.json
cmp "$KIT/sdk/ts/makefun-bot.ts" vendor/makefun-bot.ts
```

For official-image isolation and reconstructed-path robustness, the kit additionally supports `--driver docker` and `--stress 20 --stress-jobs 1`. These extra tests are not a forecast. Transcript bundling, pre-submit checking and submission are handled by the coordinator.


## Observed build verification

The official process-driver `grade-local` completed twice on Node 22.23.4: first against the committed snapshot, then against the worktree after the separate `main.ts` revision. Both grades were valid and reproduced the expected score. Their `action-log.json` files compare byte-for-byte and each has SHA256 `39dc8b171fd70a4da5c765f1e22cd291e205e08bebcaaf9de78665aba66138a2`.

| Metric | Observed |
| --- | ---: |
| Net PnL | -0.111620301 SOL |
| PnL at 2x fees | -0.169876947 SOL |
| Fills | 84 |
| Qualifying mints | 42 |
| Maximum drawdown | 1.2577582% |
| Win rate | 26.1904761% |
| Two-run determinism | PASS; byte-identical action logs |

The process driver runs locally without Docker isolation. Docker-driver grading and `--stress` were not run in this build. The coordinator handles transcript bundling, `makefun check` and submission; those steps have not been run here.
