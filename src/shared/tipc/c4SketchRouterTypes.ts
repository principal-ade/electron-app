import type { ActionContext } from '@egoist/tipc/main';
import type {
  C4DeploymentObservation,
  C4ProviderStatus,
  C4Sketch,
} from '@principal-ai/subsystems-react';
import type { SharedTopicResult } from './topicRouterTypes';

export type C4SketchSummary = Pick<C4Sketch, 'id' | 'title'>;
export interface GetC4SketchInput {
  id: string;
}

/** A C4 sketch shared through the topic-share service, with who may read it. */
export interface SharedC4SketchDetail {
  sketch: C4Sketch;
  org: string | null;
  orgName: string | null;
  publishedBy: string | null;
  publishedByName: string | null;
  expiresAt: string | null;
}

export interface ObserveDeploymentsInput {
  /** The resource keys the sketch's containers are anchored to. */
  resourceKeys: string[];
  /** Look again now, even when a recent answer is held. */
  force?: boolean;
}

/** Whether this computer can look at a provider's account, and when it last did. */
export interface DeploymentProviderStatus extends C4ProviderStatus {
  /** Provider id, as on a container's deployment anchor: `cloudflare`, `neon`. */
  provider: string;
}

/** What was seen running for a sketch's declared resources. Carries no credential. */
export interface DeploymentCheckResult {
  observations: C4DeploymentObservation[];
  /** Only the providers this computer knows how to check. */
  providers: DeploymentProviderStatus[];
}

export type C4SketchRouterType = Record<
  string,
  {
    action: (args: {
      context: ActionContext;
      input: unknown;
    }) => Promise<unknown>;
  }
> & {
  c4Sketch_get: {
    action: (args: {
      context: ActionContext;
      input: GetC4SketchInput;
    }) => Promise<C4Sketch | null>;
  };
  c4Sketch_getSummary: {
    action: (args: {
      context: ActionContext;
      input: GetC4SketchInput;
    }) => Promise<C4SketchSummary | null>;
  };
  c4Sketch_fetchShared: {
    action: (args: {
      context: ActionContext;
      input: GetC4SketchInput;
    }) => Promise<SharedTopicResult<SharedC4SketchDetail>>;
  };
  c4Sketch_observeDeployments: {
    action: (args: {
      context: ActionContext;
      input: ObserveDeploymentsInput;
    }) => Promise<DeploymentCheckResult>;
  };
};
