export type BatteryObservation = {
  at: number;
  percent: number;
  charging: boolean;
};
export type BatteryEstimate = { hours?: number; label: string; detail: string };
export function batteryEstimate(battery?: {
  isPercent: boolean;
  value: number;
  powerMode: number;
  history?: BatteryObservation[];
}): BatteryEstimate {
  if (!battery)
    return { label: '—', detail: 'Connect your band to read the battery.' };
  if (!battery.isPercent)
    return {
      label: 'Estimate unavailable',
      detail: 'This band reports a battery level rather than a percentage.',
    };
  if (
    !Number.isFinite(battery.value) ||
    battery.value < 0 ||
    battery.value > 100
  )
    return {
      label: 'Estimate unavailable',
      detail: 'The band did not report a valid battery percentage.',
    };
  if (battery.powerMode === 1 || battery.powerMode === 3)
    return {
      label: battery.powerMode === 3 ? 'Fully charged' : 'Charging',
      detail: 'A new discharge estimate starts after charging.',
    };
  if (battery.value === 0)
    return {
      hours: 0,
      label: 'Charge now',
      detail: 'The band reports an empty battery.',
    };
  const records = (battery.history ?? [])
    .filter(
      item =>
        Number.isFinite(item.at) &&
        Number.isFinite(item.percent) &&
        item.percent >= 0 &&
        item.percent <= 100,
    )
    .sort((a, b) => a.at - b.at);
  // Only the current discharge cycle is meaningful; charging and clock changes restart it.
  let cycle: BatteryObservation[] = [];
  for (const item of records) {
    const previous = cycle.at(-1);
    if (item.charging) {
      cycle = [];
      continue;
    }
    if (previous && (item.percent > previous.percent || item.at <= previous.at))
      cycle = [];
    cycle.push(item);
  }
  const first = cycle[0],
    last = cycle.at(-1);
  if (
    !first ||
    !last ||
    last.at - first.at < 2 * 60 * 60 * 1000 ||
    first.percent - last.percent < 3 ||
    last.percent !== battery.value
  )
    return {
      label: 'Learning battery life',
      detail:
        'Needs at least two hours and a 3% drop. Pull to refresh again after wearing your band.',
    };
  const hours =
    ((last.at - first.at) / 3600000 / (first.percent - last.percent)) *
    last.percent;
  if (!Number.isFinite(hours) || hours < 0)
    return {
      label: 'Learning battery life',
      detail: 'More discharge readings are needed.',
    };
  const rounded = Math.max(1, Math.round(hours));
  const days = Math.floor(rounded / 24),
    remainder = rounded % 24;
  const time = days
    ? `${days}d${remainder ? ` ${remainder}h` : ''}`
    : `${rounded}h`;
  return {
    hours,
    label: `About ${time} left`,
    detail:
      'Estimate based on recent battery use. Runtime changes with tracking and workouts.',
  };
}
