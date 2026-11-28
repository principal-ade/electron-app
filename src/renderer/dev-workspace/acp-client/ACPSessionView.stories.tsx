import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-webpack5';
import { userEvent, waitFor, within } from 'storybook/test';
import { ThemeProvider, slateNeonTheme } from '@principal-ade/industry-theme';
import { stepClaimKey } from '@principal-ai/subsystems-react/dist/subsystem/stepEmphasis';
import { ACPSessionView, type AcpChatMessage } from './ACPSessionView';
import { getAcpAgent } from '../../../shared/main-process-api-interfaces/AcpAPI';
import { acpStorySubsystemModel } from '../../subsystem-models/__fixtures__/subsystemModelFixture';
import './ACPClientView.css';

const meta: Meta<typeof ACPSessionView> = {
  title: 'Dev Workspace/ACP Session',
  component: ACPSessionView,
  parameters: {
    layout: 'fullscreen',
  },
  decorators: [
    (Story) => (
      <ThemeProvider theme={slateNeonTheme}>
        <div style={{ width: '100vw', height: '100vh', overflow: 'hidden' }}>
          <Story />
        </div>
      </ThemeProvider>
    ),
  ],
};

export default meta;
type Story = StoryObj<typeof ACPSessionView>;

const messages: AcpChatMessage[] = [
  {
    id: 'user-1',
    role: 'user',
    text: 'Find the ACP event flow and summarize how tool calls reach the UI.',
  },
  {
    id: 'agent-1',
    role: 'agent',
    text: 'I’ll trace the ACP session update handler and the tab renderer.\n\nI’ll also check **how replies are rendered** and include a small code example:\n\n```ts\nconst streaming = isPrompting && isLatestMessage;\n```',
  },
  {
    id: 'tool-1',
    role: 'tool',
    toolCallId: 'call-1',
    title: 'Searching ACP session handlers',
    name: 'grep',
    kind: 'search',
    status: 'completed',
    processing: 'highlighted',
    detail: 'Found 6 matching files',
    locations: [
      {
        path: '/repo/src/main/acp/AcpService.ts',
        line: 466,
      },
    ],
    rawInput: { pattern: 'handleSessionUpdate', path: 'src/main/acp' },
  },
  {
    id: 'tool-2',
    role: 'tool',
    toolCallId: 'call-2',
    title: 'Reading the ACP event handler',
    name: 'read_file',
    kind: 'read',
    status: 'in_progress',
    locations: [{ path: '/repo/src/main/acp/AcpService.ts', line: 466 }],
    rawInput: { path: 'src/main/acp/AcpService.ts', offset: 466 },
  },
  {
    id: 'agent-2',
    role: 'agent',
    text: 'The main process forwards each session update to the renderer.\n\n- ACP chunks are accumulated in the tab\n- Streamdown renders the reply as Markdown',
  },
  {
    id: 'tool-3',
    role: 'tool',
    toolCallId: 'call-associate-model',
    title: 'Associating the ACP bridge model',
    name: 'shell',
    kind: 'execute',
    status: 'completed',
    rawInput: {
      command:
        'curl -s -X POST http://[::1]:3054/api/acp/sessions/ses_story/artifacts -d \'{"kind":"subsystem-model","id":"sm_123","title":"ACP bridge"}\'',
    },
  },
  {
    id: 'tool-4',
    role: 'tool',
    toolCallId: 'call-associate-topic',
    title: 'Associating the bridge topic',
    name: 'shell',
    kind: 'execute',
    status: 'completed',
    rawInput: {
      command:
        'curl -s -X POST http://[::1]:3054/api/acp/sessions/ses_story/artifacts -d \'{"kind":"topic","id":"topic-123"}\'',
    },
  },
  {
    id: 'tool-5',
    role: 'tool',
    toolCallId: 'call-read-drawing',
    title: 'Reading the launch plan drawing',
    name: 'shell',
    kind: 'execute',
    status: 'completed',
    rawInput: {
      command: 'cat ~/.alexandria/drawings/launch-plan.excalidraw',
    },
  },
];

