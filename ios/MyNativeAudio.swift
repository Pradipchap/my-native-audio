import Foundation
import AVFoundation
import MediaPlayer
import UIKit

class MyNativeAudio: HybridMyNativeAudioSpec {
    static let shared = MyNativeAudio()

    private var player = AVPlayer()
    private var legacyQueuePlayer: AVQueuePlayer?
    private var isGaplessMode = false

    private var album: AlbumMetadata?
    private var gaplessTracks: [GaplessTrack] = []
    private var activeTrackIndex: Int = 0

    private var legacyUrls: [URL] = []
    private var legacyIndex: Int = 0

    private var timeObserver: Any?
    private var itemStatusObservation: NSKeyValueObservation?
    private var pendingAutoPlay = false
    private var previousVolume: Float = 1.0
    private var isMuted: Bool = false

    private var trackEndListeners: [UUID: () -> Void] = [:]
    private var activeTrackChangedListeners: [UUID: () -> Void] = [:]
    private var queueEndedListeners: [UUID: () -> Void] = [:]

    private let commandCenter = MPRemoteCommandCenter.shared()

    public override init() {
        super.init()
        player.automaticallyWaitsToMinimizeStalling = true
        configureAudioSession()
        setupNotifications()
        setupRemoteCommandCenter()
        observePlayback()
    }

    deinit {
        removeObservers()
    }

    // MARK: - Gapless (per-track HLS)

    public func loadAlbum(album: AlbumMetadata, tracks: [GaplessTrack]) {
        isGaplessMode = true
        legacyQueuePlayer?.pause()
        legacyQueuePlayer = nil

        self.album = album
        gaplessTracks = tracks.sorted { $0.index < $1.index }
        activeTrackIndex = 0
        loadTrack(at: 0, autoPlay: false)
    }

    public func loadHls(hlsUrl: String) {
        isGaplessMode = false
        gaplessTracks = []
        album = nil
        legacyQueuePlayer?.pause()
        legacyQueuePlayer = nil

        guard let url = URL(string: hlsUrl) else { return }
        replaceItem(url: url, autoPlay: false)
    }

    public func setTrackMap(tracks: [GaplessTrack]) {
        gaplessTracks = tracks.sorted { $0.index < $1.index }
        activeTrackIndex = min(activeTrackIndex, max(0, gaplessTracks.count - 1))
        updateNowPlayingForActiveTrack()
    }

    public func getActiveTrackIndex() -> Double {
        return Double(activeTrackIndex)
    }

    public func getTrackProgress() -> TrackProgress {
        let position = currentTime()
        guard isGaplessMode, activeTrackIndex < gaplessTracks.count else {
            return TrackProgress(position: position, duration: duration(), albumPosition: position)
        }
        let track = gaplessTracks[activeTrackIndex]
        let trackDuration = track.duration > 0 ? track.duration : duration()
        return TrackProgress(position: position, duration: trackDuration, albumPosition: position)
    }

    public func seekToTrack(index: Double) {
        let idx = Int(index)
        guard idx >= 0, idx < gaplessTracks.count else { return }
        let wasPlaying = isPlaying() || pendingAutoPlay
        activeTrackIndex = idx
        loadTrack(at: idx, autoPlay: wasPlaying)
        updateNowPlayingForActiveTrack()
    }

    public func skipToNextTrack() {
        guard isGaplessMode, activeTrackIndex + 1 < gaplessTracks.count else { return }
        seekToTrack(index: Double(activeTrackIndex + 1))
    }

    public func skipToPreviousTrack() {
        guard isGaplessMode, !gaplessTracks.isEmpty else {
            previous()
            return
        }
        if currentTime() > 3 {
            seek(seconds: 0)
        } else if activeTrackIndex > 0 {
            seekToTrack(index: Double(activeTrackIndex - 1))
        } else {
            seek(seconds: 0)
        }
    }

    // MARK: - Legacy

