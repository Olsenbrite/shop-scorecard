import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { generateFiles } from '../scripts/generate-data.js';
import { loadExports } from '../src/build.js';
import { checkConfig, createDatabase, readResults } from '../src/database.js';
import { headline, renderPage } from '../src/page.js';

const WEEK_1 = '2026-10-05';
const WEEK_2 = '2026-10-12';
const measure = (weight, target, zeroAt) => ({ weight, target, zeroAt, minRecords: 2 });
const config = {
  measures: { sales: measure(50, 1, 0.6), stock: measure(30, 0.95, 0.85), deliveries: measure(20, 1, 0) },
  status: { needsHelpBelow: 60, watchBelow: 80 },
  shops: ['A', 'B', 'C', 'D'].map((name) => ({ name, dailyTargetNgn: 1000 })),
};

const real = JSON.parse(readFileSync('scorecard.config.json', 'utf8')); // the settings the site uses

// Two days of records for one shop. sales is a list, so a test can leave a day out.
let nextLine = 1;
function shopWeek(shop, monday, { sales = [1000, 1000], itemsOut = 0, late = 0 } = {}) {
  const day = (n) => new Date(Date.parse(monday) + n * 86400000).toISOString().slice(0, 10);
  const row = (name, values) => ({ export: name, file: 'test.csv', line: nextLine, raw: '', action: 'used', reason: '', values: { shop, ...values } });
  return [
    ...sales.map((sales_ngn, n) => row('sales', { day: day(n), sales_ngn })),
    ...[0, 1].map((n) => row('stock', { day: day(n), items_checked: 100, items_out: itemsOut })),
    ...[0, 1].map((n) => row('deliveries', { delivery_id: `D${nextLine++}`, due: day(n), arrived: day(n < late ? n + 1 : n) })),
  ];
}
function scores(...rows) {
  const db = createDatabase(':memory:', { weeks: [WEEK_1, WEEK_2], rows: rows.flat(), config });
  const { scorecard } = readResults(db, config);
  return (shop, week = WEEK_1) => scorecard.find((s) => s.shop === shop && s.week_start === week);
}

test('the score matches a hand calculation', () => {
  // Sales:      (700 + 900) / 2 = 800, 80% of target. (0.80 - 0.60) / (1 - 0.60)       = 50 points
  // Stock:      10 of 100 items out, 90% on shelf.    (0.90 - 0.85) / (0.95 - 0.85)    = 50 points
  // Deliveries: 1 of 2 on time, 50%.                  (0.50 - 0) / (1 - 0)             = 50 points
  assert.equal(scores(shopWeek('A', WEEK_1, { sales: [700, 900], itemsOut: 10, late: 1 }))('A').score, 50);
  // Now sales on target, 100 points: 50 x 1.00 + 30 x 0.50 + 20 x 0.50 = 75
  assert.equal(scores(shopWeek('A', WEEK_1, { itemsOut: 10, late: 1 }))('A').score, 75);
});

test('points stay between 0 and 100', () => {
  const score = scores(shopWeek('A', WEEK_1, { sales: [9000, 9000] }), shopWeek('B', WEEK_1, { sales: [1, 1], itemsOut: 90, late: 2 }));
  assert.equal(score('A').score, 100);
  assert.equal(score('B').score, 0);
});

test('equal scores share a rank and the next rank is skipped', () => {
  const score = scores(shopWeek('A', WEEK_1), shopWeek('B', WEEK_1, { late: 1 }), shopWeek('C', WEEK_1, { late: 1 }), shopWeek('D', WEEK_1, { late: 2 }));
  assert.deepEqual(['A', 'B', 'C', 'D'].map((shop) => score(shop).rank), [1, 2, 2, 4]);
});

test('too little data means not ranked, never zero', () => {
  const score = scores(shopWeek('A', WEEK_1, { sales: [1000] }), shopWeek('B', WEEK_1));
  assert.deepEqual([score('A').score, score('A').rank], [null, null]); // one sales day, two needed
  assert.deepEqual([score('C').score, score('C').rank], [null, null]); // sent nothing at all
  assert.equal(score('B').rank, 1);
});

test('a missing day is left out of the average, not counted as zero sales', () => {
  const strict = { ...config, measures: { ...config.measures, sales: { ...config.measures.sales, minRecords: 1 } } };
  const db = createDatabase(':memory:', { weeks: [WEEK_1], rows: shopWeek('A', WEEK_1, { sales: [1000] }), config: strict });
  assert.equal(readResults(db, strict).scorecard.find((s) => s.shop === 'A').score, 100);
});

