<script lang="ts">
  import { asset } from '$app/paths';
  import '@fontsource-variable/quicksand';
  import '#lib/brand.css';
  let { children } = $props();
</script>

<svelte:head>
  <meta name="application-name" content="Imla Farm Management System" />
  <meta name="theme-color" content="#002748" />
  <link rel="icon" type="image/svg+xml" href={asset('imla-mark.svg')} />
</svelte:head>

{@render children()}
