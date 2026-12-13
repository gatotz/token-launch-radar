// Token Radar, model radar-4.
//
// One sealed snapshot of the protocol universe goes in; one ranked board comes out. The board
// covers every slug on the snapshot's watchlist — the floor, never the ceiling — and adds every
// other rankable pre-token protocol, above the floor or below it: the watchlist omits twenty
// rankable protocols of at least $50M, sentora-curator among them, and a radar that stopped at
// the watchlist would miss the largest pre-token protocol in the snapshot. A protocol counts as
// pre-token when its index entry records no token at all (no market cap, no CoinGecko id, no
// symbol). Protocols whose token already trades are kept apart and shown with the market's own
// values, never mixed into the ranking.
//
// A row's ranking key is its EXPECTED launch value: the value if it launched, times the fitted
// probability that a protocol with its profile carries a token at all. Both terms are read off
// the snapshot's own figures, and both are tested held-out before they are trusted:
//
//   size curve   the comparable multiple is not one flat number per category. The live peers
//                show that, inside a category, a bigger TVL earns a lower FDV/TVL: the
//                within-category slope of log(FDV/TVL) on log(TVL) is -0.36 (SE 0.13, n = 100
//                live peers, fitted when the program runs), and it beats a flat category
//                median held-out (log-ratio RMSE 0.95 against 1.04). So a row's multiple is its
//                category median, moved along that curve from the category's typical live size
//                to the row's own TVL, the move clamped to [0.25x, 4x] and the multiple to
//                [0.05, 1.00]. A category with fewer than three live peers falls back to the
//                market-wide median at the market's typical live size.
//   value if     tvl_usd x size-adjusted multiple x growth x maturity x breadth x dominance,
//   launched     the radar-3 terms unchanged: growth is the seven-day TVL change, clamped to
//                [-60, 120] per cent and weighted one half; maturity is 0.6 + min(age, 1095) /
//                1095 x 0.4, an unlisted age counting 365 days; breadth is 1 + 0.02 for each
//                chain past the first, up to five extra chains; dominance is 1 + 0.5 x the
//                protocol's share of its category's total TVL, when the category holds at
//                least three protocols, otherwise 1.0.
//   launch odds  a logistic regression on all 758 protocols, target "carries a token", fitted
//                when the program runs. Features: log TVL, log age, chain count, the category
//                multiple, the category's token rate (smoothed, and counted inside each fold
//                for the held-out test), a missing-age flag, a versioned-name flag, and name
//                length. Five-fold held-out AUC 0.737, Brier 0.208, against a 0.549 base rate.
//                The odds are a statistical read-off of the peers' record, not a judgement
//                about any one protocol: age and the category's token rate carry the signal —
//                an old protocol in a token-heavy category scores high, a young one in a
//                category where almost nothing has a token scores low.
//   expected     max(1, round(value if launched x launch odds)) — the board's implied value,
//   value        sorted strongest first, ranks 1..n.
//
// Nothing here names a protocol. The same arithmetic scores every row, and every fitted number is
// worked out from the snapshot when the program runs, never a hand-written table. The dashboard
// states the constants and the held-out tests, lets a reader move the multiple, the growth and
// dominance weights and the odds exponent in a sandbox, and shows every one of the 758 protocols
// accounted for; the board itself never moves.

/** One protocol entry of the sealed snapshot: exactly its ten fields. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The sealed snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's constants, as the dashboard states them and the sandbox may move some of them. */
export interface ModelConstants {
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
  multiple_floor: number;
  multiple_cap: number;
  min_peers: number;
  breadth_step: number;
  breadth_max: number;
  dominance_weight: number;
  dominance_min_peers: number;
  size_adjust_floor: number;
  size_adjust_cap: number;
  odds_lambda: number;
  odds_iters: number;
  odds_lr: number;
  tbill_rate: number;
  farm_odds: number;
  farm_score_usd: number;
  consider_odds: number;
  consider_score_usd: number;
}

export const MODEL: ModelConstants = {
  growth_weight: 0.5,
  growth_floor: -60,
  growth_cap: 120,
  maturity_floor: 0.6,
  maturity_range: 0.4,
  maturity_days: 1095,
  unknown_age_days: 365,
  multiple_floor: 0.05,
  multiple_cap: 1.0,
  min_peers: 3,
  breadth_step: 0.02,
  breadth_max: 5,
  dominance_weight: 0.5,
  dominance_min_peers: 3,
  size_adjust_floor: 0.25,
  size_adjust_cap: 4.0,
  odds_lambda: 1.0,
  odds_iters: 2000,
  odds_lr: 0.5,
  tbill_rate: 0.04,
  farm_odds: 0.4,
  farm_score_usd: 5_000_000,
  consider_odds: 0.25,
  consider_score_usd: 2_000_000,
};

/** The model's version label, named by the dashboard and the rules. */
export const MODEL_VERSION = 'radar-4';

/** The cap on early rows below the watchlist floor, taken by TVL. */
export const EARLY_CAP = 260;

/** How many live-token protocols the dashboard's Live token view carries, by market cap. */
export const LIVE_ROWS = 24;

