/**
 * Reads topics shared through the topic-share service.
 *
 * Shared topics are read-only here. A topic private to a GitHub organization
 * is readable only by that organization's members, so every request carries
 * the user's GitHub token; the service asks GitHub who it belongs to. The token
 * only ever leaves the machine for the configured HTTPS address.
 */

import type {
  SharedTopicDetail,
  SharedTopicListResult,
  SharedTopicReferenceSummary,
  SharedTopicOrgProfile,
  SharedTopicSummary,
} from '../../shared/tipc/topicRouterTypes';
import type {
  TopicAsset,
  TopicReference,
} from '@principal-ai/subsystems-core/node';

const DEFAULT_TOPIC_SHARE_URL = 'https://topic-share.dev-feed.workers.dev';
const REQUEST_TIMEOUT_MS = 20_000;
/** Images larger than this are left as broken links rather than inlined. */
const MAX_ASSET_BYTES = 8 * 1024 * 1024;
const IMAGE_MIME = /^image\/(png|jpeg|gif|webp)$/;
const GITHUB_API_URL = 'https://api.github.com';
const ORG_LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
/** Display names and avatars change rarely; remember them for an hour. */
const ORG_PROFILE_TTL_MS = 60 * 60_000;

/** Shares that are a single JSON document: a subsystem model or a C4 sketch. */
export type SharedDocumentKind = 'model' | 'sketch';

const DOCUMENT_SEGMENT: Record<SharedDocumentKind, string> = {
  model: 'models',
  sketch: 'sketches',
};

/** A shared model or sketch with who shared it and who may read it. */
export interface SharedDocumentDetail {
  document: Record<string, unknown>;
  org: string | null;
  orgName: string | null;
  publishedBy: string | null;
  publishedByName: string | null;
  expiresAt: string | null;
}

export type SharedTopicsErrorCode =
  | 'NO_GITHUB_TOKEN'
  | 'TOKEN_REJECTED'
  | 'NOT_FOUND'
  | 'EXPIRED'
  | 'UNREACHABLE'
  | 'UNEXPECTED';

export class SharedTopicsError extends Error {
  constructor(
    readonly code: SharedTopicsErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'SharedTopicsError';
  }
}

interface WireTopic {
  id: string;
  title: string;
  description?: string;
  repos?: string[];
  createdAt: string;
  updatedAt: string;
  createdBy?: { githubId: number; githubLogin: string };
  assets?: Array<{ id: string; mime: string; url?: string; alt?: string }>;
  subsystemModels?: Array<{ modelId: string; trailIds?: string[] }>;
  references?: Array<
    { kind: 'c4-sketch'; sketchId: string } | { kind: 'topic'; topicId: string }
  >;
}

/** A shared topic lists at most this many references; the rest are ignored. */
const MAX_REFERENCES = 50;
const REFERENCE_SEGMENT: Record<SharedTopicReferenceSummary['kind'], string> = {
  model: 'models',
  sketch: 'sketches',
  topic: 'topics',
};

export interface SharedTopicsDeps {
  getToken: () => Promise<string | null>;
  fetch: typeof fetch;
  baseUrl: string;
}

function resolveBaseUrl(): string {
  const configured = process.env.TOPIC_SHARE_URL?.trim().replace(/\/+$/, '');
  return configured || DEFAULT_TOPIC_SHARE_URL;
}

/** A GitHub token only travels over HTTPS, or to a service on this computer. */
export function isSafeForToken(url: string): boolean {
  try {
    const { protocol, hostname } = new URL(url);
    return (
      protocol === 'https:' ||
      (protocol === 'http:' &&
        (hostname === 'localhost' || hostname === '127.0.0.1'))
    );
  } catch {
    return false;
  }
}

export class SharedTopicsService {
  private readonly deps: SharedTopicsDeps;
  private readonly orgProfiles = new Map<
    string,
    { profile: SharedTopicOrgProfile; expires: number }
  >();

