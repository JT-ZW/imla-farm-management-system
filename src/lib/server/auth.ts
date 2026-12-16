export function farmDestination(value: string | null) {
  if (!value?.startsWith('/') || value.startsWith('//') || value.includes('\\')) return '/';
  const target = new URL(value, 'https://fieldbook.invalid');
  if (target.origin !== 'https://fieldbook.invalid' || target.pathname.startsWith('//') || /^\/auth(?:\/|$)/i.test(target.pathname)) return '/';
  return target.pathname + target.search + target.hash;
}