/** One farm step: what to do, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One row of board.json. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  age_days: number | null;
  implied_value_usd: number;
  farm_verdict: 'Farm' | 'Consider' | 'Watch';
  farm_cost_usd: number;
  farm_gas_usd: number;
  farm_lockup_usd: number;
  farm_weeks: number;
  farm_hours: number;
  model: {
    category_multiple: number;
    category_multiple_raw: number;
    size_factor: number;
    comparable_peers: number;
    multiple_source: 'category' | 'market';
    value_if_launched_usd: number;
    launch_odds: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    breadth_multiplier: number;
    dominance_multiplier: number;
    category_share: number;
    category_protocols: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

/** A board row in the dashboard's compact form; the page derives the farm plan from it. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  farm_verdict: 'Farm' | 'Consider' | 'Watch';
  farm_cost_usd: number;
  farm_gas_usd: number;
  farm_lockup_usd: number;
  farm_weeks: number;
  farm_hours: number;
  category_multiple: number;
  category_multiple_raw: number;
  size_factor: number;
  comparable_peers: number;
  multiple_source: 'category' | 'market';
  value_if_launched_usd: number;
  launch_odds: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  breadth_multiplier: number;
  dominance_multiplier: number;
  category_share: number;
  category_protocols: number;
}

/** A protocol whose token already trades: the market's own value, not a model's. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
  fdv_tvl: number | null;
}

/** The fitted launch-odds model: its weights, its standardisation, and its held-out score. */
export interface OddsFit {
  features: string[];
  weights: number[];
  intercept: number;
  means: number[];
  sds: number[];
  auc: number;
  brier: number;
  base_rate: number;
}

/** The fitted size curve: its slope, its error, and its held-out test against a flat multiple. */
export interface SizeCurve {
  slope: number;
  slope_se: number;
  n: number;
  held_out_rmse_plain: number;
  held_out_rmse_adjusted: number;
  market_ref_tvl_usd: number;
}

/** One protocol's disposition in the snapshot: ranked, live, or excluded with its reason. */
export interface AccountingEntry {
  slug: string;
  disposition: 'ranked' | 'live-token' | 'excluded';
  reason: string;
}

/** Everything the dashboard renders: the board, the live set, and the model behind them. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  market_multiple: number;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  odds: OddsFit;
  size_curve: SizeCurve;
  coverage: {
    total: number;
    ranked: number;
    live_token: number;
    excluded: number;
    excluded_by_reason: Record<string, number>;
  };
  accounting: AccountingEntry[];
  rows: RadarRow[];
  live: LiveRow[];
}

/** The snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** `value` when it is a finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** The middle of a list of numbers, or null for an empty list. */
function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const ordered = [...values].sort((a, b) => a - b);
  const mid = Math.floor(ordered.length / 2);
  return ordered.length % 2 === 1 ? ordered[mid]! : (ordered[mid - 1]! + ordered[mid]!) / 2;
}

/** A small deterministic generator (mulberry32): the held-out folds are the same every run. */
function rng(seed: number): () => number {
  return function () {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The logistic curve, guarded against overflow. */
function sigmoid(z: number): number {
  return 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));
}

/**
 * The comparable multiples of this snapshot, worked out when the program runs. For each category,
 * the median FDV/TVL (market cap over TVL) of its live-token protocols, and the market-wide median
 * as the fallback. Nothing about any category is fixed in advance: the numbers come from the data.
 */
export function comparableMultiples(
  snapshot: Snapshot,
  model: ModelConstants,
): { byCategory: Map<string, number>; market: number } {
  const ratiosByCategory = new Map<string, number[]>();
  const allRatios: number[] = [];
  for (const p of snapshot.protocols) {
    if (p.mcap_usd === null || p.tvl_usd <= 0) continue;
    const ratio = p.mcap_usd / p.tvl_usd;
    if (!Number.isFinite(ratio) || ratio <= 0) continue;
    allRatios.push(ratio);
    const key = p.category ?? 'Other';
    const list = ratiosByCategory.get(key) ?? [];
    list.push(ratio);
    ratiosByCategory.set(key, list);
  }
  const clamp = (v: number): number => Math.min(model.multiple_cap, Math.max(model.multiple_floor, v));
  const market = clamp(median(allRatios) ?? 0.2);
  const byCategory = new Map<string, number>();
  for (const [key, list] of ratiosByCategory) {
    if (list.length < model.min_peers) continue;
    const m = median(list);
    if (m !== null) byCategory.set(key, clamp(m));
  }
  return { byCategory, market };
}

/** Whole days from `listedAt` to `asOf`, never below zero; null when either date is missing or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const start = Date.parse(`${listedAt}T00:00:00Z`);
  const end = Date.parse(`${asOf}T00:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  return Math.max(0, Math.floor((end - start) / DAY_MS));
}

/** One category's standing in the snapshot: its total TVL and how many protocols it holds. */
export interface CategoryStats {
  total_tvl: number;
  protocols: number;
}

/**
 * Every category's standing, from ALL of the snapshot's protocols — live-token and pre-token
 * alike, a missing category counted as 'Other'. The dominance signal reads these totals, so a
 * protocol's share is its standing in its own market, not a hand-picked rank.
 */
export function categoryStats(snapshot: Snapshot): Map<string, CategoryStats> {
  const stats = new Map<string, CategoryStats>();
  for (const p of snapshot.protocols) {
    const key = p.category ?? 'Other';
    const entry = stats.get(key) ?? { total_tvl: 0, protocols: 0 };
    entry.total_tvl += p.tvl_usd;
    entry.protocols += 1;
    stats.set(key, entry);
  }
  return stats;
}

/** The live-token protocols' indices: the peers the size curve and the odds model learn from. */
function liveIndices(snapshot: Snapshot): number[] {
  const out: number[] = [];
  snapshot.protocols.forEach((p, i) => {
    if (p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0) out.push(i);
  });
  return out;
}

/**
 * The within-category slope of log(FDV/TVL) on log(TVL), from the live peers of categories with
 * at least three live peers: the category means are taken out first, so the slope is the size
 * effect inside a category, not the mix of categories. Its standard error comes from the same
 * demeaned regression.
 */
