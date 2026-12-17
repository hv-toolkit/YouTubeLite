package com.youtubelite.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.MediaMetadata
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

class MediaPlaybackService : Service() {

    companion object {
        private const val CHANNEL_ID = "yt_lite_playback"
        private const val NOTIFICATION_ID = 1001
        const val EXTRA_TITLE = "extra_title"
        const val EXTRA_ARTIST = "extra_artist"
        const val EXTRA_VIDEO_ID = "extra_video_id"
        const val EXTRA_PLAYING = "extra_playing"
        const val EXTRA_DURATION_MS = "extra_duration_ms"
        const val EXTRA_POSITION_MS = "extra_position_ms"
        const val ACTION_TOGGLE_PLAYBACK = "com.youtubelite.app.PIP_TOGGLE"
        const val ACTION_PLAY = "com.youtubelite.app.MEDIA_PLAY"
        const val ACTION_PAUSE = "com.youtubelite.app.MEDIA_PAUSE"
        const val ACTION_PREV = "com.youtubelite.app.MEDIA_PREV"
        const val ACTION_NEXT = "com.youtubelite.app.MEDIA_NEXT"
        const val ACTION_SEEK = "com.youtubelite.app.MEDIA_SEEK"
        const val EXTRA_SEEK_POS_MS = "extra_seek_pos_ms"
    }

    private var wakeLock: PowerManager.WakeLock? = null
    private var mediaSession: MediaSession? = null
    private val executor = Executors.newSingleThreadExecutor()
    private val mainHandler = Handler(Looper.getMainLooper())

    private var cachedVideoId: String? = null
    private var cachedArt: Bitmap? = null
    private var lastTitle = "YouTube Lite"
    private var lastArtist = "YouTube Lite"
    private var lastPlaying = true
    private var lastDurationMs = 0L
    private var lastPositionMs = 0L

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        createChannel()
        mediaSession = MediaSession(this, "YouTubeLiteMedia").apply {
            setCallback(object : MediaSession.Callback() {
                override fun onPlay() {
                    sendBroadcast(Intent(ACTION_PLAY).setPackage(packageName))
                }

                override fun onPause() {
                    sendBroadcast(Intent(ACTION_PAUSE).setPackage(packageName))
                }

                override fun onSkipToPrevious() {
                    sendBroadcast(Intent(ACTION_PREV).setPackage(packageName))
                }

                override fun onSkipToNext() {
                    sendBroadcast(Intent(ACTION_NEXT).setPackage(packageName))
                }

                override fun onSeekTo(pos: Long) {
                    sendBroadcast(
                        Intent(ACTION_SEEK)
                            .setPackage(packageName)
                            .putExtra(EXTRA_SEEK_POS_MS, pos)
                    )
                }
            })
            isActive = true
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        acquireWakeLock()

        lastTitle = intent?.getStringExtra(EXTRA_TITLE)?.takeIf { it.isNotBlank() } ?: lastTitle
        lastArtist = intent?.getStringExtra(EXTRA_ARTIST)?.takeIf { it.isNotBlank() } ?: "YouTube Lite"
        lastPlaying = intent?.getBooleanExtra(EXTRA_PLAYING, true) ?: true
        val dur = intent?.getLongExtra(EXTRA_DURATION_MS, -1L) ?: -1L
        val pos = intent?.getLongExtra(EXTRA_POSITION_MS, -1L) ?: -1L
        if (dur > 0) lastDurationMs = dur
        if (pos >= 0) lastPositionMs = pos

        val videoId = intent?.getStringExtra(EXTRA_VIDEO_ID)
        if (!videoId.isNullOrBlank() && videoId != cachedVideoId) {
            cachedVideoId = videoId
            cachedArt = null
            fetchThumbnail(videoId)
        }

        publishNotification()
        return START_NOT_STICKY
    }

    private fun fetchThumbnail(videoId: String) {
        executor.execute {
            val bmp = runCatching {
                val url = URL("https://i.ytimg.com/vi/$videoId/hqdefault.jpg")
                val conn = (url.openConnection() as HttpURLConnection).apply {
                    connectTimeout = 5000
                    readTimeout = 5000
                }
                conn.inputStream.use { BitmapFactory.decodeStream(it) }
            }.getOrNull() ?: return@execute

            mainHandler.post {
                if (cachedVideoId == videoId) {
                    cachedArt = bmp
                    publishNotification()
                }
            }
        }
    }

