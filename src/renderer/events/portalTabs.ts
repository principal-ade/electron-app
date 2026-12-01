/**
 * Portal tab contract — the tab interfaces shared across the Projects and
 * Topics workspace surfaces.
 *
 * `MarkdownDocTab` was historically declared 2–3× (once per framework) with
 * identical shapes. It's defined once here so the surfaces — and the unified
 * `WorkspaceTab` union (see
 * docs/portal-unification.md, Increment 3) — share a single definition.
 *
 * The Topics landing + topic tab types (`TopicsHomeTab`, `LocalTopicTab`) live
 * here too now that the persistent
 * `WorkspaceShell` (not the retired per-view frameworks) renders them.
 */
import type {
  BaseTab,
  TerminalTab as TerminalPanelTab,
} from '@industry-theme/xterm-terminal-panel';
import type { AlexandriaEntry } from '@principal-ai/alexandria-core-library/types';
import type {
  GithubRepository,
  Purl,
} from '@principal-ai/alexandria-core-library';
import type { ActivityCommit } from '../hooks/useActivityFeed';
import type { ProcessStatus } from '../../shared/main-process-api-interfaces/ProcessRegistryAPI';
import type { RequestPanelState } from '@principal-ade/bruno-panels';
import type { RequestTarget } from '../../shared/requests/preparedRequest';
import type { DocumentRange } from '../../shared/documentRange';
import type { AcpAgentId } from '../../shared/main-process-api-interfaces/AcpAPI';
import type { Skill } from '../panels/agent-panels/skills/hooks/useSkillsData';

/** Terminal tab shape re-exported from the panel's public tab contract. */
export type TerminalTab = TerminalPanelTab;

export interface HttpRequestTab extends BaseTab {
  contentType: 'http-request';
  savedRequestId: string;
  /** A new session prevents an old in-flight send from updating a reopened tab. */
  sessionId: string;
  repositoryPath?: string;
  target?: RequestTarget;
  panelState: RequestPanelState;
}

/**
 * Markdown document tab — a doc opened in-place from the Principal MCP Bridge
 * (POST /api/document/open). Carries the absolute file path + host repo; renders
 * via `MarkdownDocTabContent`.
 */
export interface MarkdownDocTab extends BaseTab {
  contentType: 'markdown-doc';
  filePath: string;
  repositoryPath?: string;
}

/**
 * Source file tab — raw text opened from a doc link or bridge range request.
 * Uses Monaco for writable local files, Pierre otherwise. Multi-instance,
 * keyed by absolute `filePath`.
 */
export interface SourceFileTab extends BaseTab {
  contentType: 'source-file';
  filePath: string;
  range?: DocumentRange;
  rangeRevision?: number;
}

/**
 * Media tab — an image/video opened from a doc link. Rendered via
 * `MediaTabContent` / `MediaViewerPanel`. Multi-instance, keyed by absolute
 * `filePath`.
 */
export interface MediaTab extends BaseTab {
  contentType: 'media';
  filePath: string;
}

/**
 * Spec tab — an OpenSpec-style spec file (`<repo>/openspec/specs/<capability>/spec.md`
 * or `<repo>/openspec/changes/<change>/specs/<capability>/spec.md`; see
 * https://github.com/Fission-AI/OpenSpec). Carries the absolute path + host
 * repo; `SpecTabContent` self-loads the file and renders the structured
 * Purpose / Requirements / Scenarios view. Keyed by absolute `filePath`.
 */
export interface SpecTab extends BaseTab {
  contentType: 'spec';
  filePath: string;
  repositoryPath?: string;
}

/** Landing tab for the Topics surface — a hint to pick a topic from the left. */
export interface TopicsHomeTab extends BaseTab {
  contentType: 'topics-home';
}

/**
 * Local topic tab — a topic from the on-disk topic store, opened from a left
 * panel row. Carries the id (the body self-fetches) plus the title for the tab
 * label / header.
 */
export interface LocalTopicTab extends BaseTab {
  contentType: 'local-topic';
  topicId: string;
  title?: string;
}

