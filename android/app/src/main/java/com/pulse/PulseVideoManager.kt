package com.pulse

import com.facebook.react.bridge.Arguments
import com.facebook.react.common.MapBuilder
import com.facebook.react.uimanager.SimpleViewManager
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.annotations.ReactProp
import com.facebook.react.uimanager.events.RCTEventEmitter

/** `<PulseVideo src="file://…" playing />`: a video sticker (see PulseVideoView). `onError` fires when the file cannot be read. */
class PulseVideoManager : SimpleViewManager<PulseVideoView>() {
  override fun getName() = "PulseVideo"

  override fun createViewInstance(context: ThemedReactContext): PulseVideoView {
    val view = PulseVideoView(context)
    view.onProblem = {
      context
          .getJSModule(RCTEventEmitter::class.java)
          .receiveEvent(view.id, "topError", Arguments.createMap())
    }
    return view
  }

  @ReactProp(name = "src")
  fun setSrc(view: PulseVideoView, src: String?) {
    view.setSource(src)
  }

  @ReactProp(name = "playing")
  fun setPlaying(view: PulseVideoView, playing: Boolean) {
    view.setPlaying(playing)
  }

  override fun onDropViewInstance(view: PulseVideoView) {
    super.onDropViewInstance(view)
    view.release()
  }

  override fun getExportedCustomDirectEventTypeConstants(): Map<String, Any> =
      MapBuilder.of("topError", MapBuilder.of("registrationName", "onError"))
}
