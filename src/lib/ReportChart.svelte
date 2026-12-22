<script lang="ts">
  import { ChevronLeft, ChevronRight } from 'lucide-svelte';
  import FinancialLinePlot from './FinancialLinePlot.svelte';
  import { intervals, PAGE_SIZE } from './farm-reports';
  import type { Interval } from './farm-reports';

  let { title, description, rows, labels, interval = $bindable(), format, stacked = false, showTable = false, lines = false }:
    { title: string; description: string; rows: { key: string; label: string; values: number[] }[];
      labels: string[]; interval: Interval; format: (value: number) => string; stacked?: boolean; showTable?: boolean; lines?: boolean } = $props();
  const views = ['Both', 'Revenue', 'Expenses'] as const;
  let view = $state<typeof views[number]>('Both');
  let series = $derived(view === 'Both' ? [0, 1] : [view === 'Revenue' ? 0 : 1]);
  let lineCeiling = $derived.by(() => {
    const peak = rows.reduce((max, row) => Math.max(max, ...series.map((index) => row.values[index])), 0);
    if (peak <= 0) return 1;
    const magnitude = 10 ** Math.floor(Math.log10(peak / 4));
    const unit = [1, 2, 2.5, 5, 10].find((step) => step * magnitude * 4 >= peak) ?? 10;
    return unit * magnitude * 4;
  });
  let offset = $state(0);
  let lastPage = $derived(Math.max(0, Math.ceil(rows.length / PAGE_SIZE) - 1));
  let activePage = $derived(lastPage - Math.min(lastPage, offset));
  let start = $derived(activePage * PAGE_SIZE);
  let visible = $derived(rows.slice(start, start + PAGE_SIZE));
  let newestFirst = $derived(showTable ? visible.toReversed() : []);
  let maximum = $derived(rows.reduce((max, row) => Math.max(max,
    stacked ? Math.max(row.values[0], row.values.slice(1).reduce((a, b) => a + b, 0)) : Math.max(...row.values)), 0));
  let scale = $derived(maximum || 1);
  let axis = $derived([scale, scale / 2, 0]);
</script>

