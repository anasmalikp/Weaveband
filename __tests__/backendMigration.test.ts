import { NativeModules } from 'react-native';
import {
  DEFAULT_BACKEND_URL,
  loadAccountState,
  wellnessStorageOwner,
} from '../cloudSync';

const oldUrl = 'https://weaveband-backend-997cf.containers.snapdeploy.app';
const account = {
  token: 'test-session',
  user: { id: 'user1', email: 'test@example.com' },
};
beforeEach(() => {
  NativeModules.Band = {
    getAccountState: jest.fn(),
    setAccountState: jest.fn(async () => {}),
  };
});
test('saved production accounts move to Render and persist the new address', async () => {
  NativeModules.Band.getAccountState.mockResolvedValue(
    JSON.stringify({ ...account, backendUrl: `${oldUrl}/` }),
  );
  expect(await loadAccountState()).toEqual({
    ...account,
    backendUrl: DEFAULT_BACKEND_URL,
  });
  expect(
    JSON.parse(NativeModules.Band.setAccountState.mock.calls[0][0]).backendUrl,
  ).toBe('https://weaveband-backend.onrender.com');
});
test('custom development backends remain isolated and are not migrated', async () => {
  NativeModules.Band.getAccountState.mockResolvedValue(
    JSON.stringify({ ...account, backendUrl: 'http://localhost:4000' }),
  );
  expect((await loadAccountState())?.backendUrl).toBe('http://localhost:4000');
  expect(NativeModules.Band.setAccountState).not.toHaveBeenCalled();
  expect(wellnessStorageOwner('http://localhost:4000', 'user1')).not.toBe(
    wellnessStorageOwner(DEFAULT_BACKEND_URL, 'user1'),
  );
});
test('the hosting move retains the pending upload namespace and account separation', () => {
  expect(wellnessStorageOwner(DEFAULT_BACKEND_URL, 'user1')).toBe(
    `${oldUrl}|user1`,
  );
  expect(wellnessStorageOwner(`${oldUrl}/`, 'user1')).toBe(
    wellnessStorageOwner(DEFAULT_BACKEND_URL, 'user1'),
  );
  expect(wellnessStorageOwner(DEFAULT_BACKEND_URL, 'user2')).not.toBe(
    wellnessStorageOwner(DEFAULT_BACKEND_URL, 'user1'),
  );
});
