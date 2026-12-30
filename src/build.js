// npm run build: data/*.csv -> SQLite -> dist/index.html and dist/scorecard.json
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { cleanFile, COLUMNS, excludeRepeats } from './clean.js';
import { createDatabase, readResults } from './database.js';
import { renderPage } from './page.js';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');

const readData = () => new Map(readdirSync(new URL('data/', root)).sort().map((file) => [file, read(`data/${file}`)]));

// files is a Map of file name to text, in name order.
export function loadExports(config, files = readData()) {
  const weeks = new Set();
  const rows = [];
  for (const [file, text] of files) {
    const match = file.match(/^(\d{4}-\d{2}-\d{2})-(sales|stock|deliveries)\.csv$/);
    if (!match) throw new Error(`data/${file} is not a name this build knows`);
    const [, week, exportName] = match;
    weeks.add(week);
    rows.push(...cleanFile(exportName, week, text, config));
  }
  // A gap would make "change on last week" compare the wrong weeks.
  const starts = [...weeks];
  for (const week of starts) {
    for (const name of Object.keys(COLUMNS)) {
      if (!files.has(`${week}-${name}.csv`)) throw new Error(`data/${week}-${name}.csv is missing`);
    }
  }
  starts.slice(1).forEach((week, i) => {
    if (Date.parse(week) - Date.parse(starts[i]) !== 7 * 86400000) throw new Error(`No files between ${starts[i]} and ${week}`);
  });
  return { weeks: starts, rows: excludeRepeats(rows), config };
}

if (import.meta.main) {
  const config = JSON.parse(read('scorecard.config.json'));
  rmSync(new URL('scorecard.db', root), { force: true });
  const db = createDatabase(new URL('scorecard.db', root), loadExports(config));
  const results = readResults(db, config);
  db.close();

  mkdirSync(new URL('dist/', root), { recursive: true });
  writeFileSync(new URL('dist/scorecard.json', root), JSON.stringify(results, null, 1));
  writeFileSync(new URL('dist/index.html', root), renderPage(results, config, {
    css: read('src/style.css'),
    script: read('src/browser.js'),
  }));
  console.table(results.quality.balance);
  console.log('Built dist/index.html and dist/scorecard.json');
}
