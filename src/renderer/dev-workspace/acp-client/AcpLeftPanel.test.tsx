import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider, slateNeonTheme } from '@principal-ade/industry-theme';
import { AcpLeftPanel, type AcpLeftPanelSession } from './AcpLeftPanel';

const sessions: AcpLeftPanelSession[] = [
  {
    id: 'session-1',
    title: 'Trace sidebar focus',
    directory: '/work/electron-app',
    agent: 'opencode',
    sessionId: 'ses_focus',
    repository: { owner: 'principal-ade', name: 'electron-app' },
    updatedAt: '2026-01-01T12:00:00.000Z',
    activity: 'working',
  },
  {
    id: 'session-2',
    title: 'Review ACP artifacts',
    directory: '/work/electron-app',
    agent: 'claude',
    repository: { owner: 'principal-ade', name: 'electron-app' },
    updatedAt: '2026-01-01T11:00:00.000Z',
    activity: 'waiting',
  },
  {
    id: 'session-3',
    title: 'Protocol spike',
    directory: '/work/scratch/acp-spike',
    agent: 'codex',
    updatedAt: '2026-01-01T10:00:00.000Z',
    activity: 'error',
  },
];

function renderPanel(
  overrides: Partial<React.ComponentProps<typeof AcpLeftPanel>> = {},
) {
  const onSelectSession = jest.fn();
  const onNewSessionInProject = jest.fn();
  render(
    <ThemeProvider theme={slateNeonTheme}>
      <AcpLeftPanel
        sessions={sessions}
        activeSessionId="session-1"
        onSelectSession={onSelectSession}
        onNewSessionInProject={onNewSessionInProject}
        {...overrides}
      />
    </ThemeProvider>,
  );
  return { onSelectSession, onNewSessionInProject };
}

test('groups sessions by repository and directory and selects a row', () => {
  const { onSelectSession } = renderPanel();

  expect(
    screen.getByRole('region', { name: 'principal-ade/electron-app' }),
  ).toBeTruthy();
  expect(
    screen.getByRole('region', { name: '/work/scratch/acp-spike' }),
  ).toBeTruthy();
  expect(
    screen
      .getByRole('button', { name: /Trace sidebar focus/ })
      .getAttribute('aria-current'),
  ).toBe('true');
  expect(screen.getByLabelText('Needs attention')).toBeTruthy();
  expect(screen.queryByText('Working')).toBeNull();
  expect(screen.queryByText('Needs attention')).toBeNull();
  const workingLogo = screen
    .getByRole('button', { name: /Trace sidebar focus/ })
    .querySelector('[data-agent-icon="opencode"]');
  const waitingLogo = screen
    .getByRole('button', { name: /Review ACP artifacts/ })
    .querySelector('[data-agent-icon="claude"]');
  expect(workingLogo?.querySelectorAll('path')[1]?.getAttribute('fill')).toBe(
    slateNeonTheme.colors.info,
  );
  expect(waitingLogo?.getAttribute('fill')).toBe(slateNeonTheme.colors.warning);
  const errorLogo = screen
    .getByRole('button', { name: /Protocol spike/ })
    .querySelector('[data-agent-icon="codex"]');
  expect(errorLogo).toBeTruthy();
  expect(
    screen.getByRole('button', {
      name: /Protocol spike, Codex CLI session, Error/,
    }),
  ).toBeTruthy();
  expect(
    screen
      .getByRole('button', { name: /Trace sidebar focus/ })
      .hasAttribute('title'),
  ).toBe(false);
  expect(
    screen.getByRole('button', { name: /electron-app/ }).hasAttribute('title'),
  ).toBe(false);

  fireEvent.click(screen.getByRole('button', { name: /Review ACP artifacts/ }));
  expect(onSelectSession).toHaveBeenCalledWith('session-2');
});

test('filters across session metadata and expands matching collapsed groups', () => {
  renderPanel({ defaultCollapsedProjects: ['principal-ade/electron-app'] });

  expect(
    screen.queryByRole('button', { name: /Trace sidebar focus/ }),
  ).toBeNull();
  fireEvent.change(
    screen.getByRole('textbox', { name: 'Filter ACP sessions' }),
    {
      target: { value: 'ses_focus' },
    },
  );

  expect(
    screen.getByRole('button', { name: /Trace sidebar focus/ }),
  ).toBeTruthy();
  expect(screen.queryByRole('button', { name: /Protocol spike/ })).toBeNull();
});

test('collapses a project and exposes its new-session action on hover', () => {
  const { onNewSessionInProject } = renderPanel();
  const projectButton = screen.getByRole('button', { name: /electron-app/ });

  fireEvent.click(projectButton);
  expect(projectButton.getAttribute('aria-expanded')).toBe('false');
  expect(
    screen.queryByRole('button', { name: /Trace sidebar focus/ }),
  ).toBeNull();

  const projectContainer = projectButton.parentElement;
  if (!projectContainer) throw new Error('Project header container is missing');
  fireEvent.mouseEnter(projectContainer);
  fireEvent.click(
    screen.getByRole('button', { name: 'New ACP session in electron-app' }),
  );
  expect(onNewSessionInProject).toHaveBeenCalledWith(
    'principal-ade/electron-app',
  );
});

test('shows an open PR beneath the title and hides merged or closed PRs', () => {
  const pullRequest = {
    owner: 'principal-ade',
    repo: 'electron-app',
    url: 'https://github.com/principal-ade/electron-app/pull/42',
  };
  renderPanel({
    sessions: [
      {
        ...sessions[0],
        pullRequest: { ...pullRequest, number: 42, state: 'open' },
      },
      {
        ...sessions[1],
        pullRequest: { ...pullRequest, number: 43, state: 'merged' },
      },
      {
        ...sessions[2],
        pullRequest: { ...pullRequest, number: 44, state: 'closed' },
      },
    ],
  });

  const openRow = screen.getByRole('button', { name: /Trace sidebar focus/ });
  expect(openRow.textContent).toContain('Trace sidebar focus');
  expect(openRow.textContent).toContain('#42');
  expect(openRow.textContent).toContain('Open');
  expect(screen.queryByText('#43')).toBeNull();
  expect(screen.queryByText('#44')).toBeNull();
});
