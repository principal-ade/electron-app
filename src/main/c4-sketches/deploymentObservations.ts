/**
 * Live deployment state for the containers a C4 sketch declares.
 *
 * A sketch names what is meant to run (`cloudflare:worker:topic-share`,
 * `neon:database:openbot`); this asks the provider whether it does. The checks
 * themselves are shared with Studio (`@principal-ai/subsystems-core`); what is
 * local here is where the credential comes from and how long an answer is
 * remembered.
 *
 * The credential is the CLI login already on this computer. For Cloudflare,
 * wrangler is asked for its token (`wrangler auth token`), which it also
 * refreshes; the token is held in memory for a few minutes and only ever sent
 * to the Cloudflare API. For Neon, the Neon CLI makes each request itself, so
 * no Neon token reaches this process. Nothing is stored: observations are
 * remembered until the app quits. Every request is a read.
 */

import {
  observeCloudflare,
  observeNeon,
  resolveCloudflareAccount,
  resolveNeonAccount,
  withoutUnknownOverwrites,
  type InfraDeploymentObservation,
  type InfraObserveResult,
} from '@principal-ai/subsystems-core';
import type {
  DeploymentCheckResult,
  DeploymentProviderStatus,
} from '../../shared/tipc/c4SketchRouterTypes';

/** An answer younger than this is reused instead of asking again. */
const FRESH_MS = 5 * 60_000;
/** How long a login and its accounts are kept before the CLI is asked again. */
const CREDENTIAL_MS = 10 * 60_000;
const MAX_KEYS = 200;
/** A login that sees more accounts than this is checked against the first few. */
const MAX_ACCOUNTS = 5;
const KEY_SHAPE = /^[a-z0-9_-]{1,40}:[a-z0-9_-]{1,60}:[^\s]{1,200}$/;

const PROVIDERS = ['cloudflare', 'neon'] as const;
type Provider = (typeof PROVIDERS)[number];

const NOT_LOGGED_IN: Record<Provider, string> = {
  cloudflare:
    'No Cloudflare login on this computer. Run `npx wrangler login`, then connect.',
  neon: 'No Neon login on this computer. Run `npx neon login`, then connect.',
};

export interface DeploymentObservationDeps {
  /** The Cloudflare token of whoever is logged in to wrangler here, or null. */
  getCloudflareToken: () => Promise<string | null>;
  /** A `fetch` that reads the Neon API as the Neon CLI's login, or null. */
  getNeonFetch: () => Promise<typeof fetch | null>;
  fetch: typeof fetch;
  now: () => Date;
}

/** A login that answered, and the accounts or organizations it can read. */
interface Credential {
  accounts: Array<{ id?: string; name?: string }>;
  /** Ask about these keys in one of the accounts. */
  observe: (
    keys: readonly string[],
    account: { id?: string },
  ) => Promise<InfraObserveResult>;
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
  private readonly credentials = new Map<Provider, Credential>();
  private readonly status = new Map<Provider, DeploymentProviderStatus>();
  /** One check at a time: two tabs opening together share an answer. */
  private running: Promise<void> = Promise.resolve();

