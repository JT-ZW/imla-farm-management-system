import { amount, amountCents, entryKinds, expenseCategories, findProduct, isNonSaleUse, dryingInput, kgToGrams, mushroomStock, normalizeEntry, products } from './farm';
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
      amountCents({ quantity: value.quantity, rate: value.rate }) > 0)) &&
    [value.hens, value.cocks, value.eggsSet].every((count) => count === undefined || (nonnegative(count) && Number.isInteger(count))) &&
    (value.kind === 'batch' || value.quantity > 0) &&
    (!['offcuts', 'drying'].includes(value.kind as string) || (value.product === 'mushrooms' &&
      value.quantity >= 0.001 && (value.kind !== 'drying' || Boolean(value.batch)))) &&
    (value.routedKg === undefined || (value.kind === 'offcuts' && !!value.batch &&
      nonnegative(value.routedKg) && value.routedKg <= value.quantity)) &&
    (value.driedKg === undefined
      ? value.driedOn === undefined
      : (value.kind === 'drying' || value.kind === 'offcuts') && nonnegative(value.driedKg) &&
        value.driedKg >= 0.001 && value.driedKg <= (value.kind === 'drying' ? value.quantity : Number(value.routedKg)) &&
        isDate(value.driedOn) && value.driedOn >= value.date) &&
    (value.dryingId === undefined || (value.kind === 'sale' && value.product === 'mushrooms' &&
      text(value.dryingId, 100) && !!value.dryingId && value.quantity === 1 && value.unit === 'lot')) &&
    (value.expenseCategory === undefined || (value.kind === 'expense' &&
      typeof value.expenseCategory === 'string' && Object.hasOwn(expenseCategories, value.expenseCategory))) &&
    (value.clientType === undefined || (value.kind === 'sale' && ['corporate', 'individual'].includes(value.clientType as string))) &&
    (!isNonSaleUse(value.kind as Entry['kind']) || (value.product === 'mushrooms' && (value.kind === 'home' || !value.batch) &&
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
  const { defaults, currency } = value;
  const entries: unknown = Array.isArray(value.entries)
    ? value.entries.map((entry) => object(entry) ? normalizeEntry(entry as Entry) : entry)
    : value.entries;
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
  const stockProblem = inventoryError(entries);
  if (stockProblem) throw new Error(stockProblem);
  return { entries, defaults: defaults as Farm['defaults'], currency };
}

export function inventoryError(entries: Entry[], checkFresh = true) {
  const lots = new Map(entries.filter((entry) => dryingInput(entry) > 0).map((entry) => [entry.id, entry]));
  const sold = new Map<string, number>();
  const batches = new Map<string, Entry[]>();
  for (const entry of entries) {
    if (checkFresh && entry.batch && entry.product === 'mushrooms') {
      const records = batches.get(entry.batch) ?? [];
      records.push(entry);
      batches.set(entry.batch, records);
    }
    if (!entry.dryingId) continue;
    const lot = lots.get(entry.dryingId);
    if (!lot?.driedOn || !lot.driedKg || entry.date < lot.driedOn) {
      return 'Choose a drying batch with finished weight recorded on or before the sale date.';
    }
    const used = (sold.get(lot.id) ?? 0) + entry.quantity * entry.grams;
    if (used > kgToGrams(lot.driedKg)) return 'The sales exceed the dried weight available in this batch.';
    sold.set(lot.id, used);
  }
  for (const records of batches.values()) {
    if (mushroomStock(records).available < 0) return 'The recorded deductions exceed the harvest weight in this mushroom batch.';
  }
  return '';
}

function csvValue(value: string | number) {
  const safe = typeof value === 'string' && /^[\s\uFEFF]*[=+\-@\t\r\n＝＋－＠]/u.test(value) ? "'" + value : String(value);
  return '"' + safe.replaceAll('"', '""') + '"';
}

export function recordsCsv(entries: Entry[], allEntries: Entry[], currency: string) {
  const recordsById = new Map(allEntries.map((entry) => [entry.id, entry]));
  const header = ['Record ID', 'Date', 'Product', 'Type', 'Name', 'Batch ID', 'Batch name', 'Quantity', 'Unit', 'Pack grams', 'Unit price', 'Total', 'Currency', 'Breeding hens', 'Breeding cocks', 'Eggs set', 'Notes', 'Sale payment type', 'Credit payment date', 'Client type', 'Drying batch ID', 'Fresh weight sent to drying (kg)', 'Dried weight (kg)', 'Drying completed on', 'Dried sale weight (kg)', 'Expense category'];
  const rows = entries.map((entry) => {
    const financial = entry.kind === 'sale' || entry.kind === 'expense';
    const product = findProduct(entry.product);
    const unit = entry.kind === 'sale' || isNonSaleUse(entry.kind) ? entry.unit ?? product.saleUnit : entry.kind === 'production' ? product.unit :
      ['growth', 'offcuts', 'drying'].includes(entry.kind) ? 'kg' : '';
    return [entry.id, entry.date, product.name, entry.kind, entry.label, entry.batch,
      recordsById.get(entry.batch)?.label ?? '', entry.quantity, unit, entry.grams || '',
      financial ? entry.rate : '', financial ? amount(entry) : '', financial ? currency : '',
      entry.hens ?? '', entry.cocks ?? '', entry.eggsSet ?? '', entry.notes, entry.kind === 'sale' ? entry.paymentType ?? 'cash' : '', entry.paidOn ?? '', entry.clientType ?? '', entry.dryingId ?? '', dryingInput(entry) || '', entry.driedKg ?? '', entry.driedOn ?? '', entry.dryingId ? entry.grams / 1000 : '',
      entry.expenseCategory ? expenseCategories[entry.expenseCategory] : ''];
  });
  return '\uFEFF' + [header, ...rows].map((row) => row.map(csvValue).join(',')).join('\r\n') + '\r\n';
}
