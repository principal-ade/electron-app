import { tipc } from '@egoist/tipc/main';
import { C4SketchRegistryService } from '../../stores/C4SketchRegistryService';
import { deploymentObservationService } from '../deploymentObservations';
import { fetchSharedC4SketchResult } from '../sharedC4Sketches';
import type {
  GetC4SketchInput,
  ObserveDeploymentsInput,
} from '../../../shared/tipc/c4SketchRouterTypes';

const registry = new C4SketchRegistryService();
const t = tipc.create();

export const c4SketchRouter = {
  c4Sketch_get: t.procedure
    .input<GetC4SketchInput>()
    .action(({ input }) => registry.getSketch(input.id)),
  c4Sketch_getSummary: t.procedure
    .input<GetC4SketchInput>()
    .action(async ({ input }) => {
      const sketch = await registry.getSketch(input.id);
      return sketch ? { id: sketch.id, title: sketch.title } : null;
    }),
  c4Sketch_fetchShared: t.procedure
    .input<GetC4SketchInput>()
    .action(({ input }) => fetchSharedC4SketchResult(input.id)),
  // Asks the provider whether a sketch's declared resources are running, with
  // the cloud login already on this computer. Read-only.
  c4Sketch_observeDeployments: t.procedure
    .input<ObserveDeploymentsInput>()
    .action(({ input }) =>
      deploymentObservationService.observe(
        Array.isArray(input?.resourceKeys) ? input.resourceKeys : [],
        { force: input?.force === true },
      ),
    ),
};
