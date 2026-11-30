/**
 * SharedItemsList
 *
 * The "Shared" list in a side panel: topics or subsystem models other people
 * shared privately with a GitHub organization the user belongs to, grouped by
 * organization. Rows open a read-only tab and can be dragged to an agent.
 * Shares expire a week after they were last shared, so the list is a view of
 * what is live now, fetched on mount and on each `refreshKey` change.
 *
 * `SharedTopicsList` and `SharedSubsystemModelsList` bind it to one kind.
 */

import React, { useEffect, useMemo, useState } from 'react';
import { useTheme } from '@principal-ade/industry-theme';
import type {
  SharedTopicListResult,
  SharedTopicOrgProfile,
  SharedTopicResult,
  SharedTopicSummary,
} from '../../shared/tipc/topicRouterTypes';
import type { AcpArtifactAssociation } from '../../shared/main-process-api-interfaces/AcpAPI';
import { setAcpArtifactDragData } from '../utils/acpArtifactDrag';
import { sharedTopicExpiryLabel } from '../utils/sharedExpiryLabel';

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

export interface SharedItemsListProps {
  /** Fetch the shared list for this kind. */
  load: () => Promise<SharedTopicResult<SharedTopicListResult>>;
  /** Plural name for messages, e.g. "topics" or "subsystem models". */
  plural: string;
  /** Workspace tab id for an item, for the active-row highlight. */
  tabIdFor: (id: string) => string;
  /** Open an item in a read-only tab. */
  onOpen: (item: SharedTopicSummary) => void;
  /** What a dragged row carries: terminal text and the ACP attachment. */
  dragFor: (item: SharedTopicSummary) => {
    text: string;
    artifact: AcpArtifactAssociation;
  };
  /** Text filter from the panel's search box. */
  query: string;
  /** Id of the active workspace tab, for the row highlight. */
  activeTabId: string | null;
  /** Bump to refetch. */
  refreshKey: number;
}

export const SharedItemsList: React.FC<SharedItemsListProps> = ({
  load,
  plural,
  tabIdFor,
  onOpen,
  dragFor,
  query,
  activeTabId,
  refreshKey,
}) => {
  // Callers pass inline functions; keep the latest without refetching on every render.
  const loadRef = React.useRef(load);
  loadRef.current = load;
  const { theme } = useTheme();
  const [state, setState] = useState<State>({ status: 'loading' });
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setState((prev) =>
      prev.status === 'ready' ? prev : { status: 'loading' },
    );
    void loadRef
      .current()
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
            message: `Could not load shared ${plural}.`,
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [refreshKey, plural]);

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
        ? `No ${plural} are shared with ${state.orgs.join(', ')} right now. What someone shares with your organization appears here for a week.`
        : 'No GitHub organizations were found for your login, so there is nothing shared to show.',
    );
  }
  if (visible.length === 0)
    return message(`No shared ${plural} match your search.`);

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
    const active = activeTabId === tabIdFor(topic.id);
    const hovered = hoveredId === topic.id;
    // Drag into a terminal as an agent prompt, or into an ACP session as an
    // attachment. Both point at the local bridge, which fetches the share with
    // the user's GitHub token so the agent never needs it.
    const handleDragStart = (e: React.DragEvent) => {
      if (!e.dataTransfer) return;
      const { text, artifact } = dragFor(topic);
      e.dataTransfer.effectAllowed = 'copy';
      e.dataTransfer.setData('text/plain', text);
      setAcpArtifactDragData(e.dataTransfer, artifact);
    };
    return (
      <button
        key={topic.id}
        draggable
        onDragStart={handleDragStart}
        onClick={() => onOpen(topic)}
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
          {topic.title || 'Untitled'}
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