function feSlope(snapshot: Snapshot, rows: number[]): { slope: number; se: number; n: number } {
  const byCat = new Map<string, number[]>();
  for (const i of rows) {
    const key = snapshot.protocols[i]!.category ?? 'Other';
    const list = byCat.get(key) ?? [];
    list.push(i);
    byCat.set(key, list);
  }
  const usable = [...byCat.values()].filter((list) => list.length >= 3);
  let sxy = 0;
  let sxx = 0;
  let n = 0;
  for (const list of usable) {
    const mx = list.reduce((s, i) => s + Math.log10(snapshot.protocols[i]!.tvl_usd), 0) / list.length;
    const my =
      list.reduce((s, i) => s + Math.log10(snapshot.protocols[i]!.mcap_usd! / snapshot.protocols[i]!.tvl_usd), 0) / list.length;
    for (const i of list) {
      const dx = Math.log10(snapshot.protocols[i]!.tvl_usd) - mx;
      const dy = Math.log10(snapshot.protocols[i]!.mcap_usd! / snapshot.protocols[i]!.tvl_usd) - my;
      sxy += dx * dy;
      sxx += dx * dx;
      n++;
    }
  }
  const slope = sxx > 0 ? sxy / sxx : 0;
  let rss = 0;
  for (const list of usable) {
    const mx = list.reduce((s, i) => s + Math.log10(snapshot.protocols[i]!.tvl_usd), 0) / list.length;
    const my =
      list.reduce((s, i) => s + Math.log10(snapshot.protocols[i]!.mcap_usd! / snapshot.protocols[i]!.tvl_usd), 0) / list.length;
    for (const i of list) {
      const dx = Math.log10(snapshot.protocols[i]!.tvl_usd) - mx;
      const dy = Math.log10(snapshot.protocols[i]!.mcap_usd! / snapshot.protocols[i]!.tvl_usd) - my;
      const r = dy - slope * dx;
      rss += r * r;
    }
  }
  const df = Math.max(1, n - usable.length - 1);
  const se = sxx > 0 ? Math.sqrt(rss / df / sxx) : 0;
  return { slope, se, n };
}

/** The size curve of this snapshot, fitted when the program runs, and its held-out test. */
export function fitSizeCurve(
  snapshot: Snapshot,
  model: ModelConstants,
  multiples: { byCategory: Map<string, number>; market: number },
): SizeCurve & { byCategory: Map<string, { multiple: number; ref_tvl: number }> } {
  const live = liveIndices(snapshot);
  const { slope, se, n } = feSlope(snapshot, live);
  const byCategory = new Map<string, { multiple: number; ref_tvl: number }>();
  for (const [key, multiple] of multiples.byCategory) {
    const tvls = live.filter((i) => (snapshot.protocols[i]!.category ?? 'Other') === key).map((i) => snapshot.protocols[i]!.tvl_usd);
    const ref = median(tvls);
    if (ref !== null) byCategory.set(key, { multiple, ref_tvl: ref });
  }
  const marketRef = median(live.map((i) => snapshot.protocols[i]!.tvl_usd)) ?? 1;
  // Held out, twice over in five folds: does the size curve predict a live peer's log(FDV/TVL)
  // better than its category's flat median? The folds are a seeded shuffle, the same every run.
  const rand = rng(777);
  const order = [...live];
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  const folds: number[][] = Array.from({ length: 5 }, () => []);
  order.forEach((v, i) => folds[i % 5]!.push(v));
  let sqPlain = 0;
  let sqAdjusted = 0;
  let count = 0;
  for (let k = 0; k < 5; k++) {
    const test = folds[k]!;
    const train = folds.flatMap((f, j) => (j === k ? [] : f));
    const ratiosByCat = new Map<string, number[]>();
    const allRatios: number[] = [];
    for (const i of train) {
      const p = snapshot.protocols[i]!;
      const r = p.mcap_usd! / p.tvl_usd;
      allRatios.push(r);
      const key = p.category ?? 'Other';
      const list = ratiosByCat.get(key) ?? [];
      list.push(r);
      ratiosByCat.set(key, list);
    }
    const catMed = new Map<string, number>();
    for (const [key, list] of ratiosByCat) {
      if (list.length < model.min_peers) continue;
      const m = median(list);
      if (m !== null) catMed.set(key, m);
    }
    const mkt = median(allRatios) ?? 0.2;
    const fe = feSlope(snapshot, train);
    const refTvl = new Map<string, number>();
    for (const key of catMed.keys()) {
      const tvs = train.filter((i) => (snapshot.protocols[i]!.category ?? 'Other') === key).map((i) => snapshot.protocols[i]!.tvl_usd);
      const ref = median(tvs);
      if (ref !== null) refTvl.set(key, ref);
    }
    const mktRef = median(train.map((i) => snapshot.protocols[i]!.tvl_usd)) ?? 1;
    for (const i of test) {
      const p = snapshot.protocols[i]!;
      const actual = Math.log10(p.mcap_usd! / p.tvl_usd);
      const key = p.category ?? 'Other';
      const cm = catMed.get(key);
      const base = cm !== undefined ? cm : mkt;
      const ref = cm !== undefined ? (refTvl.get(key) ?? mktRef) : mktRef;
      const plain = Math.log10(Math.min(model.multiple_cap, Math.max(model.multiple_floor, base)));
      const factor = Math.min(model.size_adjust_cap, Math.max(model.size_adjust_floor, Math.pow(Math.max(p.tvl_usd, 1) / ref, fe.slope)));
      const adjusted = Math.log10(Math.min(model.multiple_cap, Math.max(model.multiple_floor, base * factor)));
      sqPlain += (actual - plain) ** 2;
      sqAdjusted += (actual - adjusted) ** 2;
      count++;
    }
  }
  return {
    slope,
    slope_se: se,
    n,
    held_out_rmse_plain: Math.sqrt(sqPlain / Math.max(1, count)),
    held_out_rmse_adjusted: Math.sqrt(sqAdjusted / Math.max(1, count)),
    market_ref_tvl_usd: marketRef,
    byCategory,
  };
}

