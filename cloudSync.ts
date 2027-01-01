import { NativeModules } from 'react-native';
import type { DeviceRecord } from './health';
import type { HeartPoint } from './heartHistory';
import type { SleepRecord } from './sleep';
import {
  streamNames,
  type BiometricBatch,
  type WellnessResponse,
} from './wellnessProtocol';
import type { DashboardResponse, RawSyncUploadPayload } from './valdusSync';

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

export type BackendWorkout = {
  startTime: string;
  endTime?: string;
  sportType: string;
  source: 'manual' | 'band_sport' | 'auto_detected';
  confirmed: boolean;
  strainScore?: number;
  durationSeconds?: number;
  distanceMeters?: number;
  calories?: number;
  steps?: number;
  avgHeartRateBpm?: number;
  maxHeartRateBpm?: number;
  heartRateSamples?: number[];
  route?: Array<{ latitude: number; longitude: number; minute?: number }>;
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

export const DEFAULT_BACKEND_URL = 'https://weaveband-backend.onrender.com';

const ORIGINAL_BACKEND_URL =
  'https://weaveband-backend-997cf.containers.snapdeploy.app';
// When moving production again, add the retired address here for saved accounts.
const PREVIOUS_BACKEND_URLS = [ORIGINAL_BACKEND_URL];

export function normalizeBackendUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

/** A hosting move must not orphan pending uploads. This scope is never a request URL. */
export function wellnessStorageOwner(url: string, userId: string): string {
  const base = normalizeBackendUrl(url);
  const scope =
    base === DEFAULT_BACKEND_URL || PREVIOUS_BACKEND_URLS.includes(base)
      ? ORIGINAL_BACKEND_URL
      : base;
  return `${scope}|${userId}`;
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
  const controller = new AbortController();
  const deadline = setTimeout(() => controller.abort(), 20000);
  let response: Response;
  let text: string;
  try {
    response = await fetch(`${cleanBase}${path}`, {
      method: options.method ?? 'GET',
      headers,
      signal: controller.signal,
      body:
        options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
    text = await response.text();
  } finally {
    clearTimeout(deadline);
  }
  let data: Record<string, unknown> = {};
  try {
    data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    data = {};
  }
  if (!response.ok) {
    const detail =
      typeof data.detail === 'string'
        ? data.detail
        : Array.isArray(data.detail)
        ? data.detail
            .slice(0, 3)
            .map(item =>
              item &&
              typeof item === 'object' &&
              'msg' in item &&
              typeof item.msg === 'string'
                ? item.msg
                : '',
            )
            .filter(Boolean)
            .join('; ')
        : '';
    throw new ApiError(
      typeof data.error === 'string' && data.error
        ? data.error
        : typeof data.message === 'string' && data.message
        ? data.message
        : detail
        ? detail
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
      body: {
        ...payload,
        heartPoints: payload.heartPoints?.filter(
          point =>
            Number.isFinite(point.bpm) && point.bpm > 0 && point.bpm <= 220,
        ),
        readings: payload.readings
          ? Object.fromEntries(
              Object.entries(payload.readings).map(([key, value]) => {
                const preview = { ...value };
                delete preview.rawAdc;
                return [key, preview];
              }),
            )
          : undefined,
      },
    },
  );
}

export async function syncBiometricBatch(
  url: string,
  token: string,
  deviceId: string,
  batch: BiometricBatch,
): Promise<{ ok: boolean; acknowledged: number }> {
  const response = await requestJson<{ ok: boolean; acknowledged: number }>(
    url,
    `/api/bands/${encodeURIComponent(deviceId)}/biometrics`,
    { method: 'POST', token, body: batch },
  );
  const expected = streamNames.reduce(
    (sum, key) => sum + (batch[key]?.length ?? 0),
    0,
  );
  if (response.ok !== true || response.acknowledged !== expected)
    throw new ApiError(
      'The server did not acknowledge the complete biometric batch.',
      502,
    );
  return response;
}
export async function syncRawBiometrics(
  url: string,
  token: string,
  deviceId: string,
  payload: RawSyncUploadPayload,
): Promise<{
  ok: boolean;
  acknowledged: number;
  deviceId: string;
  deviceModel: string;
  syncTimestamp: string;
}> {
  return requestJson(
    url,
    `/api/bands/${encodeURIComponent(deviceId)}/biometrics`,
    { method: 'POST', token, body: payload },
  );
}

export function fetchDashboard(
  url: string,
  token: string,
  deviceId: string,
  timeZone: string,
): Promise<DashboardResponse> {
  return requestJson(
    url,
    `/api/bands/${encodeURIComponent(
      deviceId,
    )}/wellness?timeZone=${encodeURIComponent(timeZone)}`,
    { token },
  );
}

export function fetchWellness(
  url: string,
  token: string,
  deviceId: string,
  timeZone: string,
): Promise<DashboardResponse | WellnessResponse> {
  return requestJson(
    url,
    `/api/bands/${encodeURIComponent(
      deviceId,
    )}/wellness?timeZone=${encodeURIComponent(timeZone)}`,
    { token },
  );
}
export async function fetchBandWorkouts(
  url: string,
  token: string,
  deviceId: string,
): Promise<BackendWorkout[]> {
  const res = await requestJson<{ workouts?: BackendWorkout[] }>(
    url,
    `/api/bands/${encodeURIComponent(deviceId)}/workouts`,
    { token },
  );
  return Array.isArray(res.workouts) ? res.workouts : [];
}
export async function saveManualWorkouts(
  url: string,
  token: string,
  deviceId: string,
  workouts: Partial<BackendWorkout>[],
): Promise<BackendWorkout[]> {
  const res = await requestJson<{ workouts?: BackendWorkout[] }>(
    url,
    `/api/bands/${encodeURIComponent(deviceId)}/workouts`,
    { method: 'POST', token, body: { workouts } },
  );
  return Array.isArray(res.workouts) ? res.workouts : [];
}
export async function updateBandWorkout(
  url: string,
  token: string,
  deviceId: string,
  startTime: string,
  patch: { sportType?: string; confirmed?: boolean },
): Promise<BackendWorkout> {
  const res = await requestJson<{ workout: BackendWorkout }>(
    url,
    `/api/bands/${encodeURIComponent(deviceId)}/workouts/${encodeURIComponent(
      startTime,
    )}`,
    { method: 'PATCH', token, body: patch },
  );
  return res.workout;
}
export function confirmCuffCalibration(
  url: string,
  token: string,
  deviceId: string,
): Promise<unknown> {
  return requestJson(
    url,
    `/api/bands/${encodeURIComponent(deviceId)}/bp-calibration`,
    {
      method: 'POST',
      token,
      body: {
        confirmedUpperArmCuff: true,
        completedAtUtc: new Date().toISOString(),
      },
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
      if (
        PREVIOUS_BACKEND_URLS.includes(normalizeBackendUrl(parsed.backendUrl))
      ) {
        parsed.backendUrl = DEFAULT_BACKEND_URL;
        await saveAccountState(parsed as AccountState);
      }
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
