# Pink Floyd Stream — Mobile API

This document describes the HTTP API and HLS playback contract for integrating **The Wall** gapless album streaming in a mobile app.

## Overview

The server exposes:

1. A **metadata API** (`GET /tracks`) — album info, track list, and timing offsets.
2. A **single gapless HLS stream** — one playlist for the entire album (not one playlist per track).

**Important:** For gapless playback, the mobile player must use **one** `AVPlayer` / `ExoPlayer` instance pointed at `album.hlsUrl`. Do **not** load a separate HLS URL per track.

| Item | Value |
|------|-------|
| Default port | `3456` (override with `PORT` env on server) |
| Protocol | `http` (local dev) |
| Audio format | AAC-LC, 256 kbps, 44.1 kHz, stereo |
| HLS packaging | fMP4 (`.m4s` segments + `init.mp4`) |
| Segment length | ~6 seconds |
| CORS | `Access-Control-Allow-Origin: *` |

---

## Discovering the server

### `GET /info`

Returns the server's LAN IP and port. Use this to build URLs when the user only knows the host is on the local network.

**Response `200`**

```json
{
  "ip": "192.168.9.20",
  "port": 3456,
  "baseUrl": "https://192.168.9.20:3456",
  "message": "Use baseUrl for streaming"
}
```

> **Note:** The server may run over `http` in development. Prefer the scheme from your actual request, or use `http://{ip}:{port}` if `https` fails.

**Example**

```
GET http://192.168.9.20:3456/info
```

---

## Album & track metadata

### `GET /tracks`

Primary endpoint for the mobile app. Call this on launch (or when refreshing the library).

**Response `200` — HLS ready**

```json
{
  "hlsReady": true,
  "album": {
    "id": "the-wall",
    "title": "The Wall",
    "artist": "Pink Floyd",
    "coverUrl": "http://192.168.9.20:3456/cover.jpg",
    "hlsUrl": "http://192.168.9.20:3456/hls/the-wall/album.m3u8",
    "totalDuration": 4861.373334
  },
  "count": 26,
  "tracks": [
    {
      "index": 1,
      "id": "01 Pink Floyd - In the Flesh_",
      "title": "In the Flesh_",
      "filename": "01 Pink Floyd - In the Flesh_.flac",
      "duration": 198.8,
      "startTime": 0,
      "hlsUrl": "http://192.168.8.20:3456/hls/the-wall/album.m3u8"
    },
    {
      "index": 2,
      "id": "02 Pink Floyd - The Thin Ice",
      "title": "The Thin Ice",
      "filename": "02 Pink Floyd - The Thin Ice.flac",
      "duration": 146.933333,
      "startTime": 198.8,
      "hlsUrl": "http://192.168.9.20:3456/hls/the-wall/album.m3u8"
    }
  ]
}
```

**Response `200` — HLS not built yet**

```json
{
  "hlsReady": false,
  "album": {
    "id": "the-wall",
    "title": "The Wall",
    "artist": "Pink Floyd",
    "coverUrl": "http://192.168.9.20:3456/cover.jpg",
    "hlsUrl": null
  },
  "count": 26,
  "tracks": [ "..." ],
  "message": "HLS not built yet. Run: npm run build:hls"
}
```

**Response `404` — no music files**

```json
{
  "error": "No tracks found. Add FLAC files to public/musics and run npm run build:hls"
}
```

---

## Field reference

### Root

| Field | Type | Description |
|-------|------|-------------|
| `hlsReady` | `boolean` | `true` if `album.m3u8` exists and playback is possible |
| `album` | `object` | Album metadata |
| `count` | `number` | Number of tracks |
| `tracks` | `array` | Ordered track list (disc order) |
| `message` | `string` | Present only when `hlsReady` is `false` |

### `album`

| Field | Type | Description |
|-------|------|-------------|
| `id` | `string` | Stable album id (`"the-wall"`) |
| `title` | `string` | Display title |
| `artist` | `string` | Artist name |
| `coverUrl` | `string` | Absolute URL to JPEG cover art |
| `hlsUrl` | `string \| null` | **Play this URL** for gapless album playback |
| `totalDuration` | `number` | Album length in **seconds** (float) |

### `tracks[]`

| Field | Type | Description |
|-------|------|-------------|
| `index` | `number` | 1-based track number |
| `id` | `string` | Stable track id (source filename without `.flac`) |
| `title` | `string` | Display title (track number and `"Pink Floyd - "` stripped) |
| `filename` | `string` | Original source filename |
| `duration` | `number` | Track length in **seconds** (float) |
| `startTime` | `number` | Offset from album start in **seconds** (float) |
| `hlsUrl` | `string` | Same URL as `album.hlsUrl` on every track |

---

## HLS playback

### Playlist URL

```
GET /hls/the-wall/album.m3u8
```

- **Content-Type:** `application/vnd.apple.mpegurl`
- **Cache-Control:** `no-cache`
- **Type:** VOD (complete album, `#EXT-X-ENDLIST` present)

### Related static files

Resolved relative to the playlist directory (`/hls/the-wall/`):

| File | Content-Type | Role |
|------|--------------|------|
| `init.mp4` | `video/mp4` | fMP4 initialization segment |
| `segment_0000.m4s` … `segment_NNNN.m4s` | `video/iso.segment` | Media segments (~6 s each) |

**Example segment URLs**

```
http://192.168.9.20:3456/hls/the-wall/init.mp4
http://192.168.9.20:3456/hls/the-wall/segment_0000.m4s
```

The player fetches these automatically after loading the `.m3u8` playlist.

