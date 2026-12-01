import type { ActionContext } from '@egoist/tipc/main';
import type { C4Sketch } from '@principal-ai/subsystems-react';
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
};