/**
 * A read-only tab for a topic shared through the topic-share service (usually
 * private to one of the user's GitHub organizations). The body fetches it by
 * id; nothing is stored locally.
 */
export interface SharedTopicTab extends BaseTab {
  contentType: 'shared-topic';
  topicId: string;
  title?: string;
}

// ---------------------------------------------------------------------------
// Projects surface tab types
//
// Historically declared in `projects-view/ProjectsPanelFramework.tsx`; moved
// here so the Projects surface shares the one tab-type module ahead of folding
// into the persistent `WorkspaceShell` (docs/portal-unification.md, Increment
// 3b). The framework re-exports them for back-compat.
// ---------------------------------------------------------------------------

/** Commit review tab — displays the diff for a specific commit. */
export interface CommitReviewTab extends BaseTab {
  contentType: 'commit-review';
  repoPath: string;
  repoName: string;
  githubOwner?: string;
  githubRepoName?: string;
  commit: ActivityCommit;
}

/** Project info tab — repository details with heatmap and file city. */
export interface ProjectInfoTab extends BaseTab {
  contentType: 'project-info';
  purl: Purl;
  github?: GithubRepository;
  localEntry?: AlexandriaEntry;
}

/**
 * Repo Explorer tab — the ported web-ade owner/repo page (a File City explorer
 * with contributors / issues / PRs / structure). Coexists with
 * {@link ProjectInfoTab} (the legacy `RepositoryProfilePanel`) and is opened
 * from a button in that panel. Carries the purl + optional GitHub/local identity.
 */
export interface RepoExplorerTab extends BaseTab {
  contentType: 'repo-explorer';
  purl: Purl;
  github?: GithubRepository;
  localEntry?: AlexandriaEntry;
}

/** User profile tab — user activity and profile information. */
export interface UserProfileTab extends BaseTab {
  contentType: 'user-profile';
  username: string;
  email?: string;
}

/** Organization profile tab — org activity and profile information. */
export interface OrgProfileTab extends BaseTab {
  contentType: 'org-profile';
  orgName: string;
}

/**
 * File City guide tab — a standalone File City explorer for one repository,
 * separate from the RepositoryProfilePanel's embedded city. Carries the purl
 * and optional GitHub/local identity so the panel can self-fetch file trees
 * and line counts. This is the desktop counterpart to web-ade's
 * FileCityGuidePanel surface.
 */
export interface FileCityGuideTab extends BaseTab {
  contentType: 'file-city-guide';
  purl: Purl;
  github?: GithubRepository;
  localEntry?: AlexandriaEntry;
  /** README mode — mutually exclusive with {@link weekActive}. */
  readmeActive?: boolean;
  readmePath?: string;
  /** Week-commits mode — mutually exclusive with {@link readmeActive}. */
  weekActive?: boolean;
}

// ---------------------------------------------------------------------------
// Drawings surface tab type
// ---------------------------------------------------------------------------

/**
 * Drawing tab — an Excalidraw canvas for one `.excalidraw` file, opened from the
 * Drawings left-panel list. Carries the drawing id + absolute path; the body
 * (`DrawingTabContent`) self-loads the file and owns save. A brand-new unsaved
 * drawing uses a `new-<uuid>` sentinel `drawingId` and no `path` until first save.
 */
export interface DrawingTab extends BaseTab {
  contentType: 'drawing';
  drawingId: string;
  path?: string;
  name: string;
}

// ---------------------------------------------------------------------------
// Skills surface tab type
// ---------------------------------------------------------------------------

/**
 * Skill detail tab — one per skill (`skill-<skillId>`). Carries the full skill
 * so the body (`SkillDetailTabContent`) renders immediately; install state and
 * metadata still come from the Skills surface context, which follows the
 * active skill tab.
 */
export interface SkillTab extends BaseTab {
  contentType: 'skill';
  skillId: string;
  skill: Skill;
}

/** Read-only subsystem model graph tab. */
/**
 * A read-only tab for a subsystem model shared through the topic-share
 * service. The body fetches it by id; nothing is stored locally.
 */
