/**
 * Main-process ACP connection manager.
 *
 * Each renderer tab owns one child agent process (`opencode acp` by default)
 * and one ACP JSON-RPC connection keyed by a stable `sessionKey`. The renderer
 * drives connect / session / prompt and receives `session/update` notifications
 * plus permission requests over IPC.
 */
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { Readable, Writable } from 'node:stream';
import { setTimeout as delay } from 'node:timers/promises';
import { app as electronApp } from 'electron';
import log from 'electron-log';
import { SpanStatusCode, type Span } from '@opentelemetry/api';
import {
  client,
  methods,
  ndJsonStream,
  PROTOCOL_VERSION,
  type ClientApp,
  type ClientConnection,
  type RequestPermissionRequest,
  type RequestPermissionResponse,
  type SessionNotification,
  type ToolCallContent,
  type ToolCallUpdate,
} from '@agentclientprotocol/sdk';
import type { OpenCodeACPEventInput } from '@principal-ai/agent-monitoring';
import {
  AcpAPIEvent,
  DEFAULT_ACP_MODEL,
  getAcpAgent,
  normalizeAcpModelSelection,
  type AcpAgentId,
  type AcpArtifactAssociation,
  type AcpToolProcessingResult,
  type AcpActiveSessionSummary,
  type AcpToolCallSummary,
  type AcpConnectRequest,
  type AcpConnectResult,
  type AcpLoadSessionRequest,
  type AcpModelSelection,
  type AcpNewSessionRequest,
  type AcpNewSessionResult,
  type AcpPromptRequest,
  type AcpPromptResult,
  type AcpRespondPermissionRequest,
  type AcpSetModelRequest,
  type AcpSetModelResult,
  type AcpSetSessionArtifactsRequest,
  type AcpSetSessionArtifactsResult,
  type AcpSessionEvent,
  type AcpSessionEventEnvelope,
  type AcpHighlightItem,
} from '../../shared/main-process-api-interfaces/AcpAPI';
import type { ACPToolProcessingResultMessage } from '../../event-processing-server/types';
import { getTracer } from '../telemetry';
import { repositoryTelemetryId } from '../telemetry/repositoryIdentity';
import { openCodeSessionHistoryService } from '../opencode/OpenCodeSessionHistoryService';
import { getProcessPath } from '../utils/processPath';
import { getEventServerManager } from '../agent-session-events/EventServerManager';
import { AcpArtifactStore, dedupeArtifacts } from './AcpArtifactStore';
import { buildAcpPromptContent } from './acpPromptContent';

const tracer = getTracer('principal-ade-acp');
const TITLE_LOOKUP_ATTEMPTS = 5;
const TITLE_LOOKUP_INTERVAL_MS = 1_500;

function mergeHighlightItems(
  previous: AcpHighlightItem[] | undefined,
  next: AcpHighlightItem[] | undefined,
): AcpHighlightItem[] {
  const byPath = new Map<string, AcpHighlightItem>();
  for (const item of [...(previous ?? []), ...(next ?? [])]) {
    byPath.set(item.path, item);
  }
  return [...byPath.values()];
}

function artifactKey(artifact: AcpArtifactAssociation): string {
  return `${artifact.kind}:${artifact.id}`;
}

function artifactMap(
  artifacts: AcpArtifactAssociation[],
): Map<string, AcpArtifactAssociation> {
  return new Map(
    artifacts.map((artifact) => [artifactKey(artifact), artifact]),
  );
}

interface AcpConnectionEntry {
  key: string;
  agentId: AcpAgentId;
  directory: string;
  webContents: Electron.WebContents;
  child: ChildProcessWithoutNullStreams;
  app: ClientApp;
  connection: ClientConnection;
  sessionId: string | null;
  sessionReady: boolean;
  sessionTitle: string | null;
  /** User-attached artifacts for this agent session, keyed by kind:id. */
  artifacts: Map<string, AcpArtifactAssociation>;
  /** Latest model picker state advertised by the agent for this session. */
  model?: AcpModelSelection;
  titleLookupStarted: boolean;
  pendingPermissions: Map<
    string,
    (response: RequestPermissionResponse) => void
  >;
  closed: boolean;
  supportsLoadSession: boolean;
  agentName: string;
  activePrompt: {
    span: Span;
    updateCounts: Map<string, number>;
    permissionRequestCount: number;
  } | null;
  toolCalls: Map<string, AcpToolCallSummary>;
  lastActivityAt?: number;
}

