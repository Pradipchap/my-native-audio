import { NitroModules } from 'react-native-nitro-modules';
import type { MyNativeAudio } from './MyNativeAudio.nitro';

const MyNativeAudioHybridObject =
  NitroModules.createHybridObject<MyNativeAudio>('MyNativeAudio');

export function load(url: string) {
  MyNativeAudioHybridObject?.load(url);
}
export function loadQueue(urls: string[]) {
  MyNativeAudioHybridObject?.loadQueue(urls);
}

export function play() {
  MyNativeAudioHybridObject.play();
}

export function pause() {
  MyNativeAudioHybridObject.pause();
}

export function stop() {
  MyNativeAudioHybridObject.stop();
}

export function seek(time: number) {
  MyNativeAudioHybridObject.seek(time);
}

export function duration() {
  return MyNativeAudioHybridObject.duration();
}

export function currentTime() {
  return MyNativeAudioHybridObject.currentTime();
}

export function isPlaying() {
  return MyNativeAudioHybridObject.isPlaying();
}

export function next() {
  MyNativeAudioHybridObject.next();
}

export function prev() {
  MyNativeAudioHybridObject.previous();
}

export function onStateChanged(callback: () => void) {
  return MyNativeAudioHybridObject.onStateChange(callback);
}

export default MyNativeAudioHybridObject;
