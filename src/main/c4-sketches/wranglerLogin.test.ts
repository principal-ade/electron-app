/** @jest-environment node */
jest.mock('../electron-cli-bridge', () => ({
  electronCLI: { initialize: jest.fn(), execute: jest.fn() },
}));
jest.mock('../utils/processPath', () => ({ getProcessPath: () => '/usr/bin' }));
jest.mock('node:fs', () => ({ existsSync: jest.fn() }));

import { existsSync } from 'node:fs';
import { electronCLI } from '../electron-cli-bridge';
import {
  getWranglerCloudflareToken,
  tokenFromWranglerOutput,
} from './wranglerLogin';

const TOKEN = `${'x'.repeat(40)}.${'y'.repeat(40)}`;
const answer = JSON.stringify({ type: 'oauth', token: TOKEN });
const execute = electronCLI.execute as jest.Mock;
const exists = existsSync as jest.Mock;

beforeEach(() => {
  execute.mockReset();
  exists.mockReset();
  delete process.env.CLOUDFLARE_API_TOKEN;
});

describe('tokenFromWranglerOutput', () => {
  it('reads the JSON answer, alone or after notices', () => {
    expect(tokenFromWranglerOutput(answer)).toBe(TOKEN);
    expect(tokenFromWranglerOutput(`update available\n${answer}\n`)).toBe(
      TOKEN,
    );
    expect(tokenFromWranglerOutput('Not logged in')).toBeNull();
  });
});

describe('getWranglerCloudflareToken', () => {
  it('uses wrangler from PATH when it is there', async () => {
    execute.mockResolvedValue({ success: true, stdout: answer });
    expect(await getWranglerCloudflareToken()).toBe(TOKEN);
    expect(execute).toHaveBeenCalledTimes(1);
    expect(execute.mock.calls[0].slice(0, 2)).toEqual([
      'wrangler',
      ['auth', 'token', '--json'],
    ]);
  });

  it('falls back to npx only when a wrangler login exists here', async () => {
    execute
      .mockRejectedValueOnce(new Error('ENOENT'))
      .mockResolvedValueOnce({ success: true, stdout: answer });
    exists.mockReturnValue(true);
    expect(await getWranglerCloudflareToken()).toBe(TOKEN);
    expect(execute.mock.calls[1].slice(0, 2)).toEqual([
      'npx',
      ['--yes', 'wrangler', 'auth', 'token', '--json'],
    ]);
  });

  it('never runs npx for someone who has not used wrangler', async () => {
    execute.mockRejectedValue(new Error('ENOENT'));
    exists.mockReturnValue(false);
    expect(await getWranglerCloudflareToken()).toBeNull();
    expect(execute).toHaveBeenCalledTimes(1);
  });
});
