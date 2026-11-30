import type { Application, Request, Response } from 'express';
import { SubsystemModelRegistryService } from '../stores/SubsystemModelRegistryService';
import { SharedTopicsError } from '../services/SharedTopicsService';
import {
  fetchSharedSubsystemModel,
  sharedErrorStatus,
} from './sharedSubsystemModels';

export function registerSubsystemModelRoutes(
  app: Application,
  registry: Pick<
    SubsystemModelRegistryService,
    'getModel'
  > = new SubsystemModelRegistryService(),
): void {
  app.get('/api/subsystem-models/:id', async (req: Request, res: Response) => {
    try {
      const model = await registry.getModel(String(req.params.id));
      if (!model) {
        res.status(404).json({
          success: false,
          error: 'unknown or invalid subsystem model id',
        });
        return;
      }
      res.json({ success: true, model });
    } catch (err) {
      console.error('[subsystemModelRoutes] read failed', err);
      res.status(500).json({
        success: false,
        error: 'failed to read subsystem model',
      });
    }
  });

  // A model someone else shared through the topic-share service, read with
  // the user's GitHub token so an agent on this machine never handles it.
  app.get(
    '/api/shared-subsystem-models/:id',
    async (req: Request, res: Response) => {
      try {
        const detail = await fetchSharedSubsystemModel(String(req.params.id));
        res.json({ success: true, readOnly: true, ...detail });
      } catch (err) {
        if (err instanceof SharedTopicsError) {
          res
            .status(sharedErrorStatus(err))
            .json({ success: false, code: err.code, error: err.message });
          return;
        }
        console.error('[subsystemModelRoutes] shared read failed', err);
        res.status(500).json({
          success: false,
          error: 'failed to read shared subsystem model',
        });
      }
    },
  );
}
