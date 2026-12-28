import { isMotionOff } from '../lib/motionPresets';
import { useStore } from '../store';

export function useMotionOff(): boolean {
  return useStore((s) => isMotionOff(s.settings));
}
