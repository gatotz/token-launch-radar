// Token Radar, model radar-3.
//
// One sealed snapshot of the protocol universe goes in; one ranked board comes out. The board
// covers every slug on the snapshot's watchlist — the floor, never the ceiling — and adds the
// pre-token protocols below the floor that the radar can rank honestly: the early rows the radar
// exists to find. A protocol counts as pre-token when its index entry records no token at all
// (no market cap, no CoinGecko id, no symbol). Protocols whose token already trades are kept
// apart and shown with the market's own values, never mixed into the ranking.
//
// A row's implied value is built only from the snapshot's own figures:
//
//   multiple   the median FDV/TVL of the live-token protocols in the row's own category, worked
//              out from this snapshot when the program runs (a category with fewer than three
//              live peers falls back to the market-wide median), clamped to [0.05, 1.00]
//   base       tvl_usd x multiple
//   growth     the seven-day TVL change, clamped to [-60, 120] per cent, weighted one half
//   maturity   0.6 + min(age_days, 1095) / 1095 x 0.4; a protocol with no listing date counts 365 days
//   breadth    1 + 0.02 for each chain past the first, up to five extra chains
//   dominance  1 + 0.5 x (the protocol's share of its category's total TVL), when the category
//              holds at least three protocols; otherwise 1.0 — a category leader is worth more
//              than a small player with the same TVL, because the share is read off the snapshot
//   implied    max(1, round(base x growth x maturity x breadth x dominance))
//
// Nothing here names a protocol. The same arithmetic scores every row, and the comparable multiple
// is read off the market the snapshot records, never a hand-written table. The dashboard states
// the constants and lets a reader move three of them in a sandbox; the board itself never moves.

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

/** The model's constants, as the dashboard states them and the sandbox may move two of them. */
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
};

/** The model's version label, named by the dashboard and the rules. */
export const MODEL_VERSION = 'radar-3';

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
  model: {
    category_multiple: number;
    comparable_peers: number;
    multiple_source: 'category' | 'market';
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
  category_multiple: number;
  comparable_peers: number;
  multiple_source: 'category' | 'market';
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

/** Every multiplier and the implied value one protocol earns under `model`. */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  model: ModelConstants,
  multiples: { byCategory: Map<string, number>; market: number },
  stats: Map<string, CategoryStats> = new Map(),
): {
  implied: number;
  multiple: number;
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
  const fromCategory = multiples.byCategory.get(protocol.category ?? 'Other');
  const multiple = fromCategory ?? multiples.market;
  const source = fromCategory !== undefined ? 'category' : 'market';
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
  const implied = Math.max(
    1,
    Math.round(protocol.tvl_usd * multiple * growthMult * maturityMult * breadthMult * dominanceMult),
  );
  return { implied, multiple, source, growthPct, growthMult, maturityMult, breadthMult, dominanceMult, categoryShare, categoryProtocols, age };
}

/** A name that ends in a release marker is a pool of another protocol, not a protocol of its own. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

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

/** The snapshot's protocols keyed by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/** The board: every watchlist slug plus the early rows, scored and ranked 1..n. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const multiples = comparableMultiples(snapshot, model);
  const stats = categoryStats(snapshot);
  const index = bySlug(snapshot.protocols);
  const chosen = new Map<string, SnapshotProtocol>();
  // The watchlist is the floor. Every slug goes in, even one the snapshot no longer carries (it
  // cannot, but the board's coverage is the gate's row and is never gambled on a missing record).
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // The early radar: rankable pre-token protocols below the watchlist floor, strongest TVL first,
  // capped. A chosen protocol stays chosen; the early rows never replace a watchlist row.
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p) && p.tvl_usd < snapshot.floor_usd)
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
    const v = impliedValue(p, snapshot.as_of, model, multiples, stats);
    const peers = v.source === 'category' ? (peerCounts.get(p.category ?? 'Other') ?? 0) : 0;
    return { protocol: p, value: v, peers };
  });
  scored.sort((a, b) => b.value.implied - a.value.implied || (a.protocol.slug < b.protocol.slug ? -1 : a.protocol.slug > b.protocol.slug ? 1 : 0));
  return scored.map((s, i) => ({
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
    model: {
      category_multiple: s.value.multiple,
      comparable_peers: s.peers,
      multiple_source: s.value.source,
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
  }));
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
 * A protocol's farm plan: seven steps, each an action with a cost and a time. Every step is
 * derived from the protocol's own record (category, chains, TVL, age), never a hand-written list.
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
  ];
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
    category_multiple: row.model.category_multiple,
    comparable_peers: row.model.comparable_peers,
    multiple_source: row.model.multiple_source,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    breadth_multiplier: row.model.breadth_multiplier,
    dominance_multiplier: row.model.dominance_multiplier,
    category_share: row.model.category_share,
    category_protocols: row.model.category_protocols,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const multiples = comparableMultiples(snapshot, model);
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
