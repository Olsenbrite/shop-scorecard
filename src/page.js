// Builds the whole page as one HTML string. Charts are hand-written SVG.

const escapeHtml = (text) => String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const percent = (share) => `${Number((share * 100).toFixed(1))}%`; // 0.9 gives 90%, 0.6667 gives 66.7%
const naira = (amount) => `₦${(Math.round(amount / 1000) * 1000).toLocaleString('en-GB')}`;
const joinWords = (words) => words.join(', ').replace(/, ([^,]*)$/, ' and $1');

export function dayLabel(iso, options = { day: 'numeric', month: 'short' }) {
  return new Intl.DateTimeFormat('en-GB', { ...options, timeZone: 'UTC' }).format(new Date(iso));
}

function weekLabel(monday) {
  const sunday = new Date(Date.parse(monday) + 6 * 86400000).toISOString();
  return `${dayLabel(monday)} to ${dayLabel(sunday, { day: 'numeric', month: 'short', year: 'numeric' })}`;
}

export function statusOf(score, { needsHelpBelow, watchBelow }) {
  if (score === null) return { key: 'unranked', label: 'Not ranked', icon: '?' };
  if (score < needsHelpBelow) return { key: 'help', label: 'Needs help', icon: '!' };
  if (score < watchBelow) return { key: 'watch', label: 'Watch', icon: '~' };
  return { key: 'good', label: 'On track', icon: '✓' };
}

// Points taken off the 100 by each measure, biggest first.
const pointsLost = (measures) => measures
  .map((m) => ({ ...m, lost: ((100 - m.points) * m.weight) / 100 }))
  .sort((a, b) => b.lost - a.lost);

function describe(m, shop) {
  if (m.measure === 'sales') {
    return `sales averaged ${naira(m.result * shop.dailyTargetNgn)} a day against a target of ${naira(shop.dailyTargetNgn)}`;
  }
  if (m.measure === 'stock') return `${percent(1 - m.result)} of checked items were missing from the shelf, target ${percent(1 - m.target)} or less`;
  return `${percent(m.result)} of deliveries came on time, target ${percent(m.target)}`;
}

// null when every target is met.
function biggestCause(shop) {
  const [worst] = pointsLost(shop.measures);
  return worst.lost < 0.05 ? null : describe(worst, shop);
}

function reasonFor(shop, config) {
  if (shop.score === null) {
    const short = shop.measures.filter((m) => m.points === null);
    return `Too little data: ${short.map((m) => `${m.records} ${config.measures[m.measure].recordName}, at least ${m.min_records} needed`).join('; ')}`;
  }
  const text = biggestCause(shop);
  if (!text) return 'Every target met';
  return text[0].toUpperCase() + text.slice(1);
}

export function headline(shops, config) {
  const ranked = shops.filter((s) => s.score !== null);
  if (ranked.length === 0) return 'No shop has enough data to rank this week';
  const lowest = Math.min(...ranked.map((s) => s.score));
  const lowestShops = ranked.filter((s) => s.score === lowest).map((s) => s.name);
  const names = joinWords(lowestShops);
  if (lowest < config.status.needsHelpBelow) return `${names} ${lowestShops.length > 1 ? 'need' : 'needs'} help first`;
  return `No shop is below ${config.status.needsHelpBelow}. Lowest: ${names}`;
}

function changeText(change) {
  if (change === null) return 'No comparison';
  if (change === 0) return 'No change';
  return `${change > 0 ? '▲ Up' : '▼ Down'} ${Math.abs(change).toFixed(1)}`;
}