### Playlist snippet (what the player receives)

```text
#EXTM3U
#EXT-X-VERSION:7
#EXT-X-TARGETDURATION:6
#EXT-X-MEDIA-SEQUENCE:0
#EXT-X-PLAYLIST-TYPE:VOD
#EXT-X-MAP:URI="init.mp4"
#EXTINF:6.013968,
segment_0000.m4s
#EXTINF:5.990748,
segment_0001.m4s
...
#EXT-X-ENDLIST
```

---

## Gapless playback model

All 26 tracks are encoded into **one continuous HLS stream**. There are no `#EXT-X-DISCONTINUITY` tags between songs.

```
┌─────────────────────────────────────────────────────────────┐
│  album.m3u8  (single player item)                           │
│  ├─ track 1  [0s ─────────────── 198.8s)                  │
│  ├─ track 2  [198.8s ──────── 345.7s)                     │
│  ├─ track 3  [345.7s ──────── 537.0s)                     │
│  └─ ...                                                    │
└─────────────────────────────────────────────────────────────┘
```

### Recommended mobile flow

1. `GET /tracks`
2. If `hlsReady !== true`, show error / retry UI
3. Create player with `album.hlsUrl`
4. Render track list from `tracks[]`
5. On track tap → **seek** to `track.startTime` (do not swap URL)
6. Poll player `currentTime` to highlight the active track

### Resolve current track from playback position

Given `t` = current playback time in seconds:

```ts
function currentTrack(tracks: Track[], t: number): Track {
  for (let i = tracks.length - 1; i >= 0; i--) {
    if (t >= tracks[i].startTime) return tracks[i];
  }
  return tracks[0];
}
```

### Seek to a specific track

```ts
player.seek(track.startTime);
```

### Track progress within the current song

```ts
const elapsed = player.currentTime - track.startTime;
const progress = elapsed / track.duration; // 0.0 – 1.0
```

### Next / previous track

```ts
const next = tracks[track.index];     // index is 1-based
const prev = tracks[track.index - 2]; // guard bounds
player.seek(next.startTime);
```

---

## Cover art

```
GET /cover.jpg
```

Standard JPEG. Use `album.coverUrl` from `/tracks`.

---

## Error handling checklist

| Condition | What to do |
|-----------|------------|
| `hlsReady === false` | Show "stream not ready"; server needs `npm run build:hls` |
| `GET /tracks` → `404` | No FLAC files on server |
| `GET /hls/.../album.m3u8` → `404` | HLS missing; show rebuild message |
| Network unreachable | Prompt user to check same Wi‑Fi / server IP |
| Player stalls on seek | Normal for HLS; wait for buffer after `seek()` |

---

## iOS (AVPlayer) example

```swift
// 1. Fetch metadata
let (data, _) = try await URLSession.shared.data(from: URL(string: "\(baseUrl)/tracks")!)
let payload = try JSONDecoder().decode(TracksResponse.self, from: data)
guard payload.hlsReady, let hlsUrl = URL(string: payload.album.hlsUrl!) else { return }

// 2. Play gapless album
let player = AVPlayer(url: hlsUrl)
player.play()

// 3. Jump to track
func playTrack(_ track: Track) {
    let time = CMTime(seconds: track.startTime, preferredTimescale: 600)
    player.seek(to: time)
}
```

Use a periodic time observer (`addPeriodicTimeObserver`) to update the now-playing track with `currentTrack(tracks, seconds)`.

---

## Android (ExoPlayer) example

```kotlin
// 1. Fetch metadata
val payload = api.getTracks() // GET /tracks
check(payload.hlsReady)

// 2. Play gapless album
val item = MediaItem.fromUri(payload.album.hlsUrl)
player.setMediaItem(item)
player.prepare()
player.play()

// 3. Jump to track
fun playTrack(track: Track) {
    player.seekTo((track.startTime * 1000).toLong())
}
```

Use `player.addListener` + `onPositionDiscontinuity` / periodic `player.currentPosition` to update the active track in the UI.

---

## TypeScript types (optional)

```ts
interface TracksResponse {
  hlsReady: boolean;
  album: Album;
  count: number;
  tracks: Track[];
  message?: string;
}

interface Album {
  id: string;
  title: string;
  artist: string;
  coverUrl: string;
  hlsUrl: string | null;
  totalDuration?: number;
}

interface Track {
  index: number;
  id: string;
  title: string;
  filename: string;
  duration: number;
  startTime: number;
  hlsUrl: string;
}

interface ServerInfo {
  ip: string;
  port: number;
  baseUrl: string;
  message: string;
}
```

---

## Quick test URLs

Replace `192.168.8.20` with your server IP from `/info`.

| Resource | URL |
|----------|-----|
| Server info | `http://192.168.8.20:3456/info` |
| Track list | `http://192.168.8.20:3456/tracks` |
| Gapless HLS | `http://192.168.8.20:3456/hls/the-wall/album.m3u8` |
| Cover | `http://192.168.8.20:3456/cover.jpg` |

**curl**

```bash
curl http://192.168.8.20:3456/tracks | jq '.album.hlsUrl, .tracks[0]'
```

---

## Do / Don't

| Do | Don't |
|----|-------|
| Use `album.hlsUrl` as the only audio source | Load a different URL per track |
| Seek with `track.startTime` for track selection | Stop/start player between tracks |
| Use `startTime` + `duration` for UI | Assume fixed 3-minute tracks |
| Check `hlsReady` before playing | Assume `/tracks` means stream is ready |
| Keep one player instance for the album | Create a new player per song |
