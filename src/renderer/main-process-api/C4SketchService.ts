import { createClient } from '@egoist/tipc/renderer';
import { ipcInvoke } from '../tipc/ipcTransport';
import type { C4Sketch } from '@principal-ai/subsystems-react';
import type {
  C4SketchRouterType,
  C4SketchSummary,
  DeploymentCheckResult,
  GetC4SketchInput,
  ObserveDeploymentsInput,
  SharedC4SketchDetail,
} from '../../shared/tipc/c4SketchRouterTypes';
import type { SharedTopicResult } from '../../shared/tipc/topicRouterTypes';

interface C4SketchClient {
  c4Sketch_get: (input: GetC4SketchInput) => Promise<C4Sketch | null>;
  c4Sketch_getSummary: (
    input: GetC4SketchInput,
  ) => Promise<C4SketchSummary | null>;
  c4Sketch_fetchShared: (
    input: GetC4SketchInput,
  ) => Promise<SharedTopicResult<SharedC4SketchDetail>>;
  c4Sketch_observeDeployments: (
    input: ObserveDeploymentsInput,
  ) => Promise<DeploymentCheckResult>;
}

let client: C4SketchClient | null = null;
function getClient(): C4SketchClient {
  if (!client) {
    client = createClient<C4SketchRouterType>({
      ipcInvoke,
    }) as unknown as C4SketchClient;
  }
  return client;
}

export class C4SketchService {
  static get(id: string): Promise<C4Sketch | null> {
    return getClient().c4Sketch_get({ id });
  }

  static getSummary(id: string): Promise<C4SketchSummary | null> {
    return getClient().c4Sketch_getSummary({ id });
  }

  /** One sketch shared through the topic-share service; never the local copy. */
  static fetchShared(
    id: string,
  ): Promise<SharedTopicResult<SharedC4SketchDetail>> {
    return getClient().c4Sketch_fetchShared({ id });
  }

  /** Whether the declared resources are running, as seen from this computer. */
  static observeDeployments(
    resourceKeys: string[],
    options: { force?: boolean } = {},
  ): Promise<DeploymentCheckResult> {
    return getClient().c4Sketch_observeDeployments({
      resourceKeys,
      force: options.force === true,
    });
  }
}
