import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeRrHistory } from './analyze-rr-history.mjs';

test('missing or rejected reads cannot be called valid beat data', () => {
  assert.equal(analyzeRrHistory({ complete: true, blocks: [] }).verdict, 'no_stored_intervals_returned');
  assert.equal(analyzeRrHistory({ complete: false, blocks: [] }).verdict, 'no_response_or_incomplete_transfer');
  assert.equal(analyzeRrHistory({ error: 'RR_WRITE' }).verdict, 'request_failed');
  assert.equal(analyzeRrHistory({ error: 'DISCONNECTED' }).verdict, 'not_tested_connection_or_visibility_required');
});

test('a BPM-shaped array is not treated as millisecond intervals', () => {
  const blocks = Array.from({ length: 10 }, (_, i) => ({ blockNumber: i, rawIntervals: Array(60).fill(70) }));
  assert.equal(analyzeRrHistory({ blocks }).verdict, 'returned_data_not_yet_suitable_for_beat_interval_analysis');
});

test('plausible interval blocks still need unit confirmation and never yield fabricated HRV', () => {
  const blocks = Array.from({ length: 6 }, (_, i) => ({ blockNumber: i, recordedAtUtc: `2026-12-17T00:0${i}:00Z`, rawIntervals: Array.from({ length: 60 }, (_, j) => 990 + j % 20) }));
  const result = analyzeRrHistory({ blocks: [...blocks, blocks[0]], complete: true });
  assert.equal(result.samples, 360);
  assert.equal(result.duplicateBlocks, 1);
  assert.equal(result.gapsOverOneMinute, 0);
  assert.equal(result.hrvCalculated, false);
  assert.equal(result.verdict, 'candidate_beat_intervals_units_and_signal_quality_need_confirmation');
});
