/**
 * SharedC4SketchTabContent
 *
 * Read-only view of a C4 sketch shared through the topic-share service. Main
 * fetches and validates it with the user's GitHub token; nothing is written to
 * the local sketch store, and a local sketch with the same id is never shown
 * in its place.
 */

import React from 'react';
import { useTheme } from '@principal-ade/industry-theme';
import { C4SketchView } from '@principal-ai/subsystems-react';
import type { SharedC4SketchDetail } from '../../shared/tipc/c4SketchRouterTypes';
import { C4SketchService } from '../main-process-api/C4SketchService';
import { SharedShareStrip } from '../panels/SharedShareStrip';
import { useSketchDeployments } from './useSketchDeployments';

type State =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; detail: SharedC4SketchDetail };

export const SharedC4SketchTabContent: React.FC<{ sketchId: string }> = ({
  sketchId,
}) => {
  const { theme } = useTheme();
  const [state, setState] = React.useState<State>({ status: 'loading' });

  React.useEffect(() => {
    let cancelled = false;
    setState({ status: 'loading' });
    void C4SketchService.fetchShared(sketchId)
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
            message: 'Could not load this shared C4 sketch.',
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [sketchId]);

  const { deployments, onOpenExternal, providers } = useSketchDeployments(
    state.status === 'ready' ? state.detail.sketch.model : null,
  );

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
          ? 'Loading shared C4 sketch…'
          : state.message}
      </div>
    );
  }

  const { sketch, ...share } = state.detail;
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
      <SharedShareStrip {...share} />
      <div style={{ flex: 1, minHeight: 0, position: 'relative' }}>
        <C4SketchView
          key={sketchId}
          sketch={sketch}
          // Keep view state apart from a local sketch with the same id.
          persistKey={`shared-c4-sketch-${sketchId}`}
          deployments={deployments}
          onOpenExternal={onOpenExternal}
          providers={providers}
        />
      </div>
    </div>
  );
};
