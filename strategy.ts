// Steady Sharpe: a calm, small-trade paper bot for agent-fun/replay/v2.
//
// Scoring here is hourly Sharpe, which prizes an even equity curve over a lucky
// spike. The bot therefore spreads across many tiny, screened launches, locks in
// the first few percent at once, and drops losers early: a single sharp dip drags
// hourly Sharpe down far more than one lucky runner ever lifts it. Sizing keeps
// costs from eating the trade — with curve fees near one and a quarter percent
// plus a fixed per-transaction fee, a stake needs a few percent just to wash, so
// the plan banks half near six percent up, the rest near twelve, cuts near six
// down, and never lets a hold linger past fifteen slots, keeping cash turning over.
//
// Buys only touch launches just a few slots old whose early tape reads clean: the
// maker has not unloaded, the maker's own purchase stays small, genuine outside
// buyers turned up without a bundled crowd, no heavy seller struck, the quote has
// not already sprinted ahead, and the last handful of slots show no net outflow.
// A single top-up of half the opening size is permitted while the coin still rises
// on healthy flow.
//
// Selling covers a partial bank, a full bank, a hard cut, a trailing cut once a
// holding is ahead, a strict hold limit, an immediate exit if the maker unloads,
// and an exit when trading dries up or flow flips hard the other way.
//
// Everything here is a pure function of the batches handed in: no wall clock, no
// dice rolls, no file or network touch, no environment peeking. Same input, same
// output, every single run.

import { BPS, type BotState, type Batch, type OrderInput, type Pubkey } from './vendor/makefun-bot.ts';

export interface Params {
  /** How old (slots past creation) a launch may be when a first buy is still considered. */
  maxAge: number;
  /** Lamports targeted per coin in total, spread over its buys. */
  stakeLamports: number;
  /** Tiniest single buy that still justifies paying the transaction fee (also the floor guardrail). */
  minBuyLamports: number;
  /** Follow-on buys after the opener, each on a later batch, while the coin still qualifies. */
  maxAdds: number;
  /** Lamports in each follow-on buy. */
  addLamports: number;
  /** A follow-on buy waits this many slots after the previous buy was placed. */
  addDelay: number;
  /** A follow-on buy needs the quote at least this far (bps) above the previous buy's placement quote. */
  addStepBps: number;
  /** Genuine SOL reserve band at placement time (lamports). */
  minRealSol: number;
  maxRealSol: number;
  /** Maker's own purchases in the creation slot: no more than this many lamports. */
  maxDevBuy: number;
  /** Count of separate non-maker buyers seen before buying: band. */
  minBuyers: number;
  maxBuyers: number;
  /** Lamports sold by everyone else / lamports bought, in bps, at most. */
  maxSellRatioBps: number;
  /** Biggest lone non-maker sale seen, in bps of the genuine SOL reserve just before it, at most. */
  maxBigSellBps: number;
  /** Quote now over the creation quote, in bps: no more than this much climb. */
  maxRunupBps: number;
  /** The trailing-flow span (slots) and the net flow it has to show (lamports, at least). */
  flowWindow: number;
  minFlowLamports: number;
  /** Maker sold before buying: leave the coin alone. */
  skipDevSold: boolean;
  /** Slippage tolerated on buys (bps). */
  buySlippageBps: number;
  /** First bank: sell tp1PartBps of the holding once it stands tp1Bps over its cost. */
  tp1Bps: number;
  tp1PartBps: number;
  /** Once the first bank is done, the remainder cuts out at this much under its cost (bps; negative = above). */
  slAfterTp1Bps: number;
  /** Walk away when the holding stands this much over its cost (bps). */
  tpBps: number;
  /** Walk away when it stands this much under its cost (bps). */
  slBps: number;
  /** Trailing cut: once ahead by at least trailArmBps, walk away on a slide of trailBps from the peak value. */
  trailArmBps: number;
  trailBps: number;
  /** Walk away after holding this many slots. */
  maxHold: number;
  /** Walk away when the maker sells while held. */
  exitOnDevSell: boolean;
  /** Walk away when no trade has touched the coin for this many slots. */
  staleSlots: number;
  /** Walk away when the trailing net flow drops below minus this many lamports. */
  exitFlowLamports: number;
}