// The full bar is 100 points. Coloured parts are the points each measure took away.
function lostBar(shop, config) {
  const WIDTH = 400, HEIGHT = 16, GAP = 2, ROUND = 4;
  const parts = Object.keys(config.measures)
    .map((name) => pointsLost(shop.measures).find((m) => m.measure === name))
    .filter((m) => m.lost >= 0.05);
  let x = 0;
  const marks = parts.map((m, i) => {
    const width = Math.max((m.lost / 100) * WIDTH - GAP, 1);
    const round = i === parts.length - 1 ? Math.min(ROUND, width) : 0; // only the data end is rounded
    const path = `M${x} 0h${width - round}q${round} 0 ${round} ${round}v${HEIGHT - 2 * round}q0 ${round} ${-round} ${round}h${round - width}z`;
    x += width + GAP;
    const { label } = config.measures[m.measure];
    return `<path class="fill-${m.measure}" d="${path}"><title>${label}: ${m.lost.toFixed(1)} of ${m.weight} points lost</title></path>`;
  });
  const summary = parts.map((m) => `${config.measures[m.measure].label} ${m.lost.toFixed(1)}`).join(', ') || 'none';
  return `<svg class="lost" viewBox="0 0 ${WIDTH} ${HEIGHT}" role="img" aria-label="Points lost: ${summary}">
    <rect class="track" width="${WIDTH}" height="${HEIGHT}" rx="${ROUND}"/>${marks.join('')}</svg>`;
}

function rankRow(shop, ranked, config) {
  const status = statusOf(shop.score, config.status);
  return `<li class="shop is-${status.key}">
    <p class="rank">${shop.rank === null ? '–' : `<b>${shop.rank}</b> of ${ranked}`}</p>
    <h3>${escapeHtml(shop.name)}</h3>
    <p class="badge"><span aria-hidden="true">${status.icon}</span>${status.label}</p>
    <p class="score">${shop.score === null ? 'No score' : `<b>${shop.score.toFixed(1)}</b> ${changeText(shop.change)}`}</p>
    <div class="why">${shop.score === null ? '' : lostBar(shop, config)}<p>${escapeHtml(reasonFor(shop, config))}</p></div>
  </li>`;
}

function trendChart(name, scores, weeks, config) {
  const W = 240, H = 120, LEFT = 28, RIGHT = 10, TOP = 8, BOTTOM = 20;
  const x = (i) => LEFT + (i * (W - LEFT - RIGHT)) / Math.max(weeks.length - 1, 1);
  const y = (score) => TOP + ((100 - score) * (H - TOP - BOTTOM)) / 100;
  const points = scores.map((score, i) => ({ x: x(i), y: score === null ? null : y(score), score }));

  // Lift the pen at a week with no score. "h0" makes a lone week show as a dot.
  let penDown = false;
  const path = points.map((p) => {
    if (p.y === null) { penDown = false; return ''; }
    const step = `${penDown ? 'L' : 'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}h0`;
    penDown = true;
    return step;
  }).join('');

  const known = scores.filter((s) => s !== null);
  const range = known.length ? `lowest ${Math.min(...known)}, highest ${Math.max(...known)}` : 'no scores';
  const grid = [0, 50, 100].map((tick) =>
    `<line class="grid" x1="${LEFT}" x2="${W - RIGHT}" y1="${y(tick)}" y2="${y(tick)}"/><text x="${LEFT - 5}" y="${y(tick) + 3}" text-anchor="end">${tick}</text>`);
  const limit = y(config.status.needsHelpBelow);
  return `<figure class="trend" data-points='${JSON.stringify(points)}'>
    <figcaption><b>${escapeHtml(name)}</b> <span class="readout"></span></figcaption>
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${escapeHtml(name)}, score by week: ${range}">
      ${grid.join('')}
      <line class="limit" x1="${LEFT}" x2="${W - RIGHT}" y1="${limit}" y2="${limit}"/>
      <text x="${LEFT}" y="${H - 5}">${dayLabel(weeks[0])}</text>
      <text x="${W - RIGHT}" y="${H - 5}" text-anchor="end">${dayLabel(weeks.at(-1))}</text>
      <line class="cursor" y1="${TOP}" y2="${H - BOTTOM}"/>
      <path class="line" d="${path}"/>
      <circle class="dot" r="4.5"/>
    </svg></figure>`;
}