export interface SharedSubsystemModelTab extends BaseTab {
  contentType: 'shared-subsystem-model';
  modelId: string;
}

export interface SubsystemModelTab extends BaseTab {
  contentType: 'subsystem-model';
  modelId: string;
}

/**
 * A read-only tab for a C4 sketch shared through the topic-share service. The
 * body fetches it by id; nothing is stored locally.
 */
export interface SharedC4SketchTab extends BaseTab {
  contentType: 'shared-c4-sketch';
  sketchId: string;
}

/** Standalone, authored C4 sketch tab. */
export interface C4SketchTab extends BaseTab {
  contentType: 'c4-sketch';
  sketchId: string;
}

/** Build configuration tab — read, grant secrets, and run the config. */
export interface BuildConfigurationTab extends BaseTab {
  contentType: 'build-configuration';
  configId: string;
  /** pkg: purl of the repository this build targets, for Home grouping. */
  repo?: string;
}

/**
 * A pull request the user linked to an ACP tab. Deliberately small: the tab
 * only needs enough to render a clickable chip, and the link is independent of
 * the watched-PR store in `PullRequestWatchAPI`.
 */
export interface AcpLinkedPullRequest {
  owner: string;
  repo: string;
  number: number;
  /** Canonical GitHub URL for the pull request. */
  url: string;
}

/**
 * ACP agent tab — one local agent session scoped to a directory. The body
 * (`ACPTabContent`) owns the connection lifecycle; the tab carries the
 * directory, selected agent, resumable ACP session ID, and display metadata.
 */
export interface AcpTab extends BaseTab {
  contentType: 'acp';
  /** Absolute directory the agent session runs in. */
  directory: string;
  agent?: AcpAgentId;
  /** ACP session identifier used to load this conversation after reconnecting. */
  sessionId?: string;
  /** Agent-generated title for Home; the tab label stays repo-based. */
  sessionTitle?: string;
  /** Connect and start a session immediately when the tab first mounts. */
  autoStart?: boolean;
  repository?: {
    owner: string;
    name: string;
    avatarUrl?: string;
  };
  /** Pull request the user attached for quick access from the session header. */
  pullRequest?: AcpLinkedPullRequest;
}

/**
 * Localhost browser tab — an embedded `<webview>` (via
 * `@industry-theme/localhost-panels`) pointed at a local dev server. Opened from
 * the Processes panel for an entry that reports a port.
 */
export interface LocalhostBrowserTab extends BaseTab {
  contentType: 'localhost-browser';
  /** Port the embedded browser loads (`http://localhost:<port>`). */
  port: number;
  /** Optional path appended to the URL (defaults to `/`). */
  path?: string;
  /** Linked managed process; URL-only tabs remain keyed by origin. */
  processId?: string;
  processStatus?: ProcessStatus | 'removed';
  processReady?: boolean;
  processRunCount?: number;
  navigationRevision?: number;
}

/** Native chat surface connected to the locally running OpenBot instance. */
export interface OpenBotChatTab extends BaseTab {
  contentType: 'openbot-chat';
  /** Runtime agent id the tab is scoped to. Omit for the all-bots legacy tab. */
  agentId?: string;
  /** Display name for the scoped bot, kept on the tab so it survives reopens. */
  botName?: string;
}

/** Union of all tab types the Projects surface renders. */
export type FeedTab =
  | TerminalTab
  | CommitReviewTab
  | ProjectInfoTab
  | RepoExplorerTab
  | UserProfileTab
  | OrgProfileTab
  | FileCityGuideTab
  | OpenBotChatTab
  | MarkdownDocTab
  | SourceFileTab
  | MediaTab
  | LocalhostBrowserTab;

/**
 * Host-assigned tab rename, trimmed — or undefined when the tab has none.
 * Whitespace-only counts as unset. Mirrors `customTabLabel` in
 * `@industry-theme/xterm-terminal-panel`.
 */
export function customTabLabel(tab: {
  customLabel?: string;
}): string | undefined {
  const trimmed = tab.customLabel?.trim();
  return trimmed ? trimmed : undefined;
}
