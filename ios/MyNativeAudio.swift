import Foundation
import AVFoundation
import MediaPlayer
import UIKit

class MyNativeAudio: HybridMyNativeAudioSpec {
    static let shared = MyNativeAudio()

    private var player = AVPlayer()
    private var queuePlayer: AVQueuePlayer?
    private var isGaplessMode = false

    private var album: AlbumMetadata?
    private var gaplessTracks: [GaplessTrack] = []
    private var activeTrackIndex: Int = 0

    private var queueUrls: [URL] = []
    private var legacyIndex: Int = 0

    private var timeObserver: Any?
    private weak var timeObserverPlayer: AVPlayer?
    private var itemStatusObservation: NSKeyValueObservation?
    private var queueCurrentItemObservation: NSKeyValueObservation?
    private var allQueueItems: [AVPlayerItem] = []
    private var prebufferTimeObserver: Any?
    private weak var prebufferObserverPlayer: AVPlayer?
    private var prerolledItems = Set<ObjectIdentifier>()
    private let prebufferLeadTimeSeconds: Double = 30
    private let forwardBufferDurationSeconds: Double = 60
    private let gaplessAudioSampleRate: Int32 = 44100
    /// Soft volume dip through queue advances. `0` disables. Never used in gapless album mode.
    private var crossfadeDurationSeconds: Double = 0
    private var isFadingOut = false
    private var pendingFadeIn = false
    private var volumeFadeTimer: Timer?
    private var pendingAutoPlay = false
    private var playWhenReadyFlag = false
    private var previousVolume: Float = 1.0
    private var isMuted: Bool = false
    private var repeatModeValue = "off"
    private var lastState = "idle"
    private var playbackRate: Float = 1.0

    private var trackEndListeners: [UUID: () -> Void] = [:]
    private var activeTrackChangedListeners: [UUID: () -> Void] = [:]
    private var queueEndedListeners: [UUID: () -> Void] = [:]
    private var playbackStateListeners: [UUID: () -> Void] = [:]
    private var playbackErrorListeners: [UUID: () -> Void] = [:]
    private var remoteCommandListeners: [UUID: () -> Void] = [:]
    private var lastErrorMessage: String = ""
    private var lastRemoteCommand: String = ""
    private var lastRemoteValue: Double = 0

    private let commandCenter = MPRemoteCommandCenter.shared()
    private var nowPlayingInfo: [String: Any] = [:]
    private var artworkLoadTask: URLSessionDataTask?
    private var artworkLoadURL: String = ""
    private var seekGeneration: Int = 0
    /// Ignore spurious remote pause / rate=0 while HLS seek settles.
    private var seekGuardUntil: Date = .distantPast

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

    private var isSeekGuarded: Bool {
        Date() < seekGuardUntil
    }

    // MARK: - Gapless

    public func loadAlbum(album: AlbumMetadata, tracks: [GaplessTrack]) {
        isGaplessMode = true
        teardownQueuePlayer()
        cancelTransitionFade(restoreVolume: true)

        self.album = album
        gaplessTracks = tracks.sorted { $0.index < $1.index }
        activeTrackIndex = 0
        legacyIndex = 0

        // MOBILE_API.md: queue each track's hlsUrl on one AVQueuePlayer (not album-wide HLS + startTime seeks).
        queueUrls = gaplessTracks.compactMap { URL(string: $0.hlsUrl) }
        setupQueuePlayer(startingAt: 0, autoPlay: false)
        emitState("ready")
    }

    public func loadHls(hlsUrl: String) {
        isGaplessMode = false
        gaplessTracks = []
        album = nil
        teardownQueuePlayer()

        guard let url = URL(string: hlsUrl) else { return }
        queueUrls = [url]
        activeTrackIndex = 0
        legacyIndex = 0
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
        let albumPosition = track.startTime + position
        return TrackProgress(
            position: position,
            duration: trackDuration,
            albumPosition: albumPosition
        )
    }

    public func seekToTrack(index: Double) {
        let idx = Int(index)
        let size = isGaplessMode ? gaplessTracks.count : queueUrls.count
        guard idx >= 0, idx < size else { return }
        cancelTransitionFade(restoreVolume: true)
        let wasPlaying = isPlaying() || pendingAutoPlay || playWhenReadyFlag
        activeTrackIndex = idx
        legacyIndex = idx

        if isGaplessMode {
            setupQueuePlayer(startingAt: idx, autoPlay: wasPlaying)
        } else if idx < queueUrls.count {
            setupQueuePlayer(startingAt: idx, autoPlay: wasPlaying)
        }
        Array(activeTrackChangedListeners.values).forEach { $0() }
        updateNowPlayingForActiveTrack()
    }

    public func skipToNextTrack() {
        guard isGaplessMode, activeTrackIndex + 1 < gaplessTracks.count else { return }
        advanceQueueToNextTrack()
    }

    public func skipToPreviousTrack() {
        guard isGaplessMode, !gaplessTracks.isEmpty else {
            return
        }
        if currentTime() > 3 {
            // Restart current track — no queue rebuild.
            seek(seconds: 0)
        } else if activeTrackIndex > 0 {
            // AVQueuePlayer cannot step backward in-place; rebuild from previous index.
            // Still gapless mode — does not clear isGaplessMode or call loadAlbum.
            seekToTrack(index: Double(activeTrackIndex - 1))
        } else {
            seek(seconds: 0)
        }
    }

