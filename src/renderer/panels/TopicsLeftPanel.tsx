/**
 * TopicsLeftPanel
 *
 * Left panel for the Topics surface. Lists all LOCAL topics (from the on-disk
 * topic store via `TopicService.getTopics`), most-recently-updated first.
 * Clicking a row emits a `topic:open` intent on the portal bus; the
 * always-mounted PortalIntentBridge opens it as a tab (hosted by the persistent
 * WorkspaceShell) that renders the markdown description on the right.
 *
 * Topics are read from the local store, so there's no sign-in state. The list
 * live-refreshes on any
 * `TopicService.onTopicChange` event.
 *
 * A "Local / Shared" switch swaps the list for `SharedTopicsList`: topics other
 * people shared privately with one of the user's GitHub organizations, read
 * from the topic-share service and opened read-only.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTheme } from '@principal-ade/industry-theme';
import { RefreshCw, Search, X, Plus } from 'lucide-react';
import { TopicsIcon } from '../components/TopicsIcon';
import type { DraftTopic as Topic } from '@principal-ai/subsystems-core/node';
import type { PanelEventEmitter } from '@principal-ade/panel-framework-core';
import { NewTopicModal } from '../components/NewTopicModal';
import { SharedTopicsList } from './SharedTopicsList';
import { TopicService } from '../main-process-api/TopicService';
import { useDelayedLoading } from '../hooks/useDelayedLoading';
import { emitTopicOpen } from '../events/portalIntents';
import { useTopicsTabs } from '../principal-window/contexts/TopicsTabsContext';
import { getPrincipalBridgeUrl } from '../../shared/config/appBranding';
import { setAcpArtifactDragData } from '../utils/acpArtifactDrag';
import {
  repoDisplayLabel,
  repoDisplayNameFromPurl,
} from '../../shared/topics/repoPurl';

/** Compact "x ago" relative time from an ISO timestamp. */
function timeAgo(iso: string): string {
  const then = Date.parse(iso);
  if (!Number.isFinite(then)) return '';
  const seconds = Math.max(0, Math.floor((Date.now() - then) / 1000));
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

export const TopicsLeftPanel: React.FC<{ events: PanelEventEmitter }> = ({
  events,
}) => {
  const { theme } = useTheme();
  // `activeTabId` (read-only highlight) still comes from the tab context; the
  // open path is decoupled — clicking a row emits `topic:open` on the bus and
  // the framework turns it into a tab (portal-unification Increment 1).
  const { activeTabId } = useTopicsTabs();
  const [topics, setTopics] = useState<Topic[]>([]);
  const [loading, setLoading] = useState(true);
  const showLoading = useDelayedLoading(loading);
  const [error, setError] = useState<string | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [isNewTopicOpen, setIsNewTopicOpen] = useState(false);
  // Which list is showing: topics on this computer, or topics shared with the
  // user's GitHub organizations. `sharedRefreshKey` refetches the shared list.
  const [scope, setScope] = useState<'local' | 'shared'>('local');
  const [sharedRefreshKey, setSharedRefreshKey] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const all = await TopicService.getTopics();
      // Most-recently-updated first. `updatedAt` is an ISO 8601 string.
      const sorted = [...all].sort((a, b) =>
        b.updatedAt.localeCompare(a.updatedAt),
      );
      setTopics(sorted);
    } catch (err) {
      console.error('[TopicsLeftPanel] Failed to load topics:', err);
      setError('Could not load topics.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    // Refetch on any topic add/update/remove — simplest correct refresh.
    const off = TopicService.onTopicChange(() => {
      void load();
    });
    return off;
  }, [load]);

  // Filter by title/description text.
  const visibleTopics = useMemo(() => {
    const q = query.trim().toLowerCase();
    return topics.filter((t) => {
      if (!q) return true;
      return (
        t.title.toLowerCase().includes(q) ||
        (t.description ?? '').toLowerCase().includes(q)
      );
    });
  }, [topics, query]);

  const spacing = {
    xs: theme.space?.[1] || 4,
    sm: theme.space?.[2] || 8,
  };

  const emptyState = (text: string) => (
    <div
      style={{
        padding: `${spacing.sm * 3}px ${spacing.sm * 2}px`,
        color: theme.colors.textSecondary,
        fontFamily: theme.fonts.body,
        fontSize: theme.fontSizes[1],
        textAlign: 'center',
      }}
    >
      {text}
    </div>
  );

  const renderList = () => {
    if (loading && topics.length === 0) {
      return showLoading ? emptyState('Loading…') : null;
    }
    if (error) return emptyState(error);
    if (topics.length === 0) {
      return emptyState('No topics yet. Topics you create appear here.');
    }
    if (visibleTopics.length === 0) {
      return emptyState('No topics match your search.');
    }
    return visibleTopics.map((topic) => {
      const repoNames = (topic.repos ?? []).map(repoDisplayNameFromPurl);
      // Inline may collapse (`web, api, +2 more`); the tooltip lists them all.
      const repoLabel = repoDisplayLabel(topic.repos);
      const repoTitle = repoNames.join(', ');
      const hovered = hoveredId === topic.id;
      const active = activeTabId === `local-topic-${topic.id}`;
      // Drag the topic into a terminal as an agent prompt that hydrates it
      // from the local bridge — mirrors the dev-workspace Topics panel.
      const handleDragStart = (e: React.DragEvent) => {
        if (!e.dataTransfer) return;
        const title = topic.title || 'Untitled topic';
        const payload = `Use topic "${title}" (id: ${topic.id}) as context — fetch via:\ncurl -s ${getPrincipalBridgeUrl()}/api/topics/${topic.id}`;
        e.dataTransfer.effectAllowed = 'copy';
        e.dataTransfer.setData('text/plain', payload);
        setAcpArtifactDragData(e.dataTransfer, {
          kind: 'topic',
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
            emitTopicOpen(events, 'topics-left-panel', {
              topicId: topic.id,
              title: topic.title,
            })
          }
          onMouseEnter={() => setHoveredId(topic.id)}
          onMouseLeave={() => setHoveredId(null)}
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: spacing.sm,
            width: '100%',
            padding: `${spacing.sm * 1.5}px ${spacing.sm * 2}px`,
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
          <div style={{ flex: 1, minWidth: 0 }}>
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
                gap: spacing.sm,
                fontFamily: theme.fonts.monospace,
                fontSize: theme.fontSizes[1],
                color: theme.colors.textMuted,
              }}
            >
              <span
                title={repoTitle || undefined}
                style={{
                  flex: 1,
                  minWidth: 0,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {repoLabel ?? 'No projects'}
              </span>
              <span style={{ flexShrink: 0 }}>{timeAgo(topic.updatedAt)}</span>
            </div>
          </div>
        </button>
      );
    });
  };

  return (
    <div
      style={{
        height: '100%',
        width: '100%',
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
        backgroundColor: theme.colors.background,
      }}
    >
      {/* Header: title + refresh */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: spacing.sm,
          height: 40,
          boxSizing: 'border-box',
          padding: `0 ${spacing.sm}px`,
          borderBottom: `1px solid ${theme.colors.border}`,
          flexShrink: 0,
        }}
      >
        <TopicsIcon
          size={16}
          color={theme.colors.text}
          style={{ marginLeft: 4 }}
        />
        <span
          style={{
            flex: 1,
            fontFamily: theme.fonts.body,
            fontSize: theme.fontSizes[1],
            fontWeight: 600,
            color: theme.colors.text,
          }}
        >
          Topics
        </span>
        <button
          onClick={() => setIsNewTopicOpen(true)}
          title="New topic"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: spacing.xs,
            background: 'transparent',
            border: 'none',
            color: theme.colors.textSecondary,
            cursor: 'pointer',
          }}
        >
          <Plus size={14} />
        </button>
        <button
          onClick={() =>
            scope === 'shared'
              ? setSharedRefreshKey((key) => key + 1)
              : void load()
          }
          title="Refresh"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: spacing.xs,
            background: 'transparent',
            border: 'none',
            color: theme.colors.textSecondary,
            cursor: 'pointer',
          }}
        >
          <RefreshCw size={14} />
        </button>
      </div>

      {/* Local / Shared switch */}
      <div
        role="tablist"
        aria-label="Which topics to show"
        style={{
          display: 'flex',
          flexShrink: 0,
          borderBottom: `1px solid ${theme.colors.border}`,
        }}
      >
        {(
          [
            ['local', 'Local', 'Topics on this computer'],
            [
              'shared',
              'Shared',
              'Topics shared with your GitHub organizations',
            ],
          ] as const
        ).map(([value, label, hint]) => {
          const selected = scope === value;
          return (
            <button
              key={value}
              role="tab"
              aria-selected={selected}
              title={hint}
              onClick={() => setScope(value)}
              style={{
                flex: 1,
                height: 36,
                background: 'transparent',
                border: 'none',
                borderBottom: `2px solid ${
                  selected ? theme.colors.primary : 'transparent'
                }`,
                color: selected
                  ? theme.colors.text
                  : theme.colors.textSecondary,
                fontFamily: theme.fonts.body,
                fontSize: theme.fontSizes[1],
                fontWeight: selected ? 600 : 400,
                cursor: 'pointer',
              }}
            >
              {label}
            </button>
          );
        })}
      </div>

      {/* Text search */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
        }}
      >
        {/* Text filter */}
        <div
          style={{
            flex: 1,
            minWidth: 0,
            height: 30,
            boxSizing: 'border-box',
            display: 'flex',
            alignItems: 'center',
            gap: spacing.sm,
            padding: `0 ${spacing.sm}px`,
            borderRadius: 0,
            borderBottom: `1px solid ${theme.colors.border}`,
            backgroundColor: theme.colors.backgroundSecondary,
          }}
        >
          <Search size={14} color={theme.colors.textSecondary} />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter topics"
            aria-label="Filter topics"
            style={{
              flex: 1,
              minWidth: 0,
              background: 'transparent',
              border: 'none',
              outline: 'none',
              color: theme.colors.text,
              fontFamily: theme.fonts.body,
              fontSize: theme.fontSizes[1],
            }}
          />
          {query && (
            <button
              onClick={() => setQuery('')}
              title="Clear filter"
              aria-label="Clear filter"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: 0,
                background: 'transparent',
                border: 'none',
                color: theme.colors.textSecondary,
                cursor: 'pointer',
              }}
            >
              <X size={14} />
            </button>
          )}
        </div>
      </div>

      {/* List */}
      <div style={{ flex: 1, overflow: 'auto' }}>
        {scope === 'shared' ? (
          <SharedTopicsList
            events={events}
            query={query}
            activeTabId={activeTabId}
            refreshKey={sharedRefreshKey}
          />
        ) : (
          renderList()
        )}
      </div>

      <NewTopicModal
        isOpen={isNewTopicOpen}
        onClose={() => setIsNewTopicOpen(false)}
      />
    </div>
  );
};

export default TopicsLeftPanel;
