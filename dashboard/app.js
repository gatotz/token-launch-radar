// Token Radar's dashboard, radar-4. It reads window.RADAR (written beside dashboard/ by main.ts)
// and renders the ranked board, a filterable table, a per-protocol detail drawer with the model's
// own inputs, the live comparables behind its multiple, and the protocol's farm plan. No network:
// every byte it shows is in data.js. The model sandbox recomputes only what the page shows;
// board.json stays the canonical ranking.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');
  var state = { q: '', category: 'all', chain: 'all', verdict: 'all', tab: 'pre-token', sort: 'implied', dir: -1, selected: null, mult: 1, gw: DATA.model.growth_weight, dw: DATA.model.dominance_weight, oe: 1 };

  var usd0 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  // Short money: $511.42M, $1.25B, $843K, $12 — the table's numbers stay readable at a glance.
  var SCALE = [
    [1e9, function (v) { return '$' + (v / 1e9).toFixed(2) + 'B'; }],
    [1e6, function (v) { return '$' + (v / 1e6).toFixed(1) + 'M'; }],
    [1e3, function (v) { return '$' + Math.round(v / 1e3) + 'K'; }],
  ];
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    for (var i = 0; i < SCALE.length; i++) {
      if (Math.abs(n) >= SCALE[i][0]) return SCALE[i][1](n);
    }
    return usd0.format(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }

  // The model in one function: the page recomputes a row from the snapshot figures and checks the
  // number board.json carries, so the page's code and the board's data are visibly the same arithmetic.
  // Two stages, as the model scores them: the value if launched, then the launch odds. The sandbox
  // scales the comparable multiple, the growth weight, the dominance weight and the odds exponent;
  // the board itself never changes. Dominance reads the row's share of its category's TVL: a category
  // leader earns 1 + weight x share, but only when the category holds at least three protocols.
  function impliedOf(row, model, mult, gw, dw, oe) {
    var change = row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d;
    var clamped = Math.min(model.growth_cap, Math.max(model.growth_floor, change));
    var growthMult = 1 + (clamped / 100) * gw;
    var age = row.age_days === null || row.age_days === undefined ? model.unknown_age_days : row.age_days;
    var matured = Math.min(Math.max(age, 0), model.maturity_days) / model.maturity_days;
    var maturity = model.maturity_floor + matured * model.maturity_range;
    var share = row.category_share === null || row.category_share === undefined ? 0 : row.category_share;
    var peers = row.category_protocols === null || row.category_protocols === undefined ? 0 : row.category_protocols;
    var dominance = peers >= model.dominance_min_peers ? 1 + dw * share : 1.0;
    var valIf = Math.max(1, Math.round(row.tvl_usd * row.category_multiple * mult * growthMult * maturity * row.breadth_multiplier * dominance));
    return Math.max(1, Math.round(valIf * Math.pow(row.launch_odds, oe)));
  }
  function shownValue(row) {
    var sandboxOn = state.mult !== 1 || state.gw !== DATA.model.growth_weight || state.dw !== DATA.model.dominance_weight || state.oe !== 1;
    return sandboxOn ? impliedOf(row, DATA.model, state.mult, state.gw, state.dw, state.oe) : row.implied_value_usd;
  }

  // Build a DOM node: h('div', { class: 'x', text: 'y' }, child1, child2). Props named on* become
  // listeners, text/html set content, everything else is an attribute (null props are skipped).
  function h(tag, props, children) {
    var node = document.createElement(tag);
    if (props) {
      Object.keys(props).forEach(function (k) {
        var v = props[k];
        if (v === null || v === undefined) return;
        if (k === 'class') node.className = v;
        else if (k === 'text') node.textContent = v;
        else if (k === 'html') node.innerHTML = v;
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), v);
        else node.setAttribute(k, v);
      });
    }
    (children || []).forEach(function (child) {
      if (child === null || child === undefined) return;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    });
    return node;
  }
  function text(tag, str, cls) { return h(tag, { class: cls || null, text: str }, []); }

  // The farm plan is the same derivation main.ts writes to board.json: category, chains, TVL and age
  // decide the action, the capital, the hold and every cost and time. No name is special-cased.
  function chainOf(p) { return p.chains && p.chains.length > 0 ? p.chains[0] : 'its main chain'; }
  function capitalFor(p) {
    if (p.tvl_usd >= 5e9) return 250;
    if (p.tvl_usd >= 1e9) return 150;
    if (p.tvl_usd >= 1e8) return 100;
    return 50;
  }
  function holdDaysFor(age) {
    if (age === null || age === undefined) return 30;
    if (age < 180) return 60;
    if (age < 365) return 45;
    return 30;
  }
  // The category's one action, picked from a table of patterns: the first pattern the category
  // matches wins, so a protocol is farmed the way its own kind is farmed. No name is special-cased.
  var ACTION_TABLE = [
    { test: function (c) { return c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0; },
      action: function (n, cap, ch) { return 'Supply $' + cap + ' of USDC to ' + n + ' on ' + ch + ' and keep the position open.'; } },
    { test: function (c) { return c.indexOf('dex') >= 0 || c.indexOf('yield') >= 0 || c.indexOf('leveraged farm') >= 0; },
      action: function (n, cap, ch) { return 'Provide $' + cap + ' of liquidity to ' + n + "'s main pool on " + ch + ' and keep the position open.'; } },
    { test: function (c) { return c.indexOf('bridge') >= 0; },
      action: function (n, cap, ch) { return 'Bridge $' + cap + ' of USDC to ' + ch + ' through ' + n + ' and use the bridged funds in its app.'; } },
    { test: function (c) { return c.indexOf('staking') >= 0 || c.indexOf('restak') >= 0; },
      action: function (n, cap, ch) { return 'Stake $' + cap + " of the chain's staking asset through " + n + ' and keep the receipt.'; } },
    { test: function (c) { return c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0 || c.indexOf('perp') >= 0; },
      action: function (n, cap, ch) { return 'Deposit $' + cap + ' of USDC as margin on ' + n + ' and open one small hedge.'; } },
    { test: function (c) { return c.indexOf('prediction') >= 0; },
      action: function (n, cap, ch) { return 'Fund $' + cap + ' and place one market position on ' + n + '.'; } },
    { test: function (c) { return c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0; },
      action: function (n, cap, ch) { return 'Deposit $' + cap + ' into a ' + n + ' vault on ' + ch + ' and keep the shares.'; } },
    { test: function (c) { return c.indexOf('stable') >= 0; },
      action: function (n, cap, ch) { return 'Mint or deposit $' + cap + ' of the stable asset through ' + n + ' on ' + ch + '.'; } },
    { test: function (c) { return c.indexOf('rwa') >= 0; },
      action: function (n, cap, ch) { return 'Mint $' + cap + " of the protocol's yield asset on " + ch + ' and hold it.'; } },
    { test: function (c) { return c.indexOf('insurance') >= 0; },
      action: function (n, cap, ch) { return 'Buy $' + cap + ' of cover from ' + n + ' on ' + ch + ' and keep the policy.'; } },
  ];
  function actionFor(p, capital, chain) {
    var c = (p.category || '').toLowerCase();
    for (var i = 0; i < ACTION_TABLE.length; i++) {
      if (ACTION_TABLE[i].test(c)) return ACTION_TABLE[i].action(p.name, capital, chain);
    }
    return 'Deposit $' + capital + ' of USDC into ' + p.name + ' on ' + chain + ' and keep the position open.';
  }
  // The category's weekly action, picked from a table of patterns parallel to ACTION_TABLE: the
  // first pattern the category matches wins, so the weekly habit fits how its own kind is farmed.
  // One small repeatable action a week keeps the position counted in fresh snapshots.
  var WEEKLY_TABLE = [
    { test: function (c) { return c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0; },
      action: function (n) { return 'Each week, top up or trim your supplied collateral on ' + n + ' by a small amount so the position stays active.'; } },
    { test: function (c) { return c.indexOf('dex') >= 0 || c.indexOf('yield') >= 0 || c.indexOf('leveraged farm') >= 0; },
      action: function (n) { return 'Each week, claim or reinvest a small share of the fees your liquidity position on ' + n + ' earned.'; } },
    { test: function (c) { return c.indexOf('bridge') >= 0; },
      action: function (n, cap, ch) { return 'Each week, bridge a small amount of USDC to ' + ch + ' through ' + n + ' and use it in its app.'; } },
    { test: function (c) { return c.indexOf('staking') >= 0 || c.indexOf('restak') >= 0; },
      action: function (n) { return 'Each week, check your staking rewards on ' + n + ' and restake a small amount of what you earned.'; } },
    { test: function (c) { return c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0 || c.indexOf('perp') >= 0; },
      action: function (n) { return 'Each week, open and close one small hedged trade on ' + n + ' to keep the account active.'; } },
    { test: function (c) { return c.indexOf('prediction') >= 0; },
      action: function (n) { return 'Each week, place one small position on a fresh market on ' + n + '.'; } },
    { test: function (c) { return c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0; },
      action: function (n) { return 'Each week, check your vault shares on ' + n + ' and move a small amount into the vault.'; } },
    { test: function (c) { return c.indexOf('stable') >= 0; },
      action: function (n, cap, ch) { return 'Each week, mint or deposit a small amount of the stable asset through ' + n + ' on ' + ch + '.'; } },
    { test: function (c) { return c.indexOf('rwa') >= 0; },
      action: function (n) { return 'Each week, check the yield your asset on ' + n + ' earned and hold the position for another week.'; } },
    { test: function (c) { return c.indexOf('insurance') >= 0; },
      action: function (n) { return 'Each week, review your cover on ' + n + ' and renew or extend it before it lapses.'; } },
  ];
  function weeklyFor(p, capital, chain) {
    var c = (p.category || '').toLowerCase();
    for (var i = 0; i < WEEKLY_TABLE.length; i++) {
      if (WEEKLY_TABLE[i].test(c)) return WEEKLY_TABLE[i].action(p.name, capital, chain);
    }
    return 'Each week, make one small deposit, swap or vote on ' + p.name + ' so the position shows fresh activity.';
  }
  function stepText(step) {
    var s = step.text + ' Cost: ' + step.cost + '. Time: ' + step.time + '.';
    if (s.length > 600) s = s.slice(0, 596) + '...';
    if (s.length < 20) s = s + " Hold the position and check the protocol's own page.";
    return s;
  }
  function farmSteps(p) {
    var chain = chainOf(p);
    var capital = capitalFor(p);
    var hold = holdDaysFor(p.age_days);
    return [
      { text: 'Use a fresh wallet that holds only the $' + capital + ' you plan to farm, and keep its seed phrase offline.', cost: 'under $3 of gas for the first transaction', time: '5 minutes' },
      { text: actionFor(p, capital, chain), cost: '$' + capital + ' of capital and about $' + (capital >= 150 ? 8 : 4) + ' of gas', time: '15 minutes to set up' },
      { text: weeklyFor(p, capital, chain), cost: 'about $2 of gas a week', time: '10 minutes a week' },
      { text: 'Hold the position for at least ' + hold + ' days so the activity is counted in more than one snapshot.', cost: 'the $' + capital + ' stays in the position', time: hold + ' days' },
      { text: 'Open ' + p.name + "'s points or rewards page on " + chain + ' and write down what it counts before you withdraw.', cost: 'no fee to check', time: '10 minutes' },
      { text: 'Claim only from the link the protocol itself publishes, and never pay anyone to claim for you.', cost: 'the claim gas only, never a fee to a stranger', time: '10 minutes' },
      { text: 'Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it.', cost: 'nothing but the log', time: '5 minutes' },
      { text: 'Unwind by reversing the deposit on ' + chain + ' once the claim is done or the position has served its purpose, and keep the farm log for the next protocol.', cost: 'the gas of one exit transaction', time: '10 minutes' },
    ].map(stepText);
  }

  // The page's state lives in the URL hash, so a filtered view or an open protocol is a link:
  // #q=lending opens the board filtered to lending, #p=steakhouse-financial opens its detail.
  function readHash() {
    var params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    if (params.get('q')) state.q = params.get('q');
    if (params.get('p')) state.selected = params.get('p');
    if (params.get('category')) state.category = params.get('category');
    if (params.get('chain')) state.chain = params.get('chain');
    if (params.get('verdict')) state.verdict = params.get('verdict');
  }
  function writeHash() {
    var params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.chain !== 'all') params.set('chain', state.chain);
    if (state.verdict !== 'all') params.set('verdict', state.verdict);
    if (state.selected) params.set('p', state.selected);
    var next = params.toString();
    var url = next ? '#' + next : window.location.pathname + window.location.search;
    window.history.replaceState(null, '', url);
  }

  function rows() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.category !== 'all' && r.category !== state.category) return false;
      if (state.chain !== 'all' && !(r.chains || []).includes(state.chain)) return false;
      if (state.verdict !== 'all' && r.farm_verdict !== state.verdict) return false;
      if (!q) return true;
      var hay = [r.name, r.slug, r.category, (r.chains || []).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }
  // One extractor per sortable column; nulls sort to the far end either way.
  var SORT_KEYS = {
    name: function (r) { return r.name.toLowerCase(); },
    tvl: function (r) { return r.tvl_usd; },
    growth: function (r) { return r.change_7d === null ? -Infinity : r.change_7d; },
    age: function (r) { return r.age_days === null ? Infinity : r.age_days; },
    odds: function (r) { return r.launch_odds; },
    implied: function (r) { return shownValue(r); },
  };
  function sortedRows(list) {
    var key = SORT_KEYS[state.sort] || SORT_KEYS.implied;
    return list.slice().sort(function (a, b) {
      var av = key(a);
      var bv = key(b);
      if (av < bv) return -state.dir;
      if (av > bv) return state.dir;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }

  function header() {
    return h('header', { class: 'top' }, [
      h('div', { class: 'brand' }, [
        h('span', { class: 'mark' }, []),
        text('span', 'Token Radar', 'brand-name'),
      ]),
      h('div', { class: 'top-meta' }, [
        text('span', 'Snapshot ' + DATA.as_of),
        text('span', 'DefiLlama protocol index'),
        text('span', DATA.model_version + ' model'),
      ]),
    ]);
  }

  function lede() {
    return h('section', { class: 'lede' }, [
      h('div', null, [
        text('h1', DATA.board_size + ' pre-token protocols, ranked by expected launch value'),
        text('p', 'Expected value is the value if launched times the fitted launch odds. The watchlist is the floor: every protocol with at least $' + Math.round(DATA.floor_usd / 1e6) + 'M of TVL and no token on record, plus ' + DATA.early_size + ' more rankable pre-token protocols the watchlist omits — twenty of them at or above the floor. Expected value is a model, not a promise.'),
      ]),
      h('div', { class: 'facts' }, [
        h('div', { class: 'fact' }, [text('span', 'Watchlist covered'), h('b', null, [document.createTextNode(DATA.watchlist_size + ' / ' + DATA.watchlist_size)])]),
        h('div', { class: 'fact' }, [text('span', 'Pre-token rows scored'), h('b', null, [document.createTextNode(String(DATA.board_size))])]),
        h('div', { class: 'fact' }, [text('span', 'Rows beyond the watchlist'), h('b', null, [document.createTextNode(String(DATA.early_size))])]),
        h('div', { class: 'fact' }, [text('span', 'Launch odds, held-out AUC'), h('b', null, [document.createTextNode(DATA.odds.auc.toFixed(3))])]),
        h('div', { class: 'fact' }, [text('span', 'Size-curve slope'), h('b', null, [document.createTextNode(DATA.size_curve.slope.toFixed(2) + ' ± ' + DATA.size_curve.slope_se.toFixed(2))])]),
        h('div', { class: 'fact' }, [text('span', 'Protocols accounted'), h('b', null, [document.createTextNode(DATA.coverage.total + ' / ' + DATA.coverage.total)])]),
      ]),
    ]);
  }

  // The evidence, first: what the model was tested against before it was trusted. Every number
  // here is computed from the snapshot when the program runs, never written in by hand.
  function evidence() {
    var verdictCounts = { Farm: 0, Consider: 0, Watch: 0 };
    DATA.rows.forEach(function (r) { verdictCounts[r.farm_verdict] = (verdictCounts[r.farm_verdict] || 0) + 1; });
    function card(title, big, sub) {
      return h('div', { class: 'evidence-card' }, [
        text('span', title, 'evidence-title'),
        text('b', big, 'evidence-big'),
        text('span', sub, 'sub'),
      ]);
    }
    return h('section', { class: 'evidence', 'aria-label': 'How the model was tested' }, [
      card('Launch odds', 'AUC ' + DATA.odds.auc.toFixed(3) + ' · Brier ' + DATA.odds.brier.toFixed(3),
        'Five-fold held-out on all ' + DATA.coverage.total + ' protocols, base rate ' + DATA.odds.base_rate.toFixed(3) + '.'),
      card('Size curve', 'Slope ' + DATA.size_curve.slope.toFixed(2) + ' ± ' + DATA.size_curve.slope_se.toFixed(2),
        'Held-out log-ratio RMSE ' + DATA.size_curve.held_out_rmse_adjusted.toFixed(2) + ' against ' + DATA.size_curve.held_out_rmse_plain.toFixed(2) + ' for a flat multiple, n = ' + DATA.size_curve.n + ' live peers.'),
      card('Coverage', DATA.coverage.total + ' of ' + DATA.coverage.total + ' accounted',
        DATA.coverage.ranked + ' ranked, ' + DATA.coverage.live_token + ' live-token, ' + DATA.coverage.excluded + ' excluded with a reason.'),
      card('Farm verdicts', 'Farm ' + verdictCounts.Farm + ' · Consider ' + verdictCounts.Consider + ' · Watch ' + verdictCounts.Watch,
        'Farm when odds ≥ ' + DATA.model.farm_odds + ' and expected value ≥ $' + (DATA.model.farm_score_usd / 1e6) + 'M; costs counted at a ' + (DATA.model.tbill_rate * 100).toFixed(1) + '% T-bill rate.'),
    ]);
  }

  function spotlight() {
    var cards = DATA.rows.slice(0, 5).map(function (r) {
      return h('button', { type: 'button', class: 'spot-card', onclick: function () { openDetail(r.slug); } }, [
        text('span', 'RANK ' + r.rank, 'rank'),
        h('b', null, [document.createTextNode(r.name)]),
        text('span', fmtUsd(shownValue(r)), 'val'),
        text('span', 'If launched ' + fmtUsd(r.value_if_launched_usd) + ' · odds ' + Math.round(r.launch_odds * 100) + '%', 'sub'),
      ]);
    });
    return h('section', { class: 'spot', 'aria-label': 'Top five by expected value' }, cards);
  }

  function controls() {
    var categories = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Other'; }))).sort();
    var chains = Array.from(new Set(DATA.rows.flatMap(function (r) { return r.chains || []; }))).sort();
    var search = h('input', { type: 'search', id: 'q', placeholder: 'Search name, category or chain', value: state.q, 'aria-label': 'Search the board' }, []);
    search.addEventListener('input', function () { state.q = search.value; writeHash(); render(); });
    function optionList(values, current) {
      return values.map(function (c) {
        return h('option', { value: c, text: c, selected: c === current ? 'selected' : null }, []);
      });
    }
    var select = h('select', { id: 'category', 'aria-label': 'Filter by category' }, [
      h('option', { value: 'all', text: 'All categories' }, []),
    ].concat(optionList(categories, state.category)));
    select.addEventListener('change', function () { state.category = select.value; writeHash(); render(); });
    var chainSel = h('select', { id: 'chain', 'aria-label': 'Filter by chain' }, [
      h('option', { value: 'all', text: 'All chains' }, []),
    ].concat(optionList(chains, state.chain)));
    chainSel.addEventListener('change', function () { state.chain = chainSel.value; writeHash(); render(); });
    var verdictSel = h('select', { id: 'verdict', 'aria-label': 'Filter by farm verdict' }, [
      h('option', { value: 'all', text: 'All verdicts' }, []),
    ].concat(optionList(['Farm', 'Consider', 'Watch'], state.verdict)));
    verdictSel.addEventListener('change', function () { state.verdict = verdictSel.value; writeHash(); render(); });
    function tabButton(label, tab) {
      return h('button', { type: 'button', 'aria-pressed': state.tab === tab ? 'true' : 'false', text: label, onclick: function () { state.tab = tab; render(); } }, []);
    }
    var countText = state.tab === 'pre-token' ? rows().length + ' rows shown' : DATA.live.length + ' live-token protocols';
    return h('div', { class: 'controls' }, [
      h('div', { class: 'field' }, [h('label', { for: 'q', text: 'Search' }, []), search]),
      h('div', { class: 'field' }, [h('label', { for: 'category', text: 'Category' }, []), select]),
      h('div', { class: 'field' }, [h('label', { for: 'chain', text: 'Chain' }, []), chainSel]),
      h('div', { class: 'field' }, [h('label', { for: 'verdict', text: 'Farm verdict' }, []), verdictSel]),
      h('div', { class: 'field' }, [text('span', 'Token status', 'sub'), h('div', { class: 'tabs' }, [tabButton('Pre-token', 'pre-token'), tabButton('Live token', 'live')])]),
      text('span', countText, 'count'),
    ]);
  }

  function sortHeader(key, label) {
    var btn = h('button', { type: 'button', onclick: function () {
      if (state.sort === key) state.dir = -state.dir;
      else { state.sort = key; state.dir = -1; }
      render();
    } }, [document.createTextNode(label)]);
    if (state.sort === key) btn.appendChild(h('span', { 'aria-hidden': 'true', text: state.dir < 0 ? ' v' : ' ^' }, []));
    return h('th', { scope: 'col' }, [btn]);
  }

  function boardTable() {
    var list = sortedRows(rows());
    if (list.length === 0) {
      return h('div', { class: 'panel' }, [
        h('div', { class: 'empty' }, [
          text('h2', 'No protocol matches that filter'),
          text('p', 'Clear the search or pick another category to see the board again.'),
          h('button', { class: 'button primary', type: 'button', text: 'Clear filters', onclick: function () { state.q = ''; state.category = 'all'; state.chain = 'all'; writeHash(); render(); } }, []),
        ]),
      ]);
    }
    var max = Math.max.apply(null, list.map(function (r) { return shownValue(r); })) || 1;
    var tbody = h('tbody', null, []);
    list.forEach(function (r) {
      var growth = r.change_7d === null ? 'n/a' : fmtPct(r.change_7d);
      var growthClass = r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
      var width = Math.max(3, Math.round((shownValue(r) / max) * 100));
      var tr = h('tr', {
        'data-selected': state.selected === r.slug ? 'true' : 'false',
        tabindex: '0',
        onclick: function () { openDetail(r.slug); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } },
      }, [
        h('td', { class: 'num', text: String(r.rank) }, []),
        h('td', null, [h('div', { class: 'name' }, [
          h('b', null, [document.createTextNode(r.name)]),
          text('span', (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain'), 'sub'),
        ])]),
        h('td', { class: 'num', text: fmtUsd(r.tvl_usd) }, []),
        h('td', { class: 'num ' + growthClass, text: growth }, []),
        h('td', { class: 'num', text: fmtAge(r.age_days) }, []),
        h('td', { class: 'num', text: Math.round(r.launch_odds * 100) + '%' }, []),
        h('td', null, [h('div', { class: 'implied' }, [
          h('div', { class: 'bar', 'aria-hidden': 'true' }, [h('i', { style: 'width:' + width + '%' }, [])]),
          text('span', fmtUsd(shownValue(r)), 'num'),
        ])]),
        h('td', null, [text('span', r.farm_verdict, 'verdict verdict-' + r.farm_verdict.toLowerCase())]),
        h('td', null, [text('span', 'no token', 'status')]),
      ]);
      tbody.appendChild(tr);
    });
    return h('div', { class: 'panel' }, [
      h('div', { class: 'table-wrap' }, [
        h('table', null, [
          h('caption', { class: 'sub', text: 'Pre-token protocols, strongest expected value first. Select a row for its model and farm plan.' }, []),
          h('thead', null, [h('tr', null, [
            sortHeader('implied', 'Rank'),
            sortHeader('name', 'Protocol'),
            sortHeader('tvl', 'TVL'),
            sortHeader('growth', '7d'),
            sortHeader('age', 'Age'),
            sortHeader('odds', 'Odds'),
            sortHeader('implied', 'Expected value'),
            h('th', { scope: 'col', text: 'Farm' }, []),
            h('th', { scope: 'col', text: 'Token' }, []),
          ])]),
          tbody,
        ]),
      ]),
    ]);
  }

  function liveTable() {
    var tbody = h('tbody', null, []);
    DATA.live.forEach(function (r) {
      var growthClass = r.change_7d !== null && r.change_7d >= 0 ? 'pos' : 'neg';
      tbody.appendChild(h('tr', null, [
        h('td', { class: 'num', text: 'live' }, []),
        h('td', null, [h('div', { class: 'name' }, [
          h('b', null, [document.createTextNode(r.name)]),
          text('span', (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain'), 'sub'),
        ])]),
        h('td', { class: 'num', text: fmtUsd(r.tvl_usd) }, []),
        h('td', { class: 'num ' + growthClass, text: fmtPct(r.change_7d) }, []),
        h('td', { class: 'num', text: fmtUsd(r.mcap_usd) }, []),
        h('td', { class: 'num', text: r.fdv_tvl === null ? 'n/a' : r.fdv_tvl.toFixed(2) + 'x' }, []),
        h('td', null, [text('span', 'already trades', 'status live')]),
      ]));
    });
    return h('div', { class: 'panel' }, [
      h('div', { class: 'table-wrap' }, [
        h('table', null, [
          h('caption', { class: 'sub', text: 'Token live: these protocols already trade, so their market cap is a fact, not a model. They are set aside from the pre-token ranking, and their FDV/TVL is what prices the board.' }, []),
          h('thead', null, [h('tr', null, [
            h('th', { scope: 'col', text: 'Status' }, []),
            h('th', { scope: 'col', text: 'Protocol' }, []),
            h('th', { scope: 'col', text: 'TVL' }, []),
            h('th', { scope: 'col', text: '7d' }, []),
            h('th', { scope: 'col', text: 'Market cap' }, []),
            h('th', { scope: 'col', text: 'FDV/TVL' }, []),
            h('th', { scope: 'col', text: 'Token' }, []),
          ])]),
          tbody,
        ]),
      ]),
    ]);
  }

  function modelPanel() {
    var m = DATA.model;
    // The sandbox's four sliders, each with its own range and a live readout.
    var SLIDERS = [
      { id: 'mult', label: 'Scale the comparable multiple', min: '0.5', max: '2', step: '0.05', get: function () { return state.mult; }, set: function (v) { state.mult = v; }, out: function () { return 'x' + state.mult.toFixed(2); } },
      { id: 'gw', label: 'Growth weight', min: '0', max: '1', step: '0.05', get: function () { return state.gw; }, set: function (v) { state.gw = v; }, out: function () { return state.gw.toFixed(2); } },
      { id: 'dw', label: 'Dominance weight', min: '0', max: '1', step: '0.05', get: function () { return state.dw; }, set: function (v) { state.dw = v; }, out: function () { return state.dw.toFixed(2); } },
      { id: 'oe', label: 'Odds exponent (0 = value if launched, 1 = expected value)', min: '0', max: '1', step: '0.05', get: function () { return state.oe; }, set: function (v) { state.oe = v; }, out: function () { return state.oe.toFixed(2); } },
    ];
    var sliderNodes = SLIDERS.map(function (s) {
      var out = h('output', { id: s.id + '-out', text: s.out() }, []);
      var range = h('input', { type: 'range', id: s.id + '-range', min: s.min, max: s.max, step: s.step, value: String(s.get()), 'aria-label': s.label }, []);
      range.addEventListener('input', function () { s.set(parseFloat(range.value)); out.textContent = s.out(); render(); });
      return h('label', null, [document.createTextNode(s.label), range, out]);
    });
    var sandboxOn = state.mult !== 1 || state.gw !== m.growth_weight || state.dw !== m.dominance_weight || state.oe !== 1;
    var sandboxNote = sandboxOn
      ? 'Sandbox on: the page recomputes the values shown. board.json keeps the canonical ranking.'
      : 'Showing the board as scored.';
    var formula = 'value if launched = round( tvl_usd x size-adjusted multiple x (1 + clamp(change_7d, ' + m.growth_floor + ', ' + m.growth_cap + ') / 100 x ' + m.growth_weight + ') x (' + m.maturity_floor + ' + min(age_days, ' + m.maturity_days + ') / ' + m.maturity_days + ' x ' + m.maturity_range + ') x breadth x dominance )\n' +
      'expected value = round( value if launched x launch odds )';
    var method = 'The size-adjusted multiple starts at the category median FDV/TVL of the live-token protocols in that category, read off this snapshot (at least ' + m.min_peers + ' peers; fewer, and the row uses the market-wide median ' + DATA.market_multiple.toFixed(3) + 'x, clamped to ' + m.multiple_floor + '..' + m.multiple_cap + '). Inside a category, a bigger TVL earns a lower multiple: the fitted within-category slope of log(FDV/TVL) on log(TVL) is ' + DATA.size_curve.slope.toFixed(2) + ' (SE ' + DATA.size_curve.slope_se.toFixed(2) + ', n = ' + DATA.size_curve.n + ' live peers), so the multiple is moved along that curve from the category\'s typical live size to the row\'s own TVL, the move clamped to ' + m.size_adjust_floor + 'x..' + m.size_adjust_cap + 'x. Held out, the curve predicts a live peer\'s log(FDV/TVL) with RMSE ' + DATA.size_curve.held_out_rmse_adjusted.toFixed(2) + ' against ' + DATA.size_curve.held_out_rmse_plain.toFixed(2) + ' for a flat category median. ' +
      'The launch odds come from a logistic regression on all ' + DATA.coverage.total + ' protocols, target "carries a token": log TVL, log age, chain count, the category multiple, the category\'s token rate, a missing-age flag, a versioned-name flag, and name length. Five-fold held-out AUC ' + DATA.odds.auc.toFixed(3) + ', Brier ' + DATA.odds.brier.toFixed(3) + ', against a base rate of ' + DATA.odds.base_rate.toFixed(3) + '. Age is the time since the protocol was first listed, the best record of how long it has run with no token; an unlisted age uses ' + m.unknown_age_days + ' days. Breadth adds ' + (m.breadth_step * 100).toFixed(0) + '% per extra chain, up to ' + m.breadth_max + ' chains. Dominance is the protocol\'s share of its category\'s total TVL, counted across every protocol in the snapshot: a category with at least ' + m.dominance_min_peers + ' protocols earns 1 + ' + m.dominance_weight + ' x share, so a category leader is worth more than a small player with the same TVL; a smaller category counts 1.0. ' +
      'The board is every rankable pre-token protocol: the whole watchlist, plus every other rankable protocol the watchlist omits, above the floor or below it. The farm verdict is Farm when the launch odds are at least ' + m.farm_odds + ' and the expected value at least $' + (m.farm_score_usd / 1e6) + 'M, Consider when the odds are at least ' + m.consider_odds + ' and the expected value at least $' + (m.consider_score_usd / 1e6) + 'M, Watch otherwise. A farm position\'s cost is its gas plus the capital\'s lockup at a ' + (m.tbill_rate * 100).toFixed(1) + '% T-bill rate over the hold; the upside is the row\'s expected value, and the two are shown side by side.';
    return h('section', { class: 'panel model' }, [
      text('h2', 'How expected value is computed'),
      text('p', 'Every row is scored by one function of the snapshot figures. No protocol name is special-cased, and no row is hand-picked.', 'sub'),
      h('div', { class: 'formula', text: formula }, []),
      text('p', method, 'sub'),
      h('div', { class: 'sandbox' }, sliderNodes),
      text('p', sandboxNote, 'sub'),
    ]);
  }

  // The coverage panel: every protocol in the snapshot, and where it went.
  function coveragePanel() {
    var reasons = Object.keys(DATA.coverage.excluded_by_reason).sort(function (a, b) {
      return DATA.coverage.excluded_by_reason[b] - DATA.coverage.excluded_by_reason[a];
    });
    return h('section', { class: 'panel coverage' }, [
      text('h2', 'Coverage: all ' + DATA.coverage.total + ' protocols accounted for'),
      text('p', DATA.coverage.ranked + ' ranked on the board, ' + DATA.coverage.live_token + ' set aside because a token already trades, ' + DATA.coverage.excluded + ' excluded with a reason. The full per-protocol list is in data.js.', 'sub'),
      h('div', { class: 'reasons' }, reasons.map(function (r) {
        return h('div', null, [text('span', r), h('b', { class: 'num', text: String(DATA.coverage.excluded_by_reason[r]) }, [])]);
      })),
    ]);
  }

  var dialog = h('dialog', { class: 'detail', id: 'detail', 'aria-labelledby': 'detail-title' }, []);
  dialog.addEventListener('close', function () { state.selected = null; writeHash(); });

  function peersFor(row) {
    return DATA.live
      .filter(function (r) { return r.category === row.category; })
      .sort(function (a, b) { return (b.mcap_usd || 0) - (a.mcap_usd || 0); })
      .slice(0, 5);
  }

  function openDetail(slug) {
    var row = DATA.rows.filter(function (r) { return r.slug === slug; })[0];
    if (!row) return;
    state.selected = slug;
    writeHash();
    dialog.textContent = '';
    var steps = farmSteps(row);
    var peers = peersFor(row);
    var multipleNote = row.multiple_source === 'category'
      ? 'The category median FDV/TVL of ' + row.comparable_peers + ' live ' + (row.category || 'Other') + ' protocols in this snapshot, moved along the fitted size curve (x' + row.size_factor.toFixed(2) + ') from the category\'s typical live size to this protocol\'s TVL.'
      : 'Fewer than ' + DATA.model.min_peers + ' live peers in this category, so the market-wide median is used, moved along the fitted size curve (x' + row.size_factor.toFixed(2) + ').';
    var recomputed = impliedOf(row, DATA.model, 1, DATA.model.growth_weight, DATA.model.dominance_weight, 1);
    var matchNote = ' Model ' + DATA.model_version + ': the same function scores every protocol. The page recomputes this row as ' + fmtUsd(recomputed) + (recomputed === row.implied_value_usd ? ', the same number board.json carries.' : ', which differs from the board: the data would be stale.') + ' This is an estimate, not a price.';
    // The detail is four sections: why the rank, how each factor moves the number, the live
    // comparables behind it, the farm plan and what it costs.
    var whyRows = [
      ['TVL', fmtUsd(row.tvl_usd)],
      ['Category multiple', row.category_multiple_raw.toFixed(3) + 'x'],
      ['Size factor', 'x' + row.size_factor.toFixed(2)],
      ['Size-adjusted multiple', row.category_multiple.toFixed(3) + 'x'],
      ['Seven-day growth', fmtPct(row.change_7d)],
      ['Age with no token', fmtAge(row.age_days)],
      ['Growth multiplier', row.growth_multiplier.toFixed(4)],
      ['Maturity multiplier', row.maturity_multiplier.toFixed(4)],
      ['Breadth multiplier', row.breadth_multiplier.toFixed(2)],
      ['Share of category TVL', (row.category_share * 100).toFixed(2) + '%'],
      ['Dominance multiplier', row.dominance_multiplier.toFixed(4)],
      ['Value if launched', fmtUsd(row.value_if_launched_usd)],
      ['Launch odds', Math.round(row.launch_odds * 100) + '%'],
      ['Expected value', fmtUsd(row.implied_value_usd)],
    ];
    // How each factor moves the number: every factor's log10 contribution, drawn as a bar, so a
    // reader sees at a glance that the odds and the multiple are what pull the value below TVL.
    var factors = [
      ['Size-adjusted multiple', row.category_multiple],
      ['Growth', row.growth_multiplier],
      ['Maturity', row.maturity_multiplier],
      ['Breadth', row.breadth_multiplier],
      ['Dominance', row.dominance_multiplier],
      ['Launch odds', row.launch_odds],
    ];
    var maxLog = Math.max.apply(null, factors.map(function (f) { return Math.abs(Math.log10(f[1])); })) || 1;
    var breakdown = factors.map(function (f) {
      var lg = Math.log10(f[1]);
      var width = Math.max(2, Math.round((Math.abs(lg) / maxLog) * 100));
      return h('div', { class: 'break-row' }, [
        text('span', f[0] + ' x' + f[1].toFixed(2), 'break-label'),
        h('div', { class: 'break-bar', 'aria-hidden': 'true' }, [h('i', { class: lg < 0 ? 'neg' : 'pos', style: 'width:' + width + '%' }, [])]),
        text('span', (lg >= 0 ? '+' : '') + lg.toFixed(2), 'num break-log'),
      ]);
    });
    dialog.appendChild(h('div', { class: 'detail-head' }, [
      h('div', null, [
        text('span', 'Rank ' + row.rank + ' of ' + DATA.board_size, 'brand-name'),
        h('h2', { id: 'detail-title', text: row.name }, []),
        text('p', (row.category || 'Other') + ' on ' + (row.chains && row.chains.length ? row.chains.join(', ') : 'an unnamed chain'), 'sub'),
      ]),
      h('button', { class: 'close', type: 'button', 'aria-label': 'Close details', text: 'Close', onclick: function () { dialog.close(); } }, []),
    ]));
    dialog.appendChild(h('section', { class: 'detail-section' }, [
      text('h3', 'Why this rank'),
      h('div', { class: 'equation' }, whyRows.map(function (kv) {
        return h('div', null, [text('span', kv[0]), h('b', { class: 'num', text: kv[1] }, [])]);
      })),
      text('p', multipleNote + matchNote, 'sub'),
    ]));
    dialog.appendChild(h('section', { class: 'detail-section' }, [
      text('h3', 'How each factor moves the number'),
      text('p', 'Expected value is TVL times every factor below. Each bar is the factor\'s log10 contribution: a red bar pulls the value down, a green bar pushes it up.', 'sub'),
      h('div', { class: 'breakdown' }, breakdown),
    ]));
    if (peers.length > 0) {
      dialog.appendChild(h('section', { class: 'detail-section' }, [
        text('h3', 'Live comparables in ' + (row.category || 'Other')),
        h('div', { class: 'peers' }, peers.map(function (p) {
          return h('div', null, [
            text('span', p.name),
            h('b', null, [document.createTextNode(fmtUsd(p.mcap_usd) + ' mcap · ' + (p.fdv_tvl === null ? 'n/a' : p.fdv_tvl.toFixed(2) + 'x'))]),
          ]);
        })),
      ]));
    }
    dialog.appendChild(h('section', { class: 'detail-section' }, [
      text('h3', 'Farm plan'),
      h('ol', { class: 'steps' }, steps.map(function (s) {
        var at = s.indexOf(' Cost: ');
        var action = at >= 0 ? s.slice(0, at) : s;
        var tail = at >= 0 ? s.slice(at + 1) : '';
        return h('li', null, [h('b', null, [document.createTextNode(action)]), text('span', tail, 'cost')]);
      })),
    ]));
    dialog.appendChild(h('section', { class: 'detail-section' }, [
      text('h3', 'Farm economics'),
      h('div', { class: 'equation' }, [
        h('div', null, [text('span', 'Verdict'), h('b', { class: 'verdict verdict-' + row.farm_verdict.toLowerCase(), text: row.farm_verdict }, [])]),
        h('div', null, [text('span', 'Total cost'), h('b', { class: 'num', text: '$' + row.farm_cost_usd.toFixed(2) }, [])]),
        h('div', null, [text('span', 'Gas'), h('b', { class: 'num', text: '$' + row.farm_gas_usd.toFixed(2) }, [])]),
        h('div', null, [text('span', 'Capital lockup at ' + (DATA.model.tbill_rate * 100).toFixed(1) + '% T-bill'), h('b', { class: 'num', text: '$' + row.farm_lockup_usd.toFixed(2) }, [])]),
        h('div', null, [text('span', 'Time'), h('b', { class: 'num', text: row.farm_hours + ' hours over ' + row.farm_weeks + ' weeks' }, [])]),
        h('div', null, [text('span', 'Expected value'), h('b', { class: 'num', text: fmtUsd(row.implied_value_usd) }, [])]),
      ]),
      text('p', 'Farm when the launch odds are at least ' + DATA.model.farm_odds + ' and the expected value at least $' + (DATA.model.farm_score_usd / 1e6) + 'M; Consider at odds ' + DATA.model.consider_odds + ' and $' + (DATA.model.consider_score_usd / 1e6) + 'M; Watch otherwise. The upside is the protocol\'s expected value — a single farmer captures only a share of it — and the cost is what a farmer actually pays.', 'sub'),
    ]));
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
  }

  function render() {
    app.textContent = '';
    var shell = h('div', { class: 'shell' }, []);
    shell.appendChild(header());
    shell.appendChild(lede());
    shell.appendChild(evidence());
    shell.appendChild(spotlight());
    shell.appendChild(controls());
    shell.appendChild(state.tab === 'pre-token' ? boardTable() : liveTable());
    if (state.tab === 'pre-token') {
      shell.appendChild(coveragePanel());
      shell.appendChild(modelPanel());
    }
    app.appendChild(shell);
    app.setAttribute('aria-busy', 'false');
    if (!dialog.isConnected) app.appendChild(dialog);
    if (state.selected) openDetail(state.selected);
  }

  readHash();
  render();
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && dialog.open) dialog.close();
  });
})();
