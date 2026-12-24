import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { Spinner } from './components/ui';
import { api } from './lib/api';
import type { Me } from './lib/types';
import { Overview } from './pages/Overview';
import { Settings } from './pages/Settings';
import { SignIn } from './pages/SignIn';

// The detail view carries the charting library, so it loads only when opened.
const PropertyDetail = lazy(() => import('./pages/PropertyDetail').then((m) => ({ default: m.PropertyDetail })));

export default function App() {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [error] = useState(() => new URLSearchParams(window.location.search).get('error'));

  const load = useCallback(() => {
    api
      .get<Me>('/api/me')
      .then(setMe)
      .catch(() => setMe(null)); // 401: not signed in yet
  }, []);

  useEffect(() => {
    load();
    if (error) window.history.replaceState(null, '', window.location.pathname);
  }, [load, error]);

  if (me === undefined) {
    return (
      <div className="grid min-h-screen place-items-center">
        <Spinner />
      </div>
    );
  }
  if (me === null || me.connection.status === 'none') return <SignIn error={error} />;

  return (
    <BrowserRouter>
      <Layout email={me.connection.email ?? me.user.email}>
        <Routes>
          <Route path="/" element={<Overview />} />
          <Route
            path="/property/:id"
            element={
              <Suspense fallback={<div className="grid place-items-center py-32"><Spinner /></div>}>
                <PropertyDetail />
              </Suspense>
            }
          />
          <Route path="/settings" element={<Settings me={me} onSignedOut={() => setMe(null)} />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Layout>
    </BrowserRouter>
  );
}