  constructor(deps: Partial<SharedTopicsDeps> = {}) {
    this.deps = {
      // Loaded on first use: AuthService pulls in Electron-only modules, and
      // this file is also imported by the bridge routes and their tests.
      getToken:
        deps.getToken ??
        (async () =>
          (await import('./AuthService')).authService.getValidToken()),
      fetch: deps.fetch ?? ((input, init) => fetch(input, init)),
      baseUrl: deps.baseUrl ?? resolveBaseUrl(),
    };
  }

  /** Private topics shared with the GitHub organizations the user belongs to. */
  async list(): Promise<SharedTopicListResult> {
    return this.listSegment('topics');
  }

  /** Private subsystem models or C4 sketches shared with the user's organizations. */
  async listDocuments(
    kind: SharedDocumentKind,
  ): Promise<SharedTopicListResult> {
    return this.listSegment(DOCUMENT_SEGMENT[kind]);
  }

  /**
   * One shared subsystem model or C4 sketch, as stored. The caller validates
   * the document before rendering it.
   */
  async fetchDocument(
    kind: SharedDocumentKind,
    id: string,
  ): Promise<SharedDocumentDetail> {
    const token = await this.requireToken();
    const response = await this.request(
      `/api/${DOCUMENT_SEGMENT[kind]}/${encodeURIComponent(id)}`,
      token,
    );
    const body = await this.readJson(response);
    const document = body[kind];
    if (!response.ok || !document || typeof document !== 'object') {
      throw this.errorFor(response.status, body);
    }
    const text = (value: unknown) => (typeof value === 'string' ? value : null);
    const org = text(body.org);
    const publishedBy = text(body.publishedBy);
    const [orgProfile, sharer] = await Promise.all([
      org ? this.githubProfile('orgs', org, token) : null,
      publishedBy ? this.githubProfile('users', publishedBy, token) : null,
    ]);
    return {
      document: document as Record<string, unknown>,
      org,
      orgName: orgProfile?.name ?? null,
      publishedBy,
      publishedByName: sharer?.name ?? null,
      expiresAt: text(body.expiresAt),
    };
  }

  /** List one kind of share; the service answers under the segment's own key. */
  private async listSegment(segment: string): Promise<SharedTopicListResult> {
    const token = await this.requireToken();
    const response = await this.request(`/api/${segment}`, token);
    const body = await this.readJson(response);
    if (!response.ok || !Array.isArray(body[segment])) {
      throw this.errorFor(response.status, body);
    }
    const topics = body[segment] as SharedTopicSummary[];
    const distinct = (values: Array<string | null>) => [
      ...new Set(values.filter((v): v is string => Boolean(v))),
    ];
    const byLogin = (profiles: SharedTopicOrgProfile[]) =>
      Object.fromEntries(profiles.map((profile) => [profile.login, profile]));
    const [orgProfiles, people] = await Promise.all([
      Promise.all(
        distinct(topics.map((topic) => topic.org)).map((login) =>
          this.githubProfile('orgs', login, token),
        ),
      ),
      Promise.all(
        distinct(topics.map((topic) => topic.publishedBy)).map((login) =>
          this.githubProfile('users', login, token),
        ),
      ),
    ]);
    return {
      orgs: Array.isArray(body.orgs) ? (body.orgs as string[]) : [],
      topics,
      orgProfiles: byLogin(orgProfiles),
      people: byLogin(people),
    };
  }

  /**
   * An organization's or person's display name and avatar, from GitHub. Never
   * fails: when GitHub cannot be asked, or the account has no display name,
   * the login and GitHub's avatar redirect stand in.
   */
  private async githubProfile(
    kind: 'orgs' | 'users',
    rawLogin: string,
    token: string,
  ): Promise<SharedTopicOrgProfile> {
    const login = rawLogin.toLowerCase();
    const cacheKey = `${kind}/${login}`;
    const cached = this.orgProfiles.get(cacheKey);
    if (cached && cached.expires > Date.now()) return cached.profile;

    const fallback: SharedTopicOrgProfile = {
      login,
      name: rawLogin,
      avatarUrl: `https://github.com/${encodeURIComponent(login)}.png?size=64`,
    };
    if (!ORG_LOGIN.test(login)) return fallback;
    let profile = fallback;
    try {
      const response = await this.deps.fetch(
        `${GITHUB_API_URL}/${kind}/${login}`,
        {
          headers: {
            authorization: `Bearer ${token}`,
            accept: 'application/vnd.github+json',
          },
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        },
      );
      if (response.ok) {
        const body = await this.readJson(response);
        const text = (value: unknown) =>
          typeof value === 'string' && value.trim() ? value.trim() : null;
        profile = {
          login,
          name: text(body.name) ?? text(body.login) ?? rawLogin,
          avatarUrl: text(body.avatar_url) ?? fallback.avatarUrl,
        };
        this.orgProfiles.set(cacheKey, {
          profile,
          expires: Date.now() + ORG_PROFILE_TTL_MS,
        });
      }
    } catch {
      // Offline or rate-limited: the fallback is good enough to render.
    }
    return profile;
  }

