import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { buildStepEmphasisMap } from '@principal-ai/subsystems-react/dist/subsystem/stepEmphasis';
import type {
  StepEmphasisDocument,
  StepEmphasisMap,
  StepEmphasisRecord,
} from '@principal-ai/subsystems-react';

/**
 * A minimal view of an ACP chat message, so this module does not import the
 * view component that consumes it.
 */
export interface EmphasisSourceMessage {
  id: string;
  role: 'user' | 'agent' | 'thought' | 'tool' | 'notice';
  name?: string;
  rawInput?: unknown;
  rawOutput?: unknown;
  text?: string;
}

/** Tool-call names an agent/MCP server can use to drive step emphasis. */
export const EMPHASIS_TOOL_NAMES = new Set([
  'subsystem_model_emphasis',
  'subsystem-model-emphasis',
  'subsystem_model_annotate',
  'subsystem-model-annotate',
]);

export interface AcpStepEmphasisCommand {
  /** Unique per emitted command, used to apply each one only once. */
  key: string;
  modelId?: string;
  trailId: string;
  stepKey: string;
  guidance?: string;
  remove?: boolean;
  provenance?: Partial<StepEmphasisRecord['provenance']>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asRecords(payload: unknown): Record<string, unknown>[] {
  if (Array.isArray(payload)) return payload.filter(isRecord);
  if (!isRecord(payload)) return [];
  for (const key of ['annotations', 'emphasis', 'commands']) {
    if (Array.isArray(payload[key])) return payload[key].filter(isRecord);
  }
  return [payload];
}

function parseJson(text: unknown): unknown {
  if (typeof text !== 'string') return text;
  const trimmed = text.trim();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return text;
  try {
    return JSON.parse(trimmed);
  } catch {
    return text;
  }
}

function normalizeCommand(
  value: Record<string, unknown>,
  message: EmphasisSourceMessage,
  index: number,
): AcpStepEmphasisCommand | null {
  const trailId = value.trailId;
  const stepKey = value.stepKey;
  if (typeof trailId !== 'string' || typeof stepKey !== 'string') return null;

  const provenance = isRecord(value.provenance) ? value.provenance : {};
  const remove =
    value.remove === true || value.action === 'remove' || value.op === 'remove';
  const key = `${message.id}:${index}:${trailId}:${stepKey}:${remove ? 'remove' : 'add'}`;

  return {
    key,
    modelId: typeof value.modelId === 'string' ? value.modelId : undefined,
    trailId,
    stepKey,
    guidance: typeof value.guidance === 'string' ? value.guidance : undefined,
    remove,
    provenance: {
      source: provenance.source === 'author' ? 'author' : 'agent',
      author:
        typeof provenance.author === 'string' ? provenance.author : undefined,
      at: typeof provenance.at === 'string' ? provenance.at : undefined,
    },
  };
}

/**
 * Extract emphasis commands from tool calls named `subsystem_model_emphasis`
 * (and its aliases). Both `rawInput` and `rawOutput` are scanned; stringified
 * JSON is accepted so shell/MCP tools can emit the same shape.
 */
export function parseStepEmphasisCommands(
  messages: readonly EmphasisSourceMessage[],
): AcpStepEmphasisCommand[] {
  const commands: AcpStepEmphasisCommand[] = [];
  for (const message of messages) {
    if (
      message.role !== 'tool' ||
      !message.name ||
      !EMPHASIS_TOOL_NAMES.has(message.name)
    ) {
      continue;
    }
    for (const payload of [message.rawInput, message.rawOutput]) {
      const parsed = parseJson(payload);
      for (const [index, value] of asRecords(parsed).entries()) {
        const command = normalizeCommand(value, message, index);
        if (command) commands.push(command);
      }
    }
  }
  return commands;
}

export function createEmptyStepEmphasisDocument(
  modelId: string,
): StepEmphasisDocument {
  return { version: 1, modelId, emphasis: [] };
}

export function stepEmphasisRecordKey(record: StepEmphasisRecord): string {
  return `${record.trailId}:${record.stepKey}`;
}

export function applyStepEmphasisCommand(
  document: StepEmphasisDocument,
  command: AcpStepEmphasisCommand,
  fallbackAt: string = new Date().toISOString(),
): StepEmphasisDocument {
  if (command.remove) {
    return removeStepEmphasis(document, command.trailId, command.stepKey);
  }

  const record: StepEmphasisRecord = {
    trailId: command.trailId,
    stepKey: command.stepKey,
    guidance: command.guidance,
    provenance: {
      source: command.provenance?.source ?? 'agent',
      author: command.provenance?.author,
      at: command.provenance?.at ?? fallbackAt,
    },
  };
  const targetKey = stepEmphasisRecordKey(record);
  const existingIndex = document.emphasis.findIndex(
    (candidate) => stepEmphasisRecordKey(candidate) === targetKey,
  );
  if (existingIndex === -1) {
    return {
      ...document,
      emphasis: [...document.emphasis, record],
    };
  }
  if (
    document.emphasis[existingIndex].guidance === record.guidance &&
    document.emphasis[existingIndex].provenance.at === record.provenance.at
  ) {
    return document;
  }
  const emphasis = [...document.emphasis];
  emphasis[existingIndex] = record;
  return { ...document, emphasis };
}

export function removeStepEmphasis(
  document: StepEmphasisDocument,
  trailId: string,
  stepKey: string,
): StepEmphasisDocument {
  const targetKey = `${trailId}:${stepKey}`;
  const emphasis = document.emphasis.filter(
    (record) => stepEmphasisRecordKey(record) !== targetKey,
  );
  return emphasis.length === document.emphasis.length
    ? document
    : { ...document, emphasis };
}

function storageKeyFor(modelId: string): string {
  return `principal:subsystem-model-emphasis:${modelId}`;
}

export function loadStepEmphasisDocument(
  modelId: string,
): StepEmphasisDocument {
  if (typeof window === 'undefined' || !window.localStorage) {
    return createEmptyStepEmphasisDocument(modelId);
  }
  try {
    const raw = window.localStorage.getItem(storageKeyFor(modelId));
    if (!raw) return createEmptyStepEmphasisDocument(modelId);
    const parsed: unknown = JSON.parse(raw);
    if (
      !isRecord(parsed) ||
      parsed.version !== 1 ||
      parsed.modelId !== modelId
    ) {
      return createEmptyStepEmphasisDocument(modelId);
    }
    if (!Array.isArray(parsed.emphasis)) {
      return createEmptyStepEmphasisDocument(modelId);
    }
    return {
      version: 1,
      modelId,
      emphasis: parsed.emphasis.filter(
        (record): record is StepEmphasisRecord =>
          isRecord(record) &&
          typeof record.trailId === 'string' &&
          typeof record.stepKey === 'string',
      ),
    };
  } catch {
    return createEmptyStepEmphasisDocument(modelId);
  }
}

export function saveStepEmphasisDocument(document: StepEmphasisDocument): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(
      storageKeyFor(document.modelId),
      JSON.stringify(document),
    );
  } catch {
    // Storage may be unavailable or full; emphasis stays live in memory.
  }
}

