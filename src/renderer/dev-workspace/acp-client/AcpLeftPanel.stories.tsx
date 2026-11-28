import React from 'react';
import type { Meta, StoryObj } from '@storybook/react-webpack5';
import { fn } from 'storybook/test';
import { ThemeProvider, slateNeonTheme } from '@principal-ade/industry-theme';
import { MessagesSquare } from 'lucide-react';
import {
  AcpLeftPanel,
  type AcpLeftPanelProps,
  type AcpLeftPanelSession,
} from './AcpLeftPanel';

const minutesAgo = (minutes: number) =>
  new Date(Date.now() - minutes * 60_000).toISOString();
const hoursAgo = (hours: number) =>
  new Date(Date.now() - hours * 3_600_000).toISOString();
const daysAgo = (days: number) =>
  new Date(Date.now() - days * 86_400_000).toISOString();

const fixtureSessions: AcpLeftPanelSession[] = [
  {
    id: 'acp-electron-sidebar',
    title: 'Explore an ACP-only sidebar hierarchy',
    directory: '/Users/griever/Developer/principal-ade/electron-app',
    agent: 'opencode',
    sessionId: 'ses_electron_sidebar',
    repository: { owner: 'principal-ade', name: 'electron-app' },
    updatedAt: minutesAgo(2),
    activity: 'working',
    pinned: true,
  },
  {
    id: 'acp-electron-artifacts',
    title: 'Persist ACP artifact associations',
    directory: '/Users/griever/Developer/principal-ade/electron-app',
    agent: 'claude',
    sessionId: 'ses_electron_artifacts',
    repository: { owner: 'principal-ade', name: 'electron-app' },
    updatedAt: minutesAgo(9),
    activity: 'waiting',
    pullRequest: {
      owner: 'principal-ade',
      repo: 'electron-app',
      number: 412,
      url: 'https://github.com/principal-ade/electron-app/pull/412',
      state: 'open',
    },
  },
  {
    id: 'acp-electron-mcp',
    title: 'Review MCP bridge session routes',
    directory: '/Users/griever/Developer/principal-ade/electron-app',
    agent: 'opencode',
    sessionId: 'ses_electron_mcp',
    repository: { owner: 'principal-ade', name: 'electron-app' },
    updatedAt: hoursAgo(3),
    activity: 'idle',
  },
  {
    id: 'acp-t3-sidebar',
    title: 'Compare sidebar shell behavior',
    directory: '/Users/griever/Developer/pingdotgg/t3code',
    agent: 'opencode',
    sessionId: 'ses_t3_sidebar',
    repository: { owner: 'pingdotgg', name: 't3code' },
    updatedAt: minutesAgo(24),
    activity: 'idle',
  },
  {
    id: 'acp-t3-focus',
    title: 'Trace focus restoration and row keyboard navigation',
    directory: '/Users/griever/Developer/pingdotgg/t3code',
    agent: 'cursor',
    sessionId: 'ses_t3_focus',
    repository: { owner: 'pingdotgg', name: 't3code' },
    updatedAt: hoursAgo(7),
    activity: 'idle',
    pinned: true,
    pullRequest: {
      owner: 'pingdotgg',
      repo: 't3code',
      number: 731,
      url: 'https://github.com/pingdotgg/t3code/pull/731',
      state: 'merged',
    },
  },
  {
    id: 'acp-subsystems-emphasis',
    title: 'Model emphasis events',
    directory: '/Users/griever/Developer/principal-ai/subsystems',
    agent: 'codex',
    sessionId: 'ses_subsystems_emphasis',
    repository: { owner: 'principal-ai', name: 'subsystems' },
    updatedAt: minutesAgo(16),
    activity: 'working',
  },
  {
    id: 'acp-scratch-protocol',
    title: 'Protocol handshake notes',
    directory: '/Users/griever/Developer/scratch/acp-spike',
    agent: 'claude',
    sessionId: 'ses_scratch_protocol',
    updatedAt: daysAgo(2),
    activity: 'error',
  },
];

const PANEL_MIN_WIDTH = 240;
const PANEL_MAX_WIDTH = 520;

function clampPanelWidth(width: number): number {
  const viewportMaximum =
    typeof window === 'undefined'
      ? PANEL_MAX_WIDTH
      : Math.max(PANEL_MIN_WIDTH, window.innerWidth - 48);
  return Math.max(
    PANEL_MIN_WIDTH,
    Math.min(width, Math.min(PANEL_MAX_WIDTH, viewportMaximum)),
  );
}

interface PanelFrameProps {
  children: React.ReactNode;
  onWidthChange?: (width: number) => void;
}

