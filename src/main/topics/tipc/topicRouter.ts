/**
 * TIPC Router for Topic operations.
 *
 * Method names are prefixed with `topic_` to avoid collisions with other
 * routers. Mutations broadcast `topic:topic-added | -updated | -removed`
 * to all live windows via `webContents.send`.
 */

import { tipc } from '@egoist/tipc/main';
import { BrowserWindow } from 'electron';
import type { DraftTopic as Topic } from '@principal-ai/subsystems-core/node';
import { TopicRegistryService } from '../../stores/TopicRegistryService';
import {
  SharedTopicsError,
  sharedTopicsService,
} from '../../services/SharedTopicsService';
import { topicRevision } from '../topicRevision';
import { TopicAPIEvent } from '../../../shared/main-process-api-interfaces/TopicAPI';
import type {
  AppendDescriptionInput,
  AttachImageAssetInput,
  DeleteTopicInput,
  GetTopicInput,
  GetTopicsInput,
  LinkSessionInput,
  SharedTopicResult,
  UpdateTopicInputArgs,
} from '../../../shared/tipc/topicRouterTypes';
import type { SessionLinkedEvent } from '../../../shared/main-process-api-interfaces/TopicAPI';
import type { CreateTopicInput } from '../../../shared/main-process-api-interfaces/TopicAPI';

const registryService = TopicRegistryService.getInstance();
const t = tipc.create();

export function broadcastTopicEvent(
  eventType:
    | TopicAPIEvent.TOPIC_ADDED
    | TopicAPIEvent.TOPIC_UPDATED
    | TopicAPIEvent.TOPIC_REMOVED,
  data: Topic | { id: string },
): void {
  const windows = BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed());
  windows.forEach((window) => {
    window.webContents.send(eventType, data);
  });
}

/** Run a shared-topic call and carry any failure across IPC as data. */
async function sharedResult<T>(
  run: () => Promise<T>,
): Promise<SharedTopicResult<T>> {
  try {
    return { ok: true, value: await run() };
  } catch (error) {
    if (error instanceof SharedTopicsError) {
      return { ok: false, code: error.code, message: error.message };
    }
    console.error('[topicRouter] shared topic call failed:', error);
    return {
      ok: false,
      code: 'UNEXPECTED',
      message: 'Something went wrong reading shared topics.',
    };
  }
}