  /**
   * One shared topic. By default its images are inlined as base64 so the
   * renderer needs no token; pass `inlineImages: false` for callers that only
   * want the text (agents reading it through the local bridge).
   */
  async fetch(
    id: string,
    options: { inlineImages?: boolean } = {},
  ): Promise<SharedTopicDetail> {
    const token = await this.requireToken();
    const path = `/api/topics/${encodeURIComponent(id)}`;
    const response = await this.request(path, token);
    const body = await this.readJson(response);
    const wire = body.topic as WireTopic | undefined;
    if (!response.ok || !wire || typeof wire.title !== 'string') {
      throw this.errorFor(response.status, body);
    }

    const assets =
      options.inlineImages === false
        ? (wire.assets ?? []).map((asset) => ({ ...asset }))
        : await Promise.all(
            (wire.assets ?? []).map((asset) =>
              this.inlineAsset(path, asset, token),
            ),
          );
    const text = (value: unknown) => (typeof value === 'string' ? value : null);
    const org = text(body.org);
    const publishedBy = text(body.publishedBy);
    const [orgProfile, sharer, references] = await Promise.all([
      org ? this.githubProfile('orgs', org, token) : null,
      publishedBy ? this.githubProfile('users', publishedBy, token) : null,
      this.resolveReferences(wire, token),
    ]);
    const subsystemModels = references
      .filter((ref) => ref.kind === 'model')
      .map((ref) => ({ modelId: ref.id }));
    const attached: TopicReference[] = [];
    for (const ref of references) {
      if (ref.kind === 'sketch') {
        attached.push({ kind: 'c4-sketch', sketchId: ref.id });
      } else if (ref.kind === 'topic') {
        attached.push({ kind: 'topic', topicId: ref.id });
      }
    }
    return {
      references,
      topic: {
        ...(subsystemModels.length ? { subsystemModels } : {}),
        ...(attached.length ? { references: attached } : {}),
        id: wire.id,
        title: wire.title,
        description: wire.description,
        repos: wire.repos,
        createdAt: wire.createdAt,
        updatedAt: wire.updatedAt,
        createdBy: wire.createdBy,
        assets: assets.filter((asset): asset is TopicAsset => asset !== null),
      },
      org,
      orgName: orgProfile?.name ?? null,
      publishedBy,
      publishedByName: sharer?.name ?? null,
      expiresAt: text(body.expiresAt),
    };
  }

  /**
   * The shares a topic references, each with its title. Ids are looked up on
   * the sharing service only: a shared topic never opens a local artifact that
   * happens to have the same id. A target the reader cannot open (not shared,
   * expired, or private to another organization) comes back with a null title.
   */
  private async resolveReferences(
    wire: WireTopic,
    token: string,
  ): Promise<SharedTopicReferenceSummary[]> {
    const isId = (value: unknown): value is string =>
      typeof value === 'string' && /^[A-Za-z0-9._-]{1,128}$/.test(value);
    const wanted: Array<Pick<SharedTopicReferenceSummary, 'kind' | 'id'>> = [];
    const seen = new Set<string>();
    const add = (kind: SharedTopicReferenceSummary['kind'], id: unknown) => {
      if (!isId(id) || seen.has(`${kind}:${id}`)) return;
      seen.add(`${kind}:${id}`);
      wanted.push({ kind, id });
    };
    for (const ref of Array.isArray(wire.subsystemModels)
      ? wire.subsystemModels
      : []) {
      add('model', ref?.modelId);
    }
    for (const ref of Array.isArray(wire.references) ? wire.references : []) {
      if (ref?.kind === 'c4-sketch') add('sketch', ref.sketchId);
      else if (ref?.kind === 'topic' && ref.topicId !== wire.id) {
        add('topic', ref.topicId);
      }
    }
    return Promise.all(
      wanted.slice(0, MAX_REFERENCES).map(async ({ kind, id }) => {
        let title: string | null = null;
        try {
          const response = await this.request(
            `/api/${REFERENCE_SEGMENT[kind]}/${encodeURIComponent(id)}`,
            token,
          );
          if (response.ok) {
            const body = await this.readJson(response);
            const target = body[kind] as { title?: unknown } | undefined;
            title =
              typeof target?.title === 'string' && target.title.trim()
                ? target.title
                : id;
          }
        } catch {
          // Unreachable for this one reference: show it as unavailable.
        }
        return { kind, id, title };
      }),
    );
  }