/** One row's size-adjusted multiple: its category median, moved along the fitted curve. */
export function sizeAdjustedMultiple(
  protocol: SnapshotProtocol,
  model: ModelConstants,
  curve: { slope: number; byCategory: Map<string, { multiple: number; ref_tvl: number }>; market_ref_tvl_usd: number },
  marketMultiple: number,
): { multiple: number; raw: number; factor: number; source: 'category' | 'market' } {
  const key = protocol.category ?? 'Other';
  const entry = curve.byCategory.get(key);
  const raw = entry !== undefined ? entry.multiple : marketMultiple;
  const ref = entry !== undefined ? entry.ref_tvl : curve.market_ref_tvl_usd;
  const source = entry !== undefined ? 'category' : 'market';
  const factor = Math.min(model.size_adjust_cap, Math.max(model.size_adjust_floor, Math.pow(Math.max(protocol.tvl_usd, 1) / ref, curve.slope)));
  const multiple = Math.min(model.multiple_cap, Math.max(model.multiple_floor, raw * factor));
  return { multiple, raw, factor, source };
}

/** The launch-odds model's features, in order. */
export const ODDS_FEATURES = [
  'log_tvl',
  'log_age',
  'chains',
  'category_multiple',
  'category_token_rate',
  'age_missing',
  'versioned_name',
  'name_length',
] as const;

/** A name that ends in a release marker is a pool of another protocol, not a protocol of its own. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** One category's smoothed token rate, from a set of protocol indices: (live + 1) / (n + 5). */
interface CategoryRates {
  map: Map<string, number>;
  fallback: number;
}

function categoryRateMap(snapshot: Snapshot, rows: number[]): CategoryRates {
  const counts = new Map<string, { n: number; pos: number }>();
  let totalPos = 0;
  for (const i of rows) {
    const p = snapshot.protocols[i]!;
    const key = p.category ?? 'Other';
    const e = counts.get(key) ?? { n: 0, pos: 0 };
    e.n += 1;
    if (!isPreToken(p)) {
      e.pos += 1;
      totalPos += 1;
    }
    counts.set(key, e);
  }
  const out = new Map<string, number>();
  for (const [key, e] of counts) out.set(key, (e.pos + 1) / (e.n + 5));
  return { map: out, fallback: (totalPos + 1) / (rows.length + 5) };
}

/** One protocol's odds features, against the category multiples and a rate map. */
function oddsFeatures(
  asOf: string,
  p: SnapshotProtocol,
  multiples: { byCategory: Map<string, number>; market: number },
  rateMap: CategoryRates,
): number[] {
  const age = ageDays(asOf, p.listed_at);
  const key = p.category ?? 'Other';
  return [
    Math.log10(Math.max(p.tvl_usd, 1)),
    Math.log1p(age ?? 365),
    p.chains.length,
    multiples.byCategory.get(key) ?? multiples.market,
    rateMap.map.get(key) ?? rateMap.fallback,
    age === null ? 1 : 0,
    VERSIONED.test(p.name) ? 1 : 0,
    p.name.length,
  ];
}

/** One logistic fit by gradient descent, standardised on its training rows. */
function trainOdds(
  snapshot: Snapshot,
  rows: number[],
  multiples: { byCategory: Map<string, number>; market: number },
  rateMap: CategoryRates,
  model: ModelConstants,
): { weights: number[]; intercept: number; means: number[]; sds: number[] } {
  const X = rows.map((i) => oddsFeatures(snapshot.as_of, snapshot.protocols[i]!, multiples, rateMap));
  const d = ODDS_FEATURES.length;
  const means = Array(d).fill(0);
  const sds = Array(d).fill(0);
  for (const r of X) for (let j = 0; j < d; j++) means[j] += r[j]! / X.length;
  for (const r of X) for (let j = 0; j < d; j++) sds[j] += (r[j]! - means[j]!) ** 2 / X.length;
  for (let j = 0; j < d; j++) sds[j] = Math.sqrt(sds[j]!) || 1;
  const weights = Array(d).fill(0);
  let intercept = 0;
  for (let it = 0; it < model.odds_iters; it++) {
    const gw = Array(d).fill(0);
    let gb = 0;
    for (let ri = 0; ri < X.length; ri++) {
      const z = X[ri]!.map((v, j) => (v - means[j]!) / sds[j]!);
      const pr = sigmoid(z.reduce((s, v, j) => s + v * weights[j]!, 0) + intercept);
      const err = pr - (isPreToken(snapshot.protocols[rows[ri]!]!) ? 0 : 1);
      for (let j = 0; j < d; j++) gw[j] += (err * z[j]!) / X.length;
      gb += err / X.length;
    }
    for (let j = 0; j < d; j++) weights[j] -= model.odds_lr * (gw[j]! + (model.odds_lambda * weights[j]!) / X.length);
    intercept -= model.odds_lr * gb;
  }
  return { weights, intercept, means, sds };
}

/** The fitted odds of one protocol under a trained model. */
function oddsPredict(
  asOf: string,
  p: SnapshotProtocol,
  fit: { weights: number[]; intercept: number; means: number[]; sds: number[] },
  multiples: { byCategory: Map<string, number>; market: number },
  rateMap: CategoryRates,
): number {
  const f = oddsFeatures(asOf, p, multiples, rateMap);
  const z = f.map((v, j) => (v - fit.means[j]!) / fit.sds[j]!);
  return sigmoid(z.reduce((s, v, j) => s + v * fit.weights[j]!, 0) + fit.intercept);
}

