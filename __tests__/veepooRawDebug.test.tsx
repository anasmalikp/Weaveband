import React from 'react';
import { NativeModules, Share } from 'react-native';
import Renderer, { act } from 'react-test-renderer';
import VeepooRawDebugScreen, {
  computePpiAndRmssd,
} from '../VeepooRawDebugScreen';
import { darkColors } from '../theme';

test('computePpiAndRmssd extracts systolic peaks and RMSSD from waveform samples', () => {
  // Synthetic 50Hz signal with peaks spaced at 800ms, 860ms, 780ms
  const peakTimes = [400, 1200, 2060, 2840];
  const samples = Array.from({ length: 160 }, (_, idx) => {
    const tMs = idx * 20;
    const isPeak = peakTimes.some(p => Math.abs(tMs - p) <= 20);
    const exactPeak = peakTimes.includes(tMs);
    return { tMs, v: exactPeak ? 100 : isPeak ? 60 : 10 };
  });

  const { ppiMs, rmssdMs } = computePpiAndRmssd(samples);
  expect(ppiMs).toEqual([800, 860, 780]);
  // Diffs: 60ms, -80ms -> sqrt((3600 + 6400)/2) = sqrt(5000) = 70.7ms
  expect(rmssdMs).toBeCloseTo(70.7, 1);
});

test('VeepooRawDebugScreen invokes VeepooRawTest diagnostic stream and exports JSON', async () => {
  const startRaw = jest.fn(async () => ({ started: true }));
  const stopRaw = jest.fn(async () => {});
  const getInfo = jest.fn(async () => ({
    connected: true,
    address: 'AA:BB:CC:DD:EE:FF',
    originProtocolVersion: 5,
    ecgSupported: true,
    fiveMinHeartSupported: true,
    spo2Supported: true,
    tempSupported: true,
    sportModelSupported: false,
    mtu: 247,
    gattServices: [{ uuid: 'f0080001', characteristics: [{ uuid: 'f0080002', properties: 16, flags: 'NOTIFY' }] }],
  }));
  NativeModules.VeepooRawTest = {
    addListener: jest.fn(),
    removeListeners: jest.fn(),
    getDiagnosticInfo: getInfo,
    startRawDiagnosticStream: startRaw,
    stopRawDiagnosticStream: stopRaw,
  };
  const shareSpy = jest
    .spyOn(Share, 'share')
    .mockResolvedValue({ action: Share.sharedAction, activityType: undefined });

  let screen!: Renderer.ReactTestRenderer;
  await act(async () => {
    screen = Renderer.create(
      <VeepooRawDebugScreen colors={darkColors} connected />,
    );
  });

  expect(getInfo).toHaveBeenCalledTimes(1);

  await act(async () => {
    screen.root.findByProps({ testID: 'diag-btn-live_heart' }).props.onPress();
  });
  expect(startRaw).toHaveBeenCalledWith('live_heart');

  await act(async () => {
    screen.root.findByProps({ testID: 'diag-export-json' }).props.onPress();
  });
  expect(shareSpy).toHaveBeenCalledTimes(1);

  await act(async () => {
    screen.unmount();
  });
  expect(stopRaw).toHaveBeenCalled();
  shareSpy.mockRestore();
});
