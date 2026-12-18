import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

const median = values => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const i = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[i] : (sorted[i - 1] + sorted[i]) / 2;
};

export function analyzeRrHistory(report) {
  const blocks = Array.isArray(report.blocks) ? report.blocks : [];
  const unique = new Map();
  for (const block of blocks) {
    const key = `${block.blockNumber}:${block.sourceLocal ?? block.recordedAtUtc ?? ''}`;
    if (!unique.has(key)) unique.set(key, block);
  }
  const rows = [...unique.values()];
  const values = rows.flatMap(row => row.rawIntervals ?? []);
  const positive = values.filter(v => Number.isInteger(v) && v > 0 && v !== 65535);
  const plausibleIfMilliseconds = positive.filter(v => v >= 250 && v <= 2500);
  const sums = rows.filter(row => row.rawIntervals?.length).map(row => row.rawIntervals.reduce((sum, v) => sum + (Number.isInteger(v) && v > 0 && v !== 65535 ? v : 0), 0));
  const dated = rows.map(row => Date.parse(row.recordedAtUtc)).filter(Number.isFinite).sort((a, b) => a - b);
  let gaps = 0;
  for (let i = 1; i < dated.length; i++) if (dated[i] - dated[i - 1] > 60000) gaps++;
  const plausibleFraction = positive.length ? plausibleIfMilliseconds.length / positive.length : 0;
  const blockSum = median(sums);
  const credibleShape = positive.length >= 300 && plausibleFraction >= 0.95 && blockSum >= 30000 && blockSum <= 90000;
  return {
    firmware: report.firmware ?? null,
    deviceNumber: report.deviceNumber ?? null,
    requestedDay: report.requestedDay ?? null,
    position: report.position ?? null,
    error: report.error ?? null,
    message: report.message ?? null,
    elapsedMs: report.elapsedMs ?? null,
    transferComplete: report.complete === true,
    blocks: rows.length,
    duplicateBlocks: blocks.length - rows.length,
    samples: values.length,
    positiveSamples: positive.length,
    zeroOrInvalidSamples: values.length - positive.length,
    distinctPositiveValues: new Set(positive).size,
    rawMinimum: positive.length ? Math.min(...positive) : null,
    rawMedian: median(positive),
    rawMaximum: positive.length ? Math.max(...positive) : null,
    fractionPlausibleIfMilliseconds: plausibleFraction,
    medianBlockSumIfMilliseconds: blockSum,
    blocksWithUsableTimestamp: dated.length,
    gapsOverOneMinute: gaps,
    firstTimestamp: dated.length ? new Date(dated[0]).toISOString() : null,
    lastTimestamp: dated.length ? new Date(dated.at(-1)).toISOString() : null,
    verdict: ['DISCONNECTED', 'RR_NOT_VISIBLE', 'BUSY'].includes(report.error) ? 'not_tested_connection_or_visibility_required'
      : report.error ? 'request_failed'
      : !values.length ? (report.complete ? 'no_stored_intervals_returned' : 'no_response_or_incomplete_transfer')
      : credibleShape ? 'candidate_beat_intervals_units_and_signal_quality_need_confirmation'
      : 'returned_data_not_yet_suitable_for_beat_interval_analysis',
    hrvCalculated: false,
    limitation: 'An integer array and plausible timing do not prove units, ECG versus optical origin, artifact filtering, or beat accuracy. No RMSSD/SDNN is calculated from unverified units.',
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const text = fs.readFileSync(process.argv[2], 'utf8').replace(/^\uFEFF/, '');
  const match = text.match(/^INSTRUMENTATION_RESULT: rrReport=(.+)$/m);
  const report = JSON.parse(match ? match[1] : text);
  const summary = JSON.stringify(analyzeRrHistory(report), null, 2);
  if (process.argv[3]) fs.writeFileSync(process.argv[3], summary + '\n');
  console.log(summary);
}
