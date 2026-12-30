import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

const SQL_FILES = ['01-tables.sql', '02-weekly-measures.sql', '03-scorecard.sql', '04-data-quality.sql'];

export function checkConfig({ measures }) {
  const list = Object.values(measures);
  const total = list.reduce((sum, m) => sum + m.weight, 0);
  // Decimal weights can add up to 99.99999999999999. Written with "not" so a missing weight (NaN) stops too.
  if (!(Math.abs(total - 100) < 0.001)) throw new Error(`Weights must add up to 100, they add up to ${total}`);
  if (list.some((m) => m.target <= m.zeroAt)) throw new Error('Each target must be above its zeroAt');
}

export function createDatabase(path, { weeks, rows, config }) {
  checkConfig(config);
  const db = new DatabaseSync(path);
  for (const file of SQL_FILES) db.exec(readFileSync(new URL(`../sql/${file}`, import.meta.url), 'utf8'));

  const add = {
    week: db.prepare('INSERT INTO weeks VALUES (?)'),
    shop: db.prepare('INSERT INTO shops VALUES (?, ?)'),
    measure: db.prepare('INSERT INTO measures VALUES (?, ?, ?, ?, ?)'),
    row: db.prepare('INSERT INTO import_rows VALUES (?, ?, ?, ?, ?, ?, ?)'),
    sales: db.prepare('INSERT INTO sales VALUES (:row_id, :shop, :day, :sales_ngn)'),
    stock: db.prepare('INSERT INTO stock VALUES (:row_id, :shop, :day, :items_checked, :items_out)'),
    deliveries: db.prepare('INSERT INTO deliveries VALUES (:row_id, :delivery_id, :shop, :due, :arrived)'),
  };

  db.exec('BEGIN'); // one transaction: much faster than one per row
  weeks.forEach((week) => add.week.run(week));
  config.shops.forEach((s) => add.shop.run(s.name, s.dailyTargetNgn));
  Object.entries(config.measures).forEach(([name, m]) =>
    add.measure.run(name, m.weight, m.target, m.zeroAt, m.minRecords));
  rows.forEach((row, index) => {
    add.row.run(index, row.export, row.file, row.line, row.raw, row.action, row.reason);
    if (row.values) add[row.export].run({ row_id: index, ...row.values });
  });
  db.exec('COMMIT');
  return db;
}

// Everything the page shows, as one plain object. The same object is saved as scorecard.json.
export function readResults(db, config) {
  const all = (sql) => db.prepare(sql).all();
  const weeks = all('SELECT week_start FROM weeks ORDER BY week_start').map((w) => w.week_start);
  const balance = all("SELECT * FROM row_balance ORDER BY export = 'deliveries', export");
  for (const b of balance) {
    if (b.rows_in !== b.rows_used + b.rows_excluded) {
      throw new Error(`${b.export}: ${b.rows_in} rows in, but ${b.rows_used} used and ${b.rows_excluded} excluded`);
    }
  }
  return {
    company: config.company,
    note: 'All data is invented.',
    latestWeek: weeks.at(-1),
    weeks,
    scorecard: all('SELECT * FROM scorecard ORDER BY week_start, rank IS NULL, rank DESC, shop'),
    measures: all('SELECT * FROM measure_points ORDER BY week_start, shop, weight DESC'),
    quality: { balance, list: all('SELECT * FROM data_quality ORDER BY file DESC, action, line, raw') },
  };
}