<section class="panel report" aria-label={title}>
  <div class="panel-heading">
    <div><h2>{title}</h2><p>{description}</p></div>
    <div class="report-controls">
    {#if lines}
      <div class="view-toggle" role="group" aria-label="Financial series">
        {#each views as option}
          <button type="button" aria-pressed={view === option} onclick={() => view = option}>{option}</button>
        {/each}
      </div>
    {/if}
    <label class="filter"><span class="sr-only">Group {title.toLowerCase()} by</span>
      <select value={interval} onchange={(event) => { interval = event.currentTarget.value as Interval; offset = 0; }}>{#each intervals as item}<option>{item}</option>{/each}</select>
    </label>
    </div>
  </div>
  {#if visible.length}
    {#if lines}
      <ul class="legend line-legend" aria-label="Chart legend">
        {#each series as index (index)}<li><i class:expense-line={index === 1}></i>{labels[index]}</li>{/each}
      </ul>
      <FinancialLinePlot rows={visible} {labels} {series} ceiling={lineCeiling} {format} />
    {:else}
    <ul class="legend" aria-label="Chart legend">
      {#each labels as label, index}<li><i class={'series-' + index}></i>{label}</li>{/each}
    </ul>
    <!-- svelte-ignore a11y_no_noninteractive_tabindex (Keyboard users need to scroll the chart.) -->
    <div class="report-scroll" role="region" aria-label={title + ' chart'} tabindex="0">
      <div class="report-plot" style:min-width={(visible.length * 78 + 50) + 'px'}>
        <div class="report-axis" aria-hidden="true">{#each axis as value}<span>{format(value)}</span>{/each}</div>
        {#each visible as row (row.key)}
          <div class="report-column">
            <div class="bars" role="img" aria-label={row.label + ' · ' + labels.map((label, i) => label + ' ' + format(row.values[i])).join(', ')}
              title={labels.map((label, i) => label + ' ' + format(row.values[i])).join(' · ')}>
              {#if stacked}
                <span class="series-0" style:height={(row.values[0] / scale * 100) + '%'}></span>
                <div class="stack">
                  {#each row.values.slice(1) as value, index}<span class={'series-' + (index + 1)} style:height={(value / scale * 100) + '%'}></span>{/each}
                </div>
              {:else}
                {#each row.values as value, index}<span class={'series-' + index} class:zero-marker={labels.length === 1 && value === 0} style:height={(value / scale * 100) + '%'}></span>{/each}
              {/if}
            </div>
            <span class="period-label">{row.label}</span>
            {#if labels.length === 1}<strong class="period-total">{format(row.values[0])}</strong>{/if}
          </div>
        {/each}
      </div>
    </div>
    {/if}
    {#if showTable}
      <!-- svelte-ignore a11y_no_noninteractive_tabindex (Keyboard users need to scroll the report table.) -->
      <div class="table-scroll" role="region" aria-label={title + ' table'} tabindex="0"><table><caption class="sr-only">{title} totals</caption><thead><tr><th scope="col" aria-sort="descending">Period</th>
        {#each labels as label}<th scope="col">{label}</th>{/each}</tr></thead>
        <tbody>{#each newestFirst as row (row.key)}<tr><th scope="row">{row.label}</th>
          {#each row.values as value}<td>{format(value)}</td>{/each}</tr>{/each}</tbody>
      </table></div>
    {/if}
    {#if rows.length > PAGE_SIZE}
      <div class="pagination">
        <span>{start + 1}–{start + visible.length} of {rows.length} periods</span>
        <button class="icon-button" aria-label="Earlier periods" disabled={activePage === 0} onclick={() => offset = lastPage - activePage + 1}><ChevronLeft size={17} /></button>
        <button class="icon-button" aria-label="Later periods" disabled={activePage === lastPage} onclick={() => offset = lastPage - activePage - 1}><ChevronRight size={17} /></button>
      </div>
    {/if}
  {:else}
    <p class="report-empty">No activity in this date range.</p>
  {/if}
</section>

<style>
  .report-controls { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
  .view-toggle { display: flex; gap: 2px; padding: 3px; border: 1px solid #dce7db; border-radius: 8px; background: #f4f7f2; }
  .view-toggle button { border: 0; background: transparent; color: #495e50; border-radius: 5px; min-height: 34px; padding: 5px 9px; font-size: 12px; font-weight: 700; }
  .view-toggle button[aria-pressed="true"] { background: var(--brand-green-dark); color: #fff; }
  .view-toggle button:hover:not([aria-pressed="true"]) { background: #e4eee2; }
  .line-legend i { width: 19px; height: 0; border: 0; border-top: 3px solid var(--brand-green-dark); border-radius: 0; }
  .line-legend i.expense-line { border-top: 3px dashed #a65a1c; }
  .report { margin-bottom: 18px; overflow: hidden; }
  .panel-heading { padding: 16px 18px 0; flex-wrap: wrap; }
  .legend { display: flex; flex-wrap: wrap; gap: 8px 16px; list-style: none; margin: 14px 18px 9px; padding: 0; font-size: 12px; color: #415348; }
  .legend li { display: inline-flex; align-items: center; gap: 5px; }
  .legend i { width: 10px; height: 10px; border-radius: 2px; }
  .series-0 { background: var(--brand-green-dark); }
  .series-1 { background: #ba7d36; }
  .series-2 { background: #729550; }
  .series-3 { background: #62658f; }
  .series-4 { background: #a25756; }
  .report-scroll { overflow-x: auto; padding: 3px 18px 12px; }
  .report-plot { display: flex; gap: 6px; min-height: 156px; }
  .report-axis { height: 122px; display: flex; flex-direction: column; justify-content: space-between; font-size: 10px; color: #54635a; white-space: nowrap; }
  .report-column { flex: 1; min-width: 60px; }
  .bars { height: 122px; display: flex; align-items: end; justify-content: center; gap: 4px; border-top: 1px solid #e3e8e0; border-bottom: 1px solid #c9d5cc; background: linear-gradient(transparent calc(50% - .5px), #e3e8e0 50%, transparent calc(50% + .5px)); }
  .bars > span, .stack { width: min(34%, 27px); border-radius: 3px 3px 0 0; }
  .bars > .zero-marker { min-height: 3px; }
  .stack { height: 100%; display: flex; flex-direction: column-reverse; overflow: hidden; }
  .stack span { display: block; }
  .period-label { display: block; text-align: center; margin-top: 5px; font-size: 10px; color: #54635a; }
  .period-total { display: block; margin-top: 2px; text-align: center; font-size: 11px; color: #243c32; overflow-wrap: anywhere; }
  .report-empty { padding: 20px 18px; font-size: 13px; color: #54635a; }
  table th[scope=row] { background: white; }
</style>
