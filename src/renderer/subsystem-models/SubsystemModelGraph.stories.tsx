import type { Meta, StoryObj } from '@storybook/react-webpack5';
import { ThemeProvider, slateNeonTheme } from '@principal-ade/industry-theme';
import { SubsystemModelGraph } from './SubsystemModelGraph';
import { acpStorySubsystemModel } from './__fixtures__/subsystemModelFixture';

const meta: Meta<typeof SubsystemModelGraph> = {
  title: 'Dev Workspace/Subsystem Model Graph',
  component: SubsystemModelGraph,
  parameters: { layout: 'fullscreen' },
  decorators: [
    (Story) => (
      <ThemeProvider theme={slateNeonTheme}>
        <div style={{ width: '100vw', height: '100vh' }}>
          <Story />
        </div>
      </ThemeProvider>
    ),
  ],
};

export default meta;
type Story = StoryObj<typeof SubsystemModelGraph>;

export const Default: Story = {
  args: {
    model: acpStorySubsystemModel,
  },
};

/** A persistent key keeps trail focus when the graph remounts. */
export const WithPersistentKey: Story = {
  args: {
    model: acpStorySubsystemModel,
    persistKey: 'storybook-subsystem-model-graph',
  },
};
