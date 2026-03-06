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
  currentTime,
  isPlaying,
  seek,
  play,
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

const client = new QueryClient();
function X() {
  const set = useSetPlayer();
  const loadedRef = useRef(false);
  const { loadQueue, playTrack, handleAutoNext } = useAudioPlayer();
  const currentTrackPlaying = useGetIsPlaying();
  const currentTrack = useGetCurrentTrack();
  const [time, setTime] = useState(0);
  const [total, setTotal] = useState(0);
  const [playing, setIsPlaying] = useState(false);
  const { data } = useQuery({
    queryKey: ['tracks'],
    queryFn: async () => {
      const response = await axios.get('https://192.168.100.75:3456/tracks/');
      return response.data;
    },
  });

  useEffect(() => {
    const interval = setInterval(() => {
      try {
        const current = currentTime();
        const dur = duration();
        const playState = isPlaying();

        setTime(current);
        setTotal(dur);
        setIsPlaying(playState);
      } catch (e) {
        console.log('Error fetching audio info:', e);
      }
    }, 1000);

    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    if (data?.tracks && loadedRef.current === false) {
      loadQueue(data?.tracks);
      loadedRef.current = true;
      play();
      set({ currentTrack: data.tracks[0], isPlaying: true });
    }
  }, [data]);

  useEffect(() => {
    const onSubscribe = MyNativeAudioHybridObject.onTrackEnd(() => {
      console.log('ended');
      handleAutoNext();
    });
    return () => {
      onSubscribe();
    };
  }, []);

  return (
    <View style={styles.container}>
      <Text>
        isPlaying:{playing.toString()} currentTime: {time.toString()} duration:{' '}
        {total.toString()}
      </Text>
      <TouchableOpacity
        onPress={() => {
          seek(duration() - 1);
        }}
      >
        <Text>Skip to end</Text>
      </TouchableOpacity>
      <TouchableOpacity
        onPress={() => {
          increaseVolume();
        }}
      >
        <Text>increase volume</Text>
      </TouchableOpacity>
      <TouchableOpacity
        onPress={() => {
          decreaseVolume();
        }}
      >
        <Text>decrease volume</Text>
      </TouchableOpacity>
      <TouchableOpacity
        onPress={() => {
          toggleMute();
        }}
      >
        <Text>toggle mute</Text>
      </TouchableOpacity>
      <TouchableOpacity
        onPress={() => {
          seek(duration() - 1);
        }}
      >
        <Text>Skip to end</Text>
      </TouchableOpacity>
      <FlatList
        showsVerticalScrollIndicator={false}
        data={data?.tracks || []}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => {
          // console.log('state', item.id === currentTrackPlaying.id);
          return (
            <MusicCard
              isPlaying={currentTrackPlaying && currentTrack?.id === item?.id}
              onPress={() => {
                playTrack(item);
              }}
              onActionPress={() => {}}
              {...item}
            />
          );
        }}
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
  safeArea: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 5,
  },
  addAllToQueue: {
    flexDirection: 'row',
    gap: 5,
    alignItems: 'center',
    backgroundColor: '#1DB954',
    padding: 10,
    borderRadius: 50,
    marginLeft: 'auto',
  },
  heroSection: {
    alignItems: 'center',
    justifyContent: 'center',
    flex: 1,
  },
  title: {
    textAlign: 'center',
  },
  code: {
    textTransform: 'uppercase',
  },
  stepContainer: {
    alignSelf: 'stretch',
  },
});
