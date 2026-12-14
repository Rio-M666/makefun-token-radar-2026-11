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

const families = {
  Lending: { categories: ['Lending', 'Uncollateralized Lending', 'Collateral Markets'] },
  Exchanges: { categories: ['Dexs', 'NFT Marketplace', 'OTC Marketplace'] },
  Custody: { categories: ['CEX'] },
  Derivatives: { categories: ['Derivatives', 'Interest Rate Derivatives', 'Options', 'Synthetics', 'Prediction Market'] },
  Yield: { categories: ['Yield', 'Farm', 'Leveraged Farming', 'Options Vault', 'Basis Trading', 'Indexes', 'CeDeFi'] },
  'Yield Management': { categories: ['Yield Aggregator', 'Liquidity Manager'] },
  'Capital Management': { categories: ['Onchain Capital Allocator', 'Risk Curators'] },
  Bridges: { categories: ['Bridge', 'Canonical Bridge', 'Cross Chain Bridge', 'Anchor BTC', 'Decentralized BTC'] },
  Staking: { categories: ['Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'Restaking', 'Staking Pool', 'Token Locker'] },
  CDP: { categories: ['CDP', 'CDP Manager', 'Collateral Management', 'Algo-Stables', 'Dual-Token Stablecoin'] },
  Payments: { categories: ['Payments', 'Crypto Card Issuer', 'Stablecoin Issuer', 'Stablecoin Wrapper', 'Reserve Currency'] },
  'Real-world assets': { categories: ['RWA'] },
  Other: { categories: [] },
};
type Family = keyof typeof families;
const ownability: Record<Family, { factor: number; reason: string }> = {
  Lending: { factor: 1, reason: 'The protocol operates the credit market and can collect fees on borrowing activity.' },
  Exchanges: { factor: 1, reason: 'The protocol operates a trading venue and can collect fees on executed trades.' },
  Custody: { factor: 1, reason: 'The venue operates the custody and trading service that generates its customer fees.' },
  Derivatives: { factor: 1, reason: 'The protocol operates markets and can collect fees on execution or settlement.' },
  Yield: { factor: 1, reason: 'The protocol operates the primary yield product and can set fees on its positions.' },
  'Yield Management': { factor: 0.75, reason: 'Deposits route to underlying venues. The manager captures a share of yield or fees on top of those venues.' },
  'Capital Management': { factor: 0.55, reason: 'TVL is client capital under management. The curator typically earns a management or performance cut, and a token has a weak claim on the underlying capital.' },
  Bridges: { factor: 1, reason: 'The protocol operates transfer infrastructure and can charge for executed transfers.' },
  Staking: { factor: 1, reason: 'The protocol operates delegation or staking infrastructure and can collect a share of rewards.' },
  CDP: { factor: 1, reason: 'The protocol sets the terms of its debt system and can collect stability or liquidation fees.' },
  Payments: { factor: 1, reason: 'The protocol operates a payment or issuance product and can collect fees from its use.' },
  'Real-world assets': { factor: 0.85, reason: 'Issuer assets back the positions. Protocol revenue depends on servicing or distribution terms.' },
  Other: { factor: 1, reason: 'This mixed family uses a neutral factor because the category provides no consistent fee-ownership signal.' },
};
const categories = new Map<string, Family>(
  (Object.keys(families) as Family[]).flatMap(family =>
    families[family].categories.map(category => [category, family] as const)),
);

const model = {
  changeMin: -30, changeMax: 30, changeWeight: 0.5,
  ageBase: 0.78, ageWeight: 0.30, ageCap: 1460, unknownAgeFactor: 0.85,
  chainWeight: 0.025, extraChainCap: 4,
};
const readinessModel = {
  tvlFloor: 1_000_000, tvlCap: 1_000_000_000, ageCap: 730, chainCap: 5,
  weights: { tvl: 35, age: 25, momentum: 20, chains: 10, watchlist: 10 },
  thresholds: { S: 80, A: 65, B: 50 },
};
const bounded = (value: number) => Math.max(0, Math.min(1, value));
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

const familyOf = (p: Protocol) => categories.get(p.category ?? '') ?? 'Other';

function median(values: number[]) {
  if (!values.length) return null;
  values.sort((a, b) => a - b);
  return (values[Math.floor((values.length - 1) / 2)] + values[Math.floor(values.length / 2)]) / 2;
}

function score(p: Protocol, asOf: string, multiple: number, ownership: number) {
  const elapsed = (Date.parse(asOf) - Date.parse(p.listed_at ?? '')) / 86_400_000;
  const age_days = Number.isFinite(elapsed) ? Math.max(0, Math.floor(elapsed)) : null;
  const adjustedChange = Math.max(model.changeMin, Math.min(model.changeMax, p.change_7d ?? 0));
  const momentum = 1 + model.changeWeight * adjustedChange / 100;
  const track = age_days === null ? model.unknownAgeFactor :
    model.ageBase + model.ageWeight * Math.log1p(Math.min(age_days, model.ageCap)) / Math.log1p(model.ageCap);
  const breadth = 1 + model.chainWeight * Math.min(model.extraChainCap, Math.max(0, p.chains.length - 1));
  const value = p.tvl_usd * multiple * momentum * track * breadth * ownership;
  return { age_days, factors: { multiple, momentum, track, breadth, ownability: ownership }, value };
}

function launchReadiness(p: Protocol, age: number | null, watched: boolean) {
  const { tvlFloor, tvlCap, ageCap, chainCap, weights, thresholds } = readinessModel;
  const components = {
    tvl: weights.tvl * bounded(Math.log(Math.max(tvlFloor, p.tvl_usd) / tvlFloor) / Math.log(tvlCap / tvlFloor)),
    age: weights.age * bounded((age ?? 0) / ageCap),
    momentum: weights.momentum * bounded(((p.change_7d ?? 0) - model.changeMin) / (model.changeMax - model.changeMin)),
    chains: weights.chains * bounded(p.chains.length / chainCap),
    watchlist: watched ? weights.watchlist : 0,
  };
  const score = Math.round(Object.values(components).reduce((total, points) => total + points, 0));
  const tier = score >= thresholds.S ? 'S' : score >= thresholds.A ? 'A' : score >= thresholds.B ? 'B' : 'C';
  return { score, tier, components };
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
  const live = snapshot.protocols.filter(p => !noRecordedToken(p))
    .map(({ name, slug, category, mcap_usd, tvl_usd, ...rest }) => {
      const ratio = (mcap_usd ?? 0) / tvl_usd;
      return { name, slug, category, mcap_usd, family: familyOf({ name, slug, category, mcap_usd, tvl_usd, ...rest }),
        ratio: Number.isFinite(ratio) && ratio > 0 && tvl_usd > 0 ? ratio : null };
    })
    .sort((a, b) => (b.mcap_usd ?? -1) - (a.mcap_usd ?? -1) || a.slug.localeCompare(b.slug));
  const eligiblePeers = live.flatMap(p => p.ratio === null ? [] : [{ ...p, ratio: p.ratio }]);
  const globalMedian = median(eligiblePeers.map(p => p.ratio));
  const peerGroups = new Map((Object.keys(families) as Family[]).map(family =>
    [family, eligiblePeers.filter(p => p.family === family)] as const));
  const calibration = new Map([...peerGroups].map(([family, peers]) => {
    const peerMedian = median(peers.map(p => p.ratio));
    const n = peers.length;
    const weight = n / (n + 8);
    // Use the market's own pricing of comparable live protocols. Sparse
    // families borrow strength from the whole market in log-multiple space.
    const globalAnchor = globalMedian ?? 1;
    const shrunk = Math.exp(weight * Math.log(peerMedian ?? globalAnchor) +
      (1 - weight) * Math.log(globalAnchor));
    const multiple = Math.max(0.05, Math.min(2.5, shrunk));
    return [family, { ...families[family], multiple, n, peerMedian, globalMedian }] as const;
  }));
  // Groups inherit the live list's descending market-cap order.
  const comparables = new Map([...peerGroups].map(([family, peers]) =>
    [family, peers.filter(peer => peer.ratio >= 0.03 && peer.ratio <= 1.5).slice(0, 3)] as const));
  const candidates = [];
  const setAside = [];
  const exclusionCounts: Record<string, number> = {};
  const watched = new Set(snapshot.watchlist);
  for (const p of snapshot.protocols.filter(noRecordedToken)) {
    const reasons = houseExclusionReasons(p);
    if (reasons.length) {
      setAside.push({ slug: p.slug, name: p.name, category: p.category, reasons });
      for (const reason of reasons) {
        const type = reason.split(':')[0];
        exclusionCounts[type] = (exclusionCounts[type] ?? 0) + 1;
      }
    } else {
      const family = familyOf(p);
      candidates.push({ protocol: p, family,
        ...score(p, snapshot.as_of, calibration.get(family)!.multiple, ownability[family].factor) });
    }
  }
  const board = candidates.sort((a, b) => b.value - a.value ||
    (a.protocol.slug < b.protocol.slug ? -1 : Number(a.protocol.slug > b.protocol.slug)))
    .map(({ protocol, value, ...breakdown }, index) => {
      const usd = (multiplier: number) => Math.max(1, Math.round(value * multiplier));
      const signals = [];
      const change = protocol.change_7d;
      if (watched.has(protocol.slug)) signals.push('Watchlist');
      if (change !== null && Math.abs(change) >= 5) signals.push(`Momentum ${change > 0 ? '+' : ''}${change.toFixed(1)}%`);
      if ((breakdown.age_days ?? 0) >= 365) signals.push(`Veteran ${breakdown.age_days}d`);
      if (protocol.chains.length >= 3) signals.push(`${protocol.chains.length} chains`);
      if (protocol.tvl_usd < snapshot.floor_usd) signals.push('Below floor');
      const farm = farmPlan(protocol, breakdown.family);
      return {
        ...protocol, ...breakdown, rank: index + 1,
        ownability_reason: ownability[breakdown.family].reason,
        readiness: launchReadiness(protocol, breakdown.age_days, watched.has(protocol.slug)),
        implied_value_usd: usd(1),
        value_tvl: protocol.tvl_usd > 0 ? usd(1) / protocol.tvl_usd : null,
        percentile: 100 * (candidates.length - index - 1) / Math.max(1, candidates.length - 1),
        signals,
        scenarios: { bear: usd(0.5), base: usd(1), bull: usd(1.8) },
        peers: comparables.get(breakdown.family)!,
        farm,
        farm_steps: farm.steps.map(step => `${step.action} Fee cap $${step.fee} · ${step.minutes} min.`),
      };
    });
  const { as_of, source, floor_usd, watchlist } = snapshot;
  return { board, radar: { as_of, source, floor_usd, watchlist, model,
    readinessModel, ownability, families: Object.fromEntries(calibration), rows: board, setAside, exclusionCounts, live } };
}

export function dataScript(radar: ReturnType<typeof buildRadar>['radar']): string {
  return `window.RADAR = ${JSON.stringify(radar)};\n`;
}

function farmPlan(p: Protocol, family: Family) {
  const chain = p.chains[0] ?? 'a supported network';
  const capital = p.tvl_usd >= 250_000_000 ? 10_000 : p.tvl_usd >= 50_000_000 ? 2_000 : 500;
  const budget = '$' + capital.toLocaleString('en-US');
  type Task = [action: string, fee: number, minutes: number];
  const playbooks: Record<Family, Task[]> = {
    Lending: [
      [`Supply up to ${budget} of a supported stable asset after checking the reserve cap and available withdrawals.`, 12, 15],
      ['Redeem 10% of the deposit immediately and log realized fees and the withdrawal fill.', 12, 10],
      ['Each week record utilization, supply APR and available liquidity for the reserve.', 0, 10],
      ['Redeem the remaining deposit if utilization exceeds 90% or the collateral asset falls 1% below its peg.', 15, 15],
    ],
    Exchanges: [
      [p.category === 'Dexs' ? `Execute a needed swap using up to 10% of ${budget} with a 0.5% slippage limit.` :
        `Place one fixed-price or limit order using up to 10% of ${budget} after checking settlement and delivery terms.`, 10, 12],
      [p.category === 'Dexs' ? `Allocate the remaining capital to a supported two-sided pool and record the holding benchmark.` :
        'Test delivery or withdrawal to your own wallet and save the receipt and order book spread.', 18, 18],
      ['Each week compare net execution or liquidity fees against the quoted spread and holding benchmark.', 0, 12],
      ['Withdraw inventory or remove liquidity if net returns trail holding by 2% or settlement pauses.', 18, 15],
    ],
    Custody: [
      [`Fund the venue with up to ${budget} after checking account eligibility and withdrawal limits.`, 10, 15],
      ['Withdraw 10% to a controlled wallet and record settlement time and net receipt.', 15, 12],
      ['Each week reconcile available balance against fills, statements and withdrawal status.', 0, 10],
      ['Cancel open orders and withdraw remaining funds if settlement exceeds the published service window.', 15, 15],
    ],
    Derivatives: [
      [`Reserve ${budget} and compare a supported contract’s payoff, expiry, margin and worst-case loss.`, 0, 18],
      [p.category === 'Prediction Market' ? 'Read the outcome and dispute rules, then place one unlevered position using at most 5% of the reserve.' :
        'Use at most 20% of the reserve for a defined-risk hedge against existing exposure and record the close quote.', 15, 15],
      ['Each week review funding, mark price and time to expiry or resolution.', 0, 12],
      ['Close if projected carry or remaining downside exceeds 5% of the reserve. Redeem any settled proceeds.', 15, 15],
    ],
    Yield: [
      [`Deposit up to ${budget} into a vault holding an asset you already own after reviewing strategy and queue terms.`, 15, 18],
      ['Redeem 10% of vault shares and reconcile the receipt against the quoted share price.', 15, 15],
      ['Each week log share price, underlying exposure and queue length. Compare net yield with holding.', 0, 12],
      ['Queue a full redemption if the strategy changes or the underlying-adjusted share price falls 2%.', 18, 15],
    ],
    'Yield Management': [
      [`Allocate up to ${budget} after checking which venues receive deposits, how often the strategy rebalances and what it charges.`, 15, 18],
      ['Redeem 10% and compare the net receipt with direct exposure to the largest underlying venue.', 15, 15],
      ['Each week record allocation changes, venue concentration and yield net of management fees.', 0, 12],
      ['Withdraw if a venue exceeds your concentration limit or the strategy moves into an unreviewed venue.', 18, 15],
    ],
    'Capital Management': [
      [`Choose one curated market and allocate up to ${budget} after checking the curator mandate, collateral and concentration caps.`, 15, 20],
      ['Redeem 10% and compare the available exit liquidity with the curator’s reported allocations.', 15, 15],
      ['Each week record curator fee, collateral concentration, utilization and any cap or mandate changes.', 0, 12],
      ['Request a full exit if collateral changes without review, or the market cannot meet the test redemption.', 20, 15],
    ],
    Bridges: [
      [`Quote an existing transfer to ${p.chains[1] ?? 'a supported destination'} and send 10% of ${budget} to a wallet you control.`, 18, 18],
      ['Confirm destination balance and finality before routing the remaining planned transfer.', 25, 15],
      ['Each week review relay delays and outstanding claims before making another scheduled transfer.', 0, 10],
      ['Pause transfers if finality exceeds twice the quoted time and follow the documented recovery path.', 20, 20],
    ],
    Staking: [
      [`Stake up to ${budget} after comparing validator concentration, slashing terms and the unbonding window.`, 12, 18],
      ['Request redemption of 10% and record the wait and difference between receipt and underlying value.', 12, 12],
      ['Each week record validator performance, rewards and the receipt discount where applicable.', 0, 10],
      ['Start unbonding if the validator is slashed or the receipt discount exceeds 2%.', 15, 15],
    ],
    CDP: [
      [`Post up to ${budget} of eligible collateral after checking the oracle, debt floor and liquidation ratio.`, 12, 15],
      ['If the minimum fits, mint while maintaining at least 300% collateral and twice the liquidation ratio. Hold proceeds for repayment.', 12, 15],
      ['Each week review oracle deviation, stability fees and collateral ratio. Set an alert above your ratio floor.', 0, 12],
      ['Repay and withdraw if collateral approaches the ratio floor or the oracle diverges 2% from market.', 20, 15],
    ],
    Payments: [
      [`Load up to ${budget} after confirming supported settlement currencies and the redemption minimum.`, 12, 15],
      ['Pay one intended invoice, save the receipt and reconcile the debit with the settled amount.', 8, 12],
      ['Each week reconcile settlement time and effective payment fees against outstanding invoices.', 0, 10],
      ['Redeem unused balance if two payments miss the quoted window or redemption terms change.', 15, 15],
    ],
    'Real-world assets': [
      [`Check eligibility, backing and redemption windows. Subscribe with up to ${budget} if the minimum fits.`, 15, 20],
      ['Record the subscription NAV and request a partial redemption at the first available dealing window.', 15, 15],
      ['Each week check reserve disclosures, NAV dates and queued redemption status.', 0, 12],
      ['Request full redemption at the next window if the NAV publication or a payout misses its schedule.', 20, 15],
    ],
    Other: [
      [`Identify the app’s primary transaction and rehearse it in a read-only preview or demo using a ${budget} cap.`, 0, 15],
      ['Execute one useful supported transaction with up to 10% of the capital and record the resulting balance or receipt.', 12, 15],
      ['Each week reconcile the receipt or position and check status before repeating a transaction you need.', 0, 10],
      ['Revoke unused approvals and withdraw any recoverable balance if the quoted exit fails or terms change.', 15, 15],
    ],
  };
  const setup: Task = [`Open ${p.name}’s official app for ${chain}. Verify the contract and exit path before reserving ${budget} in working capital.`, 0, 15];
  const steps = [setup, ...playbooks[family]].map(([action, fee, minutes]) => ({ action, fee, minutes }));
  return {
    capital,
    fees: steps.reduce((total, step) => total + step.fee, 0),
    minutes: steps.reduce((total, step) => total + step.minutes, 0),
    steps,
  };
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
