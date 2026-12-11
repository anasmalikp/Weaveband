/** Display a configured name verbatim. Never infer a model or rewrite a nickname. */
export function bandDisplayName(value?: string | null): string {
  return value?.trim() ? value : 'Band';
}

/** The SDK validates encoded byte length, not the number of visible characters. */
export function validateBandName(value: string, maximumBytes: number): string {
  const name = value.trim();
  if (!name) throw new Error('Enter a band name without control characters.');
  let bytes = 0;
  for (const character of name) {
    const code = character.codePointAt(0)!;
    if (code < 0x20 || (code >= 0x7f && code <= 0x9f))
      throw new Error('Enter a band name without control characters.');
    if (code >= 0xd800 && code <= 0xdfff)
      throw new Error('Enter a name with valid characters.');
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
  }
  if (bytes > maximumBytes)
    throw new Error(
      `This band allows ${maximumBytes} UTF-8 bytes. Use a shorter name.`,
    );
  return name;
}