    // MARK: - Legacy / queue URLs

    public func load(urlString: String) {
        isGaplessMode = false
        gaplessTracks = []
        album = nil
        teardownQueuePlayer()

        guard let url = URL(string: urlString) else { return }
        queueUrls = [url]
        legacyIndex = 0
        activeTrackIndex = 0
        replaceItem(url: url, autoPlay: false)
    }

    public func loadQueue(urls: [String]) {
        setQueueUrls(urls: urls, startIndex: 0)
    }

    public func setQueueUrls(urls: [String], startIndex: Double) {
        isGaplessMode = false
        gaplessTracks = []
        album = nil
        teardownQueuePlayer()
        queueUrls = urls.compactMap { Self.resolveURL($0) }
        let start = max(0, min(Int(startIndex), max(0, queueUrls.count - 1)))
        activeTrackIndex = start
        legacyIndex = start
        guard !queueUrls.isEmpty else {
            teardownQueuePlayer()
            player.replaceCurrentItem(with: nil)
            emitState("idle")
            return
        }
        setupQueuePlayer(startingAt: start, autoPlay: false)
        Array(activeTrackChangedListeners.values).forEach { $0() }
    }

    public func addUrls(urls: [String], insertBeforeIndex: Double) {
        let resolved = urls.compactMap { Self.resolveURL($0) }
        guard !resolved.isEmpty else { return }
        let insertAt = max(0, min(Int(insertBeforeIndex), queueUrls.count))
        queueUrls.insert(contentsOf: resolved, at: insertAt)
        isGaplessMode = false

        if queuePlayer != nil || queueUrls.count > 1 {
            let wasPlaying = isPlaying() || pendingAutoPlay || playWhenReadyFlag
            setupQueuePlayer(startingAt: activeTrackIndex, autoPlay: wasPlaying)
        } else if player.currentItem == nil, !queueUrls.isEmpty {
            setupQueuePlayer(startingAt: 0, autoPlay: false)
        }
    }

    public func removeIndexes(indexes: [Double]) {
        let sorted = indexes.map { Int($0) }.sorted(by: >)
        for index in sorted {
            guard queueUrls.indices.contains(index) else { continue }
            queueUrls.remove(at: index)
        }
        activeTrackIndex = min(activeTrackIndex, max(0, queueUrls.count - 1))
        legacyIndex = activeTrackIndex
        if queueUrls.isEmpty {
            teardownQueuePlayer()
            player.replaceCurrentItem(with: nil)
            emitState("idle")
        } else if queuePlayer != nil || queueUrls.count > 1 {
            setupQueuePlayer(startingAt: activeTrackIndex, autoPlay: isPlaying())
        } else if activeTrackIndex < queueUrls.count {
            replaceItem(url: queueUrls[activeTrackIndex], autoPlay: isPlaying())
        }
    }

    public func moveTrack(fromIndex: Double, toIndex: Double) {
        let from = Int(fromIndex)
        let to = Int(toIndex)
        guard queueUrls.indices.contains(from), queueUrls.indices.contains(to) else { return }
        let url = queueUrls.remove(at: from)
        queueUrls.insert(url, at: to)
        if activeTrackIndex == from {
            activeTrackIndex = to
        } else if from < activeTrackIndex, to >= activeTrackIndex {
            activeTrackIndex -= 1
        } else if from > activeTrackIndex, to <= activeTrackIndex {
            activeTrackIndex += 1
        }
        legacyIndex = activeTrackIndex

        if queuePlayer != nil || queueUrls.count > 1 {
            setupQueuePlayer(startingAt: activeTrackIndex, autoPlay: isPlaying())
        }
    }

    public func resetQueue() {
        isGaplessMode = false
        gaplessTracks = []
        album = nil
        queueUrls = []
        activeTrackIndex = 0
        legacyIndex = 0
        pendingAutoPlay = false
        playWhenReadyFlag = false
        teardownQueuePlayer()
        player.pause()
        player.replaceCurrentItem(with: nil)
        emitState("idle")
    }

    public func skipTo(index: Double) {
        seekToTrack(index: index)
        play()
    }

    public func removeUpcomingTracks() {
        if activeTrackIndex + 1 < queueUrls.count {
            queueUrls = Array(queueUrls.prefix(activeTrackIndex + 1))
            allQueueItems = Array(allQueueItems.prefix(activeTrackIndex + 1))
            if queuePlayer != nil {
                setupQueuePlayer(startingAt: activeTrackIndex, autoPlay: isPlaying())
            }
        }
    }

    // MARK: - Transport

    public func play() {
        pendingAutoPlay = true
        playWhenReadyFlag = true
        startPlaybackIfReady()
        updateNowPlayingPlaybackState()
        emitState(mapState())
    }

    public func pause() {
        cancelTransitionFade(restoreVolume: true)
        pendingAutoPlay = false
        playWhenReadyFlag = false
        activePlayer.pause()
        updateNowPlayingPlaybackState()
        emitState("paused")
    }

