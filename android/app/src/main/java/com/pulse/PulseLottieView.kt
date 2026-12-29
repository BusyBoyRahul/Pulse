package com.pulse

import android.content.Context
import android.view.View.MeasureSpec
import com.airbnb.lottie.LottieAnimationView
import com.airbnb.lottie.LottieCompositionFactory
import com.airbnb.lottie.LottieDrawable
import java.io.BufferedInputStream
import java.io.File
import java.io.FileInputStream
import java.io.InputStream
import java.util.zip.GZIPInputStream

/**
 * A vector sticker: Telegram's animated stickers (.tgs, a gzipped Lottie file) or a plain Lottie .json. It shows its first
 * frame; while `playing` it plays over and over. Whether the file is gzipped is found from its first bytes.
 */
class PulseLottieView(context: Context) : LottieAnimationView(context) {
  private var path: String? = null
  private var wantPlay = false
  private var ready = false

  /** Called when the file cannot be read or is not a Lottie animation. */
  var onProblem: (() -> Unit)? = null

  private val measureAndLayout = Runnable {
    measure(MeasureSpec.makeMeasureSpec(width, MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(height, MeasureSpec.EXACTLY))
    layout(left, top, right, bottom)
  }

  init {
    repeatCount = LottieDrawable.INFINITE
  }

  // React Native does not lay native views out again by itself.
  override fun requestLayout() {
    super.requestLayout()
    post(measureAndLayout)
  }

  fun setSource(src: String?) {
    val p = if (src.isNullOrEmpty()) null else android.net.Uri.parse(src).path
    if (p == path) return
    path = p
    ready = false
    cancelAnimation()
    if (p == null) return
    val f = File(p)
    if (!f.exists()) {
      onProblem?.invoke()
      return
    }
    try {
      LottieCompositionFactory.fromJsonInputStream(open(f), p)
          .addListener { composition ->
            if (path == p) {
              setComposition(composition)
              ready = true
              apply()
            }
          }
          .addFailureListener { if (path == p) onProblem?.invoke() }
    } catch (e: Exception) {
      onProblem?.invoke()
    }
  }

  fun setPlaying(on: Boolean) {
    wantPlay = on
    if (ready) apply()
  }

  private fun apply() {
    if (wantPlay) {
      playAnimation()
    } else {
      pauseAnimation()
      progress = 0f
    }
  }

  private fun open(f: File): InputStream {
    val input = BufferedInputStream(FileInputStream(f))
    input.mark(4)
    val a = input.read()
    val b = input.read()
    input.reset()
    return if (a == 0x1f && b == 0x8b) GZIPInputStream(input) else input
  }

  fun release() {
    cancelAnimation()
    path = null
    ready = false
  }
}
