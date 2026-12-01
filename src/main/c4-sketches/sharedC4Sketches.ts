/**
 * C4 sketches shared through the topic-share service.
 *
 * Fetched in main with the user's GitHub token and validated exactly like a
 * stored sketch before anything renders them.
 */

import {
  SharedTopicsError,
  sharedTopicsService,
} from '../services/SharedTopicsService';
import { parseC4SketchDocument } from '../stores/C4SketchRegistryService';
import type { SharedC4SketchDetail } from '../../shared/tipc/c4SketchRouterTypes';
import type { SharedTopicResult } from '../../shared/tipc/topicRouterTypes';

/** Fetch and validate one shared sketch. Throws `SharedTopicsError` on any failure. */
export async function fetchSharedC4Sketch(
  id: string,
  service: Pick<
    typeof sharedTopicsService,
    'fetchDocument'
  > = sharedTopicsService,
): Promise<SharedC4SketchDetail> {
  const { document, ...meta } = await service.fetchDocument('sketch', id);
  const sketch = parseC4SketchDocument({ ...document, id });
  if (!sketch) {
    throw new SharedTopicsError(
      'UNEXPECTED',
      'This shared C4 sketch is not valid and cannot be shown.',
    );
  }
  return { sketch, ...meta };
}

/** Same, with any failure carried across IPC as data. */
export async function fetchSharedC4SketchResult(
  id: string,
): Promise<SharedTopicResult<SharedC4SketchDetail>> {
  try {
    return { ok: true, value: await fetchSharedC4Sketch(id) };
  } catch (error) {
    if (error instanceof SharedTopicsError) {
      return { ok: false, code: error.code, message: error.message };
    }
    console.error('[sharedC4Sketches] fetch failed:', error);
    return {
      ok: false,
      code: 'UNEXPECTED',
      message: 'Something went wrong reading this shared C4 sketch.',
    };
  }
}
