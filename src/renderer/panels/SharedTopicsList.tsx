/**
 * SharedTopicsList
 *
 * The "Shared" list in the Topics panel: topics other people shared privately
 * with a GitHub organization the user belongs to. Rows open a read-only tab.
 * Shared topics expire a week after they were last shared, so the list is a
 * view of what is live now, fetched on mount and on each `refreshKey` change.
 */

import React, { useEffect, useMemo, useState } from 'react';
import { useTheme } from '@principal-ade/industry-theme';
import type { PanelEventEmitter } from '@principal-ade/panel-framework-core';
import type {
  SharedTopicOrgProfile,
  SharedTopicSummary,
} from '../../shared/tipc/topicRouterTypes';
import { TopicService } from '../main-process-api/TopicService';
import { emitSharedTopicOpen } from '../events/portalIntents';
import { getPrincipalBridgeUrl } from '../../shared/config/appBranding';
import { setAcpArtifactDragData } from '../utils/acpArtifactDrag';
import { sharedTopicExpiryLabel } from '../topics-view/SharedTopicTabContent';

type State =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | {
      status: 'ready';
      orgs: string[];
      topics: SharedTopicSummary[];
      orgProfiles: Record<string, SharedTopicOrgProfile>;
      people: Record<string, SharedTopicOrgProfile>;
    };