export interface UseAcpStepEmphasisResult {
  document: StepEmphasisDocument;
  emphasis: StepEmphasisMap;
  remove: (trailId: string, stepKey: string) => void;
}

/**
 * Host-local emphasis document for one subsystem model. Agent commands are
 * folded in once per emitted tool call; manual removals win until a new
 * command arrives for the same step.
 */
export function useAcpStepEmphasis(
  modelId: string | null | undefined,
  messages: readonly EmphasisSourceMessage[],
): UseAcpStepEmphasisResult {
  const [document, setDocument] = useState<StepEmphasisDocument>(() =>
    createEmptyStepEmphasisDocument(modelId ?? ''),
  );
  const processedCommands = useRef<Set<string>>(new Set());

  useEffect(() => {
    processedCommands.current = new Set();
    setDocument(
      modelId
        ? loadStepEmphasisDocument(modelId)
        : createEmptyStepEmphasisDocument(''),
    );
  }, [modelId]);

  const commands = useMemo(
    () =>
      modelId
        ? parseStepEmphasisCommands(messages).filter(
            (command) => !command.modelId || command.modelId === modelId,
          )
        : [],
    [messages, modelId],
  );

  useEffect(() => {
    if (!modelId || commands.length === 0) return;
    setDocument((previous) => {
      let next = previous;
      for (const command of commands) {
        if (processedCommands.current.has(command.key)) continue;
        processedCommands.current.add(command.key);
        next = applyStepEmphasisCommand(next, command);
      }
      return next;
    });
  }, [commands, modelId]);

  useEffect(() => {
    if (document.modelId && document.modelId === modelId) {
      saveStepEmphasisDocument(document);
    }
  }, [document, modelId]);

  const remove = useCallback((trailId: string, stepKey: string) => {
    setDocument((previous) => removeStepEmphasis(previous, trailId, stepKey));
  }, []);

  const emphasis = useMemo(
    () => buildStepEmphasisMap(document.emphasis),
    [document.emphasis],
  );

  return { document, emphasis, remove };
}
