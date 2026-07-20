package com.margelo.nitro.mynativeaudio

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import com.margelo.nitro.NitroModules
import java.util.UUID
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference

class MyNativeAudio : HybridMyNativeAudioSpec() {

    private val mainHandler = Handler(Looper.getMainLooper())

    private var isGaplessMode = false
    private var album: AlbumMetadata? = null
    private var gaplessTracks: List<GaplessTrack> = emptyList()
    private var activeTrackIndex = 0

    private var queueUrls: MutableList<String> = mutableListOf()
    private var legacyIndex = 0

    private var previousVolume = 1f
    private var isMuted = false
    private var pendingPlay = false
    private var playWhenReadyFlag = false
    private var repeatModeValue = "off"
    private var lastState = "idle"
    private var seekGuardUntilElapsedMs = 0L
    private var seekGeneration = 0

    private val trackEndListeners = mutableMapOf<UUID, () -> Unit>()
    private val activeTrackChangedListeners = mutableMapOf<UUID, () -> Unit>()
    private val queueEndedListeners = mutableMapOf<UUID, () -> Unit>()
    private val playbackStateListeners = mutableMapOf<UUID, () -> Unit>()
    private val playbackErrorListeners = mutableMapOf<UUID, () -> Unit>()
    private val remoteCommandListeners = mutableMapOf<UUID, () -> Unit>()
    @Volatile private var lastErrorMessage = ""
    @Volatile private var lastRemoteCommand = ""
    @Volatile private var lastRemoteValue = 0.0

    companion object {
        @Volatile
        private var sharedPlayer: ExoPlayer? = null

        @Volatile
        private var instance: MyNativeAudio? = null

        private val mainHandler = Handler(Looper.getMainLooper())

        fun getSharedPlayer(context: Context): ExoPlayer {
            val existing = sharedPlayer
            if (existing != null) return existing
            return runOnMainThread {
                val again = sharedPlayer
                if (again != null) return@runOnMainThread again
                val created = ExoPlayer.Builder(context.applicationContext)
                    .setLooper(Looper.getMainLooper())
                    .build()
                sharedPlayer = created
                created
            }
        }

        fun sharedPlayerOrNull(): ExoPlayer? = sharedPlayer

        fun notifyRemote(command: String, value: Double = 0.0) {
            instance?.emitRemote(command, value)
        }

        /** True briefly after app/notification seeks — MediaSession must not toggle pause. */
        fun isSeekGuarded(): Boolean {
            return SystemClock.elapsedRealtime() < (instance?.seekGuardUntilElapsedMs ?: 0L)
        }

        fun <T> runOnMainThread(block: () -> T): T {
            if (Looper.myLooper() == Looper.getMainLooper()) {
                return block()
            }
            val result = AtomicReference<T>()
            val error = AtomicReference<Throwable>()
            val latch = CountDownLatch(1)
            mainHandler.post {
                try {
                    result.set(block())
                } catch (t: Throwable) {
                    error.set(t)
                } finally {
                    latch.countDown()
                }
            }
            if (!latch.await(5, TimeUnit.SECONDS)) {
                throw IllegalStateException("Timed out waiting for main thread ExoPlayer call")
            }
            error.get()?.let { throw it }
            @Suppress("UNCHECKED_CAST")
            return result.get() as T
        }
    }

    init {
        instance = this
    }

    private fun <T> onMain(block: () -> T): T = runOnMainThread(block)

    private fun requireContext(): Context {
        return NitroModules.applicationContext?.applicationContext
            ?: throw IllegalStateException("React application context is not available")
    }

    private var listenerAttached = false

