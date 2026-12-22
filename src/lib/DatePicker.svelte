<script lang="ts">
  import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-svelte';
  import { tick, untrack } from 'svelte';
  import { isDate } from './farm-files';

  let { label, value = $bindable(), today, min, max, required = false, onchange, compact = false }: {
    label: string;
    value: string;
    today: string;
    min?: string;
    max?: string;
    required?: boolean;
    onchange?: () => void;
    compact?: boolean;
  } = $props();

  const id = $props.id();
  const months = Array.from({ length: 12 }, (_, month) =>
    new Intl.DateTimeFormat('en-GB', { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2000, month, 1))));
  const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const fullDate = new Intl.DateTimeFormat('en-GB', { dateStyle: 'full', timeZone: 'UTC' });
  const date = (day: string) => new Date(day + 'T00:00:00Z');
  const key = (day: Date) => day.toISOString().slice(0, 10);
  const shifted = (day: string, days: number) => {
    const next = date(day);
    next.setUTCDate(next.getUTCDate() + days);
    return key(next);
  };

  let input: HTMLInputElement;
  let trigger: HTMLButtonElement;
  let field: HTMLDivElement;
  let calendar: HTMLDivElement;
  let open = $state(false);
  let draft = $state(untrack(() => value ?? ''));
  let cursor = $state(untrack(() => isDate(value) ? value : today));
  let month = $derived(cursor.slice(0, 7));
  let year = $derived(Number(cursor.slice(0, 4)));
  let monthIndex = $derived(Number(cursor.slice(5, 7)) - 1);
  let years = $derived.by(() => {
    const firstYear = Number(min?.slice(0, 4) ?? Math.min(1900, year));
    const lastYear = Number(max?.slice(0, 4) ?? Math.max(year, Number(today.slice(0, 4)) + 10));
    return Array.from({ length: Math.max(0, lastYear - firstYear + 1) }, (_, index) => firstYear + index);
  });
  let days = $derived.by(() => {
    const first = month + '-01';
    const offset = (date(first).getUTCDay() + 6) % 7;
    return Array.from({ length: 42 }, (_, index) => shifted(first, index - offset));
  });
  let error = $derived(draft && !isDate(draft) ? 'Enter a date as YYYY-MM-DD.' :
    draft && !allowed(draft) ? 'Choose a date within the allowed range.' : '');
  let touched = $state(false);

  $effect(() => { draft = value ?? ''; });
  $effect(() => { input?.setCustomValidity(error); });
  $effect(() => {
    if (!open) return;
    document.addEventListener('scroll', position, true);
    window.addEventListener('resize', position);
    return () => {
      document.removeEventListener('scroll', position, true);
      window.removeEventListener('resize', position);
    };
  });

  function allowed(day: string) {
    return (!min || day >= min) && (!max || day <= max);
  }

  function bounded(day: string) {
    if (min && day < min) return min;
    if (max && day > max) return max;
    return day;
  }

  function position() {
    if (!calendar?.matches(':popover-open')) return;
    const anchor = field.getBoundingClientRect();
    const gap = 7;
    const edge = 10;
    const viewportHeight = document.documentElement.clientHeight;
    const below = viewportHeight - anchor.bottom - gap - edge;
    const above = anchor.top - gap - edge;
    const flip = below < calendar.scrollHeight && above > below;
    calendar.style.maxHeight = Math.max(0, flip ? above : below) + 'px';
    const panel = calendar.getBoundingClientRect();
    calendar.style.left = Math.max(edge, Math.min(anchor.left, document.documentElement.clientWidth - panel.width - edge)) + 'px';
    calendar.style.top = (flip ? anchor.top - gap - panel.height : anchor.bottom + gap) + 'px';
  }

  async function focusDay() {
    await tick();
    calendar.querySelector<HTMLButtonElement>('[data-active]')?.focus({ preventScroll: true });
  }

  function showCalendar() {
    if (calendar.matches(':popover-open')) {
      calendar.hidePopover();
      return;
    }
    cursor = bounded(isDate(draft) ? draft : today);
    calendar.showPopover();
    position();
    void focusDay();
  }

  function setDate(day: string) {
    draft = day;
    value = day;
    input.setCustomValidity('');
    onchange?.();
  }

  function choose(day: string) {
    if (day && !allowed(day)) return;
    setDate(day);
    calendar.hidePopover();
    trigger.focus();
  }

  function typeDate(event: Event) {
    draft = (event.currentTarget as HTMLInputElement).value;
    if (!draft || (isDate(draft) && allowed(draft))) setDate(draft);
  }

  function monthTarget(offset: number) {
    const target = date(month + '-01');
    target.setUTCMonth(target.getUTCMonth() + offset);
    return target;
  }

  function canMove(offset: number) {
    const start = key(monthTarget(offset));
    const end = shifted(key(monthTarget(offset + 1)), -1);
    return (!min || end >= min) && (!max || start <= max);
  }

  function moveMonth(target: Date) {
    const end = new Date(target);
    end.setUTCMonth(end.getUTCMonth() + 1, 0);
    target.setUTCDate(Math.min(Number(cursor.slice(8)), end.getUTCDate()));
    cursor = bounded(key(target));
  }

  function dayKeys(event: KeyboardEvent, day: string) {
    const offset = (date(day).getUTCDay() + 6) % 7;
    const offsets: Record<string, number> = {
      ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7, Home: -offset, End: 6 - offset
    };
    if (event.key in offsets) {
      cursor = bounded(shifted(day, offsets[event.key]));
    } else if (event.key === 'PageUp' || event.key === 'PageDown') {
      const direction = event.key === 'PageUp' ? -1 : 1;
      moveMonth(monthTarget(direction * (event.shiftKey ? 12 : 1)));
    } else return;
    event.preventDefault();
    void focusDay();
  }
