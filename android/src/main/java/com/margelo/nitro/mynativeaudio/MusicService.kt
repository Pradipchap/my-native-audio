package com.margelo.nitro.mynativeaudio

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.support.v4.media.session.MediaSessionCompat
import androidx.core.app.NotificationCompat
import androidx.media.app.NotificationCompat as MediaNotificationCompat
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaSessionService
import androidx.media3.session.SessionCommand
import androidx.media3.session.SessionResult
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors
import java.util.concurrent.Future
import java.util.concurrent.atomic.AtomicInteger

@UnstableApi
class MusicService : MediaSessionService() {

    private var mediaSession: MediaSession? = null
    private val mainHandler = Handler(Looper.getMainLooper())
    private var progressTicker: Runnable? = null

    override fun onCreate() {
        super.onCreate()
        instance = this
        createNotificationChannel()
        // MUST run before anything that could delay; Android kills the app otherwise.
        startForegroundWithControls()

        MyNativeAudio.runOnMainThread {
            val player = MyNativeAudio.getSharedPlayer(applicationContext)
            mediaSession = MediaSession.Builder(this, player)
                .setId("MyNativeAudioSession")
                .setCallback(RemoteCallback())
                .build()

            player.addListener(object : Player.Listener {
                override fun onIsPlayingChanged(isPlaying: Boolean) {
                    cachedIsPlaying = isPlaying
                    cachedPlayWhenReady = player.playWhenReady
                    updateNotification()
                    syncProgressTicker(player.playWhenReady)
                }

                override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) {
                    val metadata = mediaItem?.mediaMetadata
                    val title = metadata?.title?.toString().orEmpty()
                    val artist = metadata?.artist?.toString().orEmpty()
                    if (title.isNotEmpty()) {
                        cachedTitle = title
                        if (currentTitle.isEmpty()) currentTitle = title
                    }
                    if (artist.isNotEmpty()) {
                        cachedArtist = artist
                        if (currentArtist.isEmpty()) currentArtist = artist
                    }
                    val artwork = metadata?.artworkUri?.toString().orEmpty()
                    if (artwork.isNotEmpty() && artwork != currentArtworkUrl) {
                        loadArtwork(artwork)
                    }
                    val durationMs = metadata?.durationMs
                    if (durationMs != null && durationMs > 0) {
                        currentDurationMs = durationMs
                    }
                    updateNotification()
                }

                override fun onPlaybackStateChanged(playbackState: Int) {
                    cachedIsPlaying = player.isPlaying
                    cachedPlayWhenReady = player.playWhenReady
                    updateNotification()
                    syncProgressTicker(player.playWhenReady)
                }

                override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) {
                    cachedPlayWhenReady = playWhenReady
                    cachedIsPlaying = player.isPlaying
                    updateNotification()
                    syncProgressTicker(playWhenReady)
                }

                override fun onPositionDiscontinuity(
                    oldPosition: Player.PositionInfo,
                    newPosition: Player.PositionInfo,
                    reason: Int
                ) {
                    // Do not notifyRemote("seek") here — JS re-seeking causes feedback loops
                    // with MediaSession scrub / HLS seek adjustments.
                    if (reason == Player.DISCONTINUITY_REASON_SEEK ||
                        reason == Player.DISCONTINUITY_REASON_SEEK_ADJUSTMENT
                    ) {
                        updateNotification()
                    }
                }
            })

            cachedIsPlaying = player.isPlaying
            cachedPlayWhenReady = player.playWhenReady
            updateNotification()
            syncProgressTicker(player.playWhenReady)
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        // Always satisfy the foreground contract first (no ExoPlayer reads here).
        startForegroundWithControls()