export const topicRouter = {
  // ===========================================================================
  // Queries
  // ===========================================================================

  topic_getTopics: t.procedure
    .input<GetTopicsInput>()
    .action(async ({ input }) => {
      return registryService.getTopics(input?.refresh === true);
    }),

  topic_getTopic: t.procedure
    .input<GetTopicInput>()
    .action(async ({ input }) => {
      return registryService.getTopic(input.id);
    }),

  // Topics shared privately with the user's GitHub organizations, read from
  // the topic-share service with the user's GitHub token. Read-only.
  topic_listShared: t.procedure.action(async () => {
    return sharedResult(() => sharedTopicsService.list());
  }),

  topic_fetchShared: t.procedure
    .input<GetTopicInput>()
    .action(async ({ input }) => {
      return sharedResult(() => sharedTopicsService.fetch(input.id));
    }),

  // Absolute on-disk path of the topic's JSON in the file-per-topic store.
  // Returns null for an unknown topic or while the legacy blob is still the
  // backend. Backs the topic header's "Copy path" action.
  topic_getTopicFilePath: t.procedure
    .input<GetTopicInput>()
    .action(async ({ input }) => {
      return registryService.getTopicFilePath(input.id);
    }),

  topic_getSessionLinks: t.procedure.action(async () => {
    return registryService.getSessionLinks();
  }),

  // ===========================================================================
  // Mutations
  // ===========================================================================

  topic_createTopic: t.procedure
    .input<CreateTopicInput>()
    .action(async ({ input }) => {
      const topic = await registryService.createTopic(input);
      broadcastTopicEvent(TopicAPIEvent.TOPIC_ADDED, topic);
      return topic;
    }),

  topic_updateTopic: t.procedure
    .input<UpdateTopicInputArgs>()
    .action(async ({ input }) => {
      const topic = await registryService.updateTopic(input.id, input.updates);
      broadcastTopicEvent(TopicAPIEvent.TOPIC_UPDATED, topic);
      return topic;
    }),

  // Append text to the bottom of the topic's markdown description, preserving
  // existing content with a blank-line separator. Mirrors the HTTP
  // /api/topics/:id/description/append route (used by agents) so the UI's
  // drag-to-notes path and agent writes converge on identical semantics.
  topic_appendDescription: t.procedure
    .input<AppendDescriptionInput>()
    .action(async ({ input }) => {
      const text = typeof input.text === 'string' ? input.text : '';
      if (text.trim().length === 0) {
        throw new Error('text (non-empty string) is required');
      }
      const existing = await registryService.getTopic(input.id);
      if (!existing) {
        throw new Error(`Unknown topic id: ${input.id}`);
      }
      const prior = (existing.description ?? '').replace(/\s+$/, '');
      const description = prior.length > 0 ? `${prior}\n\n${text}` : text;
      const topic = await registryService.updateTopic(
        input.id,
        {
          description,
        },
        topicRevision(existing),
      );
      broadcastTopicEvent(TopicAPIEvent.TOPIC_UPDATED, topic);
      return topic;
    }),

  // Attach a screenshot dragged into the description: store the bytes inline on
  // the topic (deduped by content hash) and append the `asset://` reference the
  // themed-markdown resolver swaps for an <img> at render. Atomic read-modify-
  // write + broadcast, mirroring topic_appendDescription.
  topic_attachImageAsset: t.procedure
    .input<AttachImageAssetInput>()
    .action(async ({ input }) => {
      const { topicId, asset } = input;
      if (!asset?.id || !asset.data || !asset.mime) {
        throw new Error('asset (id, mime, data) is required');
      }

      const existing = await registryService.getTopic(topicId);
      if (!existing) {
        throw new Error(`Unknown topic id: ${topicId}`);
      }

      // Content-hash dedup: the same screenshot dropped twice is stored once and
      // referenced N times from the description.
      const current = existing.assets ?? [];
      const assets = current.some((a) => a.id === asset.id)
        ? current
        : [...current, asset];

      const ref = `![${asset.alt ?? 'image'}](asset://${asset.id})`;
      const prior = (existing.description ?? '').replace(/\s+$/, '');
      const description = prior.length > 0 ? `${prior}\n\n${ref}` : ref;

      const topic = await registryService.updateTopic(
        topicId,
        {
          description,
          assets,
        },
        topicRevision(existing),
      );
      broadcastTopicEvent(TopicAPIEvent.TOPIC_UPDATED, topic);
      return topic;
    }),

  topic_deleteTopic: t.procedure
    .input<DeleteTopicInput>()
    .action(async ({ input }) => {
      const removed = await registryService.deleteTopic(input.id);
      if (removed) {
        broadcastTopicEvent(TopicAPIEvent.TOPIC_REMOVED, { id: input.id });
      }
      return removed;
    }),

  // User-initiated session→topic link from the SessionsPanel. Mirrors the
  // fire-and-forget path in EventServerManager.handleLinkSessionToTopic:
  // idempotent in the registry, and we only broadcast SESSION_LINKED when
  // the link actually changed.
  topic_linkSession: t.procedure
    .input<LinkSessionInput>()
    .action(async ({ input }) => {
      const changed = registryService.linkSession(
        input.topicId,
        input.sessionId,
      );
      if (changed) {
        const payload: SessionLinkedEvent = {
          sessionId: input.sessionId,
          topicId: input.topicId,
        };
        for (const win of BrowserWindow.getAllWindows()) {
          if (win.isDestroyed()) continue;
          win.webContents.send(TopicAPIEvent.SESSION_LINKED, payload);
        }
      }
      return { changed };
    }),
};

export type TopicRouter = typeof topicRouter;
