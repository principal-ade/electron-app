import { tipc } from '@egoist/tipc/main';
import { SubsystemModelRegistryService } from '../../stores/SubsystemModelRegistryService';
import type { GetSubsystemModelInput } from '../../../shared/tipc/subsystemModelRouterTypes';
import {
  fetchSharedSubsystemModelResult,
  listSharedSubsystemModels,
} from '../sharedSubsystemModels';

const registry = new SubsystemModelRegistryService();
const t = tipc.create();

export const subsystemModelRouter = {
  subsystemModel_list: t.procedure.action(() => registry.listModels()),
  // Models shared privately with the user's GitHub organizations. Read-only.
  subsystemModel_listShared: t.procedure.action(() =>
    listSharedSubsystemModels(),
  ),
  subsystemModel_fetchShared: t.procedure
    .input<GetSubsystemModelInput>()
    .action(({ input }) => fetchSharedSubsystemModelResult(input.id)),
  subsystemModel_get: t.procedure
    .input<GetSubsystemModelInput>()
    .action(({ input }) => registry.getModel(input.id)),
  subsystemModel_getFilePath: t.procedure
    .input<GetSubsystemModelInput>()
    .action(({ input }) => registry.getModelFilePath(input.id)),
};

export type SubsystemModelRouter = typeof subsystemModelRouter;
