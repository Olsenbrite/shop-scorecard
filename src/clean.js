// Cleaning rules. Every line of every export comes out with an action
// (used, corrected or excluded) and, unless it was used as it stood, a reason.

export const COLUMNS = {
  sales: ['date', 'shop', 'sales_ngn'],
  stock: ['date', 'shop', 'items_checked', 'items_out'],
  deliveries: ['delivery_id', 'shop', 'due_date', 'arrived_date'],
};

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const DAY_MS = 24 * 60 * 60 * 1000;

class BadRow extends Error {}

const daysBetween = (from, to) => (Date.parse(to) - Date.parse(from)) / DAY_MS;

// Handles "quoted, commas". shortcut: no line breaks inside quotes, use a CSV library if an export needs them.
export function splitLine(line) {
  const cells = [''];
  let quoted = false;
  for (const char of line) {
    if (char === '"') quoted = !quoted;
    else if (char === ',' && !quoted) cells.push('');
    else cells[cells.length - 1] += char;
  }
  if (quoted) throw new BadRow('A quote mark is not closed');
  return cells.map((cell) => cell.trim());
}

// Accepts 2026-10-05, 05/10/2026 (day first, as written in Nigeria) and 5-Oct-2026.
function readDate(text, fixes) {
  let match, year, month, day;
  if ((match = text.match(/^(\d{4})-(\d{2})-(\d{2})$/))) [, year, month, day] = match;
  else if ((match = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/))) [, day, month, year] = match;
  else if ((match = text.match(/^(\d{1,2})-([a-z]{3})-(\d{4})$/i))) {
    [, day, month, year] = match;
    month = MONTHS.indexOf(month.toLowerCase()) + 1;
  } else throw new BadRow(text ? `Date "${text}" cannot be read` : 'Date is empty');

  const iso = `${year}-${String(month).padStart(2, '0')}-${day.padStart(2, '0')}`;
  // JavaScript turns 31 February into 3 March, so check the date survives the round trip.
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== iso) {
    throw new BadRow(`Date "${text}" does not exist`);
  }
  if (iso !== text) fixes.push(`Date "${text}" read as ${iso}`);
  return iso;
}

function readDateInWeek(text, weekStart, fixes) {
  const day = readDate(text, fixes);
  const offset = daysBetween(weekStart, day);
  if (offset < 0 || offset > 6) throw new BadRow(`Date ${day} is outside the week of this file`);
  return day;
}

function readNumber(text, name, fixes) {
  const amount = text.replace(/₦|NGN/, '').trim();
  if (amount === '') throw new BadRow(`${name} is empty`); // empty means unknown, not zero
  // Commas only between thousands, so "1,25" is not read as 125.
  if (!/^-?(\d+|\d{1,3}(,\d{3})+)(\.\d+)?$/.test(amount)) throw new BadRow(`${name} "${text}" is not a number`);
  const plain = amount.replaceAll(',', '');
  if (plain !== text) fixes.push(`${name} "${text}" read as ${plain}`);
  return Number(plain);
}

const lettersOnly = (name) => name.toLowerCase().replace(/[^a-z]/g, '');

function readShop(text, shops, fixes) {
  const wanted = lettersOnly(text);
  const shop = shops.find(({ name, alsoWritten }) => [name, ...alsoWritten].some((n) => lettersOnly(n) === wanted));
  if (!shop) throw new BadRow(`Shop "${text}" is not on the shop list`);
  if (shop.name !== text) fixes.push(`Shop "${text}" read as "${shop.name}"`);
  return shop.name;
}

const readers = {
  sales([date, shopName, salesText], weekStart, config, fixes) {
    const shop = readShop(shopName, config.shops, fixes);
    const day = readDateInWeek(date, weekStart, fixes);
    const sales_ngn = readNumber(salesText, 'Sales', fixes);
    const max = config.limits.maxDailySalesNgn;
    if (sales_ngn < 0) throw new BadRow(`Sales of ${sales_ngn} is below zero`);
    if (sales_ngn > max) throw new BadRow(`Sales of ${sales_ngn} is above the ${max} limit for one day`);
    return { shop, day, sales_ngn };
  },
  stock([date, shopName, checkedText, outText], weekStart, config, fixes) {
    const shop = readShop(shopName, config.shops, fixes);
    const day = readDateInWeek(date, weekStart, fixes);
    const items_checked = readNumber(checkedText, 'Items checked', fixes);
    const items_out = readNumber(outText, 'Items out', fixes);
    if (!Number.isInteger(items_checked) || !Number.isInteger(items_out)) throw new BadRow('Item counts must be whole numbers');
    if (items_checked <= 0) throw new BadRow('No items were checked');
    if (items_out < 0 || items_out > items_checked) {
      throw new BadRow(`${items_out} items out of ${items_checked} checked is impossible`);
    }
    return { shop, day, items_checked, items_out };
  },
  deliveries([delivery_id, shopName, dueText, arrivedText], weekStart, config, fixes) {
    if (!delivery_id) throw new BadRow('Delivery number is empty');
    const shop = readShop(shopName, config.shops, fixes);
    const due = readDateInWeek(dueText, weekStart, fixes);
    const arrived = arrivedText === '' ? null : readDate(arrivedText, fixes); // empty means not here yet
    const max = config.limits.maxDeliveryGapDays;
    if (arrived && Math.abs(daysBetween(due, arrived)) > max) {
      throw new BadRow(`Arrival ${arrived} is more than ${max} days from the due date ${due}`);
    }
    return { delivery_id, shop, due, arrived };
  },
};

export function cleanFile(exportName, weekStart, text, config) {
  const [header, ...lines] = text.replace(/^\uFEFF/, '').replace(/\r?\n$/, '').split(/\r?\n/);
  const file = `${weekStart}-${exportName}.csv`;
  const columns = COLUMNS[exportName];
  if (header !== columns.join(',')) throw new Error(`${file}: expected the columns ${columns}, found ${header}`);

  return lines.map((raw, index) => {
    const entry = { export: exportName, file, line: index + 2, raw }; // line 1 is the header
    const fixes = [];
    try {
      const cells = splitLine(raw);
      if (cells.length !== columns.length) {
        throw new BadRow(`Expected ${columns.length} columns, found ${cells.length}`);
      }
      const values = readers[exportName](cells, weekStart, config, fixes);
      return { ...entry, values, action: fixes.length ? 'corrected' : 'used', reason: fixes.join('. ') };
    } catch (error) {
      if (!(error instanceof BadRow)) throw error;
      return { ...entry, values: null, action: 'excluded', reason: error.message };
    }
  });
}

// Same shop and day (or same delivery number) more than once: keep one if they agree,
// use none if they disagree, because nothing in the file says which is right.
export function excludeRepeats(rows) {
  const groups = Map.groupBy(rows.filter((row) => row.values), ({ export: name, values }) =>
    name === 'deliveries' ? `${name} ${values.delivery_id}` : `${name} ${values.shop} ${values.day}`);

  const exclude = (row, reason) => Object.assign(row, { values: null, action: 'excluded', reason });

  for (const [first, ...others] of groups.values()) {
    if (others.length === 0) continue;
    const agree = others.every((row) => JSON.stringify(row.values) === JSON.stringify(first.values));
    if (agree) others.forEach((row) => exclude(row, `Repeats line ${first.line} of ${first.file}`));
    else {
      const places = [first, ...others].map((row) => `${row.file} line ${row.line}`).join(' and ');
      [first, ...others].forEach((row) => exclude(row, `Different figures for the same record, so none is used: ${places}`));
    }
  }
  return rows;
}
