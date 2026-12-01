/**
 * Shared types for the Topic TIPC Router.
 *
 * Method names are prefixed with `topic_` to avoid collisions with other
 * routers and so the renderer's TIPC client surface is searchable.
 */

import type { ActionContext } from '@egoist/tipc/main';
import type { DraftTopic as Topic } from '@principal-ai/subsystems-core/node';
import type {
  CreateTopicInput,
  UpdateTopicInput,
} from '../main-process-api-interfaces/TopicAPI';

// =============================================================================
// Re-export domain types
// =============================================================================

export type { Topic, CreateTopicInput, UpdateTopicInput };

export type {
  TopicChangeEvent,
  TopicEventType,
} from '../main-process-api-interfaces/TopicAPI';

// =============================================================================
// Input types
// =============================================================================

export interface GetTopicInput {
  id: string;
}

export interface GetTopicsInput {
  /**
   * Rebuild the private `_index.json` manifest by rescanning the topics
   * directory before reading, instead of trusting the cached manifest. Set on
   * an explicit user refresh so topic files added or removed outside the store
   * are reflected.
   */
  refresh?: boolean;
}

/** One topic shared privately with a GitHub organization the user belongs to. */
export interface SharedTopicSummary {
  id: string;
  title: string;
  /** GitHub organization (lowercase login) the topic is private to. */
  org: string;
  /** GitHub login of the person who shared it. */
  publishedBy: string | null;
  updatedAt: string;
  /** ISO 8601; null when kept indefinitely. */
  expiresAt: string | null;
}

/** How to present a GitHub organization or person: display name and avatar. */
export interface SharedTopicOrgProfile {
  /** Lowercase login. */
  login: string;
  /** Display name; falls back to the login when the account has none. */
  name: string;
  avatarUrl: string;
}

export interface SharedTopicListResult {
  /** The organizations that were searched. */
  orgs: string[];
  topics: SharedTopicSummary[];
  /** Profiles of the organizations that have topics, keyed by lowercase login. */
  orgProfiles: Record<string, SharedTopicOrgProfile>;
  /** Profiles of the people who shared those topics, keyed by lowercase login. */
  people: Record<string, SharedTopicOrgProfile>;
}

/**
 * A shared topic fetched for reading. `topic.assets` carry inline base64
 * `data` (fetched in main with the user's token), so the renderer resolves
 * `asset://` links without needing the token.
 */
export interface SharedTopicDetail {
  topic: Topic;
  /**
   * The shared models, sketches and topics this topic references, in order.
   * Each id is looked up on the sharing service, never in the local stores.
   */
  references: SharedTopicReferenceSummary[];
  /** Organization it is private to; null when public. */
  org: string | null;
  /** That organization's display name; null when public. */
  orgName: string | null;
  /** GitHub login of the person who shared it. */
  publishedBy: string | null;
  /** That person's display name; the login when they have not set one. */
  publishedByName: string | null;
  expiresAt: string | null;
}

/** One reference of a shared topic, resolved against the sharing service. */
export interface SharedTopicReferenceSummary {
  kind: 'model' | 'sketch' | 'topic';
  id: string;
  /**
   * The target's title, or null when the reader cannot open it: it was not
   * shared, has expired, or is private to an organization they are not in.
   */
  title: string | null;
}

/**
 * Result envelope for shared-topic calls. Errors cross IPC as data so the
 * renderer can show the reason (no GitHub login, expired, not a member…)
 * instead of a generic rejected promise.
 */
export type SharedTopicResult<T> =
  | { ok: true; value: T }
  | { ok: false; code: string; message: string };

export interface UpdateTopicInputArgs {
  id: string;
  updates: UpdateTopicInput;
}

export interface AppendDescriptionInput {
  id: string;
  /** Text appended to the bottom of the description (blank-line separated). */
  text: string;
}

/**
 * A content-hashed image attached to a topic, carried from the desktop
 * drag-drop path. Mirrors the planned `TopicAsset` in alexandria-core-library
 * (see docs/topic-images-feature.md) minus the fields the desktop path doesn't
 * populate (`url`, `source`).
 */
export interface TopicImageAssetInput {
  /** Content hash (SHA-256 hex) — dedup key + the `asset://` target. */
  id: string;
  /** e.g. "image/png". */
  mime: string;
  /** Base64-encoded bytes (no `data:` prefix). */
  data: string;
  /** Markdown alt text. */
  alt?: string;
}

export interface AttachImageAssetInput {
  topicId: string;
  asset: TopicImageAssetInput;
}

export interface DeleteTopicInput {
  id: string;
}

export interface LinkSessionInput {
  topicId: string;
  sessionId: string;
}

export interface LinkSessionResult {
  changed: boolean;
}

// =============================================================================
// Router type
// =============================================================================

export type TopicRouterType = Record<
  string,
  {
    action: (args: {
      context: ActionContext;
      input: unknown;
    }) => Promise<unknown>;
  }
> & {
  topic_getTopics: {
    action: (args: {
      context: ActionContext;
      input: GetTopicsInput;
    }) => Promise<Topic[]>;
  };
  topic_getTopic: {
    action: (args: {
      context: ActionContext;
      input: GetTopicInput;
    }) => Promise<Topic | null>;
  };
  topic_listShared: {
    action: (args: {
      context: ActionContext;
      input?: void;
    }) => Promise<SharedTopicResult<SharedTopicListResult>>;
  };
  topic_fetchShared: {
    action: (args: {
      context: ActionContext;
      input: GetTopicInput;
    }) => Promise<SharedTopicResult<SharedTopicDetail>>;
  };
  topic_createTopic: {
    action: (args: {
      context: ActionContext;
      input: CreateTopicInput;
    }) => Promise<Topic>;
  };
  topic_updateTopic: {
    action: (args: {
      context: ActionContext;
      input: UpdateTopicInputArgs;
    }) => Promise<Topic>;
  };
  topic_appendDescription: {
    action: (args: {
      context: ActionContext;
      input: AppendDescriptionInput;
    }) => Promise<Topic>;
  };
  topic_attachImageAsset: {
    action: (args: {
      context: ActionContext;
      input: AttachImageAssetInput;
    }) => Promise<Topic>;
  };
  topic_deleteTopic: {
    action: (args: {
      context: ActionContext;
      input: DeleteTopicInput;
    }) => Promise<boolean>;
  };
  topic_getTopicFilePath: {
    action: (args: {
      context: ActionContext;
      input: GetTopicInput;
    }) => Promise<string | null>;
  };
  topic_getSessionLinks: {
    action: (args: {
      context: ActionContext;
      input?: void;
    }) => Promise<Record<string, string>>;
  };
  topic_linkSession: {
    action: (args: {
      context: ActionContext;
      input: LinkSessionInput;
    }) => Promise<LinkSessionResult>;
  };
};