const table = (caption, head, rows) => `<div class="scroll" tabindex="0" role="region" aria-label="${caption}"><table>
  <caption>${caption}</caption>
  <thead><tr>${head.map((h) => `<th scope="col">${h}</th>`).join('')}</tr></thead>
  <tbody>${rows.map(([first, ...rest]) => `<tr><th scope="row">${first}</th>${rest.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody>
</table></div>`;

const more = (summary, content) => `<details><summary>${summary}</summary>${content}</details>`;

export function renderPage(results, config, { css, script }) {
  const { scorecard, measures, weeks, latestWeek, quality } = results;
  const names = Object.keys(config.measures);
  const shops = scorecard.filter((s) => s.week_start === latestWeek).map((s) => ({
    ...s,
    name: s.shop,
    dailyTargetNgn: config.shops.find((shop) => shop.name === s.shop).dailyTargetNgn,
    measures: measures.filter((m) => m.shop === s.shop && m.week_start === latestWeek),
  }));
  const ranked = shops.filter((s) => s.score !== null);
  const unranked = shops.filter((s) => s.score === null);
  const cause = ranked.length ? biggestCause(ranked[0]) : null;
  const scoresOf = (name) => weeks.map((week) =>
    scorecard.find((s) => s.shop === name && s.week_start === week).score);

  const sum = (column) => quality.balance.reduce((total, b) => total + b[column], 0);
  const count = (action) => quality.list.filter((item) => item.action === action).length;
  const actions = { excluded: 'Left out', corrected: 'Corrected', missing: 'Missing day' };

  const figures = shops.map((shop) => {
    const byName = Object.fromEntries(shop.measures.map((m) => [m.measure, m]));
    const cell = (m, text) => `${m.result === null ? 'None' : text}<small>${m.records} ${config.measures[m.measure].recordName}, ${m.points === null ? 'too few to score' : `${m.points.toFixed(1)} points`}</small>`;
    return [escapeHtml(shop.name),
      cell(byName.sales, `${naira(byName.sales.result * shop.dailyTargetNgn)} a day, ${percent(byName.sales.result)} of target`),
      cell(byName.stock, `${percent(byName.stock.result)} on shelf`),
      cell(byName.deliveries, `${percent(byName.deliveries.result)} on time`),
      shop.score === null ? 'Not ranked' : shop.score.toFixed(1)];
  });

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Shop scorecard, ${escapeHtml(config.company)}</title>
<meta name="description" content="Weekly scorecard for eight invented shops, built from messy CSV exports.">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath fill='%23ffc21a' d='M0 0h16v16H0z'/%3E%3Cpath d='M0 5h16v2H0zm0 4h16v2H0z'/%3E%3C/svg%3E">
<style>${css}</style>
</head>
<body>
<header class="bus"><div class="wrap">
  <p class="who">${escapeHtml(config.company)}, week of ${weekLabel(latestWeek)}. Demo with invented data.</p>
  <h1>${escapeHtml(headline(shops, config))}</h1>
  ${ranked.length ? `<p class="lead">${escapeHtml(ranked[0].name)} scored ${ranked[0].score.toFixed(1)} out of 100. ${cause ? `The biggest cause: ${escapeHtml(cause)}` : 'Every target met'}.</p>` : ''}
  ${unranked.length ? `<p class="lead">${escapeHtml(joinWords(unranked.map((s) => s.name)))} ${unranked.length > 1 ? 'are' : 'is'} not ranked: too little data arrived.</p>` : ''}
</div></header>

<main class="wrap">
<section aria-labelledby="who-needs-help">
  <h2 id="who-needs-help">Which shop needs help, and why</h2>
  <p class="intro">Lowest score first. Each bar shows the points a shop lost out of 100, so a shorter bar is better.</p>
  <ul class="legend">${names.map((n) => `<li><svg width="12" height="12" aria-hidden="true"><rect class="fill-${n}" width="12" height="12" rx="2"/></svg>${config.measures[n].label}</li>`).join('')}</ul>
  <ol class="shops">${shops.map((shop) => rankRow(shop, ranked.length, config)).join('')}</ol>
  ${more('See this week’s figures as a table', table('Results and points this week', ['Shop', ...names.map((n) => config.measures[n].label), 'Score'], figures))}
</section>

<section aria-labelledby="trends">
  <h2 id="trends">How each shop is trending</h2>
  <p class="intro">Score by week, 0 to 100. The dashed line is ${config.status.needsHelpBelow}: below it a shop needs help. A gap in a line means the shop was not ranked that week.</p>
  <p class="week"><label for="week">Week starting <output id="week-name" for="week">${dayLabel(latestWeek)}</output></label>
    <input id="week" type="range" min="0" max="${weeks.length - 1}" value="${weeks.length - 1}" data-names='${JSON.stringify(weeks.map((w) => dayLabel(w)))}'></p>
  <div class="trends">${shops.map((s) => trendChart(s.name, scoresOf(s.name), weeks, config)).join('')}</div>
  ${more('See every week as a table', table('Score by week', ['Shop', ...weeks.map((w) => dayLabel(w))], shops.map((s) => [escapeHtml(s.name), ...scoresOf(s.name).map((v) => (v === null ? 'Not ranked' : v.toFixed(1)))])))}
</section>

<section aria-labelledby="trust">
  <h2 id="trust">Can I trust the numbers?</h2>
  <p class="balance"><span><b>${sum('rows_in').toLocaleString('en-GB')}</b> rows came in</span> <i>=</i> <span><b>${sum('rows_used').toLocaleString('en-GB')}</b> used</span> <i>+</i> <span><b>${sum('rows_excluded').toLocaleString('en-GB')}</b> left out</span></p>
  <p class="intro">The build stops if this sum does not balance. ${sum('rows_corrected')} of the used rows needed a correction, such as a shop name or a date format. ${count('missing')} daily sales or stock rows never came or could not be used. A delivery missing from its file cannot be detected, because nothing says how many to expect.</p>
  ${table('Rows by export, all weeks', ['Export', 'Came in', 'Used', 'Of these, corrected', 'Left out'], quality.balance.map((b) => [config.measures[b.export].label, b.rows_in, b.rows_used, b.rows_corrected, b.rows_excluded]))}
  <h3>Every row we changed or left out, and missing sales and stock days</h3>
  <p class="filter"><label for="show">Show</label> <select id="show"><option value="">Everything</option>${Object.entries(actions).map(([key, label]) => `<option value="${key}">${label} (${count(key)})</option>`).join('')}</select> <span id="shown" role="status">${quality.list.length} entries</span></p>
  <ul class="quality" tabindex="0" aria-label="Data quality list">${quality.list.map((item) => `<li data-action="${item.action}"><b>${actions[item.action]}</b><span>${escapeHtml(item.reason)}</span><div><code>${escapeHtml(item.raw)}</code><small>${item.file}${item.line ? `, line ${item.line}` : ''}</small></div></li>`).join('')}</ul>
</section>

<section aria-labelledby="method">
  <h2 id="method">How the score works</h2>
  <p class="intro">Each measure earns 0 to 100 points: 100 at the target or better, 0 at the zero point or worse, and a straight line between. The score is the weighted average. A shop with too few records in any measure is not ranked, and is never scored zero.</p>
  ${table('Weights and targets', ['Measure', 'Weight', 'Target, 100 points', 'Zero points', 'Least data needed'], names.map((n) => {
    const m = config.measures[n];
    return [m.label, `${m.weight}%`, percent(m.target), percent(m.zeroAt), `${m.minRecords} ${m.recordName}`];
  }))}
  <p class="intro">Sales is the average day against the shop’s daily target, so a missing day does not count as a day of no sales. Stock on shelf is the share of checked items that were there. Deliveries is the share that came by the due date.</p>
</section>
</main>
<footer class="wrap"><p>The company, the shops and every number are invented. <a href="scorecard.json" download>Download the data as JSON</a></p></footer>
<script type="module">${script}</script>
</body>
</html>
`;
}