const cancelledPermission = (): RequestPermissionResponse => ({
  outcome: { outcome: 'cancelled' },
});

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  try {
    return JSON.stringify(error);
  } catch {
    return String(error);
  }
}

async function withAcpSpan<T>(
  name: string,
  operation: (span: Span) => Promise<T>,
): Promise<T> {
  const span = tracer.startSpan(name);
  try {
    const result = await operation(span);
    span.setStatus({ code: SpanStatusCode.OK });
    return result;
  } catch (error) {
    // Avoid recording exception messages: protocol/process errors can contain
    // workspace paths or agent-provided content.
    span.setAttribute(
      'error.type',
      error instanceof Error ? error.name : typeof error,
    );
    span.setStatus({ code: SpanStatusCode.ERROR });
    throw error;
  } finally {
    span.end();
  }
}

class AcpService {
  private readonly entries = new Map<string, AcpConnectionEntry>();
  private readonly artifactStore = new AcpArtifactStore();

  constructor() {
    getEventServerManager().on(
      'acp-tool-processing-result',
      this.handleToolProcessingResult,
    );
  }

  getActiveSessionInfo(directory: string): {
    sessionKey: string;
    agentName: string;
    hasSession: boolean;
    isPrompting: boolean;
  } | null {
    const matches = [...this.entries.values()].filter(
      (entry) => !entry.closed && entry.directory === directory,
    );
    if (matches.length !== 1) return null;
    const [entry] = matches;
    return {
      sessionKey: entry.key,
      agentName: entry.agentName,
      hasSession: entry.sessionReady,
      isPrompting: entry.activePrompt !== null,
    };
  }

  getActiveSessions(): AcpActiveSessionSummary[] {
    return [...this.entries.values()]
      .filter((entry) => !entry.closed && entry.sessionId && entry.sessionReady)
      .map((entry) => ({
        sessionId: entry.sessionId as string,
        agentId: entry.agentId,
        agentName: entry.agentName,
        directory: entry.directory,
        isPrompting: entry.activePrompt !== null,
        toolCallCount: entry.toolCalls.size,
        lastActivityAt: entry.lastActivityAt,
      }))
      .sort(
        (left, right) =>
          (right.lastActivityAt ?? 0) - (left.lastActivityAt ?? 0),
      );
  }

  getToolCallsForSession(
    sessionId: string,
    directory?: string,
  ): AcpToolCallSummary[] | null {
    const matches = [...this.entries.values()].filter(
      (entry) =>
        !entry.closed &&
        entry.sessionReady &&
        entry.sessionId === sessionId &&
        (!directory || entry.directory === directory),
    );
    if (matches.length !== 1) return null;

    return [...matches[0].toolCalls.values()]
      .sort((left, right) => right.updatedAt - left.updatedAt)
      .map((toolCall) => ({
        ...toolCall,
        locations: toolCall.locations?.map((location) => ({
          path: location.path,
          line: location.line,
        })),
      }));
  }