export const ToolCallActivity: Story = {
  args: {
    agent: getAcpAgent('opencode'),
    workspacePath: '~/Developer/principal-ade/electron-app',
    repository: { owner: 'principal-ai', name: 'electron-app' },
    messages,
    permissions: [],
    isPrompting: true,
    onSend: () => {},
    onStop: () => {},
    onRespondPermission: () => {},
  },
};

/** A collapsed reasoning trail: thought text is hidden behind an activity summary. */
export const HiddenThinking: Story = {
  args: {
    agent: getAcpAgent('opencode'),
    workspacePath: '~/Developer/principal-ade/electron-app',
    repository: { owner: 'principal-ai', name: 'electron-app' },
    messages: [
      {
        id: 'user-hide-thinking',
        role: 'user',
        text: 'Trace how ACP tool calls reach the chat view.',
      },
      {
        id: 'thought-hide-1',
        role: 'thought',
        text: 'I should start with the session event subscription.',
      },
      {
        id: 'tool-hide-1',
        role: 'tool',
        toolCallId: 'call-hide-1',
        title: 'Searching ACP session handlers',
        name: 'grep',
        kind: 'search',
        status: 'completed',
      },
      {
        id: 'thought-hide-2',
        role: 'thought',
        text: 'The subscription forwards updates through applyUpdate.',
      },
      {
        id: 'tool-hide-2',
        role: 'tool',
        toolCallId: 'call-hide-2',
        title: 'Reading updated render logic',
        name: 'read_file',
        kind: 'read',
        status: 'in_progress',
      },
    ],
    permissions: [],
    isPrompting: true,
    hideThinking: true,
    onToggleHideThinking: () => {},
    onSend: () => {},
    onStop: () => {},
    onRespondPermission: () => {},
  },
};

/** A pull request attached to the tab, shown in the Artifacts panel. */
export const LinkedPullRequest: Story = {
  args: {
    agent: getAcpAgent('opencode'),
    workspacePath: '~/Developer/principal-ade/electron-app',
    repository: { owner: 'principal-ade', name: 'electron-app' },
    messages,
    permissions: [],
    isPrompting: false,
    pullRequest: {
      owner: 'principal-ade',
      repo: 'electron-app',
      number: 412,
      url: 'https://github.com/principal-ade/electron-app/pull/412',
    },
    onLinkPullRequest: () => {},
    onUnlinkPullRequest: () => {},
    onSend: () => {},
    onStop: () => {},
    onRespondPermission: () => {},
  },
};

/** Empty session with the searchable model picker shown before the first message. */
export const ModelPicker: Story = {
  args: {
    agent: getAcpAgent('opencode'),
    workspacePath: '~/Developer/principal-ade/electron-app',
    repository: { owner: 'principal-ai', name: 'electron-app' },
    messages: [],
    permissions: [],
    isPrompting: false,
    modelSelection: {
      currentValue: 'opencode-go/deepseek-v4.1-flash',
      options: [
        {
          value: 'opencode-go/deepseek-v4.1-flash',
          name: 'DeepSeek V4.1 Flash',
          provider: 'opencode-go',
        },
        {
          value: 'opencode-go/deepseek-v4-pro',
          name: 'DeepSeek V4 Pro',
          provider: 'opencode-go',
        },
        {
          value: 'opencode-go/claude-haiku-5-5',
          name: 'Claude Haiku 5.5',
          provider: 'opencode-go',
        },
        {
          value: 'openrouter/anthropic/claude-sonnet-4-5',
          name: 'Claude Sonnet 4.5',
          provider: 'openrouter',
        },
        {
          value: 'ollama/gemma3:4b',
          name: 'gemma3:4b',
          provider: 'ollama',
        },
      ],
    },
    onModelChange: () => {},
    onSend: () => {},
    onStop: () => {},
    onRespondPermission: () => {},
  },
};

/** The subsystem model driving the session, open at full-surface size. */
export const ModelView: Story = {
  args: {
    agent: getAcpAgent('opencode'),
    workspacePath: '~/Developer/principal-ade/electron-app',
    repository: { owner: 'principal-ai', name: 'electron-app' },
    messages,
    permissions: [],
    isPrompting: false,
    hideThinking: true,
    onToggleHideThinking: () => {},
    sessionArtifacts: [
      {
        kind: 'subsystem-model',
        id: 'sm_acp_story',
        title: 'ACP bridge',
      },
    ],
    initialModelView: { modelId: 'sm_acp_story', title: 'ACP bridge' },
    onSend: () => {},
    onStop: () => {},
    onRespondPermission: () => {},
  },
};

