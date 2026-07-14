import { useEffect, useRef, useState } from 'react';
import {
  View,
  StyleSheet,
  FlatList,
  Text,
  TouchableOpacity,
} from 'react-native';

import MyNativeAudioHybridObject, {
  duration,
  getActiveTrackIndex,
  getTrackProgress,
  isPlaying,
  increaseVolume,
  decreaseVolume,
  toggleMute,
} from 'react-native-my-native-audio';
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

const API_BASE_URL = 'http://192.168.1.70:3456';

const client = new QueryClient();

function X() {
  const set = useSetPlayer();
  const loadedRef = useRef(false);
  const uiTracksRef = useRef<ITrack[]>([]);
  const { loadGaplessAlbum, playTrack, handleAutoNext } = useAudioPlayer();
  const currentTrackPlaying = useGetIsPlaying();
  const currentTrack = useGetCurrentTrack();
  const [time, setTime] = useState(0);
  const [total, setTotal] = useState(0);
  const [playing, setIsPlaying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { data } = useQuery({
    queryKey: ['tracks'],
    queryFn: async () => {
      try {
        const response = await axios.get<TracksResponse>(
          `${API_BASE_URL}/tracks`
        );
        return response.data;
      } catch (e: any) {
        console.log('tracks fetch error:', e?.message);
        throw e;
      }
    },
  });

  useEffect(() => {
    const interval = setInterval(() => {
      try {
        const progress = getTrackProgress();
        const playState = isPlaying();

        setTime(progress.position);
        setTotal(progress.duration);
        setIsPlaying(playState);
      } catch (e) {
        console.log('Error fetching audio info:', e);
      }
    }, 500);

    return () => clearInterval(interval);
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
  }, [data, loadGaplessAlbum, set]);

  useEffect(() => {
    const unsubTrackEnd = MyNativeAudioHybridObject.onTrackEnd(() => {
      handleAutoNext();
    });

    const unsubActiveTrack = MyNativeAudioHybridObject.onActiveTrackChanged(
      () => {
        const index = getActiveTrackIndex();
        const track = uiTracksRef.current[index];
        if (track) {
          set({ currentTrack: track });
        }
      }
    );

    const unsubQueueEnded = MyNativeAudioHybridObject.onPlaybackQueueEnded(
      () => {
        set({ isPlaying: false });
      }
    );

    return () => {
      unsubTrackEnd();
      unsubActiveTrack();
      unsubQueueEnded();
    };
  }, [handleAutoNext, set]);

  if (error) {
    return (
      <View style={styles.container}>
        <Text style={styles.error}>{error}</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <Text>
        isPlaying:{playing.toString()} trackTime: {time.toFixed(1)} /{' '}
        {total.toFixed(1)} albumDuration: {duration().toFixed(1)}
      </Text>
      <TouchableOpacity onPress={() => increaseVolume()}>
        <Text>increase volume</Text>
      </TouchableOpacity>
      <TouchableOpacity onPress={() => decreaseVolume()}>
        <Text>decrease volume</Text>
      </TouchableOpacity>
      <TouchableOpacity onPress={() => toggleMute()}>
        <Text>toggle mute</Text>
      </TouchableOpacity>
      <FlatList
        showsVerticalScrollIndicator={false}
        data={data ? toUiTracks(data.tracks, data.album) : []}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => (
          <MusicCard
            isPlaying={currentTrackPlaying && currentTrack?.id === item.id}
            onPress={() => playTrack(item)}
            onActionPress={() => {}}
            {...item}
          />
        )}
      />
    </View>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={client}>
      <X />
      <BottomSheet />
      <MiniPlayer />
    </QueryClientProvider>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    marginTop: 100,
  },
  error: {
    color: 'red',
    padding: 16,
    textAlign: 'center',
  },
});
