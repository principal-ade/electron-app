/**
 * RepoActivityCard
 *
 * Rich repository activity card with commit visualization,
 * File City integration, animations, and AI explanations.
 * Based on web-ade RepoActivityCard design.
 */

import React, { useState, useCallback, useEffect, useMemo } from 'react';
import { useTheme } from '@principal-ade/industry-theme';
import { FolderGit2, User, FileCode } from 'lucide-react';
import { PrincipalMark } from '../components/PrincipalMark';
import type { ActivityCommit } from '../hooks/useActivityFeed';
import type { PanelEventEmitter } from '@principal-ade/panel-framework-core';
import type { AlexandriaEntry } from '@principal-ai/alexandria-core-library/types';
import {
  payloadFromGithub,
  payloadFromLocalEntry,
} from '../events/repositorySelected';
import type {
  ExplainCommitsInput,
  ExplainCommitsResponse,
  GetTreeResponse,
} from '../../shared/tipc/webAdeRouterTypes';
import {
  ArchitectureMapHighlightLayers,
  MultiVersionCityBuilder,
  type CityData,
  type HighlightLayer,
} from '@principal-ai/file-city-react';
import type { FileTree } from '@principal-ai/repository-abstraction';

// Diff-stat colors — intentionally not pulled from the theme so we can tune the
// green/red specifically for line-count readouts without affecting other
// success/error surfaces.
const DIFF_ADD_COLOR = '#2ea043';
const DIFF_REMOVE_COLOR = '#cf222e';

// Map a raw line-count magnitude to a bar-width percentage so a single-file
// change doesn't visually equal a thousand-line rewrite.
function diffBarWidthPct(lines: number): number {
  if (lines <= 0) return 0;
  if (lines < 100) return 25;
  if (lines < 500) return 50;
  if (lines < 1000) return 75;
  return 100;
}

/**
 * Repository activity summary for the card
 */
export interface RepoActivitySummary {
  repoPath: string;
  repoName: string;
  commits: ActivityCommit[];
  latestCommitAt: Date;
  commitCount: number;
  githubOwner?: string;
  githubRepoName?: string;
  isOwnerOrg?: boolean; // Whether the owner is an organization
}

/**
 * Changed-file details for a single commit, keyed by file path.
 */
export type RepoActivityChangedFiles = Map<
  string,
  {
    status: 'added' | 'modified' | 'deleted' | 'renamed';
    additions: number;
    deletions: number;
  }
>;

/**
 * Actions interface for RepoActivityCard.
 *
 * Host (panel) wires these up to real services; Storybook / tests can pass
 * mocks. The card itself does not import any main-process-api services so it
 * can be rendered in non-Electron environments.
 */
export interface RepoActivityCardActions {
  getFileTreeForLocalRepo: (repoPath: string) => Promise<FileTree | null>;
  getGithubTree: (owner: string, repo: string) => Promise<GetTreeResponse>;
  getAlexandriaRepositories: () => Promise<AlexandriaEntry[]>;
  getChangedFilesForLocalCommit: (
    repoPath: string,
    commitHash: string,
  ) => Promise<RepoActivityChangedFiles>;
  getChangedFilesForGithubCommit: (
    owner: string,
    repo: string,
    sha: string,
  ) => Promise<RepoActivityChangedFiles>;
  explainCommits: (
    input: ExplainCommitsInput,
  ) => Promise<ExplainCommitsResponse>;
}

interface RepoActivityCardProps {
  summary: RepoActivitySummary;
  isExpanded: boolean;
  onToggleExpand: () => void;
  onOpen: () => void;
  dimmed?: boolean;
  hideRepoHeader?: boolean;
  events?: PanelEventEmitter;
  entry?: AlexandriaEntry;
  actions: RepoActivityCardActions;
}

/**
 * Format relative time from date
 */
function formatRelativeTime(date: Date): string {
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / (1000 * 60));
  const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

  if (diffMins < 1) return 'just now';
  if (diffMins < 60) return `${diffMins}m ago`;
  if (diffHours < 24) return `${diffHours}h ago`;
  if (diffDays < 7) return `${diffDays}d ago`;
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

/**
 * Build FileTree from GitHub tree API response
 */
function buildFileTreeFromGitHub(
  tree: Array<{ path: string; type: string; size?: number }>,
  owner: string,
  repo: string,
  sha: string,
): FileTree {
  const allFiles = tree
    .filter((item) => item.type === 'blob')
    .map((item) => {
      const pathParts = item.path.split('/');
      const fileName = pathParts[pathParts.length - 1] ?? item.path;
      const extension = fileName.includes('.')
        ? (fileName.split('.').pop() ?? '')
        : '';

      return {
        path: item.path,
        name: fileName,
        extension,
        size: item.size || 0,
        lastModified: new Date(),
        isDirectory: false,
        relativePath: item.path,
      };
    });

  // Build directory structure
  const dirMap = new Map<
    string,
    {
      path: string;
      name: string;
      children: unknown[];
      fileCount: number;
      totalSize: number;
      depth: number;
      relativePath: string;
    }
  >();

  tree
    .filter((item) => item.type === 'tree')
    .forEach((item) => {
      const pathParts = item.path.split('/');
      const dirName = pathParts[pathParts.length - 1] ?? item.path;

      dirMap.set(item.path, {
        path: item.path,
        name: dirName,
        children: [],
        fileCount: 0,
        totalSize: 0,
        depth: pathParts.length,
        relativePath: item.path,
      });
    });

  // Create implicit parent directories
  allFiles.forEach((file) => {
    const pathParts = file.relativePath.split('/');
    let currentPath = '';

    for (let i = 0; i < pathParts.length - 1; i++) {
      const part = pathParts[i];
      if (!part) continue;
      currentPath = currentPath ? `${currentPath}/${part}` : part;

      if (!dirMap.has(currentPath)) {
        dirMap.set(currentPath, {
          path: currentPath,
          name: part,
          children: [],
          fileCount: 0,
          totalSize: 0,
          depth: i + 1,
          relativePath: currentPath,
        });
      }
    }
  });

  const allDirectories = Array.from(dirMap.values());
  let maxDepth = 0;
  let totalSize = 0;

  allFiles.forEach((file) => {
    totalSize += file.size;
  });

  allDirectories.forEach((dir) => {
    maxDepth = Math.max(maxDepth, dir.depth);
  });

  const rootDir = {
    path: '',
    name: repo,
    children: [],
    fileCount: allFiles.length,
    totalSize,
    depth: 0,
    relativePath: '',
  };

  return {
    sha,
    root: rootDir,
    allFiles,
    allDirectories,
    stats: {
      totalFiles: allFiles.length,
      totalDirectories: allDirectories.length,
      totalSize,
      maxDepth,
    },
    metadata: {
      id: `github:${owner}/${repo}:${sha}`,
      timestamp: new Date(),
      sourceType: 'github',
      sourceSha: sha,
      sourceInfo: {
        owner,
        name: repo,
        provider: 'github',
      },
    },
  } as FileTree;
}