  constructor(deps: Partial<DeploymentObservationDeps> = {}) {
    this.deps = {
      // Loaded on first use: the CLI bridge pulls in Electron-only modules.
      getCloudflareToken:
        deps.getCloudflareToken ??
        (async () =>
          (await import('./wranglerLogin')).getWranglerCloudflareToken()),
      getNeonFetch:
        deps.getNeonFetch ??
        (async () => (await import('./neonCli')).getNeonCliFetch()),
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
            PROVIDERS.some((provider) => key.startsWith(`${provider}:`)),
        ),
      ),
    ].slice(0, MAX_KEYS);
    if (keys.length === 0) return { observations: [], providers: [] };

    const asked = PROVIDERS.filter((provider) =>
      keys.some((key) => key.startsWith(`${provider}:`)),
    );
    const run = this.running.then(async () => {
      for (const provider of asked) {
        await this.check(
          provider,
          keys.filter((key) => key.startsWith(`${provider}:`)),
          options.force,
        );
      }
    });
    this.running = run.catch(() => undefined);
    await run;
    return {
      observations: keys.flatMap((key) => this.known.get(key) ?? []),
      providers: asked.map((provider) => ({
        ...(this.status.get(provider) ?? { provider, connected: false }),
      })),
    };
  }

  private async check(
    provider: Provider,
    keys: string[],
    force = false,
  ): Promise<void> {
    const now = this.deps.now().getTime();
    const stale = keys.filter((key) => {
      const seen = this.known.get(key);
      return !seen || now - Date.parse(seen.observedAt) > FRESH_MS;
    });
    // Not connected is retried on every open: logging in happens elsewhere.
    if (!force && stale.length === 0 && this.status.get(provider)?.connected) {
      return;
    }

    const credential = await this.resolveCredential(provider, force);
    if (!credential) return;

    const merged = new Map<string, InfraDeploymentObservation>();
    const failures = new Set<string>();
    for (const account of credential.accounts) {
      const seen = await credential.observe(force ? keys : stale, account);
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
    this.status.set(provider, {
      provider,
      connected: true,
      ...(account ? { account } : {}),
      checkedAt: this.deps.now().toISOString(),
      ...(unresolved && failures.size > 0
        ? { error: [...failures].join('; ') }
        : {}),
    });
  }

  /** The login and what it can read, or null with the reason in `status`. */
  private async resolveCredential(
    provider: Provider,
    force: boolean,
  ): Promise<Credential | null> {
    const now = this.deps.now().getTime();
    const held = this.credentials.get(provider);
    if (!force && held && held.expires > now) return held;
    this.credentials.delete(provider);

    let connected: Omit<Credential, 'expires'> | { error: string };
    try {
      connected =
        provider === 'neon'
          ? await this.connectNeon()
          : await this.connectCloudflare();
    } catch {
      connected = { error: NOT_LOGGED_IN[provider] };
    }
    if ('error' in connected) {
      this.status.set(provider, {
        provider,
        connected: false,
        error: connected.error,
      });
      return null;
    }
    const credential = { ...connected, expires: now + CREDENTIAL_MS };
    this.credentials.set(provider, credential);
    return credential;
  }

  private async connectCloudflare(): Promise<
    Omit<Credential, 'expires'> | { error: string }
  > {
    const token = await this.deps.getCloudflareToken();
    if (!token) return { error: NOT_LOGGED_IN.cloudflare };
    const { fetch: doFetch, now } = this.deps;
    const resolved = await resolveCloudflareAccount(
      { token },
      { fetch: doFetch },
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
      return { error: resolved.error };
    }
    return {
      accounts,
      observe: (keys, account) =>
        observeCloudflare(
          keys,
          { token, accountId: account.id ?? '' },
          { fetch: doFetch, now },
        ),
    };
  }

  private async connectNeon(): Promise<
    Omit<Credential, 'expires'> | { error: string }
  > {
    const neonFetch = await this.deps.getNeonFetch();
    if (!neonFetch) return { error: NOT_LOGGED_IN.neon };
    // The CLI signs each request itself; this value is never sent anywhere.
    const token = 'neon-cli-login';
    const resolved = await resolveNeonAccount({ token }, { fetch: neonFetch });
    let accounts: Credential['accounts'];
    if (resolved.ok) {
      accounts = [
        {
          ...(resolved.orgId ? { id: resolved.orgId } : {}),
          ...(resolved.account ? { name: resolved.account } : {}),
        },
      ];
    } else if (resolved.accounts?.length) {
      // A resource key does not say which organization it is in.
      accounts = resolved.accounts.slice(0, MAX_ACCOUNTS);
    } else {
      return { error: resolved.error };
    }
    return {
      accounts,
      observe: (keys, account) =>
        observeNeon(
          keys,
          { token, ...(account.id ? { orgId: account.id } : {}) },
          { fetch: neonFetch, now: this.deps.now },
        ),
    };
  }
}

export const deploymentObservationService = new DeploymentObservationService();
