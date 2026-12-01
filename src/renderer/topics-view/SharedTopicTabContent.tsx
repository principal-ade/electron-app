/**
 * SharedTopicTabContent
 *
 * Read-only view of a topic shared through the topic-share service, usually
 * one that is private to a GitHub organization the user belongs to. Main
 * fetches it with the user's GitHub token and inlines its images, so nothing
 * here needs the token and nothing is written to the local topic store.
 */

import React from 'react';
import { useTheme } from '@principal-ade/industry-theme';
import { IndustryMarkdownSlide } from 'themed-markdown';
import {
  FolderGit2,
  Lock,
  MessagesSquare,
  PencilRuler,
  Workflow,
} from 'lucide-react';
import type { PanelEventEmitter } from '@principal-ade/panel-framework-core';
import type {
  SharedTopicDetail,
  SharedTopicReferenceSummary,
} from '../../shared/tipc/topicRouterTypes';
import {
  emitSharedC4SketchOpen,
  emitSharedSubsystemModelOpen,
  emitSharedTopicOpen,
} from '../events/portalIntents';
import { TopicService } from '../main-process-api/TopicService';
import { useMarkdownLinkHandler } from '../hooks/useMarkdownLinkHandler';
import { useRepoPurlResolver } from '../hooks/useRepoPurlResolver';
import { repoDisplayNameFromPurl } from '../../shared/topics/repoPurl';
import { sharedTopicExpiryLabel } from '../utils/sharedExpiryLabel';

const ASSET_SCHEME = 'asset://';
// Let purl doc links (`pkg:…#path`) survive href sanitising so they reach the
// link handler instead of being stripped.
const PURL_LINK_PROTOCOLS = ['pkg'];

const REFERENCE_KIND = {
  model: { label: 'Subsystem model', Icon: Workflow },
  sketch: { label: 'C4 sketch', Icon: PencilRuler },
  topic: { label: 'Topic', Icon: MessagesSquare },
} as const;

/** Open a referenced share in its own read-only tab. */
function openReference(
  events: PanelEventEmitter,
  ref: SharedTopicReferenceSummary & { title: string },
): void {
  const source = 'shared-topic-tab';
  switch (ref.kind) {
    case 'model':
      emitSharedSubsystemModelOpen(events, source, {
        modelId: ref.id,
        title: ref.title,
      });
      return;
    case 'sketch':
      emitSharedC4SketchOpen(events, source, {
        sketchId: ref.id,
        title: ref.title,
      });
      return;
    case 'topic':
      emitSharedTopicOpen(events, source, {
        topicId: ref.id,
        title: ref.title,
      });
  }
}

type State =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; detail: SharedTopicDetail };

