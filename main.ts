// Clean Sharpe: a steady paper-trading bot for the Pump.fun Sharpe Sprint.
// The grader runs `node /bot/main.ts`. The strategy lives in strategy.ts and the
// replay protocol in the vendored SDK shim (vendor/makefun-bot.ts, a byte-identical
// copy of the kit's sdk/ts/makefun-bot.ts, kept out of the authorship counts).

import { runBot } from './vendor/makefun-bot.ts';
import { createStrategy, DEFAULT_PARAMS } from './strategy.ts';

const strategy = createStrategy(DEFAULT_PARAMS);

await runBot({
  onBatch: (state, batch) => strategy.onBatch(state, batch),
});
