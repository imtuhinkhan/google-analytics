import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OverviewPayload } from '../lib/types';
import { Overview } from './Overview';

class FakeEventSource {
  static instances: FakeEventSource[] = [];
  static CLOSED = 2;
  readyState = 1;
  closed = false;
  listeners: Record<string, ((ev: MessageEvent) => void)[]> = {};
  onerror: (() => void) | null = null;
  constructor(public url: string) {
    FakeEventSource.instances.push(this);
  }
  addEventListener(type: string, fn: (ev: MessageEvent) => void) {
    (this.listeners[type] ??= []).push(fn);
  }
  emit(type: string, data: unknown) {
    this.listeners[type]?.forEach((fn) => fn(new MessageEvent(type, { data: JSON.stringify(data) })));
  }
  close() {
    this.closed = true;
  }
}

const payload = (over: Partial<OverviewPayload> = {}): OverviewPayload => ({
  connection: { status: 'active', email: 'tuhin@example.com' },
  total: 15,
  propertyCount: 3,
  updatedAt: new Date().toISOString(),
  refreshIntervalSeconds: 30,
  polling: true,
  properties: [
    { propertyId: 'properties/111', numericId: '111', displayName: 'doodlebari.com', accountId: 'accounts/1', accountName: 'Kids sites', propertyType: 'x', activeUsers: 12, updatedAt: new Date().toISOString(), status: 'ok', change5m: 4, sparkline: [{ t: 'a', v: 8 }, { t: 'b', v: 12 }] },
    { propertyId: 'properties/222', numericId: '222', displayName: 'shapzoo.com', accountId: 'accounts/1', accountName: 'Kids sites', propertyType: 'x', activeUsers: 3, updatedAt: new Date().toISOString(), status: 'backing_off', error: 'Google quota reached, retrying later', retryAt: new Date(Date.now() + 60_000).toISOString(), change5m: null, sparkline: [] },
    { propertyId: 'properties/333', numericId: '333', displayName: 'theflowz.com', accountId: 'accounts/2', accountName: 'The Flowz', propertyType: 'x', activeUsers: 0, updatedAt: new Date().toISOString(), status: 'ok', change5m: 0, sparkline: [] },
  ],
  ...over,
});

describe('Overview', () => {
  beforeEach(() => {
    FakeEventSource.instances = [];
    vi.stubGlobal('EventSource', FakeEventSource);
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(payload({ total: 0 })), { status: 200 })));
    localStorage.clear();
  });
  afterEach(() => vi.unstubAllGlobals());

  const renderPage = () =>
    render(
      <MemoryRouter>
        <Overview />
      </MemoryRouter>,
    );

  it('shows the total and a card per property from the live stream', async () => {
    renderPage();
    const es = FakeEventSource.instances[0];
    expect(es.url).toBe('/api/stream');
    act(() => es.emit('overview', payload()));
    expect(await screen.findByText('15')).toBeInTheDocument();
    expect(screen.getByText('Live · users in the last 30 minutes')).toBeInTheDocument();
    const card = screen.getByRole('link', { name: /doodlebari\.com/ });
    expect(card).toHaveAttribute('href', '/property/111');
    expect(within(card).getByText('12')).toBeInTheDocument();
    expect(screen.getByText(/Google quota reached/)).toBeInTheDocument();
  });

  it('filters as you type and hides zero-user properties', async () => {
    renderPage();
    act(() => FakeEventSource.instances[0].emit('overview', payload()));
    await screen.findByText('15');
    fireEvent.change(screen.getByLabelText('Search properties'), { target: { value: 'shap' } });
    expect(screen.queryByText('doodlebari.com')).not.toBeInTheDocument();
    expect(screen.getByText('shapzoo.com')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Search properties'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('switch', { name: 'Hide properties with 0 users' }));
    expect(screen.queryByText('theflowz.com')).not.toBeInTheDocument();
  });

  it('pause closes the stream so the server can stop polling', async () => {
    renderPage();
    act(() => FakeEventSource.instances[0].emit('overview', payload()));
    await screen.findByText('15');
    fireEvent.click(screen.getByRole('button', { name: /Pause/ }));
    expect(FakeEventSource.instances[0].closed).toBe(true);
    expect(screen.getByText('Paused · users in the last 30 minutes')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Resume/ }));
    expect(FakeEventSource.instances).toHaveLength(2);
  });

  it('offers to reconnect when Google sign-in expired', async () => {
    renderPage();
    act(() => FakeEventSource.instances[0].emit('overview', payload({ connection: { status: 'needs_reconnect', email: 'x' } })));
    expect(await screen.findByRole('link', { name: 'Reconnect Google' })).toHaveAttribute('href', '/auth/google');
  });

  it('switches to the table view', async () => {
    renderPage();
    act(() => FakeEventSource.instances[0].emit('overview', payload()));
    await screen.findByText('15');
    fireEvent.click(screen.getByRole('button', { name: 'table' }));
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(screen.getAllByRole('row')).toHaveLength(4);
  });
});
