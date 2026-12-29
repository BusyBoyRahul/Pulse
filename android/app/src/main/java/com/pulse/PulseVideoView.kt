package com.pulse

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Matrix
import android.graphics.SurfaceTexture
import android.media.MediaMetadataRetriever
import android.media.MediaPlayer
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.util.LruCache
import android.view.Surface
import android.view.TextureView
import android.view.View
import android.widget.FrameLayout
import android.widget.ImageView
import java.io.File
import java.util.concurrent.Executors

/**
 * A video sticker: a short video file (WebM or MP4) shown like a picture. It shows a still first frame; while `playing` it
 * plays silently, over and over. Nothing here keeps a video decoder while the sticker is not playing, so a grid of video
 * stickers costs one small picture each.
 */
class PulseVideoView(context: Context) : FrameLayout(context), TextureView.SurfaceTextureListener {
  private val poster = ImageView(context).apply { scaleType = ImageView.ScaleType.FIT_CENTER }
  private val texture = TextureView(context)
  private var surface: Surface? = null
  private var player: MediaPlayer? = null
  private var videoW = 0
  private var videoH = 0
  private var path: String? = null
  private var wantPlay = false

  /** Called when the file cannot be read (it is gone), so the owner can make it again. */
  var onProblem: (() -> Unit)? = null

  init {
    // The video surface goes underneath and stays visible (Android only makes its surface once it is shown); the still first
    // frame lies on top of it until the video really starts to draw.
    addView(texture)
    addView(poster)
    texture.surfaceTextureListener = this
  }

  fun setSource(src: String?) {
    val p = if (src.isNullOrEmpty()) null else Uri.parse(src).path
    if (p == path) return
    stop()
    path = p
    poster.setImageBitmap(null)
    if (p == null) return
    if (!File(p).exists()) {
      onProblem?.invoke()
      return
    }
    loadPoster(p)
    refresh()
  }

  fun setPlaying(on: Boolean) {
    if (on == wantPlay) return
    wantPlay = on
    refresh()
  }

  private fun refresh() {
    if (wantPlay && path != null && surface != null && isAttachedToWindow) start() else stop()
  }

  private fun start() {
    if (player != null) return
    val p = path ?: return
    // Every sticker tries to play. Only if the phone itself has no decoder left does this one wait (showing its first frame)
    // and start as soon as another one stops.
    waiting.remove(this)
    active.add(this)
    val mp = MediaPlayer()
    player = mp
    try {
      mp.setSurface(surface)
      mp.setDataSource(p)
      mp.isLooping = true
      mp.setVolume(0f, 0f)
      mp.setOnVideoSizeChangedListener { _, w, h ->
        videoW = w
        videoH = h
        fit()
      }
      mp.setOnInfoListener { _, what, _ ->
        if (what == MediaPlayer.MEDIA_INFO_VIDEO_RENDERING_START) {
          poster.visibility = View.INVISIBLE
        }
        false
      }
      mp.setOnErrorListener { _, _, _ ->
        stop(false)
        if (File(p).exists()) waiting.add(this) else onProblem?.invoke()
        true
      }
      mp.setOnPreparedListener { it.start() }
      mp.prepareAsync()
    } catch (e: Exception) {
      stop(false)
      if (File(p).exists()) waiting.add(this) else onProblem?.invoke()
    }
  }

  private fun stop(promote: Boolean = true) {
    waiting.remove(this)
    val mp = player
    player = null
    if (mp == null) return
    active.remove(this)
    if (promote) main.post { waiting.firstOrNull()?.refresh() }
    try {
      mp.setOnPreparedListener(null)
      mp.setOnErrorListener(null)
      mp.release()
    } catch (e: Exception) {}
    poster.visibility = View.VISIBLE
  }

  /** The video is drawn whole and centred, never stretched. */
  private fun fit() {
    val vw = width.toFloat()
    val vh = height.toFloat()
    if (videoW <= 0 || videoH <= 0 || vw <= 0f || vh <= 0f) return
    val s = minOf(vw / videoW, vh / videoH)
    val m = Matrix()
    m.setScale(videoW * s / vw, videoH * s / vh, vw / 2f, vh / 2f)
    texture.setTransform(m)
  }

  private fun loadPoster(p: String) {
    val hit = posters.get(p)
    if (hit != null) {
      poster.setImageBitmap(hit)
      return
    }
    pool.execute {
      var bmp: Bitmap? = null
      val r = MediaMetadataRetriever()
      try {
        r.setDataSource(p)
        val frame = r.getFrameAtTime(0, MediaMetadataRetriever.OPTION_CLOSEST_SYNC)
        if (frame != null) {
          val big = maxOf(frame.width, frame.height)
          bmp =
              if (big > 320) {
                val k = 320f / big
                Bitmap.createScaledBitmap(
                    frame, (frame.width * k).toInt().coerceAtLeast(1), (frame.height * k).toInt().coerceAtLeast(1), true)
              } else frame
        }
      } catch (e: Exception) {
      } finally {
        try {
          r.release()
        } catch (e: Exception) {}
      }
      val done = bmp
      if (done != null) posters.put(p, done)
      main.post {
        if (path == p && done != null) poster.setImageBitmap(done)
        if (path == p && done == null) onProblem?.invoke()
      }
    }
  }

  override fun onSurfaceTextureAvailable(st: SurfaceTexture, w: Int, h: Int) {
    surface = Surface(st)
    refresh()
  }

  override fun onSurfaceTextureSizeChanged(st: SurfaceTexture, w: Int, h: Int) = fit()

  override fun onSurfaceTextureDestroyed(st: SurfaceTexture): Boolean {
    stop()
    surface?.release()
    surface = null
    return true
  }

  override fun onSurfaceTextureUpdated(st: SurfaceTexture) {}

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    refresh()
  }

  override fun onDetachedFromWindow() {
    stop()
    super.onDetachedFromWindow()
  }

  override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) {
    super.onLayout(changed, l, t, r, b)
    fit()
  }

  fun release() {
    stop()
    path = null
  }

  companion object {
    private val active = LinkedHashSet<PulseVideoView>()
    private val waiting = LinkedHashSet<PulseVideoView>()
    private val main = Handler(Looper.getMainLooper())
    private val pool = Executors.newSingleThreadExecutor()
    private val posters =
        object : LruCache<String, Bitmap>(16 * 1024 * 1024) {
          override fun sizeOf(key: String, value: Bitmap) = value.byteCount
        }
  }
}
