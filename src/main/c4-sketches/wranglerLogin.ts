/**
 * The Cloudflare credential of whoever is logged in to wrangler on this
 * computer, the way `ghCliToken` reads the GitHub one.
 *
 * wrangler is asked for it (`wrangler auth token --json`) rather than its
 * config file being read: an OAuth login lasts an hour, and only wrangler can
 * refresh it without breaking the login for wrangler itself.
 *
 * wrangler is usually run through `npx` and so is often not on PATH. `npx` is
 * tried only when a wrangler login exists on this computer, so opening a
 * sketch never downloads wrangler for someone who has never used it.
 */

import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { parseWranglerAuthToken } from '@principal-ai/subsystems-core';
import { electronCLI } from '../electron-cli-bridge';
import { getProcessPath } from '../utils/processPath';

const ARGS = ['auth', 'token', '--json'];

/** Where wrangler keeps a login, across the platforms and layouts it has used. */
export function wranglerLoginPaths(
  env: NodeJS.ProcessEnv = process.env,
  home: string = homedir(),
): string[] {
  const file = join('.wrangler', 'config', 'default.toml');
  return [
    join(home, file),
    join(home, 'Library', 'Preferences', file),
    join(env.XDG_CONFIG_HOME?.trim() || join(home, '.config'), file),
    ...(env.APPDATA ? [join(env.APPDATA, 'xdg.config', file)] : []),
  ];
}

/** wrangler's JSON answer, alone or as the last line after any notices. */
export function tokenFromWranglerOutput(stdout: string): string | null {
  const whole = parseWranglerAuthToken(stdout);
  if (whole) return whole.token;
  const lastObject = stdout.lastIndexOf('{');
  return lastObject > 0
    ? (parseWranglerAuthToken(stdout.slice(lastObject))?.token ?? null)
    : null;
}

async function ask(
  command: string,
  args: string[],
  timeout: number,
): Promise<string | null> {
  try {
    const result = await electronCLI.execute(command, args, {
      cwd: homedir(),
      env: { ...process.env, PATH: getProcessPath() } as Record<string, string>,
      timeout,
    });
    return result.success ? tokenFromWranglerOutput(result.stdout) : null;
  } catch {
    // Not installed, not on PATH, or timed out.
    return null;
  }
}

export async function getWranglerCloudflareToken(): Promise<string | null> {
  await electronCLI.initialize();
  const onPath = await ask('wrangler', ARGS, 20_000);
  if (onPath) return onPath;
  const loggedIn =
    Boolean(process.env.CLOUDFLARE_API_TOKEN) ||
    wranglerLoginPaths().some((path) => existsSync(path));
  if (!loggedIn) return null;
  return ask('npx', ['--yes', 'wrangler', ...ARGS], 90_000);
}
