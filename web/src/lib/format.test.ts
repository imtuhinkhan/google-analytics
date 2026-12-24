import { describe, expect, it } from 'vitest';
import { accountsOf, applyFilters, DEFAULT_FILTERS, formatCompact, formatNumber, relativeTime } from './format';
import type { LiveProperty } from './types';

const prop = (over: Partial<LiveProperty>): LiveProperty => ({
  propertyId: 'properties/1',
  numericId: '1',
  displayName: 'Site',
  accountId: 'accounts/1',
  accountName: 'Kids',
  propertyType: 'PROPERTY_TYPE_ORDINARY',
  activeUsers: 0,
  updatedAt: null,
  status: 'ok',
  change5m: null,
  sparkline: [],
  ...over,
});

const list = [
  prop({ propertyId: 'properties/1', displayName: 'doodlebari.com', activeUsers: 12, change5m: 2 }),
  prop({ propertyId: 'properties/2', displayName: 'shapzoo.com', activeUsers: 3, change5m: -8 }),
  prop({ propertyId: 'properties/3', displayName: 'theflowz.com', accountId: 'accounts/2', accountName: 'The Flowz', activeUsers: 0 }),
  prop({ propertyId: 'properties/4', displayName: 'colornshapes.com', activeUsers: null, status: 'pending' }),
];

const names = (l: LiveProperty[]) => l.map((p) => p.displayName);

describe('applyFilters', () => {
  it('sorts by live users by default, with unknown counts last', () => {
    expect(names(applyFilters([...list], DEFAULT_FILTERS))).toEqual(['doodlebari.com', 'shapzoo.com', 'theflowz.com', 'colornshapes.com']);
  });
  it('sorts by name and by biggest change either way', () => {
    expect(names(applyFilters([...list], { ...DEFAULT_FILTERS, sort: 'name' }))[0]).toBe('colornshapes.com');
    expect(names(applyFilters([...list], { ...DEFAULT_FILTERS, sort: 'change' })).slice(0, 2)).toEqual(['shapzoo.com', 'doodlebari.com']);
  });
  it('searches property and account names', () => {
    expect(names(applyFilters([...list], { ...DEFAULT_FILTERS, query: 'ZOO' }))).toEqual(['shapzoo.com']);
    expect(names(applyFilters([...list], { ...DEFAULT_FILTERS, query: 'flowz' }))).toEqual(['theflowz.com']);
  });
  it('filters by account and hides properties with 0 users', () => {
    expect(names(applyFilters([...list], { ...DEFAULT_FILTERS, account: 'accounts/2' }))).toEqual(['theflowz.com']);
    expect(names(applyFilters([...list], { ...DEFAULT_FILTERS, hideZero: true }))).toEqual(['doodlebari.com', 'shapzoo.com']);
  });
  it('lists each account once', () => {
    expect(accountsOf(list)).toEqual([
      { id: 'accounts/1', name: 'Kids' },
      { id: 'accounts/2', name: 'The Flowz' },
    ]);
  });
});

describe('formatting', () => {
  const now = Date.parse('2026-12-23T12:00:00Z');
  it('formats relative times', () => {
    expect(relativeTime(null, now)).toBe('never');
    expect(relativeTime('2026-12-23T11:59:58Z', now)).toBe('just now');
    expect(relativeTime('2026-12-23T11:59:30Z', now)).toBe('30s ago');
    expect(relativeTime('2026-12-23T11:56:00Z', now)).toBe('4m ago');
    expect(relativeTime('2026-12-23T09:00:00Z', now)).toBe('3h ago');
  });
  it('formats numbers', () => {
    expect(formatNumber(null)).toBe('–');
    expect(formatNumber(1234)).toBe('1,234');
    expect(formatCompact(9999)).toBe('9,999');
    expect(formatCompact(12_500)).toBe('12.5K');
  });
});
