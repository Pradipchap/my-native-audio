import type { Track } from './types';

let queue: Track[] = [];
let isSetup = false;
let progressIntervalMs = 0;
let progressTimer: ReturnType<typeof setInterval> | null = null;
let serviceFactory: (() => Promise<void>) | null = null;
let serviceStarted = false;

export function getIsSetup() {
  return isSetup;
}

export function setIsSetup(value: boolean) {
  isSetup = value;
}

export function getQueueCache(): Track[] {
  return queue;
}

export function setQueueCache(tracks: Track[]) {
  queue = [...tracks];
}

export function insertQueueCache(tracks: Track[], index: number) {
  const next = [...queue];
  next.splice(index, 0, ...tracks);
  queue = next;
}

export function removeQueueCacheIndexes(indexes: number[]) {
  const remove = new Set(indexes);
  queue = queue.filter((_, i) => !remove.has(i));
}

export function moveQueueCache(from: number, to: number) {
  if (from < 0 || from >= queue.length || to < 0 || to >= queue.length) return;
  const next = [...queue];
  const item = next.splice(from, 1)[0];
  if (!item) return;
  next.splice(to, 0, item);
  queue = next;
}

export function clearQueueCache() {
  queue = [];
}

export function getProgressIntervalMs() {
  return progressIntervalMs;
}

export function setProgressIntervalMs(ms: number) {
  progressIntervalMs = ms;
}

export function getProgressTimer() {
  return progressTimer;
}

export function setProgressTimer(timer: ReturnType<typeof setInterval> | null) {
  progressTimer = timer;
}

export function getServiceFactory() {
  return serviceFactory;
}

export function setServiceFactory(factory: (() => Promise<void>) | null) {
  serviceFactory = factory;
}

export function getServiceStarted() {
  return serviceStarted;
}

export function setServiceStarted(value: boolean) {
  serviceStarted = value;
}
