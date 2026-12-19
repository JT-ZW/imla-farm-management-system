import { ACTIVITY_INTERVAL_MS, IDLE_TIMEOUT_MS } from './session';

export function watchIdle(initialExpiry: number, serverNow: number, context: string, onLock: () => void) {
  const started = Date.now();
  const monotonicStart = performance.now();
  const currentTime = () => Math.max(Date.now(), started + performance.now() - monotonicStart);
  const clockOffset = started - serverNow;
  let serverExpiry = initialExpiry;
  let lastActivity = initialExpiry + clockOffset - IDLE_TIMEOUT_MS;
  let lastSent = lastActivity;
  let timer: ReturnType<typeof setTimeout>;
  let queued: ReturnType<typeof setTimeout>;
  let stopped = false;
  let pending: AbortController | undefined;
  const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('imla-session-' + context) : null;
  const deadline = () => Math.min(serverExpiry + clockOffset, lastActivity + IDLE_TIMEOUT_MS);
  const mask = () => { document.documentElement.dataset.imlaLocked = 'true'; };

  function lock(notify = true) {
    if (stopped) return;
    stopped = true;
    pending?.abort();
    clearTimeout(timer);
    clearTimeout(queued);
    mask();
    if (notify) channel?.postMessage({ locked: true });
    onLock();
  }

  function check() {
    clearTimeout(timer);
    if (stopped) return false;
    const remaining = deadline() - currentTime();
    if (remaining <= 0) {
      lock();
      return false;
    }
    timer = setTimeout(check, remaining);
    return true;
  }

  async function sendActivity() {
    if (!check() || pending || currentTime() - lastActivity > ACTIVITY_INTERVAL_MS) return;
    lastSent = currentTime();
    const request = new AbortController();
    pending = request;
    try {
      const response = await fetch('/auth/activity', { method: 'POST', signal: request.signal, keepalive: true,
        headers: { 'x-imla-session': context } });
      if (stopped) return;
      if (response.status === 401 || response.status === 403) {
        lock();
      } else if (response.ok) {
        const { expiresAt } = await response.json();
        if (stopped || !Number.isFinite(expiresAt)) return;
        serverExpiry = Math.max(serverExpiry, expiresAt);
        channel?.postMessage({ expiresAt, activityAt: lastActivity });
        check();
      }
    } catch {
      // An offline browser still locks at the last verified deadline.
    } finally {
      if (pending === request) pending = undefined;
    }
  }

  function activity(event: Event) {
    if (!event.isTrusted || document.hidden || !check()) return;
    lastActivity = currentTime();
    check();
    clearTimeout(queued);
    const wait = Math.max(0, ACTIVITY_INTERVAL_MS - (lastActivity - lastSent));
    queued = setTimeout(sendActivity, wait);
  }

  if (channel) channel.onmessage = ({ data }) => {
    if (stopped) return;
    if (data?.locked) lock(false);
    else if (Number.isFinite(data?.expiresAt) && Number.isFinite(data?.activityAt)) {
      serverExpiry = Math.max(serverExpiry, data.expiresAt);
      lastActivity = Math.max(lastActivity, data.activityAt);
      check();
    }
  };

  function visibility() {
    if (document.hidden) {
      mask();
      if (lastActivity > lastSent) void sendActivity();
    } else if (check()) {
      delete document.documentElement.dataset.imlaLocked;
    }
  }
  function pageShow(event: PageTransitionEvent) {
    if (event.persisted) {
      mask();
      if (check()) window.location.reload();
    }
  }
  function manualSignOut(event: SubmitEvent) {
    if (event.target instanceof HTMLFormElement && new URL(event.target.action).pathname === '/auth/sign-out') {
      mask();
      channel?.postMessage({ locked: true });
    }
  }

  const events = ['pointerdown', 'keydown', 'input', 'wheel', 'touchmove'] as const;
  for (const name of events) document.addEventListener(name, activity, { passive: true, capture: true });
  document.addEventListener('visibilitychange', visibility);
  document.addEventListener('submit', manualSignOut, true);
  window.addEventListener('pagehide', mask);
  window.addEventListener('pageshow', pageShow);
  check();

  return () => {
    stopped = true;
    pending?.abort();
    clearTimeout(timer);
    clearTimeout(queued);
    channel?.close();
    for (const name of events) document.removeEventListener(name, activity, true);
    document.removeEventListener('visibilitychange', visibility);
    document.removeEventListener('submit', manualSignOut, true);
    window.removeEventListener('pagehide', mask);
    window.removeEventListener('pageshow', pageShow);
  };
}
