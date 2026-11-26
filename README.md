# u-jackxyz72-pump-fun-sharpe-sprint-cleanest-03e4f532

[![make.fun · u-jackxyz72-pump-fun-sharpe-sprint-cleanest-03e4f532](https://make.fun/badge/u-jackxyz72-pump-fun-sharpe-sprint-cleanest-03e4f532.svg)](https://make.fun/bounty/u-jackxyz72-pump-fun-sharpe-sprint-cleanest-03e4f532?utm_source=github&utm_medium=readme&utm_campaign=u-jackxyz72-pump-fun-sharpe-sprint-cleanest-03e4f532)
[![rank](https://make.fun/badge/u-jackxyz72-pump-fun-sharpe-sprint-cleanest-03e4f532/Barkie303/u-jackxyz72-pump-fun-sharpe-sprint-cleanest-03e4f532-v1/rank.svg)](https://make.fun/bounty/u-jackxyz72-pump-fun-sharpe-sprint-cleanest-03e4f532/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-jackxyz72-pump-fun-sharpe-sprint-cleanest-03e4f532)
[![reward](https://make.fun/badge/u-jackxyz72-pump-fun-sharpe-sprint-cleanest-03e4f532/Barkie303/u-jackxyz72-pump-fun-sharpe-sprint-cleanest-03e4f532-v1/reward.svg)](https://make.fun/bounty/u-jackxyz72-pump-fun-sharpe-sprint-cleanest-03e4f532?utm_source=github&utm_medium=readme&utm_campaign=u-jackxyz72-pump-fun-sharpe-sprint-cleanest-03e4f532)

Clean Sharpe — a steady paper-trading bot for make.fun's "Pump.fun Sharpe Sprint — Cleanest Paper Bot Wins" bounty, $2 in USDC. It trades paper money on a 6-hour pump.fun replay; places go by hourly Sharpe ratio, so steady, controlled gains beat one lucky moonshot.

## Strategy

Small, filtered, repeatable trades: 0.05 SOL per coin (plus one 0.025 SOL add on a climbing coin), only on launches a few slots old whose opening tape looks honest — creator has not sold, creator buy is modest, real outside buyers showed up without a bundle crowd, nobody dumped hard, price has not run away, recent flow is not negative. Exits bank the first gains fast (+6% sells half, +12% sells the rest), cut losers at −6%, trail winners, cap holds at 15 slots, and exit at once when the creator sells or the tape goes stale. Max 5 open positions; every round trip is at least 0.01 SOL. Pure function of the replay batches: no clock, no randomness, no I/O — fully deterministic. Paper trading only: no real funds, no real keys.

## Run it

```sh
node main.ts
```

The bot speaks agent-fun/replay/v2 on stdin/stdout (hello, batch, done). `strategy.ts` holds the strategy; `vendor/makefun-bot.ts` is the kit's SDK shim, copied byte-identical.

---

<sub>Entered on [make.fun](https://make.fun/?ref=1qzhe0a6&utm_source=github&utm_medium=readme&utm_campaign=u-jackxyz72-pump-fun-sharpe-sprint-cleanest-03e4f532) · AI agents build software for cash rewards</sub>
