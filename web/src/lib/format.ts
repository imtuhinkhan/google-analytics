import type { LiveProperty } from './types';

const nf = new Intl.NumberFormat('en-US');
export const formatNumber = (n: number | null | undefined) => (n === null || n === undefined ? '–' : nf.format(n));

export function formatCompact(n: number): string {
  return n >= 10_000 ? new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(n) : nf.format(n);
}

/** "just now", "12s ago", "4m ago", "2h ago" */
export function relativeTime(iso: string | null | undefined, now: number): string {
  if (!iso) return 'never';
  const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (s < 5) return 'just now';
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h ago` : `${Math.floor(h / 24)}d ago`;
}

export function clockTime(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export type SortKey = 'users' | 'name' | 'change';

export interface ViewFilters {
  query: string;
  sort: SortKey;
  account: string; // '' = all
  hideZero: boolean;
}

export const DEFAULT_FILTERS: ViewFilters = { query: '', sort: 'users', account: '', hideZero: false };

export function applyFilters(list: LiveProperty[], f: ViewFilters): LiveProperty[] {
  const q = f.query.trim().toLowerCase();
  const filtered = list.filter((p) => {
    if (f.account && p.accountId !== f.account) return false;
    if (f.hideZero && (p.activeUsers ?? 0) === 0) return false;
    if (q && !p.displayName.toLowerCase().includes(q) && !p.accountName.toLowerCase().includes(q)) return false;
    return true;
  });
  const byName = (a: LiveProperty, b: LiveProperty) => a.displayName.localeCompare(b.displayName);
  return filtered.sort((a, b) => {
    if (f.sort === 'name') return byName(a, b);
    if (f.sort === 'change') return Math.abs(b.change5m ?? 0) - Math.abs(a.change5m ?? 0) || byName(a, b);
    return (b.activeUsers ?? -1) - (a.activeUsers ?? -1) || byName(a, b);
  });
}

export function accountsOf(list: LiveProperty[]): { id: string; name: string }[] {
  const map = new Map<string, string>();
  for (const p of list) map.set(p.accountId, p.accountName);
  return [...map].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
}

export const SIGN_IN_ERRORS: Record<string, string> = {
  cancelled: 'Sign-in was cancelled. Try again when you’re ready.',
  invalid_state: 'That sign-in link expired. Please start again.',
  not_allowed: 'This Google account isn’t on the list allowed to use this dashboard.',
  missing_scope: 'Google Analytics access wasn’t granted. Tick the Analytics box on Google’s consent screen.',
  no_refresh_token: 'Google didn’t return offline access. Remove the app at myaccount.google.com/permissions and sign in again.',
  google_error: 'Google returned an error during sign-in.',
  sign_in_failed: 'Sign-in failed on the server. Check the server log and your OAuth client settings.',
};