  async connect(
    request: AcpConnectRequest,
    webContents: Electron.WebContents,
  ): Promise<AcpConnectResult> {
    return withAcpSpan('acp.connect', async (span) => {
      // Replacing an existing connection for the same tab is intentional: the
      // renderer may reconnect after an error without having to know whether a
      // previous process survived.
      await this.disconnect({ sessionKey: request.sessionKey });

      const agent = getAcpAgent(request.agent);
      span.setAttribute('acp.agent.name', agent.name);
      span.setAttribute(
        'principal.repository.telemetry_id',
        repositoryTelemetryId(request.directory),
      );
      const child = spawn(agent.executable, agent.args, {
        cwd: request.directory,
        env: {
          ...process.env,
          PATH: getProcessPath(),
          TERM: 'dumb',
        },
        stdio: 'pipe',
      });

      try {
        await new Promise<void>((resolve, reject) => {
          child.once('spawn', resolve);
          child.once('error', reject);
        });
      } catch (error) {
        // `ENOENT` here almost always means the agent executable is not on PATH,
        // so say that instead of surfacing a bare spawn error.
        throw new Error(
          `Could not start ${agent.name} (\`${agent.command}\`): ${errorMessage(error)}. ` +
            'Make sure it is installed and available on PATH.',
        );
      }

      const acpClient = client({ name: 'Principal ADE' });

      const entry: AcpConnectionEntry = {
        key: request.sessionKey,
        agentId: request.agent,
        directory: request.directory,
        webContents,
        child,
        app: acpClient,
        connection: undefined as unknown as ClientConnection,
        sessionId: null,
        sessionReady: false,
        sessionTitle: null,
        artifacts: new Map(),
        titleLookupStarted: false,
        pendingPermissions: new Map(),
        closed: false,
        supportsLoadSession: false,
        agentName: agent.name,
        activePrompt: null,
        toolCalls: new Map(),
        lastActivityAt: Date.now(),
      };

      // Register handlers before connecting: the SDK dispatches the first
      // inbound messages as soon as the stream is attached.
      acpClient.onNotification(methods.client.session.update, ({ params }) => {
        this.handleSessionUpdate(entry, params);
      });

      acpClient.onRequest(
        methods.client.session.requestPermission,
        ({ params, signal }) =>
          this.handlePermissionRequest(entry, params, signal),
      );

      entry.connection = acpClient.connect(
        ndJsonStream(
          Writable.toWeb(child.stdin) as WritableStream<Uint8Array>,
          Readable.toWeb(child.stdout) as ReadableStream<Uint8Array>,
        ),
      );

      this.entries.set(entry.key, entry);
      this.attachLifecycle(entry);

      try {
        const initialize = await entry.connection.agent.request(
          methods.agent.initialize,
          {
            protocolVersion: PROTOCOL_VERSION,
            clientCapabilities: {},
            clientInfo: {
              name: 'Principal ADE',
              version: electronApp.getVersion(),
            },
          },
        );

        if (initialize.protocolVersion !== PROTOCOL_VERSION) {
          throw new Error(
            `Agent selected unsupported ACP protocol version ${initialize.protocolVersion}.`,
          );
        }
        entry.supportsLoadSession =
          initialize.agentCapabilities?.loadSession === true;
        span.setAttribute('acp.protocol.version', initialize.protocolVersion);
        span.setAttribute(
          'acp.agent.version',
          initialize.agentInfo?.version ?? 'unknown',
        );
        span.setAttribute(
          'acp.session.load_supported',
          entry.supportsLoadSession,
        );

        log.info(
          `[ACP] Connected ${agent.name} for ${request.directory} (${initialize.agentInfo?.version ?? 'unknown version'})`,
        );

        return {
          protocolVersion: initialize.protocolVersion,
          agentName: initialize.agentInfo?.name,
          agentVersion: initialize.agentInfo?.version,
        };
      } catch (error) {
        this.closeEntry(entry, errorMessage(error));
        throw error;
      }
    });
  }

  async newSession(
    request: AcpNewSessionRequest,
  ): Promise<AcpNewSessionResult> {
    return withAcpSpan('acp.session.start', async (span) => {
      const entry = this.requireEntry(request.sessionKey);
      span.setAttribute('acp.agent.name', entry.agentName);
      span.setAttribute(
        'principal.repository.telemetry_id',
        repositoryTelemetryId(entry.directory),
      );
      if (entry.sessionId) {
        span.setAttribute('acp.session.reused', true);
        return {
          sessionId: entry.sessionId,
          model: entry.model,
          artifacts: [...entry.artifacts.values()],
        };
      }

      const response = await entry.connection.agent.request(
        methods.agent.session.new,
        { cwd: entry.directory, mcpServers: [] },
      );
      entry.sessionId = response.sessionId;
      const artifacts = this.hydrateSessionArtifacts(entry, response.sessionId);

      let model = normalizeAcpModelSelection(response.configOptions);
      const available = new Set(
        (model?.options ?? []).map((option) => option.value),
      );
      const requestedModel =
        request.model && available.has(request.model)
          ? request.model
          : undefined;
      const defaultModel = available.has(DEFAULT_ACP_MODEL)
        ? DEFAULT_ACP_MODEL
        : undefined;
      const targetModel = requestedModel ?? defaultModel;
      if (targetModel && targetModel !== model?.currentValue) {
        try {
          const selected = await entry.connection.agent.request(
            methods.agent.session.setConfigOption,
            {
              sessionId: response.sessionId,
              configId: 'model',
              value: targetModel,
            },
          );
          model = normalizeAcpModelSelection(selected.configOptions) ?? model;
        } catch (error) {
          // The agent may have changed its available models between listing
          // and selection. Keep its advertised current model instead of
          // failing a session the user can still use.
          span.setAttribute('acp.model.selection.failed', true);
          log.warn(
            `[ACP] Could not select model ${targetModel} (${error instanceof Error ? error.name : typeof error})`,
          );
        }
      }
      entry.model = model;
      entry.sessionReady = true;

      span.setAttribute('acp.session.reused', false);
      span.setAttribute('acp.session.has_model_options', Boolean(model));
      log.info(
        `[ACP] Started session ${response.sessionId} in ${entry.directory}`,
      );
      return { sessionId: response.sessionId, model, artifacts };
    });
  }

