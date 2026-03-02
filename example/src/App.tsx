import { useEffect, useState } from 'react';
import {
  View,
  StyleSheet,
  FlatList,
  Text,
  TouchableOpacity,
} from 'react-native';

import {
  play,
  duration,
  currentTime,
  isPlaying,
  loadQueue,
  seek,
} from 'react-native-my-native-audio';
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from '@tanstack/react-query';
import axios from 'axios';
import MusicCard from './components/MusicCardActions';

const client = new QueryClient();
function X() {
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
    if (data?.tracks) {
      console.log('loaded');
      loadQueue(data?.tracks?.map((item: any) => item.url));
    }
  }, [data]);

  return (
    <View style={styles.container}>
      <Text>
        isPlaying:{playing.toString()} currentTime: {time.toString()} duration:{' '}
        {total.toString()}
      </Text>
      <TouchableOpacity
        onPress={() => {
          seek(duration() - 10);
        }}
      >
        <Text>Skip to end</Text>
      </TouchableOpacity>
      <FlatList
        showsVerticalScrollIndicator={false}
        data={data?.tracks || []}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => (
          <MusicCard
            onPress={() => {
              play();
            }}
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
