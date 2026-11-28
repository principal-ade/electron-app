/**
 * ACP-only workspace sidebar.
 *
 * Prop-driven and intentionally unwired: the workspace host will eventually
 * supply ACP tab descriptors and activity, while Storybook uses fixtures.
 */

import React, { useMemo, useState } from 'react';
import { useTheme } from '@principal-ade/industry-theme';
import {
  AlertCircle,
  ChevronDown,
  FolderGit2,
  GitPullRequest,
  Loader2,
  MessagesSquare,
  Pin,
  Plus,
  Search,
  SquarePen,
  X,
} from 'lucide-react';
import {
  getAcpAgent,
  type AcpAgentId,
} from '../../../shared/main-process-api-interfaces/AcpAPI';
import { AgentSessionIcon } from '../../sessions-view/AgentSessionIcon';

export type AcpSessionActivity = 'working' | 'waiting' | 'idle' | 'error';

export interface AcpLeftPanelSession {
  /** Stable workspace tab id. */
  id: string;
  title: string;
  /** Absolute directory the agent session runs in. */
  directory: string;
  agent?: AcpAgentId;
  /** Agent-owned resumable session id, when one exists. */
  sessionId?: string;
  repository?: {
    owner: string;
    name: string;
    avatarUrl?: string;
  };
  pullRequest?: {
    owner: string;
    repo: string;
    number: number;
    url: string;
    state?: 'open' | 'merged' | 'closed';
  };
  updatedAt?: string;
  activity?: AcpSessionActivity;
  pinned?: boolean;
}

export interface AcpLeftPanelProps {
  sessions: readonly AcpLeftPanelSession[];
  activeSessionId?: string | null;
  loading?: boolean;
  error?: string | null;
  /** Project keys (`owner/name` or directory) collapsed on first render. */
  defaultCollapsedProjects?: readonly string[];
  onSelectSession?: (sessionId: string) => void;
  onNewSession?: () => void;
  onNewSessionInProject?: (projectKey: string) => void;
}

interface SessionGroup {
  key: string;
  name: string;
  sessions: AcpLeftPanelSession[];
  activity: AcpSessionActivity;
  latestUpdatedAt: number;
}

function timestampOf(value?: string): number {
  const timestamp = value ? Date.parse(value) : Number.NaN;
  return Number.isFinite(timestamp) ? timestamp : 0;
}

function timeAgo(value?: string): string {
  const timestamp = timestampOf(value);
  if (!timestamp) return '';

  const seconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (seconds < 60) return 'just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months}mo ago`;
  return `${Math.floor(months / 12)}y ago`;
}

function directoryName(directory: string): string {
  const trimmed = directory.replace(/[\\/]+$/, '');
  const parts = trimmed.split(/[\\/]/).filter(Boolean);
  return parts.at(-1) || 'Workspace';
}

function strongestActivity(
  sessions: readonly AcpLeftPanelSession[],
): AcpSessionActivity {
  if (sessions.some((session) => session.activity === 'error')) return 'error';
  if (sessions.some((session) => session.activity === 'waiting'))
    return 'waiting';
  if (sessions.some((session) => session.activity === 'working'))
    return 'working';
  return 'idle';
}

function groupSessions(
  sessions: readonly AcpLeftPanelSession[],
): SessionGroup[] {
  const groups = new Map<string, SessionGroup>();

  for (const session of sessions) {
    const key = session.repository
      ? `${session.repository.owner}/${session.repository.name}`
      : session.directory;
    const existing = groups.get(key);
    if (existing) {
      existing.sessions.push(session);
      existing.latestUpdatedAt = Math.max(
        existing.latestUpdatedAt,
        timestampOf(session.updatedAt),
      );
      continue;
    }

    groups.set(key, {
      key,
      name: session.repository?.name ?? directoryName(session.directory),
      sessions: [session],
      activity: 'idle',
      latestUpdatedAt: timestampOf(session.updatedAt),
    });
  }

  return Array.from(groups.values())
    .map((group) => ({
      ...group,
      activity: strongestActivity(group.sessions),
      sessions: [...group.sessions].sort(
        (left, right) =>
          timestampOf(right.updatedAt) - timestampOf(left.updatedAt),
      ),
    }))
    .sort((left, right) => right.latestUpdatedAt - left.latestUpdatedAt);
}