  async loadSession(
    request: AcpLoadSessionRequest,
  ): Promise<AcpNewSessionResult> {
    return withAcpSpan('acp.session.load', async (span) => {
      const entry = this.requireEntry(request.sessionKey);
      span.setAttribute('acp.agent.name', entry.agentName);
      span.setAttribute(
        'principal.repository.telemetry_id',
        repositoryTelemetryId(entry.directory),
      );
      if (entry.sessionId) {
        if (entry.sessionId !== request.sessionId) {
          throw new Error(
            'This ACP connection already has a different session loaded.',
          );
        }
        return {
          sessionId: entry.sessionId,
          model: entry.model,
          artifacts: [...entry.artifacts.values()],
        };
      }
      if (!entry.supportsLoadSession) {
        throw new Error(
          'This ACP agent does not support restoring saved sessions.',
        );
      }

      entry.sessionId = request.sessionId;
      try {
        const response = await entry.connection.agent.request(
          methods.agent.session.load,
          {
            sessionId: request.sessionId,
            cwd: entry.directory,
            mcpServers: [],
          },
        );
        entry.model = normalizeAcpModelSelection(response?.configOptions);
        entry.sessionReady = true;
      } catch (error) {
        if (entry.sessionId === request.sessionId) {
          entry.sessionId = null;
          entry.sessionReady = false;
          entry.model = undefined;
          entry.artifacts = new Map();
        }
        throw error;
      }
      const artifacts = this.hydrateSessionArtifacts(entry, request.sessionId);
      log.info(
        `[ACP] Restored session ${request.sessionId} in ${entry.directory}`,
      );
      return {
        sessionId: request.sessionId,
        model: entry.model,
        artifacts,
      };
    });
  }

  async setModel(request: AcpSetModelRequest): Promise<AcpSetModelResult> {
    return withAcpSpan('acp.session.set_model', async (span) => {
      const entry = this.requireEntry(request.sessionKey);
      span.setAttribute('acp.agent.name', entry.agentName);
      span.setAttribute(
        'principal.repository.telemetry_id',
        repositoryTelemetryId(entry.directory),
      );
      if (!entry.sessionId || !entry.sessionReady) {
        throw new Error('Start an ACP session before choosing a model.');
      }
      if (
        entry.model &&
        !entry.model.options.some((option) => option.value === request.model)
      ) {
        throw new Error('That model is not available for this session.');
      }

      const response = await entry.connection.agent.request(
        methods.agent.session.setConfigOption,
        {
          sessionId: entry.sessionId,
          configId: 'model',
          value: request.model,
        },
      );
      const model = normalizeAcpModelSelection(response.configOptions);
      if (!model) {
        throw new Error('The agent did not return model options.');
      }
      entry.model = model;
      span.setAttribute('acp.model.changed', true);
      return { model };
    });
  }

  async setSessionArtifacts(
    request: AcpSetSessionArtifactsRequest,
  ): Promise<AcpSetSessionArtifactsResult> {
    return withAcpSpan('acp.session.artifacts.set', async (span) => {
      const entry = this.requireEntry(request.sessionKey);
      span.setAttribute('acp.agent.name', entry.agentName);
      span.setAttribute(
        'principal.repository.telemetry_id',
        repositoryTelemetryId(entry.directory),
      );
      if (!entry.sessionId || !entry.sessionReady) {
        throw new Error('Start an ACP session before associating artifacts.');
      }

      const artifacts = dedupeArtifacts(request.artifacts);
      const saved = this.artifactStore.save(
        entry.agentId,
        entry.sessionId,
        artifacts,
      );
      entry.artifacts = artifactMap(saved);
      span.setAttribute('acp.artifact.count', saved.length);
      return { artifacts: saved };
    });
  }

