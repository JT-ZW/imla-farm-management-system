<script lang="ts">
  import { Carrot, Database, Download, Egg, Feather, KeyRound, LockKeyhole, LogOut, Settings, ShieldCheck, Sprout, Upload, Wallet } from 'lucide-svelte';
  import { products } from './farm';
  import type { Defaults, Farm, ProductId } from './farm';

  let {
    farm, local, accountEmail, sessionContext, ready, saving, storageError, canImportLegacy, restoreCandidate, restoreError,
    onSave, onBackup, onExport, onInspectBackup, onCancelRestore, onRestore, onImportLegacy
  }: {
    farm: Farm; local: boolean; accountEmail: string | null; sessionContext: string | null; ready: boolean; saving: boolean; storageError: string;
    canImportLegacy: boolean; restoreCandidate: Farm | null; restoreError: string;
    onSave: (currency: string, defaults: Farm['defaults']) => Promise<boolean>;
    onBackup: () => void; onExport: (product: ProductId | '') => void;
    onInspectBackup: (event: Event) => void; onCancelRestore: () => void; onRestore: () => void; onImportLegacy: () => void;
  } = $props();

  const icons = { mushrooms: Sprout, covo: Carrot, chicks: Egg, broilers: Feather };
  const currencies = [
    { code: 'USD', label: 'US dollar' },
    { code: 'ZWG', label: 'Zimbabwe Gold' },
    { code: 'ZAR', label: 'South African rand' }
  ];
  const sections = [
    { id: 'farm-preferences', name: 'Farm preferences', icon: Settings },
    { id: 'sale-defaults', name: 'Sale defaults', icon: Wallet },
    { id: 'account', name: 'Account', icon: ShieldCheck },
    { id: 'backup', name: 'Backup and export', icon: Database }
  ];
  const draftFor = (current: Farm) => Object.fromEntries(products.map((item) => [item.id, {
    price: current.defaults[item.id]?.price ?? 0,
    grams: current.defaults[item.id]?.grams ?? 200,
    unit: current.defaults[item.id]?.unit ?? item.saleUnit
  }])) as Record<ProductId, Defaults>;

  let currency = $state('USD');
  let drafts = $state(draftFor({ entries: [], defaults: {}, currency: 'USD' }));
  let exportProduct = $state<ProductId | ''>('');
  let fieldError = $state('');
  let currencyLocked = $derived(farm.entries.some((entry) => entry.kind === 'sale' || entry.kind === 'expense'));
  let baseDefaults = $derived(draftFor(farm));
  let dirty = $derived(currency !== farm.currency || products.some(({ id }) =>
    drafts[id].price !== baseDefaults[id].price || drafts[id].grams !== baseDefaults[id].grams || drafts[id].unit !== baseDefaults[id].unit));
  let exportCount = $derived(farm.entries.filter((entry) => !exportProduct || entry.product === exportProduct).length);

  function resetDraft() {
    currency = farm.currency;
    drafts = draftFor(farm);
    fieldError = '';
  }

  $effect(() => {
    if (ready) resetDraft();
  });

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (!ready || !dirty || saving) return;
    fieldError = '';
    const defaults = { ...farm.defaults };
    for (const { id, name } of products) {
      const draft = drafts[id];
      const unit = draft.unit.trim();
      if (!unit || !Number.isFinite(draft.price) || draft.price < 0 ||
        !Number.isInteger(draft.grams) || draft.grams < 1) {
        fieldError = 'Check the sale price, unit, and pack size for ' + name + '.';
        return;
      }
      const original = baseDefaults[id];
      if (draft.price !== original.price || draft.grams !== original.grams || unit !== original.unit) {
        defaults[id] = { ...draft, unit };
      }
    }
    if (await onSave(currencyLocked ? farm.currency : currency, defaults)) resetDraft();
  }
</script>

