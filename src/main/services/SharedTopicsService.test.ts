/** @jest-environment node */
jest.mock('./AuthService', () => ({
  authService: { getValidToken: jest.fn() },
}));

import {
  SharedTopicsError,
  SharedTopicsService,
  isSafeForToken,
} from './SharedTopicsService';

type Call = { url: string; authorization: string | undefined };

function fakeFetch(routes: Record<string, () => Response>): {
  impl: typeof fetch;
  calls: Call[];
} {
  const calls: Call[] = [];
  const impl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const headers = (init?.headers ?? {}) as Record<string, string>;
    calls.push({ url, authorization: headers.authorization });
    const path = url.replace('https://share.example', '');
    const route = routes[path];
    return route ? route() : new Response('{}', { status: 404 });
  }) as typeof fetch;
  return { impl, calls };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });

function service(
  routes: Record<string, () => Response>,
  token: string | null = 'tok',
  baseUrl = 'https://share.example',
) {
  const { impl, calls } = fakeFetch(routes);
  return {
    calls,
    svc: new SharedTopicsService({
      getToken: async () => token,
      fetch: impl,
      baseUrl,
    }),
  };
}

const expectCode = async (run: Promise<unknown>, code: string) => {
  await expect(run).rejects.toBeInstanceOf(SharedTopicsError);
  await expect(run).rejects.toMatchObject({ code });
};

