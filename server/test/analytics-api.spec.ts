import { AnalyticsApi, gaRealtimeUrl, GoogleApiError, hourlyQuotaLeft } from '../src/google/analytics-api';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

describe('AnalyticsApi', () => {
  it('lists properties across pages of accountSummaries', async () => {
    const urls: string[] = [];
    const api = new AnalyticsApi(async (url, init) => {
      urls.push(url);
      expect((init!.headers as any).Authorization).toBe('Bearer tok');
      if (!url.includes('pageToken')) {
        return jsonResponse({
          accountSummaries: [
            { account: 'accounts/1', displayName: 'Kids', propertySummaries: [{ property: 'properties/11', displayName: 'Doodlebari', propertyType: 'PROPERTY_TYPE_ORDINARY' }] },
          ],
          nextPageToken: 'p2',
        });
      }
      return jsonResponse({ accountSummaries: [{ account: 'accounts/2', displayName: 'Flowz', propertySummaries: [{ property: 'properties/22', displayName: 'The Flowz' }] }, { account: 'accounts/3', displayName: 'Empty' }] });
    });
    const list = await api.listProperties('tok');
    expect(urls[0]).toContain('pageSize=200');
    expect(urls[1]).toContain('pageToken=p2');
    expect(list).toEqual([
      { propertyId: 'properties/11', displayName: 'Doodlebari', accountId: 'accounts/1', accountName: 'Kids', propertyType: 'PROPERTY_TYPE_ORDINARY' },
      { propertyId: 'properties/22', displayName: 'The Flowz', accountId: 'accounts/2', accountName: 'Flowz', propertyType: 'PROPERTY_TYPE_ORDINARY' },
    ]);
  });

  it('asks for activeUsers with quota and reads 0 when GA returns no rows', async () => {
    let sent: any;
    const api = new AnalyticsApi(async (url, init) => {
      expect(url).toBe('https://analyticsdata.googleapis.com/v1beta/properties/11:runRealtimeReport');
      sent = JSON.parse(String(init!.body));
      return jsonResponse({ propertyQuota: { tokensPerHour: { consumed: 10, remaining: 39990 } } });
    });
    const result = await api.activeUsers('tok', 'properties/11');
    expect(sent).toEqual({ metrics: [{ name: 'activeUsers' }], returnPropertyQuota: true });
    expect(result.activeUsers).toBe(0);
    expect(result.quota?.tokensPerHour?.remaining).toBe(39990);
  });

  it('parses rows into numbers', async () => {
    const api = new AnalyticsApi(async () =>
      jsonResponse({ rows: [{ dimensionValues: [{ value: 'Bangladesh' }], metricValues: [{ value: '42' }] }] }),
    );
    const r = await api.runRealtimeReport('tok', 'properties/11', { dimensions: [{ name: 'country' }], metrics: [{ name: 'activeUsers' }] });
    expect(r.rows).toEqual([{ dimensions: ['Bangladesh'], metrics: [42] }]);
  });

  it('turns Google errors into GoogleApiError', async () => {
    const api = new AnalyticsApi(async () => jsonResponse({ error: { code: 429, message: 'Exhausted', status: 'RESOURCE_EXHAUSTED' } }, 429));
    await expect(api.activeUsers('tok', 'properties/11')).rejects.toMatchObject({ status: 429, isQuota: true });
    const api2 = new AnalyticsApi(async () => new Response('oops', { status: 503 }));
    const err = await api2.activeUsers('tok', 'properties/11').catch((e) => e);
    expect(err).toBeInstanceOf(GoogleApiError);
    expect(err.isServer).toBe(true);
  });

  it('refuses malformed property ids before calling Google', async () => {
    const api = new AnalyticsApi(async () => {
      throw new Error('should not be called');
    });
    await expect(api.activeUsers('tok', 'properties/../../x')).rejects.toThrow('Invalid property id');
  });
});

describe('helpers', () => {
  it('reports the tightest hourly bucket left', () => {
    expect(hourlyQuotaLeft(undefined)).toBeUndefined();
    expect(
      hourlyQuotaLeft({ tokensPerHour: { consumed: 10_000, remaining: 30_000 }, tokensPerProjectPerHour: { consumed: 13_000, remaining: 1_000 } }),
    ).toBeCloseTo(1_000 / 14_000);
  });
  it('builds the GA realtime link', () => {
    expect(gaRealtimeUrl('properties/123')).toBe('https://analytics.google.com/analytics/web/#/p123/realtime/overview');
  });
});
