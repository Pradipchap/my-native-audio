package com.margelo.nitro.mynativeaudio

import android.content.Context
import android.os.Handler
import android.os.Looper
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import com.margelo.nitro.NitroModules
import java.util.UUID

class MyNativeAudio : HybridMyNativeAudioSpec() {

    private val mainHandler = Handler(Looper.getMainLooper())
    private var player: ExoPlayer? = null

    private var isGaplessMode = false
    private var album: AlbumMetadata? = null
    private var gaplessTracks: List<GaplessTrack> = emptyList()
    private var activeTrackIndex = 0

    private var legacyUrls: List<String> = emptyList()
    private var legacyIndex = 0

    private var previousVolume = 1f
    private var isMuted = false
    private var pendingPlay = false

    private val trackEndListeners = mutableMapOf<UUID, () -> Unit>()
    private val activeTrackChangedListeners = mutableMapOf<UUID, () -> Unit>()
    private val queueEndedListeners = mutableMapOf<UUID, () -> Unit>()

    private val progressRunnable = object : Runnable {
        override fun run() {
            mainHandler.postDelayed(this, 500)
        }
    }

    private fun getPlayer(): ExoPlayer {
        if (player == null) {
            val context = requireContext()
            player = ExoPlayer.Builder(context).build().also { exo ->
                exo.addListener(object : Player.Listener {
                    override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) {
                        if (!isGaplessMode) return
                        val newIndex = exo.currentMediaItemIndex
                        if (newIndex != activeTrackIndex && newIndex >= 0) {
                            val oldIndex = activeTrackIndex
                            activeTrackIndex = newIndex
                            if (newIndex > oldIndex) {
                                trackEndListeners.values.forEach { it.invoke() }
                            }
                            activeTrackChangedListeners.values.forEach { it.invoke() }
                        }
                    }

                    override fun onPlaybackStateChanged(state: Int) {
                        if (state == Player.STATE_READY && pendingPlay) {
                            exo.playWhenReady = true
                        }
                        if (state == Player.STATE_ENDED) {
                            mainHandler.post {
                                if (isGaplessMode && activeTrackIndex >= gaplessTracks.size - 1) {
                                    queueEndedListeners.values.forEach { it.invoke() }
                                }
                                if (!isGaplessMode) {
                                    trackEndListeners.values.forEach { it.invoke() }
                                }
                            }
                        }
                    }
                })
            }
            mainHandler.post(progressRunnable)
        }
        return player!!
    }

    private fun requireContext(): Context {
        return NitroModules.applicationContext?.applicationContext
            ?: throw IllegalStateException("React application context is not available")
    }

    // MARK: - Gapless queue (per-track HLS)

    override fun loadAlbum(album: AlbumMetadata, tracks: Array<GaplessTrack>) {
        isGaplessMode = true
        this.album = album
        gaplessTracks = tracks.sortedBy { it.index }
        activeTrackIndex = 0

        val items = gaplessTracks.mapNotNull { track ->
            if (track.hlsUrl.isNotEmpty()) MediaItem.fromUri(track.hlsUrl) else null
        }

        val exo = getPlayer()
        exo.setMediaItems(items)
        exo.prepare()
    }

    override fun loadHls(hlsUrl: String) {
        isGaplessMode = false
        val exo = getPlayer()
        exo.setMediaItem(MediaItem.fromUri(hlsUrl))
        exo.prepare()
    }

    override fun setTrackMap(tracks: Array<GaplessTrack>) {
        gaplessTracks = tracks.sortedBy { it.index }
        activeTrackIndex = minOf(activeTrackIndex, maxOf(0, gaplessTracks.size - 1))
    }

    override fun getActiveTrackIndex(): Double = activeTrackIndex.toDouble()

    override fun getTrackProgress(): TrackProgress {
        val position = currentTime()
        if (!isGaplessMode || activeTrackIndex >= gaplessTracks.size) {
            return TrackProgress(position, duration(), position)
        }
        val track = gaplessTracks[activeTrackIndex]
        val trackDuration = if (track.duration > 0) track.duration else duration()
        return TrackProgress(position, trackDuration, position)
    }

    override fun seekToTrack(index: Double) {
        val idx = index.toInt()
        if (idx < 0 || idx >= gaplessTracks.size) return
        getPlayer().seekTo(idx, 0)
        activeTrackIndex = idx
    }

    override fun skipToNextTrack() {
        if (!isGaplessMode || activeTrackIndex + 1 >= gaplessTracks.size) return
        seekToTrack((activeTrackIndex + 1).toDouble())
        play()
    }

    override fun skipToPreviousTrack() {
        if (!isGaplessMode || gaplessTracks.isEmpty()) {
            previous()
            return
        }
        if (currentTime() > 3) {
            seek(0.0)
        } else if (activeTrackIndex > 0) {
            seekToTrack((activeTrackIndex - 1).toDouble())
            play()
        } else {
            seek(0.0)
        }
    }

    // MARK: - Legacy

    override fun load(urlString: String) {
        isGaplessMode = false
        gaplessTracks = emptyList()
        album = null
        legacyUrls = listOf(urlString)
        legacyIndex = 0

        val exo = getPlayer()
        exo.setMediaItem(MediaItem.fromUri(urlString))
        exo.prepare()
    }

    override fun loadQueue(urls: Array<String>) {
        isGaplessMode = false
        gaplessTracks = emptyList()
        album = null
        legacyUrls = urls.toList()
        legacyIndex = 0

        val exo = getPlayer()
        val items = urls.map { MediaItem.fromUri(it) }
        exo.setMediaItems(items)
        exo.prepare()
    }

    // MARK: - Transport

    override fun play() {
        pendingPlay = true
        val exo = getPlayer()
        exo.playWhenReady = true
        if (exo.playbackState == Player.STATE_IDLE) {
            exo.prepare()
        }
    }

    override fun pause() {
        pendingPlay = false
        getPlayer().playWhenReady = false
        getPlayer().pause()
    }

    override fun stop() {
        val exo = getPlayer()
        exo.pause()
        exo.seekTo(0)
    }

    override fun next() {
        if (isGaplessMode) {
            skipToNextTrack()
        } else {
            getPlayer().seekToNextMediaItem()
            legacyIndex = minOf(legacyIndex + 1, legacyUrls.size - 1)
        }
    }

    override fun previous() {
        if (isGaplessMode) {
            skipToPreviousTrack()
        } else if (legacyIndex > 0) {
            legacyIndex--
            getPlayer().seekToPreviousMediaItem()
        }
    }

    override fun seek(seconds: Double) {
        val player = getPlayer()
        val positionMs = (seconds.coerceAtLeast(0.0) * 1000).toLong()
        val maxPosition = player.duration.coerceAtLeast(0L)
        player.seekTo(minOf(positionMs, maxPosition))
    }

    override fun isPlaying(): Boolean = getPlayer().isPlaying

    override fun duration(): Double {
        val d = getPlayer().duration
        if (d > 0) return d / 1000.0
        if (isGaplessMode && activeTrackIndex < gaplessTracks.size) {
            return gaplessTracks[activeTrackIndex].duration
        }
        return 0.0
    }

    override fun currentTime(): Double = getPlayer().currentPosition / 1000.0

    override fun currentIndexValue(): Double {
        return if (isGaplessMode) activeTrackIndex.toDouble() else legacyIndex.toDouble()
    }

    // MARK: - Volume

    override fun setVolume(value: Double) {
        val clamped = value.coerceIn(0.0, 1.0)
        getPlayer().volume = clamped.toFloat()
        if (clamped > 0) {
            previousVolume = clamped.toFloat()
            isMuted = false
        }
    }

    override fun volume(): Double = getPlayer().volume.toDouble()

    override fun increaseVolume(step: Double) {
        val actualStep = if (step == 0.0) 0.1 else step
        setVolume(getPlayer().volume + actualStep)
    }

    override fun decreaseVolume(step: Double) {
        val actualStep = if (step == 0.0) 0.1 else step
        setVolume(getPlayer().volume - actualStep)
    }

    override fun mute() {
        if (!isMuted) {
            previousVolume = getPlayer().volume
            getPlayer().volume = 0f
            isMuted = true
        }
    }

    override fun unmute() {
        if (isMuted) {
            getPlayer().volume = if (previousVolume == 0f) 1f else previousVolume
            isMuted = false
        }
    }

    override fun toggleMute() {
        if (isMuted) unmute() else mute()
    }

    override fun isMutedValue(): Boolean = isMuted

    // MARK: - Events

    override fun onTrackEnd(callback: () -> Unit): () -> Unit {
        val id = UUID.randomUUID()
        trackEndListeners[id] = callback
        return { trackEndListeners.remove(id) }
    }

    override fun onActiveTrackChanged(callback: () -> Unit): () -> Unit {
        val id = UUID.randomUUID()
        activeTrackChangedListeners[id] = callback
        return { activeTrackChangedListeners.remove(id) }
    }

    override fun onPlaybackQueueEnded(callback: () -> Unit): () -> Unit {
        val id = UUID.randomUUID()
        queueEndedListeners[id] = callback
        return { queueEndedListeners.remove(id) }
    }
}
