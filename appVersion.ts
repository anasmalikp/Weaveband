/** Display installed native metadata, never a separately maintained UI version. */
export function installedAppVersion(native: unknown): string {
  if (!native || typeof native !== 'object') return 'Not available';
  const { appVersionName, appVersionCode } = native as Record<string, unknown>;
  return typeof appVersionName === 'string' &&
    appVersionName.trim() &&
    typeof appVersionCode === 'number' &&
    Number.isInteger(appVersionCode) &&
    appVersionCode > 0
    ? `${appVersionName} (${appVersionCode})`
    : 'Not available';
}