describe('SharedTopicsService', () => {
  it('lists the topics shared with the user’s organizations, sending the token', async () => {
    const topic = {
      id: 't1',
      title: 'One',
      org: 'acme',
      publishedBy: 'octocat',
      updatedAt: 'u',
      expiresAt: null,
    };
    const { svc, calls } = service({
      '/api/topics': () => json({ ok: true, orgs: ['acme'], topics: [topic] }),
    });
    await expect(svc.list()).resolves.toEqual({
      orgs: ['acme'],
      topics: [topic],
      // GitHub was not reachable in this test, so the login stands in.
      orgProfiles: {
        acme: {
          login: 'acme',
          name: 'acme',
          avatarUrl: 'https://github.com/acme.png?size=64',
        },
      },
      people: {
        octocat: {
          login: 'octocat',
          name: 'octocat',
          avatarUrl: 'https://github.com/octocat.png?size=64',
        },
      },
    });
    expect(calls[0].authorization).toBe('Bearer tok');
  });

  it('adds each organization’s display name and avatar from GitHub', async () => {
    const { svc, calls } = service({
      '/api/topics': () =>
        json({
          ok: true,
          orgs: ['acme', 'other'],
          topics: [
            { id: 't1', title: 'One', org: 'acme', publishedBy: 'Mona' },
            { id: 't2', title: 'Two', org: 'acme', publishedBy: 'Mona' },
          ],
        }),
      'https://api.github.com/orgs/acme': () =>
        json({
          login: 'Acme',
          name: 'Acme Corporation',
          avatar_url: 'https://avatars.example/acme',
        }),
      'https://api.github.com/users/mona': () =>
        json({
          login: 'Mona',
          name: 'Mona Lisa Octocat',
          avatar_url: 'https://avatars.example/mona',
        }),
    });
    const first = await svc.list();
    expect(first.orgProfiles).toEqual({
      acme: {
        login: 'acme',
        name: 'Acme Corporation',
        avatarUrl: 'https://avatars.example/acme',
      },
    });
    expect(first.people).toEqual({
      mona: {
        login: 'mona',
        name: 'Mona Lisa Octocat',
        avatarUrl: 'https://avatars.example/mona',
      },
    });
    // Only accounts that appear in the list are looked up, once each, and the answers are reused.
    await svc.list();
    expect(
      calls.filter((c) => c.url.startsWith('https://api.github.com')),
    ).toHaveLength(2);
  });

  it('asks for a GitHub login when there is no token, without calling out', async () => {
    const { svc, calls } = service({}, null);
    await expectCode(svc.list(), 'NO_GITHUB_TOKEN');
    expect(calls).toHaveLength(0);
  });

  it('never sends the token over plain HTTP to another host', async () => {
    const { svc, calls } = service({}, 'tok', 'http://share.example');
    await expectCode(svc.list(), 'UNREACHABLE');
    expect(calls).toHaveLength(0);
    expect(isSafeForToken('http://localhost:5173')).toBe(true);
    expect(isSafeForToken('https://share.example')).toBe(true);
  });

  it('maps service answers to reasons the UI can show', async () => {
    const answers: Array<[number, string]> = [
      [401, 'TOKEN_REJECTED'],
      [404, 'NOT_FOUND'],
      [410, 'EXPIRED'],
      [500, 'UNEXPECTED'],
    ];
    for (const [status, code] of answers) {
      const { svc } = service({
        '/api/topics/t1': () => json({ ok: false, error: 'nope' }, status),
      });
      await expectCode(svc.fetch('t1'), code);
    }
  });

  it('fetches a topic and inlines stored images as base64', async () => {
    const { svc, calls } = service({
      '/api/topics/t1': () =>
        json({
          ok: true,
          org: 'acme',
          publishedBy: 'octocat',
          expiresAt: '2026-12-06T00:00:00.000Z',
          topic: {
            id: 't1',
            title: 'One',
            description: '![a](asset://a) ![b](asset://b) ![c](asset://c)',
            createdAt: 'c',
            updatedAt: 'u',
            assets: [
              { id: 'a', mime: 'image/png', alt: 'shot' },
              { id: 'b', mime: 'image/png', url: 'https://cdn.example/b.png' },
              { id: 'c', mime: 'image/png' },
            ],
          },
        }),
      '/api/topics/t1/assets/a': () =>
        new Response(Buffer.from('PNGDATA'), {
          headers: { 'content-type': 'image/png' },
        }),
      // An asset that is not an image is dropped rather than inlined.
      '/api/topics/t1/assets/c': () =>
        new Response('<svg/>', {
          headers: { 'content-type': 'image/svg+xml' },
        }),
    });
    const detail = await svc.fetch('t1');
    expect(detail.org).toBe('acme');
    expect(detail.publishedBy).toBe('octocat');
    // GitHub was not reachable in this test, so logins stand in for names.
    expect(detail.orgName).toBe('acme');
    expect(detail.publishedByName).toBe('octocat');
    expect(detail.topic.assets).toEqual([
      {
        id: 'a',
        mime: 'image/png',
        data: Buffer.from('PNGDATA').toString('base64'),
        alt: 'shot',
      },
      {
        id: 'b',
        mime: 'image/png',
        url: 'https://cdn.example/b.png',
        alt: undefined,
      },
    ]);
    // The hosted image is not fetched; every request that is made is authorized.
    expect(calls.map((c) => c.url)).not.toContain(
      'https://share.example/api/topics/t1/assets/b',
    );
    expect(calls.every((c) => c.authorization === 'Bearer tok')).toBe(true);
    // The token goes only to the sharing service and to GitHub.
    expect(
      calls.every(
        (c) =>
          c.url.startsWith('https://share.example/') ||
          c.url.startsWith('https://api.github.com/'),
      ),
    ).toBe(true);
  });

  it('resolves a topic’s references against the sharing service', async () => {
    const { svc, calls } = service({
      '/api/topics/t1': () =>
        json({
          ok: true,
          org: 'acme',
          topic: {
            id: 't1',
            title: 'One',
            createdAt: 'c',
            updatedAt: 'u',
            subsystemModels: [{ modelId: 'sg-1' }, { modelId: 'sg-gone' }],
            references: [
              { kind: 'c4-sketch', sketchId: 'c4s-a-b' },
              { kind: 'topic', topicId: 't2' },
              // A topic cannot reference itself, and unknown kinds are ignored.
              { kind: 'topic', topicId: 't1' },
              { kind: 'drawing', drawingId: 'd1' },
            ],
          },
        }),
      '/api/models/sg-1': () => json({ ok: true, model: { title: 'Model' } }),
      '/api/sketches/c4s-a-b': () =>
        json({ ok: true, sketch: { title: 'Sketch' } }),
      '/api/topics/t2': () => json({ ok: true, topic: { title: 'Two' } }),
    });
    const detail = await svc.fetch('t1');
    expect(detail.references).toEqual([
      { kind: 'model', id: 'sg-1', title: 'Model' },
      // Not shared with this reader: listed, but with no title to open.
      { kind: 'model', id: 'sg-gone', title: null },
      { kind: 'sketch', id: 'c4s-a-b', title: 'Sketch' },
      { kind: 'topic', id: 't2', title: 'Two' },
    ]);
    expect(detail.topic.subsystemModels).toEqual([
      { modelId: 'sg-1' },
      { modelId: 'sg-gone' },
    ]);
    expect(detail.topic.references).toEqual([
      { kind: 'c4-sketch', sketchId: 'c4s-a-b' },
      { kind: 'topic', topicId: 't2' },
    ]);
    expect(calls.every((c) => c.authorization === 'Bearer tok')).toBe(true);
  });
});
