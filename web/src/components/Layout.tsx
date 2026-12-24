import type { ReactNode } from 'react';
import { NavLink } from 'react-router-dom';

export function Layout({ children, email }: { children: ReactNode; email?: string }) {
  const link = ({ isActive }: { isActive: boolean }) =>
    `rounded-md px-3 py-1.5 text-sm transition ${isActive ? 'bg-ink-800 text-ink-100' : 'text-ink-300 hover:text-ink-100'}`;
  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-20 border-b border-ink-800/80 bg-ink-900/80 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-7xl items-center gap-4 px-4 sm:px-6">
          <NavLink to="/" className="flex items-center gap-2.5">
            <svg width="26" height="26" viewBox="0 0 32 32" aria-hidden>
              <rect width="32" height="32" rx="8" className="fill-ink-800" />
              <path d="M5 18h5l3-8 5 14 3-6h6" fill="none" stroke="var(--color-signal)" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span className="font-display text-[17px] font-bold tracking-tight">
              Live<span className="text-ink-400">/</span>GA4
            </span>
          </NavLink>
          <nav className="ml-2 flex items-center gap-1">
            <NavLink to="/" end className={link}>
              Overview
            </NavLink>
            <NavLink to="/settings" className={link}>
              Settings
            </NavLink>
          </nav>
          {email && <span className="ml-auto hidden truncate text-xs text-ink-400 sm:block">{email}</span>}
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 pb-16 pt-6 sm:px-6">{children}</main>
    </div>
  );
}
