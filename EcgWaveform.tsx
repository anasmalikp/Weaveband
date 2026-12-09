import React, { useMemo } from 'react';
import { requireNativeComponent, type ViewProps } from 'react-native';
import type { EcgData } from './ecg';

type Props = ViewProps & {
  frame: EcgData & { live: boolean };
  playing: boolean;
  signalColor: string;
  gridColor: string;
};
const NativeWaveform = requireNativeComponent<Props>('BandEcgWaveform');

export default function EcgWaveform({
  data,
  live,
  playing,
  ...props
}: Omit<Props, 'frame'> & { data: EcgData; live: boolean }) {
  const frame = useMemo(() => ({ ...data, live }), [data, live]);
  return <NativeWaveform {...props} frame={frame} playing={playing} />;
}
