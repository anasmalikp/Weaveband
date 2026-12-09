import { asRecords, type Capabilities, type DeviceRecord } from './health';
import type { Goals } from './insights';

export type SavedDeviceSettings = {
  profile?: DeviceRecord;
  monitoring?: DeviceRecord[];
  reminders?: DeviceRecord[];
  heartAlert?: DeviceRecord;
  cycle?: DeviceRecord;
  contacts?: DeviceRecord[];
  capabilities?: Capabilities;
  safety?: boolean;
  readings?: Record<string, DeviceRecord>;
  periodicInterval?: number;
  customAuto?: DeviceRecord;
  spo2Auto?: DeviceRecord;
};
export type RememberedBand = {
  address: string;
  autoReconnect: boolean;
  connected: boolean;
  settings: DeviceRecord;
};
const record = (value: unknown): DeviceRecord =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as DeviceRecord)
    : {};
function mergeItems(
  base: unknown,
  changes: unknown,
  key: string,
  apply: (item: DeviceRecord, change: DeviceRecord) => DeviceRecord,
) {
  const items = asRecords(base).map(item => ({ ...item }));
  for (const [id, value] of Object.entries(record(changes))) {
    const at = items.findIndex(item => String(item[key]) === id);
    const next = apply(at >= 0 ? items[at] : { [key]: id }, record(value));
    if (at >= 0) items[at] = next;
    else items.push(next);
  }
  return items;
}
export function restoredSettings(value?: DeviceRecord): SavedDeviceSettings {
  if (!value) return {};
  const writes = record(value.writes);
  const monitoring = mergeItems(
    value.monitoring,
    writes.setAuto,
    'funType',
    (item, change) => ({
      ...item,
      switchOpen: change.enabled,
      ...(typeof change.interval === 'number'
        ? { measureInterval: change.interval }
        : {}),
      ...(typeof change.lowOxygenAlert === 'boolean'
        ? { lowOxygenAlertSwitch: change.lowOxygenAlert ? 1 : 0 }
        : {}),
    }),
  );
  const reminders = mergeItems(
    value.reminders,
    writes.setReminder,
    'remindType',
    (item, change) => ({
      ...item,
      status: change.enabled,
      interval: change.interval,
      ...(typeof change.start === 'number'
        ? {
            startTime: {
              hour: Math.floor(change.start / 60),
              minute: change.start % 60,
            },
          }
        : {}),
      ...(typeof change.end === 'number'
        ? {
            endTime: {
              hour: Math.floor(change.end / 60),
              minute: change.end % 60,
            },
          }
        : {}),
    }),
  );
  const contacts = mergeItems(
    value.contacts,
    writes.setSOSContact,
    'contactID',
    (item, change) => ({ ...item, settingSOS: change.enabled }),
  );
  const heart = record(writes.setHeartAlert),
    women = record(writes.setWomen);
  let cycle = Object.keys(record(value.cycle)).length
    ? record(value.cycle)
    : undefined;
  if (Object.keys(women).length) {
    const date = String(women.date ?? '')
      .split('-')
      .map(Number);
    cycle = {
      ...cycle,
      womenStatus: women.enabled ? 'MENES' : 'NONE',
      menseLength: women.period,
      menesInterval: women.cycle,
      menesLasterday: { year: date[0], month: date[1], day: date[2] },
    };
  }
  return {
    profile: Object.keys(record(value.profile)).length
      ? record(value.profile)
      : undefined,
    monitoring: value.monitoring || monitoring.length ? monitoring : undefined,
    reminders: value.reminders || reminders.length ? reminders : undefined,
    contacts: value.contacts || contacts.length ? contacts : undefined,
    heartAlert: Object.keys(heart).length
      ? {
          ...record(value.heartAlert),
          open: heart.enabled,
          heartHigh: heart.high,
          heartLow: heart.low,
        }
      : Object.keys(record(value.heartAlert)).length
      ? record(value.heartAlert)
      : undefined,
    cycle,
    capabilities: record(value.capabilities) as Capabilities,
    safety:
      typeof record(writes.safety).enabled === 'boolean'
        ? (record(writes.safety).enabled as boolean)
        : undefined,
    readings: Object.keys(record(value.readings)).length
      ? (record(value.readings) as Record<string, DeviceRecord>)
      : undefined,
    periodicInterval:
      typeof value.periodicInterval === 'number' &&
      [0, 15, 30, 60].includes(value.periodicInterval)
        ? value.periodicInterval
        : undefined,
    customAuto: Object.keys(record(value.customAuto)).length
      ? record(value.customAuto)
      : undefined,
    spo2Auto: Object.keys(record(value.spo2Auto)).length
      ? record(value.spo2Auto)
      : undefined,
  };
}
export function savedGoals(settings?: SavedDeviceSettings): Goals | undefined {
  const steps = settings?.profile?.steps,
    sleep = settings?.profile?.sleep;
  return typeof steps === 'number' &&
    Number.isInteger(steps) &&
    steps >= 100 &&
    steps <= 60000 &&
    typeof sleep === 'number' &&
    Number.isInteger(sleep) &&
    sleep >= 60 &&
    sleep <= 1440
    ? { steps, sleep }
    : undefined;
}
