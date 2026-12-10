import { NativeModules } from 'react-native';
import type { DeviceRecord } from './health';
import type { HeartPoint } from './heartHistory';
import type { SleepRecord } from './sleep';

export type UserProfile = {
  height?: number;
  weight?: number;
  age?: number;
  male?: boolean;
  steps?: number;
  sleep?: number;
};

export type CloudUser = {
  id: string;
  name: string;
  email: string;
  profile?: UserProfile;
};

export type AccountState = {
  backendUrl: string;
  token: string;
  user: CloudUser;
};

export type SyncedBandSummary = {
  bandAddress: string;
  bandName: string;
  lastSyncedAt: string;
  isPaired?: boolean;
  heartCount: number;
  sleepCount: number;
  workoutCount: number;
};

export type SyncedBandPayload = {
  bandAddress: string;
  bandName: string;
  lastSyncedAt?: string;
  isPaired?: boolean;
  activity?: { steps: number; distance: number; calories: number } | null;
  battery?: DeviceRecord | null;
  heartPoints?: HeartPoint[];
  sleepRecords?: SleepRecord[];
  workouts?: DeviceRecord[];
  readings?: Record<string, DeviceRecord>;
  settings?: DeviceRecord;
};

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export const DEFAULT_BACKEND_URL =
  'https://weaveband-backend-997cf.containers.snapdeploy.app';

export function normalizeBackendUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

async function requestJson<T>(
  baseUrl: string,
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
    token?: string;
    body?: unknown;
  } = {},
): Promise<T> {
  const cleanBase = normalizeBackendUrl(baseUrl);
  if (!cleanBase) throw new Error('Enter a backend server URL.');
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  const response = await fetch(`${cleanBase}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const text = await response.text();
  let data: Record<string, unknown> = {};
  try {
    data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    data = {};
  }
  if (!response.ok) {
    throw new ApiError(
      typeof data.error === 'string' && data.error
        ? data.error
        : `Server error (${response.status})`,
      response.status,
    );
  }
  return data as T;
}

export async function loginAccount(
  backendUrl: string,
  email: string,
  password: string,
): Promise<{ token: string; user: CloudUser }> {
  return requestJson(backendUrl, '/api/auth/login', {
    method: 'POST',
    body: { email, password },
  });
}

export async function registerAccount(
  backendUrl: string,
  name: string,
  email: string,
  password: string,
): Promise<{ token: string; user: CloudUser }> {
  return requestJson(backendUrl, '/api/auth/register', {
    method: 'POST',
    body: { name, email, password },
  });
}

export async function fetchAccountProfile(
  backendUrl: string,
  token: string,
): Promise<{ user: CloudUser }> {
  return requestJson(backendUrl, '/api/auth/me', { token });
}

export async function updateAccountProfile(
  backendUrl: string,
  token: string,
  profile: UserProfile,
): Promise<{ user: CloudUser }> {
  return requestJson(backendUrl, '/api/auth/profile', {
    method: 'PATCH',
    token,
    body: profile,
  });
}

export async function listSyncedBands(
  backendUrl: string,
  token: string,
): Promise<SyncedBandSummary[]> {
  const result = await requestJson<{ bands?: SyncedBandSummary[] }>(
    backendUrl,
    '/api/bands',
    { token },
  );
  return Array.isArray(result.bands) ? result.bands : [];
}

export async function fetchBandData(
  backendUrl: string,
  token: string,
  bandAddress: string,
): Promise<SyncedBandPayload> {
  return requestJson(
    backendUrl,
    `/api/bands/${encodeURIComponent(bandAddress)}/data`,
    { token },
  );
}

export async function syncBandData(
  backendUrl: string,
  token: string,
  bandAddress: string,
  payload: Omit<SyncedBandPayload, 'bandAddress'>,
): Promise<SyncedBandPayload> {
  return requestJson(
    backendUrl,
    `/api/bands/${encodeURIComponent(bandAddress)}/sync`,
    {
      method: 'POST',
      token,
      body: payload,
    },
  );
}

export async function adoptBandData(
  backendUrl: string,
  token: string,
  sourceBandAddress: string,
  targetBandAddress: string,
  targetBandName?: string,
): Promise<SyncedBandPayload> {
  return requestJson(backendUrl, '/api/bands/adopt', {
    method: 'POST',
    token,
    body: { sourceBandAddress, targetBandAddress, targetBandName },
  });
}

export async function unpairBand(
  backendUrl: string,
  token: string,
  bandAddress: string,
  purge = false,
): Promise<{ ok?: boolean; isPaired?: boolean; purged?: boolean }> {
  const query = purge ? '?purge=true' : '';
  return requestJson(
    backendUrl,
    `/api/bands/${encodeURIComponent(bandAddress)}${query}`,
    {
      method: 'DELETE',
      token,
    },
  );
}

export async function loadAccountState(): Promise<AccountState | undefined> {
  try {
    const raw = await NativeModules.Band?.getAccountState?.();
    if (typeof raw !== 'string' || !raw) return undefined;
    const parsed = JSON.parse(raw) as Partial<AccountState>;
    if (parsed.token && parsed.user?.email && parsed.backendUrl) {
      return parsed as AccountState;
    }
    return undefined;
  } catch {
    return undefined;
  }
}

export async function saveAccountState(state?: AccountState): Promise<void> {
  try {
    await NativeModules.Band?.setAccountState?.(
      state ? JSON.stringify(state) : '',
    );
  } catch {
    // Ignore when native storage is unavailable (e.g. Jest).
  }
}
