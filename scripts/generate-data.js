// Writes 12 weeks of invented exports to data/, with realistic faults put in on purpose.
// The random numbers are seeded, so every run gives exactly the same files.
import { readFileSync, writeFileSync } from 'node:fs';
import { COLUMNS } from '../src/clean.js';

const config = JSON.parse(readFileSync(new URL('../scorecard.config.json', import.meta.url)));
const FIRST_MONDAY = '2026-10-05';
const WEEKS = 12;
const DAY_PATTERN = [0.88, 0.9, 0.94, 0.98, 1.12, 1.24, 0.94]; // Monday to Sunday, averages 1

// How each shop does: share of sales target, share of items out, share of deliveries late,
// and how much each of these moves per week.
const SHOPS = {
  'Almond Street': { sales: 0.97, out: 0.045, late: 0.12, trend: [0.002, 0, 0] },
  'Palm Road':     { sales: 0.86, out: 0.07, late: 0.2, trend: [0.01, -0.003, -0.01] },
  'Lagoon Gate':   { sales: 1.0, out: 0.03, late: 0.08, trend: [0, 0, 0] },
  'Market Square': { sales: 0.94, out: 0.055, late: 0.15, trend: [-0.004, 0.001, 0.01] },
  'Bridge End':    { sales: 0.8, out: 0.06, late: 0.35, trend: [0.002, 0, 0.01] },
  'Station Yard':  { sales: 0.9, out: 0.05, late: 0.45, trend: [0, 0, -0.03] },
  'Canal View':    { sales: 0.88, out: 0.06, late: 0.2, trend: [0, 0, 0] },
  'Old Jetty':     { sales: 0.95, out: 0.04, late: 0.15, trend: [-0.02, 0.009, 0.015] },
};

// mulberry32, a small public-domain random number generator that accepts a seed.
function seededRandom(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const addDays = (day, n) => new Date(Date.parse(day) + n * 86400000).toISOString().slice(0, 10);
const slashDate = (day) => day.split('-').reverse().join('/');
const excelDate = (day) => {
  const [year, month, date] = day.split('-');
  const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${Number(date)}-${names[month - 1]}-${year}`;
};

export function generateFiles() {
  const random = seededRandom(2026);
  const pick = (list) => list[Math.floor(random() * list.length)];
  const files = new Map();
  let deliveryNumber = 1000;

  for (let week = 0; week < WEEKS; week++) {
    const monday = addDays(FIRST_MONDAY, week * 7);
    const rows = { sales: [], stock: [], deliveries: [] };

    for (const { name, dailyTargetNgn, alsoWritten } of config.shops) {
      const { sales, out, late, trend } = SHOPS[name];
      const dateStyle = random() < 0.07 ? pick([slashDate, excelDate]) : (day) => day; // one shop, one week
      const shopName = () => (random() < 0.03 ? pick([...alsoWritten, name.toUpperCase(), name.toLowerCase()]) : name);

      for (let d = 0; d < 7; d++) {
        const day = addDays(monday, d);
        const amount = dailyTargetNgn * (sales + trend[0] * week) * DAY_PATTERN[d] * (0.93 + random() * 0.14);
        const checked = 110 + Math.floor(random() * 30);
        const itemsOut = Math.round(checked * (out + trend[1] * week) * (0.6 + random() * 0.8));
        rows.sales.push([dateStyle(day), shopName(), Math.round(amount / 50) * 50]);
        rows.stock.push([dateStyle(day), shopName(), checked, itemsOut]);
        if (d < 6) {
          const isLate = random() < late + trend[2] * week;
          const arrived = addDays(day, isLate ? 1 + Math.floor(random() * 3) : 0);
          rows.deliveries.push([`D${++deliveryNumber}`, shopName(), dateStyle(day), dateStyle(arrived)]);
        }
      }
    }
    addFaults(rows, week, random, pick);
    for (const [name, list] of Object.entries(rows)) {
      const lines = list.map((cells) => cells.map((c) => (String(c).includes(',') ? `"${c}"` : c)).join(','));
      files.set(`${monday}-${name}.csv`, [COLUMNS[name].join(','), ...lines].join('\n') + '\n');
    }
  }
  return files;
}

function addFaults(rows, week, random, pick) {
  // Two gaps on purpose: too few days to rank the shop that week.
  const isShop = (row, name) => row[1].toLowerCase().startsWith(name);
  if (week === 11) rows.sales = rows.sales.filter((row, i) => !(isShop(row, 'canal') && i % 7 > 2));
  if (week === 5) rows.stock = rows.stock.filter((row, i) => !(isShop(row, 'm') && i % 7 < 4));

  for (const list of Object.values(rows)) {
    if (random() < 0.5) list.splice(Math.floor(random() * list.length), 1); // a day never sent
    if (random() < 0.6) list.push([...pick(list)]); // the same row sent twice
  }
  if (week % 3 === 0) pick(rows.sales)[2] = pick(['-45000', '', 'n/a']);
  if (week % 4 === 1) pick(rows.sales)[2] += '000'; // three zeros too many
  if (week % 2 === 0) {
    const row = pick(rows.sales);
    row[2] = `₦${row[2].toLocaleString('en-GB')}`;
  }
  if (week % 4 === 2) {
    const row = pick(rows.sales);
    rows.sales.push([row[0], row[1], Number(row[2]) + 125000]); // same day, different figure
  }
  if (week % 3 === 1) {
    const row = pick(rows.stock);
    row[3] = row[2] + 12; // more items out than were checked
  }
  if (week % 5 === 2) rows.stock.push([rows.stock[0][0], 'Head Office', 120, 4]);
  if (week % 4 === 3) pick(rows.deliveries)[3] = '2062-11-02'; // year typed wrong
  if (week % 3 === 2) pick(rows.deliveries)[3] = ''; // not arrived yet
  if (week === 7) pick(rows.sales)[0] = '31/11/2026'; // November has 30 days
}

if (import.meta.main) {
  const files = generateFiles();
  for (const [name, text] of files) writeFileSync(new URL(`../data/${name}`, import.meta.url), text);
  console.log(`Wrote ${files.size} files to data/`);
}
