import { dateKey } from './farm';
import type { Entry, Farm } from './farm';

export type SalesQuery = {
  product: string; payment: 'all' | 'cash' | 'credit'; from: string; to: string;
  search: string; batch: string; oldest: boolean; page: number;
};
export type SalesPage = {
  revision: number; currency: string; defaults: Farm['defaults']; total: number; start: number;
  rows: Entry[]; batches: Entry[]; daily: { date: string; total: number; zeroCount: number }[];
  mushroomAvailable: number;
  dryingLots: Entry[];
  driedSoldGrams: Record<string, number>;
};

export function initialSalesQuery(product: string, credit: boolean): SalesQuery {
  return { product, payment: credit ? 'credit' : 'all', from: dateKey(new Date(Date.now() - 29 * 86_400_000)),
    to: dateKey(), search: '', batch: '', oldest: false, page: 0 };
}

export function salesSnapshot(page: SalesPage) {
  return { revision: page.revision, farm: { entries: [...page.batches, ...(page.dryingLots ?? []), ...page.rows], currency: page.currency, defaults: page.defaults } };
}