/** The area under the ROC curve of held-out scores against their labels. */
function auc(scores: number[], labels: number[]): number {
  const pos: number[] = [];
  const neg: number[] = [];
  scores.forEach((s, i) => (labels[i] === 1 ? pos : neg).push(s));
  if (pos.length === 0 || neg.length === 0) return 0.5;
  let wins = 0;
  let ties = 0;
  for (const p of pos) for (const n of neg) {
    if (p > n) wins++;
    else if (p === n) ties++;
  }
  return (wins + 0.5 * ties) / (pos.length * neg.length);
}

/**
 * The launch-odds model of this snapshot: a logistic regression on all 758 protocols, target
 * "carries a token", fitted when the program runs, and its five-fold held-out score. The folds
 * are a seeded shuffle, the same every run, and each fold's category token rate is counted from
 * its training rows only, so no test row's own label leaks into its rate.
 */
export function fitOdds(
  snapshot: Snapshot,
  model: ModelConstants,
  multiples: { byCategory: Map<string, number>; market: number },
): OddsFit {
  const all = snapshot.protocols.map((_, i) => i);
  const baseRate = snapshot.protocols.reduce((s, p) => s + (isPreToken(p) ? 0 : 1), 0) / Math.max(1, snapshot.protocols.length);
  const rand = rng(20261213);
  const order = [...all];
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  const folds: number[][] = Array.from({ length: 5 }, () => []);
  order.forEach((v, i) => folds[i % 5]!.push(v));
  const heldP: number[] = [];
  const heldY: number[] = [];
  for (let k = 0; k < 5; k++) {
    const test = folds[k]!;
    const train = folds.flatMap((f, j) => (j === k ? [] : f));
    const rateMap = categoryRateMap(snapshot, train);
    const fit = trainOdds(snapshot, train, multiples, rateMap, model);
    for (const i of test) {
      heldP.push(oddsPredict(snapshot.as_of, snapshot.protocols[i]!, fit, multiples, rateMap));
      heldY.push(isPreToken(snapshot.protocols[i]!) ? 0 : 1);
    }
  }
  const brier = heldP.reduce((s, p, i) => s + (p - heldY[i]!) ** 2, 0) / Math.max(1, heldP.length);
  const fullRateMap = categoryRateMap(snapshot, all);
  const full = trainOdds(snapshot, all, multiples, fullRateMap, model);
  return {
    features: [...ODDS_FEATURES],
    weights: full.weights,
    intercept: full.intercept,
    means: full.means,
    sds: full.sds,
    auc: auc(heldP, heldY),
    brier,
    base_rate: baseRate,
  };
}

/** The fitted odds of one protocol under the full-data odds model. */
export function launchOdds(
  asOf: string,
  p: SnapshotProtocol,
  fit: OddsFit,
  multiples: { byCategory: Map<string, number>; market: number },
  rateMap: CategoryRates,
): number {
  return oddsPredict(asOf, p, fit, multiples, rateMap);
}

