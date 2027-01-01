import { syncBiometricBatch } from '../cloudSync';
import { deviceManifest } from '../wellnessProtocol';
import { emptyHealthCache } from '../healthSync';

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
});
const batch = {
  version: 1 as const,
  deviceCapabilities: deviceManifest(emptyHealthCache('band')),
};

test('structured server validation errors expose the reason without copying input records', async () => {
  globalThis.fetch = jest.fn(async () => ({
    ok: false,
    status: 422,
    text: async () =>
      JSON.stringify({
        detail: [
          {
            msg: 'Invalid temperature unit.',
            input: { privateReading: 'never include this' },
          },
        ],
      }),
  })) as unknown as typeof fetch;
  await expect(
    syncBiometricBatch('https://example.test', 'test-token', 'band', batch),
  ).rejects.toMatchObject({
    status: 422,
    message: 'Invalid temperature unit.',
  });
});

test('server message errors survive instead of becoming a generic status code', async () => {
  globalThis.fetch = jest.fn(async () => ({
    ok: false,
    status: 422,
    text: async () =>
      JSON.stringify({ message: 'Invalid sleep window or duration.' }),
  })) as unknown as typeof fetch;
  await expect(
    syncBiometricBatch('https://example.test', 'test-token', 'band', batch),
  ).rejects.toMatchObject({
    status: 422,
    message: 'Invalid sleep window or duration.',
  });
});
