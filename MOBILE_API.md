# Pink Floyd Stream — Mobile API

This document describes the HTTP API and HLS playback contract for integrating **The Wall** gapless album streaming in a mobile app.

## Overview

The server exposes:

1. A **metadata API** (`GET /tracks`) — album info, track list, and timing offsets.
2. **Per-track HLS streams** — one `.m3u8` playlist per track (not one playlist for the entire album).

**Important:** For gapless playback, the mobile player must queue every track’s `hlsUrl` in order into **one** `AVQueuePlayer` / ExoPlayer playlist instance. Do **not** play a single album-wide HLS URL and seek by `startTime`.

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
    "hlsUrl": null,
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
      "hlsUrl": "http://192.168.9.20:3456/hls/the-wall/01-in-the-flesh_.m3u8"
    },
    {
      "index": 2,
      "id": "02 Pink Floyd - The Thin Ice",
      "title": "The Thin Ice",
      "filename": "02 Pink Floyd - The Thin Ice.flac",
      "duration": 146.933333,
      "startTime": 198.8,
      "hlsUrl": "http://192.168.9.20:3456/hls/the-wall/02-the-thin-ice.m3u8"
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
| `hlsReady` | `boolean` | `true` if per-track `.m3u8` playlists exist and playback is possible |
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
| `hlsUrl` | `string \| null` | Optional; not used for playback. Prefer each track’s `hlsUrl` |
| `totalDuration` | `number` | Album length in **seconds** (float) |

### `tracks[]`

| Field | Type | Description |
|-------|------|-------------|
| `index` | `number` | 1-based track number |
| `id` | `string` | Stable track id (source filename without `.flac`) |
| `title` | `string` | Display title (track number and `"Pink Floyd - "` stripped) |
| `filename` | `string` | Original source filename |
| `duration` | `number` | Track length in **seconds** (float) |
| `startTime` | `number` | Offset from album start in **seconds** (float); useful for UI timelines |
| `hlsUrl` | `string` | **Play this URL** — unique HLS playlist for this track |

---

## HLS playback

### Playlist URL (per track)

```
GET /hls/the-wall/{track-slug}.m3u8
```

Examples:

```
GET /hls/the-wall/01-in-the-flesh_.m3u8
GET /hls/the-wall/02-the-thin-ice.m3u8
```

- **Content-Type:** `application/vnd.apple.mpegurl`
- **Cache-Control:** `no-cache`
- **Type:** VOD (one track per playlist, `#EXT-X-ENDLIST` present)

### Related static files

Resolved relative to each track playlist under `/hls/the-wall/`:

| File | Content-Type | Role |
|------|--------------|------|
| `{track}/init.mp4` (or shared init) | `video/mp4` | fMP4 initialization segment |
| `{track}/segment_0000.m4s` … | `video/iso.segment` | Media segments (~6 s each) |

The player fetches segments automatically after loading that track’s `.m3u8` playlist.

### Playlist snippet (what the player receives for one track)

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

Tracks should use matching audio traits (AAC-LC, channels, sample rate) so the queue player can transition gaplessly.

---

## Gapless playback model

Each track is its **own HLS VOD playlist**. The mobile player enqueues all track URLs in disc order into one queue player.

```
┌─────────────────────────────────────────────────────────────┐
│  AVQueuePlayer / ExoPlayer playlist                          │
│  ├─ item 0 → 01-….m3u8  (track 1)                            │
│  ├─ item 1 → 02-….m3u8  (track 2)                            │
│  ├─ item 2 → 03-….m3u8  (track 3)                            │
│  └─ ...                                                      │
└─────────────────────────────────────────────────────────────┘
```

### Recommended mobile flow

1. `GET /tracks`
2. If `hlsReady !== true`, or no track has `hlsUrl`, show error / retry UI
3. Create **one** queue player with `tracks.map(t => t.hlsUrl)` in order
4. Render track list from `tracks[]`
5. On track tap → **skip** to that queue index (do not seek inside a single album stream)
6. Listen for active-item / index changes to highlight the current track

### Resolve current track from queue index

```ts
function currentTrack(tracks: Track[], index: number): Track {
  return tracks[Math.max(0, Math.min(index, tracks.length - 1))];
}
```

### Seek within the current song

```ts
// position relative to the active track item only
player.seek(secondsWithinTrack);
```

### Track progress within the current song

```ts
const elapsed = player.currentTime; // time within the active media item
const progress = elapsed / track.duration; // 0.0 – 1.0
```

### Next / previous track

```ts
player.skipToNext();
// or
player.skipTo(track.index - 1); // 0-based queue index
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
| `GET /hls/.../{track}.m3u8` → `404` | That track’s HLS missing; show rebuild message |
| Network unreachable | Prompt user to check same Wi‑Fi / server IP |
| Player stalls between tracks | Next item still buffering; keep the queue player and wait |

---

## iOS (AVQueuePlayer) example

```swift
// 1. Fetch metadata
let (data, _) = try await URLSession.shared.data(from: URL(string: "\(baseUrl)/tracks")!)
let payload = try JSONDecoder().decode(TracksResponse.self, from: data)
guard payload.hlsReady else { return }

let urls = payload.tracks.compactMap { URL(string: $0.hlsUrl) }
guard !urls.isEmpty else { return }

// 2. Queue every per-track HLS URL (gapless when codecs match)
let items = urls.map { AVPlayerItem(url: $0) }
let player = AVQueuePlayer(items: items)
player.actionAtItemEnd = .advance
player.play()

// 3. Jump to track by rebuilding/skipping to queue index
func playTrack(at index: Int) {
    // skip to queue index for that track’s hlsUrl
}
```

Observe `currentItem` / item end notifications to update now-playing metadata from `tracks[index]`.

---

## Android (ExoPlayer) example

```kotlin
// 1. Fetch metadata
val payload = api.getTracks() // GET /tracks
check(payload.hlsReady)

// 2. Queue every per-track HLS URL
payload.tracks.forEach { track ->
    player.addMediaItem(MediaItem.fromUri(track.hlsUrl))
}
player.prepare()
player.play()

// 3. Jump to track by queue index
fun playTrack(index: Int) {
    player.seekToDefaultPosition(index)
}
```

Use `player.addListener` + `onMediaItemTransition` to update the active track in the UI.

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
| Track 1 HLS | `http://192.168.8.20:3456/hls/the-wall/01-in-the-flesh_.m3u8` |
| Cover | `http://192.168.8.20:3456/cover.jpg` |

**curl**

```bash
curl http://192.168.8.20:3456/tracks | jq '.tracks[0].hlsUrl, .tracks[1].hlsUrl'
```

---

## Do / Don't

| Do | Don't |
|----|-------|
| Queue each `track.hlsUrl` in order on one player | Play a single album-wide HLS URL |
| Skip to queue index for track selection | Seek with `track.startTime` across one stream |
| Keep one queue player for the album | Create a new player per song |
| Use matching codecs across track playlists | Mix incompatible audio formats between tracks |
| Check `hlsReady` and per-track `hlsUrl` before playing | Assume `/tracks` means every playlist is ready |
| Use `startTime` only for UI album timelines | Treat `album.hlsUrl` as the playback source |
