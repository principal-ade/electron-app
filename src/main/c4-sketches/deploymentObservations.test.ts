/** @jest-environment node */
import { DeploymentObservationService } from './deploymentObservations';

const TOKEN = 'cf_test_token_0123456789abcdefghij';
const ACME = 'a'.repeat(32);
const OTHER = 'b'.repeat(32);

type Route = { status?: number; result?: unknown };

/** A Cloudflare API stand-in: path → answer. Records what it was asked. */
function fakeCloudflare(routes: Record<string, Route>) {
  const seen: Array<{ method: string; path: string }> = [];
  const fetchImpl = (async (
    input: string | URL | Request,
    init?: RequestInit,
  ) => {
    const path = new URL(String(input)).pathname.replace('/client/v4', '');
    seen.push({ method: init?.method ?? 'GET', path });
    const route = routes[path];
    const status = route ? (route.status ?? 200) : 404;
    const body = route
      ? {
          success: status < 400,
          result: route.result ?? null,
          errors: status < 400 ? [] : [{ code: 10000, message: 'denied' }],
        }
      : { success: false, errors: [{ code: 10007, message: 'not found' }] };
    return new Response(JSON.stringify(body), { status });
  }) as typeof fetch;
  return { fetchImpl, seen };
}

function clock(start = '2026-12-05T12:00:00.000Z') {
  let time = Date.parse(start);
  return {
    now: () => new Date(time),
    advance: (ms: number) => {
      time += ms;
    },
  };
}

const oneAccount = {
  '/accounts': { result: [{ id: ACME, name: 'Acme' }] },
  [`/accounts/${ACME}/workers/subdomain`]: { result: { subdomain: 'acme' } },
  [`/accounts/${ACME}/workers/scripts/api/subdomain`]: {
    result: { enabled: true },
  },
};

