interface Protocol {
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

interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: Protocol[];
  watchlist: string[];
}

// FDV/TVL assumptions proxy fee-generating capacity per dollar of TVL.
// Turnover and recurring fees earn higher multiples than custody or backing.
const families = {
  Lending: { multiple: 0.55, categories: ['Lending', 'Uncollateralized Lending', 'Collateral Markets'] },
  Exchanges: { multiple: 0.75, categories: ['Dexs', 'NFT Marketplace', 'OTC Marketplace'] },
  Custody: { multiple: 0.06, categories: ['CEX'] },
  Derivatives: { multiple: 0.90, categories: ['Derivatives', 'Interest Rate Derivatives', 'Options', 'Synthetics', 'Prediction Market'] },
  Yield: { multiple: 0.32, categories: ['Yield', 'Yield Aggregator', 'Farm', 'Leveraged Farming', 'Options Vault', 'Liquidity Manager', 'Onchain Capital Allocator', 'Risk Curators', 'Basis Trading', 'Indexes', 'CeDeFi'] },
  Bridges: { multiple: 0.12, categories: ['Bridge', 'Canonical Bridge', 'Cross Chain Bridge', 'Anchor BTC', 'Decentralized BTC'] },
  Staking: { multiple: 0.20, categories: ['Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'Restaking', 'Staking Pool', 'Token Locker'] },
  CDP: { multiple: 0.42, categories: ['CDP', 'CDP Manager', 'Collateral Management', 'Algo-Stables', 'Dual-Token Stablecoin'] },
  Payments: { multiple: 0.18, categories: ['Payments', 'Crypto Card Issuer', 'Stablecoin Issuer', 'Stablecoin Wrapper', 'Reserve Currency'] },
  'Real-world assets': { multiple: 0.24, categories: ['RWA'] },
  Other: { multiple: 0.28, categories: [] },
};
type Family = keyof typeof families;
const categories = new Map<string, Family>(
  (Object.keys(families) as Family[]).flatMap(family =>
    families[family].categories.map(category => [category, family] as const)),
);

const model = {
  changeMin: -30, changeMax: 30, changeWeight: 0.5,
  ageBase: 0.78, ageWeight: 0.30, ageCap: 1460, unknownAgeFactor: 0.85,
  chainWeight: 0.025, extraChainCap: 4,
};
const noRecordedToken = (p: Protocol) => p.gecko_id === null && p.symbol === null;
const excludedCategories = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
const exchangePrefix = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)/i;
const productWord = /\b(wrapped|staked|staking)\b/i;
const versionSuffix = /\s(v\d+(?:\.\d+)*|\d+(?:\.\d+)+)$/i;

function houseExclusionReasons(p: Protocol): string[] {
  const reasons: string[] = [];
  const name = p.name.trim();
  if (p.category !== null && excludedCategories.has(p.category)) reasons.push(`Excluded category: ${p.category}`);
  const product = name.match(productWord);
  if (product) reasons.push(`Product marker: ${product[0]}`);
  const exchange = name.match(exchangePrefix);
  if (exchange) reasons.push(`Exchange prefix: ${exchange[0]}`);
  const version = name.match(versionSuffix);
  if (version) reasons.push(`Version suffix: ${version[1]}`);
  return reasons;
}

function score(p: Protocol, asOf: string) {
  const family = categories.get(p.category ?? '') ?? 'Other';
  const multiple = families[family].multiple;
  const elapsed = (Date.parse(asOf) - Date.parse(p.listed_at ?? '')) / 86_400_000;
  const age_days = Number.isFinite(elapsed) ? Math.max(0, Math.floor(elapsed)) : null;
  const adjustedChange = Math.max(model.changeMin, Math.min(model.changeMax, p.change_7d ?? 0));
  const momentum = 1 + model.changeWeight * adjustedChange / 100;
  const track = age_days === null ? model.unknownAgeFactor :
    model.ageBase + model.ageWeight * Math.log1p(Math.min(age_days, model.ageCap)) / Math.log1p(model.ageCap);
  const breadth = 1 + model.chainWeight * Math.min(model.extraChainCap, Math.max(0, p.chains.length - 1));
  const value = p.tvl_usd * multiple * momentum * track * breadth;
  return { family, age_days, factors: { multiple, momentum, track, breadth }, value };
}

export function parseSnapshot(text: string): Snapshot {
  const snapshot = JSON.parse(text) as Snapshot;
  if (!snapshot || !Number.isFinite(Date.parse(snapshot.as_of)) ||
      !Array.isArray(snapshot.protocols) || !Array.isArray(snapshot.watchlist)) {
    throw new Error('Expected a dated protocol snapshot with a watchlist');
  }
  return snapshot;
}

export function buildRadar(snapshot: Snapshot) {
  const candidates = [];
  const setAside = [];
  for (const p of snapshot.protocols.filter(noRecordedToken)) {
    const reasons = houseExclusionReasons(p);
    if (reasons.length) {
      setAside.push({ slug: p.slug, name: p.name, category: p.category, reasons });
    } else {
      candidates.push({ protocol: p, ...score(p, snapshot.as_of) });
    }
  }
  const board = candidates.sort((a, b) => b.value - a.value ||
    (a.protocol.slug < b.protocol.slug ? -1 : Number(a.protocol.slug > b.protocol.slug)))
    .map(({ protocol, value, ...breakdown }, index) => ({
      ...protocol, ...breakdown, rank: index + 1,
      implied_value_usd: Math.max(1, Math.round(value)),
      farm_steps: farmSteps(protocol, breakdown.family),
    }));
  const live = snapshot.protocols.filter(p => !noRecordedToken(p))
    .map(({ name, slug, category, mcap_usd }) => ({ name, slug, category, mcap_usd }))
    .sort((a, b) => (b.mcap_usd ?? -1) - (a.mcap_usd ?? -1));
  const { as_of, source, floor_usd, watchlist } = snapshot;
  return { board, radar: { as_of, source, floor_usd, watchlist, model, families, rows: board, setAside, live } };
}

export function dataScript(radar: ReturnType<typeof buildRadar>['radar']): string {
  return `window.RADAR = ${JSON.stringify(radar)};\n`;
}

function farmSteps(p: Protocol, family: Family): string[] {
  const chain = p.chains[0] ?? 'a supported network';
  const destination = p.chains[1] ?? 'a supported destination';
  const budget = p.tvl_usd >= 100_000_000 ? '$100' : '$30';
  const tvl = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(p.tvl_usd);
  const entry = `Open ${p.name}'s official app and confirm the supported assets and exit route on ${chain}. The snapshot shows ${tvl} in TVL. Check the minimum before setting aside ${budget} for a pilot. Budget $0 and 10 minutes for these checks.`;
  const spot = [
    `Execute one swap you already need on ${p.name}, using up to ${budget} and a 0.5% slippage ceiling. Allow 10 minutes and up to $5 for fees.`,
    `If a matching pool exists, add up to ${budget} of liquidity and record your entry price. Limit network fees to $5 and spend 15 minutes checking both assets.`,
    'After 14 days, compare earned fees with holding the two assets outright. Allow 10 minutes for the comparison and up to $5 in network fees if you exit.',
  ];
  const venue = [
    `Find an order for a trade you already intend to make and compare the spread, fees and withdrawal minimum against your ${budget} cap. Spend 10 minutes and $0 on quotes.`,
    'Place a single small limit order, or use the venue’s supported fixed-price order if there is no order book. Allow 10 minutes and cap total fees at $5.',
    'After settlement, test delivery or withdrawal to your own wallet. Allow 15 minutes plus settlement time, with a $5 fee ceiling.',
  ];
  const playbooks: Record<Family, string[]> = {
    Lending: [
      `Supply up to ${budget} of a supported stable asset on ${chain}. Confirm withdrawals are enabled. Allow 15 minutes and $5 for approval and supply fees.`,
      'If collateralized borrowing is available, borrow at most 15% of the supplied value in the same denomination and retain it for repayment. Allow 10 minutes and budget up to $5 plus interest.',
      'Check utilization after seven days, repay principal and accrued interest, then redeem a small amount of collateral. Allow 15 minutes and up to $8 in network fees.',
    ],
    Exchanges: p.category === 'Dexs' ? spot : venue,
    Custody: venue,
    Derivatives: p.category === 'Prediction Market' ? [
      'Read the resolution rules for one market and note its close date and dispute window. Spend 10 minutes and $0 on research.',
      'Place a single outcome position using at most $5 of principal and a $2 fee ceiling. Allow 10 minutes to check the order and fill.',
      'Log the fill and check settlement at resolution. Allow 10 minutes and $3 in fees to close or redeem if eligible.',
    ] : [
      'Inspect contract size, collateral requirements and expiry or funding. Spend 15 minutes and $0 to compare one contract against an exposure you already hold.',
      `If a suitable hedge exists, use up to ${budget} of margin and offset only a small portion of the existing exposure without borrowing additional funds. Allow 15 minutes and $5 for fees, plus any premium or funding.`,
      'Review funding or expiry after 24 hours and close the hedge if its carrying cost exceeds your limit. Allow 10 minutes and cap closing fees at $5.',
    ],
    Yield: [
      `Choose a vault whose underlying asset you already hold. Deposit up to ${budget} after checking share pricing and withdrawal rules. Allow 15 minutes and $5 for fees.`,
      'Record share count and underlying value at entry and again after seven days. Spend 10 minutes and $0 to separate share-price growth from changes in the underlying asset.',
      'Request a small withdrawal and record the actual redemption amount and queue delay. Allow 15 minutes plus the queue time and budget up to $5 in fees.',
    ],
    Bridges: [
      `Quote a transfer from ${chain} to ${destination} for a payment or deposit you already need. Check the destination asset and minimum received. Spend 10 minutes and $0.`,
      `Route a test transfer of up to ${budget} to your own destination address. Allow 15 minutes plus finality and cap the combined network and relay fees at $5.`,
      'Confirm destination settlement and use the delivered funds for the intended transaction. Allow 10 minutes after finality and up to $3 in destination fees.',
    ],
    Staking: [
      `Stake up to ${budget} of the supported asset on ${chain} after verifying the unbonding period. Allow 15 minutes and $5 in network fees.`,
      'Hold the receipt or delegated position for 14 days and compare its redemption value against underlying stake. Budget $0 and five minutes a week to check.',
      'Submit a small unstake request to measure the exit delay, then log the final payout. Allow 15 minutes plus the unbonding period and up to $5 in fees.',
    ],
    CDP: [
      `Check the liquidation ratio and post up to ${budget} of supported collateral if the minimum permits. Allow 15 minutes and $5 in network fees.`,
      'If you mint debt, keep the collateral ratio above both 300% and twice the published liquidation ratio. Reserve the minted asset for repayment. Allow 10 minutes and $5 in fees plus interest.',
      'Check the ratio after seven days, burn the outstanding debt and reclaim the collateral. Allow 15 minutes and $8 in network fees.',
    ],
    Payments: [
      `Check funding and redemption minimums, then load up to ${budget} into a supported balance on ${chain}. Allow 15 minutes and cap fees at $5.`,
      'Send a small invoice payment or test a supported transfer between accounts you control. Allow 10 minutes and up to $3 for fees.',
      'Reconcile the receipt against the debited balance and redeem the unused funds if the minimum permits. Allow 15 minutes and $5 in fees.',
    ],
    'Real-world assets': [
      'Review access requirements, backing disclosures and the next redemption window. Allow 20 minutes and $0 to check whether the product is available to you.',
      `If eligible and the minimum permits it, subscribe with up to ${budget} and record the starting net asset value. Allocate 15 minutes and up to $5 in fees.`,
      'At the next published valuation, compare the reported return with the redemption quote, including fees. Allow 10 minutes and $0 for the check.',
    ],
    Other: [
      `Complete one core action on ${p.name}: use the primary workflow shown in the app, or its demo if there is no small position. Allow 15 minutes and cap funds at ${budget} and fees at $5.`,
      'Keep any supported position open for seven days and repeat one useful workflow the following week. Spend 10 minutes and budget up to $5 for the repeat action.',
      'Read one active proposal and leave feedback in the official governance forum if it is open. Allow 15 minutes and $0 for an offchain comment.',
    ],
  };
  const review = `Save the transaction IDs and check ${p.name}'s official rewards terms before adding funds. Allow 10 minutes and $0. Treat any quoted transaction budgets as ceilings and skip actions above them.`;
  return [entry, ...playbooks[family], review];
}

export function boardIssue(board: ReturnType<typeof buildRadar>['board'], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return 'Board size outside 100–4,000 rows';
  const valid = new Set(snapshot.protocols.map(p => p.slug));
  const seen = new Set<string>();
  let prior = Infinity;
  for (const [index, row] of board.entries()) {
    const { slug, name, rank, implied_value_usd: value, farm_steps: steps } = row;
    if (!valid.has(slug) || seen.has(slug) || !/^\S{1,128}$/.test(slug) || !name.trim()) return `Invalid protocol row: ${slug}`;
    if (rank !== index + 1 || !Number.isInteger(value) || value < 1 || value > 1e14 || value > prior) return `Invalid rank or value: ${slug}`;
    if (steps.length < 3 || steps.length > 12 || steps.some(step => step.trim().length < 20 || step.trim().length > 600)) {
      return `Invalid farm plan: ${slug}`;
    }
    seen.add(slug);
    prior = value;
  }
  if (board[0].implied_value_usd === prior) return 'All values are identical';
  const missing = snapshot.watchlist.find(slug => !seen.has(slug));
  return missing === undefined ? null : `Missing watchlist protocol: ${missing}`;
}
