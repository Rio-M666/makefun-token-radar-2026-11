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
  const percent = value => value == null ? '—' : (value > 0 ? '+' : '') + value + '%';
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
      direction = sort === button.dataset.sort ? -direction : -1;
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
    filtered.sort((a, b) => {
      if (a[sort] == null) return b[sort] == null ? a.rank - b.rank : 1;
      if (b[sort] == null) return -1;
      return direction * (a[sort] - b[sort]) || a.rank - b.rank;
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
      const { multiple, momentum, track, breadth } = row.factors;
      const chainList = row.chains.join(', ');
      const chainLabel = row.chains.slice(0, 2).join(', ') + (row.chains.length > 2 ? ` +${row.chains.length - 2}` : '');
      const mark = watchlist.has(row.slug) && !$('watch').checked
        ? '<span class="watch-mark" title="House watchlist" aria-label="On house watchlist">◆</span>' : '';
      return `<tr>
        <td class="rank">${row.rank}</td>
        <th scope="row"><a class="protocol" href="${link(row)}">${escape(row.name)}</a>${mark}</th>
        <td>${escape(row.category ?? 'Unclassified')}</td>
        <td title="${escape(chainList)}">${escape(chainLabel || '—')}</td>
        <td class="numeric" title="${money.format(row.tvl_usd)}">${compact.format(row.tvl_usd)}</td>
        <td class="numeric ${row.change_7d > 0 ? 'value' : ''}">${percent(row.change_7d)}</td>
        <td class="numeric" title="${escape(row.listed_at ?? 'Tracking date unavailable')}">${age(row)}</td>
        <td class="numeric value" title="${money.format(row.implied_value_usd)}">${compact.format(row.implied_value_usd)}</td>
        <td class="factors"><a href="${link(row)}#value" aria-label="Value breakdown for ${escape(row.name)}" title="${escape(row.family)} · ${[multiple, momentum, track, breadth].join(' × ')}">${[multiple, momentum, track, breadth].map(x => x.toFixed(3)).join(' × ')}</a></td>
      </tr>`;
    }).join('');
  }

  function renderBoard(watch) {
    $('watch').checked = watch;
    $('scope').textContent = watch ? 'House watchlist' : 'Sealed snapshot';
    $('board-title').textContent = watch ? 'Watchlist rankings' : 'Token launch radar';
    $('board-description').textContent = watch
      ? `The house shortlist starts at ${compact.format(data.floor_usd)} in TVL. Compare the ${watched.length} selected protocols using the same model as the full board.`
      : 'Launch candidates ranked by implied fully diluted value after screening snapshot records with no token identifiers.';
    const cohort = watch ? watched : rows;
    $('summary').innerHTML = watch
      ? metric('Watchlist protocols', watched.length) + metric('TVL floor', compact.format(data.floor_usd)) + metric('Highest implied FDV', compact.format(cohort[0].implied_value_usd))
      : metric('Ranked protocols', rows.length) + metric('On the watchlist', watched.length) + metric('Set aside', setAside.length);
    const max = cohort[0].implied_value_usd;
    $('leaders').innerHTML = cohort.slice(0, 3).map(row => `<a class="leader" href="${link(row)}">
      <span class="leader-label"><span>#${row.rank}</span><b>${escape(row.name)}</b><strong>${compact.format(row.implied_value_usd)}</strong></span>
      <span class="bar" aria-hidden="true"><i style="width:${100 * row.implied_value_usd / max}%"></i></span></a>`).join('');
    renderRows();
  }

  function renderDetail(row, back) {
    const factorLabels = ['Family multiple', '7d momentum', 'Track record', 'Chain breadth'];
    const factors = Object.values(row.factors);
    const raw = factors.reduce((value, factor) => value * factor, row.tvl_usd);
    return `<a class="back" href="${back}">← Back to rankings</a>
      <div class="detail-head">
        <div><p class="eyebrow">Overall rank #${row.rank} · ${watchlist.has(row.slug) ? 'House watchlist' : 'Full board'}</p>
        <h1>${escape(row.name)}</h1><p class="lede">${escape(row.category ?? 'Unclassified')} · ${escape(row.chains.join(', ') || 'Chain unreported')}</p></div>
        <div class="headline-value"><span>Implied FDV</span><strong>${money.format(row.implied_value_usd)}</strong></div>
      </div>
      <dl class="stats card">
        ${metric('Snapshot TVL', money.format(row.tvl_usd))}
        ${metric('7d TVL change', percent(row.change_7d))}
        ${metric('Days tracked', age(row))}
        ${metric('First tracked', row.listed_at ?? 'Unreported')}
        ${metric('Chains', row.chains.length)}
      </dl>
      <div class="detail-grid">
        <section class="card detail-card" id="value" tabindex="-1">
          <h2>How the value adds up</h2>
          <p class="muted">TVL × family multiple × momentum × track record × chain breadth</p>
          <dl class="factor-list">${metric('Starting TVL', money.format(row.tvl_usd))}
            ${factorLabels.map((label, i) => metric(label + (i === 0 ? ' · ' + row.family : ''), '×' + factors[i])).join('')}
            ${metric('Before rounding', '$' + raw.toLocaleString('en-US', { maximumFractionDigits: 6 }))}
            ${metric('Implied FDV', money.format(row.implied_value_usd))}
          </dl>
          <a class="text-link" href="#/method">Read the model and family multiples →</a>
        </section>
        <section class="card detail-card">
          <h2>Farm plan</h2><p class="muted">${escape(row.family)} playbook · Pilot budgets per step</p>
          <ol class="steps">${row.farm_steps.map(step => `<li>${escape(step)}</li>`).join('')}</ol>
        </section>
      </div>`;
  }

  function renderMethod() {
    return `<a class="back" href="#/">← Back to rankings</a>
      <h1>Value model</h1>
      <p class="lede">Implied FDV estimates the fully diluted value of a hypothetical token using one sealed snapshot. Tracking age measures time since DefiLlama first recorded the protocol.</p>
      <section class="card detail-card method-grid">
        <h2>Which protocols qualify?</h2>
        <p>The ranking starts with records missing both token identifiers. The house screens out bridges, specified staking products, centralized exchanges, and names that signal a wrapped or staked product, an exchange affiliation, or a versioned deployment. These records can represent an existing asset or venue, so a missing identifier alone is weak evidence of a distinct launch. Records with a CoinGecko ID or symbol appear under Live tokens.</p>
        <details class="set-aside">
          <summary>View ${setAside.length} set-aside records and their reasons</summary>
          <div class="table-wrap" tabindex="0" role="region" aria-label="Set-aside records">
            <table><thead><tr><th scope="col">Protocol</th><th scope="col">Screening reason</th></tr></thead>
            <tbody>${setAside.map(row => `<tr><th scope="row">${escape(row.name)}</th><td>${escape(row.reasons.join(' · '))}</td></tr>`).join('')}</tbody></table>
          </div>
        </details>
      </section>
      <div class="detail-grid method-grid">
        <section class="card detail-card">
          <h2>From TVL to implied FDV</h2>
          <ol class="steps">
            <li>Multiply snapshot TVL by the category family’s FDV/TVL multiple.</li>
            <li>Multiply by 1 + ${model.changeWeight} × (7d TVL change ÷ 100). Clip the percent change to ${model.changeMin}% through +${model.changeMax}% and use zero when missing.</li>
            <li>Multiply by ${model.ageBase} + ${model.ageWeight} × ln(1 + min(days tracked, ${model.ageCap})) ÷ ln(1 + ${model.ageCap}). Use ×${model.unknownAgeFactor} if the date is missing.</li>
            <li>Multiply by 1 + ${model.chainWeight} × min(${model.extraChainCap}, max(0, chain count − 1)).</li>
            <li>Rank using full precision, breaking exact ties by slug. Round the displayed value to the nearest whole dollar with a minimum of $1.</li>
          </ol>
        </section>
        <section class="card detail-card">
          <h2>Family multiples</h2>
          <p class="muted">These assumptions proxy fee-generating capacity per dollar of TVL. Turnover and recurring fees carry higher multiples. Custodial balances get a lower multiple because they give a weaker signal of fee-generating liquidity.</p>
          <dl class="factor-list">${Object.entries(families).map(([family, spec]) =>
            `<div><dt>${escape(family)}<small>${escape(spec.categories.join(', ') || 'All remaining categories')}</small></dt><dd>×${spec.multiple.toFixed(2)}</dd></div>`).join('')}</dl>
        </section>
      </div>`;
  }

  function renderLive() {
    return `<a class="back" href="#/">← Back to rankings</a>
      <h1>Live token records</h1>
      <p class="lede">${live.length} protocols with a CoinGecko ID or symbol in the snapshot, ordered by reported circulating market cap.</p>
      <div class="card live-list">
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
    const view = isBoard ? (watch ? 'watch' : 'board') : routePath.slice(1);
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
    } else if (routePath === '/method' || routePath === '/live') {
      $('page').innerHTML = routePath === '/method' ? renderMethod() : renderLive();
      title = routePath === '/method' ? 'Value model' : 'Live token records';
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
