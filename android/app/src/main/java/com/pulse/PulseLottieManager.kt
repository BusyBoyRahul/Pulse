package com.pulse

import com.facebook.react.bridge.Arguments
import com.facebook.react.common.MapBuilder
import com.facebook.react.uimanager.SimpleViewManager
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.annotations.ReactProp
import com.facebook.react.uimanager.events.RCTEventEmitter

/** `<PulseLottie src="file://…" playing />`: an animated vector sticker (see PulseLottieView). `onError` fires when it cannot be read. */
class PulseLottieManager : SimpleViewManager<PulseLottieView>() {
  override fun getName() = "PulseLottie"

  override fun createViewInstance(context: ThemedReactContext): PulseLottieView {
    val view = PulseLottieView(context)
    view.onProblem = {
      context.getJSModule(RCTEventEmitter::class.java).receiveEvent(view.id, "topError", Arguments.createMap())
    }
    return view
  }

  @ReactProp(name = "src")
  fun setSrc(view: PulseLottieView, src: String?) {
    view.setSource(src)
  }

  @ReactProp(name = "playing")
  fun setPlaying(view: PulseLottieView, playing: Boolean) {
    view.setPlaying(playing)
  }

  override fun onDropViewInstance(view: PulseLottieView) {
    super.onDropViewInstance(view)
    view.release()
  }

  override fun getExportedCustomDirectEventTypeConstants(): Map<String, Any> =
      MapBuilder.of("topError", MapBuilder.of("registrationName", "onError"))
}
