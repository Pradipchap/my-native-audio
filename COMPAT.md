# React Native Track Player Compatibility

This package exports an RNTP-shaped API so most apps can swap:

```ts
// before
import TrackPlayer, { Event, State } from 'react-native-track-player';

// after
import TrackPlayer, { Event, State, loadAlbum } from 'react-native-my-native-audio';
```

## Supported (v1)

| Area | APIs |
|---|---|
| Lifecycle | `setupPlayer`, `updateOptions` (progress interval + capability fields accepted), `registerPlaybackService` |
| Queue | `add`, `setQueue`, `remove`, `removeUpcomingTracks`, `move`, `reset`, `getQueue`, `getTrack`, `getActiveTrack`, `getActiveTrackIndex` |
| Transport | `play`, `pause`, `stop`, `seekTo`, `skip`, `skipToNext`, `skipToPrevious`, `retry` |
| State | `getProgress`, `getPlaybackState`, `getPlayWhenReady`, `setPlayWhenReady`, `getRate`, `setRate`, `getVolume`, `setVolume`, `getRepeatMode`, `setRepeatMode` |
| Metadata | `updateNowPlayingMetadata`, `updateMetadataForTrack` |
| Events | `PlaybackState`, `PlaybackActiveTrackChanged`, `PlaybackTrackChanged`, `PlaybackQueueEnded`, `PlaybackProgressUpdated`, `PlaybackError`, `PlaybackPlayWhenReadyChanged`, `RemotePlay`, `RemotePause`, `RemoteStop`, `RemoteNext`, `RemotePrevious`, `RemoteSeek` |
| Hooks | `useProgress`, `usePlaybackState`, `useActiveTrack`, `useTrackPlayerEvents` |
| Media types | HLS (`.m3u8`), progressive `http(s)` mp3/mp4, `file://` / absolute paths, Android `content://` |
| Notifications | Android `MediaSessionService` + iOS `MPRemoteCommandCenter` / Now Playing |

## Extensions (not in stock RNTP)

- `loadAlbum(album, tracks)` — gapless album helper (per-track HLS playlist)
- `loadHls`, `setTrackMap`, `seekToTrack`, `getTrackProgress`
- `updateOptions({ crossfadeDuration })` / `setCrossfadeDuration` — soft volume dip through legacy URL queue transitions (fade out → advance → fade in). `0` disables (default). **Not applied in gapless `loadAlbum` mode** — use `0` for pure gapless handoffs.
- Legacy sync helpers: `play()` / `pause()` / `seek()` (non-promise) still exported for older example code

## Stubbed / accepted but limited

| API | Notes |
|---|---|
| `updateOptions.capabilities` | Accepted for API parity; remote buttons always enable play/pause/next/prev |
| `PlayerOptions` buffer/cache fields | Accepted, not applied to native engines yet |
| Asset `require()` URLs (`number`) | Prefer resolved URI strings; numeric Metro assets are not auto-resolved |

## Out of scope (v1)

- Android Auto / CarPlay browse trees
- Chromecast / AirPlay picker UI
- DRM
- Built-in download/cache manager (play downloaded files via `file://` yourself)
- Sleep timer
