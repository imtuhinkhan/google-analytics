import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Settings } from './Settings';

const props = [
  { propertyId: 'properties/111', displayName: 'doodlebari.com', accountId: 'accounts/1', accountName: 'Kids sites', propertyType: 'x', enabled: true, lastSyncedAt: new Date().toISOString() },
  { propertyId: 'properties/333', displayName: 'theflowz.com', accountId: 'accounts/2', accountName: 'The Flowz', propertyType: 'x', enabled: false, lastSyncedAt: new Date().toISOString() },
];

describe('Settings', () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/properties') return new Response(JSON.stringify(props));
      if (url === '/api/settings' && (!init || init.method === 'GET')) return new Response(JSON.stringify({ refreshIntervalSeconds: 30 }));
      return new Response(JSON.stringify({ ok: true }));
    });
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  const me = { user: { email: 'tuhin@example.com', name: 'Tuhin' }, connection: { status: 'active' as const, email: 'tuhin@example.com' } };

  it('groups properties by account and saves a switch with the CSRF header', async () => {
    render(<Settings me={me} onSignedOut={() => undefined} />);
    expect(await screen.findByText('Kids sites')).toBeInTheDocument();
    expect(screen.getByText('The Flowz')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('switch', { name: 'Show doodlebari.com' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/properties/111', expect.objectContaining({ method: 'PATCH' })));
    const [, init] = fetchMock.mock.calls.find(([u]) => u === '/api/properties/111')!;
    expect(JSON.parse(init.body)).toEqual({ enabled: false });
    expect(init.headers['X-Requested-With']).toBe('ga-dashboard');
    expect(screen.getByRole('switch', { name: 'Show doodlebari.com' })).toHaveAttribute('aria-checked', 'false');
  });

  it('saves the refresh interval', async () => {
    render(<Settings me={me} onSignedOut={() => undefined} />);
    await screen.findByRole('radio', { name: '30 s', checked: true });
    fireEvent.click(screen.getByRole('radio', { name: '2 min' }));
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith('/api/settings', expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ refreshIntervalSeconds: 120 }) })),
    );
  });
});