function PanelFrame({ children, onWidthChange }: PanelFrameProps) {
  const [width, setWidth] = React.useState(() => clampPanelWidth(300));
  const [dragging, setDragging] = React.useState(false);
  const dragRef = React.useRef<{
    pointerId: number;
    startX: number;
    startWidth: number;
  } | null>(null);

  const updateWidth = (nextWidth: number) => {
    const clamped = clampPanelWidth(nextWidth);
    setWidth(clamped);
    onWidthChange?.(clamped);
  };

  return (
    <div
      style={{
        display: 'flex',
        height: '100vh',
        flex: '0 0 auto',
      }}
    >
      <div
        style={{
          width,
          height: '100%',
          borderRight: `1px solid ${slateNeonTheme.colors.border}`,
        }}
      >
        {children}
      </div>
      <div
        role="separator"
        aria-label="Resize ACP panel"
        aria-orientation="vertical"
        aria-valuemin={PANEL_MIN_WIDTH}
        aria-valuemax={clampPanelWidth(PANEL_MAX_WIDTH)}
        aria-valuenow={width}
        tabIndex={0}
        title="Drag to resize ACP panel"
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          event.preventDefault();
          event.currentTarget.setPointerCapture(event.pointerId);
          dragRef.current = {
            pointerId: event.pointerId,
            startX: event.clientX,
            startWidth: width,
          };
          setDragging(true);
        }}
        onPointerMove={(event) => {
          const drag = dragRef.current;
          if (!drag || drag.pointerId !== event.pointerId) return;
          updateWidth(drag.startWidth + event.clientX - drag.startX);
        }}
        onPointerUp={(event) => {
          if (dragRef.current?.pointerId !== event.pointerId) return;
          dragRef.current = null;
          setDragging(false);
          if (event.currentTarget.hasPointerCapture(event.pointerId)) {
            event.currentTarget.releasePointerCapture(event.pointerId);
          }
        }}
        onLostPointerCapture={() => {
          dragRef.current = null;
          setDragging(false);
        }}
        onDoubleClick={() => updateWidth(300)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowLeft') {
            event.preventDefault();
            updateWidth(width - 16);
          } else if (event.key === 'ArrowRight') {
            event.preventDefault();
            updateWidth(width + 16);
          } else if (event.key === 'Home') {
            event.preventDefault();
            updateWidth(PANEL_MIN_WIDTH);
          } else if (event.key === 'End') {
            event.preventDefault();
            updateWidth(PANEL_MAX_WIDTH);
          }
        }}
        style={{
          position: 'relative',
          width: 6,
          flex: '0 0 6px',
          cursor: 'col-resize',
          touchAction: 'none',
          backgroundColor: dragging
            ? `${slateNeonTheme.colors.accent}22`
            : 'transparent',
          outline: 'none',
        }}
      >
        <span
          aria-hidden="true"
          style={{
            position: 'absolute',
            top: 0,
            bottom: 0,
            left: 2,
            width: 1,
            backgroundColor: dragging
              ? slateNeonTheme.colors.accent
              : slateNeonTheme.colors.border,
          }}
        />
      </div>
    </div>
  );
}

interface DockedPreviewProps extends AcpLeftPanelProps {}

