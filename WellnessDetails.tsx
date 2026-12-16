import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import {
  ScoreRing,
  scoreColor,
  scoreInfo,
  type WellnessPage,
} from './WellnessCard';
import type { Palette } from './theme';
import type { WellnessResponse } from './wellnessProtocol';
import type { DashboardResponse } from './valdusSync';
import type { UploadStatus } from './wellnessSync';
import { UnifiedSleepTimeline } from './SleepPresentation';
import {
  FluidNumber,
  FluidValue,
  FluidStatus,
  FluidProgress,
} from './FluidMotion';

const componentNames: Record<string, string> = {
  hrvRecovery: 'HRV recovery',
  restingHrRecovery: 'Resting heart rate',
  sleepRecovery: 'Sleep recovery',
  strainBalance: 'Activity balance',
  duration: 'Sleep duration',
  architecture: 'Deep & REM sleep',
  efficiencyContinuity: 'Efficiency & continuity',
  overnightHrDip: 'Overnight heart-rate dip',
};
const explanation: Record<WellnessPage, string> = {
  'Readiness score':
    'A daily picture of recovery, using the sleep, heart-rate and activity readings available from your band. Higher scores suggest greater readiness.',
  'Sleep score':
    'How your latest sleep compares with your sleep goal, including continuity and sleep stages when your band records them. Higher scores suggest better sleep recovery.',
  'Stress score':
    'An estimate from heart-rate variability or continuous heart rate during confirmed periods of rest. A higher score means more estimated stress, not a better result.',
};
export default function WellnessDetails({
  page,
  result,
  dashboard,
  status,
  error,
  colors,
  refresh,
  confirmCalibration,
  cached = false,
}: {
  page: WellnessPage;
  result?: WellnessResponse;
  dashboard?: DashboardResponse;
  status: UploadStatus;
  error?: string;
  colors: Palette;
  refresh: () => void;
  confirmCalibration: () => void;
  cached?: boolean;
}) {
  const info = scoreInfo(page, result),
    color = scoreColor(page, colors);
  const components =
    page === 'Readiness score'
      ? result?.readiness.activeComponents
      : page === 'Sleep score'
      ? result?.sleep.activeComponents
      : undefined;
  const card = [
    s.card,
    { backgroundColor: colors.surface, borderColor: colors.border },
  ];
  const body = [s.body, { color: colors.caption }];
  const heading = [s.heading, { color: colors.text }];
  const known = (value: number | undefined | null): value is number =>
    typeof value === 'number' && Number.isFinite(value);

  if (dashboard) {
    const fmt = (min: number) => {
      const m = Math.max(0, Math.round(min));
      return `${Math.floor(m / 60)}h ${m % 60}m`;
    };
    const sleepPerf =
      dashboard.sleep.available === false
        ? null
        : dashboard.sleep.performancePercent ??
          (dashboard.sleep.needMinutes > 0
            ? Math.min(
                100,
                Math.round(
                  (dashboard.sleep.totalMinutes / dashboard.sleep.needMinutes) *
                    100,
                ),
              )
            : 0);
    const isStrain = page === 'Stress score';
    const isSleep = page === 'Sleep score';
    const heroScore = isSleep
      ? sleepPerf
      : isStrain
      ? dashboard.strain.score === null
        ? null
        : Math.round((dashboard.strain.score / 21) * 100)
      : dashboard.recovery.score;
    const heroColor = isSleep
      ? '#5E8BFF'
      : isStrain
      ? colors.accent
      : dashboard.recovery.zone === 'green'
      ? '#16C784'
      : dashboard.recovery.zone === 'yellow'
      ? '#F5A623'
      : '#EA3943';

    return (
      <View style={s.page}>
        <View style={[...card, s.hero]}>
          <Text style={[s.eyebrow, { color: colors.caption }]}>
            {isStrain
              ? 'CARDIOVASCULAR STRAIN'
              : isSleep
              ? 'SLEEP COACH'
              : 'DAILY RECOVERY'}
          </Text>
          {isStrain ? (
            <View style={s.strainHero}>
              <Text style={[s.strainHeroScore, { color: colors.text }]}>
                {dashboard.strain.score?.toFixed(1) ?? '—'}
              </Text>
              <Text style={body}>out of 21.0</Text>
            </View>
          ) : (
            <ScoreRing
              score={heroScore}
              color={heroColor}
              colors={colors}
              large
            />
          )}
          <Text style={[body, s.center]}>
            {isStrain
              ? dashboard.strain.insight
              : isSleep
              ? `Recommended bedtime ${
                  dashboard.sleep.recommendedBedtime
                } to meet ${fmt(dashboard.sleep.needMinutes)} sleep need.`
              : dashboard.recovery.insight}
          </Text>
        </View>

        <Text style={body}>
          Wellness estimate based on recorded band data. Missing samples can
          underestimate strain; sleep need and recovery are not clinically
          validated scores.
          {dashboard.strain.observedMinutes !== undefined
            ? ` Recorded heart-rate coverage: ${dashboard.strain.observedMinutes} minutes.`
            : ''}
        </Text>

        {!isStrain && !isSleep && (
          <View style={card}>
            <Text style={heading}>Recovery drivers</Text>
            <Detail
              label="Zone"
              value={dashboard.recovery.zone.toUpperCase()}
              colors={colors}
            />
            <Detail
              label={
                dashboard.recovery.hrvUnit === 'ms'
                  ? 'Overnight HRV'
                  : 'Overnight HRV (SDK index)'
              }
              value={`${
                dashboard.recovery.hrvMs === null
                  ? '—'
                  : Math.round(dashboard.recovery.hrvMs)
              }${dashboard.recovery.hrvUnit === 'ms' ? ' ms' : ''} (baseline ${
                dashboard.recovery.hrvBaselineMs === null
                  ? '—'
                  : Math.round(dashboard.recovery.hrvBaselineMs)
              })`}
              colors={colors}
            />
            <Detail
              label="Resting heart rate"
              value={`${
                dashboard.recovery.rhrBpm === null
                  ? '—'
                  : Math.round(dashboard.recovery.rhrBpm)
              } bpm (baseline ${
                dashboard.recovery.rhrBaselineBpm === null
                  ? '—'
                  : Math.round(dashboard.recovery.rhrBaselineBpm)
              } bpm)`}
              colors={colors}
            />
            <Detail
              label="Sleep performance"
              value={`${dashboard.recovery.sleepPerformancePercent}%`}
              colors={colors}
            />
            {dashboard.recovery.illnessAlert && (
              <Text style={[s.body, s.illnessText]}>
                Unusual overnight skin temperature or SpO2 reading. Check the
                readings and band fit; this is not an illness diagnosis.
              </Text>
            )}
          </View>
        )}

        {isStrain && (
          <View style={card}>
            <Text style={heading}>Heart Rate Reserve zones</Text>
            <Detail
              label="Suggested strain range (estimate)"
              value={`${dashboard.strain.targetRange[0].toFixed(
                1,
              )} – ${dashboard.strain.targetRange[1].toFixed(1)}`}
              colors={colors}
            />
            <Detail
              label="Calories burned"
              value={`${Math.round(dashboard.strain.calories)} kcal`}
              colors={colors}
            />
            {(
              [
                ['Zone 1 (50–60% HRR)', dashboard.strain.zonesMinutes.z1],
                ['Zone 2 (60–70% HRR)', dashboard.strain.zonesMinutes.z2],
                ['Zone 3 (70–80% HRR)', dashboard.strain.zonesMinutes.z3],
                ['Zone 4 (80–90% HRR)', dashboard.strain.zonesMinutes.z4],
                ['Zone 5 (90%+ HRR)', dashboard.strain.zonesMinutes.z5],
              ] as const
            ).map(([label, mins]) => (
              <Detail
                key={label}
                label={label}
                value={`${mins} min`}
                colors={colors}
              />
            ))}
          </View>
        )}

        {isSleep && (
          <>
            <View style={card}>
              <Text style={heading}>Sleep timeline</Text>
              <UnifiedSleepTimeline
                sessions={dashboard.sleep.sessions ?? []}
                timelineStages={
                  dashboard.sleep.timelineStages ?? dashboard.sleep.stages
                }
                totalAsleepMinutes={dashboard.sleep.totalMinutes}
                colors={colors}
              />
            </View>
            <View style={card}>
              <Text style={heading}>Sleep breakdown</Text>
              <Detail
                label="Time asleep"
                value={fmt(dashboard.sleep.totalMinutes)}
                colors={colors}
              />
              <Detail
                label="Sleep need"
                value={fmt(dashboard.sleep.needMinutes)}
                colors={colors}
              />
              <Detail
                label="Sleep efficiency"
                value={`${dashboard.sleep.efficiencyPercent}%`}
                colors={colors}
              />
              <Detail
                label="Restorative (Deep + REM)"
                value={fmt(dashboard.sleep.restorativeMinutes)}
                colors={colors}
              />
              <Detail
                label="Recommended bedtime"
                value={dashboard.sleep.recommendedBedtime}
                colors={colors}
              />
            </View>
          </>
        )}

        <View style={card}>
          <View style={s.row}>
            <Text style={heading}>Sync & data</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Refresh wellness scores"
              onPress={refresh}
              style={s.refresh}
            >
              <Text style={[s.buttonLabel, { color: colors.accent }]}>
                Refresh ↻
              </Text>
            </Pressable>
          </View>
          <Text style={body}>{status.message}</Text>
          {!!error && (
            <Text
              accessibilityRole="alert"
              style={[s.body, { color: colors.errorText }]}
            >
              {error}
            </Text>
          )}
        </View>
      </View>
    );
  }

  return (
    <View style={s.page}>
      <View style={[...card, s.hero]}>
        <Text style={[s.eyebrow, { color: colors.caption }]}>
          {result
            ? `${cached ? 'SAVED SCORE · ' : ''}${result.day}`
            : 'YOUR DAILY WELLNESS'}
        </Text>
        <ScoreRing score={info.score} color={color} colors={colors} large />
        <FluidStatus
          label={info.status}
          style={[s.pill, { backgroundColor: color + '16' }]}
        >
          <Text style={[s.pillText, { color }]}>
            {info.status === 'Today' ? 'Out of 100' : info.status}
          </Text>
        </FluidStatus>
        <Text style={[...body, s.center]}>
          {info.score === null
            ? 'Your score will appear when enough supported readings have synced.'
            : explanation[page]}
        </Text>
        {info.status === 'Learning' && (
          <Text style={[...body, s.center]}>
            Your baseline is still taking shape. Scores are preliminary until at
            least three usable days are available.
          </Text>
        )}
      </View>
      {!!components?.length && (
        <View style={card}>
          <Text style={heading}>What shaped your score</Text>
          {components.map(component => (
            <View key={component.name} style={s.component}>
              <View style={s.row}>
                <Text style={[s.label, { color: colors.text }]}>
                  {componentNames[component.name] ?? component.name}
                </Text>
                <FluidNumber
                  value={component.score}
                  format={number => `${Math.round(number)} / 100`}
                  style={[s.number, { color: colors.text }]}
                />
              </View>
              <FluidProgress
                value={component.score}
                color={color}
                trackColor={color + '16'}
                style={s.track}
              />
              <Text style={body}>
                {Math.round(component.normalizedWeight * 100)}% of this score
              </Text>
            </View>
          ))}
        </View>
      )}
      {page === 'Sleep score' && result && (
        <View style={card}>
          <Text style={heading}>Your sleep</Text>
          {known(result.sleep.durationMinutes) && (
            <Detail
              label="Time asleep"
              value={`${Math.floor(
                result.sleep.durationMinutes / 60,
              )}h ${Math.round(result.sleep.durationMinutes % 60)}m`}
              colors={colors}
            />
          )}
          {known(result.sleep.targetMinutes) && (
            <Detail
              label="Sleep goal"
              value={`${Math.floor(
                result.sleep.targetMinutes / 60,
              )}h ${Math.round(result.sleep.targetMinutes % 60)}m`}
              colors={colors}
            />
          )}
          {known(result.sleep.sleepEfficiency) && (
            <Detail
              label="Sleep efficiency"
              value={`${Math.round(result.sleep.sleepEfficiency * 100)}%`}
              colors={colors}
            />
          )}
          <Text style={body}>
            {result.sleep.score === null
              ? result.sleep.reason ??
                'No scored sleep session is available yet.'
              : result.sleep.mode === 'full'
              ? 'Uses duration, deep and REM sleep, and continuity. The overnight heart-rate dip contributes when enough readings are available.'
              : 'Uses sleep duration and continuity. Unavailable sleep stages or heart-rate readings do not lower your score.'}
          </Text>
        </View>
      )}
      {page === 'Stress score' && (
        <View style={card}>
          <Text style={heading}>Understanding stress</Text>
          {result?.stress.label && (
            <Detail
              label="Current estimate"
              value={result.stress.label}
              colors={colors}
            />
          )}
          <Text style={body}>{result?.stress.reason ?? explanation[page]}</Text>
          <Text style={body}>
            {
              'Relaxed · 0–25\nNormal · 26–50\nModerate stress · 51–75\nHigh stress · 76–100'
            }
          </Text>
          <Text style={body}>
            Movement, illness and other changes can affect your pulse. Missing
            activity readings cannot confirm that you were resting.
          </Text>
        </View>
      )}
      {page === 'Readiness score' && result && (
        <>
          <View style={card}>
            <Text style={heading}>Your personal baseline</Text>
            <Text style={body}>
              Compared with your previous 14 days on this band. Only supported
              sensors with usable readings contribute; their weights adjust
              automatically.
            </Text>
            {result.readiness.missingData.map(item => (
              <Text key={item.component} style={body}>
                {item.reason}
              </Text>
            ))}
            {!!result.readiness.missingSensors.length && (
              <Text style={body}>
                Unavailable or unconfirmed:{' '}
                {result.readiness.missingSensors
                  .map(item => item.sensor)
                  .join(', ')}
                .
              </Text>
            )}
          </View>
          {(result.skinTemperature ||
            result.spo2?.flagged ||
            result.bloodPressure) && (
            <View style={card}>
              <Text style={heading}>Other health signals</Text>
              {result.skinTemperature && (
                <Text style={body}>
                  Skin temperature:{' '}
                  {result.skinTemperature.deltaCelsius === null
                    ? 'Learning your baseline'
                    : `${
                        result.skinTemperature.deltaCelsius >= 0 ? '+' : ''
                      }${result.skinTemperature.deltaCelsius.toFixed(
                        2,
                      )} °C from baseline`}
                  {result.skinTemperature.sustainedSpike
                    ? ' · Sustained rise with higher resting pulse'
                    : ''}
                </Text>
              )}
              {result.spo2?.flagged && (
                <Text style={[s.body, { color: colors.errorText }]}>
                  Repeated low oxygen estimates were recorded. Confirm with a
                  suitable device; this wearable trend is not a diagnosis.
                </Text>
              )}
              {result.bloodPressure && (
                <>
                  <Text style={body}>
                    {result.bloodPressure.needsCalibration
                      ? 'Upper-arm cuff calibration is not recorded or is older than 28 days.'
                      : `Cuff calibration valid until ${
                          result.bloodPressure.calibrationExpiresAt
                            ? new Date(
                                result.bloodPressure.calibrationExpiresAt,
                              ).toLocaleDateString()
                            : '—'
                        }.`}
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    onPress={confirmCalibration}
                    style={[s.button, { borderColor: colors.border }]}
                  >
                    <Text style={[s.buttonLabel, { color: colors.accent }]}>
                      Record completed cuff calibration
                    </Text>
                  </Pressable>
                </>
              )}
            </View>
          )}
        </>
      )}
      <View style={card}>
        <View style={s.row}>
          <Text style={heading}>Sync & data</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Refresh wellness scores"
            onPress={refresh}
            style={s.refresh}
          >
            <Text style={[s.buttonLabel, { color: colors.accent }]}>
              Refresh ↻
            </Text>
          </Pressable>
        </View>
        <Text accessibilityLiveRegion="polite" style={body}>
          {status.message}
        </Text>
        {!!status.pending && (
          <Text style={body}>
            {status.pending} queued items · Saved on this phone
          </Text>
        )}
        {!!error && (
          <Text
            accessibilityRole="alert"
            style={[s.body, { color: colors.errorText }]}
          >
            {error}
          </Text>
        )}
        <Text style={body}>
          {result?.interpretation ??
            'Scores are wellness estimates. Your saved readings remain available while new scores are unavailable.'}
        </Text>
      </View>
    </View>
  );
}
function Detail({
  label,
  value,
  colors,
}: {
  label: string;
  value: string;
  colors: Palette;
}) {
  return (
    <View style={s.row}>
      <Text style={[s.body, { color: colors.caption }]}>{label}</Text>
      <FluidValue style={[s.number, { color: colors.text }]} value={value} />
    </View>
  );
}
const s = StyleSheet.create({
  page: { gap: 16 },
  card: { padding: 22, borderRadius: 28, borderWidth: 1, gap: 14 },
  hero: { alignItems: 'center', paddingVertical: 28, gap: 20 },
  eyebrow: { fontSize: 11, fontWeight: '600', letterSpacing: 1.4 },
  center: { textAlign: 'center' },
  pill: { borderRadius: 20, paddingHorizontal: 14, paddingVertical: 7 },
  pillText: { fontSize: 12, fontWeight: '600' },
  heading: {
    fontSize: 17,
    fontWeight: '600',
    letterSpacing: -0.3,
    flexShrink: 1,
  },
  body: { fontSize: 13, lineHeight: 21 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  label: { fontSize: 13, fontWeight: '500', flex: 1 },
  number: {
    fontSize: 13,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
    flexShrink: 1,
  },
  component: { gap: 8, paddingTop: 6 },
  track: { height: 5, borderRadius: 3, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 3 },
  button: { padding: 14, borderWidth: 1, borderRadius: 16 },
  buttonLabel: { fontSize: 13, fontWeight: '600' },
  refresh: { minHeight: 44, justifyContent: 'center', paddingLeft: 10 },
  strainHero: { alignItems: 'center', gap: 4 },
  strainHeroScore: {
    fontSize: 48,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  illnessText: { color: '#EA3943' },
});