    public func load(urlString: String) {
        isGaplessMode = false
        gaplessTracks = []
        album = nil
        legacyQueuePlayer?.pause()
        legacyQueuePlayer = nil

        guard let url = URL(string: urlString) else { return }
        legacyUrls = [url]
        legacyIndex = 0
        replaceItem(url: url, autoPlay: false)
    }

    public func loadQueue(urls: [String]) {
        isGaplessMode = false
        gaplessTracks = []
        album = nil
        legacyUrls = urls.compactMap { URL(string: $0) }
        legacyIndex = 0

        let queue = AVQueuePlayer()
        for url in legacyUrls {
            queue.insert(AVPlayerItem(url: url), after: nil)
        }
        legacyQueuePlayer?.pause()
        legacyQueuePlayer = queue
        player.pause()
    }

    // MARK: - Transport

    public func play() {
        pendingAutoPlay = true
        startPlaybackIfReady()
        updateNowPlayingPlaybackState()
    }

    public func pause() {
        pendingAutoPlay = false
        activePlayer.pause()
        updateNowPlayingPlaybackState()
    }

    public func stop() {
        pendingAutoPlay = false
        activePlayer.pause()
        seek(seconds: 0)
        updateNowPlayingPlaybackState()
    }

    public func next() {
        if isGaplessMode {
            skipToNextTrack()
        } else if let queue = legacyQueuePlayer {
            queue.advanceToNextItem()
            legacyIndex = min(legacyIndex + 1, legacyUrls.count - 1)
        } else if legacyIndex + 1 < legacyUrls.count {
            legacyIndex += 1
            replaceItem(url: legacyUrls[legacyIndex], autoPlay: true)
        }
    }

    public func previous() {
        if isGaplessMode {
            skipToPreviousTrack()
        } else if legacyIndex > 0 {
            legacyIndex -= 1
            if let queue = legacyQueuePlayer {
                // AVQueuePlayer cannot seek to arbitrary previous item easily; reload
                loadQueue(urls: legacyUrls.map { $0.absoluteString })
                legacyIndex -= 1
            } else {
                replaceItem(url: legacyUrls[legacyIndex], autoPlay: true)
            }
        }
    }

    public func seek(seconds: Double) {
        let clamped = max(0, seconds)
        let time = CMTime(seconds: clamped, preferredTimescale: 600)
        activePlayer.seek(
            to: time,
            toleranceBefore: .positiveInfinity,
            toleranceAfter: .positiveInfinity
        ) { [weak self] _ in
            self?.updateNowPlayingElapsedTime()
            self?.updateNowPlayingPlaybackState()
        }
    }

    public func isPlaying() -> Bool {
        return activePlayer.rate != 0
    }

    public func duration() -> Double {
        guard let item = activePlayer.currentItem else {
            if isGaplessMode, activeTrackIndex < gaplessTracks.count {
                return gaplessTracks[activeTrackIndex].duration
            }
            return 0
        }
        let dur = CMTimeGetSeconds(item.duration)
        if !dur.isNaN && dur.isFinite && dur > 0 {
            return dur
        }
        if isGaplessMode, activeTrackIndex < gaplessTracks.count {
            return gaplessTracks[activeTrackIndex].duration
        }
        return 0
    }

    public func currentTime() -> Double {
        let time = CMTimeGetSeconds(activePlayer.currentTime())
        return time.isNaN ? 0 : time
    }

    public func currentIndexValue() -> Double {
        return isGaplessMode ? Double(activeTrackIndex) : Double(legacyIndex)
    }

    // MARK: - Volume

    public func setVolume(value: Double) {
        let clamped = max(0.0, min(1.0, value))
        activePlayer.volume = Float(clamped)
        if clamped > 0 {
            previousVolume = Float(clamped)
            isMuted = false
        }
    }

    public func volume() -> Double {
        return Double(activePlayer.volume)
    }

    public func increaseVolume(step: Double) {
        let actualStep = step == 0 ? 0.1 : step
        setVolume(value: Double(activePlayer.volume) + actualStep)
    }

    public func decreaseVolume(step: Double) {
        let actualStep = step == 0 ? 0.1 : step
        setVolume(value: Double(activePlayer.volume) - actualStep)
    }