describe('DeploymentObservationService', () => {
  it('reports what the wrangler login can see, and nothing about the token', async () => {
    const { fetchImpl, seen } = fakeCloudflare(oneAccount);
    const service = new DeploymentObservationService({
      getCloudflareToken: async () => TOKEN,
      fetch: fetchImpl,
      now: clock().now,
    });

    const result = await service.observe([
      'cloudflare:worker:api',
      'cloudflare:worker:gone',
      'aws:lambda:not-checked-here',
      42,
      'not a key',
    ]);

    expect(result.observations).toEqual([
      expect.objectContaining({
        resourceKey: 'cloudflare:worker:api',
        status: 'deployed',
        liveUrls: ['https://api.acme.workers.dev'],
      }),
      expect.objectContaining({
        resourceKey: 'cloudflare:worker:gone',
        status: 'not-found',
      }),
    ]);
    expect(result.providers).toEqual([
      {
        provider: 'cloudflare',
        connected: true,
        account: 'Acme',
        checkedAt: '2026-12-05T12:00:00.000Z',
      },
    ]);
    expect(seen.every((call) => call.method === 'GET')).toBe(true);
    expect(JSON.stringify(result)).not.toContain(TOKEN);
  });

  it('says how to log in when wrangler has no login, and asks no one', async () => {
    const { fetchImpl, seen } = fakeCloudflare(oneAccount);
    const service = new DeploymentObservationService({
      getCloudflareToken: async () => null,
      fetch: fetchImpl,
      now: clock().now,
    });

    const result = await service.observe(['cloudflare:worker:api']);

    expect(result.observations).toEqual([]);
    expect(result.providers).toEqual([
      {
        provider: 'cloudflare',
        connected: false,
        error: expect.stringContaining('npx wrangler login'),
      },
    ]);
    expect(seen).toEqual([]);
  });

  it('reuses a recent answer, looks again once it is stale or when forced', async () => {
    const { fetchImpl, seen } = fakeCloudflare(oneAccount);
    const time = clock();
    const getCloudflareToken = jest.fn(async () => TOKEN);
    const service = new DeploymentObservationService({
      getCloudflareToken,
      fetch: fetchImpl,
      now: time.now,
    });
    const keys = ['cloudflare:worker:api'];

    await service.observe(keys);
    const afterFirst = seen.length;
    await service.observe(keys);
    expect(seen.length).toBe(afterFirst);

    await service.observe(keys, { force: true });
    expect(seen.length).toBeGreaterThan(afterFirst);
    expect(getCloudflareToken).toHaveBeenCalledTimes(2);

    const afterForced = seen.length;
    time.advance(6 * 60_000);
    const later = await service.observe(keys);
    expect(seen.length).toBeGreaterThan(afterForced);
    expect(later.observations[0]?.observedAt).toBe('2026-12-05T12:06:00.000Z');
  });

  it('keeps what was known when a later check cannot ask', async () => {
    const routes: Record<string, Route> = { ...oneAccount };
    const { fetchImpl } = fakeCloudflare(routes);
    const service = new DeploymentObservationService({
      getCloudflareToken: async () => TOKEN,
      fetch: fetchImpl,
      now: clock().now,
    });
    const keys = ['cloudflare:worker:api'];
    await service.observe(keys);

    routes[`/accounts/${ACME}/workers/scripts/api/subdomain`] = { status: 403 };
    const result = await service.observe(keys, { force: true });

    expect(result.observations[0]?.status).toBe('deployed');
    expect(result.providers[0]).toMatchObject({
      connected: true,
      error: 'worker: denied',
    });
  });

  it('a login that sees several accounts finds the resource in whichever has it', async () => {
    const { fetchImpl } = fakeCloudflare({
      '/accounts': {
        result: [
          { id: ACME, name: 'Acme' },
          { id: OTHER, name: 'Other' },
        ],
      },
      [`/accounts/${OTHER}/workers/scripts/api/subdomain`]: {
        result: { enabled: false },
      },
    });
    const service = new DeploymentObservationService({
      getCloudflareToken: async () => TOKEN,
      fetch: fetchImpl,
      now: clock().now,
    });

    const result = await service.observe([
      'cloudflare:worker:api',
      'cloudflare:worker:gone',
    ]);

    expect(result.observations.map((o) => o.status)).toEqual([
      'deployed',
      'not-found',
    ]);
    expect(result.observations[0]?.consoleUrl).toContain(OTHER);
    expect(result.providers[0]).toEqual({
      provider: 'cloudflare',
      connected: true,
      checkedAt: '2026-12-05T12:00:00.000Z',
    });
  });

  describe('neon', () => {
    /** A Neon API stand-in, as the CLI-backed fetch would answer. */
    function fakeNeon(
      routes: Record<string, { status?: number; body: unknown }>,
    ) {
      const seen: string[] = [];
      const fetchImpl = (async (input: string | URL | Request) => {
        const url = new URL(String(input));
        const path = `${url.pathname.replace('/api/v2', '')}${url.search}`;
        seen.push(path);
        const route =
          routes[path] ?? routes[url.pathname.replace('/api/v2', '')];
        return new Response(
          JSON.stringify(route ? route.body : { message: 'not found' }),
          { status: route ? (route.status ?? 200) : 404 },
        );
      }) as typeof fetch;
      return { fetchImpl, seen };
    }

    it('checks a declared database through the Neon CLI login, beside Cloudflare', async () => {
      const cloudflare = fakeCloudflare(oneAccount);
      const neon = fakeNeon({
        '/projects?limit=1': {
          status: 400,
          body: { message: 'org_id is required' },
        },
        '/users/me/organizations': {
          body: { organizations: [{ id: 'org-acme-1', name: 'Acme' }] },
        },
        '/projects?limit=1&org_id=org-acme-1': { body: { projects: [] } },
        '/projects?limit=100&search=calm-sea-2&org_id=org-acme-1': {
          body: { projects: [{ id: 'calm-sea-2', name: 'openbot' }] },
        },
      });
      const service = new DeploymentObservationService({
        getCloudflareToken: async () => TOKEN,
        getNeonFetch: async () => neon.fetchImpl,
        fetch: cloudflare.fetchImpl,
        now: clock().now,
      });

      const result = await service.observe([
        'cloudflare:worker:api',
        'neon:database:calm-sea-2',
        'aws:lambda:thing',
      ]);

      expect(
        result.observations.map((o) => [o.resourceKey, o.status, o.source]),
      ).toEqual([
        ['cloudflare:worker:api', 'deployed', 'cloudflare-api'],
        ['neon:database:calm-sea-2', 'deployed', 'neon-api'],
      ]);
      expect(result.providers).toEqual([
        expect.objectContaining({ provider: 'cloudflare', connected: true }),
        expect.objectContaining({
          provider: 'neon',
          connected: true,
          account: 'Acme',
        }),
      ]);
      // Neon was only ever asked through its own fetch.
      expect(
        cloudflare.seen.every((call) => call.path.startsWith('/accounts')),
      ).toBe(true);
      expect(neon.seen.length).toBeGreaterThan(0);
    });

    it('says how to log in when there is no Neon login, and Cloudflare is not asked', async () => {
      const cloudflare = fakeCloudflare(oneAccount);
      const service = new DeploymentObservationService({
        getCloudflareToken: async () => TOKEN,
        getNeonFetch: async () => null,
        fetch: cloudflare.fetchImpl,
        now: clock().now,
      });
      const result = await service.observe(['neon:database:openbot']);
      expect(result.observations).toEqual([]);
      expect(result.providers).toEqual([
        {
          provider: 'neon',
          connected: false,
          error:
            'No Neon login on this computer. Run `npx neon login`, then connect.',
        },
      ]);
      expect(cloudflare.seen).toEqual([]);
    });

    it('a lapsed Neon login is a reason, not a crash', async () => {
      const service = new DeploymentObservationService({
        getCloudflareToken: async () => null,
        getNeonFetch: async () =>
          (async () => {
            throw new Error('the Neon CLI could not make the request');
          }) as typeof fetch,
        now: clock().now,
      });
      const result = await service.observe(['neon:database:openbot']);
      expect(result.providers[0]).toMatchObject({
        provider: 'neon',
        connected: false,
        error: 'could not reach the Neon API',
      });
    });
  });
});