        when (intent?.action) {
            ACTION_PLAY -> {
                MyNativeAudio.notifyRemote("play")
                MyNativeAudio.runOnMainThread {
                    MyNativeAudio.sharedPlayerOrNull()?.let {
                        it.playWhenReady = true
                        it.play()
                        cachedIsPlaying = it.isPlaying
                        cachedPlayWhenReady = true
                    }
                }
            }
            ACTION_PAUSE -> {
                MyNativeAudio.notifyRemote("pause")
                MyNativeAudio.runOnMainThread {
                    MyNativeAudio.sharedPlayerOrNull()?.let {
                        it.playWhenReady = false
                        it.pause()
                        cachedIsPlaying = false
                        cachedPlayWhenReady = false
                    }
                }
            }
            ACTION_NEXT -> {
                // Gapless-safe: advance within the existing Exo playlist only.
                MyNativeAudio.notifyRemote("next")
                MyNativeAudio.runOnMainThread {
                    MyNativeAudio.sharedPlayerOrNull()?.let { player ->
                        if (player.hasNextMediaItem()) player.seekToNextMediaItem()
                    }
                }
            }
            ACTION_PREV -> {
                // Gapless-safe: seek-in-item or previous media item — never rebuild playlist.
                MyNativeAudio.notifyRemote("previous")
                MyNativeAudio.runOnMainThread {
                    MyNativeAudio.sharedPlayerOrNull()?.let { player ->
                        if (player.currentPosition > 3000L) {
                            player.seekTo(0)
                        } else if (player.hasPreviousMediaItem()) {
                            player.seekToPreviousMediaItem()
                        } else {
                            player.seekTo(0)
                        }
                    }
                }
            }
        }

