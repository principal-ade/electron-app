/**
 * Live deployment state for the containers a C4 sketch declares.
 *
 * A sketch names what is meant to run (`cloudflare:worker:topic-share`); this
 * asks the provider whether it does. The checks themselves are shared with
 * Studio (`@principal-ai/subsystems-core`); what is local here is where the
 * credential comes from and how long an answer is remembered.
 *
 * The credential is the wrangler login already on this computer, read by
 * asking wrangler (`wrangler auth token`), which also refreshes it. Nothing is
 * stored: the token is held in memory for a few minutes and only ever sent to
 * the Cloudflare API, and observations are remembered until the app quits.
 * Every request is a read.
 */

import {
  observeCloudflare,
  resolveCloudflareAccount,
  withoutUnknownOverwrites,
  type InfraDeploymentObservation,
} from '@principal-ai/subsystems-core';
import type {
  DeploymentCheckResult,
  DeploymentProviderStatus,
} from '../../shared/tipc/c4SketchRouterTypes';

/** An answer younger than this is reused instead of asking again. */
const FRESH_MS = 5 * 60_000;
/** How long a token and its accounts are kept before wrangler is asked again. */
const CREDENTIAL_MS = 10 * 60_000;
const MAX_KEYS = 200;
/** A login that sees more accounts than this is checked against the first few. */
const MAX_ACCOUNTS = 5;
const KEY_SHAPE = /^[a-z0-9_-]{1,40}:[a-z0-9_-]{1,60}:[^\s]{1,200}$/;

const NOT_LOGGED_IN =
  'No Cloudflare login on this computer. Run `npx wrangler login`, then connect.';

export interface DeploymentObservationDeps {
  /** The Cloudflare token of whoever is logged in to wrangler here, or null. */
  getCloudflareToken: () => Promise<string | null>;
  fetch: typeof fetch;
  now: () => Date;
}

interface Credential {
  token: string;
  accounts: Array<{ id: string; name?: string }>;
  expires: number;
}

/** Which of two answers about one resource says more. */
const RANK: Record<InfraDeploymentObservation['status'], number> = {
  deployed: 2,
  unknown: 1,
  'not-found': 0,
};

export class DeploymentObservationService {
  private readonly deps: DeploymentObservationDeps;
  private readonly known = new Map<string, InfraDeploymentObservation>();
  private credential: Credential | null = null;
  private status: DeploymentProviderStatus = {
    provider: 'cloudflare',
    connected: false,
  };
  /** One check at a time: two tabs opening together share an answer. */
  private running: Promise<void> = Promise.resolve();

  constructor(deps: Partial<DeploymentObservationDeps> = {}) {
    this.deps = {
      // Loaded on first use: the CLI bridge pulls in Electron-only modules.
      getCloudflareToken:
        deps.getCloudflareToken ??
        (async () =>
          (await import('./wranglerLogin')).getWranglerCloudflareToken()),
      fetch: deps.fetch ?? ((input, init) => fetch(input, init)),
      now: deps.now ?? (() => new Date()),
    };
  }

  /**
   * What is known about the named resources, looking again when an answer is
   * missing or stale, or when `force` asks for it.
   */
  async observe(
    resourceKeys: readonly unknown[],
    options: { force?: boolean } = {},
  ): Promise<DeploymentCheckResult> {
    const keys = [
      ...new Set(
        resourceKeys.filter(
          (key): key is string =>
            typeof key === 'string' &&
            KEY_SHAPE.test(key) &&
            key.startsWith('cloudflare:'),
        ),
      ),
    ].slice(0, MAX_KEYS);
    if (keys.length === 0) return { observations: [], providers: [] };

    const run = this.running.then(() => this.check(keys, options.force));
    this.running = run.catch(() => undefined);
    await run;
    return {
      observations: keys.flatMap((key) => this.known.get(key) ?? []),
      providers: [{ ...this.status }],
    };
  }

  private async check(keys: string[], force = false): Promise<void> {
    const now = this.deps.now().getTime();
    const stale = keys.filter((key) => {
      const seen = this.known.get(key);
      return !seen || now - Date.parse(seen.observedAt) > FRESH_MS;
    });
    // Not connected is retried on every open: logging in happens elsewhere.
    if (!force && stale.length === 0 && this.status.connected) return;

    const credential = await this.resolveCredential(force);
    if (!credential) return;

    const merged = new Map<string, InfraDeploymentObservation>();
    const failures = new Set<string>();
    for (const account of credential.accounts) {
      const seen = await observeCloudflare(
        force ? keys : stale,
        { token: credential.token, accountId: account.id },
        { fetch: this.deps.fetch, now: this.deps.now },
      );
      if (seen.failure) failures.add(seen.failure);
      for (const observation of seen.observations) {
        const held = merged.get(observation.resourceKey);
        if (!held || RANK[observation.status] > RANK[held.status]) {
          merged.set(observation.resourceKey, observation);
        }
      }
    }
    // A resource found in one account is not a failure of the others.
    const unresolved = [...merged.values()].some(
      (observation) => observation.status === 'unknown',
    );
    const kept = withoutUnknownOverwrites(
      [...merged.values()],
      new Set(this.known.keys()),
    );
    for (const observation of kept) {
      this.known.set(observation.resourceKey, observation);
    }
    // Named only when there is one: several accounts have no single name.
    const account =
      credential.accounts.length === 1
        ? credential.accounts[0]?.name
        : undefined;
    this.status = {
      provider: 'cloudflare',
      connected: true,
      ...(account ? { account } : {}),
      checkedAt: this.deps.now().toISOString(),
      ...(unresolved && failures.size > 0
        ? { error: [...failures].join('; ') }
        : {}),
    };
  }

  /** The token and the accounts it can read, or null with the reason in `status`. */
  private async resolveCredential(force: boolean): Promise<Credential | null> {
    const now = this.deps.now().getTime();
    if (!force && this.credential && this.credential.expires > now) {
      return this.credential;
    }
    this.credential = null;
    let token: string | null = null;
    try {
      token = await this.deps.getCloudflareToken();
    } catch {
      token = null;
    }
    if (!token) {
      this.status = {
        provider: 'cloudflare',
        connected: false,
        error: NOT_LOGGED_IN,
      };
      return null;
    }
    const resolved = await resolveCloudflareAccount(
      { token },
      { fetch: this.deps.fetch },
    );
    let accounts: Credential['accounts'];
    if (resolved.ok) {
      accounts = [
        {
          id: resolved.accountId,
          ...(resolved.account ? { name: resolved.account } : {}),
        },
      ];
    } else if (resolved.accounts?.length) {
      // A resource key does not say which account it is in, so each is asked.
      accounts = resolved.accounts.slice(0, MAX_ACCOUNTS);
    } else {
      this.status = {
        provider: 'cloudflare',
        connected: false,
        error: resolved.error,
      };
      return null;
    }
    this.credential = { token, accounts, expires: now + CREDENTIAL_MS };
    return this.credential;
  }
}

export const deploymentObservationService = new DeploymentObservationService();
