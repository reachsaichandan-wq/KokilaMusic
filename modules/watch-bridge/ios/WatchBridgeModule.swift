import ExpoModulesCore
import UIKit
import WatchConnectivity

/// The iPhone side of the Apple Watch app. JS calls `update` with what is playing; this turns the
/// artwork URL into a small JPEG and hands it all to the watch as the application context (latest
/// wins, delivered even if the watch app is closed). Commands from the watch come back as
/// `onCommand` events. The watch app never plays anything: it is a remote.
public class WatchBridgeModule: Module {
  public func definition() -> ModuleDefinition {
    Name("WatchBridge")

    Events("onCommand")

    OnCreate {
      WatchLink.shared.onCommand = { [weak self] cmd in
        self?.sendEvent("onCommand", ["cmd": cmd])
      }
      WatchLink.shared.start()
    }

    Function("isSupported") { () -> Bool in
      WCSession.isSupported()
    }

    Function("update") { (state: [String: Any]) in
      WatchLink.shared.update(state)
    }
  }
}

final class WatchLink: NSObject, WCSessionDelegate {
  static let shared = WatchLink()

  /// Called on the main thread with "toggle", "next", "previous" or "like".
  var onCommand: ((String) -> Void)?

  private let queue = DispatchQueue(label: "app.simpios.watch-link")
  private var last: [String: Any]?
  private var artURL: String?
  private var artData: Data?

  func start() {
    guard WCSession.isSupported() else { return }
    let session = WCSession.default
    if session.delegate == nil { session.delegate = self }
    if session.activationState != .activated { session.activate() }
  }

  func update(_ state: [String: Any]) {
    queue.async {
      self.last = state
      self.push()
    }
  }

  // Runs on `queue`.
  private func push() {
    guard var context = last else { return }
    let session = WCSession.default
    guard WCSession.isSupported(), session.activationState == .activated, session.isPaired, session.isWatchAppInstalled else { return }
    let url = context.removeValue(forKey: "artwork") as? String
    if url != artURL {
      artURL = url
      artData = url.flatMap(Self.thumbnail)
    }
    if let data = artData { context["art"] = data }
    do {
      try session.updateApplicationContext(context)
    } catch {
      NSLog("[WatchBridge] updateApplicationContext failed: \(error.localizedDescription)")
    }
  }

  /// A 120 px square JPEG: small enough for the application context, sharp enough for the watch.
  private static func thumbnail(_ string: String) -> Data? {
    guard let url = URL(string: string), let data = try? Data(contentsOf: url), let image = UIImage(data: data) else { return nil }
    let side: CGFloat = 120
    let scale = max(side / image.size.width, side / image.size.height)
    let size = CGSize(width: image.size.width * scale, height: image.size.height * scale)
    let format = UIGraphicsImageRendererFormat()
    format.scale = 1
    let out = UIGraphicsImageRenderer(size: CGSize(width: side, height: side), format: format).image { _ in
      image.draw(in: CGRect(x: (side - size.width) / 2, y: (side - size.height) / 2, width: size.width, height: size.height))
    }
    return out.jpegData(compressionQuality: 0.7)
  }

  private func handle(_ message: [String: Any]) {
    guard let cmd = message["cmd"] as? String else { return }
    // Commands queued while the phone was away (transferUserInfo) only matter for a like.
    if cmd != "like", let at = message["at"] as? Double, Date().timeIntervalSince1970 - at > 15 { return }
    DispatchQueue.main.async { self.onCommand?(cmd) }
  }

  // MARK: WCSessionDelegate

  func session(_ session: WCSession, activationDidCompleteWith activationState: WCSessionActivationState, error: Error?) {
    if activationState == .activated { queue.async { self.push() } }
  }

  func sessionDidBecomeInactive(_ session: WCSession) {}

  func sessionDidDeactivate(_ session: WCSession) {
    // The user switched to another watch: start again with the new one.
    session.activate()
  }

  func sessionWatchStateDidChange(_ session: WCSession) {
    // The watch app was just installed, or the watch paired: send it what is playing now.
    queue.async { self.push() }
  }

  func session(_ session: WCSession, didReceiveMessage message: [String: Any]) {
    handle(message)
  }

  func session(_ session: WCSession, didReceiveMessage message: [String: Any], replyHandler: @escaping ([String: Any]) -> Void) {
    handle(message)
    replyHandler(["ok": true])
  }

  func session(_ session: WCSession, didReceiveUserInfo userInfo: [String: Any] = [:]) {
    handle(userInfo)
  }
}