        mainHandler.post { updateNotification() }
        super.onStartCommand(intent, flags, startId)
        return START_STICKY
    }

    override fun onUpdateNotification(
        session: MediaSession,
        startInForegroundRequired: Boolean
    ) {
        // Keep our MediaStyle notification with explicit prev/play/next actions.
        // Never touch ExoPlayer here — use cached fields only.
        startForegroundWithControls()
    }

    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaSession? {
        return mediaSession
    }

    override fun onDestroy() {
        stopProgressTicker()
        artworkLoadGeneration.incrementAndGet()
        artworkLoadFuture?.cancel(true)
        artworkLoadFuture = null
        instance = null
        mediaSession?.run {
            release()
            mediaSession = null
        }
        super.onDestroy()
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        MyNativeAudio.runOnMainThread {
            val player = mediaSession?.player
            if (player == null || !player.playWhenReady || player.mediaItemCount == 0) {
                stopSelf()
            }
        }
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "Playback",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "Audio playback controls"
                setShowBadge(false)
            }
            getSystemService(NotificationManager::class.java)
                .createNotificationChannel(channel)
        }
    }

    private fun startForegroundWithControls() {
        val notification = buildNotificationFromCache()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(
                NOTIFICATION_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
            )
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }
    }

    private fun updateNotification() {
        if (Looper.myLooper() != Looper.getMainLooper()) {
            mainHandler.post { updateNotification() }
            return
        }
        val manager = getSystemService(NotificationManager::class.java)
        manager.notify(NOTIFICATION_ID, buildNotificationFromCache())
    }

    private fun syncProgressTicker(isPlaying: Boolean) {
        if (isPlaying) {
            startProgressTicker()
        } else {
            stopProgressTicker()
        }
    }

    private fun startProgressTicker() {
        stopProgressTicker()
        val ticker = object : Runnable {
            override fun run() {
                updateNotification()
                mainHandler.postDelayed(this, PROGRESS_TICK_MS)
            }
        }
        progressTicker = ticker
        mainHandler.postDelayed(ticker, PROGRESS_TICK_MS)
    }

    private fun stopProgressTicker() {
        progressTicker?.let { mainHandler.removeCallbacks(it) }
        progressTicker = null
    }

    private fun contentPendingIntent(): PendingIntent? {
        val launchIntent = packageManager.getLaunchIntentForPackage(packageName) ?: return null
        launchIntent.flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        return PendingIntent.getActivity(this, 0, launchIntent, flags)
    }

    /** Never reads ExoPlayer playlist structure — position read is metadata-only. */
    private fun buildNotificationFromCache(): Notification {
        // Use playWhenReady for button state so brief buffering does not flip Play/Pause.
        val showAsPlaying = cachedPlayWhenReady
        val title = currentTitle.ifEmpty {
            cachedTitle.ifEmpty { "My Native Audio" }
        }
        val artist = currentArtist.ifEmpty {
            cachedArtist.ifEmpty { "Playing" }
        }

        val style = MediaNotificationCompat.MediaStyle()
            .setShowActionsInCompactView(0, 1, 2)
        // Media3 1.9 exposes platformToken (not sessionCompatToken).
        mediaSession?.platformToken?.let { platformToken ->
            style.setMediaSession(MediaSessionCompat.Token.fromToken(platformToken))
        }

        val builder = NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle(title)
            .setContentText(artist)
            .setSmallIcon(android.R.drawable.ic_media_play)
            .setOngoing(showAsPlaying)
            .setOnlyAlertOnce(true)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setCategory(NotificationCompat.CATEGORY_TRANSPORT)
            .setContentIntent(contentPendingIntent())
            .setShowWhen(false)
            .addAction(
                android.R.drawable.ic_media_previous,
                "Previous",
                actionPendingIntent(ACTION_PREV)
            )
            .addAction(
                if (showAsPlaying) android.R.drawable.ic_media_pause else android.R.drawable.ic_media_play,
                if (showAsPlaying) "Pause" else "Play",
                actionPendingIntent(if (showAsPlaying) ACTION_PAUSE else ACTION_PLAY)
            )
            .addAction(
                android.R.drawable.ic_media_next,
                "Next",
                actionPendingIntent(ACTION_NEXT)
            )
            .setStyle(style)

        cachedArtwork?.let { builder.setLargeIcon(it) }

        if (currentDurationMs > 0) {
            val positionMs = MyNativeAudio.sharedPlayerOrNull()?.currentPosition ?: 0L
            builder.setProgress(
                currentDurationMs.toInt().coerceAtLeast(1),
                positionMs.toInt().coerceIn(0, currentDurationMs.toInt()),
                false
            )
        }

        return builder.build()
    }

    private fun actionPendingIntent(action: String): PendingIntent {
        val intent = Intent(this, MusicService::class.java).setAction(action)
        val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        return PendingIntent.getService(this, action.hashCode(), intent, flags)
    }

    private class RemoteCallback : MediaSession.Callback {
        override fun onConnect(
            session: MediaSession,
            controller: MediaSession.ControllerInfo
        ): MediaSession.ConnectionResult {
            return MediaSession.ConnectionResult.AcceptedResultBuilder(session)
                .setAvailablePlayerCommands(
                    Player.Commands.Builder().addAllCommands().build()
                )
                .build()
        }

        override fun onCustomCommand(
            session: MediaSession,
            controller: MediaSession.ControllerInfo,
            customCommand: SessionCommand,
            args: Bundle
        ): ListenableFuture<SessionResult> {
            return Futures.immediateFuture(SessionResult(SessionResult.RESULT_SUCCESS))
        }

        override fun onPlayerCommandRequest(
            session: MediaSession,
            controller: MediaSession.ControllerInfo,
            playerCommand: Int
        ): Int {
            // While an app seek is settling, MediaSession must not toggle pause
            // (isPlaying flickers false during seek and PLAY_PAUSE would stop audio).
            if (MyNativeAudio.isSeekGuarded()) {
                when (playerCommand) {
                    Player.COMMAND_PLAY_PAUSE,
                    Player.COMMAND_STOP -> {
                        return SessionResult.RESULT_ERROR_INVALID_STATE
                    }
                }
            }
            // MediaSession already applies the command to ExoPlayer.
            when (playerCommand) {
                Player.COMMAND_SEEK_TO_NEXT,
                Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM -> {
                    MyNativeAudio.notifyRemote("next")
                }
                Player.COMMAND_SEEK_TO_PREVIOUS,
                Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM -> {
                    MyNativeAudio.notifyRemote("previous")
                }
            }
            return SessionResult.RESULT_SUCCESS
        }

        override fun onAddMediaItems(
            mediaSession: MediaSession,
            controller: MediaSession.ControllerInfo,
            mediaItems: MutableList<MediaItem>
        ): ListenableFuture<MutableList<MediaItem>> {
            val updated = mediaItems.map { item ->
                if (item.requestMetadata.mediaUri != null) {
                    item.buildUpon().setUri(item.requestMetadata.mediaUri).build()
                } else {
                    item
                }
            }.toMutableList()
            return Futures.immediateFuture(updated)
        }
    }

    companion object {
        private const val CHANNEL_ID = "mynativeaudio_playback"
        private const val NOTIFICATION_ID = 1001
        private const val ACTION_PLAY = "com.margelo.nitro.mynativeaudio.PLAY"
        private const val ACTION_PAUSE = "com.margelo.nitro.mynativeaudio.PAUSE"
        private const val ACTION_NEXT = "com.margelo.nitro.mynativeaudio.NEXT"
        private const val ACTION_PREV = "com.margelo.nitro.mynativeaudio.PREV"
        private const val PROGRESS_TICK_MS = 1000L

        private val mainHandler = Handler(Looper.getMainLooper())
        private val artworkExecutor = Executors.newSingleThreadExecutor()
        private val artworkLoadGeneration = AtomicInteger(0)

        @Volatile
        private var instance: MusicService? = null

        @Volatile
        private var currentTitle: String = ""

        @Volatile
        private var currentArtist: String = ""

        @Volatile
        private var currentArtworkUrl: String = ""

        @Volatile
        private var currentDurationMs: Long = 0L

        @Volatile
        private var cachedTitle: String = ""

        @Volatile
        private var cachedArtist: String = ""

        @Volatile
        private var cachedIsPlaying: Boolean = false

        @Volatile
        private var cachedPlayWhenReady: Boolean = false

        @Volatile
        private var cachedArtwork: Bitmap? = null

        @Volatile
        private var artworkLoadFuture: Future<*>? = null

        fun updateMetadata(
            title: String,
            artist: String,
            artworkUrl: String,
            duration: Double
        ) {
            currentTitle = title
            currentArtist = artist
            if (duration > 0) {
                currentDurationMs = (duration * 1000.0).toLong()
            }
            // Never touch ExoPlayer / rebuild playlist from JS — metadata only.
            mainHandler.post {
                if (artworkUrl.isNotEmpty() && artworkUrl != currentArtworkUrl) {
                    loadArtwork(artworkUrl)
                } else if (artworkUrl.isEmpty()) {
                    currentArtworkUrl = ""
                    cachedArtwork = null
                }
                instance?.updateNotification()
            }
        }

        fun updatePlayWhenReady(playWhenReady: Boolean) {
            cachedPlayWhenReady = playWhenReady
            mainHandler.post {
                instance?.updateNotification()
            }
        }

        private fun loadArtwork(artworkUrl: String) {
            currentArtworkUrl = artworkUrl
            artworkLoadFuture?.cancel(true)
            val generation = artworkLoadGeneration.incrementAndGet()
            artworkLoadFuture = artworkExecutor.submit {
                val bitmap = decodeArtworkBitmap(artworkUrl)
                if (artworkLoadGeneration.get() != generation) return@submit
                if (currentArtworkUrl != artworkUrl) return@submit
                mainHandler.post {
                    if (artworkLoadGeneration.get() != generation) return@post
                    if (currentArtworkUrl != artworkUrl) return@post
                    cachedArtwork = bitmap
                    instance?.updateNotification()
                }
            }
        }

        private fun decodeArtworkBitmap(artworkUrl: String): Bitmap? {
            return try {
                val connection = URL(artworkUrl).openConnection() as HttpURLConnection
                connection.connectTimeout = 8_000
                connection.readTimeout = 8_000
                connection.instanceFollowRedirects = true
                connection.connect()
                connection.inputStream.use { stream ->
                    BitmapFactory.decodeStream(stream)
                }
            } catch (_: Exception) {
                null
            }
        }
    }
}
