<script lang="ts">
  import Brand from '#lib/Brand.svelte';
  import { enhance } from '$app/forms';
  import { ArrowLeft, ArrowRight, Eye, EyeOff, Leaf, ShieldCheck, Wheat } from 'lucide-svelte';
  import type { PageProps } from './$types';
  import './auth.css';

  let { data, form }: PageProps = $props();
  let busy = $state(false);
  let visible = $state(false);
  let content = $derived({
    'sign-in': { title: 'Welcome back', description: 'Sign in to open your farm workspace.', action: 'Sign in' },
    'sign-up': { title: 'Create your account', description: 'Set up your sign-in for your Imla workspace.', action: 'Create account' },
    'forgot-password': { title: 'Forgot your password?', description: 'Enter your email address to request a password reset link.', action: 'Send reset link' },
    'reset-password': { title: 'Choose a new password', description: 'Use at least 8 characters for your new password.', action: 'Update password' }
  }[data.mode]);
  let nextQuery = $derived(data.next === '/' ? '' : '?' + new URLSearchParams({ next: data.next }));
  let submittedEmail = $derived(form && 'email' in form && typeof form.email === 'string' ? form.email : '');

  $effect(() => {
    data.mode;
    visible = false;
  });
</script>

<svelte:head>
  <title>{content.title} · Imla Farm Management System</title>
  <meta name="description" content="Access your Imla farm management workspace." />
</svelte:head>

<main class="auth-shell">
  <aside class="auth-brand-panel">
    <Brand href="/auth/sign-in" />
    <div class="auth-brand-copy">
      <div class="auth-overline"><Leaf size={15} /> YOUR FARM WORKSPACE</div>
      <h2>From first harvest<br />to final sale.</h2>
      <p>Record what you grow, what you spend, and what you sell. See how each product contributes to your farm.</p>
    </div>
    <div class="auth-field" aria-hidden="true"></div>
    <div class="auth-brand-footer"><Wheat size={17} /> Batches, production, sales, and expenses</div>
  </aside>

  <section class="auth-form-panel" aria-labelledby="auth-title">
    <div class="auth-card">
      {#if data.mode !== 'sign-in'}
        <a class="auth-back" href={'/auth/sign-in' + nextQuery}><ArrowLeft size={16} /> Back to sign in</a>
      {/if}
      <div class="auth-icon"><ShieldCheck size={23} /></div>
      <h1 id="auth-title">{content.title}</h1>
      <p class="auth-description">{content.description}</p>

      {#if !data.configured}
        <p class="auth-message auth-info" role="status">Sign-in will open once this workspace is connected to Supabase Auth.</p>
      {:else if data.expired}
        <p class="auth-message auth-error" role="alert">This email link could not be used. Request a new link and try again.</p>
      {:else if data.locked}
        <p class="auth-message auth-info" role="status">Your workspace locked after 10 minutes of inactivity. Sign in again to continue.</p>
      {:else if data.reset}
        <p class="auth-message auth-info" role="status">Your password was updated. Sign in with your new password.</p>
      {/if}
      {#if form?.success}
        <p class="auth-message auth-info" role="status">{form.success}</p>
      {:else}
        {#if form?.message}<p class="auth-message auth-error" role="alert">{form.message}</p>{/if}
        {#key data.mode}
          <form method="POST" use:enhance={() => {
            busy = true;
            return async ({ update }) => {
              try { await update(); } finally { busy = false; }
            };
          }}>
            <fieldset disabled={busy || !data.configured}>
              {#if data.mode !== 'reset-password'}
                <label for="auth-email">Email address</label>
                <input id="auth-email" type="email" name="email" autocomplete="email" required maxlength="254" placeholder="you@example.com" value={submittedEmail} />
              {/if}
              {#if data.mode !== 'forgot-password'}
                <div class="auth-label-row">
                  <label for="auth-password">{data.mode === 'reset-password' ? 'New password' : 'Password'}</label>
                  {#if data.mode === 'sign-in'}<a href="/auth/forgot-password">Forgot password?</a>{/if}
                </div>
                <div class="auth-password">
                  <input id="auth-password" type={visible ? 'text' : 'password'} name="password" required minlength={data.mode === 'sign-in' ? undefined : 8} maxlength="256" autocomplete={data.mode === 'sign-in' ? 'current-password' : 'new-password'} placeholder={data.mode === 'sign-in' ? 'Enter your password' : 'At least 8 characters'} />
                  <button type="button" aria-label={visible ? 'Hide password' : 'Show password'} onclick={() => visible = !visible}>{#if visible}<EyeOff size={18} />{:else}<Eye size={18} />{/if}</button>
                </div>
              {/if}
              <button class="auth-submit" type="submit">{busy ? 'Please wait…' : content.action}<ArrowRight size={17} /></button>
            </fieldset>
          </form>
        {/key}
      {/if}

      {#if data.mode === 'sign-in'}<p class="auth-switch">New to Imla? <a href={'/auth/sign-up' + nextQuery}>Create an account</a></p>
      {:else if data.mode === 'sign-up'}<p class="auth-switch">Already have an account? <a href={'/auth/sign-in' + nextQuery}>Sign in</a></p>{/if}
    </div>
  </section>
</main>
