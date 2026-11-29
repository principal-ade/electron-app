import { GitClientFactory } from './gitClientFactory';

// Mock electron-cli-bridge and GitLens adapter
jest.mock('../electron-cli-bridge');
jest.mock('../quality-lenses/GitLensAdapter', () => ({ gitLensAdapter: {} }));

// Import mocked modules
import { electronCLI } from '../electron-cli-bridge';

describe('GitClientFactory', () => {
  const initialize = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();

    (electronCLI as any).initialize = initialize;
    (electronCLI as any).git = {};
    initialize.mockResolvedValue(undefined);
  });

  describe('getClient', () => {
    it('should initialize only once for multiple calls', async () => {
      const dir1 = '/test/directory1';
      const dir2 = '/test/directory2';

      // Clear the private gitExecutor to ensure we start fresh
      (GitClientFactory as any).gitExecutor = null;

      await GitClientFactory.getClient(dir1);
      await GitClientFactory.getClient(dir2);

      // Should only initialize once
      expect(initialize).toHaveBeenCalledTimes(1);
    });
  });
});
