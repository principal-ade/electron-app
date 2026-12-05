/**
 * Live deployment state for a C4 sketch: what the main process saw running
 * for the containers the sketch declares, the controls to look again, and the
 * opener for the cards' deployment links.
 *
 * The check runs when the sketch opens and reuses a recent answer. It works
 * the same for a local sketch and a shared one: a share carries the declared
 * resources, and each reader's own cloud login decides what they can see.
 */

import React from 'react';
import type {
  C4DeploymentObservation,
  C4Model,
  C4OpenExternalRequest,
  C4ProviderControls,
  C4ProviderStatus,
} from '@principal-ai/subsystems-react';
import { C4SketchService } from '../main-process-api/C4SketchService';
import { ShellService } from '../main-process-api/ShellService';

export interface SketchDeployments {
  /** Observations keyed by resource key; undefined until one is known. */
  deployments: ReadonlyMap<string, C4DeploymentObservation> | undefined;
  onOpenExternal: (request: C4OpenExternalRequest) => void;
  /** Undefined when the sketch declares nothing this computer can check. */
  providers: C4ProviderControls | undefined;
}

/** The resource keys a model's containers are anchored to, sorted and unique. */
export function deploymentResourceKeys(
  model: Pick<C4Model, 'nodes'> | null | undefined,
): string[] {
  const keys = new Set<string>();
  for (const node of model?.nodes ?? []) {
    if (node.kind === 'container' && node.deployment) {
      keys.add(node.deployment.resourceKey);
    }
  }
  return [...keys].sort();
}

const onOpenExternal = (request: C4OpenExternalRequest) => {
  if (/^https?:\/\//i.test(request.url)) {
    void ShellService.openExternal(request.url);
  }
};

export function useSketchDeployments(
  model: Pick<C4Model, 'nodes'> | null | undefined,
): SketchDeployments {
  const keys = React.useMemo(() => deploymentResourceKeys(model), [model]);
  // Joined so the effect re-runs on a change of keys, not of array identity.
  const keyList = keys.join('\n');
  const [deployments, setDeployments] =
    React.useState<SketchDeployments['deployments']>(undefined);
  const [status, setStatus] = React.useState<
    ReadonlyMap<string, C4ProviderStatus>
  >(new Map());
  const generation = React.useRef(0);

  const check = React.useCallback(
    async (force: boolean) => {
      if (!keyList) return;
      const current = ++generation.current;
      setStatus(
        (held) =>
          new Map(
            [...held].map(([provider, value]) => [
              provider,
              { ...value, checking: true },
            ]),
          ),
      );
      try {
        const result = await C4SketchService.observeDeployments(
          keyList.split('\n'),
          { force },
        );
        if (current !== generation.current) return;
        setDeployments(
          result.observations.length > 0
            ? new Map(result.observations.map((o) => [o.resourceKey, o]))
            : undefined,
        );
        setStatus(
          new Map(
            result.providers.map(({ provider, ...value }) => [provider, value]),
          ),
        );
      } catch {
        // Observations are an overlay: without them every card is
        // declared-only, which is the truthful fallback.
        if (current !== generation.current) return;
        setStatus(
          (held) =>
            new Map(
              [...held].map(([provider, value]) => [
                provider,
                { ...value, checking: false },
              ]),
            ),
        );
      }
    },
    [keyList],
  );

  React.useEffect(() => {
    setDeployments(undefined);
    setStatus(new Map());
    void check(false);
    return () => {
      generation.current += 1;
    };
  }, [check]);

  const providers = React.useMemo<C4ProviderControls | undefined>(
    () =>
      status.size > 0
        ? {
            status,
            // Logging in happens in a terminal; connecting is looking again.
            onConnect: () => void check(true),
            onCheck: () => void check(true),
          }
        : undefined,
    [status, check],
  );

  return { deployments, onOpenExternal, providers };
}