    private fun ensureListener(exo: ExoPlayer) {
        if (listenerAttached) return
        listenerAttached = true
        exo.addListener(object : Player.Listener {
            override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) {
                val newIndex = exo.currentMediaItemIndex
                if (newIndex < 0 || newIndex == activeTrackIndex) return

                val oldIndex = activeTrackIndex
                activeTrackIndex = newIndex
                legacyIndex = newIndex

                val isAutoAdvance = reason == Player.MEDIA_ITEM_TRANSITION_REASON_AUTO
                if (isAutoAdvance && newIndex > oldIndex) {
                    trackEndListeners.values.forEach { it.invoke() }
                }
                activeTrackChangedListeners.values.forEach { it.invoke() }
            }

            override fun onPlaybackStateChanged(state: Int) {
                if (state == Player.STATE_READY && pendingPlay) {
                    exo.playWhenReady = true
                }
                if (state == Player.STATE_ENDED) {
                    when (repeatModeValue) {
                        "track" -> {
                            exo.seekTo(0)
                            exo.playWhenReady = true
                        }
                        "queue" -> {
                            if (exo.hasNextMediaItem()) {
                                exo.seekToNextMediaItem()
                            } else {
                                exo.seekTo(0, 0)
                                exo.playWhenReady = true
                            }
                        }
                        else -> {
                            mainHandler.post {
                                val last = if (isGaplessMode) {
                                    activeTrackIndex >= gaplessTracks.size - 1
                                } else {
                                    activeTrackIndex >= queueUrls.size - 1 || queueUrls.isEmpty()
                                }
                                if (last) {
                                    queueEndedListeners.values.forEach { it.invoke() }
                                }
                                if (!isGaplessMode) {
                                    trackEndListeners.values.forEach { it.invoke() }
                                }
                            }
                        }
                    }
                }
                emitState(mapPlayerState(exo))
            }

            override fun onIsPlayingChanged(isPlaying: Boolean) {
                emitState(mapPlayerState(exo))
            }

            override fun onPlayerError(error: PlaybackException) {
                emitState("error")
                lastErrorMessage = error.message ?: "Playback error"
                playbackErrorListeners.values.forEach { it.invoke() }
            }
        })
    }

    private fun withPlayer(block: (ExoPlayer) -> Unit) {
        onMain {
            val exo = getSharedPlayer(requireContext())
            ensureListener(exo)
            block(exo)
        }
    }

    private fun <T> withPlayerValue(block: (ExoPlayer) -> T): T {
        return onMain {
            val exo = getSharedPlayer(requireContext())
            ensureListener(exo)
            block(exo)
        }
    }

    private fun ensureServiceStarted(context: Context) {
        try {
            val intent = Intent(context, MusicService::class.java)
            context.startForegroundService(intent)
        } catch (_: Exception) {
            try {
                context.startService(Intent(context, MusicService::class.java))
            } catch (_: Exception) {
            }
        }
    }

    private fun mapPlayerState(exo: ExoPlayer): String {
        if (exo.playerError != null) return "error"
        return when (exo.playbackState) {
            Player.STATE_IDLE -> "idle"
            Player.STATE_BUFFERING -> "buffering"
            Player.STATE_ENDED -> "ended"
            Player.STATE_READY -> if (exo.isPlaying) "playing" else if (exo.playWhenReady) "buffering" else "paused"
            else -> "idle"
        }
    }

    private fun emitState(state: String) {
        if (state == lastState) return
        lastState = state
        playbackStateListeners.values.forEach { it.invoke() }
    }

    private fun emitRemote(command: String, value: Double) {
        lastRemoteCommand = command
        lastRemoteValue = value
        remoteCommandListeners.values.forEach { it.invoke() }
    }

    // MARK: - Gapless

    override fun loadAlbum(album: AlbumMetadata, tracks: Array<GaplessTrack>) {
        isGaplessMode = true
        this.album = album
        gaplessTracks = tracks.sortedBy { it.index }
        activeTrackIndex = 0
        queueUrls = gaplessTracks.map { it.hlsUrl }.filter { it.isNotEmpty() }.toMutableList()

        val items = gaplessTracks.mapNotNull { track ->
            if (track.hlsUrl.isEmpty()) return@mapNotNull null
            mediaItemFor(
                url = track.hlsUrl,
                id = track.id,
                title = track.title,
                artist = track.artist.ifEmpty { album.artist },
                artworkUrl = track.artwork.ifEmpty { album.coverUrl },
                durationSec = track.duration
            )
        }
        withPlayer { exo ->
            exo.setMediaItems(items)
            exo.prepare()
            emitState(mapPlayerState(exo))
        }
    }

    private fun mediaItemFor(
        url: String,
        id: String = url,
        title: String = "",
        artist: String = "",
        artworkUrl: String = "",
        durationSec: Double = 0.0
    ): MediaItem {
        val metadata = MediaMetadata.Builder()
            .setTitle(title.ifEmpty { "My Native Audio" })
            .setArtist(artist.ifEmpty { "Unknown artist" })
            .setIsBrowsable(false)
            .setIsPlayable(true)
            .apply {
                if (artworkUrl.isNotEmpty()) {
                    setArtworkUri(Uri.parse(artworkUrl))
                }
                if (durationSec > 0) {
                    setDurationMs((durationSec * 1000).toLong())
                }
            }
            .build()

        return MediaItem.Builder()
            .setMediaId(id)
            .setUri(url)
            .setMediaMetadata(metadata)
            .build()
    }

    override fun loadHls(hlsUrl: String) {
        isGaplessMode = false
        gaplessTracks = emptyList()
        queueUrls = mutableListOf(hlsUrl)
        activeTrackIndex = 0
        legacyIndex = 0
        withPlayer { exo ->
            exo.setMediaItem(MediaItem.fromUri(hlsUrl))
            exo.prepare()
            emitState(mapPlayerState(exo))
        }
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
        val size = if (isGaplessMode) gaplessTracks.size else queueUrls.size
        if (idx < 0 || idx >= size) return

        val changed = activeTrackIndex != idx
        activeTrackIndex = idx
        legacyIndex = idx
        withPlayer { exo -> exo.seekTo(idx, 0) }
        if (changed) {
            activeTrackChangedListeners.values.forEach { it.invoke() }
        }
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
        queueUrls = mutableListOf(urlString)
        legacyIndex = 0
        activeTrackIndex = 0

        withPlayer { exo ->
            exo.setMediaItem(MediaItem.fromUri(urlString))
            exo.prepare()
            emitState(mapPlayerState(exo))
        }
    }

    override fun loadQueue(urls: Array<String>) {
        setQueueUrls(urls, 0.0)
    }

    // MARK: - RNTP queue

    override fun setQueueUrls(urls: Array<String>, startIndex: Double) {
        isGaplessMode = false
        gaplessTracks = emptyList()
        album = null
        queueUrls = urls.toMutableList()
        val start = startIndex.toInt().coerceIn(0, maxOf(0, queueUrls.size - 1))
        activeTrackIndex = start
        legacyIndex = start

        withPlayer { exo ->
            if (queueUrls.isEmpty()) {
                exo.clearMediaItems()
                emitState("idle")
            } else {
                exo.setMediaItems(queueUrls.map { mediaItemFor(it) }, start, 0L)
                exo.prepare()
                emitState(mapPlayerState(exo))
            }
        }
        activeTrackChangedListeners.values.forEach { it.invoke() }
    }

    override fun addUrls(urls: Array<String>, insertBeforeIndex: Double) {
        if (urls.isEmpty()) return
        val insertAt = insertBeforeIndex.toInt().coerceIn(0, queueUrls.size)
        queueUrls.addAll(insertAt, urls.toList())
        isGaplessMode = false

        withPlayer { exo ->
            val items = urls.map { mediaItemFor(it) }
            if (exo.mediaItemCount == 0) {
                exo.setMediaItems(items)
                exo.prepare()
            } else {
                exo.addMediaItems(insertAt, items)
            }
            emitState(mapPlayerState(exo))
        }
    }

    override fun removeIndexes(indexes: DoubleArray) {
        val remove = indexes.map { it.toInt() }.sortedDescending().distinct()
        withPlayer { exo ->
            for (index in remove) {
                if (index in queueUrls.indices) {
                    queueUrls.removeAt(index)
                    if (index < exo.mediaItemCount) {
                        exo.removeMediaItem(index)
                    }
                }
            }
            activeTrackIndex = exo.currentMediaItemIndex.coerceAtLeast(0)
            legacyIndex = activeTrackIndex
            emitState(mapPlayerState(exo))
        }
    }

    override fun moveTrack(fromIndex: Double, toIndex: Double) {
        val from = fromIndex.toInt()
        val to = toIndex.toInt()
        if (from !in queueUrls.indices || to !in queueUrls.indices) return
        val url = queueUrls.removeAt(from)
        queueUrls.add(to, url)
        withPlayer { exo ->
            exo.moveMediaItem(from, to)
            activeTrackIndex = exo.currentMediaItemIndex
            legacyIndex = activeTrackIndex
        }
    }

    override fun resetQueue() {
        isGaplessMode = false
        gaplessTracks = emptyList()
        album = null
        queueUrls.clear()
        activeTrackIndex = 0
        legacyIndex = 0
        pendingPlay = false
        playWhenReadyFlag = false
        withPlayer { exo ->
            exo.stop()
            exo.clearMediaItems()
            emitState("idle")
        }
    }

    override fun skipTo(index: Double) {
        seekToTrack(index)
        play()
    }

    override fun removeUpcomingTracks() {
        withPlayer { exo ->
            val active = exo.currentMediaItemIndex
            if (active < 0) return@withPlayer
            while (queueUrls.size > active + 1) {
                queueUrls.removeAt(queueUrls.lastIndex)
            }
            while (exo.mediaItemCount > active + 1) {
                exo.removeMediaItem(exo.mediaItemCount - 1)
            }
        }
    }

    // MARK: - Transport

    override fun play() {
        pendingPlay = true
        playWhenReadyFlag = true
        ensureServiceStarted(requireContext())
        withPlayer { exo ->
            exo.playWhenReady = true
            if (exo.playbackState == Player.STATE_IDLE) {
                exo.prepare()
            }
            exo.play()
            emitState(mapPlayerState(exo))
        }
    }

    override fun pause() {
        pendingPlay = false
        playWhenReadyFlag = false
        withPlayer { exo ->
            exo.playWhenReady = false
            exo.pause()
            emitState(mapPlayerState(exo))
        }
    }

    override fun stop() {
        pendingPlay = false
        playWhenReadyFlag = false
        withPlayer { exo ->
            exo.pause()
            exo.seekTo(0)
            emitState("stopped")
        }
    }

    override fun next() {
        val advanced = withPlayerValue { exo ->
            if (exo.hasNextMediaItem()) {
                exo.seekToNextMediaItem()
                activeTrackIndex = exo.currentMediaItemIndex
                legacyIndex = activeTrackIndex
                activeTrackChangedListeners.values.forEach { it.invoke() }
                true
            } else {
                false
            }
        }
        if (advanced) {
            play()
        } else if (isGaplessMode) {
            skipToNextTrack()
        }
    }

    override fun previous() {
        if (isGaplessMode) {
            skipToPreviousTrack()
            return
        }
        if (currentTime() > 3) {
            seek(0.0)
            return
        }
        withPlayer { exo ->
            if (exo.hasPreviousMediaItem()) {
                exo.seekToPreviousMediaItem()
                activeTrackIndex = exo.currentMediaItemIndex
                legacyIndex = activeTrackIndex
                activeTrackChangedListeners.values.forEach { it.invoke() }
            }
        }
        play()
    }

    override fun seek(seconds: Double) {
        withPlayer { player ->
            val shouldResume =
                playWhenReadyFlag || player.playWhenReady || player.isPlaying || pendingPlay
            seekGeneration += 1
            val generation = seekGeneration
            seekGuardUntilElapsedMs = SystemClock.elapsedRealtime() + 1800L
            if (shouldResume) {
                playWhenReadyFlag = true
                pendingPlay = true
            }
            val positionMs = (seconds.coerceAtLeast(0.0) * 1000).toLong()
            val maxPosition = player.duration.coerceAtLeast(0L)
            if (maxPosition > 0) {
                player.seekTo(minOf(positionMs, maxPosition))
            } else {
                player.seekTo(positionMs)
            }
            resumePlaybackAfterSeek(player, shouldResume, generation)
            // Exo/HLS may drop playWhenReady or lag after seek — retry.
            mainHandler.postDelayed({
                resumePlaybackAfterSeek(sharedPlayerOrNull() ?: return@postDelayed, shouldResume, generation)
            }, 200)
            mainHandler.postDelayed({
                resumePlaybackAfterSeek(sharedPlayerOrNull() ?: return@postDelayed, shouldResume, generation)
            }, 550)
        }
    }

    private fun resumePlaybackAfterSeek(
        player: ExoPlayer,
        shouldResume: Boolean,
        generation: Int
    ) {
        if (generation != seekGeneration) return
        if (!shouldResume && !playWhenReadyFlag && !pendingPlay) {
            emitState(mapPlayerState(player))
            return
        }
        playWhenReadyFlag = true
        pendingPlay = true
        player.playWhenReady = true
        player.play()
        MusicService.updatePlayWhenReady(true)
        emitState(mapPlayerState(player))
    }

    override fun isPlaying(): Boolean = withPlayerValue { it.isPlaying }

    override fun duration(): Double = withPlayerValue { exo ->
        val d = exo.duration
        if (d > 0) d / 1000.0
        else if (isGaplessMode && activeTrackIndex < gaplessTracks.size) {
            gaplessTracks[activeTrackIndex].duration
        } else {
            0.0
        }
    }

    override fun currentTime(): Double = withPlayerValue { it.currentPosition / 1000.0 }

    override fun currentIndexValue(): Double = activeTrackIndex.toDouble()

    override fun buffered(): Double = withPlayerValue { exo ->
        val buffered = exo.bufferedPosition
        if (buffered > 0) buffered / 1000.0 else 0.0
    }

    override fun getPlaybackStateValue(): String = withPlayerValue { mapPlayerState(it) }

    override fun getPlayWhenReady(): Boolean = playWhenReadyFlag

    override fun setPlayWhenReady(value: Boolean) {
        playWhenReadyFlag = value
        pendingPlay = value
        withPlayer { exo ->
            exo.playWhenReady = value
            emitState(mapPlayerState(exo))
        }
    }

    override fun getRate(): Double = withPlayerValue { it.playbackParameters.speed.toDouble() }

    override fun setRate(rate: Double) {
        withPlayer { it.setPlaybackSpeed(rate.toFloat().coerceIn(0.25f, 3.0f)) }
    }

    override fun getRepeatModeValue(): String = repeatModeValue

    override fun setRepeatModeValue(mode: String) {
        repeatModeValue = mode
        withPlayer { exo ->
            exo.repeatMode = when (mode) {
                "track" -> Player.REPEAT_MODE_ONE
                "queue" -> Player.REPEAT_MODE_ALL
                else -> Player.REPEAT_MODE_OFF
            }
        }
    }

    override fun retry() {
        withPlayer { it.prepare() }
        if (playWhenReadyFlag) {
            play()
        }
    }

    // MARK: - Crossfade extension (iOS implements; Android stores for API parity)

    private var crossfadeDurationSeconds: Double = 0.0

    override fun setCrossfadeDuration(seconds: Double) {
        crossfadeDurationSeconds = seconds.coerceAtLeast(0.0)
    }

    override fun getCrossfadeDuration(): Double = crossfadeDurationSeconds

    // MARK: - Volume

    override fun setVolume(value: Double) {
        val clamped = value.coerceIn(0.0, 1.0).toFloat()
        withPlayer { it.volume = clamped }
        if (clamped > 0) {
            previousVolume = clamped
            isMuted = false
        }
    }

    override fun volume(): Double = withPlayerValue { it.volume.toDouble() }

    override fun increaseVolume(step: Double) {
        val actualStep = if (step == 0.0) 0.1 else step
        setVolume(volume() + actualStep)
    }

    override fun decreaseVolume(step: Double) {
        val actualStep = if (step == 0.0) 0.1 else step
        setVolume(volume() - actualStep)
    }

    override fun mute() {
        if (!isMuted) {
            previousVolume = withPlayerValue { it.volume }
            withPlayer { it.volume = 0f }
            isMuted = true
        }
    }

    override fun unmute() {
        if (isMuted) {
            val restore = if (previousVolume == 0f) 1f else previousVolume
            withPlayer { it.volume = restore }
            isMuted = false
        }
    }

    override fun toggleMute() {
        if (isMuted) unmute() else mute()
    }

    override fun isMutedValue(): Boolean = isMuted

    override fun updateNowPlayingMetadata(
        title: String,
        artist: String,
        artworkUrl: String,
        duration: Double
    ) {
        MusicService.updateMetadata(title, artist, artworkUrl, duration)
    }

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

    override fun onPlaybackStateChanged(callback: () -> Unit): () -> Unit {
        val id = UUID.randomUUID()
        playbackStateListeners[id] = callback
        return { playbackStateListeners.remove(id) }
    }

    override fun onPlaybackError(callback: () -> Unit): () -> Unit {
        val id = UUID.randomUUID()
        playbackErrorListeners[id] = callback
        return { playbackErrorListeners.remove(id) }
    }

    override fun onRemoteCommand(callback: () -> Unit): () -> Unit {
        val id = UUID.randomUUID()
        remoteCommandListeners[id] = callback
        return { remoteCommandListeners.remove(id) }
    }

    override fun getLastErrorMessage(): String = lastErrorMessage

    override fun getLastRemoteCommand(): String = lastRemoteCommand

    override fun getLastRemoteValue(): Double = lastRemoteValue
}
