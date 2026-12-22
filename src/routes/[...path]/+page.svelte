<script lang="ts">
  import { onMount, tick, untrack } from 'svelte';
  import { invalidateAll } from '$app/navigation';
  import { page } from '$app/state';
  import {
    Activity, ArrowRight, ArrowUpRight, CalendarDays, Carrot, ChartNoAxesCombined,
    ChevronDown, ChevronLeft, ChevronRight, ClipboardList, Download, Egg, Feather, LayoutGrid,
    Leaf, LogOut, Menu, Package, Plus, Receipt, Search, Settings, ShoppingBasket, Sprout, Trash2, Wallet, Wheat, X
  } from 'lucide-svelte';
  import { amount, batchTotals, dateKey, dryingInput, emptyFarm, expenseCategories, farmStorageKey, findProduct, isNonSaleUse, legacyFarmKey, loadFarm, mushroomStock, products, receiptDate, saveFarm, sum } from '#lib/farm.ts';
  import { cashReceipts, dailySalesReport, financialReport, mushroomOutputReport, otherOutputReport, PAGE_SIZE, salesReport } from '#lib/farm-reports.ts';
  import { salesSnapshot } from '#lib/sales-page.ts';
  import type { SalesPage, SalesQuery } from '#lib/sales-page.ts';
  import type { Interval } from '#lib/farm-reports.ts';
  import Brand from '#lib/Brand.svelte';
  import DatePicker from '#lib/DatePicker.svelte';
  import ExpenseOverview from '#lib/ExpenseOverview.svelte';
  import ReportChart from '#lib/ReportChart.svelte';
  import WorkspaceSettings from '#lib/WorkspaceSettings.svelte';
  import { watchIdle } from '#lib/idle-guard.ts';
  import { makeBackup, readBackup, inventoryError, isEntry, recordsCsv, validateFarm } from '#lib/farm-files.ts';
  import type { Entry, Farm, Kind, PaymentType, ProductId } from '#lib/farm.ts';
  import type { PageProps } from './$types';
  import './farm.css';

  let { data }: PageProps = $props();
  const initialContext = untrack(() => data.sessionContext);
  const productIcons = { mushrooms: Sprout, covo: Carrot, chicks: Egg, broilers: Feather };
  const kinds = {
    sale: { label: 'Sale', plural: 'Sales', icon: ShoppingBasket, color: 'sage' },
    expense: { label: 'Expense', plural: 'Expenses', icon: Receipt, color: 'amber' },
    production: { label: 'Production', plural: 'Production', icon: Wheat, color: 'lime' },
    batch: { label: 'Batch', plural: 'Batches', icon: Sprout, color: 'sage' },
    drying: { label: 'Drying batch', plural: 'Drying batches', icon: Package, color: 'sage' },
    offcuts: { label: 'Offcuts', plural: 'Offcuts', icon: Trash2, color: 'rose' },
    sample: { label: 'Sample', plural: 'Samples', icon: Package, color: 'lime' },
    home: { label: 'Home intake', plural: 'Home intake', icon: Leaf, color: 'sage' },
    growth: { label: 'Growth check', plural: 'Growth checks', icon: Activity, color: 'rose' }
  };
  const navigation = [
    { title: 'Dashboard', path: '/', icon: LayoutGrid },
    { title: 'Sales', path: '/sales', icon: ShoppingBasket },
    { title: 'Credit Sales', path: '/credit-sales', icon: Wallet },
    { title: 'Production', path: '/production', icon: Wheat },
    { title: 'Expenses', path: '/expenses', icon: Receipt },
    { title: 'Financials', path: '/financials', icon: ChartNoAxesCombined }
  ];
  const sections: Record<string, Kind[]> = { sales: ['sale'], 'credit-sales': ['sale'], expenses: ['expense'], production: ['production', 'batch', 'growth', 'offcuts', 'drying', 'sample', 'home'], batches: ['batch'], financials: ['sale', 'expense'] };
  let farm = $state<Farm>(untrack(() => data.snapshot?.farm ?? emptyFarm()));
  let revision = $state(untrack(() => data.snapshot?.revision ?? 0));
  let remoteSales = $state<SalesPage | null>(untrack(() => data.salesPage));
  let loadedSalesKey = untrack(() => JSON.stringify(data.salesQuery));
  let salesRefresh = $state(0);
  let salesLoading = $state(false);
  let salesError = $state('');
  let newRecordId = '';
  let formRevision = 0;
  let saving = $state(false);
  let saveError = $state('');
  let ready = $state(false);
  let feedback = $state<{ phase: 'confirm' | 'progress' | 'success' | 'error'; title: string; message: string; action?: string } | null>(null);
  let feedbackDialog: HTMLDialogElement;
  let feedbackAction: (() => void) | undefined;
  let storageError = $state('');
  let canImportLegacy = $state(false);
  let mobileNav = $state(false);
  let menuButton: HTMLButtonElement;
  let closeMenuButton = $state<HTMLButtonElement>();
  let period = $state('30');
  let financialPeriod = $state('all');
  let productFilter = $state('');
  let batchFilter = $state('');
  let recordQuery = $state('');
  let customStart = $state('');
  let customEnd = $state('');
  let restoreCandidate = $state<Farm | null>(null);
  let restoreError = $state('');
  let chartMode = $state<'sales' | 'expenses'>('sales');
  let salesInterval = $state<Interval>('Daily');
  let outputInterval = $state<Interval>('Daily');
  let financeInterval = $state<Interval>('Weekly');
  let tablePage = $state(0);
  let sortDirection = $state<'newest' | 'oldest'>('newest');
  let dialog: HTMLDialogElement;
  let form = $state<Entry | null>(null);
  let formError = $state('');
  let recordingPayment = $state(false);
  let paymentDate = $state('');
  let paymentRate = $state(0);
  let saleFilter = $state<'all' | PaymentType>('all');
  let parts = $derived((page.params.path ?? '').split('/').filter(Boolean));
  let product = $derived(parts[0] === 'products' ? products.find((item) => item.id === parts[1]) : undefined);
  let section = $derived((product ? parts[2] : parts[0]) || 'overview');
  let reportPeriod = $derived(section === 'financials' ? financialPeriod : period);
  let batchDetail = $derived(section === 'batches' && parts[3] ? farm.entries.find((entry) => entry.id === parts[3] && entry.kind === 'batch' && entry.product === product?.id) : undefined);
  let valid = $derived(product ? ['overview', 'sales', 'credit-sales', 'production', 'expenses', 'batches', 'financials'].includes(section) && (parts.length <= 3 || (parts.length === 4 && section === 'batches' && (!!batchDetail || !ready))) : parts.length <= 1 && ['overview', 'sales', 'credit-sales', 'production', 'expenses', 'settings', 'financials'].includes(section));
  let title = $derived(!valid ? 'Page unavailable' : batchDetail?.label ?? product?.name ?? ({ overview: 'Farm dashboard', sales: 'Sales', 'credit-sales': 'Credit Sales', production: 'Production', expenses: 'Expenses', settings: 'Settings', financials: 'Financials' }[section] ?? 'Farm dashboard'));
  let today = $derived(dateKey());
  let dateStart = $derived(reportPeriod === 'custom' ? customStart : reportPeriod === 'all' ? '' : dateKey(new Date(Date.now() - (Number(reportPeriod) - 1) * 86_400_000)));
  let dateEnd = $derived(reportPeriod === 'custom' && customEnd ? customEnd : today);
  let scoped = $derived(farm.entries.filter((entry) => product ? entry.product === product.id : !productFilter || entry.product === productFilter));
  let inPeriod = $derived(scoped.filter((entry) => entry.date >= dateStart && entry.date <= dateEnd));
  let sales = $derived(inPeriod.filter((entry) => entry.kind === 'sale'));
  let creditSales = $derived(sales.filter((entry) => entry.paymentType === 'credit'));
  let pagedSales = $derived(Boolean(data.salesPage));
  let remoteTotal = $derived(remoteSales?.daily.reduce((total, day) => total + Math.round(day.total * 100), 0) ?? 0);
  let unpricedCredit = $derived(pagedSales ? remoteSales?.daily.reduce((total, day) => total + day.zeroCount, 0) ?? 0 :
    creditSales.filter((entry) => amount(entry) === 0).length);
  let collectedSales = $derived(cashReceipts(scoped, dateStart, dateEnd));
  let expenses = $derived(inPeriod.filter((entry) => entry.kind === 'expense'));
  let production = $derived(inPeriod.filter((entry) => entry.kind === 'production'));
  let revenue = $derived(sum(collectedSales, amount));
  let spending = $derived(sum(expenses, amount));
  let batches = $derived(scoped.filter((entry) => entry.kind === 'batch'));
  let batchEntries = $derived(batchDetail ? scoped.filter((entry) => entry.batch === batchDetail?.id ||
    (!!entry.dryingId && entryIndex.get(entry.dryingId)?.batch === batchDetail?.id)) : []);
  let totals = $derived(batchTotals(batchEntries));
  let mushroomInventory = $derived(mushroomStock(farm.entries));
  let entryIndex = $derived(new Map(farm.entries.map((entry) => [entry.id, entry])));
  let batchList = $derived(section === 'batches' && !batchDetail);
  let datedRows = $derived(section === 'sales' || section === 'financials' ? scoped.filter((entry) => {
    const date = tableDate(entry);
    return date >= dateStart && date <= dateEnd;
  }) : inPeriod);
  let rows = $derived((batchDetail ? batchEntries : batchList ? batches : datedRows.filter((entry) =>
    section === 'overview' ? entry.kind !== 'batch' : sections[section]?.includes(entry.kind)))
    .filter((entry) => (!batchFilter || entry.batch === batchFilter || entry.id === batchFilter ||
      (!!entry.dryingId && entryIndex.get(entry.dryingId)?.batch === batchFilter)) &&
      (section !== 'credit-sales' || entry.paymentType === 'credit') &&
      (section !== 'financials' || entry.kind !== 'sale' || receiptDate(entry) !== null) &&
      (section !== 'sales' || saleFilter === 'all' || (entry.paymentType ?? 'cash') === saleFilter) &&
      [entry.label, entry.notes, entry.clientType ?? '',
        entry.kind === 'expense' ? entry.expenseCategory ?? 'uncategorised' : '', entry.dryingId ? 'dried' : '', findProduct(entry.product).name, entryIndex.get(entry.batch)?.label ?? '']
        .some((value) => value.toLocaleLowerCase().includes(recordQuery.trim().toLocaleLowerCase())))
    .slice().sort((a, b) => sortDirection === 'newest' ? tableDate(b).localeCompare(tableDate(a)) : tableDate(a).localeCompare(tableDate(b))));
  let pageStart = $derived(Math.min(tablePage, Math.max(0, Math.ceil(rows.length / PAGE_SIZE) - 1)) * PAGE_SIZE);
  let recordCount = $derived(pagedSales ? remoteSales?.total ?? 0 : rows.length);
  let firstRecord = $derived(pagedSales ? remoteSales?.start ?? 0 : pageStart);
  let visibleRows = $derived(pagedSales ? remoteSales?.rows ?? [] : rows.slice(pageStart, pageStart + PAGE_SIZE));
  let salesChart = $derived(pagedSales ? dailySalesReport(remoteSales?.daily ?? [], salesInterval) :
    salesReport(section === 'credit-sales' || saleFilter === 'credit' ? creditSales : collectedSales, salesInterval));
  let salesQuery = $derived<SalesQuery>({
    product: product?.id ?? productFilter, payment: section === 'credit-sales' ? 'credit' : saleFilter,
    from: dateStart, to: dateEnd, search: recordQuery.trim().toLocaleLowerCase(), batch: batchFilter,
    oldest: sortDirection === 'oldest', page: tablePage
  });
  let outputChart = $derived(mushroomOutputReport(inPeriod, outputInterval));
  let outputProduct = $derived(findProduct(product?.id ?? (productFilter as ProductId || 'mushrooms')));
  let otherOutput = $derived(outputProduct.id === 'mushrooms' ? [] : otherOutputReport(inPeriod, outputProduct.id, outputInterval));
  let financials = $derived(financialReport([...collectedSales, ...expenses], financeInterval));
  let selectedProduct = $derived(form ? findProduct(form.product) : null);
  let dryingLots = $derived(pagedSales ? remoteSales?.dryingLots ?? [] :
    farm.entries.filter((entry) => !!entry.driedOn && dryingInput(entry) > 0));
  let selectedLot = $derived(dryingLots.find((entry) => entry.id === form?.dryingId));
  let projectedStock = $derived.by(() => {
    if (form?.product !== 'mushrooms' || !['sale', 'offcuts', 'drying', 'sample', 'home'].includes(form.kind)) return null;
    const previous = entryIndex.get(form.id);
    const weight = (form.quantity || 0) * (form.grams || 0);
    if (form.dryingId) {
      if (!selectedLot) return null;
      const used = pagedSales ? remoteSales?.driedSoldGrams?.[selectedLot.id] ?? 0 :
        sum(farm.entries.filter((entry) => entry.dryingId === selectedLot?.id), (entry) => entry.quantity * entry.grams);
      const original = previous?.dryingId === selectedLot.id && previous ? previous.quantity * previous.grams : 0;
      return (Math.round((selectedLot.driedKg ?? 0) * 1000) - used + original - weight) / 1000;
    }
    if (pagedSales && remoteSales) {
      return remoteSales.mushroomAvailable + (previous && !previous.dryingId ? previous.quantity * previous.grams : 0) / 1000 - weight / 1000;
    }
    return mushroomStock([...farm.entries.filter((entry) => entry.id !== form?.id), {
      ...form, quantity: form.quantity || 0, grams: form.grams || 0
    }]).available;
  });
  let batchOptions = $derived(farm.entries.filter((entry) => entry.kind === 'batch' && entry.product === form?.product));
  let requiresBatch = $derived(!!form && (form.kind === 'production' || form.kind === 'growth' ||
    ((form.kind === 'offcuts' || form.kind === 'home') && (!form.id || !!form.batch || !!form.routedKg)) || form.kind === 'drying' ||
    (form.product === 'chicks' && form.kind === 'sale' && (!form.id || !!form.batch))));
  let points = $derived(makeChart(chartMode === 'sales' ? collectedSales : expenses, dateStart, dateEnd));
  let chartMax = $derived(Math.max(10, Math.ceil(Math.max(...points.map((point) => point.total)) / 40) * 40));

  let redirectingToSignIn = false;
  function lockWorkspace() {
      if (redirectingToSignIn) return;
      redirectingToSignIn = true;
      document.documentElement.dataset.imlaLocked = 'true';
      const query = new URLSearchParams({ locked: '1', next: window.location.pathname + window.location.search });
      const stop = new AbortController();
      const timeout = setTimeout(() => stop.abort(), 2500);
      void fetch('/auth/sign-out?' + query, { method: 'POST', redirect: 'manual', signal: stop.signal,
        headers: initialContext ? { 'x-imla-session': initialContext } : {} })
        .catch(() => {})
        .finally(() => {
          clearTimeout(timeout);
          window.location.replace('/auth/sign-in?' + query);
        });
  }

  onMount(() => {
    const stopIdle = data.expiresAt && initialContext ? watchIdle(data.expiresAt, data.serverNow, initialContext, lockWorkspace) : undefined;
    const desktop = window.matchMedia('(min-width: 901px)');
    const resetMobileNav = () => { if (desktop.matches) mobileNav = false; };
    desktop.addEventListener('change', resetMobileNav);
    try {
      if (data.local) farm = loadFarm(data.accountId);
      canImportLegacy = !data.local && revision === 0 && Boolean(previousBrowserRecords());
    } catch {
      if (data.local) storageError = 'Your saved farm could not be opened. Reload before entering records.';
    }
    ready = true;
    function syncStorage(event: StorageEvent) {
      if (!data.local || event.key !== farmStorageKey(data.accountId)) return;
      try {
        farm = loadFarm(data.accountId);
        canImportLegacy = false;
      } catch {
        storageError = 'Saved records could not be refreshed. Reload before making changes.';
      }
    }
    window.addEventListener('storage', syncStorage);
    return () => {
      stopIdle?.();
      desktop.removeEventListener('change', resetMobileNav);
      window.removeEventListener('storage', syncStorage);
    };
  });

  $effect(() => {
    if (data.sessionContext !== initialContext) {
      document.documentElement.dataset.imlaLocked = 'true';
      window.location.reload();
    }
  });

  $effect(() => {
    const snapshot = data.snapshot;
    const page = data.salesPage;
    const query = data.salesQuery;
    untrack(() => {
      if (!snapshot) return;
      remoteSales = page;
      loadedSalesKey = JSON.stringify(query);
      farm = snapshot.farm;
      revision = snapshot.revision;
      if (revision > 0) canImportLegacy = false;
    });
  });

  $effect(() => {
    page.url.pathname;
    mobileNav = false;
    productFilter = '';
    batchFilter = '';
    recordQuery = '';
    saleFilter = 'all';
    tablePage = 0;
  });

  $effect(() => {
    if (!ready || !pagedSales) return;
    const query = salesQuery;
    const key = JSON.stringify(query);
    salesRefresh;
    if (key === loadedSalesKey) {
      salesLoading = false;
      salesError = '';
      return;
    }
    const controller = new AbortController();
    salesLoading = true;
    salesError = '';
    const timer = setTimeout(async () => {
      try {
        const response = await requestSales(query, controller.signal);
        if (response.status === 401) lockWorkspace();
        if (!response.ok) throw Error();
        const result: SalesPage = await response.json();
        if (controller.signal.aborted || result.revision < revision) return;
        remoteSales = result;
        farm = salesSnapshot(result).farm;
        revision = result.revision;
        loadedSalesKey = key;
      } catch {
        if (!controller.signal.aborted) salesError = 'Could not load sales. Try again.';
      } finally {
        if (!controller.signal.aborted) salesLoading = false;
      }
    }, 140);
    return () => { clearTimeout(timer); controller.abort(); };
  });

  function requestSales(query: SalesQuery & { export?: boolean }, signal?: AbortSignal) {
    return fetch('/api/farm/sales', { method: 'POST', signal,
      headers: { 'content-type': 'application/json', 'x-imla-session': initialContext ?? '' },
      body: JSON.stringify(query) });
  }

  async function exportRecords() {
    try {
      const response = pagedSales ? await requestSales({ ...salesQuery, export: true }) : null;
      if (response?.status === 401) lockWorkspace();
      if (response && !response.ok) throw Error();
      download('imla-' + section + '-' + today + '.csv',
        response ? await response.text() : recordsCsv(rows, farm.entries, farm.currency), 'text/csv;charset=utf-8');
    } catch {
      feedback = { phase: 'error', title: 'Could not export records', message: 'Try exporting again.' };
    }
  }

  function formatMoney(value: number) {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: farm.currency, maximumFractionDigits: 2 }).format(value);
  }

  async function showNavigation() {
    mobileNav = true;
    await tick();
    closeMenuButton?.focus();
  }

  async function closeNavigation() {
    mobileNav = false;
    await tick();
    menuButton?.focus();
  }

  function formatNumber(value: number) {
    return new Intl.NumberFormat('en', { maximumFractionDigits: 3 }).format(value);
  }

  const formatWeight = (value: number) => formatNumber(value) + ' kg';
  function tableDate(entry: Entry) {
    return section === 'sales' || section === 'financials' ? receiptDate(entry) ?? entry.date : entry.date;
  }

  function shortDate(value: string) {
    return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(value + 'T12:00:00Z'));
  }

  function makeChart(entries: Entry[], start: string, end: string) {
    const first = start && start <= end ? start : entries.reduce((earliest, entry) => entry.date < earliest ? entry.date : earliest, end);
    const oneDay = 86_400_000;
    const firstTime = Date.parse(first);
    const span = Math.max(1, (Date.parse(end) - firstTime) / oneDay + 1);
    const count = Math.min(12, span);
    return Array.from({ length: count }, (_, index) => {
      const from = new Date(firstTime + Math.floor(index * span / count) * oneDay).toISOString().slice(0, 10);
      const until = new Date(firstTime + Math.floor((index + 1) * span / count) * oneDay).toISOString().slice(0, 10);
      return { label: shortDate(from), total: sum(entries.filter((entry) => entry.date >= from && entry.date < until), amount) };
    });
  }

  function download(name: string, contents: string, type: string) {
    const url = URL.createObjectURL(new Blob([contents], { type }));
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function inspectBackup(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    restoreCandidate = null;
    restoreError = '';
    if (!file) return;
    try {
      if (file.size > 10_000_000) throw new Error('Choose a backup under 10 MB.');
      restoreCandidate = readBackup(await file.text());
    } catch (error) {
      restoreError = error instanceof SyntaxError ? 'This file is not valid JSON.' :
        error instanceof Error ? error.message : 'The backup could not be read.';
    }
  }

  async function restoreBackup() {
    if (restoreCandidate && await persist(restoreCandidate, 'Restoring backup', 'Backup restored.')) {
      restoreCandidate = null;
      tablePage = 0;
    }
  }

  $effect(() => {
    if (feedback && feedbackDialog && !feedbackDialog.open) feedbackDialog.showModal();
    else if (!feedback && feedbackDialog?.open) feedbackDialog.close();
  });

  function confirmAction(title: string, message: string, action: string, run: () => void) {
    feedbackAction = run;
    feedback = { phase: 'confirm', title, message, action };
  }

  async function persist(next: Farm, progress: string, success: string, change?: { entry: Entry; creating: boolean } | { removeId: string; creating: false }) {
    if (saving) return false;
    if (storageError) {
      feedback = { phase: 'error', title: 'Could not save changes', message: storageError };
      return false;
    }
    saveError = '';
    feedback = { phase: 'progress', title: progress, message: 'Please wait while Imla saves your changes.' };
    saving = true;
    try {
      if (!pagedSales) {
        const problem = inventoryError(next.entries);
        if (problem) {
          saveError = problem;
          feedback = { phase: 'error', title: 'Could not save changes', message: problem };
          return false;
        }
      }
      if (data.local) {
        saveFarm(data.accountId, next);
      } else {
        if (pagedSales && !change) throw Error('A sales page cannot replace the workspace.');
        const response = await fetch('/api/farm', {
          method: change ? 'PATCH' : 'PUT',
          headers: { 'content-type': 'application/json', 'x-imla-session': initialContext ?? '' },
          body: JSON.stringify(change ? { revision: formRevision, ...change } : { revision, farm: next })
        });
        const result = await response.json();
        if (!response.ok) {
          if (response.status === 401) lockWorkspace();
          saveError = result.message || 'Imla could not save your changes.';
          feedback = { phase: 'error', title: 'Could not save changes', message: saveError };
          return false;
        }
        if (change && !pagedSales && result.revision > revision + 1) {
          try {
            await invalidateAll();
            if (revision < result.revision) throw Error('Workspace did not refresh');
          } catch {
            storageError = 'The record was saved. Reload to see changes from other tabs before saving again.';
          }
          feedback = { phase: 'success', title: success, message: storageError };
          return true;
        }
        revision = result.revision;
      }
      farm = next;
      if (pagedSales) {
        loadedSalesKey = '';
        salesRefresh++;
      }
      canImportLegacy = false;
      feedback = { phase: 'success', title: success, message: '' };
      return true;
    } catch {
      saveError = data.local ? 'The change could not be saved. Check browser storage and reload.' :
        'Imla could not confirm the save. Check your connection and refresh before retrying.';
      feedback = { phase: 'error', title: 'Could not save changes', message: saveError };
      return false;
    } finally {
      saving = false;
    }
  }

  function previousBrowserRecords() {
    return localStorage.getItem(farmStorageKey(data.accountId)) ?? localStorage.getItem(legacyFarmKey);
  }

  async function importLegacyFarm() {
    try {
      const stored = previousBrowserRecords();
      if (!stored || revision !== 0) {
        canImportLegacy = false;
        return;
      }
      const original = validateFarm(JSON.parse(stored));
      await persist(original, 'Copying browser records', 'Previous browser records copied.');
    } catch {
      saveError = 'The previous browser records could not be opened.';
      feedback = { phase: 'error', title: 'Could not copy records', message: saveError };
    }
  }

  function applyProductDefaults(entry: Entry) {
    const settings = farm.defaults[entry.product];
    entry.batch = '';
    entry.dryingId = undefined;
    entry.rate = entry.kind === 'sale' ? settings?.price ?? 0 : 0;
    entry.grams = (entry.kind === 'sale' || isNonSaleUse(entry.kind)) && entry.product === 'mushrooms' ? settings?.grams ?? 200 : 0;
    entry.unit = entry.kind === 'sale' ? settings?.unit ?? findProduct(entry.product).saleUnit :
      isNonSaleUse(entry.kind) ? 'punnet' : undefined;
  }

  async function openForm(kind: Kind, existing?: Entry, parent?: Entry) {
    if (!ready || saving || dialog.open) return;
    const entry: Entry = existing ? { ...existing } : {
      id: '', kind, product: isNonSaleUse(kind) || kind === 'offcuts' || kind === 'drying' ? 'mushrooms' : parent?.product ?? product?.id ?? (productFilter as ProductId || 'mushrooms'), date: today,
      label: '', quantity: 1, rate: 0, grams: 0, batch: '', notes: ''
    };
    if (!existing) {
      applyProductDefaults(entry);
      if (parent) entry.batch = parent.id;
      if (kind === 'production' && entry.product === 'mushrooms') entry.label = 'Mushroom harvest';
      if (kind === 'drying') entry.label = 'Mushroom drying batch';
      if (kind === 'offcuts') entry.label = 'Mushroom offcuts';
      if (isNonSaleUse(kind)) entry.label = kind === 'sample' ? 'Mushroom samples' : 'Mushrooms for home';
      if (kind === 'sale' && (product || productFilter)) entry.label = findProduct(entry.product).name + ' sale';
    }
    if (kind === 'home') {
      entry.grams *= entry.quantity;
      entry.quantity = 1;
      entry.unit = 'intake';
    }
    if (kind === 'sale') entry.paymentType ??= !existing && section === 'credit-sales' ? 'credit' : 'cash';
    form = entry;
    newRecordId = existing ? '' : crypto.randomUUID();
    formRevision = revision;
    recordingPayment = false;
    formError = '';
    await tick();
    dialog.showModal();
  }

  function closeForm() {
    dialog.close();
    form = null;
  }

  function startPayment() {
    const sale = form && entryIndex.get(form.id);
    if (!sale || sale.paymentType !== 'credit') return;
    paymentDate = today;
    paymentRate = amount(sale) > 0 ? sale.rate : (sale.dryingId ? 0 : farm.defaults[sale.product]?.price ?? 0);
    formError = '';
    recordingPayment = true;
  }

  async function recordPayment(event: SubmitEvent) {
    event.preventDefault();
    const sale = form && entryIndex.get(form.id);
    if (!sale || sale.paymentType !== 'credit') return;
    if (!paymentDate || paymentDate < sale.date || paymentDate > today) {
      formError = 'Choose a payment date from the sale date through today.';
      return;
    }
    const settled: Entry = { ...sale, rate: amount(sale) > 0 ? sale.rate : paymentRate, paymentType: 'cash', paidOn: paymentDate };
    if (!Number.isFinite(settled.rate) || amount(settled) <= 0) {
      formError = 'Enter the agreed unit price before recording payment.';
      feedback = { phase: 'error', title: 'Payment amount required', message: formError };
      return;
    }
    if (await persist({ ...farm, entries: farm.entries.map((entry) => entry.id === sale.id ? settled : entry) },
      'Recording payment', 'Payment recorded. The sale is now in Cash Sales.', { entry: settled, creating: false })) {
      tablePage = 0;
      closeForm();
    } else formError = saveError || storageError;
  }

  function submitEntry(event: SubmitEvent) {
    event.preventDefault();
    if (!form) return;
    const entry = { ...form, label: form.label.trim(), notes: form.notes.trim(), unit: form.unit?.trim(),
      rate: form.kind === 'sale' ? form.rate ?? 0 : form.rate };
    if (entry.kind === 'offcuts' && !entry.routedKg) entry.routedKg = undefined;
    if (entry.driedKg !== undefined && !entry.driedOn) {
      formError = 'Enter the date drying finished.';
      return;
    }
    if (entry.driedKg === undefined) entry.driedOn = undefined;
    if ((entry.driedOn && entry.driedOn > today) || !isEntry({ ...entry, id: entry.id || 'new' })) {
      formError = 'Check the dates and weights. Dried weight must be within the weight sent to drying.';
      return;
    }
    if (entry.dryingId && (!selectedLot?.driedOn || entry.date < selectedLot.driedOn || projectedStock === null || projectedStock < 0)) {
      formError = 'Choose a finished drying batch with enough dried weight available on the sale date.';
      return;
    }
    if (!entry.label || (entry.kind === 'sale' && !entry.unit)) {
      formError = 'Enter a name and any required unit.';
      return;
    }
    const parent = entryIndex.get(entry.batch);
    if (entry.paidOn && entry.date > entry.paidOn) {
      formError = 'The sale date must be on or before its payment date.';
      return;
    }
    if ((requiresBatch && !parent) || (entry.batch && (parent?.kind !== 'batch' || parent.product !== entry.product))) {
      formError = 'Choose a batch for this product.';
      return;
    }
    if (parent && entry.kind !== 'expense' && entry.date < parent.date) {
      formError = 'Choose a date on or after the batch start date.';
      return;
    }
    if (entry.kind === 'batch' && farm.entries.some((item) => item.batch === entry.id && item.kind !== 'expense' && item.date < entry.date)) {
      formError = 'A linked record predates this start date.';
      return;
    }
    if (entry.kind === 'sale' && !entry.dryingId && projectedStock !== null && projectedStock < 0) {
      const priceNote = entry.rate === 0 ? ' The sale price is zero.' : '';
      confirmAction('Save with negative fresh stock?', 'This sale will leave fresh stock at ' +
        formatWeight(projectedStock) + '.' + priceNote, 'Save sale', () => { void saveEntry(entry); });
      return;
    }
    if (entry.kind === 'sale' && entry.rate === 0) {
      confirmAction('Save this sale at zero?', 'The unit price is blank or zero. This sale will reduce stock and have a total of ' +
        formatMoney(0) + '.', 'Save at zero', () => { void saveEntry(entry); });
      return;
    }
    void saveEntry(entry);
  }

  async function saveEntry(entry: Entry) {
    const editing = !!entry.id;
    if (!editing) entry.id = newRecordId;
    const entries = editing
      ? farm.entries.map((item) => item.id === entry.id ? entry : item)
      : [...farm.entries, entry];
    if (await persist({ ...farm, entries }, editing ? 'Updating record' : 'Creating record', kinds[entry.kind].label + ' saved.',
      { entry, creating: !editing })) {
      tablePage = 0;
      closeForm();
    } else formError = saveError || storageError;
  }

  async function deleteEntry() {
    if (!form) return;
    if (farm.entries.some((entry) => entry.batch === form?.id)) {
      formError = 'Move or remove the records linked to this batch first.';
      feedback = { phase: 'error', title: 'Could not delete batch', message: formError };
      return;
    }
    if (await persist({ ...farm, entries: farm.entries.filter((entry) => entry.id !== form?.id) }, 'Deleting record', 'Record deleted.',
      { removeId: form.id, creating: false })) {
      tablePage = 0;
      closeForm();
    } else formError = saveError || storageError;
  }

  function rowValue(entry: Entry) {
    if (entry.kind === 'sale' || entry.kind === 'expense') return formatMoney(amount(entry));
    if (entry.kind === 'batch') return '';
    if (isNonSaleUse(entry.kind)) return formatWeight(entry.quantity * entry.grams / 1000);
    return formatNumber(entry.quantity) + ' ' + (entry.kind === 'growth' ? 'kg avg.' : findProduct(entry.product).unit);
  }

  function recordDetail(entry: Entry) {
    if (entry.kind === 'expense') return [
      entry.expenseCategory ? expenseCategories[entry.expenseCategory] : 'Uncategorised',
      entryIndex.get(entry.batch)?.label
    ].filter(Boolean).join(' \u00b7 ');
    if (entry.kind === 'home') return entryIndex.get(entry.batch)?.label ?? '';
    if (entry.dryingId) return formatWeight(entry.grams / 1000) + ' dried' +
      (entry.clientType ? ' \u00b7 ' + entry.clientType : '') + ' \u00b7 ' + (entryIndex.get(entry.dryingId)?.label ?? '');
    if (entry.kind === 'drying' || entry.kind === 'offcuts') return [
      entryIndex.get(entry.batch)?.label,
      dryingInput(entry) ? formatWeight(dryingInput(entry)) + ' sent to drying' : '',
      entry.driedKg ? formatWeight(entry.driedKg) + ' dried' : '',
      entry.kind === 'offcuts' && entry.batch ? formatWeight(entry.quantity - (entry.routedKg ?? 0)) + ' for home' : ''
    ].filter(Boolean).join(' \u00b7 ');
    if (entry.kind === 'sale' || isNonSaleUse(entry.kind)) return formatNumber(entry.quantity) + ' × ' + (entry.grams ? entry.grams + ' g ' : '') + (entry.unit ?? findProduct(entry.product).saleUnit) + (entry.clientType ? ' \u00b7 ' + entry.clientType : '') +
      (entry.kind === 'sale' ? (entry.paymentType === 'credit' ? ' · Credit' : ' · Cash') : '');
    if (entry.batch) return entryIndex.get(entry.batch)?.label ?? '';
    return '';
  }
</script>

<svelte:head>
  <title>{title} · Imla Farm Management System</title>
  <meta name="description" content="Track farm sales, expenses, growing batches and production in Imla Farm Management System." />
</svelte:head>

<svelte:window onkeydown={(event) => { if (event.key === 'Escape' && mobileNav) { event.preventDefault(); void closeNavigation(); } }} />
<div class="workspace-locked" role="status">Workspace locked. Returning to sign in…</div>
{#if mobileNav}<button class="scrim" tabindex="-1" aria-label="Close navigation" onclick={closeNavigation}></button>{/if}
<aside id="farm-navigation" class:mobile-open={mobileNav} class="sidebar" aria-label="Farm navigation">
  <div class="sidebar-brand"><Brand />{#if mobileNav}<button class="icon-button close-menu" bind:this={closeMenuButton} aria-label="Close navigation" onclick={closeNavigation}><X size={20} /></button>{/if}</div>
  <div class="nav-content">
    <p class="nav-label">WORKSPACE</p>
    {#each navigation as item}
      <a href={item.path} class:current={valid && page.url.pathname === item.path} aria-current={page.url.pathname === item.path ? 'page' : undefined}><item.icon size={18} />{item.title}</a>
    {/each}
    <p class="nav-label product-label">FARM PRODUCTS</p>
    {#each products as item}
      {@const Icon = productIcons[item.id]}
      <a href={'/products/' + item.id} class:current={product?.id === item.id}><span class={'nav-product ' + item.color}><Icon size={15} /></span>{item.name}</a>
    {/each}
  </div>
  <div class="sidebar-footer">
    <a href="/settings" class:current={section === 'settings'}><Settings size={18} /> Settings</a>
    {#if !data.local}<form method="POST" action="/auth/sign-out"><input type="hidden" name="sessionContext" value={initialContext ?? ''} /><button class="sign-out" type="submit"><LogOut size={18} /> Sign out</button></form>{/if}
    <div class="workspace"><span class="avatar"><Leaf size={17} /></span><div><strong>My farm</strong><small>Personal workspace</small></div></div>
  </div>
</aside>

<div class="shell" inert={mobileNav}>
  <header class="topbar">
    <div class="breadcrumbs"><button class="icon-button menu" bind:this={menuButton} aria-label="Open navigation" aria-expanded={mobileNav} aria-controls="farm-navigation" onclick={showNavigation}><Menu size={22} /></button><span>Workspace</span><ChevronRight size={14} /><strong>{product ? 'Farm products' : title}</strong>{#if product}<ChevronRight size={14} /><strong>{product.name}</strong>{/if}</div>
    <div class="top-actions"><span class="mode"><i></i>{data.local ? 'Local storage' : 'Supabase storage'}</span></div>
  </header>

  <main>
    {#if storageError}<div class="alert" role="alert">{storageError}</div>{/if}
    {#if saveError && !form}<div class="alert" role="alert">{saveError}</div>{/if}
    <div class="intro">
      <div>
        <p class="eyebrow"><Leaf size={14} /> {product ? 'PRODUCT WORKSPACE' : 'FARM WORKSPACE'}</p>
        <h1>{title}</h1>
        <p>{!valid ? 'Choose a workspace from the navigation.' : batchDetail ? 'Started ' + shortDate(batchDetail.date) + ' ' + batchDetail.date.slice(0, 4) : section === 'financials' ? 'Compare recorded sales income with expenses and track breakeven.' : section === 'credit-sales' ? 'Review sales made on credit for the selected dates.' : product ? 'Manage growing batches, production, sales, and expenses.' : ({ overview: 'Your production, sales, and expenses in one place.', sales: 'Track what you sell across all your farm products.', production: 'Review batches, harvests, hatches, and growth records.', expenses: 'Track inputs and operating costs by farm product.', settings: 'Manage sale defaults and back up your farm records.' }[section])}</p>
      </div>
      {#if valid && section !== 'settings'}
        <div class="intro-actions">
          {#if section !== 'batches'}<label class="filter date"><CalendarDays size={16} /><select aria-label="Date range" value={reportPeriod} onchange={(event) => {
            if (section === 'financials') financialPeriod = event.currentTarget.value;
            else period = event.currentTarget.value;
            tablePage = 0;
          }}><option value="30">Last 30 days</option><option value="7">Last 7 days</option><option value="90">Last 90 days</option><option value="all">All time</option><option value="custom">Custom dates</option></select><ChevronDown size={14} /></label>{/if}
          {#if batchDetail}
            <button class="quiet" onclick={() => openForm('expense', undefined, batchDetail)}><Plus size={17} /> Add expense</button>
            {#if product?.id === 'mushrooms'}
              <button class="quiet" onclick={() => openForm('offcuts', undefined, batchDetail)}><Plus size={16} /> Record offcuts</button>
              <button class="quiet" onclick={() => openForm('home', undefined, batchDetail)}><Plus size={16} /> Record home intake</button>
              <button class="quiet" onclick={() => openForm('drying', undefined, batchDetail)}><Plus size={16} /> Start drying</button>
            {/if}
            {#if product?.id === 'broilers'}<button class="quiet" onclick={() => openForm('growth', undefined, batchDetail)}><Plus size={17} /> Growth check</button>{/if}
            <button class="primary" onclick={() => openForm('production', undefined, batchDetail)}><Plus size={18} /> {product?.id === 'mushrooms' ? 'Record harvest' : 'Record production'}</button>
          {:else if section === 'financials'}
            {#if !product}<label class="filter"><select aria-label="Financial product" value={productFilter} onchange={(event) => { productFilter = event.currentTarget.value; batchFilter = ''; tablePage = 0; }}><option value="">All products</option>{#each products as item}<option value={item.id}>{item.name}</option>{/each}</select><ChevronDown size={14} /></label>{/if}
          {:else}
            <button class="primary" onclick={() => openForm(section === 'expenses' ? 'expense' : section === 'production' ? 'production' : section === 'batches' ? 'batch' : 'sale')}><Plus size={18} />{section === 'expenses' ? 'Add expense' : section === 'production' ? (product?.id === 'mushrooms' ? 'Record harvest' : 'Add production') : section === 'batches' ? 'New batch' : section === 'credit-sales' ? 'Record credit sale' : 'Record sale'}</button>
          {/if}
        </div>
      {/if}
    </div>

    {#if valid && product}
      <nav class="tabs" aria-label="Product sections">
        {#each [['overview','Overview'],['sales','Sales'],['credit-sales','Credit Sales'],['expenses','Expenses'],['production','Production'],['batches','Batches'],['financials','Financials']] as [key, label]}
          <a class:tab-active={section === key} aria-current={section === key ? 'page' : undefined} href={'/products/' + product.id + (key === 'overview' ? '' : '/' + key)}>{label}</a>
        {/each}
      </nav>
    {/if}

    {#if valid && reportPeriod === 'custom' && section !== 'batches' && section !== 'settings'}
      <div class="custom-range">
        <DatePicker label="From" {today} max={customEnd || today} bind:value={customStart} onchange={() => tablePage = 0} compact />
        <DatePicker label="To" {today} min={customStart || undefined} max={today} bind:value={customEnd} onchange={() => tablePage = 0} compact />
      </div>
    {/if}

    {#if valid && batchDetail}
      {@const detail = batchDetail}
      <div class="batch-links"><a href={'/products/' + detail.product + '/batches'}><ChevronLeft size={16} /> All batches</a><button class="quiet" onclick={() => openForm('batch', detail)}>Edit batch</button></div>
      {#if detail.notes}<p class="batch-notes">{detail.notes}</p>{/if}
      {#if detail.product === 'chicks'}
        <p class="batch-notes">Breeding hens <strong>{detail.hens ?? '—'}</strong> · Breeding cocks <strong>{detail.cocks ?? '—'}</strong> · Eggs set <strong>{detail.eggsSet ?? '—'}</strong></p>
      {/if}
      <div class="metrics batch-metrics">
        {@render metric('Batch costs', formatMoney(totals.cost), 'Recorded inputs and expenses', Receipt, 'amber')}
        {@render metric(product?.id === 'mushrooms' ? 'Harvested' : 'Production', formatNumber(totals.quantity) + ' ' + findProduct(detail.product).unit, 'Total recorded for this batch', Wheat, 'lime')}
        {@render metric('Cost per ' + (findProduct(detail.product).unit === 'kg' ? 'kg' : 'bird'), totals.quantity ? formatMoney(totals.cost / totals.quantity) : '—', totals.quantity ? 'Batch costs divided by production' : 'Available after recording production', Wallet, 'sage')}
      </div>
    {/if}

    {#if valid && product?.id === 'mushrooms' && (section === 'overview' || section === 'production')}
      <section class="panel stock-panel">
        <div class="panel-heading"><div><h2>Mushroom stock</h2><p>Fresh and dried inventory across all mushroom batches</p></div>
          <div class="table-actions">
            <button class="quiet" onclick={() => openForm('sample')}><Plus size={16} /> Record sample</button>
            <button class="quiet" onclick={() => openForm('home')}><Plus size={16} /> Record home intake</button>
            <button class="quiet" onclick={() => openForm('offcuts')}><Plus size={16} /> Record offcuts</button>
            <button class="quiet" onclick={() => openForm('drying')}><Plus size={16} /> Start drying</button>
          </div>
        </div>
        <dl class="stock-values">
          <div class="stock-available"><dt><Package size={15} /> Fresh available</dt><dd>{formatNumber(mushroomInventory.available)} kg</dd></div>
          <div><dt>Harvested</dt><dd>{formatNumber(mushroomInventory.harvested)} kg</dd></div>
          <div><dt>Sold</dt><dd>{formatNumber(mushroomInventory.sold)} kg</dd></div>
          <div><dt>Samples</dt><dd>{formatWeight(mushroomInventory.samples)}</dd></div>
          <div><dt>Home intake</dt><dd>{formatWeight(mushroomInventory.home + mushroomInventory.offcutsHome)}</dd></div>
          <div><dt>Direct to drying</dt><dd>{formatWeight(mushroomInventory.drying)}</dd></div>
          <div><dt>Dried available</dt><dd>{formatWeight(mushroomInventory.driedAvailable)}</dd></div>
          <div><dt>Offcuts</dt><dd>{formatNumber(mushroomInventory.offcuts)} kg</dd></div>
        </dl>
        {#if mushroomInventory.available < 0}<p class="alert">Recorded outgoing weight exceeds recorded harvests. Check for missing or incorrect weights.</p>{/if}
      </section>
    {/if}

    {#if valid && (section === 'sales' || section === 'credit-sales')}
      {@const showingCredit = section === 'credit-sales' || saleFilter === 'credit'}
      <ReportChart title={section === 'credit-sales' ? 'Credit sales totals' : 'Sales totals'}
        description={showingCredit ? formatMoney(pagedSales ? remoteTotal / 100 : sum(creditSales, amount)) + ' in open credit sales for the selected dates.' +
          (unpricedCredit ? ' ' + unpricedCredit + (unpricedCredit === 1 ? ' sale has' : ' sales have') + ' a zero total.' : '') :
          'Cash received by period. Credit payments count on the day they are received.'}
        rows={salesChart} labels={[showingCredit ? 'Open credit sales' : 'Cash received']} bind:interval={salesInterval} format={formatMoney} />
    {/if}

    {#if valid && section === 'production'}
      {#if outputProduct.id === 'mushrooms'}
        <ReportChart title="Mushroom output and stock used" description="Gross harvest and the weight leaving fresh stock by destination."
          rows={outputChart} labels={['Harvested', 'Fresh sold', 'Samples', 'Direct home intake', 'Offcuts', 'Direct to drying']}
          bind:interval={outputInterval} format={formatWeight} stacked showTable />
      {:else}
        <ReportChart title={outputProduct.name + ' output and sales'} description={outputProduct.id === 'covo'
          ? 'Harvest weight and sales recorded in kilograms. Bunches remain in Sales records.'
          : 'Production and sales recorded as individual birds.'}
          rows={otherOutput} labels={['Produced', 'Sold']} bind:interval={outputInterval}
          format={(value) => formatNumber(value) + ' ' + outputProduct.unit} showTable />
      {/if}
    {/if}

    {#if valid && section === 'financials'}
      <div class="metrics">
        {@render metric('Sales income', formatMoney(financials.income), 'Cash sales and credit payments received', Wallet, 'sage')}
        {@render metric('Recorded costs', formatMoney(financials.costs), 'Expenses in this date range', Receipt, 'amber')}
        {@render metric(financials.net < 0 ? 'Net loss' : 'Net result', formatMoney(financials.net), 'Sales income less recorded costs', ChartNoAxesCombined, 'lime')}
        {@render metric('Breakeven', financials.costs === 0 ? 'No costs yet' : financials.net < 0 ? formatMoney(-financials.net) + ' to go' : 'Reached',
          financials.breakeven ? 'First reached ' + shortDate(financials.breakeven) + ' ' + financials.breakeven.slice(0, 4) : 'Based on recorded activity in this range', Wallet, 'sage')}
      </div>
      <ReportChart title="Revenue and expenses" description="Running totals for the selected date range. Revenue includes cash sales and credit payments received."
        rows={financials.rows} labels={['Revenue', 'Expenses']} bind:interval={financeInterval} format={formatMoney} lines showTable />
    {/if}

    {#if valid && section === 'overview'}
      <div class="metrics">
        {@render metric('Sales revenue', formatMoney(revenue), collectedSales.length + ' sales with cash received', Wallet, 'sage')}
        {@render metric('Total expenses', formatMoney(spending), expenses.length + ' expenses recorded', Receipt, 'amber')}
        {@render metric('Net result', formatMoney(revenue - spending), 'Revenue less recorded expenses', ChartNoAxesCombined, 'lime')}
        {@render metric(product?.id === 'mushrooms' ? 'Harvested' : 'Production', product ? formatNumber(sum(production, (entry) => entry.quantity)) + ' ' + product.unit : String(production.length), product ? production.length + ' production records' : 'Production records', Wheat, 'rose')}
      </div>
      <div class="overview-grid">
        <section class="panel chart-panel">
          <div class="panel-heading"><div><h2>Financial activity</h2><p>Recorded {chartMode} over the selected period</p></div><div class="segment" aria-label="Chart series"><button class:selected={chartMode === 'sales'} aria-pressed={chartMode === 'sales'} onclick={() => chartMode = 'sales'}>Sales</button><button class:selected={chartMode === 'expenses'} aria-pressed={chartMode === 'expenses'} onclick={() => chartMode = 'expenses'}>Expenses</button></div></div>
          <div class="chart-total">{formatMoney(chartMode === 'sales' ? revenue : spending)}</div>
          <div class="chart" role="group" aria-label={chartMode + ' by date interval'}>
            <div class="scale" aria-hidden="true">{#each [1, .75, .5, .25, 0] as fraction}<span>{formatMoney(chartMax * fraction).replace(/\.00$/, '')}</span>{/each}</div>
            <div class="chart-body">
              <div class="plot">
                <div class="gridlines" aria-hidden="true">{#each [1, 2, 3, 4, 5] as _}<span></span>{/each}</div>
                {#each points as point}<div class="bar-column"><div class="bar" role="img" aria-label={point.label + ', ' + formatMoney(point.total)} title={point.label + ' · ' + formatMoney(point.total)} style:height={point.total ? (point.total / chartMax * 100) + '%' : '2px'}></div></div>{/each}
              </div>
              <div class="chart-dates" aria-hidden="true">{#each points as point, index}<span>{index % 2 === 0 || index === points.length - 1 ? point.label : ''}</span>{/each}</div>
            </div>
          </div>
        </section>
        <section class="panel quick">
          <div class="panel-heading"><div><h2>Quick actions</h2><p>Update your farm records</p></div></div>
          {#each [['production','Record production','Harvests and hatches'],['expense','Add expense','Inputs and operating costs'],['batch','Start a batch','Planting, growing, or flock'],['sale','Record sale','Quantities and prices']] as [kind, label, description]}
            {@const action = kinds[kind as Kind]}
            <button onclick={() => openForm(kind as Kind)}><span class={'tile ' + action.color}><action.icon size={17} /></span><span><strong>{label}</strong><small>{description}</small></span><ChevronRight size={16} /></button>
          {/each}
        </section>
      </div>
      {#if !product}
        <section class="farm-products">
          <div class="section-heading"><h2>Farm products</h2><span>{products.length} products</span></div>
          <div class="product-grid">
            {#each products as item}
              {@const Icon = productIcons[item.id]}
              <a class="product-card" href={'/products/' + item.id}><span class={'tile ' + item.color}><Icon size={19} /></span><span><strong>{item.name}</strong><small>{formatMoney(sum(collectedSales.filter((entry) => entry.product === item.id), amount))} cash received</small><small>{formatNumber(sum(production.filter((entry) => entry.product === item.id), (entry) => entry.quantity))} {item.unit} recorded</small></span><ArrowUpRight size={16} /></a>
            {/each}
          </div>
        </section>
      {:else if product.id === 'mushrooms'}
        <section class="panel overview-note"><span class="tile sage"><ShoppingBasket size={18} /></span><div><h2>Mushroom sales by weight</h2><p>{formatNumber(sum(sales, (entry) => entry.quantity * entry.grams / 1000))} kg sold in this period, including {formatWeight(sum(sales.filter((entry) => entry.dryingId), (entry) => entry.grams / 1000))} dried.</p></div></section>
      {/if}
    {/if}

    {#if valid && section === 'expenses'}
      <ExpenseOverview entries={rows} {formatMoney} />
    {/if}

    {#if valid && section === 'settings'}
      <WorkspaceSettings {farm} local={data.local} accountEmail={data.accountEmail} sessionContext={initialContext} {ready} {saving} {storageError}
        {canImportLegacy} {restoreCandidate} {restoreError}
        onSave={(currency, defaults) => persist({ ...farm, currency, defaults }, 'Saving settings', 'Settings saved.')}
        onBackup={() => download('imla-' + today + '.json', makeBackup(farm), 'application/json')}
        onExport={(id) => download('imla-' + (id || 'all-records') + '-' + today + '.csv',
          recordsCsv(farm.entries.filter((entry) => !id || entry.product === id), farm.entries, farm.currency), 'text/csv;charset=utf-8')}
        onInspectBackup={inspectBackup} onCancelRestore={() => restoreCandidate = null} onRestore={restoreBackup}
        onImportLegacy={importLegacyFarm} />
    {:else if valid}
      <section class="panel activity">
        <div class="panel-heading">
          <div><h2>{batchDetail ? 'Batch history' : section === 'overview' ? 'Recent activity' : batchList ? 'Batch records' : section === 'credit-sales' ? 'Credit sales records' : title === product?.name ? (section[0].toUpperCase() + section.slice(1)) + ' records' : title + ' records'}</h2><p>{recordCount} records</p></div>
          <div class="table-actions">
            {#if section === 'production'}<button class="quiet" onclick={() => openForm('batch')}><Plus size={16} /> Batch</button><button class="quiet" onclick={() => openForm('growth')}><Plus size={16} /> Growth check</button>{/if}
            <button class="quiet" disabled={!recordCount || salesLoading || !!salesError} onclick={exportRecords}><Download size={16} /> Export CSV</button>
          </div>
        </div>
        <div class="record-filters">
          <label class="filter search"><Search size={16} /><input type="search" maxlength="200" aria-label="Search records" placeholder="Search records" bind:value={recordQuery} oninput={() => tablePage = 0} /></label>
          {#if section === 'sales'}<label class="filter"><select aria-label="Filter by payment type" value={saleFilter} onchange={(event) => {
            saleFilter = event.currentTarget.value as typeof saleFilter;
            tablePage = 0;
          }}><option value="all">All sales</option><option value="cash">Cash Sales</option><option value="credit">Open credit sales</option></select><ChevronDown size={14} /></label>{/if}
          {#if !product && section !== 'financials'}<label class="filter"><select aria-label="Filter by product" bind:value={productFilter} onchange={() => { batchFilter = ''; tablePage = 0; }}><option value="">All products</option>{#each products as item}<option value={item.id}>{item.name}</option>{/each}</select><ChevronDown size={14} /></label>{/if}
          {#if !batchDetail && !batchList && batches.length}<label class="filter"><select aria-label="Filter by batch" bind:value={batchFilter} onchange={() => tablePage = 0}><option value="">All batches</option>{#each batches as batch}<option value={batch.id}>{batch.label}</option>{/each}</select><ChevronDown size={14} /></label>{/if}
          <button class="quiet mobile-sort" onclick={() => { sortDirection = sortDirection === 'newest' ? 'oldest' : 'newest'; tablePage = 0; }}>
            {sortDirection === 'newest' ? 'Newest first' : 'Oldest first'} <ChevronDown size={15} />
          </button>
        </div>
        {#if pagedSales && salesLoading}
          <div class="empty" role="status">Loading sales…</div>
        {:else if pagedSales && salesError}
          <div class="empty" role="alert"><p>{salesError}</p><button class="quiet" onclick={() => salesRefresh++}>Retry</button></div>
        {:else if visibleRows.length}
          <div class="table-scroll"><table>
            <thead><tr><th scope="col">Record</th><th scope="col">{batchList ? 'Production' : 'Type'}</th><th scope="col"><button class="sort" onclick={() => { sortDirection = sortDirection === 'newest' ? 'oldest' : 'newest'; tablePage = 0; }}>Date <ChevronDown size={13} class={sortDirection === 'oldest' ? 'flipped' : ''} /></button></th><th scope="col">{batchList ? 'Batch costs' : 'Amount / quantity'}</th><th scope="col"><span class="sr-only">Open record</span></th></tr></thead>
            <tbody>{#each visibleRows as entry (entry.id)}
              {@const type = kinds[entry.kind]}
              {@const batchSummary = batchList ? batchTotals(farm.entries.filter((item) => item.batch === entry.id)) : null}
              <tr><td><div class="record-name"><span class={'tile compact ' + type.color}><type.icon size={15} /></span><span><strong>{entry.label}</strong><small>{findProduct(entry.product).name}{recordDetail(entry) ? ' · ' + recordDetail(entry) : ''}</small></span></div></td>
              <td>{#if batchSummary}{formatNumber(batchSummary.quantity)} {findProduct(entry.product).unit}{:else}<span class={'type-tag ' + type.color}>{type.label}</span>{/if}</td>
              <td>{shortDate(tableDate(entry))} {tableDate(entry).slice(0,4)}</td><td class="value">{batchSummary ? formatMoney(batchSummary.cost) : rowValue(entry)}</td>
              <td>{#if entry.kind === 'batch'}<a class="icon-button" aria-label={'Open batch history for ' + entry.label} href={'/products/' + entry.product + '/batches/' + encodeURIComponent(entry.id)}><ChevronRight size={17} /></a>
              {:else}<button class="icon-button" aria-label={'Open ' + entry.label} onclick={() => openForm(entry.kind, entry)}><ChevronRight size={17} /></button>{/if}</td></tr>
            {/each}</tbody>
          </table></div>
          {#if recordCount > PAGE_SIZE}<div class="pagination"><span>{firstRecord + 1}–{firstRecord + visibleRows.length} of {recordCount}</span><button class="icon-button" aria-label="Previous page" disabled={firstRecord === 0} onclick={() => tablePage = firstRecord / PAGE_SIZE - 1}><ChevronLeft size={17} /></button><button class="icon-button" aria-label="Next page" disabled={firstRecord + PAGE_SIZE >= recordCount} onclick={() => tablePage = firstRecord / PAGE_SIZE + 1}><ChevronRight size={17} /></button></div>{/if}
        {:else}
          <div class="empty"><span class="tile sage"><ClipboardList size={21} /></span><strong>No records to show</strong><p>{batchDetail ? 'Record production or an expense to start this batch history.' : scoped.length ? 'Adjust your filters or add a record.' : 'Add your first record to start tracking farm activity.'}</p></div>
        {/if}
      </section>
    {:else}<a class="quiet home-link" href="/">Back to dashboard <ArrowRight size={17} /></a>{/if}
  </main>
</div>

<dialog bind:this={dialog} aria-labelledby="record-heading" oncancel={(event) => { if (saving) event.preventDefault(); }} onclose={() => form = null}>
  {#if form && selectedProduct}
    {@const savedSale = form.kind === 'sale' ? entryIndex.get(form.id) : undefined}
    <div class="dialog-head"><div><p class="eyebrow">{selectedProduct.name}</p><h2 id="record-heading">{recordingPayment ? 'Record payment' : (form.id ? 'Edit ' : 'Add ') + (form.kind === 'production' && form.product === 'mushrooms' ? 'harvest' : kinds[form.kind].label.toLowerCase())}</h2></div><button class="icon-button" disabled={saving} onclick={closeForm} aria-label="Close form"><X size={21} /></button></div>
    {#if recordingPayment && savedSale}
      <form onsubmit={recordPayment}>
        <p class="payment-copy">Record the full payment received for {savedSale.label}.</p>
        <div class="fields">
          <DatePicker label="Payment date" {today} required min={savedSale.date} max={today} bind:value={paymentDate} />
          {#if amount(savedSale) === 0}<label>Price per {savedSale.unit || 'unit'} ({farm.currency})<input type="number" min="0" step="0.01" bind:value={paymentRate} /></label>{/if}
        </div>
        <div class="form-total"><span>Payment received</span><strong>{formatMoney(amount({ ...savedSale, rate: amount(savedSale) > 0 ? savedSale.rate : paymentRate || 0 }))}</strong></div>
        {#if formError}<p class="alert" role="alert">{formError}</p>{/if}
        <div class="dialog-actions">
          <button type="button" class="quiet" disabled={saving} onclick={() => { recordingPayment = false; formError = ''; }}>Back to sale</button>
          <button class="primary" disabled={saving}>Confirm payment</button>
        </div>
      </form>
    {:else}
    <form onsubmit={submitEntry}>
      <div class="fields">
        <label>Product<select value={form.product} disabled={!!form.id || !!product || form.kind === 'offcuts' || form.kind === 'drying' || isNonSaleUse(form.kind)} onchange={(event) => {
          if (form) {
            form.product = event.currentTarget.value as ProductId;
            applyProductDefaults(form);
          }
        }}>{#each products as item}<option value={item.id}>{item.name}</option>{/each}</select></label>
        <DatePicker label={form.kind === 'batch' ? (form.product === 'covo' ? 'Planting date' : form.product === 'broilers' ? 'Hatch or arrival date' : 'Start date') : form.kind === 'production' && form.product === 'chicks' ? 'Hatch date' : 'Date'} {today} required max={today} bind:value={form.date} />
        <label class="wide">{form.kind === 'batch' ? 'Batch name' : form.kind === 'expense' ? 'Item or expense name' : 'Record name'}<input required maxlength="100" bind:value={form.label} placeholder={form.kind === 'batch' ? 'e.g. Oyster batch 03' : form.kind === 'expense' ? 'e.g. Mushroom spawn' : 'e.g. Farm gate order'} /></label>
        {#if form.kind !== 'batch' && form.kind !== 'sample' && (form.kind !== 'sale' || form.product !== 'mushrooms')}
          <label class="wide">Batch{requiresBatch ? '' : ' (optional)'}<select value={form.batch} onchange={(event) => { if (form) form.batch = event.currentTarget.value; }} required={requiresBatch}><option value="">{batchOptions.length ? 'Choose a batch' : 'No batches available'}</option>{#each batchOptions as batch}<option value={batch.id}>{batch.label}</option>{/each}</select></label>
          {#if requiresBatch && !batchOptions.length}<p class="wide muted">Create a batch under {selectedProduct.name} before adding this record.</p>{/if}
        {/if}
        {#if form.kind === 'sale'}
          <label>Payment type<select disabled={!!form.paidOn || savedSale?.paymentType === 'credit'} value={form.paymentType ?? 'cash'} onchange={(event) => {
            if (form) form.paymentType = event.currentTarget.value as PaymentType;
          }}><option value="cash">Cash</option><option value="credit">Credit</option></select></label>
          <label>Client type (optional)<select value={form.clientType ?? ''} onchange={(event) => {
            if (form) form.clientType = (event.currentTarget.value || undefined) as Entry['clientType'];
          }}><option value="">Unspecified</option><option value="corporate">Corporate</option><option value="individual">Individual</option></select></label>
          {#if form.product === 'mushrooms'}
            <label class="wide">Mushroom stock<select disabled={!!form.paidOn} value={form.dryingId ?? ''} onchange={(event) => {
              if (!form) return;
              const dryingId = event.currentTarget.value;
              if (dryingId && form.dryingId) { form.dryingId = dryingId; return; }
              applyProductDefaults(form);
              form.quantity = 1;
              form.dryingId = dryingId || undefined;
              if (dryingId) { form.unit = 'lot'; form.grams = 0; form.rate = 0; }
            }}><option value="">Fresh mushrooms</option>{#each dryingLots as lot}
              <option value={lot.id}>Dried &middot; {lot.label} &middot; {entryIndex.get(lot.batch)?.label ?? 'Mushroom batch'} &middot; {lot.date}</option>
            {/each}</select></label>
          {/if}
          {#if form.dryingId}
            <label>Dried weight sold (g)<input type="number" min="1" step="1" required readonly={!!form.paidOn} bind:value={form.grams} /></label>
            <label>Total sale price ({farm.currency})<input type="number" min="0" step="0.01" readonly={!!form.paidOn} bind:value={form.rate} /></label>
          {:else}
          <label>{form.product === 'mushrooms' ? 'Number of punnets' : 'Quantity sold'}<input type="number" min="1" step="1" required readonly={!!form.paidOn} bind:value={form.quantity} /></label>
          <label>Price per {form.unit || 'unit'} ({farm.currency})<input type="number" min="0" step="0.01" readonly={!!form.paidOn} bind:value={form.rate} /></label>
          {#if form.product === 'mushrooms'}<label>Punnet size (g)<input type="number" min="1" step="1" required readonly={!!form.paidOn} bind:value={form.grams} /></label>
          {:else}<label>Sale unit<input required maxlength="30" bind:value={form.unit} /></label>{/if}
          {/if}
        {:else if form.kind === 'expense'}
          <label class="wide">Expense category<select required={!form.id} value={form.expenseCategory ?? ''} onchange={(event) => {
            if (form) form.expenseCategory = (event.currentTarget.value || undefined) as Entry['expenseCategory'];
          }}>
            <option value="" disabled={!form.id}>{form.id ? 'Uncategorised' : 'Choose a category'}</option>
            {#each Object.entries(expenseCategories) as [category, name]}<option value={category}>{name}</option>{/each}
          </select></label>
          <label>Quantity<input type="number" min="0.001" step="0.001" required bind:value={form.quantity} /></label>
          <label>Unit cost ({farm.currency})<input type="number" min="0" step="0.01" required bind:value={form.rate} /></label>
        {:else if form.kind === 'home'}
          <label class="wide">Home intake weight (g)<input type="number" min="1" step="1" required bind:value={form.grams} /></label>
        {:else if isNonSaleUse(form.kind)}
          <label>Number of punnets<input type="number" min="1" step="1" required bind:value={form.quantity} /></label>
          <label>Punnet size (g)<input type="number" min="1" step="1" required bind:value={form.grams} /></label>
        {:else if form.kind === 'offcuts' || form.kind === 'drying'}
          <label>{form.kind === 'offcuts' ? 'Total offcuts (kg)' : 'Fresh weight before drying (kg)'}<input type="number" min="0.001" step="0.001" required bind:value={form.quantity} /></label>
          {#if form.kind === 'offcuts'}
            <label>Offcuts to drying (kg)<input type="number" min="0" max={form.quantity} step="0.001" bind:value={form.routedKg} /></label>
            <p class="wide muted">Home consumption from offcuts &middot; {formatWeight(Math.max(0, (form.quantity || 0) - (form.routedKg || 0)))}</p>
          {/if}
          {#if form.kind === 'drying' || form.routedKg}
            <label>Dried weight (kg)<input type="number" min="0.001" max={dryingInput(form)} step="0.001" bind:value={form.driedKg} /></label>
            <DatePicker label="Drying completed on" {today} min={form.date} max={today} required={form.driedKg !== undefined}
              bind:value={() => form?.driedOn ?? '', (day) => { if (form) form.driedOn = day || undefined; }} />
          {/if}
        {:else if form.kind === 'production' || form.kind === 'growth'}
          <label class="wide">{form.kind === 'growth' ? 'Average weight (kg)' : form.product === 'chicks' ? 'Chicks hatched' : form.product === 'broilers' ? 'Birds recorded' : 'Total harvest weight (kg)'}<input type="number" min={form.kind === 'growth' || selectedProduct.unit === 'kg' ? 0.001 : 1} step={form.kind === 'growth' || selectedProduct.unit === 'kg' ? 0.001 : 1} required bind:value={form.quantity} /></label>
        {:else if form.product === 'chicks'}
          <label>Breeding hens<input type="number" min="0" step="1" bind:value={form.hens} /></label>
          <label>Breeding cocks<input type="number" min="0" step="1" bind:value={form.cocks} /></label>
          <label>Eggs set<input type="number" min="0" step="1" bind:value={form.eggsSet} /></label>
        {:else if form.product === 'broilers'}
          <label>Starting bird count<input type="number" min="1" step="1" required bind:value={form.quantity} /></label>
        {/if}
        <label class="wide">Notes (optional)<textarea rows="2" maxlength="1000" bind:value={form.notes}></textarea></label>
      </div>
      {#if formError}<p class="alert" role="alert">{formError}</p>{/if}
      {#if form.kind === 'sale' || form.kind === 'expense'}<div class="form-total"><span>Total{form.grams ? ' · ' + formatNumber((form.quantity || 0) * form.grams / 1000) + ' kg' : ''}</span><strong>{formatMoney(amount({ ...form, quantity: form.quantity || 0, rate: form.rate || 0 }))}</strong></div>{/if}
      {#if isNonSaleUse(form.kind)}<div class="form-total"><span>Weight leaving stock</span><strong>{formatWeight((form.quantity || 0) * (form.grams || 0) / 1000)}</strong></div>{/if}
      {#if projectedStock !== null}<p class="stock-preview" class:stock-shortfall={projectedStock < 0}>{form.dryingId ? 'Dried stock in this batch after saving' : 'Fresh stock after saving'} <strong>{formatNumber(projectedStock)} kg</strong></p>{/if}
      {#if !form.dryingId && projectedStock !== null && projectedStock < 0}
        <p class="alert" role="status">Fresh stock will be negative. Check for unrecorded harvests.</p>
      {/if}
      {#if form.paidOn}<p class="payment-copy">Payment received {shortDate(form.paidOn)} {form.paidOn.slice(0, 4)}.</p>{/if}
      <div class="dialog-actions">
        {#if form.id}<button type="button" class="danger" disabled={saving} onclick={() =>
          confirmAction('Delete this record?', 'This removes the record from your farm totals and history.', 'Delete record', () => { void deleteEntry(); })}>Delete</button>{/if}
        {#if savedSale?.paymentType === 'credit'}<button type="button" class="quiet" disabled={saving} onclick={startPayment}>Record payment</button>{/if}
        <button type="button" class="quiet" disabled={saving} onclick={closeForm}>Cancel</button>
        <button class="primary" disabled={!ready || saving || (requiresBatch && !batchOptions.length)}>{saving ? 'Saving…' : 'Save record'}</button>
      </div>
    </form>
    {/if}
  {/if}
</dialog>

<dialog class="feedback-dialog" bind:this={feedbackDialog} aria-labelledby="feedback-title" aria-describedby="feedback-message"
  oncancel={(event) => { event.preventDefault(); if (!saving) feedback = null; }}>
  {#if feedback}
    <div aria-live="polite" aria-atomic="true">
      <h2 id="feedback-title">{feedback.title}</h2>
      <p id="feedback-message">{feedback.message}</p>
    </div>
    <div class="dialog-actions">
      {#if feedback.phase === 'progress'}
        <progress aria-label="Saving changes"></progress>
      {:else if feedback.phase === 'confirm'}
        <button class="quiet" onclick={() => { feedback = null; feedbackAction = undefined; }}>Cancel</button>
        <button class="primary" onclick={() => {
          const action = feedbackAction;
          feedbackAction = undefined;
          feedback = null;
          action?.();
        }}>{feedback.action}</button>
      {:else}
        <button class="primary" onclick={() => feedback = null}>Done</button>
      {/if}
    </div>
  {/if}
</dialog>

{#snippet metric(label: string, value: string, detail: string, Icon: typeof Wallet, color: string)}
  <section class="metric"><div class="metric-top"><span class={'tile ' + color}><Icon size={19} /></span></div><h2>{label}</h2><strong>{value}</strong><p>{detail}</p></section>
{/snippet}
