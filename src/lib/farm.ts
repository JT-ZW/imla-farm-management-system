export const products = [
  { id: 'mushrooms', name: 'Mushrooms', unit: 'kg', saleUnit: 'punnet', color: 'sage' },
  { id: 'covo', name: 'Covo vegetables', unit: 'kg', saleUnit: 'bunch', color: 'lime' },
  { id: 'chicks', name: 'Day-old chicks', unit: 'birds', saleUnit: 'chick', color: 'amber' },
  { id: 'broilers', name: 'Broiler chickens', unit: 'birds', saleUnit: 'bird', color: 'rose' }
] as const;

export type ProductId = typeof products[number]['id'];
export const entryKinds = ['sale', 'expense', 'production', 'batch', 'growth', 'spoilage', 'sample', 'home'] as const;
export type Kind = typeof entryKinds[number];
export type PaymentType = 'cash' | 'credit';
export const isNonSaleUse = (kind: Kind) => kind === 'sample' || kind === 'home';
export type Entry = {
  id: string;
  kind: Kind;
  product: ProductId;
  date: string;
  label: string;
  quantity: number;
  rate: number;
  grams: number;
  batch: string;
  notes: string;
  unit?: string;
  paymentType?: PaymentType;
  paidOn?: string;
  hens?: number;
  cocks?: number;
  eggsSet?: number;
};
export type Defaults = { price: number; grams: number; unit: string };
export type Farm = { entries: Entry[]; defaults: Partial<Record<ProductId, Defaults>>; currency: string };
export type FarmSnapshot = { farm: Farm; revision: number };

export const emptyFarm = (): Farm => ({ entries: [], defaults: {}, currency: 'USD' });
export const findProduct = (id: ProductId) => products.find((product) => product.id === id)!;
export const amount = (entry: Entry) => Math.round(entry.quantity * entry.rate * 100) / 100;
export const receiptDate = (entry: Entry) => entry.kind === 'sale' && entry.paymentType !== 'credit'
  ? entry.paidOn ?? entry.date : null;
export const sum = (entries: Entry[], value: (entry: Entry) => number) =>
  entries.reduce((total, entry) => total + value(entry), 0);

export function dateKey(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Harare', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

export const legacyFarmKey = 'fieldbook.farm.v1';
export const farmStorageKey = (accountId: string) => accountId === 'local' ? legacyFarmKey : legacyFarmKey + '.' + accountId;

export function loadFarm(accountId: string): Farm {
  const stored = localStorage.getItem(farmStorageKey(accountId));
  return stored ? JSON.parse(stored) : emptyFarm();
}

export function saveFarm(accountId: string, farm: Farm) {
  localStorage.setItem(farmStorageKey(accountId), JSON.stringify(farm));
}

export function mushroomStock(entries: Entry[]) {
  const mushrooms = entries.filter((entry) => entry.product === 'mushrooms');
  const harvested = sum(mushrooms, (entry) => entry.kind === 'production' ? Math.round(entry.quantity * 1000) : 0);
  const sold = sum(mushrooms, (entry) => entry.kind === 'sale' ? entry.quantity * entry.grams : 0);
  const spoiled = sum(mushrooms, (entry) => entry.kind === 'spoilage' ? Math.round(entry.quantity * 1000) : 0);
  const samples = sum(mushrooms, (entry) => entry.kind === 'sample' ? entry.quantity * entry.grams : 0);
  const home = sum(mushrooms, (entry) => entry.kind === 'home' ? entry.quantity * entry.grams : 0);
  return { harvested: harvested / 1000, sold: sold / 1000, spoiled: spoiled / 1000, samples: samples / 1000, home: home / 1000,
    available: (harvested - sold - spoiled - samples - home) / 1000 };
}

export function batchTotals(entries: Entry[]) {
  return {
    quantity: sum(entries, (entry) => entry.kind === 'production' ? entry.quantity : 0),
    cost: sum(entries, (entry) => entry.kind === 'expense' ? amount(entry) : 0)
  };
}
