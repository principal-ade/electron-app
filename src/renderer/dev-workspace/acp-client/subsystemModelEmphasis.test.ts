import {
  applyStepEmphasisCommand,
  createEmptyStepEmphasisDocument,
  parseStepEmphasisCommands,
  removeStepEmphasis,
  type EmphasisSourceMessage,
} from './subsystemModelEmphasis';

const commandMessage: EmphasisSourceMessage = {
  id: 'tool-1',
  role: 'tool',
  name: 'subsystem_model_emphasis',
  rawInput: {
    modelId: 'sg-model',
    trailId: 'tl-one',
    stepKey: 'abc123',
    guidance: 'Start here',
    provenance: {
      source: 'agent',
      author: 'opencode',
      at: '2026-11-22T12:00:00.000Z',
    },
  },
};

describe('subsystemModelEmphasis', () => {
  it('parses emphasis commands from tool call input and output', () => {
    const commands = parseStepEmphasisCommands([
      commandMessage,
      {
        id: 'tool-2',
        role: 'tool',
        name: 'subsystem_model_emphasis',
        rawOutput: JSON.stringify([
          { trailId: 'tl-two', stepKey: 'def456', guidance: 'Then here' },
        ]),
      },
      { id: 'tool-3', role: 'tool', name: 'grep', rawInput: {} },
    ]);

    expect(commands).toHaveLength(2);
    expect(commands[0]).toMatchObject({
      modelId: 'sg-model',
      trailId: 'tl-one',
      stepKey: 'abc123',
      guidance: 'Start here',
    });
    expect(commands[1]).toMatchObject({
      trailId: 'tl-two',
      stepKey: 'def456',
    });
  });

  it('applies and removes records by trail and step claim key', () => {
    const [command] = parseStepEmphasisCommands([commandMessage]);
    const withEmphasis = applyStepEmphasisCommand(
      createEmptyStepEmphasisDocument('sg-model'),
      command,
    );

    expect(withEmphasis.emphasis).toHaveLength(1);
    expect(withEmphasis.emphasis[0].provenance).toEqual({
      source: 'agent',
      author: 'opencode',
      at: '2026-11-22T12:00:00.000Z',
    });

    const removed = removeStepEmphasis(withEmphasis, 'tl-one', 'abc123');
    expect(removed.emphasis).toHaveLength(0);
  });

  it('keeps one record per trail and claim key when a command is repeated', () => {
    const [command] = parseStepEmphasisCommands([commandMessage]);
    const first = applyStepEmphasisCommand(
      createEmptyStepEmphasisDocument('sg-model'),
      command,
    );
    const updated = applyStepEmphasisCommand(first, {
      ...command,
      guidance: 'Updated guidance',
    });

    expect(updated.emphasis).toHaveLength(1);
    expect(updated.emphasis[0].guidance).toBe('Updated guidance');
  });
});
