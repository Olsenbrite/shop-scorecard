import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cleanFile, COLUMNS, excludeRepeats } from '../src/clean.js';

const WEEK = '2026-10-05'; // a Monday
const config = {
  limits: { maxDailySalesNgn: 5000000, maxDeliveryGapDays: 14 },
  shops: [{ name: 'Old Jetty', alsoWritten: ['Old Jety'] }, { name: 'Palm Road', alsoWritten: ['Palm Rd'] }],
};
const clean = (name, ...lines) => excludeRepeats(cleanFile(name, WEEK, [COLUMNS[name].join(','), ...lines].join('\n'), config));
const cleanOne = (name, line) => clean(name, line)[0];

test('three date formats give the same day, and each change is noted', () => {
  assert.equal(cleanOne('sales', '2026-10-06,Old Jetty,500').action, 'used');
  for (const date of ['06/10/2026', '6-Oct-2026']) {
    const row = cleanOne('sales', `${date},Old Jetty,500`);
    assert.equal(row.values.day, '2026-10-06');
    assert.equal(row.action, 'corrected');
    assert.equal(row.reason, `Date "${date}" read as 2026-10-06`);
  }
});

test('a date that does not exist, or is outside the week of the file, is excluded', () => {
  assert.match(cleanOne('sales', '31/11/2026,Old Jetty,500').reason, /does not exist/);
  assert.match(cleanOne('sales', '2026-10-12,Old Jetty,500').reason, /outside the week/);
  assert.match(cleanOne('sales', '2026-10-04,Old Jetty,500').reason, /outside the week/);
  assert.equal(cleanOne('sales', '2026-10-11,Old Jetty,500').action, 'used'); // Sunday, the last day
});

test('shop names are matched to the list, and an unknown shop is excluded', () => {
  for (const name of ['OLD JETTY', ' old-jetty ', 'Old Jety']) {
    assert.equal(cleanOne('sales', `2026-10-06,${name},500`).values.shop, 'Old Jetty');
  }
  assert.match(cleanOne('sales', '2026-10-06,Head Office,500').reason, /not on the shop list/);
});

test('naira signs and commas are read, but an empty amount is not turned into zero', () => {
  assert.equal(cleanOne('sales', '2026-10-06,Old Jetty,"₦1,250,000"').values.sales_ngn, 1250000);
  assert.match(cleanOne('sales', '2026-10-06,Old Jetty,').reason, /is empty/);
  assert.match(cleanOne('sales', '2026-10-06,Old Jetty,n/a').reason, /not a number/);
});

test('a damaged number or an unclosed quote is excluded, not guessed', () => {
  for (const amount of ['"1,25"', '12 50', '"5']) {
    assert.equal(cleanOne('sales', `2026-10-06,Old Jetty,${amount}`).action, 'excluded', amount);
  }
  assert.match(cleanOne('stock', '2026-10-06,Old Jetty,100.5,3').reason, /whole numbers/);
  assert.match(cleanOne('stock', '2026-10-06,Old Jetty,100,3.2').reason, /whole numbers/);
});

test('impossible values are excluded', () => {
  const impossible = [
    ['sales', '2026-10-06,Old Jetty,-1'],
    ['sales', '2026-10-06,Old Jetty,5000001'],
    ['stock', '2026-10-06,Old Jetty,100,101'],
    ['stock', '2026-10-06,Old Jetty,0,0'],
    ['deliveries', 'D1,Old Jetty,2026-10-06,2062-10-06'],
    ['sales', '2026-10-06,Old Jetty'],
  ];
  for (const [name, line] of impossible) assert.equal(cleanOne(name, line).action, 'excluded', line);
});

test('a delivery with no arrival date is kept as not arrived', () => {
  const row = cleanOne('deliveries', 'D1,Old Jetty,2026-10-06,');
  assert.equal(row.action, 'used');
  assert.equal(row.values.arrived, null);
});

test('a repeated row is used once, even when it is written differently', () => {
  const [first, repeat] = clean('sales', '2026-10-06,Old Jetty,500', '06/10/2026,OLD JETTY,500');
  assert.equal(first.action, 'used');
  assert.equal(repeat.action, 'excluded');
  assert.match(repeat.reason, /Repeats line 2/);
});

test('two different figures for one shop and day: neither is used', () => {
  const rows = clean('sales', '2026-10-06,Old Jetty,500', '2026-10-06,Old Jetty,900', '2026-10-06,Palm Road,500');
  assert.deepEqual(rows.map((row) => row.action), ['excluded', 'excluded', 'used']);
});
