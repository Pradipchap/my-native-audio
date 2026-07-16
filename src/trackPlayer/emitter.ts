type Listener = (payload: any) => void;

class SimpleEmitter {
  private listeners = new Map<string, Set<Listener>>();

  addListener(event: string, listener: Listener) {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(listener);
    return {
      remove: () => {
        set!.delete(listener);
      },
    };
  }

  emit(event: string, payload?: any) {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const listener of set) {
      try {
        listener(payload);
      } catch (error) {
        console.error('[MyNativeAudio] event listener error', event, error);
      }
    }
  }

  removeAllListeners(event?: string) {
    if (event) {
      this.listeners.delete(event);
    } else {
      this.listeners.clear();
    }
  }
}

export const emitter = new SimpleEmitter();
