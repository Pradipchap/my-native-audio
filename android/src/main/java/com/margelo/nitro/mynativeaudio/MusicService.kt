package com.margelo.nitro.mynativeaudio

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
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

@UnstableApi
class MusicService : MediaSessionService() {

    private var mediaSession: MediaSession? = null
    private val mainHandler = Handler(Looper.getMainLooper())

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
                    updateNotification()
                }

                override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) {
                    val metadata = mediaItem?.mediaMetadata
                    if (currentTitle.isEmpty()) {
                        cachedTitle = metadata?.title?.toString().orEmpty()
                    }
                    if (currentArtist.isEmpty()) {
                        cachedArtist = metadata?.artist?.toString().orEmpty()
                    }
                    updateNotification()
                }

                override fun onPlaybackStateChanged(playbackState: Int) {
                    cachedIsPlaying = player.isPlaying
                    updateNotification()
                }
            })

            cachedIsPlaying = player.isPlaying
            updateNotification()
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
                        cachedIsPlaying = true
                    }
                }
            }
            ACTION_PAUSE -> {
                MyNativeAudio.notifyRemote("pause")
                MyNativeAudio.runOnMainThread {
                    MyNativeAudio.sharedPlayerOrNull()?.pause()
                    cachedIsPlaying = false
                }
            }
            ACTION_NEXT -> {
                MyNativeAudio.notifyRemote("next")
                MyNativeAudio.runOnMainThread {
                    MyNativeAudio.sharedPlayerOrNull()?.let { player ->
                        if (player.hasNextMediaItem()) player.seekToNextMediaItem()
                    }
                }
            }
            ACTION_PREV -> {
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

    /** Never reads ExoPlayer — safe from any thread. */
    private fun buildNotificationFromCache(): Notification {
        val isPlaying = cachedIsPlaying
        val title = currentTitle.ifEmpty {
            cachedTitle.ifEmpty { "My Native Audio" }
        }
        val artist = currentArtist.ifEmpty {
            cachedArtist.ifEmpty { "Playing" }
        }

        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle(title)
            .setContentText(artist)
            .setSmallIcon(android.R.drawable.ic_media_play)
            .setOngoing(isPlaying)
            .setOnlyAlertOnce(true)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setCategory(NotificationCompat.CATEGORY_TRANSPORT)
            .addAction(
                android.R.drawable.ic_media_previous,
                "Previous",
                actionPendingIntent(ACTION_PREV)
            )
            .addAction(
                if (isPlaying) android.R.drawable.ic_media_pause else android.R.drawable.ic_media_play,
                if (isPlaying) "Pause" else "Play",
                actionPendingIntent(if (isPlaying) ACTION_PAUSE else ACTION_PLAY)
            )
            .addAction(
                android.R.drawable.ic_media_next,
                "Next",
                actionPendingIntent(ACTION_NEXT)
            )
            .setStyle(
                MediaNotificationCompat.MediaStyle()
                    .setShowActionsInCompactView(0, 1, 2)
            )
            .build()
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
            when (playerCommand) {
                Player.COMMAND_PLAY_PAUSE -> {
                    MyNativeAudio.notifyRemote(if (cachedIsPlaying) "pause" else "play")
                }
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

        private val mainHandler = Handler(Looper.getMainLooper())

        @Volatile
        private var instance: MusicService? = null

        @Volatile
        private var currentTitle: String = ""

        @Volatile
        private var currentArtist: String = ""

        @Volatile
        private var cachedTitle: String = ""

        @Volatile
        private var cachedArtist: String = ""

        @Volatile
        private var cachedIsPlaying: Boolean = false

        fun updateMetadata(
            title: String,
            artist: String,
            artworkUrl: String,
            duration: Double
        ) {
            currentTitle = title
            currentArtist = artist
            @Suppress("UNUSED_PARAMETER")
            val unused = listOf(artworkUrl, duration)
            // Never touch ExoPlayer from JS thread — refresh notification on main.
            mainHandler.post {
                instance?.updateNotification()
            }
        }
    }
}
