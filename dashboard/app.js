'use strict';

const $ = id => document.getElementById(id);
const data = window.RADAR;
if (data) start(data);
else $('content').textContent = 'Snapshot data is missing. Run the entry and open the generated dashboard.';

function start(data) {
  const { rows, live, setAside, model, families, readinessModel, ownability } = data;
  const readinessLabels = { tvl: 'TVL scale', age: 'Days tracked without a token identifier',
    momentum: '7d TVL momentum', chains: 'Chain count', watchlist: 'House watchlist' };
  const watchlist = new Set(data.watchlist);
  const protocols = new Map(rows.map(row => [row.slug, row]));
  const watched = rows.filter(row => watchlist.has(row.slug));
  const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  const compact = new Intl.NumberFormat('en-US', {
    style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 2,
  });
  const escape = value => String(value).replace(/[&<>"']/g, ch => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[ch]);
  const link = row => '#/p/' + encodeURIComponent(row.slug);
  const percent = value => value == null ? '—' : (value > 0 ? '+' : '') + value.toFixed(1) + '%';
  const factor = value => value == null ? '—' : value.toFixed(3);
  const product = row => Object.values(row.factors).map(factor).join(' × ');
  const dollars = value => value == null ? '—' : money.format(value);
  const table = (label, headings, body) => `<div class="table-scroll" tabindex="0" role="region" aria-label="${label}">
    <table><thead><tr>${headings.map(heading => `<th scope="col">${heading}</th>`).join('')}</tr></thead>
    <tbody>${body.map(([name, ...cells]) => `<tr><th scope="row">${escape(name)}</th>${cells.map(cell => `<td>${escape(cell)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  const age = row => row.age_days === null ? '—' : row.age_days.toLocaleString('en-US') + ' d';
  const metric = (label, value) => `<div><dt>${escape(label)}</dt><dd>${escape(value)}</dd></div>`;
  let sort = 'implied_value_usd';
  let direction = -1;

  $('snapshot').textContent = 'Snapshot · ' + data.as_of;
  $('footer').textContent = 'Snapshot source · ' + data.source;
  const setOptions = (id, labels) => {
    for (const label of labels) $(id).add(new Option(label, label));
  };
  setOptions('family', Object.keys(families).sort());
  setOptions('chain', [...new Set(rows.flatMap(row => row.chains))].sort());

  const sortButtons = [...document.querySelectorAll('[data-sort]')];
  for (const button of sortButtons) {
    button.dataset.label = button.textContent;
    button.addEventListener('click', () => {
      direction = sort === button.dataset.sort ? -direction
        : ['rank', 'name', 'category'].includes(button.dataset.sort) ? 1 : -1;
      sort = button.dataset.sort;
      renderRows();
    });
  }
  $('search').addEventListener('input', renderRows);
  $('family').addEventListener('change', renderRows);
  $('chain').addEventListener('change', renderRows);
  $('watch').addEventListener('change', () => {
    location.hash = $('watch').checked ? '#/board?watch=1' : '#/';
  });
  $('clear').addEventListener('click', () => {
    for (const id of ['search', 'family', 'chain']) $(id).value = '';
    renderRows();
    $('search').focus();
  });

  function renderRows() {
    const search = $('search').value.toLowerCase().trim();
    const scope = $('watch').checked ? watched : rows;
    const filtered = scope.filter(row =>
      (!$('family').value || row.family === $('family').value) &&
      (!$('chain').value || row.chains.includes($('chain').value)) &&
      [row.name, row.slug, row.category, row.family, ...row.chains].join(' ').toLowerCase().includes(search));
    const sortValue = row => {
      if (sort === 'chain_count') return row.chains.length;
      if (sort === 'readiness') return row.readiness.score;
      return row[sort];
    };
    filtered.sort((a, b) => {
      const left = sortValue(a);
      const right = sortValue(b);
      if (left == null) return right == null ? a.rank - b.rank : 1;
      if (right == null) return -1;
      const order = typeof left === 'string' ? left.localeCompare(right) : left - right;
      return direction * order || a.rank - b.rank;
    });
    for (const button of sortButtons) {
      const active = button.dataset.sort === sort;
      button.textContent = button.dataset.label + (active ? (direction === -1 ? ' ↓' : ' ↑') : ' ↕');
      if (active) button.parentElement.setAttribute('aria-sort', direction === -1 ? 'descending' : 'ascending');
      else button.parentElement.removeAttribute('aria-sort');
    }
    $('result-count').textContent = `${filtered.length} of ${scope.length} protocols · Rank is overall`;
    $('no-results').hidden = filtered.length > 0;
    $('rankings').innerHTML = filtered.map(row => {
      const chainList = row.chains.join(', ');
      const chainLabel = row.chains[0] + (row.chains.length > 1 ? ` +${row.chains.length - 1}` : '');
      const mark = watchlist.has(row.slug)
        ? '<span class="watch-mark" title="House watchlist" aria-label="On house watchlist">◆</span>' : '';
      const tags = row.signals.filter(signal => signal !== 'Watchlist');
      return `<tr>
        <td class="rank">${row.rank}</td>
        <th scope="row"><a class="protocol" href="${link(row)}">${escape(row.name)}</a>${mark}<span class="tags">${tags.map(tag => `<span class="tag">${escape(tag)}</span>`).join('')}</span></th>
        <td>${escape(row.category ?? 'Unclassified')}</td>
        <td title="${escape(chainList)}">${row.chains.length ? escape(chainLabel) : '—'}</td>
        <td class="numeric" title="${money.format(row.tvl_usd)}">${compact.format(row.tvl_usd)}</td>
        <td class="numeric ${row.change_7d > 0 ? 'value' : ''}">${percent(row.change_7d)}</td>
        <td class="numeric" title="${escape(row.listed_at ?? 'Tracking date unavailable')}">${age(row)}</td>
        <td class="numeric value" title="${money.format(row.implied_value_usd)}">${compact.format(row.implied_value_usd)}</td>
        <td class="numeric">${factor(row.value_tvl)}</td>
        <td class="numeric"><a class="readiness" href="${link(row)}#readiness" aria-label="Readiness ${row.readiness.score} of 100, tier ${row.readiness.tier}">
          ${row.readiness.score} <b>${row.readiness.tier}</b></a></td>
        <td class="factors"><a href="${link(row)}#value" aria-label="Value breakdown for ${escape(row.name)}" title="${escape(row.family)} · ${product(row)}">${product(row)}</a></td>
      </tr>`;
    }).join('');
  }

  function renderBoard(watch) {
    $('watch').checked = watch;
    $('board-title').textContent = watch ? 'Watchlist rankings' : 'Token launch radar';
    const cohort = watch ? watched : rows;
    $('summary').innerHTML = metric('Ranked', rows.length) +
      metric('Watchlist covered', `${watched.length}/${watchlist.size}`) +
      metric('Set aside', setAside.length) + metric('Live separated', live.length) +
      metric('Snapshot', data.as_of.slice(0, 10));
    const max = cohort[0]?.implied_value_usd ?? 1;
    $('bar-scale').textContent = `$0 to ${compact.format(max)} · ${watch ? 'Watchlist' : 'All ranked'}`;
    $('leaders').innerHTML = cohort.slice(0, 10).map(row => `<li><a class="leader" href="${link(row)}" title="${escape(row.name)} · ${dollars(row.implied_value_usd)}">
      <span class="leader-label"><b>${escape(row.name)}</b><strong>${compact.format(row.implied_value_usd)}</strong></span>
      <span class="bar" aria-hidden="true"><i style="width:${100 * row.implied_value_usd / max}%"></i></span></a></li>`).join('');
    $('scatter').innerHTML = renderScatter(cohort);
    renderRows();
  }

  function renderScatter(cohort) {
    const plotted = cohort.filter(row => row.tvl_usd > 0 && row.implied_value_usd > 0);
    if (!plotted.length) return '<p class="muted">No positive values to plot.</p>';

    function axis(key, start, end) {
      const logs = plotted.map(row => Math.log10(row[key]));
      const min = Math.floor(Math.min(...logs));
      const max = Math.max(min + 1, Math.ceil(Math.max(...logs)));
      const ticks = [];
      const stride = Math.max(1, Math.ceil((max - min) / 4));
      for (let exponent = min; exponent <= max; exponent += stride) ticks.push(exponent);
      const position = log => start + (end - start) * (log - min) / (max - min);
      return { ticks, position, point: row => position(Math.log10(row[key])) };
    }

    const x = axis('tvl_usd', 45, 221);
    const y = axis('implied_value_usd', 117, 14);
    const xGrid = x.ticks.map(tick => `<line x1="${x.position(tick)}" y1="14" x2="${x.position(tick)}" y2="117"/>
      <text x="${x.position(tick)}" y="131" text-anchor="middle">${compact.format(10 ** tick)}</text>`).join('');
    const yGrid = y.ticks.map(tick => `<line x1="45" y1="${y.position(tick)}" x2="221" y2="${y.position(tick)}"/>
      <text x="41" y="${y.position(tick) + 3}" text-anchor="end">${compact.format(10 ** tick)}</text>`).join('');
    const points = [...plotted].sort((a, b) => Number(watchlist.has(a.slug)) - Number(watchlist.has(b.slug)));
    const top = plotted.slice(0, 3);
    return `<svg class="scatter" viewBox="0 0 232 148" role="img" aria-labelledby="scatter-desc">
      <title id="scatter-desc">Log-log scatter of TVL versus implied FDV. Highlighted dots are watchlist protocols. Numbered leaders are linked below.</title>
      <g class="scatter-grid">${xGrid}${yGrid}</g>
      <text x="133" y="145" text-anchor="middle">TVL · log scale</text>
      <text x="45" y="10">FDV · log scale</text>
      ${points.map(row => `<circle class="${watchlist.has(row.slug) ? 'watch-dot' : 'board-dot'}" cx="${x.point(row)}" cy="${y.point(row)}" r="2.5">
        <title>${escape(row.name)} · TVL ${dollars(row.tvl_usd)} · FDV ${dollars(row.implied_value_usd)}</title></circle>`).join('')}
      ${top.map((row, index) => {
        const labelX = x.point(row) - 10 - index * 13;
        const labelY = Math.max(21, y.point(row) - 7 + index * 10);
        return `<line class="leader-line" x1="${x.point(row)}" y1="${y.point(row)}" x2="${labelX}" y2="${labelY}"/>
          <circle class="leader-pin" cx="${labelX}" cy="${labelY}" r="6"/>
          <text class="leader-number" x="${labelX}" y="${labelY + 3}" text-anchor="middle">${index + 1}</text>`;
      }).join('')}
      </svg>
      <p class="scatter-key"><span class="watch-key">●</span> Watchlist <span class="ranked-key">●</span> Other ranked</p>
      <ol class="scatter-leaders">${top.map((row, index) => `<li><a href="${link(row)}">${index + 1} · ${escape(row.name)}</a></li>`).join('')}</ol>
      ${plotted.length === cohort.length ? '' : '<p class="muted">Log axes require positive values.</p>'}`;
  }

  function renderDetail(row, back) {
    const { bear, base, bull } = row.scenarios;
    const { farm, readiness } = row;
    return `<a class="back" href="${back}">← Back to rankings</a>
      <div class="detail-head">
        <div><p class="eyebrow">Overall rank #${row.rank} · ${row.percentile.toFixed(1)}th percentile</p>
        <h1>${escape(row.name)}</h1><p class="lede">${escape(row.category ?? 'Unclassified')} · ${escape(row.chains.join(', ') || 'Chain unreported')}</p>
        <p class="tags">${row.signals.map(signal => `<span class="tag">${escape(signal)}</span>`).join('')}</p></div>
        <div class="headline-value"><span>Implied FDV</span><strong>${dollars(base)}</strong></div>
      </div>
      <dl class="stats card">
        ${metric('Snapshot TVL', dollars(row.tvl_usd))}
        ${metric('7d TVL change', percent(row.change_7d))}
        ${metric('Days tracked', age(row))}
        ${metric('First tracked', row.listed_at ?? 'Unreported')}
        ${metric('Chains', row.chains.length)}
        ${metric('Implied FDV/TVL', factor(row.value_tvl))}
        ${metric('Launch readiness', `${readiness.score}/100 · ${readiness.tier}`)}
      </dl>
      <div class="detail-grid">
        <div class="detail-column">
          <section class="card detail-card" id="value" tabindex="-1">
            <h2>Value breakdown</h2>
            <p class="muted">TVL × ${escape(row.family)} multiple × momentum × track record × chain breadth × ownability</p>
            <p class="formula">${dollars(row.tvl_usd)} × ${product(row)} ≈ ${dollars(base)}</p>
            <p class="muted">Factors shown to three decimals. The calculation uses full precision.</p>
            <p><strong>Ownability · ${factor(row.factors.ownability)}×.</strong> ${escape(row.ownability_reason)}</p>
            ${table('Value scenarios', ['Scenario', 'Multiple scale', 'Implied FDV'], [
              ['Bear', '×0.500', dollars(bear)], ['Base', '×1.000', dollars(base)], ['Bull', '×1.800', dollars(bull)],
            ])}
          </section>
          <section class="card detail-card" id="readiness" tabindex="-1">
            <h2>Launch readiness · ${readiness.score}/100 · Tier ${readiness.tier}</h2>
            ${table('Readiness components', ['Signal', 'Points earned', 'Maximum'],
              Object.entries(readiness.components).map(([key, points]) =>
                [readinessLabels[key], points.toFixed(1), readinessModel.weights[key]]))}
          </section>
          <section class="card detail-card">
            <h2>Live comparables</h2>
            <p class="muted">Up to three same-family peers by circulating market cap, with market cap / TVL from 0.030× to 1.500×.</p>
            ${table('Same-family peers', ['Protocol', 'Market cap', 'Value / TVL'], [
              [row.name + ' (implied FDV)', '—', factor(row.value_tvl)],
              ...row.peers.map(peer => [peer.name, dollars(peer.mcap_usd), factor(peer.ratio)]),
            ])}
            ${row.peers.length ? '' : '<p class="muted">No same-family peers meet the display criteria.</p>'}
          </section>
        </div>
        <section class="card detail-card">
          <h2>Farm plan · ${escape(row.family)}</h2>
          <dl class="stats">
            ${metric('Capital cap', dollars(farm.capital))}
            ${metric('Fee caps combined', dollars(farm.fees))}
            ${metric('Hands-on time', farm.minutes + ' min')}
          </dl>
          <p class="muted">Totals include one weekly check and exit. Settlement time, funding, slippage and price changes can affect realized costs.</p>
          <ol class="steps">${farm.steps.map((step, index) => `<li>${index === farm.steps.length - 1 ? '<strong>Risk and exit. </strong>' : ''}${escape(step.action)}
            <span class="step-cost">${dollars(step.fee)} fee cap · ${step.minutes} min</span></li>`).join('')}</ol>
        </section>
      </div>`;
  }

  function renderMethod() {
    const global = Object.values(families)[0].globalMedian;
    const { tvlFloor, tvlCap, ageCap, chainCap, weights, thresholds } = readinessModel;
    return `<a class="back" href="#/">← Back to rankings</a>
      <h1>Value model</h1>
      <p class="formula">Implied FDV = snapshot TVL × calibrated multiple × momentum × track record × chain breadth × ownability</p>
      <div class="detail-grid">
        <div class="detail-column"><section class="card detail-card">
          <h2>Empirical family calibration</h2>
          <p>Take circulating market cap divided by TVL from live records with both figures positive. Use the family median and global live median (${factor(global)}). Blend their natural logs with family weight n / (n + 8), exponentiate, then clamp to [0.050, 2.500].</p>
          <p class="muted">An empty family uses the global median. An entirely empty calibration sample uses a neutral 1.000 prior.</p>
          <p class="muted">Protocol details show up to three same-family peers by circulating market cap within the 0.030×–1.500× market cap / TVL band. Calibration uses the full positive sample.</p>
          ${table('Family calibration', ['Family', 'Peer n', 'Peer median', 'Shrunk multiple'],
            Object.entries(families).map(([family, spec]) => [family, spec.n, factor(spec.peerMedian), factor(spec.multiple)]))}
        </section>
        <section class="card detail-card">
          <h2>Ownability by family</h2>
          <p>These judgment-based factors reflect the relationship between TVL and potential token fee capture.</p>
          ${table('Ownability by family', ['Family', 'Factor', 'Rationale'],
            Object.entries(ownability).map(([family, spec]) => [family, factor(spec.factor), spec.reason]))}
        </section></div>
        <div class="detail-column">
          <section class="card detail-card">
            <h2>Ranking factors</h2>
            <ol class="steps">
              <li>Momentum is 1 + ${factor(model.changeWeight)} × 7d change / 100. Clip change to [${model.changeMin}%, +${model.changeMax}%]. Missing change uses zero.</li>
              <li>Track record is ${factor(model.ageBase)} + ${factor(model.ageWeight)} × ln(1 + min(days tracked, ${model.ageCap})) / ln(1 + ${model.ageCap}). Missing dates use ${factor(model.unknownAgeFactor)}.</li>
              <li>Chain breadth is 1 + ${factor(model.chainWeight)} × min(${model.extraChainCap}, max(0, chain count − 1)).</li>
              <li>Ownability applies the family multiplier shown in the adjacent table.</li>
              <li>Rank at full precision with slug breaking ties. Values round to whole dollars with a $1 minimum. Percentile runs from 0 for last to 100 for first.</li>
            </ol>
          </section>
          <section class="card detail-card">
            <h2>Launch readiness</h2>
            <p>Clip each fraction to [0, 1], add the five point contributions and round to the nearest integer. Readiness is a snapshot heuristic and stays separate from FDV.</p>
            <ol class="steps">
              <li>TVL · ${weights.tvl} × log(TVL / ${compact.format(tvlFloor)}) / log(${compact.format(tvlCap)} / ${compact.format(tvlFloor)}). TVL at or below the floor earns zero.</li>
              <li>Tracked age · ${weights.age} × days tracked / ${ageCap}. Missing age earns zero.</li>
              <li>Momentum · ${weights.momentum} × (7d change − (${model.changeMin})) / ${model.changeMax - model.changeMin}. Missing change uses 0%.</li>
              <li>Chains · ${weights.chains} × chain count / ${chainCap}.</li>
              <li>Watchlist · ${weights.watchlist} points for membership, zero otherwise.</li>
            </ol>
            <p>Tier S ≥${thresholds.S} · A ≥${thresholds.A} · B ≥${thresholds.B} · C below ${thresholds.B}.</p>
          </section>
          <section class="card detail-card">
            <h2>Coverage and limits</h2>
            <p>Records with either a CoinGecko ID or symbol go to <a href="#/live">Live</a>. The remaining records pass the house screen for Bridge, Canonical Bridge, Liquid Staking, Liquid Restaking, Restaked BTC, CEX, wrapped or staking terms, exchange prefixes and version suffixes. See <a href="#/set-aside">Set aside</a> for the audit.</p>
            <p>The ${compact.format(data.floor_usd)} TVL floor marks shortlist scale. Lower-TVL candidates still rank. Capital caps are $500 below $50M TVL, $2,000 from $50M to under $250M, and $10,000 from $250M.</p>
            <p>Missing token identifiers can reflect incomplete coverage. Tracking age measures observed history. Circulating market cap is a proxy for hypothetical FDV and can diverge with token float. Scenario scales illustrate sensitivity to the peer multiple without estimating probabilities. Launches and rewards are uncertain.</p>
          </section>
        </div>
      </div>`;
  }

  function renderSetAside() {
    return `<a class="back" href="#/">← Back to rankings</a>
      <h1>Set-aside audit</h1>
      <p class="lede">${setAside.length} screened records. One record can trigger multiple reasons.</p>
      <dl class="stats card">${Object.entries(data.exclusionCounts).map(([reason, count]) => metric(reason, count)).join('')}</dl>
      <section class="card">${table('Excluded protocols', ['Protocol', 'Category', 'Screening reasons'],
        setAside.map(row => [row.name, row.category ?? 'Unclassified', row.reasons.join(' · ')]))}</section>`;
  }

  function renderLive() {
    return `<a class="back" href="#/">← Back to rankings</a>
      <h1>Live token records</h1>
      <p class="lede">${live.length} protocols with a CoinGecko ID or symbol in the snapshot, ordered by reported circulating market cap.</p>
      <div class="card live-list table-scroll" tabindex="0" role="region" aria-label="Live protocols">
        <table><thead><tr><th scope="col">Protocol</th><th scope="col">Category</th><th scope="col" class="numeric">Market cap</th></tr></thead>
        <tbody>${live.map(row => `<tr><th scope="row">${escape(row.name)}</th><td>${escape(row.category ?? 'Unclassified')}</td><td class="numeric">${row.mcap_usd === null ? 'Unreported' : money.format(row.mcap_usd)}</td></tr>`).join('')}</tbody></table>
      </div>`;
  }

  let lastBoard = '#/';
  function route() {
    if (location.hash === '#content') return;
    const [path, anchor] = location.hash.slice(1).split('#');
    const [routePath, query] = path.split('?');
    const isBoard = ['', '/', '/board'].includes(routePath);
    const watch = isBoard && new URLSearchParams(query).get('watch') === '1';
    const view = isBoard ? (watch ? 'watch' : 'board') : routePath === '/method' ? 'model' : routePath.slice(1);
    for (const nav of document.querySelectorAll('[data-nav]')) {
      if (nav.dataset.nav === view) nav.setAttribute('aria-current', 'page');
      else nav.removeAttribute('aria-current');
    }
    $('board').hidden = !isBoard;
    $('page').hidden = isBoard;
    let title = watch ? 'Watchlist rankings' : 'Token launch radar';
    if (isBoard) {
      lastBoard = watch ? '#/board?watch=1' : '#/';
      renderBoard(watch);
    } else if (view === 'model' || view === 'live' || view === 'set-aside') {
      const pages = {
        model: ['Value model', renderMethod],
        live: ['Live token records', renderLive],
        'set-aside': ['Set-aside audit', renderSetAside],
      };
      const [pageTitle, render] = pages[view];
      title = pageTitle;
      $('page').innerHTML = render();
    } else {
      let row;
      if (routePath.startsWith('/p/')) {
        try { row = protocols.get(decodeURIComponent(routePath.slice(3))); }
        catch { /* Invalid URL encoding. */ }
      }
      $('page').innerHTML = row ? renderDetail(row, lastBoard)
        : `<a class="back" href="${lastBoard}">← Back to rankings</a><h1>Page unavailable</h1>`;
      title = row?.name ?? 'Page unavailable';
    }
    document.title = title + ' · Launch Radar';
    if (['value', 'readiness'].includes(anchor) && $(anchor)) $(anchor).focus();
    else window.scrollTo(0, 0);
  }

  window.addEventListener('hashchange', route);
  route();
}
