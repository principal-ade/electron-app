/**
 * SharedSubsystemModelTabContent
 *
 * Read-only view of a subsystem model shared through the topic-share service,
 * usually private to a GitHub organization the user belongs to. Main fetches
 * and validates it with the user's GitHub token; nothing is written to the
 * local model store, so there is no file to watch and nothing to edit.
 *
 * The diagram and trails always render. Source previews work only for repos
 * that are cloned and registered on this computer.
 */

import React, { useEffect, useState } from 'react';
import { useTheme } from '@principal-ade/industry-theme';
import { Lock } from 'lucide-react';
import type { SharedSubsystemModelDetail } from '../../shared/tipc/subsystemModelRouterTypes';
import { SubsystemModelService } from '../main-process-api/SubsystemModelService';
import { sharedTopicExpiryLabel } from '../utils/sharedExpiryLabel';
import {
  SubsystemModelGraph,
  type SubsystemModelGraphProps,
} from './SubsystemModelGraph';

type State =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; detail: SharedSubsystemModelDetail };

export interface SharedSubsystemModelTabContentProps extends Omit<
  SubsystemModelGraphProps,
  'model'
> {
  modelId: string;
  /** Hide the "shared by" strip, e.g. in a cramped inline preview. */
  hideShareStrip?: boolean;
}

export const SharedSubsystemModelTabContent: React.FC<
  SharedSubsystemModelTabContentProps
> = ({ modelId, hideShareStrip, ...graphProps }) => {
  const { theme } = useTheme();
  const [state, setState] = useState<State>({ status: 'loading' });

  useEffect(() => {
    let cancelled = false;
    setState({ status: 'loading' });
    void SubsystemModelService.fetchShared(modelId)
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
            message: 'Could not load this shared subsystem model.',
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [modelId]);

  if (state.status !== 'ready') {
    return (
      <div
        role={state.status === 'error' ? 'alert' : 'status'}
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
        {state.status === 'loading'
          ? 'Loading shared subsystem model…'
          : state.message}
      </div>
    );
  }

  const { model, org, orgName, publishedBy, publishedByName, expiresAt } =
    state.detail;
  const orgLabel = orgName ?? org;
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
      {hideShareStrip ? null : (
        <div
          style={{
            flexShrink: 0,
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: '4px 12px',
            padding: '6px 12px',
            borderBottom: `1px solid ${theme.colors.border}`,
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
          {publishedBy ? (
            <span>Shared by {publishedByName ?? `@${publishedBy}`}</span>
          ) : null}
          <span>{sharedTopicExpiryLabel(expiresAt)}</span>
        </div>
      )}
      <div style={{ flex: 1, minHeight: 0, display: 'flex' }}>
        <SubsystemModelGraph
          model={model}
          // Keep panel sizes apart from a local model with the same id.
          persistKey={`shared-subsystem-model-${modelId}`}
          {...graphProps}
        />
      </div>
    </div>
  );
};