const guidedModelId = 'sm_acp_story_guided';
const guidanceStorageKey = `principal:subsystem-model-emphasis:${guidedModelId}`;

if (typeof window !== 'undefined') {
  window.localStorage?.removeItem(guidanceStorageKey);
}

const guidedTrail = acpStorySubsystemModel.trails?.[0];
const focusStep = guidedTrail?.steps[0];
const nextStep = guidedTrail?.steps[1];
const focusStepKey = focusStep ? stepClaimKey(focusStep) : null;
const nextStepKey = nextStep ? stepClaimKey(nextStep) : null;

/**
 * The agent reads the model through the Principal bridge, then associates it
 * with the session. Both tool inputs are what ACPSessionView uses to make the
 * model appear in the Artifacts panel — no `sessionArtifacts` prop is needed.
 */
function modelReadToolMessage(): AcpChatMessage {
  return {
    id: 'guided-tool-read-model',
    role: 'tool',
    toolCallId: 'guided-call-read-model',
    title: 'Reading the ACP bridge model',
    name: 'principal_subsystem_model_read',
    kind: 'read',
    status: 'completed',
    detail: 'ACP bridge',
    rawInput: { path: `/api/subsystem-models/${guidedModelId}` },
  };
}

function modelAssociationToolMessage(): AcpChatMessage {
  const body = JSON.stringify({
    kind: 'subsystem-model',
    id: guidedModelId,
    title: 'ACP bridge',
  });
  return {
    id: 'guided-tool-associate-model',
    role: 'tool',
    toolCallId: 'guided-call-associate-model',
    title: 'Associating the ACP bridge model',
    name: 'shell',
    kind: 'execute',
    status: 'completed',
    rawInput: {
      command: `curl -s -X POST http://[::1]:3054/api/acp/sessions/ses_story/artifacts -d '${body}'`,
    },
  };
}

function emphasisToolMessage(
  id: string,
  stepKey: string,
  guidance: string,
): AcpChatMessage {
  return {
    id,
    role: 'tool',
    toolCallId: `${id}-call`,
    title: 'Guiding the subsystem model',
    name: 'subsystem_model_emphasis',
    status: 'completed',
    rawInput: {
      modelId: guidedModelId,
      trailId: guidedTrail?.id,
      stepKey,
      guidance,
      provenance: {
        source: 'agent',
        author: 'opencode',
        at: '2026-11-22T12:00:00.000Z',
      },
    },
  };
}

const guidedConversation: AcpChatMessage[] = [
  {
    id: 'guided-user-1',
    role: 'user',
    text: 'What subsystem model are we working with here?',
  },
  {
    id: 'guided-agent-1',
    role: 'agent',
    text: 'This session is built around the ACP bridge. I can attach that model and walk you through the first hop if you’d like.',
  },
];

const guidedPrompt = 'Yes — attach it and guide me through the first hop.';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Full journey: a prior conversation, a new prompt, the streamed tool calls
 * that attach the model and mark a step, then the user opening the model from
 * the Artifacts panel and focusing the guided step. The `play` function drives
 * those user actions so opening the story replays the whole interaction.
 */