  /**
   * Resolve one image to something an `<img>` can show. An image stored by the
   * service needs the token to fetch, which a renderer `<img>` cannot send, so
   * its bytes are inlined as base64. A failed image is dropped, not fatal.
   */
  private async inlineAsset(
    topicPath: string,
    asset: { id: string; mime: string; url?: string; alt?: string },
    token: string,
  ): Promise<TopicAsset | null> {
    if (asset.url) {
      return { id: asset.id, mime: asset.mime, url: asset.url, alt: asset.alt };
    }
    try {
      const response = await this.request(
        `${topicPath}/assets/${encodeURIComponent(asset.id)}`,
        token,
      );
      const mime = (response.headers.get('content-type') ?? '').split(';')[0];
      if (!response.ok || !IMAGE_MIME.test(mime)) return null;
      const bytes = Buffer.from(await response.arrayBuffer());
      if (bytes.byteLength > MAX_ASSET_BYTES) return null;
      return {
        id: asset.id,
        mime,
        data: bytes.toString('base64'),
        alt: asset.alt,
      };
    } catch {
      return null;
    }
  }

  private async requireToken(): Promise<string> {
    const token = await this.deps.getToken();
    if (!token) {
      throw new SharedTopicsError(
        'NO_GITHUB_TOKEN',
        'Shared topics need a GitHub login on this computer. Run `gh auth login`, then refresh.',
      );
    }
    return token;
  }

  private async request(path: string, token: string): Promise<Response> {
    if (!isSafeForToken(this.deps.baseUrl)) {
      throw new SharedTopicsError(
        'UNREACHABLE',
        `Refusing to send a GitHub token to ${this.deps.baseUrl}: the address must be HTTPS.`,
      );
    }
    try {
      return await this.deps.fetch(`${this.deps.baseUrl}${path}`, {
        headers: { authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      if (error instanceof SharedTopicsError) throw error;
      throw new SharedTopicsError(
        'UNREACHABLE',
        'Could not reach the topic sharing service. Check your connection and try again.',
      );
    }
  }

  private async readJson(response: Response): Promise<Record<string, unknown>> {
    try {
      const body: unknown = await response.json();
      return body && typeof body === 'object'
        ? (body as Record<string, unknown>)
        : {};
    } catch {
      return {};
    }
  }

  private errorFor(
    status: number,
    body: Record<string, unknown>,
  ): SharedTopicsError {
    const detail = typeof body.error === 'string' ? body.error : null;
    if (status === 401) {
      return new SharedTopicsError(
        'TOKEN_REJECTED',
        'GitHub did not accept the login on this computer. Run `gh auth login`, then refresh.',
      );
    }
    if (status === 404) {
      return new SharedTopicsError(
        'NOT_FOUND',
        'This was not found among what is shared with you. It may have expired, or it belongs to an organization your GitHub login is not in.',
      );
    }
    if (status === 410) {
      return new SharedTopicsError(
        'EXPIRED',
        'This share has expired. Its author can share it again.',
      );
    }
    return new SharedTopicsError(
      'UNEXPECTED',
      detail ?? `The topic sharing service answered ${status}.`,
    );
  }
}

export const sharedTopicsService = new SharedTopicsService();
