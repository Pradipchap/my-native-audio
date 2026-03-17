package com.margelo.nitro.mynativeaudio
import android.content.Context
import androidx.media3.common.MediaItem
import androidx.media3.exoplayer.ExoPlayer
import java.util.UUID

class MyNativeAudio(context: Context) {

    companion object {
        lateinit var shared: MyNativeAudio
    }

    private val player: ExoPlayer = ExoPlayer.Builder(context).build()

    private val tracks = mutableListOf<String>()
    private var currentIndex: Double = 0.0

    private var previousVolume: Float = 1f
    private var isMuted = false

    private val trackEndListeners = mutableMapOf<UUID, () -> Unit>()

    init {

        shared = this

        player.addListener(object : androidx.media3.common.Player.Listener {

            override fun onPlaybackStateChanged(state: Int) {

                if (state == ExoPlayer.STATE_ENDED) {

                    trackEndListeners.values.forEach {
                        it.invoke()
                    }
                }
            }
        })
    }

    // Track end listener

    fun onTrackEnd(callback: () -> Unit): () -> Unit {

        val id = UUID.randomUUID()
        trackEndListeners[id] = callback

        return {
            trackEndListeners.remove(id)
        }
    }

    // Queue

    fun load(urlString: String) {

        tracks.clear()
        tracks.add(urlString)

        currentIndex = 0.0

        val item = MediaItem.fromUri(urlString)

        player.setMediaItem(item)
        player.prepare()
    }

    fun loadQueue(urls: List<String>) {

        tracks.clear()
        tracks.addAll(urls)

        currentIndex = 0.0

        val items = urls.map { MediaItem.fromUri(it) }

        player.setMediaItems(items)
        player.prepare()
    }

    // Controls

    fun play() {
        player.play()
    }

    fun pause() {
        player.pause()
    }

    fun stop() {
        player.pause()
        player.seekTo(0)
    }

    fun next() {
        player.seekToNext()
        currentIndex++
    }

    fun previous() {

        if (currentIndex > 0) {
            currentIndex--
            player.seekTo(currentIndex.toInt(), 0)
        }
    }

    fun seek(seconds: Double) {

        player.seekTo((seconds * 1000).toLong())
    }

    // Playback info

    fun isPlaying(): Boolean {
        return player.isPlaying
    }

    fun duration(): Double {

        val d = player.duration

        return if (d <= 0) 0.0 else d / 1000.0
    }

    fun currentTime(): Double {

        return player.currentPosition / 1000.0
    }

    fun currentIndexValue(): Double {

        return currentIndex
    }

    // Volume

    fun setVolume(value: Double) {

        val clamped = value.coerceIn(0.0, 1.0)

        player.volume = clamped.toFloat()

        if (clamped > 0) {

            previousVolume = clamped.toFloat()
            isMuted = false
        }
    }

    fun volume(): Double {
        return player.volume.toDouble()
    }

    fun increaseVolume(step: Double) {

        val actualStep = if (step == 0.0) 0.1 else step

        setVolume(player.volume + actualStep)
    }

    fun decreaseVolume(step: Double) {

        val actualStep = if (step == 0.0) 0.1 else step

        setVolume(player.volume - actualStep)
    }

    fun mute() {

        if (!isMuted) {

            previousVolume = player.volume
            player.volume = 0f
            isMuted = true
        }
    }

    fun unmute() {

        if (isMuted) {

            player.volume = if (previousVolume == 0f) 1f else previousVolume
            isMuted = false
        }
    }

    fun toggleMute() {

        if (isMuted) unmute() else mute()
    }

    fun isMutedValue(): Boolean {

        return isMuted
    }
}