  async prompt(request: AcpPromptRequest): Promise<AcpPromptResult> {
    return withAcpSpan('acp.prompt', async (span) => {
      const entry = this.requireEntry(request.sessionKey);
      span.setAttribute('acp.agent.name', entry.agentName);
      span.setAttribute(
        'principal.repository.telemetry_id',
        repositoryTelemetryId(entry.directory),
      );
      if (!entry.sessionId || !entry.sessionReady) {
        throw new Error('Start an ACP session before sending a prompt.');
      }
      if (entry.activePrompt) {
        throw new Error('An ACP prompt is already in progress.');
      }

      const artifacts = [...entry.artifacts.values()];
      const stagedArtifacts = request.stagedArtifacts ?? [];
      span.setAttribute('acp.prompt.artifact.count', artifacts.length);
      span.setAttribute(
        'acp.prompt.staged_artifact.count',
        stagedArtifacts.length,
      );

      const activePrompt = {
        span,
        updateCounts: new Map<string, number>(),
        permissionRequestCount: 0,
      };
      entry.activePrompt = activePrompt;
      try {
        const response = await entry.connection.agent.request(
          methods.agent.session.prompt,
          {
            sessionId: entry.sessionId,
            prompt: buildAcpPromptContent({
              text: request.text,
              artifacts,
              stagedArtifacts,
            }),
          },
        );
        span.setAttribute('acp.prompt.stop_reason', response.stopReason);
        try {
          this.scheduleOpenCodeTitleLookup(entry, entry.sessionId);
        } catch (error) {
          // Title resolution is best-effort and must never fail a completed turn.
          span.setAttribute(
            'acp.title_lookup.schedule_error.type',
            error instanceof Error ? error.name : typeof error,
          );
        }
        return {
          stopReason: response.stopReason,
          sessionUpdates: Object.fromEntries(activePrompt.updateCounts),
        };
      } finally {
        for (const [updateType, count] of activePrompt.updateCounts) {
          span.setAttribute(`acp.session_update.${updateType}.count`, count);
        }
        span.setAttribute(
          'acp.permission.request_count',
          activePrompt.permissionRequestCount,
        );
        if (entry.activePrompt === activePrompt) entry.activePrompt = null;
      }
    });
  }

  async cancel(request: { sessionKey: string }): Promise<void> {
    return withAcpSpan('acp.prompt.cancel', async (span) => {
      const entry = this.entries.get(request.sessionKey);
      if (!entry || entry.closed || !entry.sessionId) return;

      span.setAttribute('acp.agent.name', entry.agentName);
      span.setAttribute(
        'principal.repository.telemetry_id',
        repositoryTelemetryId(entry.directory),
      );
      entry.activePrompt?.span.addEvent('acp.prompt.cancel_requested');
      this.cancelPendingPermissions(entry);
      await entry.connection.agent.notify(methods.agent.session.cancel, {
        sessionId: entry.sessionId,
      });
    });
  }

  async respondPermission(request: AcpRespondPermissionRequest): Promise<void> {
    return withAcpSpan('acp.permission.respond', async (span) => {
      const entry = this.entries.get(request.sessionKey);
      if (!entry) return;
      span.setAttribute('acp.agent.name', entry.agentName);
      span.setAttribute(
        'principal.repository.telemetry_id',
        repositoryTelemetryId(entry.directory),
      );

      const resolve = entry.pendingPermissions.get(request.requestId);
      if (!resolve) return;
      entry.pendingPermissions.delete(request.requestId);
      const outcome = request.optionId ? 'selected' : 'cancelled';
      span.setAttribute('acp.permission.outcome', outcome);
      resolve(
        request.optionId
          ? {
              outcome: { outcome: 'selected', optionId: request.optionId },
            }
          : cancelledPermission(),
      );
    });
  }

  /**
   * Acknowledge an artifact the agent associated with its session. The Artifacts
   * list is derived from the replayed conversation (the association call itself
   * is a tool call), so there is nothing to store or forward; this only verifies
   * that a single live session matches. Returns false when none does.
   */
  associateArtifact(
    sessionId: string,
    artifact: AcpArtifactAssociation,
    directory?: string,
  ): boolean {
    const span = tracer.startSpan('acp.artifact.associate', {
      attributes: {
        'acp.artifact.kind': artifact.kind,
        'acp.artifact.has_directory': directory !== undefined,
      },
    });
    try {
      const matches = [...this.entries.values()].filter(
        (entry) =>
          !entry.closed &&
          entry.sessionReady &&
          entry.sessionId === sessionId &&
          (!directory || entry.directory === directory),
      );
      span.setAttribute('acp.session.match_count', matches.length);
      if (matches.length !== 1) {
        span.setAttribute('acp.artifact.associated', false);
        span.setStatus({ code: SpanStatusCode.ERROR });
        return false;
      }
      const [entry] = matches;
      span.setAttribute('acp.agent.name', entry.agentName);
      span.setAttribute(
        'principal.repository.telemetry_id',
        repositoryTelemetryId(entry.directory),
      );
      span.setAttribute('acp.artifact.associated', true);
      span.setStatus({ code: SpanStatusCode.OK });
      return true;
    } finally {
      span.end();
    }
  }

