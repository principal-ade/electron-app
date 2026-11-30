/**
 * The Local / Shared switch under a side panel's header: what is on this
 * computer versus what was shared with the user's GitHub organizations.
 */

import React from 'react';
import { useTheme } from '@principal-ade/industry-theme';

export type LocalSharedScope = 'local' | 'shared';

export const LocalSharedSwitch: React.FC<{
  scope: LocalSharedScope;
  onChange: (scope: LocalSharedScope) => void;
  /** Plural name of what the panel lists, e.g. "Topics". */
  label: string;
}> = ({ scope, onChange, label }) => {
  const { theme } = useTheme();
  const options: Array<[LocalSharedScope, string, string]> = [
    ['local', 'Local', `${label} on this computer`],
    ['shared', 'Shared', `${label} shared with your GitHub organizations`],
  ];
  return (
    <div
      role="tablist"
      aria-label={`Which ${label.toLowerCase()} to show`}
      style={{
        display: 'flex',
        flexShrink: 0,
        borderBottom: `1px solid ${theme.colors.border}`,
      }}
    >
      {options.map(([value, text, hint]) => {
        const selected = scope === value;
        return (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={selected}
            title={hint}
            onClick={() => onChange(value)}
            style={{
              flex: 1,
              height: 36,
              background: 'transparent',
              border: 'none',
              borderBottom: `2px solid ${
                selected ? theme.colors.primary : 'transparent'
              }`,
              color: selected ? theme.colors.text : theme.colors.textSecondary,
              fontFamily: theme.fonts.body,
              fontSize: theme.fontSizes[1],
              fontWeight: selected ? 600 : 400,
              cursor: 'pointer',
            }}
          >
            {text}
          </button>
        );
      })}
    </div>
  );
};
