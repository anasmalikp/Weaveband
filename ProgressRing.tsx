import { requireNativeComponent, type ViewProps } from 'react-native';

type Props = ViewProps & {
  progress: number;
  ringColor: string;
  trackColor: string;
};
export default requireNativeComponent<Props>('BandProgressRing');
