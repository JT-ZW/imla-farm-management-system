<script lang="ts">
  let { rows, labels, series, ceiling, format }: {
    rows: { key: string; label: string; values: number[] }[];
    labels: string[];
    series: number[];
    ceiling: number;
    format: (value: number) => string;
  } = $props();

  let activeKey = $state<string | null>(null);
  const timestamp = (key: string) => Date.parse(key + 'T00:00:00Z');
  let first = $derived(timestamp(rows[0].key));
  let span = $derived(timestamp(rows[rows.length - 1].key) - first);
  let points = $derived(rows.map((row) => ({
    ...row, x: span ? 5 + (timestamp(row.key) - first) / span * 90 : 50
  })));
  let active = $derived(points.find((point) => point.key === activeKey));
  let ticks = $derived([ceiling, ceiling * 0.75, ceiling * 0.5, ceiling * 0.25, 0]);
  const y = (value: number) => 100 - (value / ceiling) * 100;

  let dateLabels = $derived.by(() => {
    const result = [points[0]];
    const last = points[points.length - 1];
    for (const point of points.slice(1, -1)) {
      if (point.x - result[result.length - 1].x >= 22 && last.x - point.x >= 22) result.push(point);
    }
    if (last !== points[0]) result.push(last);
    return result;
  });
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex (The chart can scroll horizontally.) -->
<div class="line-scroll" role="region" aria-label="Financial line chart" tabindex="0">
  <div class="line-layout">
    <div class="amount-axis" aria-hidden="true">
      {#each ticks as tick}<span>{format(tick)}</span>{/each}
    </div>
    <div class="plot-column">
      <div class="line-plot">
        <div class="grid" aria-hidden="true">{#each ticks as _}<span></span>{/each}</div>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          {#each series as index (index)}
            <polyline class:expenses={index === 1} points={points.map((point) => point.x + ',' + y(point.values[index])).join(' ')}
              vector-effect="non-scaling-stroke" />
          {/each}
        </svg>

        {#if active}
          <div class="crosshair" style:left={active.x + '%'}></div>
          <div class="plot-tooltip" style:--point={active.x + '%'} aria-hidden="true">
            <strong>{active.label}</strong>
            {#each series as index (index)}
              <div><span class="swatch" class:expenses={index === 1}></span>{labels[index]} <b>{format(active.values[index])}</b></div>
            {/each}
          </div>
        {/if}

        {#each points as point, i (point.key)}
          {#each series as index (index)}
            <span class="marker" class:expenses={index === 1} class:active={activeKey === point.key}
              style:left={point.x + '%'} style:top={y(point.values[index]) + '%'}></span>
          {/each}
          {@const left = i === 0 ? 0 : (points[i - 1].x + point.x) / 2}
          {@const right = i === points.length - 1 ? 100 : (point.x + points[i + 1].x) / 2}
          <button type="button" class="period-hit" style:left={left + '%'} style:width={(right - left) + '%'}
            aria-label={point.label + ', ' + series.map((index) => labels[index] + ' ' + format(point.values[index])).join(', ')}
            onpointerenter={() => activeKey = point.key}
            onpointerleave={(event) => { if (document.activeElement !== event.currentTarget) activeKey = null; }}
            onfocus={() => activeKey = point.key}
            onblur={() => activeKey = null}
            onclick={() => activeKey = point.key}
            onkeydown={(event) => {
              if (event.key === 'Escape') activeKey = null;
              if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
              event.preventDefault();
              const buttons = event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('.period-hit');
              buttons?.[i + (event.key === 'ArrowLeft' ? -1 : 1)]?.focus();
            }}></button>
        {/each}
      </div>
      <div class="date-axis" aria-hidden="true">
        {#each dateLabels as point (point.key)}<span style:left={point.x + '%'} class:first={point === points[0] && points.length > 1}
          class:last={point === points[points.length - 1] && points.length > 1}>{point.label}</span>{/each}
      </div>
    </div>
  </div>
</div>

<style>
  .line-scroll { overflow-x: auto; padding: 18px 20px 13px; }
  .line-layout {
    --revenue: var(--brand-green-dark);
    --expenses: #a65a1c;
    display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 12px; min-width: 0;
  }
  .plot-column { min-width: 0; }
  .line-plot, .amount-axis { height: clamp(160px, 24vw, 244px); }
  .amount-axis {
    display: flex; flex-direction: column; justify-content: space-between; text-align: right;
    color: #52675b; font-size: 11px; font-variant-numeric: tabular-nums;
  }
  .amount-axis span { line-height: 0; }
  .line-plot { position: relative; }
  .grid, svg { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
  .grid { display: flex; flex-direction: column; justify-content: space-between; }
  .grid span { border-top: 1px solid #e5ebe4; }
  .grid span:last-child { border-color: #c2d1c5; }
  svg { overflow: visible; }
  polyline { fill: none; stroke: var(--revenue); stroke-width: 2.6px; stroke-linecap: round; stroke-linejoin: round; }
  polyline.expenses { stroke: var(--expenses); stroke-dasharray: 6 4; }
  .marker {
    position: absolute; width: 7px; height: 7px; transform: translate(-50%, -50%);
    border-radius: 50%; background: var(--revenue); box-shadow: 0 0 0 1.5px #fff; pointer-events: none;
  }
  .marker.expenses { background: var(--expenses); width: 6px; height: 6px; border-radius: 1px; transform: translate(-50%, -50%) rotate(45deg); }
  .marker.active { box-shadow: 0 0 0 2px #fff, 0 0 0 4px #cad9cb; z-index: 1; }
  .crosshair { position: absolute; inset-block: 0; border-left: 1px dashed #93a79a; pointer-events: none; }
  .period-hit { position: absolute; inset-block: -4px; padding: 0; background: none; border: 0; }
  .period-hit:focus-visible { outline-offset: -2px; border-radius: 4px; }
  .plot-tooltip {
    position: absolute; top: 8px; left: clamp(0px, calc(var(--point) - 76px), calc(100% - 154px)); z-index: 2;
    width: 154px; padding: 8px 10px; border: 1px solid #dbe5da; border-radius: 8px;
    background: #fff; box-shadow: 0 4px 14px #0027481c; font-size: 11px; pointer-events: none;
  }
  .plot-tooltip strong { display: block; margin-bottom: 4px; }
  .plot-tooltip div { display: flex; align-items: center; gap: 5px; }
  .plot-tooltip b { margin-left: auto; font-variant-numeric: tabular-nums; }
  .swatch { width: 7px; height: 7px; background: var(--revenue); border-radius: 50%; }
  .swatch.expenses { background: var(--expenses); border-radius: 1px; }
  .date-axis { position: relative; min-height: 38px; margin-top: 9px; color: #52675b; font-size: 10px; }
  .date-axis span { position: absolute; width: max-content; max-width: 22%; transform: translateX(-50%); text-align: center; }
  .date-axis .first { transform: none; text-align: left; }
  .date-axis .last { transform: translateX(-100%); text-align: right; }
  @media (max-width: 600px) {
    .line-scroll { padding-inline: 12px; }
    .line-layout { gap: 8px; }
    .date-axis span:not(.first):not(.last):not(:only-child) { display: none; }
  }
</style>
