import { amount, entryKinds, findProduct, isNonSaleUse, products } from './farm';
import type { Entry, Farm } from './farm';

const object = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const nonnegative = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0;
const text = (value: unknown, max: number): value is string => typeof value === 'string' && value.length <= max;

export function isDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function isEntry(value: unknown): value is Entry {
  return object(value) && text(value.id, 100) && Boolean(value.id) &&
    entryKinds.some((kind) => kind === value.kind) && products.some((item) => item.id === value.product) &&
    isDate(value.date) && text(value.label, 100) && Boolean(value.label.trim()) &&
    nonnegative(value.quantity) && nonnegative(value.rate) && nonnegative(value.grams) &&
    text(value.batch, 100) && text(value.notes, 1000) &&
    (value.unit === undefined || text(value.unit, 30)) &&
    (value.paymentType === undefined || (value.kind === 'sale' && (value.paymentType === 'cash' || value.paymentType === 'credit'))) &&
    (value.paidOn === undefined || (value.kind === 'sale' && value.paymentType === 'cash' &&
      isDate(value.paidOn) && value.paidOn >= value.date && nonnegative(value.rate) && value.rate > 0 &&
      Math.round(value.quantity * value.rate * 100) > 0)) &&
    [value.hens, value.cocks, value.eggsSet].every((count) => count === undefined || (nonnegative(count) && Number.isInteger(count))) &&
    (value.kind === 'batch' || value.quantity > 0) &&
    (value.kind !== 'spoilage' || (value.product === 'mushrooms' && !value.batch)) &&
    (!isNonSaleUse(value.kind as Entry['kind']) || (value.product === 'mushrooms' && !value.batch &&
      value.rate === 0 && Number.isInteger(value.quantity) && Number.isInteger(value.grams) && value.grams > 0)) &&
    (value.kind !== 'sale' || value.product !== 'mushrooms' || (!value.batch && Number.isInteger(value.quantity) && Number.isInteger(value.grams) && value.grams > 0));
}

export function makeBackup(farm: Farm) {
  return JSON.stringify({ format: 'fieldbook', version: 1, farm }, null, 2);
}

export function readBackup(contents: string): Farm {
  const backup: unknown = JSON.parse(contents);
  if (!object(backup) || backup.format !== 'fieldbook' || backup.version !== 1 || !object(backup.farm)) {
    throw new Error('Choose an Imla JSON backup.');
  }
  return validateFarm(backup.farm);
}

export function validateFarm(value: unknown): Farm {
  if (!object(value)) throw new Error('Invalid farm workspace.');
  const { entries, defaults, currency } = value;
  if (!Array.isArray(entries) || !entries.every(isEntry) || !object(defaults) ||
    typeof currency !== 'string' || !['USD', 'ZWG', 'ZAR'].includes(currency) ||
    !Object.entries(defaults).every(([id, setting]) => products.some((item) => item.id === id) &&
      object(setting) && nonnegative(setting.price) && nonnegative(setting.grams) &&
      Number.isInteger(setting.grams) && setting.grams > 0 && text(setting.unit, 30) && Boolean(setting.unit.trim()))) {
    throw new Error('The backup contains invalid records or settings.');
  }
  const index = new Map(entries.map((entry) => [entry.id, entry]));
  if (index.size !== entries.length) throw new Error('The backup has duplicate record IDs.');
  for (const entry of entries) {
    const parent = index.get(entry.batch);
    if ((entry.batch && (!parent || parent.kind !== 'batch' || parent.product !== entry.product ||
      entry.kind === 'batch' || (entry.kind !== 'expense' && entry.date < parent.date))) ||
      (!entry.batch && (entry.kind === 'production' || entry.kind === 'growth'))) {
      throw new Error('The backup contains a broken batch link.');
    }
  }
  return { entries, defaults: defaults as Farm['defaults'], currency };
}

function csvValue(value: string | number) {
  const safe = typeof value === 'string' && /^[\s\uFEFF]*[=+\-@\t\r\n＝＋－＠]/u.test(value) ? "'" + value : String(value);
  return '"' + safe.replaceAll('"', '""') + '"';
}

export function recordsCsv(entries: Entry[], allEntries: Entry[], currency: string) {
  const recordsById = new Map(allEntries.map((entry) => [entry.id, entry]));
  const header = ['Record ID', 'Date', 'Product', 'Type', 'Name', 'Batch ID', 'Batch name', 'Quantity', 'Unit', 'Pack grams', 'Unit price', 'Total', 'Currency', 'Breeding hens', 'Breeding cocks', 'Eggs set', 'Notes', 'Sale payment type', 'Credit payment date'];
  const rows = entries.map((entry) => {
    const financial = entry.kind === 'sale' || entry.kind === 'expense';
    const product = findProduct(entry.product);
    const unit = entry.kind === 'sale' || isNonSaleUse(entry.kind) ? entry.unit ?? product.saleUnit : entry.kind === 'production' ? product.unit :
      entry.kind === 'growth' || entry.kind === 'spoilage' ? 'kg' : '';
    return [entry.id, entry.date, product.name, entry.kind, entry.label, entry.batch,
      recordsById.get(entry.batch)?.label ?? '', entry.quantity, unit, entry.grams || '',
      financial ? entry.rate : '', financial ? amount(entry) : '', financial ? currency : '',
      entry.hens ?? '', entry.cocks ?? '', entry.eggsSet ?? '', entry.notes, entry.kind === 'sale' ? entry.paymentType ?? 'cash' : '', entry.paidOn ?? ''];
  });
  return '\uFEFF' + [header, ...rows].map((row) => row.map(csvValue).join(',')).join('\r\n') + '\r\n';
}