  /**
   * Ask the renderer tab for a live session to open an associated artifact.
   * This only dispatches a UI event: the model/topic/drawing itself is not
   * changed, and the artifact association must already exist for the tab to
   * resolve it. Returns false when no single live session matches.
   */
  openArtifact(
    sessionId: string,
    artifact: AcpArtifactAssociation,
    directory?: string,
  ): boolean {
    const matches = [...this.entries.values()].filter(
      (entry) =>
        !entry.closed &&
        entry.sessionReady &&
        entry.sessionId === sessionId &&
        (!directory || entry.directory === directory),
    );
    if (matches.length !== 1) return false;
    this.emit(matches[0], { type: 'open-artifact', artifact });
    return true;
  }

  async disconnect(request: { sessionKey: string }): Promise<void> {
    return withAcpSpan('acp.disconnect', async (span) => {
      const entry = this.entries.get(request.sessionKey);
      if (!entry) return;
      span.setAttribute('acp.agent.name', entry.agentName);
      span.setAttribute(
        'principal.repository.telemetry_id',
        repositoryTelemetryId(entry.directory),
      );
      this.closeEntry(entry, 'Disconnected');
    });
  }

  disposeAll(): void {
    for (const entry of [...this.entries.values()]) {
      this.closeEntry(entry, 'Application is shutting down');
    }
  }

  private requireEntry(sessionKey: string): AcpConnectionEntry {
    const entry = this.entries.get(sessionKey);
    if (!entry || entry.closed) {
      throw new Error('The ACP agent is not connected.');
    }
    return entry;
  }

  /** Load user-attached artifacts for a session id into the live entry. */
  private hydrateSessionArtifacts(
    entry: AcpConnectionEntry,
    sessionId: string,
  ): AcpArtifactAssociation[] {
    const artifacts = this.artifactStore.load(entry.agentId, sessionId);
    entry.artifacts = artifactMap(artifacts);
    return artifacts;
  }

  private attachLifecycle(entry: AcpConnectionEntry): void {
    if (!entry.webContents.isDestroyed()) {
      entry.webContents.once('destroyed', () =>
        this.closeEntry(entry, 'Window closed.'),
      );
    }

    entry.child.stderr.on('data', (chunk: Buffer) => {
      const text = chunk.toString().trim();
      if (text) log.warn(`[ACP:${entry.key}] ${text}`);
    });

    entry.child.on('error', (error) => {
      log.error(`[ACP] Agent process error for ${entry.key}:`, error);
      this.closeEntry(entry, errorMessage(error));
    });

    entry.child.on('exit', (code, signal) => {
      const reason =
        signal != null
          ? `Agent process exited (${signal}).`
          : `Agent process exited with code ${code ?? 'unknown'}.`;
      this.closeEntry(entry, reason);
    });

    void entry.connection.closed
      .then(() => this.closeEntry(entry, 'ACP connection closed.'))
      .catch((error) => this.closeEntry(entry, errorMessage(error)));
  }

  private handleSessionUpdate(
    entry: AcpConnectionEntry,
    notification: SessionNotification,
  ): void {
    if (entry.closed) return;
    if (entry.sessionId && notification.sessionId !== entry.sessionId) return;
    const updateType = notification.update.sessionUpdate;
    entry.lastActivityAt = Date.now();
    if (updateType === 'tool_call' || updateType === 'tool_call_update') {
      this.recordToolCallUpdate(entry, notification.update as ToolCallUpdate);
    }
    if (
      entry.agentId === 'opencode' &&
      entry.sessionId &&
      (updateType === 'tool_call' || updateType === 'tool_call_update')
    ) {
      const acpEvent: OpenCodeACPEventInput = {
        sessionId: notification.sessionId,
        workingDirectory: entry.directory,
        update: notification.update,
      };
      getEventServerManager().processACPEvent(acpEvent);
    }
    const sessionTitle =
      notification.update.sessionUpdate === 'session_info_update'
        ? notification.update.title
        : undefined;
    if (
      entry.sessionId &&
      notification.update.sessionUpdate === 'config_option_update'
    ) {
      const model = normalizeAcpModelSelection(
        notification.update.configOptions,
      );
      if (model) entry.model = model;
    }
    const activePrompt = entry.activePrompt;
    if (activePrompt) {
      activePrompt.updateCounts.set(
        updateType,
        (activePrompt.updateCounts.get(updateType) ?? 0) + 1,
      );
    }
    if (updateType === 'session_info_update' && sessionTitle !== undefined) {
      this.recordSessionTitleUpdate(entry, sessionTitle, 'acp_notification');
    }
    this.emit(entry, { type: 'update', update: notification.update });
  }

