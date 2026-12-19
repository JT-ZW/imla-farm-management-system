<script lang="ts">
  import { asset } from '$app/paths';
  let { href = '/' }: { href?: string } = $props();
</script>

<a class="imla-brand" {href} aria-label="Imla Farm Management System">
  <span class="imla-mark"><img src={asset('imla-mark.svg')} alt="" width="28" height="18" /></span>
  <span class="imla-name">Imla <small>Farm Management System</small></span>
</a>

<style>
  .imla-brand { display: inline-flex; align-items: center; width: fit-content; gap: 10px; color: inherit; text-decoration: none; }
  .imla-brand:focus-visible { outline: 2px solid var(--brand-mint); outline-offset: 4px; }
  .imla-mark { display: grid; flex: 0 0 auto; place-items: center; width: 42px; height: 42px; border-radius: 12px; background: var(--brand-mint); }
  .imla-name { font-size: 29px; font-weight: 750; line-height: .95; letter-spacing: -.7px; }
  small { display: block; margin-top: 6px; color: var(--brand-on-navy-muted); font-size: 10px; line-height: 1.2; font-weight: 700; letter-spacing: .24px; }
</style>
