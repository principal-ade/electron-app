/**
 * Express routes for topic lookup over HTTP. Mounted on the Principal MCP
 * Bridge so an agent (running in a terminal we briefed) can fetch the topic
 * it was just linked to and read its title, description, and project scope.
 *
 * The act of fetching is also the link signal: the event server parses the
 * topic id out of the agent's curl URL and writes `{sessionId → topicId}`
 * into the topic registry (see TopicRegistryService.linkSession).
 */

import type { Application, Request, Response } from 'express';
import { upsertSection } from '@principal-ade/markdown-utils';
import type {
  DraftTopic as Topic,
  TopicReference,
  TopicSubsystemModelRef,
} from '@principal-ai/subsystems-core/node';
import type { TopicRegistryService } from '../stores/TopicRegistryService';
import { validateTopicLinks } from './validateTopicLinks';
import { TopicAPIEvent } from '../../shared/main-process-api-interfaces/TopicAPI';
import type { TopicActivateEvent } from '../../shared/main-process-api-interfaces/TopicAPI';
import type { UpdateTopicInput } from '../../shared/main-process-api-interfaces/TopicAPI';
import {
  topicRevision,
  TopicNotFoundError,
  TopicUpdateConflictError,
} from './topicRevision';
import { broadcastTopicEvent } from './tipc/topicRouter';
import { getWindowForTopicActivation } from '../window/modernWindowManager';
import {
  SharedTopicsError,
  sharedTopicsService,
} from '../services/SharedTopicsService';

const DESCRIPTION_PREVIEW_MAX = 200;

function respondToMutationConflict(err: unknown, res: Response): boolean {
  if (err instanceof TopicNotFoundError) {
    res.status(404).json({ success: false, error: err.message });
    return true;
  }
  if (err instanceof TopicUpdateConflictError) {
    res.status(409).json({
      success: false,
      error: err.message,
      revision: topicRevision(err.topic),
    });
    return true;
  }
  return false;
}

/** First ~200 chars of a topic description, for the payload-free list route. */
function descriptionPreview(description?: string): string {
  if (!description) return '';
  const trimmed = description.trim();
  if (trimmed.length <= DESCRIPTION_PREVIEW_MAX) return trimmed;
  return `${trimmed.slice(0, DESCRIPTION_PREVIEW_MAX - 1)}…`;
}

/**
 * Use the topic's declared repository PURLs to scope link validation. An
 * empty set means "don't scope-check" (every purl is treated as in-scope).
 */
function collectTopicRepoPurls(topic: Topic): string[] {
  return (topic.repos ?? []).filter((purl) => typeof purl === 'string' && purl);
}

/**
 * Validate an incoming `subsystemModels` value into canonical refs. Returns
 * `null` on any malformed entry so the caller can 400 rather than persist junk.
 * Each ref needs a non-empty `modelId`; `trailIds`, when present, must be an
 * array of strings.
 */
function parseSubsystemModelRefs(
  value: unknown,
): TopicSubsystemModelRef[] | null {
  if (!Array.isArray(value)) return null;
  const refs: TopicSubsystemModelRef[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== 'object') return null;
    const raw = entry as Record<string, unknown>;
    const modelId = typeof raw.modelId === 'string' ? raw.modelId.trim() : '';
    if (modelId.length === 0) return null;
    let trailIds: string[] | undefined;
    if (raw.trailIds !== undefined) {
      if (
        !Array.isArray(raw.trailIds) ||
        !raw.trailIds.every((t) => typeof t === 'string')
      ) {
        return null;
      }
      trailIds = raw.trailIds as string[];
    }
    refs.push({ modelId, ...(trailIds !== undefined ? { trailIds } : {}) });
  }
  return refs;
}

const REFERENCE_ID_FIELD = {
  topic: 'topicId',
  'c4-sketch': 'sketchId',
  drawing: 'drawingId',
} as const;

// Drawing IDs become file names under the drawings folder, so they must be a
// single path segment.
function isDrawingId(id: string): boolean {
  return id !== '.' && id !== '..' && !/[/\\\s\p{Cc}]/u.test(id);
}

