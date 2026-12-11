import React from 'react';
import { requireNativeComponent, type ViewProps } from 'react-native';
import { useFluidMotion } from './FluidMotion';

type Props = ViewProps & {
  progress: number;
  ringColor: string;
  trackColor: string;
  animate?: boolean;
};
const NativeProgressRing = requireNativeComponent<Props>('BandProgressRing');
export default function ProgressRing(props: Props) {
  const motion = useFluidMotion();
  return <NativeProgressRing {...props} animate={props.animate ?? motion} />;
}
