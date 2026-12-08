import Foundation
import SwiftUI
import UIKit
import WatchConnectivity

/// What the iPhone is playing, as last sent in its application context.
struct NowPlaying: Equatable {
  var title: String
  var artist: String
  var playing: Bool
  var liked: Bool
  /// Seconds into the song when the phone sent this, at `sentAt`.
  var position: Double
  var duration: Double
  var sentAt: Date

  /// Where the song is now: the phone sends its position only when something changes,
  /// so the watch moves it forward itself while playing.
  func elapsed(at now: Date) -> Double {
    let p = playing ? position + now.timeIntervalSince(sentAt) : position
    return duration > 0 ? min(max(p, 0), duration) : max(p, 0)
  }
}

/// The watch's side of WatchConnectivity. The phone pushes state with updateApplicationContext
/// (latest wins, delivered even if the watch app was closed); the watch sends commands with sendMessage.
final class PhoneLink: NSObject, ObservableObject, WCSessionDelegate {
  static let shared = PhoneLink()

  @Published private(set) var state: NowPlaying?
  @Published private(set) var artwork: UIImage?
  @Published private(set) var reachable = false
  @Published var notice: String?

  private override init() {
    super.init()
    guard WCSession.isSupported() else { return }
    WCSession.default.delegate = self
    WCSession.default.activate()
  }

  // MARK: Commands

  enum Command: String { case toggle, next, previous, like }

  func send(_ command: Command) {
    // Answer the tap right away; the phone's next update confirms or corrects it.
    if var s = state {
      switch command {
      case .toggle:
        s.position = s.elapsed(at: Date())
        s.sentAt = Date()
        s.playing.toggle()
      case .like:
        s.liked.toggle()
      case .next, .previous:
        break
      }
      state = s
    }
    let session = WCSession.default
    guard session.activationState == .activated else {
      notice = "Connecting to iPhone…"
      return
    }
    let message: [String: Any] = ["cmd": command.rawValue, "at": Date().timeIntervalSince1970]
    if session.isReachable {
      session.sendMessage(message, replyHandler: nil) { [weak self] _ in
        DispatchQueue.main.async { self?.notice = "Open KokilaMusic on your iPhone" }
      }
    } else if command == .like {
      // A like still makes sense later; play/pause or skip arriving minutes late would not.
      session.transferUserInfo(message)
    } else {
      notice = "iPhone not reachable"
    }
  }

  // MARK: WCSessionDelegate

  func session(_ session: WCSession, activationDidCompleteWith activationState: WCSessionActivationState, error: Error?) {
    let context = session.receivedApplicationContext
    DispatchQueue.main.async {
      self.reachable = session.isReachable
      if !context.isEmpty { self.apply(context) }
    }
  }

  func sessionReachabilityDidChange(_ session: WCSession) {
    DispatchQueue.main.async {
      self.reachable = session.isReachable
      if session.isReachable { self.notice = nil }
    }
  }

  func session(_ session: WCSession, didReceiveApplicationContext applicationContext: [String: Any]) {
    DispatchQueue.main.async { self.apply(applicationContext) }
  }

  // MARK: State

  private func apply(_ c: [String: Any]) {
    guard c["idle"] == nil, let title = c["title"] as? String else {
      state = nil
      artwork = nil
      return
    }
    let sentAt = (c["at"] as? Double).map { Date(timeIntervalSince1970: $0) } ?? Date()
    state = NowPlaying(
      title: title,
      artist: c["artist"] as? String ?? "",
      playing: c["playing"] as? Bool ?? false,
      liked: c["liked"] as? Bool ?? false,
      position: c["position"] as? Double ?? 0,
      duration: c["duration"] as? Double ?? 0,
      // The two clocks can differ by a little; never extrapolate from the future.
      sentAt: min(sentAt, Date())
    )
    if let data = c["art"] as? Data { artwork = UIImage(data: data) } else { artwork = nil }
    notice = nil
  }
}