/** Keep only canonical reference fields, trimming IDs and deduplicating by kind. */
function parseTopicRefs(value: unknown): TopicReference[] | null {
  if (!Array.isArray(value)) return null;
  const refs: TopicReference[] = [];
  const seen = new Set<string>();
  for (const entry of value) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry))
      return null;
    const raw = entry as Record<string, unknown>;
    const kind = raw.kind;
    if (kind !== 'topic' && kind !== 'c4-sketch' && kind !== 'drawing')
      return null;
    const field = REFERENCE_ID_FIELD[kind];
    const id = typeof raw[field] === 'string' ? raw[field].trim() : '';
    if (!id) return null;
    if (kind === 'drawing' && !isDrawingId(id)) return null;
    const key = `${kind}:${id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    refs.push(
      kind === 'topic'
        ? { kind, topicId: id }
        : kind === 'c4-sketch'
          ? { kind, sketchId: id }
          : { kind, drawingId: id },
    );
  }
  return refs;
}

export function registerTopicRoutes(
  app: Application,
  registry: TopicRegistryService,
): void {
  // Create a local topic. The agent analogue of the in-app UI's "new topic"
  // affordance (TIPC topic_createTopic): a briefed terminal can mint a topic
  // to collect related findings. May also be scoped to explicit
  // `repos` (PURL strings) so a caller can mint a topic *about a resolved repo*
  // rather than submitting a cross-repo task. `id`, timestamps, and `createdBy`
  // are filled in by the registry when omitted.
  app.post('/api/topics', async (req: Request, res: Response) => {
    const body =
      req.body && typeof req.body === 'object'
        ? (req.body as Record<string, unknown>)
        : null;
    const title =
      body && typeof body.title === 'string' ? body.title.trim() : '';
    if (title.length === 0) {
      res.status(400).json({
        success: false,
        error: 'title (non-empty string) is required',
      });
      return;
    }
    const description =
      body && typeof body.description === 'string'
        ? body.description
        : undefined;
    // Repositories this topic is about, as PURL strings (e.g.
    // `pkg:github/owner/repo`). A caller may set them explicitly — e.g. minting
    // a topic scoped to a resolved repo instead of submitting a cross-repo task.
    let repos: string[] | undefined;
    if (body && body.repos !== undefined) {
      if (
        !Array.isArray(body.repos) ||
        !body.repos.every((r) => typeof r === 'string')
      ) {
        res.status(400).json({
          success: false,
          error: 'repos must be an array of PURL strings',
        });
        return;
      }
      repos = body.repos as string[];
    }
    // Subsystem models this topic concerns, as local store refs. Validated the
    // same way as an in-app edit; malformed input is rejected rather than stored.
    let subsystemModels: TopicSubsystemModelRef[] | undefined;
    if (body && body.subsystemModels !== undefined) {
      const parsed = parseSubsystemModelRefs(body.subsystemModels);
      if (!parsed) {
        res.status(400).json({
          success: false,
          error:
            'subsystemModels must be an array of { modelId: string, trailIds?: string[] }',
        });
        return;
      }
      subsystemModels = parsed;
    }
    let references: TopicReference[] | undefined;
    if (body && body.references !== undefined) {
      const parsed = parseTopicRefs(body.references);
      if (!parsed) {
        res.status(400).json({
          success: false,
          error:
            'references must be an array of { kind: "topic", topicId: string }, { kind: "c4-sketch", sketchId: string }, or { kind: "drawing", drawingId: string } with non-empty ids (drawing ids must be a single file-name segment)',
        });
        return;
      }
      references = parsed;
    }
    try {
      const topic = await registry.createTopic({
        title,
        ...(description !== undefined ? { description } : {}),
        ...(repos !== undefined ? { repos } : {}),
        ...(subsystemModels !== undefined ? { subsystemModels } : {}),
        ...(references !== undefined ? { references } : {}),
      });
      broadcastTopicEvent(TopicAPIEvent.TOPIC_ADDED, topic);
      res.status(201).json({ success: true, topic });
    } catch (err) {
      console.error('[topicRoutes] create failed', err);
      res.status(500).json({ success: false, error: 'failed to create topic' });
    }
  });

  // List all local topics as lightweight summaries so a briefed agent can
  // *discover* topics, not just fetch one it was handed by id. Deliberately
  // payload-free (no description body) — it's a directory, not a detail view;
  // callers GET /api/topics/:id for the full topic.
  // Sorted newest-updated first. Supports `?q=` for a case-insensitive
  // substring filter over title + description.
  app.get('/api/topics', async (req: Request, res: Response) => {
    try {
      const topics = await registry.getTopics();
      const q =
        typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
      const summaries = topics
        .filter((t) => {
          if (!q) return true;
          const hay = `${t.title}\n${t.description ?? ''}`.toLowerCase();
          return hay.includes(q);
        })
        .map((t) => ({
          id: t.id,
          href: `/api/topics/${encodeURIComponent(t.id)}`,
          title: t.title,
          descriptionPreview: descriptionPreview(t.description),
          createdAt: t.createdAt,
          updatedAt: t.updatedAt,
        }))
        .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
      res.json({ success: true, topics: summaries, count: summaries.length });
    } catch (err) {
      console.error('[topicRoutes] list failed', err);
      res.status(500).json({ success: false, error: 'failed to list topics' });
    }
  });

  app.get('/api/topics/:id', async (req: Request, res: Response) => {
    const id = String(req.params.id);
    if (!id) {
      res.status(400).json({ success: false, error: 'topic id is required' });
      return;
    }
    try {
      const topic = await registry.getTopic(id);
      if (!topic) {
        res.status(404).json({ success: false, error: 'unknown topic id' });
        return;
      }
      res.json({ success: true, topic, revision: topicRevision(topic) });
    } catch (err) {
      console.error('[topicRoutes] read failed', err);
      res.status(500).json({ success: false, error: 'failed to read topic' });
    }
  });

  // A topic someone else shared through the topic-share service, read with
  // the user's GitHub token so an agent on this machine never handles the
  // token. Read-only and text-only: image bytes are left out. Lets a shared
  // topic be handed to an agent the same way a local one is.
  app.get('/api/shared-topics/:id', async (req: Request, res: Response) => {
    const id = String(req.params.id);
    try {
      const detail = await sharedTopicsService.fetch(id, {
        inlineImages: false,
      });
      res.json({ success: true, readOnly: true, ...detail });
    } catch (err) {
      if (err instanceof SharedTopicsError) {
        const status =
          err.code === 'NO_GITHUB_TOKEN' || err.code === 'TOKEN_REJECTED'
            ? 401
            : err.code === 'NOT_FOUND'
              ? 404
              : err.code === 'EXPIRED'
                ? 410
                : 502;
        res
          .status(status)
          .json({ success: false, code: err.code, error: err.message });
        return;
      }
      console.error('[topicRoutes] shared read failed', err);
      res
        .status(500)
        .json({ success: false, error: 'failed to read shared topic' });
    }
  });

  // General edits preserve the topic's identity and notify every window.
  // Require the revision from GET so a stale brief cannot overwrite new work.
  app.patch('/api/topics/:id', async (req: Request, res: Response) => {
    const body = req.body as unknown;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      res.status(400).json({ success: false, error: 'body must be an object' });
      return;
    }
    const raw = body as Record<string, unknown>;
    const allowed = new Set([
      'title',
      'description',
      'repos',
      'subsystemModels',
      'references',
      'expectedRevision',
    ]);
    if (Object.keys(raw).some((key) => !allowed.has(key))) {
      res.status(400).json({
        success: false,
        error:
          'Unsupported fields. Only title, description, repos, subsystemModels, references, and expectedRevision are accepted.',
      });
      return;
    }
    if (
      typeof raw.expectedRevision !== 'string' ||
      !/^[a-f0-9]{64}$/.test(raw.expectedRevision)
    ) {
      res.status(400).json({
        success: false,
        error: 'expectedRevision from GET /api/topics/:id is required',
      });
      return;
    }
    const updates: UpdateTopicInput = {};
    if ('title' in raw) {
      if (typeof raw.title !== 'string' || !raw.title.trim()) {
        res
          .status(400)
          .json({ success: false, error: 'title must be a non-empty string' });
        return;
      }
      updates.title = raw.title.trim();
    }
    if ('description' in raw) {
      if (typeof raw.description !== 'string') {
        res
          .status(400)
          .json({ success: false, error: 'description must be a string' });
        return;
      }
      updates.description = raw.description;
    }
    if ('repos' in raw) {
      if (
        !Array.isArray(raw.repos) ||
        !raw.repos.every((repo) => typeof repo === 'string')
      ) {
        res.status(400).json({
          success: false,
          error: 'repos must be an array of PURL strings',
        });
        return;
      }
      updates.repos = raw.repos;
    }
    if ('subsystemModels' in raw) {
      const refs = parseSubsystemModelRefs(raw.subsystemModels);
      if (!refs) {
        res.status(400).json({
          success: false,
          error:
            'subsystemModels must be an array of { modelId: string, trailIds?: string[] }',
        });
        return;
      }
      updates.subsystemModels = refs;
    }
    if ('references' in raw) {
      const refs = parseTopicRefs(raw.references);
      if (!refs) {
        res.status(400).json({
          success: false,
          error:
            'references must be an array of valid topic, c4-sketch, or drawing references',
        });
        return;
      }
      updates.references = refs;
    }
    if (Object.keys(updates).length === 0) {
      res.status(400).json({
        success: false,
        error: 'At least one editable field is required',
      });
      return;
    }
    try {
      const topic = await registry.updateTopic(
        String(req.params.id),
        updates,
        raw.expectedRevision,
      );
      broadcastTopicEvent(TopicAPIEvent.TOPIC_UPDATED, topic);
      res.json({ success: true, topic, revision: topicRevision(topic) });
    } catch (err) {
      if (respondToMutationConflict(err, res)) return;
      console.error('[topicRoutes] update failed', err);
      res.status(500).json({ success: false, error: 'failed to update topic' });
    }
  });

  // Append text to the topic's markdown description. Used by agents that
  // pick up context during a task (e.g. "the auth flow lives in X/Y/Z")
  // and want to leave it on the topic for the next reader. Existing
  // content is preserved; a blank-line separator goes between the old
  // body and the new text so paragraphs stay distinct.
  app.post(
    '/api/topics/:id/description/append',
    async (req: Request, res: Response) => {
      const id = String(req.params.id);
      if (!id) {
        res.status(400).json({ success: false, error: 'topic id is required' });
        return;
      }
      const body =
        req.body && typeof req.body === 'object'
          ? (req.body as Record<string, unknown>)
          : null;
      const text = body && typeof body.text === 'string' ? body.text : '';
      if (text.length === 0) {
        res.status(400).json({
          success: false,
          error: 'text (non-empty string) is required',
        });
        return;
      }
      try {
        const existing = await registry.getTopic(id);
        if (!existing) {
          res.status(404).json({ success: false, error: 'unknown topic id' });
          return;
        }
        const prior = (existing.description ?? '').replace(/\s+$/, '');
        const description = prior.length > 0 ? `${prior}\n\n${text}` : text;
        const topic = await registry.updateTopic(
          id,
          { description },
          topicRevision(existing),
        );
        broadcastTopicEvent(TopicAPIEvent.TOPIC_UPDATED, topic);
        res.json({ success: true, topic });
      } catch (err) {
        if (respondToMutationConflict(err, res)) return;
        console.error('[topicRoutes] append failed', err);
        res
          .status(500)
          .json({ success: false, error: 'failed to append description' });
      }
    },
  );

  // Replace a single `##`/`###` section of the description in place, or append
  // it if absent. Unlike the append route (which only ever grows the body),
  // this lets an agent keep a status section truthful instead of stacking
  // contradictory blocks. Matching is exact on heading text (trailing
  // whitespace ignored); a heading that matches more than one section is
  // refused with 409 so we never clobber the wrong one — the caller resolves
  // the duplicates first. The typical loop is: GET the topic, read the exact
  // heading text, then POST it back here.
  app.post(
    '/api/topics/:id/description/section',
    async (req: Request, res: Response) => {
      const id = String(req.params.id);
      if (!id) {
        res.status(400).json({ success: false, error: 'topic id is required' });
        return;
      }
      const body =
        req.body && typeof req.body === 'object'
          ? (req.body as Record<string, unknown>)
          : null;
      const heading =
        body && typeof body.heading === 'string' ? body.heading : '';
      const sectionBody =
        body && typeof body.body === 'string' ? body.body : '';
      const level =
        body && typeof body.level === 'number' ? body.level : undefined;
      if (heading.trim().length === 0) {
        res.status(400).json({
          success: false,
          error: 'heading (non-empty string) is required',
        });
        return;
      }
      if (sectionBody.length === 0) {
        res.status(400).json({
          success: false,
          error: 'body (non-empty string) is required',
        });
        return;
      }
      try {
        const existing = await registry.getTopic(id);
        if (!existing) {
          res.status(404).json({ success: false, error: 'unknown topic id' });
          return;
        }
        const result = upsertSection(existing.description ?? '', {
          heading,
          body: sectionBody,
          level,
        });
        if (!result.ok) {
          res.status(409).json({
            success: false,
            error: `heading "${heading}" matches ${result.count} sections; resolve the duplicates first`,
          });
          return;
        }
        const topic = await registry.updateTopic(
          id,
          { description: result.markdown },
          topicRevision(existing),
        );
        broadcastTopicEvent(TopicAPIEvent.TOPIC_UPDATED, topic);
        res.json({ success: true, topic, action: result.action });
      } catch (err) {
        if (respondToMutationConflict(err, res)) return;
        console.error('[topicRoutes] section upsert failed', err);
        res.status(500).json({
          success: false,
          error: 'failed to update description section',
        });
      }
    },
  );

  // Open a topic in the running app: a briefed terminal can ask
  // the app to surface a topic it just authored or linked. Unlike the
  // `TOPIC_*` registry broadcasts (which fan out to every window), this targets
  // a single window — the focused app window, or otherwise the main window —
  // and asks its renderer to open the topic as a tab. It never surfaces an
  // existing window; if needed, it creates a hidden main window.
  app.post('/api/topics/:id/activate', async (req: Request, res: Response) => {
    const id = String(req.params.id);
    if (!id) {
      res.status(400).json({ success: false, error: 'topic id is required' });
      return;
    }
    try {
      const topic = await registry.getTopic(id);
      if (!topic) {
        res.status(404).json({ success: false, error: 'unknown topic id' });
        return;
      }
      const { appWindow, created } = await getWindowForTopicActivation();
      if (!appWindow || appWindow.window.isDestroyed()) {
        res.json({ success: true, delivered: 0, windowOpened: 'none' });
        return;
      }
      const { webContents } = appWindow.window;
      // A newly created (or otherwise loading) window can drop IPC sent before
      // its renderer finishes loading.
      if (webContents.isLoading()) {
        await new Promise<void>((resolve) => {
          webContents.once('did-finish-load', () => resolve());
        });
      }
      if (appWindow.window.isDestroyed()) {
        res.json({ success: true, delivered: 0, windowOpened: 'none' });
        return;
      }
      const payload: TopicActivateEvent = {
        topicId: topic.id,
        title: topic.title,
      };
      webContents.send(TopicAPIEvent.TOPIC_ACTIVATE, payload);
      res.json({
        success: true,
        delivered: 1,
        windowOpened: created ? 'created' : 'existing',
      });
    } catch (err) {
      console.error('[topicRoutes] activate failed', err);
      res
        .status(500)
        .json({ success: false, error: 'failed to activate topic' });
    }
  });

  // Validate the file/doc references embedded in a topic's description. Runs
  // the pure reference classifier (which links must be purl-qualified, scope
  // against the topic's repos, inline-code that should be links) plus an
  // existence check on each purl file-ref (local clone first, remote default
  // branch as fallback). Returns a severity ladder — `error` (non-purl repo
  // links, malformed purls), `finding` (missing / out-of-scope / unresolvable),
  // `suggestion` (convert inline code) — so the caller decides what blocks vs.
  // nudges. Read-only; it never edits the topic.
  app.post(
    '/api/topics/:id/validate-links',
    async (req: Request, res: Response) => {
      const id = String(req.params.id);
      if (!id) {
        res.status(400).json({ success: false, error: 'topic id is required' });
        return;
      }
      try {
        const topic = await registry.getTopic(id);
        if (!topic) {
          res.status(404).json({ success: false, error: 'unknown topic id' });
          return;
        }
        const topicRepoPurls = collectTopicRepoPurls(topic);
        const report = await validateTopicLinks(topic.description ?? '', {
          topicRepoPurls,
        });
        res.json({ success: true, topicId: id, ...report });
      } catch (err) {
        console.error('[topicRoutes] validate-links failed', err);
        res
          .status(500)
          .json({ success: false, error: 'failed to validate topic links' });
      }
    },
  );

  // Associate a subsystem model with this topic (agent analogue of the in-app
  // model picker). Upsert by `modelId`: an existing ref is replaced in place so
  // a caller can set or clear `trailIds`; a new one is appended. `trailIds`
  // narrows the association to specific runtime flows within the model. The
  // association is local-only (it never travels on publish).
  app.post(
    '/api/topics/:id/subsystem-models',
    async (req: Request, res: Response) => {
      const id = String(req.params.id);
      if (!id) {
        res.status(400).json({ success: false, error: 'topic id is required' });
        return;
      }
      const body =
        req.body && typeof req.body === 'object'
          ? (req.body as Record<string, unknown>)
          : null;
      const modelId =
        body && typeof body.modelId === 'string' ? body.modelId.trim() : '';
      if (modelId.length === 0) {
        res.status(400).json({
          success: false,
          error: 'modelId (non-empty string) is required',
        });
        return;
      }
      let trailIds: string[] | undefined;
      if (body && body.trailIds !== undefined) {
        if (
          !Array.isArray(body.trailIds) ||
          !body.trailIds.every((t) => typeof t === 'string')
        ) {
          res.status(400).json({
            success: false,
            error: 'trailIds must be an array of strings',
          });
          return;
        }
        trailIds = body.trailIds as string[];
      }
      try {
        const existing = await registry.getTopic(id);
        if (!existing) {
          res.status(404).json({ success: false, error: 'unknown topic id' });
          return;
        }
        const current = existing.subsystemModels ?? [];
        const ref: TopicSubsystemModelRef = {
          modelId,
          ...(trailIds !== undefined ? { trailIds } : {}),
        };
        const next = current.some((r) => r.modelId === modelId)
          ? current.map((r) => (r.modelId === modelId ? ref : r))
          : [...current, ref];
        const topic = await registry.updateTopic(
          id,
          { subsystemModels: next },
          topicRevision(existing),
        );
        broadcastTopicEvent(TopicAPIEvent.TOPIC_UPDATED, topic);
        res.json({ success: true, topic });
      } catch (err) {
        if (respondToMutationConflict(err, res)) return;
        console.error('[topicRoutes] link subsystem model failed', err);
        res
          .status(500)
          .json({ success: false, error: 'failed to link subsystem model' });
      }
    },
  );

  // Remove a subsystem-model association from a topic. Idempotent: removing an
  // id that isn't linked leaves the topic unchanged and still returns 200.
  app.delete(
    '/api/topics/:id/subsystem-models/:modelId',
    async (req: Request, res: Response) => {
      const id = String(req.params.id);
      const modelId = String(req.params.modelId);
      if (!id || !modelId) {
        res.status(400).json({
          success: false,
          error: 'topic id and modelId are required',
        });
        return;
      }
      try {
        const existing = await registry.getTopic(id);
        if (!existing) {
          res.status(404).json({ success: false, error: 'unknown topic id' });
          return;
        }
        const current = existing.subsystemModels ?? [];
        const next = current.filter((r) => r.modelId !== modelId);
        const topic = await registry.updateTopic(
          id,
          { subsystemModels: next },
          topicRevision(existing),
        );
        broadcastTopicEvent(TopicAPIEvent.TOPIC_UPDATED, topic);
        res.json({ success: true, topic });
      } catch (err) {
        if (respondToMutationConflict(err, res)) return;
        console.error('[topicRoutes] unlink subsystem model failed', err);
        res
          .status(500)
          .json({ success: false, error: 'failed to unlink subsystem model' });
      }
    },
  );

  // Permanently delete a local topic: removes the on-disk payload
  // (~/.principal/topics/<id>.json), its sync metadata, and drops it from the
  // registry's in-memory index. Windows showing it are notified via
  // TOPIC_REMOVED so they can clear the tab. The registry owns deletion of
  // the topic and its local sync metadata.
  app.delete('/api/topics/:id', async (req: Request, res: Response) => {
    const id = String(req.params.id);
    if (!id) {
      res.status(400).json({ success: false, error: 'topic id is required' });
      return;
    }
    try {
      const removed = await registry.deleteTopic(id);
      if (!removed) {
        res.status(404).json({ success: false, error: 'unknown topic id' });
        return;
      }
      broadcastTopicEvent(TopicAPIEvent.TOPIC_REMOVED, { id });
      res.json({ success: true, id });
    } catch (err) {
      console.error('[topicRoutes] delete failed', err);
      res.status(500).json({ success: false, error: 'failed to delete topic' });
    }
  });
}