  private readonly handleToolProcessingResult = (
    result: ACPToolProcessingResultMessage,
  ): void => {
    const span = tracer.startSpan('acp.tool.processing.result');
    span.setAttribute('acp.tool.processing.outcome', result.outcome);
    let matchedSessionCount = 0;
    let matchedToolCallCount = 0;
    const sessionResult: AcpToolProcessingResult = {
      sessionId: result.sessionId,
      toolCallId: result.toolCallId,
      outcome: result.outcome,
    };
    try {
      for (const entry of this.entries.values()) {
        if (
          entry.closed ||
          entry.agentId !== 'opencode' ||
          entry.sessionId !== result.sessionId
        ) {
          continue;
        }
        matchedSessionCount++;
        span.setAttribute(
          'principal.repository.telemetry_id',
          repositoryTelemetryId(entry.directory),
        );
        const toolCall = entry.toolCalls.get(result.toolCallId);
        const highlightItems = mergeHighlightItems(
          toolCall?.highlightItems,
          result.highlightItems,
        );
        const highlightPaths = [
          ...new Set([
            ...(toolCall?.highlightPaths ?? []),
            ...(result.highlightPaths ?? []),
            ...highlightItems.map((item) => item.path),
          ]),
        ];
        if (toolCall) {
          matchedToolCallCount++;
          entry.toolCalls.delete(result.toolCallId);
          entry.toolCalls.set(result.toolCallId, {
            ...toolCall,
            processing: result.outcome,
            highlightPaths,
            highlightItems:
              highlightItems.length > 0 ? highlightItems : undefined,
            updatedAt: Date.now(),
          });
        }
        this.emit(entry, {
          type: 'tool-processing',
          result: { ...sessionResult, highlightPaths, highlightItems },
        });
      }
      span.setAttribute(
        'acp.tool.processing.matched_live_session',
        matchedSessionCount > 0,
      );
      span.setAttribute(
        'acp.tool.processing.matched_tool_call',
        matchedToolCallCount > 0,
      );
      span.setAttribute(
        'acp.tool.processing.highlight_path_count',
        result.highlightPaths?.length ?? 0,
      );
      span.setAttribute(
        'acp.tool.processing.highlight_item_count',
        result.highlightItems?.length ?? 0,
      );
      if (matchedSessionCount === 0) {
        span.setStatus({ code: SpanStatusCode.ERROR });
        return;
      }
      span.setStatus({ code: SpanStatusCode.OK });
    } finally {
      span.end();
    }
  };

  private recordToolCallUpdate(
    entry: AcpConnectionEntry,
    update: ToolCallUpdate,
  ): void {
    const previous = entry.toolCalls.get(update.toolCallId);
    const locations =
      update.locations == null && update.content == null
        ? previous?.locations
        : this.mergeToolLocations(
            update.locations ?? [],
            update.content,
            previous?.locations,
          );
    const next: AcpToolCallSummary = {
      toolCallId: update.toolCallId,
      title: update.title ?? previous?.title ?? 'Tool call',
      name: update.name ?? previous?.name,
      kind: update.kind ?? previous?.kind,
      status: update.status ?? previous?.status,
      locations,
      highlightPaths: previous?.highlightPaths,
      highlightItems: previous?.highlightItems,
      processing: previous?.processing,
      updatedAt: Date.now(),
    };
    entry.toolCalls.delete(update.toolCallId);
    entry.toolCalls.set(update.toolCallId, next);
    while (entry.toolCalls.size > 500) {
      const oldestId = entry.toolCalls.keys().next().value;
      if (oldestId === undefined) break;
      entry.toolCalls.delete(oldestId);
    }
  }

  private mergeToolLocations(
    locations: NonNullable<ToolCallUpdate['locations']>,
    content?: ToolCallContent[] | null,
    previous?: AcpToolCallSummary['locations'],
  ): AcpToolCallSummary['locations'] {
    const incoming = [
      ...locations.map(({ path, line }) => ({ path, line })),
      ...(content ?? []).flatMap((part) =>
        part.type === 'diff' ? [{ path: part.path, line: undefined }] : [],
      ),
    ];
    const unique = new Map<string, { path: string; line?: number | null }>();
    for (const location of [...(previous ?? []), ...incoming]) {
      unique.set(`${location.path}:${location.line ?? ''}`, location);
    }
    return [...unique.values()];
  }

