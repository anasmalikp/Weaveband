import type { DeviceRecord } from './health';

/** Keep known rows stable when a reply omits fields; never invent an enabled state. */
export function mergeAutoEntry(
  previous: DeviceRecord | undefined,
  value: unknown,
): DeviceRecord | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    return previous;
  const incoming = value as DeviceRecord;
  if (incoming.known === false || typeof incoming.supported !== 'boolean')
    return previous;
  if (previous?.supported === true && incoming.supported === false)
    return { ...previous, available: false };
  return {
    ...previous,
    ...incoming,
    available: incoming.supported && incoming.available !== false,
  };
}

export function mergeCustomAuto(
  previous: DeviceRecord | undefined,
  value: unknown,
): DeviceRecord | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    return previous;
  const next = { ...previous };
  for (const [key, entry] of Object.entries(value)) {
    const merged = mergeAutoEntry(
      previous?.[key] as DeviceRecord | undefined,
      entry,
    );
    if (merged) next[key] = merged;
  }
  return Object.keys(next).length ? next : previous;
}