function sessionMatchesQuery(
  session: AcpLeftPanelSession,
  normalizedQuery: string,
): boolean {
  if (!normalizedQuery) return true;
  const agent = session.agent ? getAcpAgent(session.agent) : null;
  return [
    session.title,
    session.directory,
    session.sessionId,
    session.repository?.owner,
    session.repository?.name,
    session.pullRequest?.repo,
    session.pullRequest?.number.toString(),
    agent?.name,
  ].some((value) => value?.toLowerCase().includes(normalizedQuery));
}

function AcpAgentMark({
  agent,
  size = 14,
  color,
}: {
  agent?: AcpAgentId;
  size?: number;
  color: string;
}) {
  if (agent === 'opencode' || agent === 'claude' || agent === 'cursor') {
    return (
      <AgentSessionIcon
        agent={getAcpAgent(agent).name as 'OpenCode' | 'Claude Code' | 'Cursor'}
        size={size}
        color={color}
      />
    );
  }

  if (agent) {
    const definition = getAcpAgent(agent);
    return (
      <span
        data-agent-icon={definition.id}
        aria-hidden="true"
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          width: size,
          height: size,
          flex: `0 0 ${size}px`,
          borderRadius: 3,
          backgroundColor: `${color}18`,
          color,
          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
          fontSize: Math.max(7, size - 6),
          fontWeight: 700,
          lineHeight: 1,
        }}
      >
        {definition.monogram}
      </span>
    );
  }

  return <MessagesSquare size={size} color={color} aria-hidden="true" />;
}