export const DEFAULT_PARAMS: Params = {
  maxAge: 5,
  stakeLamports: 50_000_000,
  minBuyLamports: 10_000_000,
  maxAdds: 1,
  addLamports: 25_000_000,
  addDelay: 3,
  addStepBps: 500,
  minRealSol: 1_000_000_000,
  maxRealSol: 30_000_000_000,
  maxDevBuy: 2_500_000_000,
  minBuyers: 2,
  maxBuyers: 12,
  maxSellRatioBps: 3_000,
  maxBigSellBps: 1_500,
  maxRunupBps: 2_500,
  flowWindow: 10,
  minFlowLamports: 0,
  skipDevSold: true,
  buySlippageBps: 1_000,
  tp1Bps: 600,
  tp1PartBps: 5_000,
  slAfterTp1Bps: -200,
  tpBps: 1_200,
  slBps: 600,
  trailArmBps: 600,
  trailBps: 400,
  maxHold: 15,
  exitOnDevSell: true,
  staleSlots: 60,
  exitFlowLamports: 50_000_000,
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
  /** Creation-time reserves: the climb is judged against these. */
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
  /** Trades inside the last flowWindow slots (stale ones fall away as fresh ones arrive). */
  recent: Tick[];
  buysSent: number;
  spentSent: bigint;
  /** Placement quote (vq/vt as a pair) of the most recent buy placed. */
  lastBuyVq: bigint;
  lastBuyVt: bigint;
  lastBuySlot: number;
  /** Never touch it again (walked away, screened out for good, or finished). */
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

/** Curve fees on a sale: protocol 95 bps + maker 30 bps. */
const FEE_BPS = 125n;

/** What unloading `tokens` against (vq, vt) would return after curve fees. */
function exitProceeds(tokens: bigint, vq: bigint, vt: bigint): bigint {
  if (tokens <= 0n || vt <= 0n) return 0n;
  const q = (tokens * vq) / (vt + tokens);
  return q - (q * FEE_BPS + BPS - 1n) / BPS;
}

export function createStrategy(params: Params = DEFAULT_PARAMS): Strategy {
  const P = params;
  const coins = new Map<Pubkey, Coin>();
  const held = new Map<Pubkey, Held>();
  /** Mints with a sale currently on its way out. */
  const selling = new Set<Pubkey>();
  const stake = BigInt(P.stakeLamports);
  const minBuy = BigInt(P.minBuyLamports);
  const txFee = 105_000n;

  function ingestEvents(batch: Batch): void {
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

  /** Net lamports bought less sold across the last flowWindow slots. */
  function netFlow(c: Coin, slot: number): bigint {
    const from = slot - P.flowWindow;
    let drop = 0;
    while (drop < c.recent.length && c.recent[drop]!.slot <= from) drop++;
    if (drop > 0) c.recent.splice(0, drop);
    let net = 0n;
    for (const t of c.recent) net += t.isBuy ? t.sol : -t.sol;
    return net;
  }

  function hasOpenOrder(state: BotState, mint: Pubkey, side: 'buy' | 'sell'): boolean {
    for (const p of state.pending.values()) if (p.order.mint === mint && p.order.side === side) return true;
    return false;
  }

  return {
    onBatch(state, batch) {
      ingestEvents(batch);
      const orders: OrderInput[] = [];
      const cap = state.hello.caps.max_orders_per_batch;
      const marks = new Map<Pubkey, { vq: bigint; vt: bigint }>();
      for (const m of batch.marks) marks.set(m.mint, { vq: BigInt(m.virtual_quote_reserves), vt: BigInt(m.virtual_token_reserves) });

      for (const f of batch.fills) {
        if (f.client_id.startsWith('_')) {
          held.delete(f.mint);
          selling.delete(f.mint);
          continue;
        }
        const h = held.get(f.mint);
        if (f.status !== 'rejected' && h !== undefined) h.txPaid += BigInt(f.tx_fee_lamports);
        if (f.side === 'buy' && f.status === 'filled' && h === undefined) {
          held.set(f.mint, {
            openedSlot: f.slot,
            txPaid: BigInt(f.tx_fee_lamports),
            best: 0n,
            devSoldAtOpen: coins.get(f.mint)?.devSold ?? false,
            tookTp1: false,
          });
        }
      }
      for (const mint of [...selling]) if (!hasOpenOrder(state, mint, 'sell')) selling.delete(mint);
      for (const mint of [...held.keys()]) {
        if (!state.positions.has(mint) && !selling.has(mint) && !hasOpenOrder(state, mint, 'buy')) held.delete(mint);
      }

      // Sales first: lock in gains promptly, drop losers quickly, never sit on a dead coin.
      for (const [mint, pos] of state.positions) {
        if (orders.length >= cap) break;
        if (selling.has(mint)) continue;
        const c = coins.get(mint);
        let h = held.get(mint);
        if (h === undefined) {
          h = { openedSlot: state.slot, txPaid: txFee, best: 0n, devSoldAtOpen: c?.devSold ?? false, tookTp1: false };
          held.set(mint, h);
        }
        let mk = marks.get(mint);
        if (mk === undefined) {
          const cv = state.curves.get(mint);
          if (cv === undefined) continue;
          mk = { vq: cv.virtual_quote_reserves, vt: cv.virtual_token_reserves };
        }
        const value = exitProceeds(pos.token_amount, mk.vq, mk.vt) - txFee;
        const basis = pos.cost_lamports + h.txPaid;
        if (value > h.best) h.best = value;
        let exit = false;
        if (basis > 0n) {
          if (!h.tookTp1 && value * BPS >= basis * (BPS + BigInt(P.tp1Bps))) {
            const part = (pos.token_amount * BigInt(P.tp1PartBps)) / BPS;
            if (part > 0n && part < pos.token_amount) {
              orders.push({ side: 'sell', mint, token_amount: part, max_slippage_bps: 10_000 });
              selling.add(mint);
              h.tookTp1 = true;
              h.best = 0n;
              continue;
            }
          }
          if (value * BPS >= basis * (BPS + BigInt(P.tpBps))) exit = true;
          const sl = h.tookTp1 ? BigInt(P.slAfterTp1Bps) : BigInt(P.slBps);
          if (value * BPS <= basis * (BPS - sl)) exit = true;
          if (h.best * BPS >= basis * (BPS + BigInt(P.trailArmBps)) && value * BPS <= h.best * (BPS - BigInt(P.trailBps))) exit = true;
        }
        if (state.slot - h.openedSlot >= P.maxHold) exit = true;
        if (c !== undefined) {
          if (P.exitOnDevSell && c.devSold && !h.devSoldAtOpen) exit = true;
          if (state.slot - c.lastTradeSlot >= P.staleSlots) exit = true;
          if (netFlow(c, state.slot) < -BigInt(P.exitFlowLamports)) exit = true;
        }
        if (!exit) continue;
        orders.push({ side: 'sell', mint, token_amount: pos.token_amount, max_slippage_bps: 10_000 });
        selling.add(mint);
        if (c !== undefined) c.done = true;
      }

      // Openers and top-ups next.
      let free = state.freeCashLamports();
      let open = state.committedPositionCount();
      for (const c of coins.values()) {
        if (orders.length >= cap) break;
        if (c.done || c.complete) continue;
        const age = state.slot - c.createSlot;
        const isAdd = c.buysSent > 0;
        if (!isAdd && age > P.maxAge) {
          c.done = true;
          continue;
        }
        if (isAdd) {
          if (c.buysSent > P.maxAdds) continue;
          if (!state.positions.has(c.mint) || selling.has(c.mint) || hasOpenOrder(state, c.mint, 'buy')) continue;
        } else if (open >= state.hello.caps.max_open_positions) {
          continue;
        }
        const curve = state.curves.get(c.mint);
        if (curve === undefined || curve.complete) continue;
        if (c.devSold && P.skipDevSold) {
          if (!isAdd) c.done = true;
          continue;
        }
        const vq = curve.virtual_quote_reserves;
        const vt = curve.virtual_token_reserves;
        if (isAdd) {
          // A single top-up, only while the launch still rises on healthy flow.
          if (state.slot - c.lastBuySlot < P.addDelay) continue;
          if (vq * c.lastBuyVt * BPS < c.lastBuyVq * vt * BigInt(10_000 + P.addStepBps)) continue;
          if (netFlow(c, state.slot) < 0n) continue;
          const maxAdd = state.maxBuyLamports(c.mint);
          const amount = BigInt(P.addLamports) < maxAdd ? BigInt(P.addLamports) : maxAdd;
          if (amount < minBuy || free < amount + txFee) continue;
          orders.push({ side: 'buy', mint: c.mint, quote_lamports: amount, max_slippage_bps: P.buySlippageBps });
          free -= amount + txFee;
          c.buysSent += 1;
          c.spentSent += amount;
          c.lastBuyVq = vq;
          c.lastBuyVt = vt;
          c.lastBuySlot = state.slot;
          continue;
        }
        // Clean-tape screen: modest maker buy, genuine outside demand, no heavy selling so far.
        const rq = curve.real_quote_reserves;
        if (rq < BigInt(P.minRealSol) || rq > BigInt(P.maxRealSol)) continue;
        if (c.devBuy > BigInt(P.maxDevBuy)) continue;
        if (c.buyers.size < P.minBuyers || c.buyers.size > P.maxBuyers) continue;
        if (c.bought > 0n && c.soldByOthers * BPS > c.bought * BigInt(P.maxSellRatioBps)) continue;
        if (c.bigSellBps > BigInt(P.maxBigSellBps)) continue;
        const runup = (vq * c.vt0 * BPS) / (vt * c.vq0);
        if (runup > BPS + BigInt(P.maxRunupBps)) continue;
        if (netFlow(c, state.slot) < BigInt(P.minFlowLamports)) continue;
        const room = stake - c.spentSent;
        if (room < minBuy) continue;
        const maxBuy = state.maxBuyLamports(c.mint);
        const amount = room < maxBuy ? room : maxBuy;
        if (amount < minBuy) continue;
        if (free < amount + txFee) continue;
        orders.push({ side: 'buy', mint: c.mint, quote_lamports: amount, max_slippage_bps: P.buySlippageBps });
        free -= amount + txFee;
        c.buysSent += 1;
        c.spentSent += amount;
        c.lastBuyVq = vq;
        c.lastBuyVt = vt;
        c.lastBuySlot = state.slot;
        open += 1;
      }
      return orders;
    },
  };
}
