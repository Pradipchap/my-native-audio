#include <jni.h>
#include "mynativeaudioOnLoad.hpp"

JNIEXPORT jint JNICALL JNI_OnLoad(JavaVM* vm, void*) {
  return margelo::nitro::mynativeaudio::initialize(vm);
}