    public func mute() {
        if !isMuted {
            previousVolume = activePlayer.volume
            activePlayer.volume = 0.0
            isMuted = true
        }
    }

    public func unmute() {
        if isMuted {
            activePlayer.volume = previousVolume == 0 ? 1.0 : previousVolume
            isMuted = false
        }
    }

    public func toggleMute() {
        isMuted ? unmute() : mute()
    }

    public func isMutedValue() -> Bool {
        return isMuted
    }

    // MARK: - Events

    public func onTrackEnd(callback: @escaping () -> Void) -> () -> Void {
        let id = UUID()
        trackEndListeners[id] = callback
        return { [weak self] in self?.trackEndListeners.removeValue(forKey: id) }
    }

    public func onActiveTrackChanged(callback: @escaping () -> Void) -> () -> Void {
        let id = UUID()
        activeTrackChangedListeners[id] = callback
        return { [weak self] in self?.activeTrackChangedListeners.removeValue(forKey: id) }
    }

    public func onPlaybackQueueEnded(callback: @escaping () -> Void) -> () -> Void {
        let id = UUID()
        queueEndedListeners[id] = callback
        return { [weak self] in self?.queueEndedListeners.removeValue(forKey: id) }
    }

    // MARK: - Playback helpers

    private var activePlayer: AVPlayer {
        legacyQueuePlayer ?? player
    }

    private func loadTrack(at index: Int, autoPlay: Bool) {
        guard index >= 0, index < gaplessTracks.count else { return }
        let track = gaplessTracks[index]
        guard let url = URL(string: track.hlsUrl), !track.hlsUrl.isEmpty else {
            print("MyNativeAudio: missing hlsUrl for track \(track.title)")
            return
        }
        pendingAutoPlay = autoPlay
        replaceItem(url: url, autoPlay: autoPlay)
        updateNowPlayingForActiveTrack()
    }

    private func replaceItem(url: URL, autoPlay: Bool) {
        pendingAutoPlay = autoPlay
        itemStatusObservation?.invalidate()

        let item = AVPlayerItem(url: url)
        player.replaceCurrentItem(with: item)

        itemStatusObservation = item.observe(\.status, options: [.new, .initial]) { [weak self] item, _ in
            guard let self = self else { return }
            switch item.status {
            case .readyToPlay:
                self.startPlaybackIfReady()
            case .failed:
                self.pendingAutoPlay = false
                print("MyNativeAudio: playback failed - \(item.error?.localizedDescription ?? "unknown")")
            default:
                break
            }
        }
    }

    private func startPlaybackIfReady() {
        guard pendingAutoPlay else { return }
        guard let item = player.currentItem, item.status == .readyToPlay else { return }

        pendingAutoPlay = false
        player.play()
        updateNowPlayingPlaybackState()
    }

    private func advanceToNextGaplessTrack() {
        let nextIndex = activeTrackIndex + 1
        guard nextIndex < gaplessTracks.count else {
            DispatchQueue.main.async { [weak self] in
                self?.queueEndedListeners.values.forEach { $0() }
            }
            return
        }

        activeTrackIndex = nextIndex
        loadTrack(at: nextIndex, autoPlay: true)
        DispatchQueue.main.async { [weak self] in
            self?.trackEndListeners.values.forEach { $0() }
            self?.activeTrackChangedListeners.values.forEach { $0() }
        }
    }

    private func configureAudioSession() {
        do {
            let session = AVAudioSession.sharedInstance()
            try session.setCategory(.playback, mode: .default, options: [.allowAirPlay, .allowBluetooth, .allowBluetoothA2DP])
            try session.setActive(true)
        } catch {
            print("Audio session error:", error.localizedDescription)
        }
    }