test('a delivery that has not arrived counts as late', () => {
  const rows = shopWeek('A', WEEK_1);
  rows.at(-1).values.arrived = null; // 1 of 2 on time: 50 + 30 + 20 x 0.50 = 90
  assert.equal(scores(rows)('A').score, 90);
});

test('Sunday belongs to the week that started on Monday, for every measure', () => {
  const score = scores(shopWeek('A', '2026-10-10')); // records on Saturday and Sunday only
  assert.equal(score('A', WEEK_1).score, 100); // without Sunday there is too little data to rank
  assert.equal(score('A', WEEK_2).score, null);
});

test('change compares with last week, and is empty when last week had no score', () => {
  const score = scores(
    shopWeek('A', WEEK_1, { late: 1 }), shopWeek('A', WEEK_2),
    shopWeek('B', WEEK_1, { sales: [1000] }), shopWeek('B', WEEK_2),
  );
  assert.equal(score('A', WEEK_2).change, 10); // 90 to 100
  assert.equal(score('B', WEEK_2).change, null);
});

test('the headline names the lowest ranked shops and never an unranked one', () => {
  const shops = (...list) => list.map(([name, score]) => ({ name, score }));
  assert.equal(headline(shops(['A', 40], ['B', 90], ['C', null]), config), 'A needs help first');
  assert.equal(headline(shops(['A', 40], ['B', 40]), config), 'A and B need help first');
  assert.equal(headline(shops(['Smith and Sons', 40], ['B', 90]), config), 'Smith and Sons needs help first');
  assert.equal(headline(shops(['A', 70], ['B', 90]), config), 'No shop is below 60. Lowest: A');
});

test('the page names no cause when the lowest shop met every target', () => {
  const results = readResults(createDatabase(':memory:', loadExports(real)), real);
  const lead = () => renderPage(results, real, { css: '', script: '' }).match(/<p class="lead">.*?<\/p>/)[0];
  assert.match(lead(), /The biggest cause: /);
  results.measures.forEach((m) => { m.points = 100; });
  assert.match(lead(), /out of 100\. Every target met\./);
});

test('weights must add up to 100', () => {
  const weights = (...list) => ({ measures: list.map((weight) => measure(weight, 1, 0)) });
  assert.doesNotThrow(() => checkConfig(weights(33.4, 33.3, 33.3))); // 99.99999999999999 in JavaScript
  assert.throws(() => checkConfig(weights(50, 50, undefined)), /add up to 100/);
  assert.throws(() => checkConfig({ measures: { sales: measure(50, 1, 0) } }), /add up to 100/);
});

test('real files: every line in data/ is either used or excluded with a reason', () => {
  const { quality } = readResults(createDatabase(':memory:', loadExports(real)), real);
  const linesOnDisk = readdirSync('data')
    .reduce((total, file) => total + readFileSync(`data/${file}`, 'utf8').trim().split('\n').length - 1, 0);
  const total = (column) => quality.balance.reduce((sum, b) => sum + b[column], 0);

  assert.equal(total('rows_in'), linesOnDisk);
  assert.equal(total('rows_used') + total('rows_excluded'), linesOnDisk);
  assert.equal(quality.list.filter((item) => item.action === 'excluded').length, total('rows_excluded'));
  assert.equal(quality.list.filter((item) => item.action === 'corrected').length, total('rows_corrected'));
  assert.ok(quality.list.some((item) => item.action === 'missing' && item.file === '2026-12-14-sales.csv' && item.raw === 'Station Yard, 2026-12-15'));
  assert.ok(quality.list.every((item) => item.reason !== ''));
});

test('a week with one of its three files absent stops the build', () => {
  const files = generateFiles();
  files.delete('2026-12-21-deliveries.csv');
  assert.throws(() => loadExports(real, files), /2026-12-21-deliveries\.csv is missing/);
});

test('a row lost between the file and the tables stops the build', () => {
  const rows = shopWeek('A', WEEK_1);
  rows[0].values = null; // still marked "used", but it never reaches the sales table
  assert.throws(() => scores(rows), /sales: 2 rows in, but 1 used and 0 excluded/);
});

test('the generator gives exactly the files in data/', () => {
  const files = generateFiles();
  assert.equal(files.size, readdirSync('data').length);
  for (const [name, text] of files) assert.equal(readFileSync(`data/${name}`, 'utf8'), text, name);
});
