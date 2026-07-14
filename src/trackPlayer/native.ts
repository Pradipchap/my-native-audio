import { NitroModules } from 'react-native-nitro-modules';
import type { MyNativeAudio } from '../MyNativeAudio.nitro';

export const native =
  NitroModules.createHybridObject<MyNativeAudio>('MyNativeAudio');
