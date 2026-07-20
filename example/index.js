import { registerRootComponent } from 'expo';
import TrackPlayer from 'react-native-my-native-audio';

import App from './src/App';
import playbackService from './src/playback-service';

// Must register before setupPlayer() so remotes are wired when the player starts.
TrackPlayer.registerPlaybackService(() => playbackService);

registerRootComponent(App);