export const RepoActivityCard: React.FC<RepoActivityCardProps> = ({
  summary,
  isExpanded,
  onToggleExpand,
  onOpen,
  dimmed = false,
  hideRepoHeader = false,
  events,
  entry,
  actions,
}) => {
  const { theme } = useTheme();

  const spacing = {
    xs: 4,
    sm: 8,
    md: 16,
    lg: 24,
  };

  // Selection state for commit dots
  const [selectedCommitIndex, setSelectedCommitIndex] = useState<number | null>(
    null,
  );

  // Avatar load state
  const [avatarLoaded, setAvatarLoaded] = useState(true);

  // File City state
  const [cityData, setCityData] = useState<CityData | null>(null);
  const [cityLoading, setCityLoading] = useState(true);

  // Changed files for highlight layers
  const [changedFiles, setChangedFiles] = useState<
    Map<string, 'added' | 'modified' | 'removed'>
  >(new Map());

  // Line count stats per commit (hash -> stats)
  const [commitStats, setCommitStats] = useState<
    Map<string, { additions: number; deletions: number; filesChanged: number }>
  >(new Map());

  // Files changed per commit
  const [commitFiles, setCommitFiles] = useState<
    Map<
      string,
      Array<{
        filename: string;
        status: string;
        additions: number;
        deletions: number;
      }>
    >
  >(new Map());

  // Get the commit to display (selected > sole-commit fallback)
  const displayedCommitIndex =
    selectedCommitIndex ?? (summary.commits.length === 1 ? 0 : null);
  const displayedCommit =
    displayedCommitIndex !== null
      ? summary.commits[displayedCommitIndex]
      : undefined;
  const displayedTime = new Date(
    displayedCommit?.date ?? summary.latestCommitAt,
  );
  const displayedMessage = displayedCommit?.message ?? '';

  // Build File City data from repository
  useEffect(() => {
    let cancelled = false;

    const buildCity = async () => {
      setCityLoading(true);
      try {
        let fileTree: FileTree | null = null;

        // Check if this is a local repo or a watched GitHub repo
        if (summary.repoPath) {
          // Local repository
          fileTree = await actions.getFileTreeForLocalRepo(summary.repoPath);
        } else if (summary.githubOwner && summary.githubRepoName) {
          const githubOwner = summary.githubOwner;
          const githubRepoName = summary.githubRepoName;
          // Try web-ade's cached tree first; fall back to local clone if available
          try {
            const treeData = await actions.getGithubTree(
              githubOwner,
              githubRepoName,
            );
            if (cancelled) return;
            fileTree = buildFileTreeFromGitHub(
              treeData.tree,
              githubOwner,
              githubRepoName,
              treeData.sha,
            );
          } catch {
            // web-ade failed (e.g. private repo without cookie auth) — try local clone
            if (cancelled) return;
            const repos = await actions.getAlexandriaRepositories();
            const match = repos.find(
              (r: AlexandriaEntry) =>
                r.github?.owner?.toLowerCase() === githubOwner.toLowerCase() &&
                (r.github?.name ?? r.name).toLowerCase() ===
                  githubRepoName.toLowerCase() &&
                r.path,
            );
            if (match?.path) {
              fileTree = await actions.getFileTreeForLocalRepo(match.path);
            }
          }
        }

        if (cancelled) return;

        if (fileTree) {
          const versionMap = new Map([['main', fileTree]]);
          const { unionCity } = MultiVersionCityBuilder.build(versionMap);
          setCityData(unionCity);
        } else {
          console.warn(
            `[RepoActivityCard] No fileTree available for ${summary.repoName}`,
          );
        }
      } catch (err) {
        console.warn(
          `[RepoActivityCard] Failed to build city for ${summary.repoName}:`,
          err,
        );
      } finally {
        if (!cancelled) {
          setCityLoading(false);
        }
      }
    };

    buildCity();

    return () => {
      cancelled = true;
    };
  }, [
    summary.repoPath,
    summary.repoName,
    summary.githubOwner,
    summary.githubRepoName,
    actions,
  ]);

  // Fetch stats for all commits
  useEffect(() => {
    let cancelled = false;

    const fetchStats = async () => {
      const statsMap = new Map<
        string,
        { additions: number; deletions: number; filesChanged: number }
      >();
      const filesMap = new Map<
        string,
        Array<{
          filename: string;
          status: string;
          additions: number;
          deletions: number;
        }>
      >();

      // Fetch changed files for each commit — local git for cloned repos, GitHub API for remote
      const hasLocalPath = Boolean(summary.repoPath);
      const githubOwner = summary.githubOwner;
      const githubRepoName = summary.githubRepoName;
      const hasGitHubCoords = Boolean(githubOwner && githubRepoName);

      if (hasLocalPath || hasGitHubCoords) {
        await Promise.all(
          summary.commits.map(async (commit) => {
            if (cancelled) return;

            try {
              const changedFiles =
                hasLocalPath || !githubOwner || !githubRepoName
                  ? await actions.getChangedFilesForLocalCommit(
                      summary.repoPath,
                      commit.hash,
                    )
                  : await actions.getChangedFilesForGithubCommit(
                      githubOwner,
                      githubRepoName,
                      commit.hash,
                    );

              let totalAdditions = 0;
              let totalDeletions = 0;
              const filesArray: Array<{
                filename: string;
                status: string;
                additions: number;
                deletions: number;
              }> = [];

              changedFiles.forEach((fileInfo, filename) => {
                totalAdditions += fileInfo.additions;
                totalDeletions += fileInfo.deletions;
                filesArray.push({
                  filename,
                  status: fileInfo.status,
                  additions: fileInfo.additions,
                  deletions: fileInfo.deletions,
                });
              });

              statsMap.set(commit.hash, {
                additions: totalAdditions,
                deletions: totalDeletions,
                filesChanged: changedFiles.size,
              });

              filesMap.set(commit.hash, filesArray);
            } catch (err) {
              console.warn(
                `[RepoActivityCard] Failed to fetch stats for ${commit.hash}:`,
                err,
              );
            }
          }),
        );
      }

      if (!cancelled) {
        setCommitStats(statsMap);
        setCommitFiles(filesMap);
      }
    };

    fetchStats();

    return () => {
      cancelled = true;
    };
  }, [
    summary.commits,
    summary.repoPath,
    summary.githubOwner,
    summary.githubRepoName,
    actions,
  ]);

  // Build changed files for highlight layers
  useEffect(() => {
    if (!displayedCommit) {
      // Aggregate all files from all commits
      if (commitFiles.size === 0) {
        setChangedFiles(new Map());
        return;
      }

      const fileMap = new Map<string, 'added' | 'modified' | 'removed'>();
      commitFiles.forEach((files) => {
        for (const file of files) {
          const status =
            file.status === 'added'
              ? 'added'
              : file.status === 'deleted'
                ? 'removed'
                : 'modified';
          // If file already exists, prefer showing it as modified (touched multiple times)
          if (!fileMap.has(file.filename)) {
            fileMap.set(file.filename, status);
          } else if (fileMap.get(file.filename) !== status) {
            fileMap.set(file.filename, 'modified');
          }
        }
      });
      setChangedFiles(fileMap);
      return;
    }

    // Get changed files for the displayed commit
    const files = commitFiles.get(displayedCommit.hash);
    if (!files) {
      setChangedFiles(new Map());
      return;
    }

    const fileMap = new Map<string, 'added' | 'modified' | 'removed'>();
    for (const file of files) {
      const status =
        file.status === 'added'
          ? 'added'
          : file.status === 'deleted'
            ? 'removed'
            : 'modified';
      fileMap.set(file.filename, status);
    }
    setChangedFiles(fileMap);
  }, [displayedCommit, commitFiles]);

  // Create highlight layers for changed files
  const highlightLayers = useMemo<HighlightLayer[]>(() => {
    if (changedFiles.size === 0) return [];

    const addedFiles: string[] = [];
    const modifiedFiles: string[] = [];
    const removedFiles: string[] = [];

    changedFiles.forEach((status, path) => {
      if (status === 'added') addedFiles.push(path);
      else if (status === 'modified') modifiedFiles.push(path);
      else if (status === 'removed') removedFiles.push(path);
    });

    const layers: HighlightLayer[] = [];

    if (addedFiles.length > 0) {
      layers.push({
        id: 'added',
        name: 'Added',
        enabled: true,
        color: theme.colors.success, // green
        priority: 10,
        items: addedFiles.map((path) => ({
          path,
          type: 'file' as const,
          renderStrategy: 'glow' as const,
        })),
      });
    }

    if (modifiedFiles.length > 0) {
      layers.push({
        id: 'modified',
        name: 'Modified',
        enabled: true,
        color: theme.colors.warning, // amber
        priority: 9,
        items: modifiedFiles.map((path) => ({
          path,
          type: 'file' as const,
          renderStrategy: 'glow' as const,
        })),
      });
    }

    if (removedFiles.length > 0) {
      layers.push({
        id: 'removed',
        name: 'Removed',
        enabled: true,
        color: theme.colors.error, // red
        priority: 8,
        items: removedFiles.map((path) => ({
          path,
          type: 'file' as const,
          renderStrategy: 'border' as const,
        })),
      });
    }

    return layers;
  }, [changedFiles]);

  // Handler to open repository profile
  const handleOpenProfile = useCallback(() => {
    if (!events) return;

    if (entry) {
      events.emit({
        type: 'repository:selected',
        source: 'repo-activity-card',
        timestamp: Date.now(),
        payload: payloadFromLocalEntry(entry),
      });
      return;
    }

    if (summary.githubOwner && summary.githubRepoName) {
      events.emit({
        type: 'repository:selected',
        source: 'repo-activity-card',
        timestamp: Date.now(),
        payload: payloadFromGithub({
          owner: summary.githubOwner,
          name: summary.githubRepoName,
        }),
      });
    }
  }, [entry, events, summary.githubOwner, summary.githubRepoName]);

  // Handler to open owner profile (user or organization)
  const handleOpenOwnerProfile = useCallback(() => {
    if (summary.githubOwner && events) {
      events.emit({
        type: 'owner:selected',
        source: 'repo-activity-card',
        timestamp: Date.now(),
        payload: {
          owner: summary.githubOwner,
          isOrg: summary.isOwnerOrg || false,
        },
      });
    }
  }, [summary.githubOwner, summary.isOwnerOrg, events]);

  return (
    <div
      style={{
        backgroundColor: theme.colors.surface,
        borderRadius: 8,
        border: `1px solid ${theme.colors.border}`,
        overflow: 'hidden',
        opacity: dimmed ? 0.7 : 1,
        transition: 'opacity 0.15s ease, box-shadow 0.15s ease',
      }}
    >
      {/* Horizontal layout: image left, content right */}
      <div
        style={{
          display: 'flex',
          minHeight: 300,
        }}
      >
        {/* File City image - left side */}
        <div
          style={{
            width: 300,
            height: 300,
            backgroundColor: theme.colors.background,
            borderRight: `1px solid ${theme.colors.border}`,
            overflow: 'hidden',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
            cursor: 'pointer',
          }}
          onDoubleClick={onOpen}
        >
          {cityLoading ? (
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: spacing.sm,
                color: theme.colors.textMuted,
              }}
            >
              <FolderGit2 size={32} style={{ opacity: 0.5 }} />
              <span style={{ fontSize: theme.fontSizes[0] }}>Loading...</span>
            </div>
          ) : cityData ? (
            <ArchitectureMapHighlightLayers
              cityData={cityData}
              highlightLayers={highlightLayers}
              fullSize
              showFileNames={false}
              canvasBackgroundColor={theme.colors.background}
              maxCanvasSize={1024}
            />
          ) : (
            <FolderGit2
              size={64}
              color={theme.colors.textMuted}
              style={{ opacity: 0.3 }}
            />
          )}
        </div>

        {/* Summary info - right side */}
        <div
          style={{
            flex: 1,
            padding: spacing.md,
            paddingRight: 170,
            display: 'flex',
            flexDirection: 'column',
            cursor: summary.commits.length > 1 ? 'pointer' : 'default',
            position: 'relative',
          }}
          onClick={summary.commits.length > 1 ? onToggleExpand : undefined}
        >
          {/* Top-right action buttons */}
          <div
            style={{
              position: 'absolute',
              top: spacing.md,
              right: spacing.md,
              zIndex: 2,
              display: 'flex',
              gap: spacing.xs,
            }}
          >
            {/* Review button - single-commit only */}
            {summary.commits.length === 1 && events && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  const commit = summary.commits[0];
                  if (commit) {
                    events.emit({
                      type: 'commit:review-selected',
                      source: 'repo-activity-card',
                      timestamp: Date.now(),
                      payload: {
                        repoPath: summary.repoPath,
                        repoName: summary.repoName,
                        githubOwner: summary.githubOwner,
                        githubRepoName: summary.githubRepoName,
                        commit,
                      },
                    });
                  }
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: spacing.xs,
                  padding: `${spacing.xs}px ${spacing.sm}px`,
                  fontSize: theme.fontSizes[1],
                  color: theme.colors.primary,
                  backgroundColor: 'transparent',
                  border: `1px solid ${theme.colors.primary}`,
                  borderRadius: 4,
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                }}
              >
                <FileCode size={12} />
                <span>View Changes</span>
              </button>
            )}
            {/* Explain button */}
            {events && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  const commitsPayload = summary.commits.map((c) => {
                    const stats = commitStats.get(c.hash);
                    return {
                      sha: c.hash,
                      message: c.message,
                      author: c.author,
                      additions: stats?.additions,
                      deletions: stats?.deletions,
                      filesChanged: stats?.filesChanged,
                    };
                  });
                  events.emit({
                    type: 'repo:explain-requested',
                    source: 'repo-activity-card',
                    timestamp: Date.now(),
                    payload: {
                      repoName: summary.repoName,
                      repoPath: summary.repoPath,
                      githubOwner: summary.githubOwner,
                      githubRepoName: summary.githubRepoName,
                      commits: commitsPayload,
                    },
                  });
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: spacing.xs,
                  padding: `${spacing.xs}px ${spacing.sm}px`,
                  fontSize: theme.fontSizes[1],
                  color: theme.colors.primary,
                  backgroundColor: 'transparent',
                  border: `1px solid ${theme.colors.primary}`,
                  borderRadius: 4,
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                }}
              >
                <PrincipalMark size={12} />
                <span>
                  {summary.commits.length > 1 ? 'Explain all' : 'Explain'}
                </span>
              </button>
            )}
          </div>
          {/* Header with avatar, name, and time */}
          {!hideRepoHeader && (
            <div
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: spacing.sm,
                marginBottom: spacing.md,
              }}
            >
              {/* Avatar */}
              <div
                onClick={(e) => {
                  e.stopPropagation();
                  handleOpenOwnerProfile();
                }}
                style={{
                  width: 56,
                  height: 56,
                  borderRadius: 12,
                  backgroundColor: theme.colors.background,
                  border: `1px solid ${theme.colors.border}`,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                  overflow: 'hidden',
                  cursor: summary.githubOwner && events ? 'pointer' : 'default',
                  transition: 'transform 0.15s ease, border-color 0.15s ease',
                }}
                onMouseEnter={(e) => {
                  if (summary.githubOwner && events) {
                    e.currentTarget.style.transform = 'scale(1.05)';
                    e.currentTarget.style.borderColor = theme.colors.primary;
                  }
                }}
                onMouseLeave={(e) => {
                  if (summary.githubOwner && events) {
                    e.currentTarget.style.transform = 'scale(1)';
                    e.currentTarget.style.borderColor = theme.colors.border;
                  }
                }}
              >
                {avatarLoaded && summary.githubOwner ? (
                  <img
                    src={`https://github.com/${summary.githubOwner}.png?size=80`}
                    alt={summary.githubOwner}
                    style={{
                      width: '100%',
                      height: '100%',
                      objectFit: 'cover',
                    }}
                    onError={() => setAvatarLoaded(false)}
                  />
                ) : (
                  <User size={28} color={theme.colors.textMuted} />
                )}
              </div>

              {/* Name and time */}
              <div style={{ flex: 1, minWidth: 0 }}>
                <h4
                  onClick={(e) => {
                    e.stopPropagation();
                    handleOpenProfile();
                  }}
                  style={{
                    margin: 0,
                    fontFamily: theme.fonts?.heading ?? theme.fonts?.body,
                    fontSize: theme.fontSizes[3],
                    fontWeight: theme.fontWeights.semibold,
                    lineHeight: '28px',
                    color: theme.colors.text,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                    cursor:
                      (entry ||
                        (summary.githubOwner && summary.githubRepoName)) &&
                      events
                        ? 'pointer'
                        : 'default',
                    transition: 'color 0.15s ease',
                  }}
                  onMouseEnter={(e) => {
                    if (
                      (entry ||
                        (summary.githubOwner && summary.githubRepoName)) &&
                      events
                    ) {
                      e.currentTarget.style.color = theme.colors.primary;
                    }
                  }}
                  onMouseLeave={(e) => {
                    if (
                      (entry ||
                        (summary.githubOwner && summary.githubRepoName)) &&
                      events
                    ) {
                      e.currentTarget.style.color = theme.colors.text;
                    }
                  }}
                >
                  {summary.repoName}
                </h4>
                <span
                  style={{
                    display: 'block',
                    fontSize: theme.fontSizes[1],
                    fontFamily: theme.fonts.monospace,
                    lineHeight: '28px',
                    color: theme.colors.textMuted,
                  }}
                >
                  {formatRelativeTime(displayedTime)}
                </span>
              </div>
            </div>
          )}

          {/* Commit avatars - stacked left-aligned with overflow chip */}
          {summary.commits.length > 1 &&
            (() => {
              const MAX_VISIBLE = 8;
              const OVERLAP = 14;
              const visibleCommits = summary.commits.slice(0, MAX_VISIBLE);
              const overflow = summary.commits.length - visibleCommits.length;
              const activeIndex = selectedCommitIndex;

              return (
                <div
                  style={{
                    position: 'relative',
                    display: 'flex',
                    alignItems: 'center',
                    marginBottom: spacing.md,
                    paddingLeft: 8,
                    height: 44,
                  }}
                >
                  {/* Connecting line — peeks out to the left and runs behind the first avatar */}
                  <div
                    style={{
                      position: 'absolute',
                      left: -spacing.md,
                      width: spacing.md + 8 + 20,
                      top: '50%',
                      height: 1,
                      backgroundColor: theme.colors.primary,
                      transform: 'translateY(-50%)',
                      zIndex: 0,
                    }}
                  />
                  {visibleCommits.map((commit, index) => {
                    const isDisplayed = index === activeIndex;
                    return (
                      <div
                        key={commit.hash}
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedCommitIndex(index);
                        }}
                        style={{
                          marginLeft: index === 0 ? 0 : -OVERLAP,
                          position: 'relative',
                          zIndex: isDisplayed
                            ? 100
                            : visibleCommits.length - index,
                          cursor: 'pointer',
                          display: 'flex',
                        }}
                      >
                        {commit.authorAvatarUrl ? (
                          <img
                            src={commit.authorAvatarUrl}
                            alt={commit.author}
                            style={{
                              width: 36,
                              height: 36,
                              borderRadius: '50%',
                              border: isDisplayed
                                ? `2px solid ${theme.colors.primary}`
                                : `2px solid ${theme.colors.surface}`,
                              objectFit: 'cover',
                              transition: 'border-color 0.15s ease',
                              boxSizing: 'content-box',
                              display: 'block',
                            }}
                          />
                        ) : commit.authorEmail ? (
                          <div
                            style={{
                              width: 36,
                              height: 36,
                              borderRadius: '50%',
                              border: isDisplayed
                                ? `2px solid ${theme.colors.primary}`
                                : `2px solid ${theme.colors.surface}`,
                              backgroundColor: theme.colors.textMuted,
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              fontSize: theme.fontSizes[0],
                              fontWeight: theme.fontWeights.semibold,
                              color: theme.colors.background,
                              transition: 'border-color 0.15s ease',
                              boxSizing: 'content-box',
                            }}
                          >
                            {commit.author.charAt(0).toUpperCase()}
                          </div>
                        ) : (
                          <div
                            style={{
                              width: 36,
                              height: 36,
                              borderRadius: '50%',
                              backgroundColor: isDisplayed
                                ? theme.colors.primary
                                : theme.colors.textMuted,
                              border: `2px solid ${theme.colors.surface}`,
                              transition: 'background-color 0.15s ease',
                            }}
                          />
                        )}
                      </div>
                    );
                  })}
                  {overflow > 0 && (
                    <div
                      style={{
                        marginLeft: -OVERLAP,
                        position: 'relative',
                        zIndex: 0,
                        width: 36,
                        height: 36,
                        borderRadius: '50%',
                        border: `2px solid ${theme.colors.surface}`,
                        backgroundColor: theme.colors.background,
                        color: theme.colors.textMuted,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: theme.fontSizes[0],
                        fontWeight: theme.fontWeights.semibold,
                        fontFamily: theme.fonts.monospace,
                        boxSizing: 'content-box',
                      }}
                    >
                      +{overflow}
                    </div>
                  )}
                </div>
              );
            })()}

          {/* Single-commit: author avatar stacked under repo avatar, name + files to the right */}
          {summary.commits.length === 1 && summary.commits[0] ? (
            (() => {
              const soleCommit = summary.commits[0];
              const soleStats = commitStats.get(soleCommit.hash);
              const soleAdditions = soleStats?.additions ?? 0;
              const soleDeletions = soleStats?.deletions ?? 0;
              const soleTotal = soleAdditions + soleDeletions;
              const soleBudget = diffBarWidthPct(soleTotal);
              const soleAddedWidth =
                soleTotal > 0 ? (soleAdditions / soleTotal) * soleBudget : 0;
              const soleRemovedWidth =
                soleTotal > 0 ? (soleDeletions / soleTotal) * soleBudget : 0;
              return (
                <>
                  <div
                    style={{
                      display: 'flex',
                      gap: spacing.sm,
                      alignItems: 'flex-start',
                      marginBottom: spacing.sm,
                    }}
                  >
                    <div
                      style={{
                        width: 56,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                        position: 'relative',
                      }}
                    >
                      {/* Connector line to the left of the author avatar */}
                      <div
                        style={{
                          position: 'absolute',
                          left: -spacing.md,
                          right: '50%',
                          top: '50%',
                          height: 1,
                          backgroundColor: theme.colors.primary,
                          transform: 'translateY(-50%)',
                          zIndex: 0,
                        }}
                      />
                      <div style={{ position: 'relative', zIndex: 1 }}>
                        {soleCommit.authorAvatarUrl ? (
                          <img
                            src={soleCommit.authorAvatarUrl}
                            alt={soleCommit.author}
                            style={{
                              width: 36,
                              height: 36,
                              borderRadius: '50%',
                              border: `2px solid ${theme.colors.primary}`,
                              objectFit: 'cover',
                              boxSizing: 'content-box',
                              display: 'block',
                            }}
                          />
                        ) : soleCommit.authorEmail ? (
                          <div
                            style={{
                              width: 36,
                              height: 36,
                              borderRadius: '50%',
                              border: `2px solid ${theme.colors.primary}`,
                              backgroundColor: theme.colors.textMuted,
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              fontSize: theme.fontSizes[0],
                              fontWeight: theme.fontWeights.semibold,
                              color: theme.colors.background,
                              boxSizing: 'content-box',
                            }}
                          >
                            {soleCommit.author.charAt(0).toUpperCase()}
                          </div>
                        ) : (
                          <div
                            style={{
                              width: 36,
                              height: 36,
                              borderRadius: '50%',
                              backgroundColor: theme.colors.primary,
                              border: `2px solid ${theme.colors.surface}`,
                            }}
                          />
                        )}
                      </div>
                    </div>
                    <div
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: spacing.xs,
                        flex: 1,
                        minWidth: 0,
                      }}
                    >
                      <button
                        onClick={() => {
                          if (events) {
                            events.emit({
                              type: 'user:profile-selected',
                              source: 'repo-activity-card',
                              timestamp: Date.now(),
                              payload: {
                                username: soleCommit.author,
                                email: soleCommit.authorEmail,
                              },
                            });
                          }
                        }}
                        style={{
                          fontFamily: theme.fonts?.body,
                          fontSize: theme.fontSizes[2],
                          color: theme.colors.text,
                          fontWeight: theme.fontWeights.medium,
                          background: 'none',
                          border: 'none',
                          padding: 0,
                          textAlign: 'left',
                          cursor: 'pointer',
                        }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.color = theme.colors.primary;
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.color = theme.colors.text;
                        }}
                      >
                        {soleCommit.author}
                      </button>
                      {(() => {
                        const stats = commitStats.get(soleCommit.hash);
                        if (!stats || stats.filesChanged === 0) return null;
                        return (
                          <div
                            style={{
                              fontSize: theme.fontSizes[1],
                              fontFamily: theme.fonts.monospace,
                              color: theme.colors.textMuted,
                            }}
                          >
                            {stats.filesChanged} file
                            {stats.filesChanged !== 1 ? 's' : ''}
                          </div>
                        );
                      })()}
                    </div>
                  </div>
                  {soleStats &&
                    (soleStats.additions > 0 || soleStats.deletions > 0) && (
                      <div
                        style={{
                          display: 'flex',
                          flexDirection: 'column',
                          gap: spacing.xs,
                          marginBottom: spacing.sm,
                        }}
                      >
                        {soleStats.additions > 0 && (
                          <div
                            style={{
                              height: 24,
                              width: `${soleAddedWidth}%`,
                              minWidth: 50,
                              backgroundColor: DIFF_ADD_COLOR,
                              borderRadius: 3,
                              display: 'flex',
                              alignItems: 'center',
                              paddingLeft: spacing.sm,
                            }}
                          >
                            <span
                              style={{
                                fontSize: theme.fontSizes[1],
                                color: '#fff',
                                fontWeight: theme.fontWeights.semibold,
                                fontFamily: theme.fonts.monospace,
                                fontVariantNumeric: 'tabular-nums',
                              }}
                            >
                              <span
                                style={{
                                  display: 'inline-block',
                                  width: 10,
                                  textAlign: 'center',
                                }}
                              >
                                +
                              </span>
                              {soleStats.additions}
                            </span>
                          </div>
                        )}
                        {soleStats.deletions > 0 && (
                          <div
                            style={{
                              height: 24,
                              width: `${soleRemovedWidth}%`,
                              minWidth: 50,
                              backgroundColor: DIFF_REMOVE_COLOR,
                              borderRadius: 3,
                              display: 'flex',
                              alignItems: 'center',
                              paddingLeft: spacing.sm,
                            }}
                          >
                            <span
                              style={{
                                fontSize: theme.fontSizes[1],
                                color: '#fff',
                                fontWeight: theme.fontWeights.semibold,
                                fontFamily: theme.fonts.monospace,
                                fontVariantNumeric: 'tabular-nums',
                              }}
                            >
                              <span
                                style={{
                                  display: 'inline-block',
                                  width: 10,
                                  textAlign: 'center',
                                }}
                              >
                                −
                              </span>
                              {soleStats.deletions}
                            </span>
                          </div>
                        )}
                      </div>
                    )}
                </>
              );
            })()
          ) : (
            /* Author + per-commit stats OR aggregate stats */
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: spacing.xs,
                marginBottom: spacing.xs,
              }}
            >
              {displayedCommit
                ? (() => {
                    const stats = commitStats.get(displayedCommit.hash);
                    const additions = stats?.additions ?? 0;
                    const deletions = stats?.deletions ?? 0;
                    const filesChanged = stats?.filesChanged ?? 0;
                    const totalLines = additions + deletions;
                    const budget = diffBarWidthPct(totalLines);
                    const addedWidth =
                      totalLines > 0 ? (additions / totalLines) * budget : 0;
                    const removedWidth =
                      totalLines > 0 ? (deletions / totalLines) * budget : 0;
                    return (
                      <>
                        {/* Clickable author name + file count */}
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: spacing.sm,
                          }}
                        >
                          <button
                            onClick={() => {
                              if (events) {
                                events.emit({
                                  type: 'user:profile-selected',
                                  source: 'repo-activity-card',
                                  timestamp: Date.now(),
                                  payload: {
                                    username: displayedCommit.author,
                                    email: displayedCommit.authorEmail,
                                  },
                                });
                              }
                            }}
                            style={{
                              fontFamily: theme.fonts?.body,
                              fontSize: theme.fontSizes[2],
                              color: theme.colors.text,
                              fontWeight: theme.fontWeights.medium,
                              background: 'none',
                              border: 'none',
                              padding: 0,
                              cursor: 'pointer',
                              textAlign: 'left',
                            }}
                            onMouseEnter={(e) => {
                              e.currentTarget.style.color =
                                theme.colors.primary;
                            }}
                            onMouseLeave={(e) => {
                              e.currentTarget.style.color = theme.colors.text;
                            }}
                          >
                            {displayedCommit.author}
                          </button>
                          {filesChanged > 0 && (
                            <span
                              style={{
                                fontSize: theme.fontSizes[1],
                                fontFamily: theme.fonts.monospace,
                                color: theme.colors.textMuted,
                              }}
                            >
                              {filesChanged} file{filesChanged !== 1 ? 's' : ''}
                            </span>
                          )}
                        </div>
                        {/* Visual diff bars */}
                        {(additions > 0 || deletions > 0) && (
                          <div
                            style={{
                              display: 'flex',
                              flexDirection: 'column',
                              gap: spacing.xs,
                            }}
                          >
                            {additions > 0 && (
                              <div
                                style={{
                                  height: 24,
                                  width: `${addedWidth}%`,
                                  minWidth: 50,
                                  backgroundColor: DIFF_ADD_COLOR,
                                  borderRadius: 3,
                                  display: 'flex',
                                  alignItems: 'center',
                                  paddingLeft: spacing.sm,
                                }}
                              >
                                <span
                                  style={{
                                    fontSize: theme.fontSizes[1],
                                    color: '#fff',
                                    fontWeight: theme.fontWeights.semibold,
                                    fontFamily: theme.fonts.monospace,
                                    fontVariantNumeric: 'tabular-nums',
                                  }}
                                >
                                  <span
                                    style={{
                                      display: 'inline-block',
                                      width: 10,
                                      textAlign: 'center',
                                    }}
                                  >
                                    +
                                  </span>
                                  {additions}
                                </span>
                              </div>
                            )}
                            {deletions > 0 && (
                              <div
                                style={{
                                  height: 24,
                                  width: `${removedWidth}%`,
                                  minWidth: 50,
                                  backgroundColor: DIFF_REMOVE_COLOR,
                                  borderRadius: 3,
                                  display: 'flex',
                                  alignItems: 'center',
                                  paddingLeft: spacing.sm,
                                }}
                              >
                                <span
                                  style={{
                                    fontSize: theme.fontSizes[1],
                                    color: '#fff',
                                    fontWeight: theme.fontWeights.semibold,
                                    fontFamily: theme.fonts.monospace,
                                    fontVariantNumeric: 'tabular-nums',
                                  }}
                                >
                                  <span
                                    style={{
                                      display: 'inline-block',
                                      width: 10,
                                      textAlign: 'center',
                                    }}
                                  >
                                    −
                                  </span>
                                  {deletions}
                                </span>
                              </div>
                            )}
                          </div>
                        )}
                      </>
                    );
                  })()
                : /* Aggregate stats when no commit selected */
                  (() => {
                    let totalAdditions = 0;
                    let totalDeletions = 0;
                    const allFiles = new Set<string>();
                    commitStats.forEach((stats) => {
                      totalAdditions += stats.additions;
                      totalDeletions += stats.deletions;
                    });
                    commitFiles.forEach((files) => {
                      files.forEach((f) => allFiles.add(f.filename));
                    });
                    const totalFiles = allFiles.size;
                    if (
                      totalAdditions === 0 &&
                      totalDeletions === 0 &&
                      totalFiles === 0
                    )
                      return null;
                    const totalLines = totalAdditions + totalDeletions;
                    const budget = diffBarWidthPct(totalLines);
                    const addedWidth =
                      totalLines > 0
                        ? (totalAdditions / totalLines) * budget
                        : 0;
                    const removedWidth =
                      totalLines > 0
                        ? (totalDeletions / totalLines) * budget
                        : 0;
                    return (
                      <div
                        style={{
                          display: 'flex',
                          flexDirection: 'column',
                          gap: spacing.xs,
                          flex: 1,
                        }}
                      >
                        {/* Files changed */}
                        {totalFiles > 0 && (
                          <div
                            style={{
                              fontSize: theme.fontSizes[1],
                              fontFamily: theme.fonts.monospace,
                              color: theme.colors.textMuted,
                              marginBottom: spacing.xs,
                            }}
                          >
                            {totalFiles} file{totalFiles !== 1 ? 's' : ''}{' '}
                            changed
                          </div>
                        )}
                        {/* Visual bars with numbers inside */}
                        <div
                          style={{
                            display: 'flex',
                            flexDirection: 'column',
                            gap: spacing.xs,
                          }}
                        >
                          {totalAdditions > 0 && (
                            <div
                              style={{
                                height: 24,
                                width: `${addedWidth}%`,
                                minWidth: 50,
                                backgroundColor: DIFF_ADD_COLOR,
                                borderRadius: 3,
                                display: 'flex',
                                alignItems: 'center',
                                paddingLeft: spacing.sm,
                              }}
                            >
                              <span
                                style={{
                                  fontSize: theme.fontSizes[1],
                                  color: '#fff',
                                  fontWeight: theme.fontWeights.semibold,
                                  fontFamily: theme.fonts.monospace,
                                  fontVariantNumeric: 'tabular-nums',
                                }}
                              >
                                <span
                                  style={{
                                    display: 'inline-block',
                                    width: 10,
                                    textAlign: 'center',
                                  }}
                                >
                                  +
                                </span>
                                {totalAdditions}
                              </span>
                            </div>
                          )}
                          {totalDeletions > 0 && (
                            <div
                              style={{
                                height: 24,
                                width: `${removedWidth}%`,
                                minWidth: 50,
                                backgroundColor: DIFF_REMOVE_COLOR,
                                borderRadius: 3,
                                display: 'flex',
                                alignItems: 'center',
                                paddingLeft: spacing.sm,
                              }}
                            >
                              <span
                                style={{
                                  fontSize: theme.fontSizes[1],
                                  color: '#fff',
                                  fontWeight: theme.fontWeights.semibold,
                                  fontFamily: theme.fonts.monospace,
                                  fontVariantNumeric: 'tabular-nums',
                                }}
                              >
                                <span
                                  style={{
                                    display: 'inline-block',
                                    width: 10,
                                    textAlign: 'center',
                                  }}
                                >
                                  −
                                </span>
                                {totalDeletions}
                              </span>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })()}
            </div>
          )}

          {/* Commit message */}
          <div
            style={{
              fontSize: theme.fontSizes[2],
              fontFamily: theme.fonts.monospace,
              color: theme.colors.text,
              marginBottom: spacing.sm,
              paddingLeft: spacing.sm,
              minHeight: '1.5em',
            }}
          >
            {displayedMessage}
          </div>
        </div>
      </div>

      {/* Expanded commits list */}
      <div
        style={{
          borderTop: isExpanded ? `1px solid ${theme.colors.border}` : 'none',
          backgroundColor: theme.colors.background,
          maxHeight: isExpanded ? 250 : 0,
          overflow: 'hidden',
          transition: 'max-height 0.25s ease-in-out',
        }}
      >
        <div
          style={{
            padding: spacing.md,
            opacity: isExpanded ? 1 : 0,
            transition: 'opacity 0.2s ease-in-out',
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 0 }}>
            {summary.commits.map((commit, index) => {
              const stats = commitStats.get(commit.hash);
              const isSelected = selectedCommitIndex === index;
              return (
                <div
                  key={commit.hash}
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedCommitIndex(index);
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: spacing.sm,
                    padding: spacing.sm,
                    borderRadius: 6,
                    backgroundColor: isSelected
                      ? `${theme.colors.primary}15`
                      : 'transparent',
                    border: isSelected
                      ? `1px solid ${theme.colors.primary}`
                      : `1px solid transparent`,
                    cursor: 'pointer',
                    transition: 'all 0.15s ease',
                  }}
                >
                  {/* Author avatar */}
                  {commit.authorAvatarUrl ? (
                    <img
                      src={commit.authorAvatarUrl}
                      alt={commit.author}
                      style={{
                        width: 24,
                        height: 24,
                        borderRadius: '50%',
                        objectFit: 'cover',
                        flexShrink: 0,
                        display: 'block',
                      }}
                    />
                  ) : commit.authorEmail ? (
                    <div
                      style={{
                        width: 24,
                        height: 24,
                        borderRadius: '50%',
                        backgroundColor: theme.colors.textMuted,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: theme.fontSizes[0],
                        fontWeight: theme.fontWeights.semibold,
                        color: theme.colors.background,
                        flexShrink: 0,
                      }}
                    >
                      {commit.author.charAt(0).toUpperCase()}
                    </div>
                  ) : (
                    <div
                      style={{
                        width: 24,
                        height: 24,
                        borderRadius: '50%',
                        backgroundColor: theme.colors.textMuted,
                        flexShrink: 0,
                      }}
                    />
                  )}
                  {/* Message */}
                  <div
                    style={{
                      flex: 1,
                      minWidth: 0,
                      fontSize: theme.fontSizes[2],
                      fontFamily: theme.fonts.monospace,
                      color: theme.colors.text,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {commit.message}
                  </div>
                  {/* Line counts */}
                  {stats && (
                    <div
                      style={{
                        fontSize: theme.fontSizes[1],
                        fontFamily: theme.fonts.monospace,
                        display: 'flex',
                        gap: spacing.xs,
                        flexShrink: 0,
                      }}
                    >
                      {stats.additions > 0 && (
                        <span style={{ color: DIFF_ADD_COLOR }}>
                          +{stats.additions}
                        </span>
                      )}
                      {stats.deletions > 0 && (
                        <span style={{ color: DIFF_REMOVE_COLOR }}>
                          -{stats.deletions}
                        </span>
                      )}
                    </div>
                  )}
                  {/* Per-commit Review button */}
                  {events && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        events.emit({
                          type: 'commit:review-selected',
                          source: 'repo-activity-card',
                          timestamp: Date.now(),
                          payload: {
                            repoPath: summary.repoPath,
                            repoName: summary.repoName,
                            githubOwner: summary.githubOwner,
                            githubRepoName: summary.githubRepoName,
                            commit,
                          },
                        });
                      }}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: spacing.xs,
                        padding: `2px ${spacing.xs}px`,
                        fontSize: theme.fontSizes[0],
                        color: theme.colors.primary,
                        backgroundColor: 'transparent',
                        border: `1px solid ${theme.colors.primary}`,
                        borderRadius: 4,
                        cursor: 'pointer',
                        transition: 'all 0.15s ease',
                        flexShrink: 0,
                      }}
                    >
                      <FileCode size={10} />
                      <span>Review</span>
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};

export default RepoActivityCard;