/** Every multiplier and the expected value one protocol earns under `model`. */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  model: ModelConstants,
  multiples: { byCategory: Map<string, number>; market: number },
  stats: Map<string, CategoryStats>,
  fitted: {
    curve: { slope: number; byCategory: Map<string, { multiple: number; ref_tvl: number }>; market_ref_tvl_usd: number };
    odds: OddsFit;
    rateMap: CategoryRates;
  },
): {
  implied: number;
  valueIfLaunched: number;
  odds: number;
  multiple: number;
  rawMultiple: number;
  sizeFactor: number;
  source: 'category' | 'market';
  growthPct: number;
  growthMult: number;
  maturityMult: number;
  breadthMult: number;
  dominanceMult: number;
  categoryShare: number;
  categoryProtocols: number;
  age: number | null;
} {
  const age = ageDays(asOf, protocol.listed_at);
  const sized = sizeAdjustedMultiple(protocol, model, fitted.curve, multiples.market);
  const multiple = sized.multiple;
  const source = sized.source;
  const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, finite(protocol.change_7d, 0)));
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const ageForModel = age ?? model.unknown_age_days;
  const maturityMult =
    model.maturity_floor +
    (Math.min(Math.max(ageForModel, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
  const extraChains = Math.min(Math.max(protocol.chains.length - 1, 0), model.breadth_max);
  const breadthMult = 1 + model.breadth_step * extraChains;
  const stat = stats.get(protocol.category ?? 'Other');
  const categoryProtocols = stat?.protocols ?? 0;
  const categoryShare = stat !== undefined && stat.total_tvl > 0 ? protocol.tvl_usd / stat.total_tvl : 0;
  const dominanceMult =
    categoryProtocols >= model.dominance_min_peers ? 1 + model.dominance_weight * categoryShare : 1.0;
  const valueIfLaunched = Math.max(
    1,
    Math.round(protocol.tvl_usd * multiple * growthMult * maturityMult * breadthMult * dominanceMult),
  );
  const odds = launchOdds(asOf, protocol, fitted.odds, multiples, fitted.rateMap);
  const implied = Math.max(1, Math.round(valueIfLaunched * odds));
  return {
    implied,
    valueIfLaunched,
    odds,
    multiple,
    rawMultiple: sized.raw,
    sizeFactor: sized.factor,
    source,
    growthPct,
    growthMult,
    maturityMult,
    breadthMult,
    dominanceMult,
    categoryShare,
    categoryProtocols,
    age,
  };
}

/** Categories the watchlist's own rule keeps off it: wrapped, staked, bridged, exchange products. */
const EXCLUDED_CATEGORIES = new Set([
  'CEX',
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
]);

/** Exchange names a protocol name must not begin with, per the watchlist's rule. */
const EXCHANGE_NAMES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

/** True when the snapshot records no token for the protocol at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/**
 * True when the board may rank a protocol: pre-token, and not a wrapped, staked, bridged or
 * exchange product under the watchlist's own rule — its category, a whole word in its name, a
 * version marker, or an exchange's name at its start. Watchlist rows are always ranked; this rule
 * decides the early rows below the floor.
 */
export function isRankable(p: SnapshotProtocol): boolean {
  if (!isPreToken(p)) return false;
  if (EXCLUDED_CATEGORIES.has(p.category ?? '')) return false;
  if (VERSIONED.test(p.name)) return false;
  if (/\b(wrapped|staked|staking)\b/i.test(p.name)) return false;
  const lower = p.name.toLowerCase();
  for (const exchange of EXCHANGE_NAMES) {
    const name = exchange.toLowerCase();
    if (lower === name || lower.startsWith(`${name} `)) return false;
  }
  return true;
}

/** Why a pre-token protocol is not rankable, or null when it is — the accounting's reason. */
export function exclusionReason(p: SnapshotProtocol): string | null {
  if (!isPreToken(p)) return null;
  if (EXCLUDED_CATEGORIES.has(p.category ?? '')) return `category ${p.category} is not ranked`;
  if (VERSIONED.test(p.name)) return 'versioned name is a pool, not a protocol';
  if (/\b(wrapped|staked|staking)\b/i.test(p.name)) return 'wrapped or staked product';
  const lower = p.name.toLowerCase();
  for (const exchange of EXCHANGE_NAMES) {
    const name = exchange.toLowerCase();
    if (lower === name || lower.startsWith(`${name} `)) return 'exchange product';
  }
  return null;
}

/** The snapshot's protocols keyed by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/** The board: every watchlist slug plus the early rows, scored and ranked 1..n. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const multiples = comparableMultiples(snapshot, model);
  const stats = categoryStats(snapshot);
  const curve = fitSizeCurve(snapshot, model, multiples);
  const odds = fitOdds(snapshot, model, multiples);
  const rateMap = categoryRateMap(snapshot, snapshot.protocols.map((_, i) => i));
  const fitted = { curve, odds, rateMap };
  const index = bySlug(snapshot.protocols);
  const chosen = new Map<string, SnapshotProtocol>();
  // The watchlist is the floor. Every slug goes in, even one the snapshot no longer carries (it
  // cannot, but the board's coverage is the gate's row and is never gambled on a missing record).
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // The early radar: every other rankable pre-token protocol, strongest TVL first, capped. A
  // chosen protocol stays chosen; the early rows never replace a watchlist row. The watchlist
  // is the floor, not the ceiling: twenty rankable protocols sit at or above it and are not on
  // it, so the floor filter that radar-3 used here would have hidden them.
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p))
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0, EARLY_CAP);
  for (const p of early) chosen.set(p.slug, p);

  // How many live peers stand behind each category's multiple, for the detail view.
  const peerCounts = new Map<string, number>();
  for (const p of snapshot.protocols) {
    if (p.mcap_usd === null || p.tvl_usd <= 0) continue;
    const key = p.category ?? 'Other';
    peerCounts.set(key, (peerCounts.get(key) ?? 0) + 1);
  }

  const scored = [...chosen.values()].map((p) => {
    const v = impliedValue(p, snapshot.as_of, model, multiples, stats, fitted);
    const peers = v.source === 'category' ? (peerCounts.get(p.category ?? 'Other') ?? 0) : 0;
    return { protocol: p, value: v, peers };
  });
  scored.sort((a, b) => b.value.implied - a.value.implied || (a.protocol.slug < b.protocol.slug ? -1 : a.protocol.slug > b.protocol.slug ? 1 : 0));
  return scored.map((s, i) => {
    const econ = farmEconomics(s.protocol, s.value.age, model);
    const verdict: 'Farm' | 'Consider' | 'Watch' =
      s.value.odds >= model.farm_odds && s.value.implied >= model.farm_score_usd
        ? 'Farm'
        : s.value.odds >= model.consider_odds && s.value.implied >= model.consider_score_usd
          ? 'Consider'
          : 'Watch';
    return {
      rank: i + 1,
      slug: s.protocol.slug,
      name: s.protocol.name,
      category: s.protocol.category,
      chains: s.protocol.chains,
      tvl_usd: s.protocol.tvl_usd,
      change_7d: s.protocol.change_7d,
      mcap_usd: s.protocol.mcap_usd,
      listed_at: s.protocol.listed_at,
      gecko_id: s.protocol.gecko_id,
      symbol: s.protocol.symbol,
      token_status: 'pre-token',
      age_days: s.value.age,
      implied_value_usd: s.value.implied,
      farm_verdict: verdict,
      farm_cost_usd: econ.cost_usd,
      farm_gas_usd: econ.gas_usd,
      farm_lockup_usd: econ.lockup_usd,
      farm_weeks: econ.weeks,
      farm_hours: econ.hours,
      model: {
        category_multiple: s.value.multiple,
        category_multiple_raw: s.value.rawMultiple,
        size_factor: s.value.sizeFactor,
        comparable_peers: s.peers,
        multiple_source: s.value.source,
        value_if_launched_usd: s.value.valueIfLaunched,
        launch_odds: s.value.odds,
        growth_pct: s.value.growthPct,
        growth_multiplier: s.value.growthMult,
        maturity_multiplier: s.value.maturityMult,
        breadth_multiplier: s.value.breadthMult,
        dominance_multiplier: s.value.dominanceMult,
        category_share: s.value.categoryShare,
        category_protocols: s.value.categoryProtocols,
        age_days: s.value.age,
      },
      farm_steps: farmSteps(s.protocol, s.value.age).map(stepText),
    };
  });
}

/** One farm step as a single string: the action, then its cost and time, 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The protocol's first chain, or a neutral phrase when it names none. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** The capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** The hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/**
 * The category's one action, picked from a table of patterns: the first pattern the category
 * matches wins, so a protocol is farmed the way its own kind is farmed. No name is special-cased.
 */
const ACTION_TABLE: Array<{ test: (category: string) => boolean; action: (name: string, capital: number, chain: string) => string }> = [
  {
    test: (c) => c.includes('lend') || c.includes('cdp') || c.includes('collateral'),
    action: (name, capital, chain) => `Supply $${capital} of USDC to ${name} on ${chain} and keep the position open.`,
  },
  {
    test: (c) => c.includes('dex') || c.includes('yield') || c.includes('leveraged farm'),
    action: (name, capital, chain) => `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} and keep the position open.`,
  },
  {
    test: (c) => c.includes('bridge'),
    action: (name, capital, chain) => `Bridge $${capital} of USDC to ${chain} through ${name} and use the bridged funds in its app.`,
  },
  {
    test: (c) => c.includes('staking') || c.includes('restak'),
    action: (name, capital, chain) => `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt.`,
  },
  {
    test: (c) => c.includes('perpetual') || c.includes('derivative') || c.includes('perp'),
    action: (name, capital, chain) => `Deposit $${capital} of USDC as margin on ${name} and open one small hedge.`,
  },
  {
    test: (c) => c.includes('prediction'),
    action: (name, capital, chain) => `Fund $${capital} and place one market position on ${name}.`,
  },
  {
    test: (c) => c.includes('curator') || c.includes('allocator'),
    action: (name, capital, chain) => `Deposit $${capital} into a ${name} vault on ${chain} and keep the shares.`,
  },
  {
    test: (c) => c.includes('stable'),
    action: (name, capital, chain) => `Mint or deposit $${capital} of the stable asset through ${name} on ${chain}.`,
  },
  {
    test: (c) => c.includes('rwa'),
    action: (name, capital, chain) => `Mint $${capital} of the protocol's yield asset on ${chain} and hold it.`,
  },
  {
    test: (c) => c.includes('insurance'),
    action: (name, capital, chain) => `Buy $${capital} of cover from ${name} on ${chain} and keep the policy.`,
  },
];

/** The category's action for one protocol, from the table, or the plain deposit fallback. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const category = (p.category ?? '').toLowerCase();
  for (const entry of ACTION_TABLE) {
    if (entry.test(category)) return entry.action(p.name, capital, chain);
  }
  return `Deposit $${capital} of USDC into ${p.name} on ${chain} and keep the position open.`;
}

/**
 * The category's weekly action, picked from a table of patterns parallel to ACTION_TABLE: the
 * first pattern the category matches wins, so the weekly habit fits how its own kind is farmed.
 * One small repeatable action a week keeps the position counted in fresh snapshots.
 */
const WEEKLY_TABLE: Array<{ test: (category: string) => boolean; action: (name: string, capital: number, chain: string) => string }> = [
  {
    test: (c) => c.includes('lend') || c.includes('cdp') || c.includes('collateral'),
    action: (name) => `Each week, top up or trim your supplied collateral on ${name} by a small amount so the position stays active.`,
  },
  {
    test: (c) => c.includes('dex') || c.includes('yield') || c.includes('leveraged farm'),
    action: (name) => `Each week, claim or reinvest a small share of the fees your liquidity position on ${name} earned.`,
  },
  {
    test: (c) => c.includes('bridge'),
    action: (name, _capital, chain) => `Each week, bridge a small amount of USDC to ${chain} through ${name} and use it in its app.`,
  },
  {
    test: (c) => c.includes('staking') || c.includes('restak'),
    action: (name) => `Each week, check your staking rewards on ${name} and restake a small amount of what you earned.`,
  },
  {
    test: (c) => c.includes('perpetual') || c.includes('derivative') || c.includes('perp'),
    action: (name) => `Each week, open and close one small hedged trade on ${name} to keep the account active.`,
  },
  {
    test: (c) => c.includes('prediction'),
    action: (name) => `Each week, place one small position on a fresh market on ${name}.`,
  },
  {
    test: (c) => c.includes('curator') || c.includes('allocator'),
    action: (name) => `Each week, check your vault shares on ${name} and move a small amount into the vault.`,
  },
  {
    test: (c) => c.includes('stable'),
    action: (name, _capital, chain) => `Each week, mint or deposit a small amount of the stable asset through ${name} on ${chain}.`,
  },
  {
    test: (c) => c.includes('rwa'),
    action: (name) => `Each week, check the yield your asset on ${name} earned and hold the position for another week.`,
  },
  {
    test: (c) => c.includes('insurance'),
    action: (name) => `Each week, review your cover on ${name} and renew or extend it before it lapses.`,
  },
];

/** The category's weekly action for one protocol, from the table, or the plain fallback. */
function weeklyFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const category = (p.category ?? '').toLowerCase();
  for (const entry of WEEKLY_TABLE) {
    if (entry.test(category)) return entry.action(p.name, capital, chain);
  }
  return `Each week, make one small deposit, swap or vote on ${p.name} so the position shows fresh activity.`;
}

/**
 * A protocol's farm plan: eight steps, each an action with a cost and a time. Every step is
 * derived from the protocol's own record (category, chains, TVL, age), never a hand-written list.
 * The eighth step unwinds the position, so the plan ends the way it began: with an exit.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  return [
    {
      text: `Use a fresh wallet that holds only the $${capital} you plan to farm, and keep its seed phrase offline.`,
      cost: 'under $3 of gas for the first transaction',
      time: '5 minutes',
    },
    {
      text: actionFor(p, capital, chain),
      cost: `$${capital} of capital and about $${capital >= 150 ? 8 : 4} of gas`,
      time: '15 minutes to set up',
    },
    {
      text: weeklyFor(p, capital, chain),
      cost: 'about $2 of gas a week',
      time: '10 minutes a week',
    },
    {
      text: `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: `Open ${p.name}'s points or rewards page on ${chain} and write down what it counts before you withdraw.`,
      cost: 'no fee to check',
      time: '10 minutes',
    },
    {
      text: `Claim only from the link the protocol itself publishes, and never pay anyone to claim for you.`,
      cost: 'the claim gas only, never a fee to a stranger',
      time: '10 minutes',
    },
    {
      text: `Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it.`,
      cost: 'nothing but the log',
      time: '5 minutes',
    },
    {
      text: `Unwind by reversing the deposit on ${chain} once the claim is done or the position has served its purpose, and keep the farm log for the next protocol.`,
      cost: 'the gas of one exit transaction',
      time: '10 minutes',
    },
  ];
}

/**
 * What one farm position costs and how long it takes, from the same derivations as the plan:
 * gas for the wallet, the deposit, each week of activity and the claim, plus the capital's
 * lockup cost at the T-bill rate over the hold. The upside is the row's expected value; the
 * cost is what a farmer actually pays, so the two can be read side by side.
 */
export function farmEconomics(
  p: SnapshotProtocol,
  age: number | null,
  model: ModelConstants,
): { cost_usd: number; hours: number; gas_usd: number; lockup_usd: number; weeks: number } {
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const weeks = Math.ceil(hold / 7);
  const gas = 3 + (capital >= 150 ? 8 : 4) + 2 * weeks + 3;
  const lockup = (capital * model.tbill_rate * hold) / 365;
  const minutes = 5 + 15 + 10 * weeks + 10 + 10 + 5 + 10;
  return {
    cost_usd: Math.round((gas + lockup) * 100) / 100,
    hours: Math.round((minutes / 60) * 10) / 10,
    gas_usd: gas,
    lockup_usd: Math.round(lockup * 100) / 100,
    weeks,
  };
}

/** The live-token protocols, by market cap, for the dashboard's Live token view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
      fdv_tvl: p.tvl_usd > 0 && p.mcap_usd !== null ? Math.round((p.mcap_usd / p.tvl_usd) * 1000) / 1000 : null,
    }));
}

/** A board row in the dashboard's compact form; the page derives the farm plan from it. */
export function radarRow(row: BoardRow): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    farm_verdict: row.farm_verdict,
    farm_cost_usd: row.farm_cost_usd,
    farm_gas_usd: row.farm_gas_usd,
    farm_lockup_usd: row.farm_lockup_usd,
    farm_weeks: row.farm_weeks,
    farm_hours: row.farm_hours,
    category_multiple: row.model.category_multiple,
    category_multiple_raw: row.model.category_multiple_raw,
    size_factor: row.model.size_factor,
    comparable_peers: row.model.comparable_peers,
    multiple_source: row.model.multiple_source,
    value_if_launched_usd: row.model.value_if_launched_usd,
    launch_odds: row.model.launch_odds,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    breadth_multiplier: row.model.breadth_multiplier,
    dominance_multiplier: row.model.dominance_multiplier,
    category_share: row.model.category_share,
    category_protocols: row.model.category_protocols,
  };
}