export const AgentGuidedModelView: Story = {
  args: {
    agent: getAcpAgent('opencode'),
    workspacePath: '~/Developer/principal-ade/electron-app',
    repository: { owner: 'principal-ai', name: 'electron-app' },
    messages: guidedConversation,
    permissions: [],
    isPrompting: false,
    hideThinking: true,
    onToggleHideThinking: () => {},
    onSend: () => {},
    onStop: () => {},
    onRespondPermission: () => {},
  },
  render: (args) => {
    const [liveMessages, setLiveMessages] =
      useState<AcpChatMessage[]>(guidedConversation);
    const [prompting, setPrompting] = useState(false);
    const mountedRef = useRef(true);
    const hasRunRef = useRef(false);
    const followUpRef = useRef(0);

    useEffect(() => {
      mountedRef.current = true;
      window.localStorage?.removeItem(guidanceStorageKey);
      setLiveMessages(guidedConversation);
      return () => {
        mountedRef.current = false;
      };
    }, []);

    const append = useCallback((message: AcpChatMessage) => {
      if (!mountedRef.current) return;
      setLiveMessages((previous) => [...previous, message]);
    }, []);

    const runInitialSequence = useCallback(
      async (text: string) => {
        hasRunRef.current = true;
        setPrompting(true);
        append({ id: 'guided-user-2', role: 'user', text });
        await sleep(300);
        append({
          id: 'guided-agent-2',
          role: 'agent',
          text: 'On it — I’ll read the model and attach it to this session.',
        });
        await sleep(300);
        append(modelReadToolMessage());
        await sleep(300);
        append(modelAssociationToolMessage());
        await sleep(300);
        append({
          id: 'guided-agent-3',
          role: 'agent',
          text: 'Model attached. I’m marking the hand-off from the main process into the renderer.',
        });
        await sleep(300);
        if (focusStepKey) {
          append(
            emphasisToolMessage(
              'guided-emphasis-1',
              focusStepKey,
              'The **produce** step is where the main-process handler turns an ACP chunk into a TIPC event.',
            ),
          );
        }
        await sleep(300);
        append({
          id: 'guided-agent-4',
          role: 'agent',
          text: 'Done. Open the model from the Artifacts panel to see the guided step.',
        });
        setPrompting(false);
      },
      [append],
    );

    const handleSend = useCallback(
      (text: string) => {
        if (!hasRunRef.current) {
          void runInitialSequence(text);
          return;
        }
        if (!nextStepKey) return;
        followUpRef.current += 1;
        const id = `guided-followup-${followUpRef.current}`;
        append({ id: `${id}-user`, role: 'user', text });
        append(
          emphasisToolMessage(
            `${id}-emphasis`,
            nextStepKey,
            `Follow-up focus: ${text}`,
          ),
        );
      },
      [append, runInitialSequence],
    );

    return (
      <ACPSessionView
        {...args}
        messages={liveMessages}
        isPrompting={prompting}
        onSend={handleSend}
      />
    );
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const textarea = await canvas.findByRole('textbox', {
      name: 'Message the agent',
    });
    await userEvent.type(textarea, guidedPrompt);
    await userEvent.click(canvas.getByRole('button', { name: 'Send' }));

    const expandModel = await waitFor(
      () =>
        canvas.getByRole('button', {
          name: 'Open ACP bridge in the full subsystem model view',
        }),
      { timeout: 15000 },
    );
    await userEvent.click(expandModel);

    const modelView = await canvas.findByRole('region', {
      name: 'Subsystem model: ACP bridge',
    });
    const model = within(modelView);
    await userEvent.click(
      await model.findByRole('button', {
        name: 'Session update reaches the chat',
      }),
    );
    const star = await model.findByTitle('Key step');
    const stepButton = star.parentElement?.querySelector('button');
    if (stepButton) await userEvent.click(stepButton);
    await waitFor(
      () =>
        model.getByText(
          /main-process handler turns an ACP chunk into a TIPC event/,
        ),
      { timeout: 5000 },
    );
  },
};

type AcpToolMessage = Extract<AcpChatMessage, { role: 'tool' }>;
type ToolPrototypeMode = 'attach-and-open' | 'attach-only';
type ToolPrototypeArgs = React.ComponentProps<typeof ACPSessionView> & {
  /** Prototype-only control: which MCP behavior to replay. */
  toolMode?: ToolPrototypeMode;
};
type ToolPrototypeStory = Omit<
  StoryObj<typeof ACPSessionView>,
  'args' | 'argTypes' | 'render'
> & {
  args?: Partial<ToolPrototypeArgs>;
  argTypes?: Record<string, unknown>;
  render: (args: ToolPrototypeArgs) => React.ReactElement;
};