export const AcpLeftPanel: React.FC<AcpLeftPanelProps> = ({
  sessions,
  activeSessionId = null,
  loading = false,
  error = null,
  defaultCollapsedProjects = [],
  onSelectSession,
  onNewSession,
  onNewSessionInProject,
}) => {
  const { theme, mode } = useTheme();
  const [query, setQuery] = useState('');
  const [collapsedProjects, setCollapsedProjects] = useState(
    () => new Set(defaultCollapsedProjects),
  );
  const [hoveredProjectKey, setHoveredProjectKey] = useState<string | null>(
    null,
  );
  const [hoveredSessionId, setHoveredSessionId] = useState<string | null>(null);

  const spacing = {
    xs: theme.space?.[1] ?? 4,
    sm: theme.space?.[2] ?? 8,
    md: theme.space?.[3] ?? 12,
    lg: theme.space?.[4] ?? 16,
  };
  const radius = theme.radii?.[1] ?? 6;
  const normalizedQuery = query.trim().toLowerCase();
  const visibleGroups = useMemo(
    () =>
      groupSessions(
        sessions.filter((session) =>
          sessionMatchesQuery(session, normalizedQuery),
        ),
      ),
    [sessions, normalizedQuery],
  );
  const workingCount = sessions.filter(
    (session) => session.activity === 'working',
  ).length;
  const waitingCount = sessions.filter(
    (session) => session.activity === 'waiting',
  ).length;
  const sessionCountLabel = sessions.length === 1 ? 'session' : 'sessions';
  const waitingLabel =
    waitingCount === 1 ? 'needs attention' : 'need attention';

  const toggleProject = (projectKey: string) => {
    setCollapsedProjects((current) => {
      const next = new Set(current);
      if (next.has(projectKey)) next.delete(projectKey);
      else next.add(projectKey);
      return next;
    });
  };

  const activityMeta = (
    activity: AcpSessionActivity,
  ): { label: string; color: string } => {
    if (activity === 'working') {
      return { label: 'Working', color: theme.colors.info };
    }
    if (activity === 'waiting') {
      return { label: 'Needs attention', color: theme.colors.warning };
    }
    if (activity === 'error') {
      return { label: 'Error', color: theme.colors.error };
    }
    return { label: 'Ready', color: theme.colors.textTertiary };
  };

  const iconButtonStyle: React.CSSProperties = {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: 26,
    height: 26,
    padding: 0,
    border: 'none',
    borderRadius: radius,
    backgroundColor: 'transparent',
    color: theme.colors.textSecondary,
    cursor: 'pointer',
  };

  const renderEmptyState = (
    message: string,
    kind: 'empty' | 'loading' | 'error' = 'empty',
  ) => (
    <div
      role={
        kind === 'error' ? 'alert' : kind === 'loading' ? 'status' : undefined
      }
      style={{
        display: 'flex',
        flex: 1,
        minHeight: 0,
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: spacing.sm,
        padding: spacing.lg * 2,
        color:
          kind === 'error' ? theme.colors.error : theme.colors.textTertiary,
        fontFamily: theme.fonts.body,
        fontSize: theme.fontSizes[1],
        lineHeight: theme.lineHeights.body,
        textAlign: 'center',
      }}
    >
      {kind === 'loading' ? (
        <Loader2 size={20} aria-hidden="true" />
      ) : kind === 'error' ? (
        <AlertCircle size={20} aria-hidden="true" />
      ) : (
        <MessagesSquare size={22} aria-hidden="true" />
      )}
      <span>{message}</span>
    </div>
  );

  const renderList = () => {
    if (loading && sessions.length === 0) {
      return renderEmptyState('Loading ACP sessions…', 'loading');
    }
    if (error && sessions.length === 0) {
      return renderEmptyState(error, 'error');
    }
    if (sessions.length === 0) {
      return renderEmptyState('No ACP sessions yet. Start one to see it here.');
    }
    if (visibleGroups.length === 0) {
      return renderEmptyState('No ACP sessions match this filter.');
    }

    return visibleGroups.map((group, groupIndex) => {
      const collapsed = !normalizedQuery && collapsedProjects.has(group.key);
      const expanded = !collapsed;
      const groupStatus = activityMeta(group.activity);
      const groupHovered = hoveredProjectKey === group.key;
      const groupId = `acp-project-group-${groupIndex}`;

      return (
        <section key={group.key} aria-label={group.key}>
          <div
            style={{ position: 'relative' }}
            onMouseEnter={() => setHoveredProjectKey(group.key)}
            onMouseLeave={() => setHoveredProjectKey(null)}
          >
            <button
              type="button"
              aria-expanded={expanded}
              aria-controls={groupId}
              onClick={() => toggleProject(group.key)}
              style={{
                display: 'flex',
                width: '100%',
                height: 34,
                alignItems: 'center',
                gap: spacing.sm,
                padding: `0 ${spacing.sm}px`,
                border: 'none',
                backgroundColor: groupHovered
                  ? theme.colors.backgroundHover
                  : 'transparent',
                color: theme.colors.text,
                cursor: 'pointer',
                fontFamily: theme.fonts.body,
                fontSize: theme.fontSizes[1],
                fontWeight: theme.fontWeights.medium,
                textAlign: 'left',
              }}
            >
              <ChevronDown
                size={12}
                color={theme.colors.textTertiary}
                aria-hidden="true"
                style={{
                  flex: '0 0 auto',
                  transform: collapsed ? 'rotate(-90deg)' : 'rotate(0deg)',
                  transition: 'transform 120ms ease',
                }}
              />
              <FolderGit2
                size={14}
                color={theme.colors.textSecondary}
                aria-hidden="true"
                style={{ flex: '0 0 auto' }}
              />
              <span
                style={{
                  flex: 1,
                  minWidth: 0,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {group.name}
              </span>
              {group.activity !== 'idle' ? (
                <span
                  aria-label={groupStatus.label}
                  style={{
                    width: 6,
                    height: 6,
                    flex: '0 0 auto',
                    borderRadius: '50%',
                    backgroundColor: groupStatus.color,
                  }}
                />
              ) : null}
              {!(groupHovered && onNewSessionInProject) ? (
                <span
                  style={{
                    minWidth: 16,
                    color: theme.colors.textTertiary,
                    fontFamily: theme.fonts.monospace,
                    fontSize: theme.fontSizes[0],
                    fontVariantNumeric: 'tabular-nums',
                    textAlign: 'right',
                  }}
                >
                  {group.sessions.length}
                </span>
              ) : null}
            </button>
            {groupHovered && onNewSessionInProject ? (
              <button
                type="button"
                aria-label={`New ACP session in ${group.name}`}
                title={`New ACP session in ${group.name}`}
                onClick={() => onNewSessionInProject(group.key)}
                style={{
                  ...iconButtonStyle,
                  position: 'absolute',
                  top: 4,
                  right: spacing.xs,
                }}
              >
                <Plus size={13} aria-hidden="true" />
              </button>
            ) : null}
          </div>

          {expanded ? (
            <div
              id={groupId}
              role="group"
              aria-label={`${group.name} sessions`}
            >
              {group.sessions.map((session) => {
                const active = session.id === activeSessionId;
                const status = activityMeta(session.activity ?? 'idle');
                const showStatus = (session.activity ?? 'idle') !== 'idle';
                const agent = session.agent ? getAcpAgent(session.agent) : null;
                const agentColor = showStatus
                  ? status.color
                  : active
                    ? theme.colors.text
                    : theme.colors.textSecondary;
                const relativeTime = timeAgo(session.updatedAt);
                const linkedPullRequest =
                  session.pullRequest &&
                  session.pullRequest.state !== 'merged' &&
                  session.pullRequest.state !== 'closed'
                    ? session.pullRequest
                    : null;

                return (
                  <button
                    key={session.id}
                    type="button"
                    aria-current={active ? 'true' : undefined}
                    aria-label={`${session.title}, ${agent?.name ?? 'ACP'} session${
                      showStatus ? `, ${status.label}` : ''
                    }`}
                    onClick={() => onSelectSession?.(session.id)}
                    onMouseEnter={() => setHoveredSessionId(session.id)}
                    onMouseLeave={() => setHoveredSessionId(null)}
                    style={{
                      display: 'flex',
                      width: `calc(100% - ${spacing.sm * 2}px)`,
                      minHeight: linkedPullRequest ? 50 : 38,
                      margin: `1px ${spacing.sm}px`,
                      padding: `${linkedPullRequest ? spacing.xs + 2 : spacing.sm}px ${
                        spacing.sm + 2
                      }px ${linkedPullRequest ? spacing.xs + 2 : spacing.sm}px ${
                        spacing.sm + spacing.xs
                      }px`,
                      border: 'none',
                      borderRadius: radius,
                      backgroundColor: active
                        ? theme.colors.backgroundSecondary
                        : hoveredSessionId === session.id
                          ? theme.colors.backgroundHover
                          : 'transparent',
                      boxShadow:
                        active && mode === 'light'
                          ? `inset 0 0 0 1px color-mix(in srgb, ${theme.colors.border} 70%, transparent)`
                          : undefined,
                      color: theme.colors.text,
                      cursor: 'pointer',
                      fontFamily: theme.fonts.body,
                      textAlign: 'left',
                    }}
                  >
                    <span
                      style={{
                        display: 'flex',
                        flex: 1,
                        minWidth: 0,
                        flexDirection: 'column',
                        gap: linkedPullRequest ? spacing.xs : 0,
                      }}
                    >
                      <span
                        style={{
                          display: 'flex',
                          minWidth: 0,
                          alignItems: 'center',
                          gap: spacing.xs + 2,
                        }}
                      >
                        <span
                          style={{
                            display: 'inline-flex',
                            flex: '0 0 auto',
                            opacity: active || showStatus ? 1 : 0.65,
                          }}
                        >
                          <AcpAgentMark
                            agent={session.agent}
                            color={agentColor}
                          />
                        </span>
                        <span
                          style={{
                            flex: 1,
                            minWidth: 0,
                            overflow: 'hidden',
                            color: active
                              ? theme.colors.text
                              : theme.colors.textSecondary,
                            fontSize: theme.fontSizes[2],
                            fontWeight: active
                              ? theme.fontWeights.semibold
                              : theme.fontWeights.body,
                            lineHeight: theme.lineHeights.tight,
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {session.title}
                        </span>
                        {session.pinned ? (
                          <Pin
                            size={10}
                            color={theme.colors.textTertiary}
                            aria-label="Pinned"
                            style={{ flex: '0 0 auto' }}
                          />
                        ) : null}
                        {relativeTime ? (
                          <span
                            style={{
                              display: 'inline-flex',
                              flex: '0 0 auto',
                              alignItems: 'center',
                              color: theme.colors.textTertiary,
                              fontSize: theme.fontSizes[0],
                              fontVariantNumeric: 'tabular-nums',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {relativeTime}
                          </span>
                        ) : null}
                      </span>
                      {linkedPullRequest ? (
                        <span
                          style={{
                            display: 'inline-flex',
                            minWidth: 0,
                            alignItems: 'center',
                            gap: 4,
                            marginLeft: 20,
                            color: theme.colors.textTertiary,
                            fontSize: theme.fontSizes[0],
                            lineHeight: theme.lineHeights.tight,
                          }}
                        >
                          <GitPullRequest size={10} aria-hidden="true" />#
                          {linkedPullRequest.number}
                          {linkedPullRequest.state === 'open' ? (
                            <span>· Open</span>
                          ) : null}
                        </span>
                      ) : null}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : null}
        </section>
      );
    });
  };

  return (
    <aside
      aria-label="ACP sessions"
      aria-busy={loading}
      style={{
        display: 'flex',
        width: '100%',
        height: '100%',
        minWidth: 0,
        flexDirection: 'column',
        overflow: 'hidden',
        backgroundColor: theme.colors.background,
        color: theme.colors.text,
      }}
    >
      <div
        style={{
          display: 'flex',
          height: 44,
          flex: '0 0 auto',
          alignItems: 'center',
          gap: spacing.sm,
          padding: `0 ${spacing.sm + 2}px`,
          borderBottom: `1px solid ${theme.colors.border}`,
        }}
      >
        <MessagesSquare
          size={16}
          color={theme.colors.text}
          aria-hidden="true"
        />
        <span
          style={{
            flex: 1,
            minWidth: 0,
            fontFamily: theme.fonts.body,
            fontSize: theme.fontSizes[2],
            fontWeight: theme.fontWeights.semibold,
          }}
        >
          ACP Sessions
        </span>
        <span
          style={{
            padding: `1px ${spacing.xs + 2}px`,
            borderRadius: theme.radii?.[0] ?? 4,
            backgroundColor: theme.colors.backgroundSecondary,
            color: theme.colors.textTertiary,
            fontFamily: theme.fonts.monospace,
            fontSize: theme.fontSizes[0],
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          {sessions.length}
        </span>
        {onNewSession ? (
          <button
            type="button"
            aria-label="New ACP session"
            title="New ACP session"
            onClick={onNewSession}
            style={iconButtonStyle}
          >
            <SquarePen size={14} aria-hidden="true" />
          </button>
        ) : null}
      </div>

      <div
        style={{
          display: 'flex',
          height: 34,
          flex: '0 0 auto',
          alignItems: 'center',
          gap: spacing.sm,
          padding: `0 ${spacing.sm + 2}px`,
          borderBottom: `1px solid ${theme.colors.border}`,
          backgroundColor: theme.colors.backgroundSecondary,
        }}
      >
        <Search
          size={13}
          color={theme.colors.textTertiary}
          aria-hidden="true"
          style={{ flex: '0 0 auto' }}
        />
        <input
          type="text"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Filter sessions"
          aria-label="Filter ACP sessions"
          style={{
            flex: 1,
            minWidth: 0,
            border: 'none',
            outline: 'none',
            backgroundColor: 'transparent',
            color: theme.colors.text,
            fontFamily: theme.fonts.body,
            fontSize: theme.fontSizes[1],
          }}
        />
        {query ? (
          <button
            type="button"
            aria-label="Clear session filter"
            title="Clear session filter"
            onClick={() => setQuery('')}
            style={{ ...iconButtonStyle, width: 20, height: 20 }}
          >
            <X size={12} aria-hidden="true" />
          </button>
        ) : null}
      </div>

      {error && sessions.length > 0 ? (
        <div
          role="alert"
          style={{
            padding: `${spacing.sm}px ${spacing.md}px`,
            borderBottom: `1px solid ${theme.colors.border}`,
            backgroundColor: `${theme.colors.error}12`,
            color: theme.colors.error,
            fontFamily: theme.fonts.body,
            fontSize: theme.fontSizes[1],
          }}
        >
          {error}
        </div>
      ) : null}

      <div
        style={{
          flex: 1,
          minHeight: 0,
          overflowY: 'auto',
          paddingTop: spacing.xs,
          paddingBottom: spacing.sm,
        }}
      >
        {renderList()}
      </div>

      <div
        style={{
          display: 'flex',
          minHeight: 28,
          flex: '0 0 auto',
          alignItems: 'center',
          gap: spacing.xs,
          padding: `0 ${spacing.md}px`,
          borderTop: `1px solid ${theme.colors.border}`,
          color: theme.colors.textTertiary,
          fontFamily: theme.fonts.body,
          fontSize: theme.fontSizes[0],
          fontVariantNumeric: 'tabular-nums',
        }}
      >
        <span>
          {sessions.length} {sessionCountLabel}
        </span>
        {workingCount > 0 ? <span>· {workingCount} working</span> : null}
        {waitingCount > 0 ? (
          <span>
            · {waitingCount} {waitingLabel}
          </span>
        ) : null}
      </div>
    </aside>
  );
};

export default AcpLeftPanel;
