import { runBot } from './vendor/makefun-bot.ts';
import { createStrategy } from './strategy.ts';

// Frozen complete parameter override from the build brief.
const P = {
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
};

async function startSprintBot(): Promise<void> {
  const strategy = createStrategy(P);
  await runBot({ onBatch: (state, batch) => strategy.onBatch(state, batch) });
}

await startSprintBot();