const prototypeSessionId = 'ses_story';
const prototypeConversation: AcpChatMessage[] = [
  {
    id: 'prototype-user-1',
    role: 'user',
    text: 'Can you work with the ACP bridge subsystem model?',
  },
  {
    id: 'prototype-agent-1',
    role: 'agent',
    text: 'Yes. I can attach it to this session and, if you want, show the full model right here.',
  },
];
const prototypePrompt = 'Attach it and show me the model.';

function bridgeRequestToolMessage(
  id: string,
  title: string,
  status: AcpToolMessage['status'],
  input: unknown,
  output?: unknown,
): AcpToolMessage {
  return {
    id,
    role: 'tool',
    toolCallId: `${id}-call`,
    title,
    name: 'mcp__principal-mcp__bridge_request',
    kind: 'execute',
    status,
    detail: 'Principal MCP bridge',
    rawInput: input,
    ...(output === undefined ? {} : { rawOutput: output }),
  };
}

function openSubsystemModelToolMessage(
  status: AcpToolMessage['status'],
  output?: unknown,
): AcpToolMessage {
  return {
    id: 'prototype-tool-open-model',
    role: 'tool',
    toolCallId: 'prototype-call-open-model',
    title: 'Opening ACP bridge in this chat',
    name: 'mcp__principal-mcp__open_subsystem_model',
    kind: 'execute',
    status,
    detail: 'Principal MCP',
    rawInput: {
      sessionId: prototypeSessionId,
      modelId: guidedModelId,
      title: 'ACP bridge',
      associate: true,
    },
    ...(output === undefined ? {} : { rawOutput: output }),
  };
}

/**
 * Prototype of the dedicated MCP driving tool. The `toolMode` control switches
 * between association only and association followed by the open event, so the
 * UX can be refined before the real bridge is involved. The sequence runs on
 * mount (and whenever the control changes) rather than waiting for `play`.
 */
