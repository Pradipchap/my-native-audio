package com.margelo.nitro.mynativeaudio
  
import com.facebook.proguard.annotations.DoNotStrip

@DoNotStrip
class MyNativeAudio : HybridMyNativeAudioSpec() {
  override fun multiply(a: Double, b: Double): Double {
    return a * b
  }
}
