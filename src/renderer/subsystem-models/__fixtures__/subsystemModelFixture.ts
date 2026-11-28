import type { SubsystemModelHydrated } from '@principal-ai/subsystems-core';

const purl = 'pkg:github/principal-ai/electron-app';
const hash = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const span = (startLine: number, endLine = startLine) => ({
  startLine,
  endLine,
  contentHash: hash,
});

/** A small, valid model used by graph and ACP model-view stories. */
export const acpStorySubsystemModel: SubsystemModelHydrated = {
  id: 'sm_acp_story',
  title: 'ACP bridge',
  description: 'How an ACP session update reaches the renderer and its chat.',
  notes:
    'The agent session pushes updates from the main process through TIPC. The tab renders them as chat messages, while artifacts attach the topics, models, and drawings the agent is working with.',
  createdAtCommits: { [purl]: 'storybook' },
  components: [
    {
      alias: 'session-service',
      name: 'AcpService',
      construct: 'class',
      file: 'src/main/acp/AcpService.ts',
      purl,
      symbol: 'AcpService',
      purpose: 'owns the ACP client session and forwards its updates',
      role: 'entry',
      process: 'main',
      declaration: {
        kind: 'class',
        methods: [
          {
            nodeId: 'session-service-update',
            name: 'handleSessionUpdate',
            parameters: [{ name: 'update', type: 'SessionNotification' }],
          },
          {
            nodeId: 'session-service-prompt',
            name: 'prompt',
            parameters: [{ name: 'text', type: 'string' }],
          },
        ],
        properties: [],
        extends: [],
        implements: [],
      },
      declarationSpan: span(40, 120),
    },
    {
      alias: 'session-event',
      name: 'AcpSessionEvent',
      construct: 'interface',
      file: 'src/shared/acp/acpEvents.ts',
      purl,
      symbol: 'AcpSessionEvent',
      purpose: 'the payload crossing the main-to-renderer boundary',
      declaration: {
        kind: 'type',
        properties: [
          { name: 'sessionId', type: 'string' },
          { name: 'update', type: 'SessionNotification' },
        ],
      },
      declarationSpan: span(12, 24),
    },
    {
      alias: 'tab-content',
      name: 'ACPTabContent',
      construct: 'class',
      file: 'src/renderer/dev-workspace/acp-client/ACPTabContent.tsx',
      purl,
      symbol: 'ACPTabContent',
      purpose: 'hosts a live agent session tab and its event subscription',
      process: 'renderer',
      declaration: {
        kind: 'class',
        methods: [
          {
            nodeId: 'tab-content-apply',
            name: 'applyUpdate',
            parameters: [{ name: 'event', type: 'AcpSessionEvent' }],
          },
        ],
        properties: [],
        extends: [],
        implements: [],
      },
      declarationSpan: span(80, 160),
    },
    {
      alias: 'session-view',
      name: 'ACPSessionView',
      construct: 'function',
      file: 'src/renderer/dev-workspace/acp-client/ACPSessionView.tsx',
      purl,
      symbol: 'ACPSessionView',
      purpose: 'renders the transcript, artifact previews, and composer',
      process: 'renderer',
      declaration: {
        kind: 'function',
        parameters: [{ name: 'props', type: 'ACPSessionViewProps' }],
        returnType: 'ReactElement',
      },
      declarationSpan: span(1982, 2100),
    },
    {
      alias: 'model-view',
      name: 'ACPModelViewOverlay',
      construct: 'function',
      file: 'src/renderer/dev-workspace/acp-client/ACPSessionView.tsx',
      purl,
      symbol: 'ACPModelViewOverlay',
      purpose: 'full-surface subsystem model view with the composer still live',
      process: 'renderer',
      declaration: {
        kind: 'function',
        parameters: [{ name: 'props', type: 'ACPModelViewOverlayProps' }],
        returnType: 'ReactElement',
      },
      declarationSpan: span(1880, 1930),
    },
  ],
  trails: [
    {
      id: 'trail-session-update',
      title: 'Session update reaches the chat',
      steps: [
        {
          from: 'session-service',
          to: 'session-event',
          mechanism: 'produces',
          file: 'src/main/acp/AcpService.ts',
          purl,
          symbol: 'handleSessionUpdate',
          span: span(70, 78),
          annotation: 'Each agent message chunk is wrapped as a TIPC event.',
        },
        {
          from: 'session-event',
          to: 'tab-content',
          mechanism: 'feeds',
          file: 'src/shared/acp/acpEvents.ts',
          purl,
          symbol: 'AcpSessionEvent',
          span: span(16, 20),
        },
        {
          from: 'tab-content',
          to: 'session-view',
          mechanism: 'calls',
          file: 'src/renderer/dev-workspace/acp-client/ACPTabContent.tsx',
          purl,
          symbol: 'applyUpdate',
          span: span(110, 118),
          site: {
            symbol: 'ACPTabContent.applyUpdate',
            span: span(80, 160),
            construct: 'class',
          },
          target: {
            purl,
            file: 'src/renderer/dev-workspace/acp-client/ACPSessionView.tsx',
            symbol: 'ACPSessionView',
            span: span(1982, 2100),
            construct: 'function',
          },
        },
      ],
    },
    {
      id: 'trail-open-model',
      title: 'Opening the driving subsystem model',
      steps: [
        {
          from: 'session-view',
          to: 'model-view',
          mechanism: 'calls',
          file: 'src/renderer/dev-workspace/acp-client/ACPSessionView.tsx',
          purl,
          symbol: 'openModelView',
          span: span(2240, 2258),
          site: {
            symbol: 'ACPSessionView',
            span: span(1982, 2100),
            construct: 'function',
          },
          target: {
            purl,
            file: 'src/renderer/dev-workspace/acp-client/ACPSessionView.tsx',
            symbol: 'ACPModelViewOverlay',
            span: span(1880, 1930),
            construct: 'function',
          },
          annotation:
            'The transcript is replaced while the composer stays put.',
        },
      ],
    },
  ],
};