function DockedPreview(args: DockedPreviewProps) {
  const [activeSessionId, setActiveSessionId] = React.useState(
    args.activeSessionId ?? args.sessions[0]?.id ?? null,
  );
  const [notice, setNotice] = React.useState<string | null>(null);
  const [panelWidth, setPanelWidth] = React.useState(300);
  const activeSession = args.sessions.find(
    (session) => session.id === activeSessionId,
  );

  return (
    <div
      style={{
        display: 'flex',
        width: '100vw',
        height: '100vh',
        overflow: 'hidden',
        backgroundColor: slateNeonTheme.colors.background,
      }}
    >
      <PanelFrame onWidthChange={setPanelWidth}>
        <AcpLeftPanel
          {...args}
          activeSessionId={activeSessionId}
          onSelectSession={(sessionId) => {
            setActiveSessionId(sessionId);
            args.onSelectSession?.(sessionId);
          }}
          onNewSession={() => {
            setNotice('New ACP session requested.');
            args.onNewSession?.();
          }}
          onNewSessionInProject={(projectKey) => {
            setNotice(`New ACP session requested in ${projectKey}.`);
            args.onNewSessionInProject?.(projectKey);
          }}
        />
      </PanelFrame>

      <main
        style={{
          display: 'flex',
          flex: '1 1 auto',
          minWidth: 0,
          height: '100%',
          flexDirection: 'column',
        }}
      >
        <header
          style={{
            display: 'flex',
            height: 44,
            flex: '0 0 auto',
            alignItems: 'center',
            gap: 10,
            padding: '0 16px',
            borderBottom: `1px solid ${slateNeonTheme.colors.border}`,
            color: slateNeonTheme.colors.text,
            fontFamily: slateNeonTheme.fonts.body,
            fontSize: slateNeonTheme.fontSizes[1],
          }}
        >
          <MessagesSquare size={15} aria-hidden="true" />
          <span
            style={{
              flex: 1,
              minWidth: 0,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {activeSession?.title ?? 'ACP session'}
          </span>
          <span style={{ color: slateNeonTheme.colors.textTertiary }}>
            {activeSession?.repository
              ? `${activeSession.repository.owner}/${activeSession.repository.name}`
              : activeSession?.directory}
          </span>
        </header>
        <div
          style={{
            display: 'flex',
            flex: 1,
            minHeight: 0,
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 10,
            padding: 32,
            color: slateNeonTheme.colors.textTertiary,
            fontFamily: slateNeonTheme.fonts.body,
            fontSize: slateNeonTheme.fontSizes[1],
            lineHeight: slateNeonTheme.lineHeights.relaxed,
            textAlign: 'center',
          }}
        >
          <MessagesSquare size={28} aria-hidden="true" />
          <strong style={{ color: slateNeonTheme.colors.textSecondary }}>
            ACP conversation preview
          </strong>
          <span>
            The sidebar is prop-driven and not wired into the workspace yet.
            Selecting a row updates this preview only.
          </span>
        </div>
      </main>

      {notice ? (
        <button
          type="button"
          role="status"
          onClick={() => setNotice(null)}
          style={{
            position: 'absolute',
            left: panelWidth + 16,
            bottom: 16,
            zIndex: 2,
            padding: '7px 11px',
            border: `1px solid ${slateNeonTheme.colors.border}`,
            borderRadius: slateNeonTheme.radii[1],
            backgroundColor: slateNeonTheme.colors.surface,
            color: slateNeonTheme.colors.text,
            cursor: 'pointer',
            fontFamily: slateNeonTheme.fonts.body,
            fontSize: slateNeonTheme.fontSizes[1],
          }}
        >
          {notice}
        </button>
      ) : null}
    </div>
  );
}

const meta: Meta<typeof AcpLeftPanel> = {
  title: 'Panels/AcpLeftPanel',
  component: AcpLeftPanel,
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          'An unwired, ACP-only sidebar concept. It borrows T3 Code’s project-folder hierarchy and compact session rows, while every visual token comes from the Principal industry theme. Drag the separator (or use arrow keys) to resize the preview. Fixtures only — no ACP runtime or persisted tab data is touched.',
      },
    },
  },
  decorators: [
    (Story) => (
      <ThemeProvider theme={slateNeonTheme}>
        <div
          style={{
            width: '100vw',
            height: '100vh',
            overflow: 'hidden',
            backgroundColor: slateNeonTheme.colors.background,
          }}
        >
          <Story />
        </div>
      </ThemeProvider>
    ),
  ],
  args: {
    sessions: fixtureSessions,
    activeSessionId: 'acp-electron-sidebar',
    onSelectSession: fn(),
    onNewSession: fn(),
    onNewSessionInProject: fn(),
  },
};

export default meta;
type Story = StoryObj<typeof meta>;

/** The panel at its docked width, with mixed agents and activity states. */
export const Default: Story = {
  render: (args) => (
    <PanelFrame>
      <AcpLeftPanel {...args} />
    </PanelFrame>
  ),
};

/** The intended placement beside an ACP conversation. */
export const Docked: Story = {
  render: (args) => <DockedPreview {...args} />,
};

/** A project group starts collapsed; its dot still surfaces active work. */
export const CollapsedProject: Story = {
  args: {
    defaultCollapsedProjects: ['principal-ade/electron-app'],
  },
  render: (args) => (
    <PanelFrame>
      <AcpLeftPanel {...args} />
    </PanelFrame>
  ),
};

export const Empty: Story = {
  args: { sessions: [] },
  render: (args) => (
    <PanelFrame>
      <AcpLeftPanel {...args} />
    </PanelFrame>
  ),
};

export const Loading: Story = {
  args: { sessions: [], loading: true },
  render: (args) => (
    <PanelFrame>
      <AcpLeftPanel {...args} />
    </PanelFrame>
  ),
};

export const LoadError: Story = {
  args: {
    sessions: [],
    error: 'Could not load ACP sessions.',
  },
  render: (args) => (
    <PanelFrame>
      <AcpLeftPanel {...args} />
    </PanelFrame>
  ),
};
