/**
 * PortalIntentBridge
 *
 * The single always-mounted listener on the portal bus (`PortalEventContext`).
 * It turns view-agnostic content-open intents into tabs by calling the unified
 * `useWorkspaceTabs()` open methods. Because it is always mounted (it lives at
 * the `PrincipalApp` level, not inside a view), an intent fired while the target
 * surface isn't the active view still lands — which a per-view framework
 * listener couldn't guarantee.
 *
 * Portal-unification Increment 3: Projects and Topics share ONE bucket, so
 * this is the lone materializer for workspace open intents. The Projects open
 * intents (repo / owner / activity) are
 * surface-agnostic. The Projects panels emit those on their local bus;
 * `installProjectsOpenForwarder` (in the shell) lifts them onto the portal bus
 * where this bridge picks them up.
 *
 * This renders nothing.
 */

import { useEffect } from 'react';
import { usePortalEvents } from '../PortalEventContext';
import { useWorkspaceTabs } from '../PortalTabsContext';
import {
  PORTAL_INTENTS,
  type TopicOpenPayload,
  type RepositorySelectedPayload,
  type OwnerSelectedPayload,
  type RepositoryGuideOpenReadmePayload,
  type RepositoryGuideOpenWeekPayload,
  type SubsystemModelOpenPayload,
  type SharedC4SketchOpenPayload,
} from '../../events/portalIntents';
import { useDetachedTabAdopter } from '../../move-tab/useDetachedTabAdopter';

export const PortalIntentBridge: React.FC = () => {
  const { events } = usePortalEvents();
  const ws = useWorkspaceTabs();

  // Return-to-main half of the detached-tab protocol. This bridge is always
  // mounted (even before a workspace surface exists), so a tab handed back from
  // a detached window can never be missed while the shell is unmounted.
  useDetachedTabAdopter({
    openLocalTopic: ws.openLocalTopic,
    openSubsystemModel: ws.openSubsystemModel,
    openC4Sketch: ws.openC4Sketch,
    renameTab: ws.renameTab,
  });

  useEffect(() => {
    const handleTopicOpen = (event: { payload: TopicOpenPayload }) => {
      const p = event.payload;
      ws.openLocalTopic(p.topicId, p.title);
    };

    const handleSharedTopicOpen = (event: { payload: TopicOpenPayload }) => {
      ws.openSharedTopic(event.payload.topicId, event.payload.title);
    };

    const handleSharedSubsystemModelOpen = (event: {
      payload: SubsystemModelOpenPayload;
    }) => {
      ws.openSharedSubsystemModel(event.payload.modelId, event.payload.title);
    };

    const handleSharedC4SketchOpen = (event: {
      payload: SharedC4SketchOpenPayload;
    }) => {
      ws.openSharedC4Sketch(event.payload.sketchId, event.payload.title);
    };

    const handleSubsystemModelOpen = (event: {
      payload: SubsystemModelOpenPayload;
    }) => {
      ws.openSubsystemModel(event.payload.modelId, event.payload.title);
    };

    const handleRepositorySelected = (event: {
      payload: RepositorySelectedPayload;
    }) => {
      ws.openProjectInfo(event.payload);
    };

    const handleRepositoryExplorerOpen = (event: {
      payload: RepositorySelectedPayload;
    }) => {
      ws.openRepoExplorer(event.payload);
    };

    const handleRepositoryGuideOpen = (event: {
      payload: RepositorySelectedPayload;
    }) => {
      ws.openFileCityGuide(event.payload);
    };

    const handleRepositoryGuideOpenReadme = (event: {
      payload: RepositoryGuideOpenReadmePayload;
    }) => {
      const p = event.payload;
      ws.openFileCityGuide(p, {
        readmeActive: p.readmeActive,
        readmePath: p.readmePath,
      });
    };

    const handleRepositoryGuideOpenWeek = (event: {
      payload: RepositoryGuideOpenWeekPayload;
    }) => {
      const p = event.payload;
      ws.openFileCityGuide(p, { weekActive: p.weekActive });
    };

    const handleOwnerSelected = (event: { payload: OwnerSelectedPayload }) => {
      const { owner, kind, email } = event.payload;
      if (kind === 'org') {
        ws.openOrgProfile(owner);
      } else {
        ws.openUserProfile(owner, email);
      }
    };

    events.on(PORTAL_INTENTS.topicOpen, handleTopicOpen);
    events.on(PORTAL_INTENTS.sharedTopicOpen, handleSharedTopicOpen);
    events.on(
      PORTAL_INTENTS.sharedSubsystemModelOpen,
      handleSharedSubsystemModelOpen,
    );
    events.on(PORTAL_INTENTS.sharedC4SketchOpen, handleSharedC4SketchOpen);
    events.on(PORTAL_INTENTS.subsystemModelOpen, handleSubsystemModelOpen);
    events.on(PORTAL_INTENTS.repositorySelected, handleRepositorySelected);
    events.on(
      PORTAL_INTENTS.repositoryExplorerOpen,
      handleRepositoryExplorerOpen,
    );
    events.on(PORTAL_INTENTS.repositoryGuideOpen, handleRepositoryGuideOpen);
    events.on(
      PORTAL_INTENTS.repositoryGuideOpenReadme,
      handleRepositoryGuideOpenReadme,
    );
    events.on(
      PORTAL_INTENTS.repositoryGuideOpenWeek,
      handleRepositoryGuideOpenWeek,
    );
    events.on(PORTAL_INTENTS.ownerSelected, handleOwnerSelected);
    return () => {
      events.off(PORTAL_INTENTS.topicOpen, handleTopicOpen);
      events.off(PORTAL_INTENTS.sharedTopicOpen, handleSharedTopicOpen);
      events.off(
        PORTAL_INTENTS.sharedSubsystemModelOpen,
        handleSharedSubsystemModelOpen,
      );
      events.off(PORTAL_INTENTS.sharedC4SketchOpen, handleSharedC4SketchOpen);
      events.off(PORTAL_INTENTS.subsystemModelOpen, handleSubsystemModelOpen);
      events.off(PORTAL_INTENTS.repositorySelected, handleRepositorySelected);
      events.off(
        PORTAL_INTENTS.repositoryExplorerOpen,
        handleRepositoryExplorerOpen,
      );
      events.off(PORTAL_INTENTS.repositoryGuideOpen, handleRepositoryGuideOpen);
      events.off(
        PORTAL_INTENTS.repositoryGuideOpenReadme,
        handleRepositoryGuideOpenReadme,
      );
      events.off(
        PORTAL_INTENTS.repositoryGuideOpenWeek,
        handleRepositoryGuideOpenWeek,
      );
      events.off(PORTAL_INTENTS.ownerSelected, handleOwnerSelected);
    };
  }, [events, ws]);

  return null;
};

export default PortalIntentBridge;
