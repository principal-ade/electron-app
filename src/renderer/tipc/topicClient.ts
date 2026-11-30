/**
 * TIPC Client for Topic operations.
 *
 * Type-safe RPC for topic management, replacing legacy ipcRenderer.invoke
 * via TopicService. Method names are prefixed with `topic_` to avoid
 * collisions with other routers.
 */

import { createClient } from '@egoist/tipc/renderer';
import { ipcInvoke, ipcOn } from './ipcTransport';
import type {
  AppendDescriptionInput,
  AttachImageAssetInput,
  CreateTopicInput,
  DeleteTopicInput,
  GetTopicInput,
  GetTopicsInput,
  LinkSessionInput,
  LinkSessionResult,
  SharedTopicDetail,
  SharedTopicListResult,
  SharedTopicResult,
  Topic,
  TopicRouterType,
  UpdateTopicInputArgs,
} from '../../shared/tipc/topicRouterTypes';
import {
  TopicAPIEvent,
  type SessionLinkedEvent,
  type TopicActivateEvent,
} from '../../shared/main-process-api-interfaces/TopicAPI';

export interface TopicClient {
  getTopics: (input?: GetTopicsInput) => Promise<Topic[]>;
  getTopic: (input: GetTopicInput) => Promise<Topic | null>;
  /** Topics shared privately with the user's GitHub organizations. */
  listShared: () => Promise<SharedTopicResult<SharedTopicListResult>>;
  /** One shared topic, images inlined, for read-only display. */
  fetchShared: (
    input: GetTopicInput,
  ) => Promise<SharedTopicResult<SharedTopicDetail>>;
  createTopic: (input: CreateTopicInput) => Promise<Topic>;
  updateTopic: (input: UpdateTopicInputArgs) => Promise<Topic>;
  /** Append text to the bottom of a topic's markdown description. */
  appendDescription: (input: AppendDescriptionInput) => Promise<Topic>;
  /** Store a dropped image on the topic and append its `asset://` reference. */
  attachImageAsset: (input: AttachImageAssetInput) => Promise<Topic>;
  deleteTopic: (input: DeleteTopicInput) => Promise<boolean>;
  /**
   * Absolute on-disk path of a topic's JSON (`~/.principal/topics/<id>.json`).
   * `null` for an unknown topic.
   */
  getTopicFilePath: (input: GetTopicInput) => Promise<string | null>;
  getSessionLinks: () => Promise<Record<string, string>>;
  /**
   * User-initiated session→topic link. Idempotent — returns
   * `{ changed: false }` if the session was already linked to this topic.
   * On change, main broadcasts SESSION_LINKED so `onSessionLinked`
   * subscribers refresh.
   */
  linkSession: (input: LinkSessionInput) => Promise<LinkSessionResult>;
  /**
   * Subscribe to session-link broadcasts. Fires after a new
   * `{sessionId → topicId}` row is written to disk by the hook pipeline
   * (idempotent re-links are filtered out in main).
   * @returns Unsubscribe function.
   */
  onSessionLinked: (
    callback: (event: SessionLinkedEvent) => void,
  ) => () => void;
  /**
   * Subscribe to topic-activate requests. Fired when the bridge's
   * `POST /api/topics/:id/activate` route targets this window, asking the
   * renderer to surface the topic (switch to the Topics view and open a tab).
   * Point-to-point: only the targeted window receives it.
   * @returns Unsubscribe function.
   */
  onTopicActivate: (
    callback: (event: TopicActivateEvent) => void,
  ) => () => void;
}

interface TipcTopicClient {
  topic_getTopics: (input: GetTopicsInput) => Promise<Topic[]>;
  topic_getTopic: (input: GetTopicInput) => Promise<Topic | null>;
  topic_listShared: () => Promise<SharedTopicResult<SharedTopicListResult>>;
  topic_fetchShared: (
    input: GetTopicInput,
  ) => Promise<SharedTopicResult<SharedTopicDetail>>;
  topic_createTopic: (input: CreateTopicInput) => Promise<Topic>;
  topic_updateTopic: (input: UpdateTopicInputArgs) => Promise<Topic>;
  topic_appendDescription: (input: AppendDescriptionInput) => Promise<Topic>;
  topic_attachImageAsset: (input: AttachImageAssetInput) => Promise<Topic>;
  topic_deleteTopic: (input: DeleteTopicInput) => Promise<boolean>;
  topic_getTopicFilePath: (input: GetTopicInput) => Promise<string | null>;
  topic_getSessionLinks: () => Promise<Record<string, string>>;
  topic_linkSession: (input: LinkSessionInput) => Promise<LinkSessionResult>;
}

let _tipcClient: TipcTopicClient | null = null;

function getTipcClient(): TipcTopicClient {
  if (!_tipcClient) {
    _tipcClient = createClient<TopicRouterType>({
      ipcInvoke,
    }) as unknown as TipcTopicClient;
  }
  return _tipcClient;
}

export const topicClient: TopicClient = {
  getTopics: (input = {}) => getTipcClient().topic_getTopics(input),
  getTopic: (input) => getTipcClient().topic_getTopic(input),
  listShared: () => getTipcClient().topic_listShared(),
  fetchShared: (input) => getTipcClient().topic_fetchShared(input),
  createTopic: (input) => getTipcClient().topic_createTopic(input),
  updateTopic: (input) => getTipcClient().topic_updateTopic(input),
  appendDescription: (input) => getTipcClient().topic_appendDescription(input),
  attachImageAsset: (input) => getTipcClient().topic_attachImageAsset(input),
  deleteTopic: (input) => getTipcClient().topic_deleteTopic(input),
  getTopicFilePath: (input) => getTipcClient().topic_getTopicFilePath(input),
  getSessionLinks: () => getTipcClient().topic_getSessionLinks(),
  linkSession: (input) => getTipcClient().topic_linkSession(input),
  onSessionLinked: (callback) => {
    return ipcOn(TopicAPIEvent.SESSION_LINKED, (...args: unknown[]) => {
      const event = args[0] as SessionLinkedEvent | undefined;
      if (!event) return;
      callback(event);
    });
  },
  onTopicActivate: (callback) => {
    return ipcOn(TopicAPIEvent.TOPIC_ACTIVATE, (...args: unknown[]) => {
      const event = args[0] as TopicActivateEvent | undefined;
      if (!event) return;
      callback(event);
    });
  },
};

export type { CreateTopicInput, UpdateTopicInputArgs, Topic };
