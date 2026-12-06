/** @jest-environment node */
jest.mock('../electron-cli-bridge', () => ({
  electronCLI: { initialize: jest.fn(), execute: jest.fn() },
}));
jest.mock('../utils/processPath', () => ({ getProcessPath: () => '/usr/bin' }));
jest.mock('node:fs', () => ({ existsSync: jest.fn() }));

import { existsSync } from 'node:fs';
import { electronCLI } from '../electron-cli-bridge';
import {
  createNeonCliFetch,
  getNeonCliFetch,
  responseFromNeonCli,
} from './neonCli';

const execute = electronCLI.execute as jest.Mock;
const exists = existsSync as jest.Mock;
const URL_PROJECTS = 'https://console.neon.tech/api/v2/projects?limit=1';
const answer = (status: string, body: unknown) =>
  `HTTP ${status}\ncontent-type: application/json\ndate: now\n\n${JSON.stringify(body, null, 2)}\n`;

beforeEach(() => {
  execute.mockReset();
  exists.mockReset();
  delete process.env.NEON_API_KEY;
});

describe('responseFromNeonCli', () => {
  it('reads the status and the body, for answers and for errors', async () => {
    const ok = responseFromNeonCli(answer('200 OK', { projects: [] }));
    expect(ok?.status).toBe(200);
    expect(await ok?.json()).toEqual({ projects: [] });

    const refused = responseFromNeonCli(
      `notice\n${answer('400 Bad Request', { message: 'org_id is required' })}`,
    );
    expect(refused?.status).toBe(400);
    expect(await refused?.json()).toEqual({ message: 'org_id is required' });
  });

  it('is null for anything that is not an API answer', () => {
    expect(responseFromNeonCli('ERROR: Not signed in')).toBeNull();
    expect(responseFromNeonCli('')).toBeNull();
  });
});

describe('createNeonCliFetch', () => {
  it('asks the CLI for the path and query, as a read', async () => {
    const run = jest.fn(async () => answer('200 OK', { projects: [] }));
    const response = await createNeonCliFetch(run)(URL_PROJECTS, {
      headers: { Authorization: 'Bearer ignored' },
    });
    expect(response.status).toBe(200);
    expect(run).toHaveBeenCalledWith([
      'api',
      '/projects?limit=1',
      '--method',
      'GET',
      '--include',
    ]);
  });

  it('refuses writes and other hosts without running anything', async () => {
    const run = jest.fn();
    const neonFetch = createNeonCliFetch(run);
    await expect(neonFetch(URL_PROJECTS, { method: 'POST' })).rejects.toThrow();
    await expect(
      neonFetch('https://example.com/api/v2/projects'),
    ).rejects.toThrow();
    expect(run).not.toHaveBeenCalled();
  });

  it('fails when the CLI could not make the request', async () => {
    const neonFetch = createNeonCliFetch(async () => 'ERROR: Not signed in');
    await expect(neonFetch(URL_PROJECTS)).rejects.toThrow();
  });
});

describe('getNeonCliFetch', () => {
  it('is null, and runs nothing, for someone who has never used Neon', async () => {
    exists.mockReturnValue(false);
    expect(await getNeonCliFetch()).toBeNull();
    expect(execute).not.toHaveBeenCalled();
  });

  it('uses neon from PATH when it is there, with prompts off', async () => {
    exists.mockReturnValue(true);
    execute.mockResolvedValue({
      success: true,
      stdout: answer('200 OK', { projects: [] }),
    });
    const neonFetch = await getNeonCliFetch();
    expect((await neonFetch?.(URL_PROJECTS))?.status).toBe(200);
    expect(execute).toHaveBeenCalledTimes(1);
    expect(execute.mock.calls[0][0]).toBe('neon');
    expect(execute.mock.calls[0][2].env.CI).toBe('1');
  });

  it('falls back to npx, and keeps using it', async () => {
    exists.mockReturnValue(true);
    execute.mockImplementation(async (command: string) => {
      if (command === 'neon') throw new Error('ENOENT');
      // An HTTP error exits non-zero with the answer still on stdout.
      return {
        success: false,
        stdout: answer('400 Bad Request', { message: 'org_id is required' }),
      };
    });
    const neonFetch = await getNeonCliFetch();
    expect((await neonFetch?.(URL_PROJECTS))?.status).toBe(400);
    expect((await neonFetch?.(URL_PROJECTS))?.status).toBe(400);
    expect(execute.mock.calls.map((call) => call[0])).toEqual([
      'neon',
      'npx',
      'npx',
    ]);
    expect(execute.mock.calls[1][1].slice(0, 3)).toEqual([
      '--yes',
      'neon',
      'api',
    ]);
  });
});
