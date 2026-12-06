/**
 * Read-only access to the Neon API as whoever is logged in to the Neon CLI on
 * this computer.
 *
 * The CLI is asked to make each request (`neon api <path>`), so the login
 * never leaves it: this process holds no Neon token, and the CLI refreshes
 * its own session. What comes back is turned into a `Response`, which lets
 * the shared checks run over it as if it were `fetch`.
 *
 * The CLI is usually run through `npx` and so is often not on PATH. `npx` is
 * tried only when a Neon login exists on this computer, so opening a sketch
 * never downloads the CLI for someone who has never used it. `CI` is set for
 * the child so a login that has lapsed is an error, never a browser window.
 */

import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { electronCLI } from '../electron-cli-bridge';
import { getProcessPath } from '../utils/processPath';

const NEON_API = 'https://console.neon.tech/api/v2';

/** Where the Neon CLI keeps a login, under its current and former names. */
export function neonLoginPaths(
  env: NodeJS.ProcessEnv = process.env,
  home: string = homedir(),
): string[] {
  const config = env.XDG_CONFIG_HOME?.trim() || join(home, '.config');
  return [
    join(config, 'neon', 'credentials.json'),
    join(config, 'neon', 'profiles.json'),
    join(config, 'neonctl', 'credentials.json'),
  ];
}

/**
 * The answer of `neon api <path> --include`: a status line, headers, a blank
 * line, then the body. Null when the output is not that, which is what the
 * CLI prints when it could not make the request at all.
 */
export function responseFromNeonCli(stdout: string): Response | null {
  const text = stdout.replace(/\r\n/g, '\n');
  const start = text.search(/^HTTP \d{3}\b/m);
  if (start < 0) return null;
  const answer = text.slice(start);
  const status = Number(answer.slice(5, 8));
  if (status < 200 || status > 599) return null;
  const gap = answer.indexOf('\n\n');
  const body = gap < 0 ? '' : answer.slice(gap + 2).trim();
  return new Response(status === 204 || status === 304 ? null : body, {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

type Run = (args: string[]) => Promise<string | null>;

/**
 * A `fetch` that only reads the Neon API, through the CLI. Anything else — a
 * different host, a method other than GET — is refused without running it.
 */
export function createNeonCliFetch(run: Run): typeof fetch {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    const method = (init?.method ?? 'GET').toUpperCase();
    if (!url.startsWith(`${NEON_API}/`) || method !== 'GET') {
      throw new Error('only reads of the Neon API go through the Neon CLI');
    }
    const stdout = await run([
      'api',
      url.slice(NEON_API.length),
      '--method',
      'GET',
      '--include',
    ]);
    const response = stdout === null ? null : responseFromNeonCli(stdout);
    if (!response) throw new Error('the Neon CLI could not make the request');
    return response;
  }) as typeof fetch;
}

async function execute(
  command: string,
  args: string[],
  timeout: number,
): Promise<string | null> {
  try {
    const result = await electronCLI.execute(command, args, {
      cwd: homedir(),
      env: {
        ...process.env,
        PATH: getProcessPath(),
        CI: '1',
      } as Record<string, string>,
      timeout,
    });
    // An HTTP error exits non-zero with the response still on stdout.
    return typeof result.stdout === 'string' ? result.stdout : null;
  } catch {
    // Not installed, not on PATH, or timed out.
    return null;
  }
}

/**
 * A `fetch` over the Neon CLI's login, or null when there is no Neon login on
 * this computer to use.
 */
export async function getNeonCliFetch(): Promise<typeof fetch | null> {
  const loggedIn =
    Boolean(process.env.NEON_API_KEY) ||
    neonLoginPaths().some((path) => existsSync(path));
  if (!loggedIn) return null;
  await electronCLI.initialize();
  /** Whichever way of starting the CLI answered first is kept. */
  let direct: boolean | undefined;
  return createNeonCliFetch(async (args) => {
    if (direct !== false) {
      const answer = await execute('neon', args, 30_000);
      if (answer !== null && responseFromNeonCli(answer)) {
        direct = true;
        return answer;
      }
      if (direct) return answer;
      direct = false;
    }
    return execute('npx', ['--yes', 'neon', ...args], 90_000);
  });
}