  private scheduleOpenCodeTitleLookup(
    entry: AcpConnectionEntry,
    sessionId: string | null,
  ): void {
    if (
      !sessionId ||
      entry.agentName !== 'OpenCode' ||
      entry.sessionTitle ||
      entry.titleLookupStarted
    ) {
      return;
    }

    entry.titleLookupStarted = true;
    void this.lookupOpenCodeSessionTitle(entry, sessionId).catch((error) => {
      entry.titleLookupStarted = false;
      log.debug(
        `[ACP] OpenCode title lookup failed (${error instanceof Error ? error.name : typeof error})`,
      );
    });
  }

  private async lookupOpenCodeSessionTitle(
    entry: AcpConnectionEntry,
    sessionId: string,
  ): Promise<void> {
    try {
      for (let attempt = 0; attempt < TITLE_LOOKUP_ATTEMPTS; attempt += 1) {
        await delay(TITLE_LOOKUP_INTERVAL_MS);
        if (
          entry.closed ||
          entry.sessionId !== sessionId ||
          entry.sessionTitle
        ) {
          return;
        }

        try {
          const target = await openCodeSessionHistoryService.getResumeTarget(
            entry.directory,
            sessionId,
          );
          const title = target.title.trim();
          if (title && title !== 'Untitled session') {
            if (
              !entry.closed &&
              entry.sessionId === sessionId &&
              !entry.sessionTitle
            ) {
              this.recordSessionTitleUpdate(
                entry,
                title,
                'opencode_session_history',
              );
              this.emit(entry, {
                type: 'update',
                update: { sessionUpdate: 'session_info_update', title },
              });
            }
            return;
          }
        } catch {
          // OpenCode may not have committed its generated title yet. Retry a
          // few times; ACP itself remains usable if history lookup is absent.
        }
      }
    } finally {
      if (entry.sessionId === sessionId) entry.titleLookupStarted = false;
    }
  }

  private recordSessionTitleUpdate(
    entry: AcpConnectionEntry,
    title: string | null,
    source: 'acp_notification' | 'opencode_session_history',
  ): void {
    entry.sessionTitle = title;
    const span = tracer.startSpan('acp.session.title_updated', {
      attributes: {
        'acp.agent.name': entry.agentName,
        'acp.session.title.present': Boolean(title?.trim()),
        'acp.session.title.source': source,
        'principal.repository.telemetry_id': repositoryTelemetryId(
          entry.directory,
        ),
      },
    });
    span.setStatus({ code: SpanStatusCode.OK });
    span.end();
  }

  private handlePermissionRequest(
    entry: AcpConnectionEntry,
    request: RequestPermissionRequest,
    signal: AbortSignal,
  ): Promise<RequestPermissionResponse> {
    if (entry.closed) {
      return Promise.resolve(cancelledPermission());
    }

    const requestId = randomUUID();
    if (entry.activePrompt) {
      entry.activePrompt.permissionRequestCount += 1;
      entry.activePrompt.span.addEvent('acp.permission.requested');
    }
    return new Promise<RequestPermissionResponse>((resolve) => {
      const finish = (response: RequestPermissionResponse) => {
        if (!entry.pendingPermissions.delete(requestId)) return;
        resolve(response);
      };

      entry.pendingPermissions.set(requestId, finish);
      signal.addEventListener('abort', () => finish(cancelledPermission()), {
        once: true,
      });

      this.emit(entry, { type: 'permission', requestId, request });
    });
  }

  private cancelPendingPermissions(entry: AcpConnectionEntry): void {
    for (const resolve of entry.pendingPermissions.values()) {
      resolve(cancelledPermission());
    }
    entry.pendingPermissions.clear();
  }

  private emit(entry: AcpConnectionEntry, event: AcpSessionEvent): void {
    if (entry.webContents.isDestroyed()) return;
    const envelope: AcpSessionEventEnvelope = {
      sessionKey: entry.key,
      event,
    };
    entry.webContents.send(AcpAPIEvent.SESSION_EVENT, envelope);
  }

  private closeEntry(entry: AcpConnectionEntry, reason: string): void {
    if (entry.closed) return;
    entry.closed = true;
    this.entries.delete(entry.key);
    this.cancelPendingPermissions(entry);

    try {
      entry.connection.close(new Error(reason));
    } catch {
      // The connection may already be closed.
    }

    try {
      entry.child.kill();
    } catch {
      // The process may already be gone.
    }

    this.emit(entry, { type: 'closed', reason });
  }
}

let service: AcpService | null = null;

export function getAcpService(): AcpService {
  if (!service) service = new AcpService();
  return service;
}
