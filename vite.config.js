import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';
import adapter from '@sveltejs/adapter-vercel';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';

/** @satisfies {import('@sveltejs/kit/vite').Config} */
const config = {
  preprocess: vitePreprocess(),
  adapter: adapter({ runtime: 'nodejs22.x' }),
  csp: {
      mode: 'auto',
      directives: {
        'default-src': ['self'],
        'script-src': ['self'],
        'style-src': ['self', 'unsafe-inline'],
        'font-src': ['self'],
        'img-src': ['self', 'data:'],
        'connect-src': ['self'],
        'form-action': ['self'],
        'base-uri': ['self'],
        'object-src': ['none'],
        'frame-ancestors': ['none']
      }
  }
};

export default defineConfig(({ command, isPreview }) => ({
  plugins: [sveltekit({
    ...config,
    csp: {
      ...config.csp,
      directives: {
        ...config.csp.directives,
        ...(command === 'serve' && !isPreview ? { 'worker-src': ['self', 'blob:'] } : {})
      }
    }
  })]
}));
