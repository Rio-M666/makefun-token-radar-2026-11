'use strict';

const $ = id => document.getElementById(id);
const data = window.RADAR;
if (data) start(data);
else $('content').textContent = 'Snapshot data is missing. Run the entry and open the generated dashboard.';

function start(data) {
  const { rows, live, setAside, model, families } = data;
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
    const sortValue = row => sort === 'chain_count' ? row.chains.length : row[sort];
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
    $('movers').innerHTML = cohort.filter(row => row.change_7d > 0)
      .sort((a, b) => b.change_7d - a.change_7d).slice(0, 5)
      .map(row => `<li><a class="leader-label" href="${link(row)}"><b>${escape(row.name)}</b><strong>${percent(row.change_7d)}</strong></a></li>`).join('')
      || '<li class="muted">No positive 7d changes.</li>';
    renderRows();
  }

  function renderDetail(row, back) {
    const { bear, base, bull } = row.scenarios;
    const { farm } = row;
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
      </dl>
      <div class="detail-grid">
        <div class="detail-column">
          <section class="card detail-card" id="value" tabindex="-1">
            <h2>Value breakdown</h2>
            <p class="muted">TVL × ${escape(row.family)} multiple × momentum × track record × chain breadth</p>
            <p class="formula">${dollars(row.tvl_usd)} × ${product(row)} ≈ ${dollars(base)}</p>
            <p class="muted">Factors shown to three decimals. The calculation uses full precision.</p>
            ${table('Value scenarios', ['Scenario', 'Multiple scale', 'Implied FDV'], [
              ['Bear', '×0.500', dollars(bear)], ['Base', '×1.000', dollars(base)], ['Bull', '×1.800', dollars(bull)],
            ])}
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
    return `<a class="back" href="#/">← Back to rankings</a>
      <h1>Value model</h1>
      <p class="formula">Implied FDV = snapshot TVL × calibrated multiple × momentum × track record × chain breadth</p>
      <div class="detail-grid">
        <section class="card detail-card">
          <h2>Empirical family calibration</h2>
          <p>Take circulating market cap divided by TVL from live records with both figures positive. Use the family median and global live median (${factor(global)}). Blend their natural logs with family weight n / (n + 8), exponentiate, then clamp to [0.050, 2.500].</p>
          <p class="muted">An empty family uses the global median. An entirely empty calibration sample uses a neutral 1.000 prior.</p>
          <p class="muted">Protocol details show up to three same-family peers by circulating market cap within the 0.030×–1.500× market cap / TVL band. Calibration uses the full positive sample.</p>
          ${table('Family calibration', ['Family', 'Peer n', 'Peer median', 'Shrunk multiple'],
            Object.entries(families).map(([family, spec]) => [family, spec.n, factor(spec.peerMedian), factor(spec.multiple)]))}
        </section>
        <div class="detail-column">
          <section class="card detail-card">
            <h2>Ranking factors</h2>
            <ol class="steps">
              <li>Momentum is 1 + ${factor(model.changeWeight)} × 7d change / 100. Clip change to [${model.changeMin}%, +${model.changeMax}%]. Missing change uses zero.</li>
              <li>Track record is ${factor(model.ageBase)} + ${factor(model.ageWeight)} × ln(1 + min(days tracked, ${model.ageCap})) / ln(1 + ${model.ageCap}). Missing dates use ${factor(model.unknownAgeFactor)}.</li>
              <li>Chain breadth is 1 + ${factor(model.chainWeight)} × min(${model.extraChainCap}, max(0, chain count − 1)).</li>
              <li>Rank at full precision with slug breaking ties. Values round to whole dollars with a $1 minimum. Percentile runs from 0 for last to 100 for first.</li>
            </ol>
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
    if (anchor === 'value' && $('value')) $('value').focus();
    else window.scrollTo(0, 0);
  }

  window.addEventListener('hashchange', route);
  route();
}
