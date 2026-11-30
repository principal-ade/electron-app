/**
 * The "Shared" list in the Models panel: subsystem models shared privately
 * with the user's GitHub organizations.
 */

import React from 'react';
import type { PanelEventEmitter } from '@principal-ade/panel-framework-core';
import { SubsystemModelService } from '../main-process-api/SubsystemModelService';
import { emitSharedSubsystemModelOpen } from '../events/portalIntents';
import { sharedContextDragText } from '../utils/agentContextDragText';
import { SharedItemsList } from '../panels/SharedItemsList';

export const SharedSubsystemModelsList: React.FC<{
  events: PanelEventEmitter;
  query: string;
  activeTabId: string | null;
  refreshKey: number;
}> = ({ events, query, activeTabId, refreshKey }) => (
  <SharedItemsList
    load={() => SubsystemModelService.listShared()}
    plural="subsystem models"
    tabIdFor={(id) => `shared-subsystem-model-${id}`}
    onOpen={(model) =>
      emitSharedSubsystemModelOpen(events, 'subsystem-models-left-panel', {
        modelId: model.id,
        title: model.title,
      })
    }
    dragFor={(model) => {
      const title = model.title || 'Untitled subsystem model';
      return {
        text: sharedContextDragText('subsystem model', model.id, title),
        artifact: { kind: 'shared-subsystem-model', id: model.id, title },
      };
    }}
    query={query}
    activeTabId={activeTabId}
    refreshKey={refreshKey}
  />
);
