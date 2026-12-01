/**
 * The strip above a read-only shared model or sketch: who may read it, who
 * shared it and when it expires.
 */

import React from 'react';
import { useTheme } from '@principal-ade/industry-theme';
import { Lock } from 'lucide-react';
import { sharedTopicExpiryLabel } from '../utils/sharedExpiryLabel';

export interface SharedShareStripProps {
  org: string | null;
  orgName: string | null;
  publishedBy: string | null;
  publishedByName: string | null;
  expiresAt: string | null;
}

export const SharedShareStrip: React.FC<SharedShareStripProps> = ({
  org,
  orgName,
  publishedBy,
  publishedByName,
  expiresAt,
}) => {
  const { theme } = useTheme();
  const orgLabel = orgName ?? org;
  return (
    <div
      style={{
        flexShrink: 0,
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: '4px 12px',
        padding: '6px 12px',
        borderBottom: `1px solid ${theme.colors.border}`,
        fontFamily: theme.fonts.body,
        fontSize: theme.fontSizes[1],
        color: theme.colors.textSecondary,
      }}
    >
      <span
        title={
          org
            ? `Only members of the ${orgLabel} GitHub organization (${org}) can read this`
            : 'Anyone with the link can read this'
        }
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 4,
          padding: '1px 8px',
          border: `1px solid ${theme.colors.border}`,
          borderRadius: 999,
        }}
      >
        {org ? <Lock size={11} /> : null}
        {org ? `Private to ${orgLabel}` : 'Public'}
      </span>
      <span>Read-only</span>
      {publishedBy ? (
        <span>Shared by {publishedByName ?? `@${publishedBy}`}</span>
      ) : null}
      <span>{sharedTopicExpiryLabel(expiresAt)}</span>
    </div>
  );
};
