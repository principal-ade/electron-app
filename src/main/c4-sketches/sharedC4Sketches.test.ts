/** @jest-environment node */
jest.mock('../services/AuthService', () => ({
  authService: { getValidToken: jest.fn() },
}));

import { fetchSharedC4Sketch } from './sharedC4Sketches';
import type { SharedDocumentDetail } from '../services/SharedTopicsService';

const meta = {
  org: 'acme',
  orgName: 'Acme',
  publishedBy: 'mona',
  publishedByName: 'Mona',
  expiresAt: null,
};

const sketch = {
  title: 'Shop',
  repoKeys: [],
  createdAt: 'c',
  updatedAt: 'u',
  model: {
    view: 'container',
    system: { id: 'sys', label: 'Shop' },
    nodes: [
      {
        id: 'web',
        label: 'Web',
        kind: 'container',
        state: 'proposed',
        containerKind: 'application',
      },
    ],
    edges: [],
  },
};

const serviceWith = (document: Record<string, unknown>) => ({
  fetchDocument: async (): Promise<SharedDocumentDetail> => ({
    document,
    ...meta,
  }),
});

describe('fetchSharedC4Sketch', () => {
  it('validates the sketch and gives it its share id', async () => {
    const detail = await fetchSharedC4Sketch('c4s-a-b', serviceWith(sketch));
    expect(detail.sketch.id).toBe('c4s-a-b');
    expect(detail.sketch.title).toBe('Shop');
    expect(detail.orgName).toBe('Acme');
  });

  it('refuses a document that is not a renderable sketch', async () => {
    await expect(
      fetchSharedC4Sketch(
        'c4s-a-b',
        serviceWith({
          ...sketch,
          model: {
            ...sketch.model,
            edges: [{ id: 'e', source: 'web', target: 'nope', label: 'x' }],
          },
        }),
      ),
    ).rejects.toMatchObject({ code: 'UNEXPECTED' });
  });
});
