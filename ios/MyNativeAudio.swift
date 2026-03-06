import Foundation
import AVFoundation
import MediaPlayer

class MyNativeAudio: HybridMyNativeAudioSpec {
    static let shared = MyNativeAudio()
    private var trackEndListeners: [UUID: () -> Void] = [:]

    private var queuePlayer: AVQueuePlayer = AVQueuePlayer()
    private var tracks: [URL] = []
    private var currentIndex: Double = 0
    private var timeObserver: Any?
    private var previousVolume: Float = 1.0
    private var isMuted: Bool = false

   public func onTrackEnd(callback: @escaping () -> Void) -> (() -> Void) {
        let id = UUID()
        trackEndListeners[id] = callback

        // Return cleanup function
        return { [weak self] in
            self?.trackEndListeners.removeValue(forKey: id)
        }
    }


    public override init() {
        super.init()
        configureAudioSession()
        setupNotifications()
    }

    deinit {
        removeObservers()
    }

    // MARK: - Audio Session

    private func configureAudioSession() {
        do {
            let session = AVAudioSession.sharedInstance()
            try session.setCategory(.playback, mode: .default, options: [.allowAirPlay])
            try session.setActive(true)
        } catch {
            print("Audio session error:", error.localizedDescription)
        }
    }

    // MARK: - Notifications

    private func setupNotifications() {
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handleInterruption),
            name: AVAudioSession.interruptionNotification,
            object: nil
        )

        NotificationCenter.default.addObserver(
            self,
            selector: #selector(trackDidFinish),
            name: .AVPlayerItemDidPlayToEndTime,
            object: nil
        )
    }

    private func removeObservers() {
        NotificationCenter.default.removeObserver(self)
        if let observer = timeObserver {
            queuePlayer.removeTimeObserver(observer)
            timeObserver = nil
        }
    }

    @objc private func handleInterruption(notification: Notification) {
        guard let userInfo = notification.userInfo,
              let typeValue = userInfo[AVAudioSessionInterruptionTypeKey] as? UInt,
              let type = AVAudioSession.InterruptionType(rawValue: typeValue)
        else { return }

        if type == .began {
            pause()
        } else if type == .ended {
            play()
        }
    }

    @objc private func trackDidFinish(notification: Notification) {
        // currentIndex += 1
        // let index = currentIndex
        DispatchQueue.main.async { [weak self] in
            self?.trackEndListeners.values.forEach { $0() }
        }
    }

    // MARK: - Queue Management

    public func load(urlString: String) {
        guard let url = URL(string: urlString) else { return }
        tracks = [url]
        currentIndex = 0
        prepareQueue()
    }

    public func loadQueue(urls: [String]) {
        tracks = urls.compactMap { URL(string: $0) }
        currentIndex = 0
        prepareQueue()
    }

    private func prepareQueue() {
        queuePlayer.removeAllItems()

        for url in tracks {
            let item = AVPlayerItem(url: url)
            queuePlayer.insert(item, after: nil)
        }

        observePlayback()
    }

    // MARK: - Controls

    public func play() {
        queuePlayer.play()
    }

    public func pause() {
        queuePlayer.pause()
    }

    public func stop() {
        queuePlayer.pause()
        queuePlayer.seek(to: .zero)
    }

    public func next() {
        queuePlayer.advanceToNextItem()
        currentIndex += 1
    }

    public func previous() {
        if currentIndex > 0 {
            currentIndex -= 1
            prepareQueue()
            play()
        }
    }

    public func seek(seconds: Double) {
        let time = CMTime(seconds: seconds, preferredTimescale: 600)
        queuePlayer.seek(to: time)
    }

    // MARK: - Playback Info

    public func isPlaying() -> Bool {
        return queuePlayer.rate != 0
    }

    public func duration() -> Double {
        guard let item = queuePlayer.currentItem else { return 0 }
        let duration = CMTimeGetSeconds(item.duration)
        return duration.isNaN ? 0 : duration
    }

    public func currentTime() -> Double {
        let time = CMTimeGetSeconds(queuePlayer.currentTime())
        return time.isNaN ? 0 : time
    }

    public func currentIndexValue() -> Double {
        return currentIndex
    }

    // MARK: - volume controls

    // MARK: - Volume Controls

public func setVolume(value: Double) {
    let clamped = max(0.0, min(1.0, value))
    queuePlayer.volume = Float(clamped)
    
    if clamped > 0 {
        previousVolume = Float(clamped)
        isMuted = false
    }
}

public func volume() -> Double {
    return Double(queuePlayer.volume)
}

public func increaseVolume(step: Double) {
    let actualStep = step == 0 ? 0.1 : step
    setVolume(value: Double(queuePlayer.volume) + actualStep)
}

public func decreaseVolume(step: Double ) {
        let actualStep = step == 0 ? 0.1 : step
    setVolume(value: Double(queuePlayer.volume) - actualStep)
}

public func mute() {
    if !isMuted {
        previousVolume = queuePlayer.volume
        queuePlayer.volume = 0.0
        isMuted = true
    }
}

public func unmute() {
    if isMuted {
        queuePlayer.volume = previousVolume == 0 ? 1.0 : previousVolume
        isMuted = false
    }
}

public func toggleMute() {
    isMuted ? unmute() : mute()
}

public func isMutedValue() -> Bool {
    return isMuted
}

    // MARK: - Observer

    private func observePlayback() {
        let interval = CMTime(seconds: 1, preferredTimescale: 600)

        timeObserver = queuePlayer.addPeriodicTimeObserver(
            forInterval: interval,
            queue: .main
        ) { [weak self] _ in
            guard let self = self else { return }
            print("Time:", self.currentTime())
        }
    }
}