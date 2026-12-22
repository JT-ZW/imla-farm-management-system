export const products = [
  { id: 'mushrooms', name: 'Mushrooms', unit: 'kg', saleUnit: 'punnet', color: 'sage' },
  { id: 'covo', name: 'Covo vegetables', unit: 'kg', saleUnit: 'bunch', color: 'lime' },
  { id: 'chicks', name: 'Day-old chicks', unit: 'birds', saleUnit: 'chick', color: 'amber' },
  { id: 'broilers', name: 'Broiler chickens', unit: 'birds', saleUnit: 'bird', color: 'rose' }
] as const;

export type ProductId = typeof products[number]['id'];
export const entryKinds = ['sale', 'expense', 'production', 'batch', 'growth', 'offcuts', 'drying', 'sample', 'home'] as const;
export type Kind = typeof entryKinds[number];
export const expenseCategories = { capital: 'Capital', operational: 'Operational' } as const;
export type ExpenseCategory = keyof typeof expenseCategories;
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
  expenseCategory?: ExpenseCategory;
  clientType?: 'corporate' | 'individual';
  routedKg?: number;
  driedKg?: number;
  driedOn?: string;
  dryingId?: string;
  hens?: number;
  cocks?: number;
  eggsSet?: number;
};
export type Defaults = { price: number; grams: number; unit: string };
export type Farm = { entries: Entry[]; defaults: Partial<Record<ProductId, Defaults>>; currency: string };
export type FarmSnapshot = { farm: Farm; revision: number };

export const emptyFarm = (): Farm => ({ entries: [], defaults: {}, currency: 'USD' });
export const findProduct = (id: ProductId) => products.find((product) => product.id === id)!;
function decimalParts(value: number) {
  const [mantissa, exponent = '0'] = value.toString().split('e');
  const [whole, fraction = ''] = mantissa.split('.');
  return { integer: BigInt(whole + fraction), scale: fraction.length - Number(exponent) };
}

export function amountCents(entry: Pick<Entry, 'quantity' | 'rate'>) {
  const quantity = decimalParts(entry.quantity);
  const rate = decimalParts(entry.rate);
  const product = quantity.integer * rate.integer;
  const places = quantity.scale + rate.scale - 2;
  if (places <= 0) return Number(product * 10n ** BigInt(-places));
  const divisor = 10n ** BigInt(places);
  return Number((product + divisor / 2n) / divisor);
}

export const amount = (entry: Entry) => amountCents(entry) / 100;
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
  if (!stored) return emptyFarm();
  const farm = JSON.parse(stored) as Farm;
  return { ...farm, entries: farm.entries.map(normalizeEntry) };
}

export function saveFarm(accountId: string, farm: Farm) {
  localStorage.setItem(farmStorageKey(accountId), JSON.stringify(farm));
}

export function normalizeEntry(entry: Entry): Entry {
  if ((entry.kind as string) !== 'spoilage') return entry;
  return { ...entry, kind: 'offcuts', label: entry.label === 'Mushroom spoilage' ? 'Mushroom offcuts' : entry.label };
}

export const dryingInput = (entry: Entry) => entry.kind === 'drying' ? entry.quantity :
  entry.kind === 'offcuts' ? entry.routedKg ?? 0 : 0;
export const kgToGrams = (kg: number) => Math.round(kg * 1000);

export function mushroomStock(entries: Entry[]) {
  const mushrooms = entries.filter((entry) => entry.product === 'mushrooms');
  const harvested = sum(mushrooms, (entry) => entry.kind === 'production' ? kgToGrams(entry.quantity) : 0);
  const sold = sum(mushrooms, (entry) => entry.kind === 'sale' && !entry.dryingId ? entry.quantity * entry.grams : 0);
  const offcuts = sum(mushrooms, (entry) => entry.kind === 'offcuts' ? kgToGrams(entry.quantity) : 0);
  const offcutsHome = sum(mushrooms, (entry) => entry.kind === 'offcuts' && entry.batch
    ? kgToGrams(entry.quantity) - kgToGrams(entry.routedKg ?? 0) : 0);
  const samples = sum(mushrooms, (entry) => entry.kind === 'sample' ? entry.quantity * entry.grams : 0);
  const home = sum(mushrooms, (entry) => entry.kind === 'home' ? entry.quantity * entry.grams : 0);
  const drying = sum(mushrooms, (entry) => entry.kind === 'drying' ? kgToGrams(entry.quantity) : 0);
  const driedAvailable = sum(mushrooms, (entry) => kgToGrams(entry.driedKg ?? 0) -
    (entry.dryingId ? entry.quantity * entry.grams : 0));
  return { harvested: harvested / 1000, sold: sold / 1000, offcuts: offcuts / 1000, offcutsHome: offcutsHome / 1000,
    samples: samples / 1000, home: home / 1000, drying: drying / 1000, driedAvailable: driedAvailable / 1000,
    available: (harvested - sold - offcuts - samples - home - drying) / 1000 };
}

export function batchTotals(entries: Entry[]) {
  return {
    quantity: sum(entries, (entry) => entry.kind === 'production' ? entry.quantity : 0),
    cost: sum(entries, (entry) => entry.kind === 'expense' ? amount(entry) : 0)
  };
}