export const McpToolDrivenModelView: ToolPrototypeStory = {
  args: {
    agent: getAcpAgent('opencode'),
    workspacePath: '~/Developer/principal-ade/electron-app',
    repository: { owner: 'principal-ai', name: 'electron-app' },
    sessionTitle: 'ACP bridge · MCP tool prototype',
    toolMode: 'attach-and-open',
    messages: prototypeConversation,
    permissions: [],
    isPrompting: false,
    hideThinking: true,
    onToggleHideThinking: () => {},
    onSend: () => {},
    onStop: () => {},
    onRespondPermission: () => {},
  },
  argTypes: {
    toolMode: {
      control: 'inline-radio',
      options: ['attach-and-open', 'attach-only'],
      description:
        'Prototype control: replay the dedicated open tool, or stop after attaching the model.',
    },
  },
  parameters: {
    docs: {
      description: {
        story:
          'Replays the Principal MCP tool calls as live ACP tool-card updates. In attach-and-open mode the final tool call dispatches the same open-artifact event the real bridge sends, so the full-surface model view opens while the composer stays mounted.',
      },
    },
  },
  render: ({ toolMode = 'attach-and-open', ...viewArgs }) => {
    const [liveMessages, setLiveMessages] = useState<AcpChatMessage[]>(
      prototypeConversation,
    );
    const [prompting, setPrompting] = useState(false);
    const [modelViewRequest, setModelViewRequest] = useState<{
      modelId: string;
      title: string;
      requestId: string;
    } | null>(null);
    const mountedRef = useRef(true);
    const generationRef = useRef(0);
    const followUpRef = useRef(0);

    useEffect(() => {
      mountedRef.current = true;
      return () => {
        mountedRef.current = false;
      };
    }, []);

    const isCurrent = useCallback(
      (generation: number) =>
        mountedRef.current && generation === generationRef.current,
      [],
    );

    const append = useCallback(
      (message: AcpChatMessage, generation: number) => {
        if (!isCurrent(generation)) return;
        setLiveMessages((previous) => [...previous, message]);
      },
      [isCurrent],
    );

    const updateTool = useCallback(
      (id: string, patch: Partial<AcpToolMessage>, generation: number) => {
        if (!isCurrent(generation)) return;
        setLiveMessages((previous) =>
          previous.map((message) =>
            message.id === id
              ? ({ ...message, ...patch } as AcpChatMessage)
              : message,
          ),
        );
      },
      [isCurrent],
    );

    const readToolId = 'prototype-tool-read-model';
    const associateToolId = 'prototype-tool-associate-model';

    const run = useCallback(async () => {
      const generation = ++generationRef.current;
      setLiveMessages(prototypeConversation);
      setModelViewRequest(null);
      setPrompting(true);

      append(
        { id: 'prototype-user-2', role: 'user', text: prototypePrompt },
        generation,
      );
      await sleep(300);
      append(
        {
          id: 'prototype-agent-2',
          role: 'agent',
          text: 'On it — I’ll read the model and attach it to this ACP session.',
        },
        generation,
      );
      await sleep(300);

      append(
        bridgeRequestToolMessage(
          readToolId,
          'Reading the ACP bridge model',
          'in_progress',
          {
            method: 'GET',
            path: `/api/subsystem-models/${guidedModelId}`,
          },
        ),
        generation,
      );
      await sleep(300);
      updateTool(
        readToolId,
        {
          status: 'completed',
          rawOutput: {
            success: true,
            model: { id: guidedModelId, title: 'ACP bridge' },
          },
        },
        generation,
      );
      await sleep(300);

      append(
        bridgeRequestToolMessage(
          associateToolId,
          'Associating the ACP bridge model',
          'in_progress',
          {
            method: 'POST',
            path: `/api/acp/sessions/${prototypeSessionId}/artifacts`,
            body: {
              kind: 'subsystem-model',
              id: guidedModelId,
              title: 'ACP bridge',
            },
          },
        ),
        generation,
      );
      await sleep(300);
      updateTool(
        associateToolId,
        {
          status: 'completed',
          rawOutput: {
            success: true,
            artifact: {
              kind: 'subsystem-model',
              id: guidedModelId,
              title: 'ACP bridge',
            },
          },
        },
        generation,
      );
      await sleep(300);

      if (toolMode === 'attach-only') {
        append(
          {
            id: 'prototype-agent-attach-only',
            role: 'agent',
            text: 'The model is attached. Open it from the Artifacts panel whenever you want to see it.',
          },
          generation,
        );
        if (isCurrent(generation)) setPrompting(false);
        return;
      }

      append(openSubsystemModelToolMessage('in_progress'), generation);
      await sleep(300);
      updateTool(
        'prototype-tool-open-model',
        {
          status: 'completed',
          rawOutput: {
            success: true,
            associated: true,
            opened: true,
            artifact: {
              kind: 'subsystem-model',
              id: guidedModelId,
              title: 'ACP bridge',
            },
          },
        },
        generation,
      );
      if (isCurrent(generation)) {
        setModelViewRequest({
          modelId: guidedModelId,
          title: 'ACP bridge',
          requestId: `prototype-open-${generation}`,
        });
      }
      await sleep(300);
      append(
        {
          id: 'prototype-agent-open',
          role: 'agent',
          text: 'The model is open full-surface. You can keep chatting while you look at it.',
        },
        generation,
      );
      if (isCurrent(generation)) setPrompting(false);
    }, [append, isCurrent, toolMode, updateTool]);

    useEffect(() => {
      void run();
    }, [run]);

    const handleSend = useCallback(
      (text: string) => {
        const generation = generationRef.current;
        followUpRef.current += 1;
        const id = `prototype-followup-${followUpRef.current}`;
        append({ id: `${id}-user`, role: 'user', text }, generation);
        append(
          {
            id: `${id}-agent`,
            role: 'agent',
            text: 'Got it — the model view stays available while we continue the session.',
          },
          generation,
        );
      },
      [append],
    );

    return (
      <ACPSessionView
        {...viewArgs}
        messages={liveMessages}
        isPrompting={prompting}
        initialModelView={modelViewRequest}
        onSend={handleSend}
      />
    );
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('tab', { name: 'Tools' }));
    await waitFor(
      () =>
        canvas.getByText('Opening ACP bridge in this chat', { exact: true }),
      { timeout: 15000 },
    );
    const modelView = await canvas.findByRole('region', {
      name: 'Subsystem model: ACP bridge',
    });
    await within(modelView).findByRole('button', {
      name: 'Session update reaches the chat',
    });
    await canvas.findByRole('textbox', { name: 'Message the agent' });
  },
};
