import type { ActionContext } from '@egoist/tipc/main';
import type { SubsystemModelHydrated } from '@principal-ai/subsystems-core';
import type {
  SharedTopicListResult,
  SharedTopicResult,
} from './topicRouterTypes';

export interface SubsystemModelSummary {
  id: string;
  title: string;
  description?: string;
  updatedAt: string;
  componentCount: number;
  edgeCount: number;
}

/**
 * A subsystem model shared through the topic-share service, validated in main.
 * Read-only: it is not in the local model store.
 */
export interface SharedSubsystemModelDetail {
  model: SubsystemModelHydrated;
  /** Organization it is private to; null when public. */
  org: string | null;
  orgName: string | null;
  publishedBy: string | null;
  publishedByName: string | null;
  expiresAt: string | null;
}

export interface GetSubsystemModelInput {
  id: string;
}

export type SubsystemModelRouterType = Record<
  string,
  {
    action: (args: {
      context: ActionContext;
      input: unknown;
    }) => Promise<unknown>;
  }
> & {
  subsystemModel_list: {
    action: (args: {
      context: ActionContext;
      input?: void;
    }) => Promise<SubsystemModelSummary[]>;
  };
  subsystemModel_get: {
    action: (args: {
      context: ActionContext;
      input: GetSubsystemModelInput;
    }) => Promise<SubsystemModelHydrated | null>;
  };
  subsystemModel_listShared: {
    action: (args: {
      context: ActionContext;
      input?: void;
    }) => Promise<SharedTopicResult<SharedTopicListResult>>;
  };
  subsystemModel_fetchShared: {
    action: (args: {
      context: ActionContext;
      input: GetSubsystemModelInput;
    }) => Promise<SharedTopicResult<SharedSubsystemModelDetail>>;
  };
  subsystemModel_getFilePath: {
    action: (args: {
      context: ActionContext;
      input: GetSubsystemModelInput;
    }) => Promise<string | null>;
  };
};
