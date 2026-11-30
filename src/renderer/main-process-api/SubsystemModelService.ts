import type { SubsystemModelHydrated } from '@principal-ai/subsystems-core';
import type {
  SharedSubsystemModelDetail,
  SubsystemModelSummary,
} from '../../shared/tipc/subsystemModelRouterTypes';
import type {
  SharedTopicListResult,
  SharedTopicResult,
} from '../../shared/tipc/topicRouterTypes';
import { subsystemModelClient } from '../tipc/subsystemModelClient';

export class SubsystemModelService {
  static list(): Promise<SubsystemModelSummary[]> {
    return subsystemModelClient.list();
  }

  static get(id: string): Promise<SubsystemModelHydrated | null> {
    return subsystemModelClient.get({ id });
  }

  /** Models shared privately with the user's GitHub organizations. */
  static listShared(): Promise<SharedTopicResult<SharedTopicListResult>> {
    return subsystemModelClient.listShared();
  }

  /** One shared model, validated, for read-only display. */
  static fetchShared(
    id: string,
  ): Promise<SharedTopicResult<SharedSubsystemModelDetail>> {
    return subsystemModelClient.fetchShared({ id });
  }

  /** Absolute path of the model's JSON on disk, or null when unknown. */
  static getFilePath(id: string): Promise<string | null> {
    return subsystemModelClient.getFilePath({ id });
  }
}
