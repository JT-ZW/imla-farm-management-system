<script lang="ts">
  import { amountCents, expenseCategories } from './farm';
  import type { Entry } from './farm';

  let { entries, formatMoney }: { entries: Entry[]; formatMoney: (value: number) => string } = $props();

  let totals = $derived.by(() => {
    const sums = { operational: 0, capital: 0, uncategorised: 0 };
    for (const entry of entries) {
      sums[entry.expenseCategory ?? 'uncategorised'] += amountCents(entry);
    }
    return sums;
  });
  let categorised = $derived(totals.operational + totals.capital);
  let operationalShare = $derived(categorised ? totals.operational / categorised : 0);
  let percent = new Intl.NumberFormat('en-GB', { style: 'percent', maximumFractionDigits: 1 });
</script>

<section class="panel expense-overview" aria-label="Expense overview">
  <h2>Expense overview</h2>
  {#if categorised || totals.uncategorised}
    <div class="split">
      {#if categorised}
        <div class="pie" aria-hidden="true" style:--operational-share={(operationalShare * 100) + '%'}></div>
      {/if}
      <div class="breakdown">
        <p class="basis">Share of categorised spending</p>
        <dl>
          {#each ['operational', 'capital'] as category}
            {@const key = category as keyof typeof expenseCategories}
            <div class="category">
              <dt><span class="swatch" class:capital={key === 'capital'}></span>{expenseCategories[key]}</dt>
              <dd>{formatMoney(totals[key] / 100)}</dd>
              <dd class="share">{categorised ? percent.format(totals[key] / categorised) : '0%'}</dd>
            </div>
          {/each}
        </dl>
        {#if totals.uncategorised}
          <p class="uncategorised"><span>Uncategorised</span><strong>{formatMoney(totals.uncategorised / 100)}</strong></p>
        {/if}
      </div>
    </div>
  {:else}
    <p class="basis">No spending matches the selected filters.</p>
  {/if}
</section>

<style>
  .expense-overview {
    --operational: var(--green);
    --capital: #a65a1c;
    width: min(100%, 550px);
    margin-bottom: 18px;
    padding: 16px 18px;
  }
  h2 { margin: 0 0 11px; font-size: 17px; }
  .split { display: flex; align-items: center; gap: clamp(14px, 3vw, 28px); }
  .pie {
    width: clamp(88px, 15vw, 118px); aspect-ratio: 1; flex-shrink: 0;
    border-radius: 50%; background: conic-gradient(var(--operational) var(--operational-share), var(--capital) 0);
  }
  .breakdown { flex: 1; min-width: 0; }
  .basis { margin: 0 0 6px; color: var(--muted); font-size: 12px; }
  dl, dd { margin: 0; }
  .category { display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(34px, auto); gap: 10px; align-items: baseline; padding: 5px 0; font-size: 13px; }
  dt { display: flex; align-items: center; gap: 7px; }
  dd { text-align: right; font-weight: 700; font-variant-numeric: tabular-nums; }
  .share { color: var(--muted); font-size: 12px; font-weight: 600; }
  .swatch { width: 9px; height: 9px; flex-shrink: 0; border-radius: 2px; background: var(--operational); }
  .swatch.capital { background: var(--capital); }
  .uncategorised {
    display: flex; justify-content: space-between; gap: 8px; border-top: 1px solid var(--line);
    margin: 6px 0 0; padding-top: 7px; color: var(--muted); font-size: 12px;
  }
  @media (max-width: 450px) {
    .category { grid-template-columns: minmax(0, 1fr) auto; gap: 3px 7px; }
    .share { grid-column: 2; }
    .split { gap: 14px; }
  }
</style>