export const SharedTopicTabContent: React.FC<{
  topicId: string;
  title?: string;
  events: PanelEventEmitter;
}> = ({ topicId, title, events }) => {
  const { theme } = useTheme();
  const { resolvePurl } = useRepoPurlResolver();
  const { onLinkClick } = useMarkdownLinkHandler({ events, resolvePurl });
  const [state, setState] = React.useState<State>({ status: 'loading' });

  React.useEffect(() => {
    let cancelled = false;
    setState({ status: 'loading' });
    void TopicService.fetchShared(topicId)
      .then((result) => {
        if (cancelled) return;
        setState(
          result.ok
            ? { status: 'ready', detail: result.value }
            : { status: 'error', message: result.message },
        );
      })
      .catch(() => {
        if (!cancelled) {
          setState({
            status: 'error',
            message: 'Could not load this shared topic.',
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [topicId]);

  const assets = state.status === 'ready' ? state.detail.topic.assets : null;
  // Resolve `asset://<id>` to a hosted URL or an inline data-URL built from the
  // bytes main fetched. Stable identity so the markdown does not re-render.
  const resolveAssetUri = React.useCallback(
    (src: string): string => {
      if (!src.startsWith(ASSET_SCHEME)) return src;
      const asset = (assets ?? []).find(
        (a) => a.id === src.slice(ASSET_SCHEME.length),
      );
      if (!asset) return src;
      if (asset.url) return asset.url;
      if (asset.data) return `data:${asset.mime};base64,${asset.data}`;
      return src;
    },
    [assets],
  );

  const centered = (text: string) => (
    <div
      style={{
        height: '100%',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 24,
        textAlign: 'center',
        backgroundColor: theme.colors.background,
        color: theme.colors.textSecondary,
        fontFamily: theme.fonts.body,
        fontSize: theme.fontSizes[2],
      }}
    >
      {text}
    </div>
  );

  if (state.status === 'loading') return centered('Loading shared topic…');
  if (state.status === 'error') return centered(state.message);

  const {
    topic,
    references,
    org,
    orgName,
    publishedBy,
    publishedByName,
    expiresAt,
  } = state.detail;
  const orgLabel = orgName ?? org;
  const meta = [
    publishedBy ? `Shared by ${publishedByName ?? `@${publishedBy}`}` : null,
    `Updated ${new Date(topic.updatedAt).toLocaleDateString()}`,
    sharedTopicExpiryLabel(expiresAt),
  ].filter(Boolean);

  return (
    <div
      style={{
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        backgroundColor: theme.colors.background,
      }}
    >
      <div
        style={{
          flexShrink: 0,
          padding: '16px 24px',
          borderBottom: `1px solid ${theme.colors.border}`,
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
        }}
      >
        <div
          style={{
            fontFamily: theme.fonts.heading,
            fontSize: theme.fontSizes[4],
            fontWeight: 600,
            color: theme.colors.text,
          }}
        >
          {topic.title || title || 'Untitled topic'}
        </div>
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: '4px 12px',
            fontFamily: theme.fonts.body,
            fontSize: theme.fontSizes[1],
            color: theme.colors.textSecondary,
          }}
        >
          <span
            title={
              org
                ? `Only members of the ${orgLabel} GitHub organization (${org}) can read this`
                : 'Anyone with the link can read this'
            }
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              padding: '1px 8px',
              border: `1px solid ${theme.colors.border}`,
              borderRadius: 999,
            }}
          >
            {org ? <Lock size={11} /> : null}
            {org ? `Private to ${orgLabel}` : 'Public'}
          </span>
          <span>Read-only</span>
          {meta.map((text) => (
            <span key={text}>{text}</span>
          ))}
        </div>
        {topic.repos?.length ? (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {topic.repos.map((purl) => (
              <span
                key={purl}
                title={purl}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  padding: '1px 8px',
                  border: `1px solid ${theme.colors.border}`,
                  borderRadius: 999,
                  fontFamily: theme.fonts.monospace,
                  fontSize: theme.fontSizes[0],
                  color: theme.colors.textSecondary,
                }}
              >
                <FolderGit2 size={11} />
                {repoDisplayNameFromPurl(purl)}
              </span>
            ))}
          </div>
        ) : null}
        {references.length ? (
          <div
            aria-label="References"
            style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}
          >
            {references.map((ref) => {
              const { label, Icon } = REFERENCE_KIND[ref.kind];
              const title = ref.title;
              const chip: React.CSSProperties = {
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                maxWidth: 360,
                padding: '3px 10px',
                border: `1px solid ${theme.colors.border}`,
                borderRadius: 6,
                background: 'transparent',
                fontFamily: theme.fonts.body,
                fontSize: theme.fontSizes[1],
              };
              const text: React.CSSProperties = {
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              };
              if (title === null) {
                return (
                  <span
                    key={`${ref.kind}:${ref.id}`}
                    title={`${label} ${ref.id} was not shared with you, or its share has expired`}
                    style={{
                      ...chip,
                      borderStyle: 'dashed',
                      color: theme.colors.textMuted,
                    }}
                  >
                    <Icon size={12} style={{ flexShrink: 0 }} />
                    <span style={text}>{label} not available</span>
                  </span>
                );
              }
              return (
                <button
                  key={`${ref.kind}:${ref.id}`}
                  type="button"
                  title={`${label}: ${title}`}
                  onClick={() => openReference(events, { ...ref, title })}
                  style={{
                    ...chip,
                    cursor: 'pointer',
                    color: theme.colors.text,
                  }}
                >
                  <Icon size={12} style={{ flexShrink: 0 }} />
                  <span style={text}>{title}</span>
                </button>
              );
            })}
          </div>
        ) : null}
      </div>
      <div style={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
        {topic.description ? (
          <IndustryMarkdownSlide
            content={topic.description}
            slideIdPrefix="shared-topic"
            slideIndex={0}
            isVisible
            theme={theme}
            enableKeyboardScrolling={false}
            onLinkClick={onLinkClick}
            allowedLinkProtocols={PURL_LINK_PROTOCOLS}
            transformImageUri={resolveAssetUri}
          />
        ) : (
          centered('This topic has no description.')
        )}
      </div>
    </div>
  );
};