    public func stop() {
        cancelTransitionFade(restoreVolume: true)
        pendingAutoPlay = false
        playWhenReadyFlag = false
        activePlayer.pause()
        seek(seconds: 0)
        updateNowPlayingPlaybackState()
        emitState("stopped")
    }

    public func next() {
        if isGaplessMode {
            skipToNextTrack()
            return
        }
        if activeTrackIndex + 1 < queueUrls.count {
            advanceQueueToNextTrack()
        }
    }

    public func previous() {
        if isGaplessMode {
            skipToPreviousTrack()
            return
        }
        if currentTime() > 3 {
            seek(seconds: 0)
        } else if activeTrackIndex > 0 {
            seekToTrack(index: Double(activeTrackIndex - 1))
            play()
        } else {
            seek(seconds: 0)
        }
    }

    public func seek(seconds: Double) {
        let clamped = max(0, seconds)
        let time = CMTime(seconds: clamped, preferredTimescale: 600)
        // Capture play intent before the seek (rate may flicker to 0 mid-seek).
        let shouldResume =
            playWhenReadyFlag || pendingAutoPlay || activePlayer.rate > 0.01
        if shouldResume {
            playWhenReadyFlag = true
            pendingAutoPlay = true
        }
        seekGeneration += 1
        let generation = seekGeneration
        // Match Android: block remote pause while seek/HLS rebuffer settles.
        seekGuardUntil = Date().addingTimeInterval(1.8)

        let target = activePlayer
        // Rapid slider scrubs: drop older in-flight seeks so only the last one lands.
        target.currentItem?.cancelPendingSeeks()
        target.seek(
            to: time,
            toleranceBefore: .positiveInfinity,
            toleranceAfter: .positiveInfinity
        ) { [weak self] _ in
            guard let self = self, generation == self.seekGeneration else { return }
            if shouldResume {
                // AVPlayer is configured to wait for enough HLS data, then resume.
                // One owner (native) and one play call avoids delayed pause/restart races.
                self.play()
            }
            self.updateNowPlayingElapsedTime()
            self.updateNowPlayingPlaybackState()
            self.emitState(self.mapState())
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
        return Double(activeTrackIndex)
    }

    public func buffered() -> Double {
        guard let item = activePlayer.currentItem else { return 0 }
        let ranges = item.loadedTimeRanges
        guard let range = ranges.first?.timeRangeValue else { return currentTime() }
        let end = CMTimeGetSeconds(range.start) + CMTimeGetSeconds(range.duration)
        return end.isNaN ? 0 : end
    }

    public func getPlaybackStateValue() -> String {
        return mapState()
    }

    public func getPlayWhenReady() -> Bool {
        return playWhenReadyFlag
    }

    public func setPlayWhenReady(value: Bool) {
        playWhenReadyFlag = value
        pendingAutoPlay = value
        if value {
            play()
        } else {
            pause()
        }
    }

    public func getRate() -> Double {
        return Double(playbackRate)
    }

    public func setRate(rate: Double) {
        playbackRate = Float(max(0.25, min(3.0, rate)))
        if isPlaying() {
            activePlayer.rate = playbackRate
        }
    }

    public func getRepeatModeValue() -> String {
        return repeatModeValue
    }

    public func setRepeatModeValue(mode: String) {
        repeatModeValue = mode
    }

    public func retry() {
        cancelTransitionFade(restoreVolume: true)
        if queuePlayer != nil || (isGaplessMode && !gaplessTracks.isEmpty) || queueUrls.count > 1 {
            setupQueuePlayer(startingAt: activeTrackIndex, autoPlay: playWhenReadyFlag)
            return
        }
        guard activeTrackIndex < queueUrls.count else { return }
        replaceItem(url: queueUrls[activeTrackIndex], autoPlay: playWhenReadyFlag)
    }

    // MARK: - Crossfade extension

    public func setCrossfadeDuration(seconds: Double) {
        crossfadeDurationSeconds = max(0, seconds)
        if crossfadeDurationSeconds == 0 {
            cancelTransitionFade(restoreVolume: true)
        }
    }

    public func getCrossfadeDuration() -> Double {
        return crossfadeDurationSeconds
    }

    // MARK: - Volume

    public func setVolume(value: Double) {
        let clamped = max(0.0, min(1.0, value))
        previousVolume = Float(clamped)
        if !isFadingOut && !pendingFadeIn {
            activePlayer.volume = Float(clamped)
        }
        if clamped > 0 {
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

    public func updateNowPlayingMetadata(
        title: String,
        artist: String,
        artworkUrl: String,
        duration: Double
    ) {
        updateRemoteCommandAvailability()
        nowPlayingInfo[MPMediaItemPropertyTitle] = title
        nowPlayingInfo[MPMediaItemPropertyArtist] = artist
        let queueCount = isGaplessMode ? gaplessTracks.count : queueUrls.count
        if queueCount > 0 {
            nowPlayingInfo[MPNowPlayingInfoPropertyPlaybackQueueCount] = queueCount
            nowPlayingInfo[MPNowPlayingInfoPropertyPlaybackQueueIndex] =
                min(max(0, activeTrackIndex), queueCount - 1)
        } else {
            nowPlayingInfo.removeValue(forKey: MPNowPlayingInfoPropertyPlaybackQueueCount)
            nowPlayingInfo.removeValue(forKey: MPNowPlayingInfoPropertyPlaybackQueueIndex)
        }
        if duration > 0 {
            nowPlayingInfo[MPMediaItemPropertyPlaybackDuration] = duration
        } else {
            nowPlayingInfo.removeValue(forKey: MPMediaItemPropertyPlaybackDuration)
        }

        // Drop stale artwork immediately when the track (or URL) changes.
        if artworkUrl != artworkLoadURL {
            artworkLoadTask?.cancel()
            artworkLoadTask = nil
            artworkLoadURL = artworkUrl
            nowPlayingInfo.removeValue(forKey: MPMediaItemPropertyArtwork)
        }

        if !artworkUrl.isEmpty, let url = URL(string: artworkUrl) {
            let requested = artworkUrl
            let task = URLSession.shared.dataTask(with: url) { [weak self] data, _, _ in
                guard let self = self,
                      let data = data,
                      let image = UIImage(data: data),
                      self.artworkLoadURL == requested
                else { return }
                DispatchQueue.main.async {
                    guard self.artworkLoadURL == requested else { return }
                    self.nowPlayingInfo[MPMediaItemPropertyArtwork] =
                        MPMediaItemArtwork(boundsSize: image.size) { _ in image }
                    MPNowPlayingInfoCenter.default().nowPlayingInfo = self.nowPlayingInfo
                }
            }
            artworkLoadTask = task
            task.resume()
        }

        updateNowPlayingElapsedTime()
        updateNowPlayingPlaybackState()
        MPNowPlayingInfoCenter.default().nowPlayingInfo = nowPlayingInfo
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

    public func onPlaybackStateChanged(callback: @escaping () -> Void) -> () -> Void {
        let id = UUID()
        playbackStateListeners[id] = callback
        return { [weak self] in self?.playbackStateListeners.removeValue(forKey: id) }
    }

    public func onPlaybackError(callback: @escaping () -> Void) -> () -> Void {
        let id = UUID()
        playbackErrorListeners[id] = callback
        return { [weak self] in self?.playbackErrorListeners.removeValue(forKey: id) }
    }

    public func onRemoteCommand(callback: @escaping () -> Void) -> () -> Void {
        let id = UUID()
        remoteCommandListeners[id] = callback
        return { [weak self] in self?.remoteCommandListeners.removeValue(forKey: id) }
    }

    public func getLastErrorMessage() throws -> String {
        return lastErrorMessage
    }

    public func getLastRemoteCommand() throws -> String {
        return lastRemoteCommand
    }

    public func getLastRemoteValue() throws -> Double {
        return lastRemoteValue
    }

    // MARK: - Helpers

    private var activePlayer: AVPlayer {
        queuePlayer ?? player
    }

    /// Crossfade is for legacy URL queues only — gapless album mode keeps volume at 1.0 through handoffs.
    private var crossfadeEnabled: Bool {
        !isGaplessMode && crossfadeDurationSeconds > 0
    }

    private func mapState() -> String {
        if let item = activePlayer.currentItem, item.status == .failed {
            return "error"
        }
        if isPlaying() { return "playing" }
        if pendingAutoPlay { return "buffering" }
        if activePlayer.currentItem == nil { return "idle" }
        if activePlayer.currentItem?.status == .readyToPlay {
            return playWhenReadyFlag ? "buffering" : "paused"
        }
        return "loading"
    }

    private func emitState(_ state: String) {
        if state == lastState { return }
        lastState = state
        Array(playbackStateListeners.values).forEach { $0() }
    }

    private func emitRemote(_ command: String, value: Double = 0) {
        lastRemoteCommand = command
        lastRemoteValue = value
        Array(remoteCommandListeners.values).forEach { $0() }
    }

    private static func resolveURL(_ raw: String) -> URL? {
        if raw.hasPrefix("file://") || raw.hasPrefix("http://") || raw.hasPrefix("https://") || raw.hasPrefix("content://") {
            return URL(string: raw)
        }
        if raw.hasPrefix("/") {
            return URL(fileURLWithPath: raw)
        }
        return URL(string: raw)
    }

    private func teardownQueuePlayer() {
        cancelTransitionFade(restoreVolume: true)
        stopPrebufferingObserver()
        if timeObserverPlayer === queuePlayer {
            removePeriodicTimeObserver()
        }
        queueCurrentItemObservation?.invalidate()
        queueCurrentItemObservation = nil
        itemStatusObservation?.invalidate()
        itemStatusObservation = nil
        queuePlayer?.pause()
        queuePlayer?.removeAllItems()
        queuePlayer = nil
        allQueueItems = []
        prerolledItems = []
    }

    private func makePlayerItem(url: URL, trackIndex: Int? = nil) -> AVPlayerItem {
        let asset = AVURLAsset(
            url: url,
            options: [AVURLAssetPreferPreciseDurationAndTimingKey: true]
        )
        let item = AVPlayerItem(asset: asset)
        item.preferredForwardBufferDuration = forwardBufferDurationSeconds
        item.canUseNetworkResourcesForLiveStreamingWhilePaused = true
        item.audioTimePitchAlgorithm = .timeDomain
        if #available(iOS 15.0, *) {
            item.startsOnFirstEligibleVariant = true
        }
        if let trackIndex,
           isGaplessMode,
           gaplessTracks.indices.contains(trackIndex)
        {
            let track = gaplessTracks[trackIndex]
            if track.duration > 0 {
                // End at catalog duration to avoid AAC remainder/priming overlap at boundaries.
                item.forwardPlaybackEndTime = CMTime(
                    seconds: track.duration,
                    preferredTimescale: gaplessAudioSampleRate
                )
            }
        }
        return item
    }

    private func queueIndex(for item: AVPlayerItem?) -> Int? {
        guard let item = item else { return nil }
        return allQueueItems.firstIndex(where: { $0 === item })
    }

    private func setupQueuePlayer(startingAt index: Int, autoPlay: Bool) {
        guard !queueUrls.isEmpty else {
            teardownQueuePlayer()
            player.replaceCurrentItem(with: nil)
            emitState("idle")
            return
        }

        let start = max(0, min(index, queueUrls.count - 1))
        let preservedVolume = queuePlayer?.volume ?? player.volume
        teardownQueuePlayer()
        player.pause()
        player.replaceCurrentItem(with: nil)

        allQueueItems = queueUrls.enumerated().map { index, url in
            makePlayerItem(url: url, trackIndex: isGaplessMode ? index : nil)
        }
        guard start < allQueueItems.count else { return }

        let queuedItems = Array(allQueueItems[start...])
        let qp = AVQueuePlayer()
        qp.actionAtItemEnd = .advance
        // Let AVFoundation wait for HLS data and resume automatically after seeks.
        // Upcoming items are already prebuffered, so this remains gapless in practice.
        qp.automaticallyWaitsToMinimizeStalling = true
        qp.volume = preservedVolume

        var previousItem: AVPlayerItem?
        for item in queuedItems {
            qp.insert(item, after: previousItem)
            previousItem = item
        }

        queuePlayer = qp
        activeTrackIndex = start
        legacyIndex = start
        pendingAutoPlay = autoPlay
        if autoPlay {
            playWhenReadyFlag = true
        }

        attachTimeObserver(to: qp)
        observeQueuePlayer()
        observeCurrentItemStatus(qp.currentItem)
        startPrebufferingNextItem()

        if isGaplessMode {
            updateNowPlayingForActiveTrack()
            prerollUpcomingGaplessItems(on: qp)
        }

        if autoPlay {
            startPlaybackIfReady()
            if pendingAutoPlay {
                emitState("buffering")
            }
        }
    }

    private func advanceQueueToNextTrack() {
        guard activeTrackIndex + 1 < queueUrls.count else { return }
        volumeFadeTimer?.invalidate()
        volumeFadeTimer = nil
        isFadingOut = false

        if let qp = queuePlayer, qp.items().count > 1 {
            pendingFadeIn = crossfadeEnabled && !isMuted
            if pendingFadeIn {
                qp.volume = 0
            } else {
                qp.volume = previousVolume
            }
            qp.advanceToNextItem()
            play()
            return
        }

        seekToTrack(index: Double(activeTrackIndex + 1))
        play()
    }

    private func observeQueuePlayer() {
        queueCurrentItemObservation?.invalidate()
        queueCurrentItemObservation = queuePlayer?.observe(\.currentItem, options: [.new]) {
            [weak self] qp, _ in
            guard let self = self else { return }

            self.observeCurrentItemStatus(qp.currentItem)

            guard let idx = self.queueIndex(for: qp.currentItem) else { return }
            let changed = self.activeTrackIndex != idx
            self.activeTrackIndex = idx
            self.legacyIndex = idx
            if self.isGaplessMode {
                // Metadata-only refresh — never rebuild the AVQueuePlayer here.
                self.updateNowPlayingForActiveTrack()
                self.updateNowPlayingElapsedTime()
                self.updateNowPlayingPlaybackState()
                self.maintainGaplessPlayback(on: qp)
                self.prerollUpcomingGaplessItems(on: qp)
            }
            if changed {
                if self.pendingFadeIn || self.isFadingOut {
                    self.beginFadeInAfterAdvance()
                }
                Array(self.activeTrackChangedListeners.values).forEach { $0() }
            }
        }
    }

    private func observeCurrentItemStatus(_ item: AVPlayerItem?) {
        itemStatusObservation?.invalidate()
        guard let item = item else { return }

        itemStatusObservation = item.observe(\.status, options: [.new, .initial]) { [weak self] item, _ in
            guard let self = self else { return }
            switch item.status {
            case .readyToPlay:
                self.startPlaybackIfReady()
                self.prebufferUpcomingItemIfNeeded()
                if self.isGaplessMode, let qp = self.queuePlayer {
                    self.maintainGaplessPlayback(on: qp)
                }
                self.emitState(self.mapState())
            case .failed:
                self.pendingAutoPlay = false
                self.lastErrorMessage = item.error?.localizedDescription ?? "unknown"
                Array(self.playbackErrorListeners.values).forEach { $0() }
                self.emitState("error")
            default:
                break
            }
        }
    }

    private func replaceItem(url: URL, autoPlay: Bool) {
        pendingAutoPlay = autoPlay
        if autoPlay {
            playWhenReadyFlag = true
        }
        teardownQueuePlayer()
        attachTimeObserver(to: player)
        emitState("buffering")

        let item = AVPlayerItem(url: url)
        player.replaceCurrentItem(with: item)
        observeCurrentItemStatus(item)
    }

    private func startPlaybackIfReady() {
        guard pendingAutoPlay else { return }
        guard let item = activePlayer.currentItem, item.status == .readyToPlay else { return }

        pendingAutoPlay = false
        playWhenReadyFlag = true
        activePlayer.play()
        if playbackRate != 1 {
            activePlayer.rate = playbackRate
        }
        updateNowPlayingPlaybackState()
        emitState("playing")
    }

    private func advanceToNextQueueUrl() {
        advanceQueueToNextTrack()
        DispatchQueue.main.async { [weak self] in
            guard let self else { return }
            Array(self.trackEndListeners.values).forEach { $0() }
            Array(self.activeTrackChangedListeners.values).forEach { $0() }
        }
    }

    private func handleQueueEndOrRepeat() {
        switch repeatModeValue {
        case "track":
            seek(seconds: 0)
            play()
        case "queue":
            if !queueUrls.isEmpty {
                setupQueuePlayer(startingAt: 0, autoPlay: true)
                Array(activeTrackChangedListeners.values).forEach { $0() }
            }
        default:
            DispatchQueue.main.async { [weak self] in
                guard let self else { return }
                Array(self.queueEndedListeners.values).forEach { $0() }
                self.emitState("ended")
            }
        }
    }

    private func configureAudioSession() {
        do {
            let session = AVAudioSession.sharedInstance()
            try session.setCategory(.playback, mode: .default, options: [.allowAirPlay, .allowBluetoothHFP, .allowBluetoothA2DP])
            // Align IO buffer with 44.1 kHz frame size for tighter handoffs between queued items.
            try session.setPreferredIOBufferDuration(1024.0 / Double(gaplessAudioSampleRate))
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
        stopPrebufferingObserver()
        removePeriodicTimeObserver()
        queueCurrentItemObservation?.invalidate()
        itemStatusObservation?.invalidate()
    }

    private func removePeriodicTimeObserver() {
        if let observer = timeObserver, let owner = timeObserverPlayer {
            owner.removeTimeObserver(observer)
        }
        timeObserver = nil
        timeObserverPlayer = nil
    }

    private func removePrebufferTimeObserver() {
        if let observer = prebufferTimeObserver, let owner = prebufferObserverPlayer {
            owner.removeTimeObserver(observer)
        }
        prebufferTimeObserver = nil
        prebufferObserverPlayer = nil
    }

    @objc private func handleInterruption(notification: Notification) {
        guard let userInfo = notification.userInfo,
              let typeValue = userInfo[AVAudioSessionInterruptionTypeKey] as? UInt,
              let type = AVAudioSession.InterruptionType(rawValue: typeValue)
        else { return }

        if type == .began {
            // Keep playWhenReady so an allowed interruption end can resume.
            activePlayer.pause()
            updateNowPlayingPlaybackState()
            emitState(mapState())
        } else if type == .ended {
            let optionsValue = userInfo[AVAudioSessionInterruptionOptionKey] as? UInt ?? 0
            let options = AVAudioSession.InterruptionOptions(rawValue: optionsValue)
            if options.contains(.shouldResume), playWhenReadyFlag || pendingAutoPlay {
                play()
            }
        }
    }

    @objc private func itemDidFinish(notification: Notification) {
        guard let finishedItem = notification.object as? AVPlayerItem else { return }

        if queuePlayer != nil {
            guard allQueueItems.contains(where: { $0 === finishedItem }) else { return }
            Array(trackEndListeners.values).forEach { $0() }
            if queuePlayer?.currentItem == nil {
                handleQueueEndOrRepeat()
            } else if isGaplessMode, let qp = queuePlayer {
                maintainGaplessPlayback(on: qp)
                prerollUpcomingGaplessItems(on: qp)
            }
            return
        }

        guard finishedItem == player.currentItem else { return }
        advanceToNextQueueUrl()
    }

    private func observePlayback() {
        attachTimeObserver(to: player)
    }

    private func attachTimeObserver(to observedPlayer: AVPlayer) {
        removePeriodicTimeObserver()

        let interval = CMTime(seconds: 0.25, preferredTimescale: 600)
        timeObserver = observedPlayer.addPeriodicTimeObserver(forInterval: interval, queue: .main) {
            [weak self] _ in
            self?.updateNowPlayingElapsedTime()
            self?.prebufferUpcomingItemIfNeeded()
        }
        timeObserverPlayer = observedPlayer
    }

    private func startPrebufferingNextItem() {
        removePrebufferTimeObserver()
        guard let qp = queuePlayer else { return }

        let interval = CMTime(
            seconds: isGaplessMode ? 0.1 : 0.5,
            preferredTimescale: 600
        )
        prebufferTimeObserver = qp.addPeriodicTimeObserver(forInterval: interval, queue: .main) {
            [weak self] _ in
            self?.prebufferUpcomingItemIfNeeded()
        }
        prebufferObserverPlayer = qp
        prebufferUpcomingItemIfNeeded()
    }

    private func stopPrebufferingObserver() {
        removePrebufferTimeObserver()
    }

    private func prebufferUpcomingItemIfNeeded() {
        guard let qp = queuePlayer else { return }

        let queuedItems = qp.items()
        guard queuedItems.count >= 2,
              let currentItem = qp.currentItem,
              let currentQueueIndex = queuedItems.firstIndex(where: { $0 === currentItem })
        else { return }

        let nextIndex = currentQueueIndex + 1
        guard nextIndex < queuedItems.count else { return }
        let nextItem = queuedItems[nextIndex]
        guard nextItem.status != .failed else { return }

        let duration = CMTimeGetSeconds(currentItem.duration)
        let position = CMTimeGetSeconds(qp.currentTime())
        guard duration.isFinite, duration > 0 else { return }
        let remaining = duration - position

        if crossfadeEnabled,
           !isFadingOut,
           !isMuted,
           remaining.isFinite,
           remaining > 0,
           remaining <= crossfadeDurationSeconds + 0.05,
           isPlaying()
        {
            beginFadeOutBeforeAdvance(duration: min(crossfadeDurationSeconds, max(0.05, remaining)))
        }

        if prerolledItems.contains(ObjectIdentifier(nextItem)), nextItem.status == .readyToPlay {
            return
        }

        let shouldPreroll = nextItem.status != .readyToPlay
            || isGaplessMode
            || (remaining.isFinite && remaining <= prebufferLeadTimeSeconds)

        guard shouldPreroll else { return }

        prerollQueueItem(nextItem)
    }

    private func prerollUpcomingGaplessItems(on qp: AVQueuePlayer) {
        guard isGaplessMode else { return }

        let queuedItems = qp.items()
        guard queuedItems.count >= 2,
              let currentItem = qp.currentItem,
              let currentQueueIndex = queuedItems.firstIndex(where: { $0 === currentItem })
        else { return }

        let nextIndex = currentQueueIndex + 1
        guard nextIndex < queuedItems.count else { return }
        for nextItem in queuedItems[nextIndex...] {
            prerollQueueItem(nextItem)
        }
    }

    private func maintainGaplessPlayback(on qp: AVQueuePlayer) {
        guard isGaplessMode, playWhenReadyFlag || pendingAutoPlay else { return }
        guard qp.currentItem?.status == .readyToPlay else { return }
        if qp.rate == 0 {
            qp.play()
            if playbackRate != 1 {
                qp.rate = playbackRate
            }
        }
    }

    /// Load the upcoming item's HLS pipeline before the current track ends.
    private func prerollQueueItem(_ item: AVPlayerItem) {
        let itemID = ObjectIdentifier(item)
        guard !prerolledItems.contains(itemID) else { return }
        prerolledItems.insert(itemID)
        item.canUseNetworkResourcesForLiveStreamingWhilePaused = true
        item.preferredForwardBufferDuration = forwardBufferDurationSeconds
        item.seek(
            to: .zero,
            toleranceBefore: .zero,
            toleranceAfter: .zero
        ) { _ in }
    }

    /// Soft volume duck: fade current out, let AVQueuePlayer advance, fade next in.
    /// Avoids a second AVPlayer overlapping HLS (that path caused clicks/noise).
    private func beginFadeOutBeforeAdvance(duration: Double) {
        guard !isFadingOut, queuePlayer != nil else { return }
        isFadingOut = true
        pendingFadeIn = true
        fadeVolume(to: 0, duration: max(0.05, duration)) { [weak self] in
            self?.isFadingOut = false
        }
    }

    private func beginFadeInAfterAdvance() {
        guard crossfadeEnabled, !isMuted else {
            pendingFadeIn = false
            isFadingOut = false
            activePlayer.volume = previousVolume
            return
        }

        pendingFadeIn = true
        isFadingOut = false
        activePlayer.volume = 0
        fadeVolume(to: previousVolume, duration: crossfadeDurationSeconds) { [weak self] in
            self?.pendingFadeIn = false
        }
    }

    private func fadeVolume(to target: Float, duration: Double, completion: (() -> Void)? = nil) {
        volumeFadeTimer?.invalidate()

        let fadingPlayer = activePlayer
        let start = fadingPlayer.volume
        let steps = max(8, Int(duration / 0.016))
        let interval = duration / Double(steps)
        var step = 0

        volumeFadeTimer = Timer.scheduledTimer(withTimeInterval: interval, repeats: true) {
            [weak self] timer in
            guard self != nil else {
                timer.invalidate()
                return
            }
            step += 1
            let linear = min(1.0, Double(step) / Double(steps))
            // Cosine ease — fewer audible steps than a linear ramp.
            let eased = 0.5 - 0.5 * cos(linear * Double.pi)
            fadingPlayer.volume = start + (target - start) * Float(eased)
            if step >= steps {
                timer.invalidate()
                self?.volumeFadeTimer = nil
                fadingPlayer.volume = target
                completion?()
            }
        }
    }

    private func cancelTransitionFade(restoreVolume: Bool) {
        volumeFadeTimer?.invalidate()
        volumeFadeTimer = nil
        isFadingOut = false
        pendingFadeIn = false
        if restoreVolume, !isMuted {
            activePlayer.volume = previousVolume
        }
    }

    // MARK: - Now Playing

    private func updateNowPlayingForActiveTrack() {
        guard isGaplessMode, activeTrackIndex < gaplessTracks.count else { return }
        let track = gaplessTracks[activeTrackIndex]
        updateNowPlayingMetadata(
            title: track.title,
            artist: track.artist.isEmpty ? (album?.artist ?? "") : track.artist,
            artworkUrl: track.artwork,
            duration: track.duration
        )
    }

    private func updateNowPlayingElapsedTime() {
        let progress = getTrackProgress()
        // iOS disables the Control Center scrubber when duration is missing/zero
        // or elapsed time falls outside it. Refresh both together from native state.
        if progress.duration > 0, progress.duration.isFinite {
            nowPlayingInfo[MPMediaItemPropertyPlaybackDuration] = progress.duration
            nowPlayingInfo[MPNowPlayingInfoPropertyElapsedPlaybackTime] =
                min(max(0, progress.position), progress.duration)
        } else {
            nowPlayingInfo[MPNowPlayingInfoPropertyElapsedPlaybackTime] =
                max(0, progress.position)
        }
        // Always pair elapsed time with intended rate so Control Center does not flip to paused.
        let intendingToPlay = isPlaying() || playWhenReadyFlag || pendingAutoPlay
        nowPlayingInfo[MPNowPlayingInfoPropertyPlaybackRate] =
            intendingToPlay ? Double(playbackRate) : 0.0
        nowPlayingInfo[MPNowPlayingInfoPropertyDefaultPlaybackRate] = Double(playbackRate)
        MPNowPlayingInfoCenter.default().nowPlayingInfo = nowPlayingInfo
        MPNowPlayingInfoCenter.default().playbackState =
            intendingToPlay ? .playing : .paused
    }

    private func updateNowPlayingPlaybackState() {
        let intendingToPlay = isPlaying() || playWhenReadyFlag || pendingAutoPlay
        nowPlayingInfo[MPNowPlayingInfoPropertyPlaybackRate] =
            intendingToPlay ? Double(playbackRate) : 0.0
        nowPlayingInfo[MPNowPlayingInfoPropertyDefaultPlaybackRate] = Double(playbackRate)
        MPNowPlayingInfoCenter.default().nowPlayingInfo = nowPlayingInfo
        MPNowPlayingInfoCenter.default().playbackState =
            intendingToPlay ? .playing : .paused
    }

    private func setupRemoteCommandCenter() {
        updateRemoteCommandAvailability()

        commandCenter.playCommand.addTarget { [weak self] _ in
            self?.emitRemote("play")
            self?.play()
            return .success
        }
        commandCenter.pauseCommand.addTarget { [weak self] _ in
            guard let self = self else { return .commandFailed }
            // Spurious pause while seek rate flickers (same issue Android MediaSession guards).
            if self.isSeekGuarded, self.playWhenReadyFlag || self.pendingAutoPlay {
                return .success
            }
            self.emitRemote("pause")
            self.pause()
            return .success
        }
        commandCenter.stopCommand.addTarget { [weak self] _ in
            self?.emitRemote("stop")
            self?.stop()
            return .success
        }
        commandCenter.togglePlayPauseCommand.addTarget { [weak self] _ in
            guard let self = self else { return .commandFailed }
            if self.isSeekGuarded, self.playWhenReadyFlag || self.pendingAutoPlay {
                // Mid-seek rate is often 0 — treat as play intent, do not toggle to pause.
                self.play()
                return .success
            }
            if self.isPlaying() || self.playWhenReadyFlag {
                self.emitRemote("pause")
                self.pause()
            } else {
                self.emitRemote("play")
                self.play()
            }
            return .success
        }
        commandCenter.nextTrackCommand.addTarget { [weak self] _ in
            self?.emitRemote("next")
            self?.next()
            return .success
        }
        commandCenter.previousTrackCommand.addTarget { [weak self] _ in
            self?.emitRemote("previous")
            self?.previous()
            return .success
        }
        commandCenter.changePlaybackPositionCommand.addTarget { [weak self] event in
            guard let self = self,
                  let e = event as? MPChangePlaybackPositionCommandEvent else { return .commandFailed }
            self.emitRemote("seek", value: e.positionTime)
            self.seek(seconds: e.positionTime)
            return .success
        }
    }

    private func updateRemoteCommandAvailability() {
        commandCenter.playCommand.isEnabled = true
        commandCenter.pauseCommand.isEnabled = true
        commandCenter.togglePlayPauseCommand.isEnabled = true
        commandCenter.nextTrackCommand.isEnabled = true
        commandCenter.previousTrackCommand.isEnabled = true
        commandCenter.changePlaybackPositionCommand.isEnabled = true
        commandCenter.stopCommand.isEnabled = true
    }
}
