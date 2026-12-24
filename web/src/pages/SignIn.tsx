import { SIGN_IN_URL } from '../lib/api';
import { SIGN_IN_ERRORS } from '../lib/format';

export function SignIn({ error }: { error?: string | null }) {
  const message = error ? (SIGN_IN_ERRORS[error] ?? 'Sign-in didn’t finish. Please try again.') : null;
  return (
    <div className="grid min-h-screen place-items-center px-6">
      <div className="w-full max-w-md">
        <div className="mb-8 flex items-center gap-3">
          <svg width="40" height="40" viewBox="0 0 32 32" aria-hidden>
            <rect width="32" height="32" rx="8" className="fill-ink-800" />
            <path d="M5 18h5l3-8 5 14 3-6h6" fill="none" stroke="var(--color-signal)" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <span className="font-display text-2xl font-bold tracking-tight">
            Live<span className="text-ink-400">/</span>GA4
          </span>
        </div>
        <h1 className="font-display text-4xl font-bold leading-tight tracking-tight">Every site’s live visitors, on one screen.</h1>
        <p className="mt-4 text-ink-300">
          Sign in with the Google account that has access to your Analytics properties. The dashboard only asks for read-only Analytics access.
        </p>
        {message && (
          <p role="alert" className="mt-6 rounded-xl border border-coral/30 bg-coral/10 px-4 py-3 text-sm text-coral">
            {message}
          </p>
        )}
        <a
          href={SIGN_IN_URL}
          className="mt-8 inline-flex h-12 w-full items-center justify-center gap-3 rounded-xl bg-ink-100 font-semibold text-ink-950 transition hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal"
        >
          <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden>
            <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.6 13.3l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z" />
            <path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v8.5h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.4 5.8c4.3-4 6.9-9.9 6.9-16.7z" />
            <path fill="#FBBC05" d="M10.5 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.1C1 16.6 0 20.2 0 24s1 7.4 2.6 10.7l7.9-6.1z" />
            <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.8c-2.1 1.4-4.8 2.3-8.5 2.3-6.3 0-11.6-4.1-13.5-9.9l-7.9 6.1C6.6 42.6 14.6 48 24 48z" />
          </svg>
          Sign in with Google
        </a>
        <p className="mt-4 text-center text-xs text-ink-400">Only GA4 properties appear. Universal Analytics was shut down by Google in 2024.</p>
      </div>
    </div>
  );
}
