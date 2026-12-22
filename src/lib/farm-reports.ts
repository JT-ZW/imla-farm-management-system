import { amountCents, findProduct, mushroomStock, receiptDate } from './farm';
import type { Entry, ProductId } from './farm';

export const PAGE_SIZE = 10;
export const intervals = ['Daily', 'Weekly', 'Monthly', 'Yearly'] as const;
export type Interval = typeof intervals[number];

const utcDate = (key: string) => new Date(key + 'T00:00:00Z');
const dayFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const monthFormat = new Intl.DateTimeFormat('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });

function intervalKey(date: string, interval: Interval) {
  if (interval === 'Yearly') return date.slice(0, 4) + '-01-01';
  if (interval === 'Monthly') return date.slice(0, 7) + '-01';
  if (interval === 'Daily') return date;
  const monday = utcDate(date);
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
  return monday.toISOString().slice(0, 10);
}

function intervalLabel(key: string, interval: Interval) {
  if (interval === 'Yearly') return key.slice(0, 4);
  if (interval === 'Monthly') return monthFormat.format(utcDate(key));
  return (interval === 'Weekly' ? 'Week of ' : '') + dayFormat.format(utcDate(key));
}

export function groupRecords(entries: Entry[], interval: Interval) {
  const groups = new Map<string, Entry[]>();
  for (const entry of entries) {
    const key = intervalKey(entry.date, interval);
    const group = groups.get(key);
    if (group) group.push(entry);
    else groups.set(key, [entry]);
  }
  return [...groups].sort(([a], [b]) => a.localeCompare(b)).map(([key, records]) =>
    ({ key, label: intervalLabel(key, interval), records }));
}

const cents = (entries: Entry[], kind: 'sale' | 'expense') => entries.reduce((total, entry) =>
  total + (entry.kind === kind ? amountCents(entry) : 0), 0);

export function cashReceipts(entries: Entry[], from: string, to: string) {
  return entries.flatMap((entry) => {
    const date = receiptDate(entry);
    return date && date >= from && date <= to ? [{ ...entry, date }] : [];
  });
}

export function salesReport(entries: Entry[], interval: Interval) {
  return groupRecords(entries.filter((entry) => entry.kind === 'sale'), interval).map(({ key, label, records }) =>
    ({ key, label, values: [cents(records, 'sale') / 100] }));
}

export function dailySalesReport(days: { date: string; total: number }[], interval: Interval) {
  const groups = new Map<string, number>();
  for (const day of days) {
    const key = intervalKey(day.date, interval);
    groups.set(key, (groups.get(key) ?? 0) + Math.round(day.total * 100));
  }
  return [...groups].map(([key, total]) => ({ key, label: intervalLabel(key, interval), values: [total / 100] }));
}

export function mushroomOutputReport(entries: Entry[], interval: Interval) {
  return groupRecords(entries.filter((entry) => entry.product === 'mushrooms' &&
    ['production', 'sale', 'sample', 'home', 'offcuts', 'drying'].includes(entry.kind)), interval)
    .map(({ key, label, records }) => {
      const { harvested, sold, samples, home, offcuts, drying } = mushroomStock(records);
      return { key, label, values: [harvested, sold, samples, home, offcuts, drying] };
    });
}

export function otherOutputReport(entries: Entry[], product: Exclude<ProductId, 'mushrooms'>, interval: Interval) {
  const individualUnits = product === 'covo' ? ['kg', 'kilogram', 'kilograms'] :
    ['bird', 'birds', 'chick', 'chicks', 'chicken', 'chickens'];
  const countable = entries.filter((entry) => entry.product === product &&
    (entry.kind === 'production' || (entry.kind === 'sale' &&
      individualUnits.includes((entry.unit || findProduct(product).saleUnit).trim().toLowerCase()))));
  return groupRecords(countable, interval).map(({ key, label, records }) => ({
    key, label, values: [
      records.reduce((total, entry) => total + (entry.kind === 'production' ? entry.quantity : 0), 0),
      records.reduce((total, entry) => total + (entry.kind === 'sale' ? entry.quantity : 0), 0)
    ]
  }));
}

export function financialReport(entries: Entry[], interval: Interval) {
  const financialEntries = entries.filter((entry) => entry.kind === 'expense' || receiptDate(entry) !== null);
  let income = 0;
  let costs = 0;
  let breakeven: string | null = null;
  for (const day of groupRecords(financialEntries, 'Daily')) {
    income += cents(day.records, 'sale');
    costs += cents(day.records, 'expense');
    if (!breakeven && costs > 0 && income >= costs) breakeven = day.key;
  }
  let cumulativeIncome = 0;
  let cumulativeCosts = 0;
  const rows = groupRecords(financialEntries, interval).map(({ key, label, records }) => {
    cumulativeIncome += cents(records, 'sale');
    cumulativeCosts += cents(records, 'expense');
    return { key, label, values: [cumulativeIncome / 100, cumulativeCosts / 100] };
  });
  return { rows, income: income / 100, costs: costs / 100, net: (income - costs) / 100, breakeven };
}
