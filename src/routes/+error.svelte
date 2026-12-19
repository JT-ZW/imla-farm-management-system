<script lang="ts">
  import { page } from '$app/state';
  import { asset } from '$app/paths';
</script>

<svelte:head><title>Imla Farm Management System · {page.status === 404 ? 'Page unavailable' : 'Something went wrong'}</title></svelte:head>

<main>
  <div class="mark"><img src={asset('imla-mark.svg')} width="28" height="18" alt="Imla" /></div>
  <h1>{page.status === 404 ? 'Page unavailable' : 'Something went wrong'}</h1>
  <p>{page.error?.message ?? 'Try again in a moment.'}</p>
  <div class="actions">
    <a href={page.url.pathname + page.url.search} data-sveltekit-reload>Try again</a>
    <a href="/" data-sveltekit-reload>Farm dashboard</a>
  </div>
</main>

<style>
  :global(body) { margin: 0; }
  main { min-height: 100dvh; display: grid; align-content: center; justify-items: start; max-width: 570px; margin: auto; padding: 24px; color: #1d2922; font-family: var(--brand-font); }
  .mark { display: grid; place-items: center; width: 46px; height: 46px; border-radius: 12px; color: #285b43; background: #e4efe5; }
  h1 { margin: 12px 0 5px; font: 700 clamp(32px, 6vw, 45px)/1.1 var(--brand-font); }
  p { margin: 0; color: #54635a; line-height: 1.5; }
  .actions { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 19px; }
  a { color: #285b43; text-underline-offset: 3px; }
</style>
