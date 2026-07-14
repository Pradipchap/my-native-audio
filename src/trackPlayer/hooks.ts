import { useEffect, useRef, useState } from 'react';
import { Event } from './constants';
import type { State } from './constants';
import { addEventListener, getActiveTrack, getPlaybackState, getProgress } from './trackPlayer';
import type { Progress, Track } from './types';

export function useTrackPlayerEvents(
  events: Event[],
  handler: (event: any) => void
) {
  const savedHandler = useRef(handler);
  savedHandler.current = handler;

  useEffect(() => {
    const subs = events.map((event) =>
      addEventListener(event, (payload) => {
        savedHandler.current({ type: event, ...((payload as object) ?? {}) });
      })
    );
    return () => {
      subs.forEach((s) => s.remove());
    };
  }, [events]);
}

export function useProgress(intervalMs = 1000): Progress {
  const [progress, setProgress] = useState<Progress>({
    position: 0,
    duration: 0,
    buffered: 0,
  });

  useEffect(() => {
    let mounted = true;
    const tick = async () => {
      try {
        const next = await getProgress();
        if (mounted) setProgress(next);
      } catch {
        // player not ready
      }
    };
    tick();
    const id = setInterval(tick, intervalMs);
    const sub = addEventListener(Event.PlaybackProgressUpdated, (payload) => {
      setProgress({
        position: payload.position,
        duration: payload.duration,
        buffered: payload.buffered,
      });
    });
    return () => {
      mounted = false;
      clearInterval(id);
      sub.remove();
    };
  }, [intervalMs]);

  return progress;
}

export function usePlaybackState(): { state: State | undefined } {
  const [state, setState] = useState<{ state: State | undefined }>({
    state: undefined,
  });

  useEffect(() => {
    let mounted = true;
    getPlaybackState()
      .then((s) => {
        if (mounted) setState(s);
      })
      .catch(() => {});
    const sub = addEventListener(Event.PlaybackState, (payload) => {
      setState({ state: payload.state });
    });
    return () => {
      mounted = false;
      sub.remove();
    };
  }, []);

  return state;
}

export function useActiveTrack(): Track | undefined {
  const [track, setTrack] = useState<Track | undefined>(undefined);

  useEffect(() => {
    let mounted = true;
    getActiveTrack()
      .then((t) => {
        if (mounted) setTrack(t);
      })
      .catch(() => {});
    const sub = addEventListener(Event.PlaybackActiveTrackChanged, (payload) => {
      setTrack(payload.track);
    });
    return () => {
      mounted = false;
      sub.remove();
    };
  }, []);

  return track;
}
