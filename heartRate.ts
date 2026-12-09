export type HeartContext = 'unknown' | 'resting' | 'active';
export type HeartCategory = { label: string; detail: string };

export function validPulse(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value > 0 &&
    value < 255
  );
}

/** AHA adult reference ranges, not a diagnosis or an inferred activity state. */
export function heartRateCategory(
  bpm: unknown,
  context: HeartContext = 'unknown',
  age?: number,
): HeartCategory | undefined {
  if (!validPulse(bpm)) return undefined;
  const knownAge =
    typeof age === 'number' && Number.isFinite(age) && age > 0 && age <= 120;
  if (knownAge && age < 18)
    return {
      label: context === 'active' ? 'Active context' : 'Pulse recorded',
      detail:
        'Adult heart-rate ranges are not applied to this age. Use age-appropriate guidance for context.',
    };
  if (context === 'active') {
    if (!knownAge || age > 100)
      return {
        label: 'Active context',
        detail:
          'Your pulse can rise with movement. Save your age under Settings → Profile & goals to see estimated adult exercise ranges.',
      };
    const fraction = bpm / (220 - age);
    const label =
      fraction >= 1
        ? 'Above age-based estimate'
        : fraction >= 0.85
        ? 'High effort estimate'
        : fraction >= 0.7
        ? 'Vigorous activity range'
        : fraction >= 0.5
        ? 'Moderate activity range'
        : 'Light activity range';
    return {
      label,
      detail: `A rough exercise guide for age ${age}. Fitness and medicines can shift these ranges; they are not a personal safety limit.`,
    };
  }
  if (bpm < 60)
    return {
      label:
        context === 'resting' ? 'Below typical resting range' : 'Lower pulse',
      detail:
        'Below the usual adult resting range. This can occur with sleep or fitness; recheck if it is unusual for you.',
    };
  if (bpm > 100)
    return {
      label:
        context === 'resting' ? 'Above typical resting range' : 'Raised pulse',
      detail:
        context === 'resting'
          ? 'Sit quietly for a few minutes and recheck. Discuss repeatedly elevated resting readings with a clinician.'
          : 'Movement, stress and other factors can raise pulse. A higher number alone does not mean you are exercising.',
    };
  return {
    label:
      context === 'resting' ? 'Typical resting range' : 'Resting-range pulse',
    detail:
      context === 'resting'
        ? 'Within the usual 60–100 bpm adult resting range. Compare readings taken while sitting quietly.'
        : 'Within the usual adult resting range. This range alone does not confirm that you are resting.',
  };
}
