import { act, renderHook, waitFor } from '@testing-library/react';
import type { C4Model } from '@principal-ai/subsystems-react';
import { C4SketchService } from '../main-process-api/C4SketchService';
import { ShellService } from '../main-process-api/ShellService';
import {
  deploymentResourceKeys,
  useSketchDeployments,
} from './useSketchDeployments';

jest.mock('../main-process-api/C4SketchService', () => ({
  C4SketchService: { observeDeployments: jest.fn() },
}));
jest.mock('../main-process-api/ShellService', () => ({
  ShellService: { openExternal: jest.fn() },
}));

const observe = C4SketchService.observeDeployments as jest.Mock;
const KEY = 'cloudflare:worker:api';

const model = {
  nodes: [
    {
      id: 'api',
      label: 'API',
      kind: 'container',
      state: 'proposed',
      containerKind: 'application',
      technology: 'Worker',
      deployment: {
        resourceKey: KEY,
        provider: 'cloudflare',
        resourceType: 'worker',
        name: 'api',
      },
    },
    { id: 'user', label: 'User', kind: 'person', state: 'proposed' },
  ],
} as unknown as Pick<C4Model, 'nodes'>;

const seen = {
  observations: [
    {
      resourceKey: KEY,
      status: 'deployed',
      observedAt: '2026-12-05T12:00:00.000Z',
      source: 'cloudflare-api',
    },
  ],
  providers: [{ provider: 'cloudflare', connected: true, account: 'Acme' }],
};

beforeEach(() => {
  observe.mockReset();
  (ShellService.openExternal as jest.Mock).mockReset();
});

it('collects the resource keys containers are anchored to', () => {
  expect(deploymentResourceKeys(model)).toEqual([KEY]);
  expect(deploymentResourceKeys(null)).toEqual([]);
});

it('checks when the sketch opens and again, forced, on request', async () => {
  observe.mockResolvedValue(seen);
  const { result } = renderHook(() => useSketchDeployments(model));

  await waitFor(() => expect(result.current.deployments?.size).toBe(1));
  expect(observe).toHaveBeenCalledWith([KEY], { force: false });
  expect(result.current.providers?.status.get('cloudflare')).toEqual({
    connected: true,
    account: 'Acme',
  });

  act(() => result.current.providers?.onCheck?.('cloudflare'));
  await waitFor(() =>
    expect(observe).toHaveBeenLastCalledWith([KEY], { force: true }),
  );
});

it('asks nothing for a sketch that declares no deployments', () => {
  const { result } = renderHook(() => useSketchDeployments({ nodes: [] }));
  expect(observe).not.toHaveBeenCalled();
  expect(result.current.providers).toBeUndefined();
});

it('opens only web links outside the app', () => {
  observe.mockResolvedValue(seen);
  const { result } = renderHook(() => useSketchDeployments({ nodes: [] }));
  const request = { kind: 'live', elementId: 'api', resourceKey: KEY } as const;
  result.current.onOpenExternal({ ...request, url: 'file:///etc/passwd' });
  expect(ShellService.openExternal).not.toHaveBeenCalled();
  result.current.onOpenExternal({ ...request, url: 'https://api.example.com' });
  expect(ShellService.openExternal).toHaveBeenCalledWith(
    'https://api.example.com',
  );
});
