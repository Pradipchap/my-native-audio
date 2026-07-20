import { useEffect, useRef, useState } from 'react';
import {
  View,
  StyleSheet,
  FlatList,
  Text,
  StatusBar,
  Platform,
  ActivityIndicator,
  PermissionsAndroid,
} from 'react-native';

import TrackPlayer, { Event, State } from 'react-native-my-native-audio';
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from '@tanstack/react-query';
import axios from 'axios';
import MusicCard from './components/MusicCardActions';
import { BottomSheet } from './components/bottom-sheet';
import { MiniPlayer } from './components/floating-mini-player';
import {
  useGetCurrentTrack,
  useGetIsPlaying,
  useSetPlayer,
} from './store/audioStore';
import { useAudioPlayer } from './hooks/use-audio-player';
import type { ITrack, TracksResponse } from '../types';
import { toAlbumMetadata, toGaplessTracks, toUiTracks } from '../types';
import { BottomTabInset } from './constants/theme';

const API_BASE_URL = 'https://pink-floyd-stream.vercel.app';
const MINI_PLAYER_CLEARANCE = 88 + BottomTabInset;
const TOP_INSET =
  Platform.OS === 'ios' ? 56 : (StatusBar.currentHeight ?? 24) + 8;

const client = new QueryClient();

async function ensureNotificationPermission() {
  if (Platform.OS !== 'android' || Platform.Version < 33) return;
  try {
    await PermissionsAndroid.request(
      PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS
    );
  } catch {
    // Ignore — playback still works; notification may be hidden until granted.
  }
}

function TrackListScreen() {
  const set = useSetPlayer();
  const loadedRef = useRef(false);
  const uiTracksRef = useRef<ITrack[]>([]);
  const { loadGaplessAlbum, playTrack } = useAudioPlayer();
  const currentTrackPlaying = useGetIsPlaying();
  const currentTrack = useGetCurrentTrack();
  const [error, setError] = useState<string | null>(null);

  const { data, isLoading, isError } = useQuery({
    queryKey: ['tracks'],
    queryFn: async () => {
      const response = await axios.get<TracksResponse>(
        `${API_BASE_URL}/tracks`
      );
      return response.data;
    },
  });

  useEffect(() => {
    ensureNotificationPermission();
    TrackPlayer.setupPlayer().then(() =>
      TrackPlayer.updateOptions({
        progressUpdateEventInterval: 1,
      })
    );
  }, []);

  useEffect(() => {
    if (!data?.tracks || loadedRef.current) return;

    if (!data.hlsReady || !data.tracks.some((track) => track.hlsUrl)) {
      setError(data.message ?? 'HLS streams are not ready on the server.');
      return;
    }

    const uiTracks = toUiTracks(data.tracks, data.album);
    uiTracksRef.current = uiTracks;

    loadGaplessAlbum(
      toAlbumMetadata(data.album, data.tracks),
      toGaplessTracks(data.tracks, data.album),
      uiTracks
    );

    loadedRef.current = true;
  }, [data, loadGaplessAlbum]);

  useEffect(() => {
    // Transport remotes live in playback-service.ts (registered from index.js).
    // App only syncs UI state — never loadAlbum / setQueue from remotes.
    const subs = [
      TrackPlayer.addEventListener(
        Event.PlaybackActiveTrackChanged,
        async (payload) => {
          const index =
            typeof payload?.index === 'number'
              ? payload.index
              : await TrackPlayer.getActiveTrackIndex();
          if (typeof index !== 'number') return;
          const track = uiTracksRef.current[index];
          if (track) {
            set({ currentTrack: track, isPlaying: true });
          }
        }
      ),
      TrackPlayer.addEventListener(Event.PlaybackState, ({ state }) => {
        if (state === State.Playing) {
          set({ isPlaying: true });
        } else if (
          state === State.Paused ||
          state === State.Stopped ||
          state === State.Ended
        ) {
          set({ isPlaying: false });
        }
      }),
      TrackPlayer.addEventListener(Event.PlaybackQueueEnded, () => {
        set({ isPlaying: false });
      }),
    ];

    return () => {
      subs.forEach((s) => s.remove());
    };
  }, [set]);

  if (error || isError) {
    return (
      <View style={[styles.container, styles.centered]}>
        <Text style={styles.error}>
          {error ?? 'Could not load tracks. Is the music server running?'}
        </Text>
      </View>
    );
  }

  const tracks = data ? toUiTracks(data.tracks, data.album) : [];
  const albumTitle = data?.album?.title ?? 'Library';

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" backgroundColor="#f7f7f8" />
      <View style={styles.header}>
        <Text style={styles.headerEyebrow}>Now playing</Text>
        <Text style={styles.headerTitle} numberOfLines={1}>
          {albumTitle}
        </Text>
      </View>

      {isLoading ? (
        <View style={styles.centered}>
          <ActivityIndicator size="large" color="#1DB954" />
        </View>
      ) : (
        <FlatList
          showsVerticalScrollIndicator={false}
          data={tracks}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContent}
          ListEmptyComponent={
            <Text style={styles.empty}>No tracks available.</Text>
          }
          renderItem={({ item }) => (
            <MusicCard
              isPlaying={currentTrackPlaying && currentTrack?.id === item.id}
              onPress={() => playTrack(item)}
              {...item}
            />
          )}
        />
      )}
    </View>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={client}>
      <View style={styles.root}>
        <TrackListScreen />
        <MiniPlayer />
        <BottomSheet />
      </View>
    </QueryClientProvider>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#f7f7f8',
  },
  container: {
    flex: 1,
    backgroundColor: '#f7f7f8',
    paddingTop: TOP_INSET,
  },
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 24,
  },
  header: {
    paddingHorizontal: 20,
    paddingBottom: 12,
  },
  headerEyebrow: {
    fontSize: 13,
    fontWeight: '600',
    color: '#60646C',
    letterSpacing: 0.2,
    marginBottom: 4,
  },
  headerTitle: {
    fontSize: 28,
    fontWeight: '800',
    color: '#1a1a1a',
    letterSpacing: -0.6,
  },
  listContent: {
    paddingBottom: MINI_PLAYER_CLEARANCE,
    paddingTop: 4,
  },
  empty: {
    textAlign: 'center',
    color: '#60646C',
    marginTop: 48,
    fontSize: 15,
  },
  error: {
    color: '#FF3B30',
    fontSize: 15,
    lineHeight: 22,
    textAlign: 'center',
  },
});