    private fun publishNotification() {
        val metaBuilder = MediaMetadata.Builder()
            .putString(MediaMetadata.METADATA_KEY_TITLE, lastTitle)
            .putString(MediaMetadata.METADATA_KEY_ARTIST, lastArtist)
        if (lastDurationMs > 0) {
            metaBuilder.putLong(MediaMetadata.METADATA_KEY_DURATION, lastDurationMs)
        }
        cachedArt?.let {
            metaBuilder.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, it)
        }

        mediaSession?.apply {
            setMetadata(metaBuilder.build())
            setPlaybackState(
                PlaybackState.Builder()
                    .setActions(
                        PlaybackState.ACTION_PLAY or
                            PlaybackState.ACTION_PAUSE or
                            PlaybackState.ACTION_PLAY_PAUSE or
                            PlaybackState.ACTION_SKIP_TO_PREVIOUS or
                            PlaybackState.ACTION_SKIP_TO_NEXT or
                            PlaybackState.ACTION_SEEK_TO
                    )
                    .setState(
                        if (lastPlaying) PlaybackState.STATE_PLAYING else PlaybackState.STATE_PAUSED,
                        lastPositionMs,
                        if (lastPlaying) 1.0f else 0f
                    )
                    .build()
            )
        }

        val openAppIntent = PendingIntent.getActivity(
            this,
            0,
            Intent(this, MainActivity::class.java).apply {
                this.flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            },
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val prevPending = PendingIntent.getBroadcast(
            this, 10, Intent(ACTION_PREV).setPackage(packageName),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val togglePending = PendingIntent.getBroadcast(
            this, 11, Intent(ACTION_TOGGLE_PLAYBACK).setPackage(packageName),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val nextPending = PendingIntent.getBroadcast(
            this, 12, Intent(ACTION_NEXT).setPackage(packageName),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val playPauseIcon = if (lastPlaying) android.R.drawable.ic_media_pause else android.R.drawable.ic_media_play
        val playPauseLabel = if (lastPlaying) "Pause" else "Play"

        @Suppress("DEPRECATION")
        val builder = Notification.Builder(this, CHANNEL_ID)
            .setContentTitle(lastTitle)
            .setContentText(lastArtist)
            .setSmallIcon(R.drawable.ic_launcher)
            .setContentIntent(openAppIntent)
            .addAction(Notification.Action.Builder(android.R.drawable.ic_media_previous, "Previous", prevPending).build())
            .addAction(Notification.Action.Builder(playPauseIcon, playPauseLabel, togglePending).build())
            .addAction(Notification.Action.Builder(android.R.drawable.ic_media_next, "Next", nextPending).build())
            .setStyle(
                Notification.MediaStyle()
                    .setMediaSession(mediaSession?.sessionToken)
                    .setShowActionsInCompactView(0, 1, 2)
            )
            .setOngoing(lastPlaying)

        cachedArt?.let { builder.setLargeIcon(it) }

        val notification = builder.build()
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

    override fun onDestroy() {
        releaseWakeLock()
        mediaSession?.release()
        mediaSession = null
        stopForeground(STOP_FOREGROUND_REMOVE)
        super.onDestroy()
    }

    private fun acquireWakeLock() {
        if (wakeLock?.isHeld == true) return
        val pm = getSystemService(PowerManager::class.java) ?: return
        wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "YouTubeLite::BgAudio").apply {
            setReferenceCounted(false)
            acquire(4 * 60 * 60 * 1000L)
        }
    }

    private fun releaseWakeLock() {
        runCatching {
            if (wakeLock?.isHeld == true) wakeLock?.release()
        }
        wakeLock = null
    }

    private fun createChannel() {
        val manager = getSystemService(NotificationManager::class.java) ?: return
        if (manager.getNotificationChannel(CHANNEL_ID) == null) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "Media Playback",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                setShowBadge(false)
            }
            manager.createNotificationChannel(channel)
        }
    }
}
