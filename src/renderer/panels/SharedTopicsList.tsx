/**
 * The "Shared" list in the Topics panel: topics shared privately with the
 * user's GitHub organizations.
 */

import React from 'react';
import type { PanelEventEmitter } from '@principal-ade/panel-framework-core';
import { TopicService } from '../main-process-api/TopicService';
import { emitSharedTopicOpen } from '../events/portalIntents';
import { sharedContextDragText } from '../utils/agentContextDragText';
import { SharedItemsList } from './SharedItemsList';

export const SharedTopicsList: React.FC<{
  events: PanelEventEmitter;
  query: string;
  activeTabId: string | null;
  refreshKey: number;
}> = ({ events, query, activeTabId, refreshKey }) => (
  <SharedItemsList
    load={() => TopicService.listShared()}
    plural="topics"
    tabIdFor={(id) => `shared-topic-${id}`}
    onOpen={(topic) =>
      emitSharedTopicOpen(events, 'topics-left-panel', {
        topicId: topic.id,
        title: topic.title,
      })
    }
    dragFor={(topic) => {
      const title = topic.title || 'Untitled topic';
      return {
        text: sharedContextDragText('topic', topic.id, title),
        artifact: { kind: 'shared-topic', id: topic.id, title },
      };
    }}
    query={query}
    activeTabId={activeTabId}
    refreshKey={refreshKey}
  />
);