<div class="settings-workspace">
  <nav class="settings-nav" aria-label="Settings sections">
    {#each sections as section}
      <a href={'#' + section.id}><section.icon size={17} /><span>{section.name}</span></a>
    {/each}
  </nav>

  <div class="settings-content">
    <form class="configuration" onsubmit={submit}>
      <section class="panel settings-card" id="farm-preferences" aria-labelledby="farm-preferences-title">
        <div class="settings-heading"><span class="tile sage"><Settings size={19} /></span><div>
          <h2 id="farm-preferences-title">Farm preferences</h2><p>Choose the currency used for sales, expenses, and reports.</p>
        </div></div>
        <div class="fields currency-fields">
          <label>Farm currency<select value={currency} onchange={(event) => currency = event.currentTarget.value} disabled={!ready || currencyLocked || saving} aria-describedby={currencyLocked ? 'currency-lock' : undefined}>
            {#each currencies as item}<option value={item.code}>{item.code} · {item.label}</option>{/each}
          </select></label>
        </div>
        {#if currencyLocked}<p class="settings-note" id="currency-lock"><LockKeyhole size={15} /> Currency is locked once sales or expenses are recorded.</p>{/if}
      </section>

      <section class="panel settings-card" id="sale-defaults" aria-labelledby="sale-defaults-title">
        <div class="settings-heading"><span class="tile lime"><Wallet size={19} /></span><div>
          <h2 id="sale-defaults-title">Sale defaults</h2><p>Set the starting price and unit for each product. You can override them on a new sale.</p>
        </div></div>
        <div class="product-settings">
          {#each products as item (item.id)}
            {@const Icon = icons[item.id]}
            <fieldset class="product-setting">
              <legend><span class={'nav-product ' + item.color}><Icon size={15} /></span>{item.name}</legend>
              <div class="fields">
                <label>Default price ({currency})<input type="number" min="0" step="0.01" required bind:value={drafts[item.id].price} disabled={!ready || saving} /></label>
                {#if item.id === 'mushrooms'}
                  <label>Punnet size (g)<input type="number" min="1" step="1" required bind:value={drafts[item.id].grams} disabled={!ready || saving} /></label>
                {:else}
                  <label>Sale unit<input required maxlength="30" bind:value={drafts[item.id].unit} disabled={!ready || saving} /></label>
                {/if}
              </div>
            </fieldset>
          {/each}
        </div>
        {#if fieldError}<p class="alert" role="alert">{fieldError}</p>{/if}
        <div class="settings-footer">
          <p aria-live="polite">{dirty ? 'Unsaved changes' : 'All settings saved'}</p>
          <div class="table-actions">
            <button type="button" class="quiet" disabled={!ready || !dirty || saving} onclick={resetDraft}>Discard changes</button>
            <button class="primary" disabled={!ready || !dirty || saving || !!storageError}>{saving ? 'Saving…' : 'Save settings'}</button>
          </div>
        </div>
      </section>
    </form>

    <section class="panel settings-card" id="account" aria-labelledby="account-title">
      <div class="settings-heading"><span class="tile sage"><ShieldCheck size={19} /></span><div>
        <h2 id="account-title">Account</h2><p>{local ? 'This workspace is stored in this browser.' : 'Manage access to your Imla workspace.'}</p>
      </div></div>
      <dl class="account-info">
        {#if !local && accountEmail}<div><dt>Signed in as</dt><dd>{accountEmail}</dd></div>{/if}
        <div><dt>Workspace storage</dt><dd>{local ? 'Local browser' : 'Supabase'}</dd></div>
      </dl>
      {#if !local}
        <div class="table-actions account-actions">
          <a class="quiet" href="/auth/reset-password"><KeyRound size={16} /> Change password</a>
          <form method="POST" action="/auth/sign-out"><input type="hidden" name="sessionContext" value={sessionContext ?? ''} /><button class="quiet" type="submit"><LogOut size={16} /> Sign out</button></form>
        </div>
      {/if}
    </section>

    <section class="panel settings-card" id="backup" aria-labelledby="backup-title">
      <div class="settings-heading"><span class="tile amber"><Database size={19} /></span><div>
        <h2 id="backup-title">Backup and export</h2><p>Keep a copy of your farm data or export records for a spreadsheet.</p>
      </div></div>
      <div class="data-actions">
        <div class="data-row"><div><h3>Full workspace backup</h3><p>{farm.entries.length} records, including batch links and settings.</p></div>
          <button class="quiet" disabled={!ready || !!storageError} onclick={onBackup}><Download size={16} /> Download JSON</button>
        </div>
        <div class="data-row"><div><h3>CSV export</h3><p>{exportCount} {exportCount === 1 ? 'record' : 'records'} available for the selected product.</p></div>
          <div class="table-actions"><label class="filter"><select aria-label="Product to export" value={exportProduct} onchange={(event) => exportProduct = event.currentTarget.value as ProductId | ''}>
            <option value="">All products</option>{#each products as item}<option value={item.id}>{item.name}</option>{/each}
          </select></label><button class="quiet" disabled={!ready || !exportCount} onclick={() => onExport(exportProduct)}><Download size={16} /> Export CSV</button></div>
        </div>
        <div class="data-row"><div><h3>Restore a backup</h3><p>Review a backup file before replacing this workspace.</p></div>
          <label class="quiet upload-button"><Upload size={16} /> Choose backup<input type="file" accept=".json,application/json" aria-label="Choose Imla backup file" onchange={onInspectBackup} disabled={!ready || !!storageError || saving} /></label>
        </div>
        {#if restoreError}<p class="alert" role="alert">{restoreError}</p>{/if}
        {#if restoreCandidate}
          <div class="restore-review">
            <h3>Review backup</h3>
            <p>Replace the current {farm.entries.length} records and settings with {restoreCandidate.entries.length} records and settings from this {restoreCandidate.currency} backup.</p>
            <button class="quiet" onclick={onCancelRestore} disabled={saving}>Cancel</button>
            <button class="danger" disabled={saving} onclick={onRestore}>Replace with backup</button>
          </div>
        {/if}
        {#if canImportLegacy}
          <div class="data-row"><div><h3>Previous browser workspace</h3><p>Copy earlier local records into this empty account workspace.</p></div>
            <button class="quiet" disabled={saving} onclick={onImportLegacy}>Copy previous records</button>
          </div>
        {/if}
      </div>
    </section>
  </div>
</div>

<style>
  .settings-workspace { display: grid; grid-template-columns: minmax(150px, 190px) minmax(0, 900px); align-items: start; gap: clamp(16px, 2.5vw, 35px); }
  .settings-nav { position: sticky; top: 20px; display: grid; gap: 4px; }
  .settings-nav a { display: flex; align-items: center; gap: 9px; color: var(--brand-navy); font-size: 13px; font-weight: 700; border-radius: 8px; padding: 11px 10px; }
  .settings-nav a:hover, .settings-nav a:focus-visible { background: #e9f0e7; }
  .settings-content, .configuration { display: grid; gap: 16px; min-width: 0; }
  .settings-card { padding: clamp(15px, 2.5vw, 25px); scroll-margin-top: 18px; }
  .settings-heading { display: flex; align-items: flex-start; gap: 12px; margin-bottom: 17px; }
  .settings-heading h2 { font-size: 18px; font-weight: 700; }
  .settings-heading p, .data-row p { margin: 4px 0 0; color: var(--muted); font-size: 13px; line-height: 1.45; }
  .currency-fields { grid-template-columns: minmax(0, 285px); }
  .settings-note { display: flex; align-items: center; gap: 7px; margin-top: 9px; font-size: 12px; color: var(--muted); }
  .product-settings { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 13px; }
  .product-setting { border: 1px solid var(--line); min-width: 0; margin: 0; padding: 10px 12px 13px; border-radius: 9px; }
  .product-setting legend { display: inline-flex; align-items: center; gap: 7px; padding: 0 5px; font-size: 13px; font-weight: 700; color: var(--brand-navy); }
  .settings-footer { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px; border-top: 1px solid var(--line); margin-top: 17px; padding-top: 13px; }
  .settings-footer p, .account-info dt { color: var(--muted); font-size: 12px; font-weight: 700; }
  .account-info { display: flex; gap: 12px 34px; flex-wrap: wrap; margin: 0; }
  .account-info dd { margin: 4px 0 0; font-size: 14px; font-weight: 700; overflow-wrap: anywhere; }
  .account-actions { margin-top: 16px; }
  .data-row { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px 18px; padding: 13px 0; border-top: 1px solid var(--line); }
  h3 { margin: 0; font-size: 14px; }
  .restore-review h3 { margin-bottom: 5px; }
  .upload-button { position: relative; cursor: pointer; }
  .upload-button:focus-within { outline: 2px solid var(--brand-focus); outline-offset: 3px; }
  .upload-button:has(input:disabled) { opacity: .5; cursor: default; }
  .upload-button input { opacity: 0; position: absolute; inset: 0; width: 100%; cursor: inherit; }
  @media (max-width: 850px) {
    .settings-workspace { grid-template-columns: minmax(0, 1fr); }
    .settings-nav { position: static; display: flex; flex-wrap: wrap; }
    .settings-nav a { padding: 7px 8px; }
  }
  @media (max-width: 600px) {
    .product-settings { grid-template-columns: minmax(0, 1fr); }
  }
</style>
