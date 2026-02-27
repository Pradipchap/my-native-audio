import { NitroModules } from 'react-native-nitro-modules';
import type { MyNativeAudio } from './MyNativeAudio.nitro';

const MyNativeAudioHybridObject =
  NitroModules.createHybridObject<MyNativeAudio>('MyNativeAudio');

export function multiply(a: number, b: number): number {
  return MyNativeAudioHybridObject.multiply(a, b);
}