export const SharedTopicsList: React.FC<{
  events: PanelEventEmitter;
  /** Text filter from the panel's search box. */
  query: string;
  /** Id of the active workspace tab, for the row highlight. */
  activeTabId: string | null;
  /** Bump to refetch. */
  refreshKey: number;
}> = ({ events, query, activeTabId, refreshKey }) => {
  const { theme } = useTheme();
  const [state, setState] = useState<State>({ status: 'loading' });
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setState((prev) =>
      prev.status === 'ready' ? prev : { status: 'loading' },
    );
    void TopicService.listShared()
      .then((result) => {
        if (cancelled) return;
        setState(
          result.ok
            ? { status: 'ready', ...result.value }
            : { status: 'error', message: result.message },
        );
      })
      .catch(() => {
        if (!cancelled) {
          setState({
            status: 'error',
            message: 'Could not load shared topics.',
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [refreshKey]);

  const topics = state.status === 'ready' ? state.topics : null;
  const people = useMemo(
    () => (state.status === 'ready' ? state.people : {}),
    [state],
  );
  /** A sharer's display name, or their @handle when they have not set one. */
  const sharerName = (login: string | null): string | null => {
    if (!login) return null;
    const name = people[login.toLowerCase()]?.name;
    return name && name.toLowerCase() !== login.toLowerCase()
      ? name
      : `@${login}`;
  };
  const profiles = useMemo(
    () => (state.status === 'ready' ? state.orgProfiles : {}),
    [state],
  );
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (topics ?? []).filter(
      (t) =>
        !q ||
        t.title.toLowerCase().includes(q) ||
        t.org.toLowerCase().includes(q) ||
        (profiles[t.org]?.name ?? '').toLowerCase().includes(q) ||
        (t.publishedBy ?? '').toLowerCase().includes(q) ||
        (people[(t.publishedBy ?? '').toLowerCase()]?.name ?? '')
          .toLowerCase()
          .includes(q),
    );
  }, [topics, query, profiles, people]);

  const sm = theme.space?.[2] || 8;
  const message = (text: string) => (
    <div
      style={{
        padding: `${sm * 3}px ${sm * 2}px`,
        color: theme.colors.textSecondary,
        fontFamily: theme.fonts.body,
        fontSize: theme.fontSizes[1],
        textAlign: 'center',
      }}
    >
      {text}
    </div>
  );

  if (state.status === 'loading') return message('Loading…');
  if (state.status === 'error') return message(state.message);
  if (state.topics.length === 0) {
    return message(
      state.orgs.length
        ? `Nothing is shared with ${state.orgs.join(', ')} right now. Topics someone shares with your organization appear here for a week.`
        : 'No GitHub organizations were found for your login, so there is nothing shared to show.',
    );
  }
  if (visible.length === 0)
    return message('No shared topics match your search.');

  // One section per organization, alphabetical; rows keep newest-first order.
  const groups = new Map<string, SharedTopicSummary[]>();
  for (const topic of visible) {
    const group = groups.get(topic.org);
    if (group) group.push(topic);
    else groups.set(topic.org, [topic]);
  }
  const displayName = (org: string) => profiles[org]?.name ?? org;
  const orgNames = [...groups.keys()].sort((a, b) =>
    displayName(a).localeCompare(displayName(b)),
  );

  const renderRow = (topic: SharedTopicSummary) => {
    const active = activeTabId === `shared-topic-${topic.id}`;
    const hovered = hoveredId === topic.id;
    // Drag the topic into a terminal as an agent prompt, or into an ACP
    // session as an attachment. Both point at the local bridge, which fetches
    // the shared topic with the user's GitHub token so the agent never needs it.
    const handleDragStart = (e: React.DragEvent) => {
      if (!e.dataTransfer) return;
      const title = topic.title || 'Untitled topic';
      const payload = `Use shared topic "${title}" (id: ${topic.id}, read-only) as context — fetch via:\ncurl -s ${getPrincipalBridgeUrl()}/api/shared-topics/${topic.id}`;
      e.dataTransfer.effectAllowed = 'copy';
      e.dataTransfer.setData('text/plain', payload);
      setAcpArtifactDragData(e.dataTransfer, {
        kind: 'shared-topic',
        id: topic.id,
        title,
      });
    };
    return (
      <button
        key={topic.id}
        draggable
        onDragStart={handleDragStart}
        onClick={() =>
          emitSharedTopicOpen(events, 'topics-left-panel', {
            topicId: topic.id,
            title: topic.title,
          })
        }
        onMouseEnter={() => setHoveredId(topic.id)}
        onMouseLeave={() => setHoveredId(null)}
        style={{
          display: 'block',
          width: '100%',
          padding: `${sm * 1.5}px ${sm * 2}px`,
          backgroundColor:
            active || hovered
              ? theme.colors.backgroundSecondary
              : 'transparent',
          border: 'none',
          borderBottom: `1px solid ${theme.colors.border}`,
          cursor: 'pointer',
          textAlign: 'left',
          transition: 'background-color 0.15s ease',
        }}
      >
        <div
          style={{
            fontFamily: theme.fonts.body,
            fontSize: theme.fontSizes[2],
            fontWeight: active ? 700 : 500,
            color: theme.colors.text,
            marginBottom: 2,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {topic.title || 'Untitled topic'}
        </div>
        <div
          style={{
            display: 'flex',
            alignItems: 'baseline',
            gap: sm,
            fontFamily: theme.fonts.monospace,
            fontSize: theme.fontSizes[1],
            color: theme.colors.textMuted,
          }}
        >
          <span
            style={{
              flex: 1,
              minWidth: 0,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {sharerName(topic.publishedBy) ?? 'Unknown sharer'}
          </span>
          <span style={{ flexShrink: 0 }}>
            {sharedTopicExpiryLabel(topic.expiresAt)}
          </span>
        </div>
      </button>
    );
  };

  return (
    <>
      {orgNames.map((org) => {
        const rows = groups.get(org) ?? [];
        return (
          <section key={org} aria-label={`Shared with ${displayName(org)}`}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: sm,
                padding: `${sm}px ${sm * 2}px`,
                position: 'sticky',
                top: 0,
                zIndex: 1,
                backgroundColor: theme.colors.backgroundSecondary,
                borderBottom: `1px solid ${theme.colors.border}`,
                fontFamily: theme.fonts.body,
                fontSize: theme.fontSizes[1],
                fontWeight: 600,
                color: theme.colors.text,
              }}
            >
              <img
                src={
                  profiles[org]?.avatarUrl ??
                  `https://github.com/${org}.png?size=64`
                }
                alt=""
                width={18}
                height={18}
                style={{ flexShrink: 0, borderRadius: 4 }}
              />
              <span
                title={`github.com/${org}`}
                style={{
                  flex: 1,
                  minWidth: 0,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {displayName(org)}
              </span>
              <span
                style={{
                  flexShrink: 0,
                  fontWeight: 400,
                  color: theme.colors.textMuted,
                }}
              >
                {rows.length}
              </span>
            </div>
            {rows.map(renderRow)}
          </section>
        );
      })}
    </>
  );
};