    private func setupNotifications() {
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handleInterruption),
            name: AVAudioSession.interruptionNotification,
            object: nil
        )
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(itemDidFinish),
            name: .AVPlayerItemDidPlayToEndTime,
            object: nil
        )
    }

    private func removeObservers() {
        NotificationCenter.default.removeObserver(self)
        itemStatusObservation?.invalidate()
        if let observer = timeObserver {
            player.removeTimeObserver(observer)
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

    @objc private func itemDidFinish(notification: Notification) {
        guard let finishedItem = notification.object as? AVPlayerItem,
              finishedItem == player.currentItem else { return }

        if isGaplessMode {
            advanceToNextGaplessTrack()
            return
        }

        DispatchQueue.main.async { [weak self] in
            self?.trackEndListeners.values.forEach { $0() }
        }
    }

    private func observePlayback() {
        if let observer = timeObserver {
            player.removeTimeObserver(observer)
        }
        let interval = CMTime(seconds: 0.5, preferredTimescale: 600)
        timeObserver = player.addPeriodicTimeObserver(forInterval: interval, queue: .main) { [weak self] _ in
            self?.updateNowPlayingElapsedTime()
        }
    }

    // MARK: - Now Playing

    private var nowPlayingInfo: [String: Any] = [:]

    private func updateNowPlayingForActiveTrack() {
        guard isGaplessMode, activeTrackIndex < gaplessTracks.count else { return }
        let track = gaplessTracks[activeTrackIndex]
        nowPlayingInfo[MPMediaItemPropertyTitle] = track.title
        nowPlayingInfo[MPMediaItemPropertyArtist] = track.artist.isEmpty ? album?.artist : track.artist
        nowPlayingInfo[MPMediaItemPropertyPlaybackDuration] = track.duration
        if !track.artwork.isEmpty, let url = URL(string: track.artwork) {
            URLSession.shared.dataTask(with: url) { [weak self] data, _, _ in
                guard let data = data, let image = UIImage(data: data) else { return }
                DispatchQueue.main.async {
                    self?.nowPlayingInfo[MPMediaItemPropertyArtwork] = MPMediaItemArtwork(boundsSize: image.size) { _ in image }
                    MPNowPlayingInfoCenter.default().nowPlayingInfo = self?.nowPlayingInfo
                }
            }.resume()
        }
        updateNowPlayingElapsedTime()
        updateNowPlayingPlaybackState()
        MPNowPlayingInfoCenter.default().nowPlayingInfo = nowPlayingInfo
    }

    private func updateNowPlayingElapsedTime() {
        let progress = getTrackProgress()
        nowPlayingInfo[MPNowPlayingInfoPropertyElapsedPlaybackTime] = progress.position
        MPNowPlayingInfoCenter.default().nowPlayingInfo = nowPlayingInfo
    }

    private func updateNowPlayingPlaybackState() {
        nowPlayingInfo[MPNowPlayingInfoPropertyPlaybackRate] = isPlaying() ? 1.0 : 0.0
        MPNowPlayingInfoCenter.default().nowPlayingInfo = nowPlayingInfo
    }

    private func setupRemoteCommandCenter() {
        commandCenter.playCommand.isEnabled = true
        commandCenter.pauseCommand.isEnabled = true
        commandCenter.togglePlayPauseCommand.isEnabled = true
        commandCenter.nextTrackCommand.isEnabled = true
        commandCenter.previousTrackCommand.isEnabled = true
        commandCenter.changePlaybackPositionCommand.isEnabled = true

        commandCenter.playCommand.addTarget { [weak self] _ in
            self?.play()
            return .success
        }
        commandCenter.pauseCommand.addTarget { [weak self] _ in
            self?.pause()
            return .success
        }
        commandCenter.togglePlayPauseCommand.addTarget { [weak self] _ in
            guard let self = self else { return .commandFailed }
            self.isPlaying() ? self.pause() : self.play()
            return .success
        }
        commandCenter.nextTrackCommand.addTarget { [weak self] _ in
            self?.next()
            return .success
        }
        commandCenter.previousTrackCommand.addTarget { [weak self] _ in
            self?.previous()
            return .success
        }
        commandCenter.changePlaybackPositionCommand.addTarget { [weak self] event in
            guard let self = self,
                  let e = event as? MPChangePlaybackPositionCommandEvent else { return .commandFailed }
            self.seek(seconds: e.positionTime)
            return .success
        }
    }
}
