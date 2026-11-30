/**
 * Subsystem models shared through the topic-share service.
 *
 * Fetched in main with the user's GitHub token and validated exactly like a
 * stored model before anything renders them. Used by the TIPC router (for the
 * Models panel and tab) and by the bridge route (for agents).
 */

import {
  SharedTopicsError,
  sharedTopicsService,
} from '../services/SharedTopicsService';
import { parseSubsystemModelDocument } from '../stores/SubsystemModelRegistryService';
import type { SharedSubsystemModelDetail } from '../../shared/tipc/subsystemModelRouterTypes';
import type {
  SharedTopicListResult,
  SharedTopicResult,
} from '../../shared/tipc/topicRouterTypes';

/** Run a shared call and carry any failure across IPC as data. */
async function asResult<T>(
  run: () => Promise<T>,
): Promise<SharedTopicResult<T>> {
  try {
    return { ok: true, value: await run() };
  } catch (error) {
    if (error instanceof SharedTopicsError) {
      return { ok: false, code: error.code, message: error.message };
    }
    console.error('[sharedSubsystemModels] call failed:', error);
    return {
      ok: false,
      code: 'UNEXPECTED',
      message: 'Something went wrong reading shared subsystem models.',
    };
  }
}

/** Fetch and validate one shared model. Throws `SharedTopicsError` on any failure. */
export async function fetchSharedSubsystemModel(
  id: string,
  service: Pick<
    typeof sharedTopicsService,
    'fetchDocument'
  > = sharedTopicsService,
): Promise<SharedSubsystemModelDetail> {
  const { document, ...meta } = await service.fetchDocument('model', id);
  // A shared document carries only portable fields; give it its share id.
  const model = parseSubsystemModelDocument({ ...document, id });
  if (!model) {
    throw new SharedTopicsError(
      'UNEXPECTED',
      'This shared subsystem model is not valid and cannot be shown.',
    );
  }
  return { model, ...meta };
}

export function listSharedSubsystemModels(): Promise<
  SharedTopicResult<SharedTopicListResult>
> {
  return asResult(() => sharedTopicsService.listDocuments('model'));
}

export function fetchSharedSubsystemModelResult(
  id: string,
): Promise<SharedTopicResult<SharedSubsystemModelDetail>> {
  return asResult(() => fetchSharedSubsystemModel(id));
}

/** HTTP status for a shared-read failure, for the local bridge. */
export function sharedErrorStatus(error: SharedTopicsError): number {
  switch (error.code) {
    case 'NO_GITHUB_TOKEN':
    case 'TOKEN_REJECTED':
      return 401;
    case 'NOT_FOUND':
      return 404;
    case 'EXPIRED':
      return 410;
    default:
      return 502;
  }
}