</script>

<div class="date-picker" class:compact>
  <label for={id}>{label}</label>
  <div class="date-field" bind:this={field}>
    <input {id} type="text" autocomplete="off" placeholder="YYYY-MM-DD" {required}
      bind:this={input} value={draft} oninput={typeDate} onblur={() => touched = true}
      aria-invalid={touched && !!error} aria-describedby={touched && error ? id + '-error' : undefined}
      onkeydown={(event) => {
        if (event.altKey && event.key === 'ArrowDown') {
          event.preventDefault();
          showCalendar();
        }
      }} />
    <button type="button" class="calendar-trigger" bind:this={trigger} onclick={showCalendar}
      aria-label={'Open calendar for ' + label} aria-haspopup="dialog" aria-expanded={open} aria-controls={id + '-calendar'}>
      <CalendarDays size={17} />
    </button>
  </div>
  {#if touched && error}<small class="date-error" id={id + '-error'}>{error}</small>{/if}
</div>

<div popover="auto" class="calendar" id={id + '-calendar'} role="dialog" aria-label={'Calendar for ' + label}
  bind:this={calendar} ontoggle={(event) => open = event.newState === 'open'}>
  <div class="calendar-heading">
    <button type="button" class="step" aria-label="Previous month" disabled={!canMove(-1)}
      onclick={() => moveMonth(monthTarget(-1))}><ChevronLeft size={17} /></button>
    <div class="period">
      <select aria-label="Month" value={monthIndex} onchange={(event) => {
        moveMonth(monthTarget(Number(event.currentTarget.value) - monthIndex));
      }}>
        {#each months as name, index}
          <option value={index} disabled={!canMove(index - monthIndex)}>{name}</option>
        {/each}
      </select>
      <select aria-label="Year" value={year} onchange={(event) => {
        moveMonth(monthTarget((Number(event.currentTarget.value) - year) * 12));
      }}>
        {#each years as option}<option value={option}>{option}</option>{/each}
      </select>
    </div>
    <button type="button" class="step" aria-label="Next month" disabled={!canMove(1)}
      onclick={() => moveMonth(monthTarget(1))}><ChevronRight size={17} /></button>
  </div>

  <div role="group" aria-label={months[monthIndex] + ' ' + year} class="day-grid">
    {#each weekdays as weekday}<span class="weekday" aria-hidden="true">{weekday}</span>{/each}
    {#each days as day (day)}
      <button type="button" class="day" class:outside={!day.startsWith(month)}
        class:today={day === today} aria-current={day === today ? 'date' : undefined}
        aria-label={fullDate.format(date(day))} aria-pressed={day === value}
        disabled={!allowed(day)} tabindex={day === cursor ? 0 : -1} data-active={day === cursor ? '' : undefined}
        onclick={() => choose(day)} onkeydown={(event) => dayKeys(event, day)}>{Number(day.slice(8))}</button>
    {/each}
  </div>

  <div class="calendar-footer">
    {#if !required}<button type="button" class="clear" disabled={!draft} onclick={() => choose('')}>Clear</button>{/if}
    <button type="button" class="today-action" disabled={!allowed(today)} onclick={() => choose(today)}>Today</button>
  </div>
</div>

<style>
  .date-picker { display: grid; align-content: start; gap: 5px; min-width: 0; }
  .date-picker label { font-size: 13px; font-weight: 650; }
  .compact { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .compact label { color: var(--muted); }
  .date-field {
    display: grid; grid-template-columns: minmax(0, 1fr) 38px; min-width: 0; min-height: 36px;
    border: 1px solid #d6e0d5; border-radius: 7px;
    background: #fff; color: var(--ink);
  }
  .date-field:focus-within { outline: 2px solid var(--brand-focus); outline-offset: 2px; }
  .date-field input { width: 100%; min-width: 0; border: 0; border-radius: 7px; padding: 8px 9px; outline: none; }
  .date-field input::placeholder { color: #586a60; }
  .compact .date-field { width: 154px; max-width: 100%; }
  .calendar-trigger {
    display: grid; place-items: center; border: 0; border-radius: 5px; margin: 3px; width: 32px;
    background: transparent; color: var(--green);
  }
  .calendar-trigger:hover, .calendar-trigger[aria-expanded="true"] { background: #e7f1e7; }
  .date-error { color: #9f2435; font-size: 12px; }

  .calendar {
    position: fixed; inset: auto; margin: 0; width: min(320px, calc(100vw - 20px)); overflow: auto;
    border: 1px solid #d6e2d6; border-radius: 13px; background: #fff; color: var(--ink);
    padding: 0; box-shadow: 0 14px 40px #00274829, 0 3px 8px #00274812;
  }
  .calendar-heading {
    display: flex; align-items: center; justify-content: space-between; gap: 3px;
    background: #f1f7ef; padding: 10px; border-bottom: 1px solid #e1eade;
  }
  .period { display: flex; min-width: 0; gap: 1px; }
  .period select, .step {
    border: 0; border-radius: 6px; background: transparent; color: #234336; font-weight: 700; min-height: 32px;
  }
  .period select { padding: 4px 1px; min-width: 0; width: auto; font-size: 14px; background: transparent; }
  .step { display: grid; place-items: center; width: 30px; padding: 0; flex-shrink: 0; }
  .step:hover:not(:disabled), .period select:hover { background: #e1eee0; }
  .day-grid { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 2px; padding: 8px 10px 9px; }
  .weekday { text-align: center; font-size: 11px; font-weight: 700; color: #53685b; padding-block: 5px; }
  .day {
    display: grid; place-items: center; min-height: 33px; padding: 0; border: 1px solid transparent;
    border-radius: 7px; background: transparent; color: #233b2f; font-size: 13px; font-weight: 650;
    font-variant-numeric: tabular-nums;
  }
  .day.outside { color: #61746a; }
  .day.today { border-color: #6b9d79; color: var(--green); }
  .day:hover:not(:disabled):not([aria-pressed="true"]) { background: #e7f1e7; }
  .day[aria-pressed="true"] { background: var(--green); border-color: var(--green); color: #fff; font-weight: 750; }
  .day:disabled { opacity: 1; color: #718178; background: #f5f7f4; border-color: transparent; }
  .calendar :is(button, select):focus-visible { outline-offset: -2px; }
  .day[aria-pressed="true"]:focus-visible { outline-color: white; outline-offset: -4px; }
  .calendar-footer { display: flex; gap: 6px; padding: 8px 10px; border-top: 1px solid #e4ebe1; }
  .calendar-footer button {
    border: 0; border-radius: 6px; min-height: 32px; padding: 4px 10px; background: transparent;
    color: #43594e; font-size: 13px; font-weight: 700;
  }
  .calendar-footer .today-action { margin-left: auto; background: #e7f1e7; color: var(--green); }
  .calendar-footer button:hover:not(:disabled) { background: #dcebdc; }
  @media (pointer: coarse) {
    .day, .step, .period select, .calendar-footer button { min-height: 40px; }
  }
</style>
