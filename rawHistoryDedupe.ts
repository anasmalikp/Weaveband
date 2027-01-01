import type { GpsWorkoutPayload, RawSyncUploadPayload } from './valdusSync';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, item]) => [key, canonical(item)]),
    );
  return value;
}
export function fingerprint(value: unknown) {
  /* eslint-disable no-bitwise -- UTF-8 byte encoding uses disjoint bit fields. */
  const text = JSON.stringify(canonical(value));
  // JSON escapes lone surrogates. Encode codepoints directly so Hermes does
  // not need a global TextEncoder or a platform crypto/polyfill dependency.
  const bytes = new Uint8Array(text.length * 3);
  let length = 0;
  for (const character of text) {
    const point = character.codePointAt(0)!;
    if (point < 0x80) bytes[length++] = point;
    else if (point < 0x800) {
      bytes[length++] = 0xc0 | (point >> 6);
      bytes[length++] = 0x80 | (point & 63);
    } else if (point < 0x10000) {
      bytes[length++] = 0xe0 | (point >> 12);
      bytes[length++] = 0x80 | ((point >> 6) & 63);
      bytes[length++] = 0x80 | (point & 63);
    } else {
      bytes[length++] = 0xf0 | (point >> 18);
      bytes[length++] = 0x80 | ((point >> 12) & 63);
      bytes[length++] = 0x80 | ((point >> 6) & 63);
      bytes[length++] = 0x80 | (point & 63);
    }
  }
  return bytesToHex(sha256(bytes.subarray(0, length)));
  /* eslint-enable no-bitwise */
}
const scope = (p: RawSyncUploadPayload) =>
  `${p.deviceId.toUpperCase()}|${p.firmware ?? 'unknown'}|${p.deviceModel}|`;
const manifest = (p: RawSyncUploadPayload) =>
  fingerprint(p.deviceCapabilities ?? {});

/** Optional RAM optimization. Only server-acknowledged data can be omitted.
 * Eviction/restart causes safe idempotent replay, never loss of queued readings. */
export class AcknowledgedRawHistory {
  private manifests = new Map<string, string>();
  private workouts = new Map<string, string>();
  prepare(payload: RawSyncUploadPayload) {
    const key = scope(payload);
    const changed = (row: GpsWorkoutPayload) =>
      this.workouts.get(key + row.startTime) !== fingerprint(row);
    const next = {
      ...payload,
      gpsWorkouts: payload.gpsWorkouts.filter(changed),
      ...(payload.sportSessions
        ? { sportSessions: payload.sportSessions.filter(changed) }
        : {}),
    };
    const empty = [
      next.originBlocks,
      next.sleepIntervals,
      next.sleepSessions,
      next.gpsWorkouts,
      next.sportSessions,
      next.ecgSpotChecks,
    ].every(rows => !rows?.length);
    return {
      payload: next,
      unchanged: empty && this.manifests.get(key) === manifest(next),
    };
  }
  acknowledge(payload: RawSyncUploadPayload) {
    const key = scope(payload);
    this.manifests.delete(key);
    this.manifests.set(key, manifest(payload));
    while (this.manifests.size > 16)
      this.manifests.delete(this.manifests.keys().next().value!);
    for (const row of [
      ...payload.gpsWorkouts,
      ...(payload.sportSessions ?? []),
    ]) {
      const id = key + row.startTime,
        value = fingerprint(row);
      this.workouts.delete(id);
      this.workouts.set(id, value);
      while (this.workouts.size > 256) {
        const oldest = this.workouts.keys().next().value!;
        this.workouts.delete(oldest);
      }
    }
  }
  forget(device: string) {
    const prefix = device.toUpperCase() + '|';
    for (const key of this.manifests.keys())
      if (key.startsWith(prefix)) this.manifests.delete(key);
    for (const key of this.workouts.keys())
      if (key.startsWith(prefix)) {
        this.workouts.delete(key);
      }
  }
}