/** Every protocol's disposition in the snapshot, for the coverage panel and the dossier. */
export function accountFor(snapshot: Snapshot, boardSlugs: Set<string>): { coverage: RadarData['coverage']; accounting: AccountingEntry[] } {
  const accounting: AccountingEntry[] = [];
  const excludedByReason: Record<string, number> = {};
  let ranked = 0;
  let liveToken = 0;
  let excluded = 0;
  const ordered = [...snapshot.protocols].sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  for (const p of ordered) {
    if (boardSlugs.has(p.slug)) {
      accounting.push({ slug: p.slug, disposition: 'ranked', reason: 'on the board' });
      ranked++;
    } else if (!isPreToken(p)) {
      accounting.push({ slug: p.slug, disposition: 'live-token', reason: 'token already trades' });
      liveToken++;
    } else {
      const reason = exclusionReason(p);
      if (reason !== null) {
        accounting.push({ slug: p.slug, disposition: 'excluded', reason });
      } else if (p.tvl_usd >= snapshot.floor_usd) {
        accounting.push({ slug: p.slug, disposition: 'excluded', reason: 'at or above the floor but not on the watchlist' });
      } else {
        accounting.push({ slug: p.slug, disposition: 'excluded', reason: 'below the early cap' });
      }
      excluded++;
      const r = accounting[accounting.length - 1]!.reason;
      excludedByReason[r] = (excludedByReason[r] ?? 0) + 1;
    }
  }
  return {
    coverage: { total: snapshot.protocols.length, ranked, live_token: liveToken, excluded, excluded_by_reason: excludedByReason },
    accounting,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const multiples = comparableMultiples(snapshot, model);
  const curve = fitSizeCurve(snapshot, model, multiples);
  const odds = fitOdds(snapshot, model, multiples);
  const { coverage, accounting } = accountFor(snapshot, new Set(board.map((r) => r.slug)));
  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    market_multiple: Math.round(multiples.market * 1000) / 1000,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    odds,
    size_curve: {
      slope: curve.slope,
      slope_se: curve.slope_se,
      n: curve.n,
      held_out_rmse_plain: curve.held_out_rmse_plain,
      held_out_rmse_adjusted: curve.held_out_rmse_adjusted,
      market_ref_tvl_usd: curve.market_ref_tvl_usd,
    },
    coverage,
    accounting,
    rows: board.map(radarRow),
    live,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/**
 * Why a board is not one the gate will take, or null: coverage, size, ranks, order, one shared
 * implied value, and farm steps.
 */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  if (board.length < 100 || board.length > 4000) return `the board holds ${board.length} rows, outside 100..4000`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
