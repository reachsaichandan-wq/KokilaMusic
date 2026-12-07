import ExpoModulesCore
import Network

/// AVPlayer streams HLS only over http(s), never from a file URL. The app writes the playlists it
/// builds here, and this serves them on 127.0.0.1 (loopback only) so the player can open them.
/// Only playlists are served; the media segments they list are fetched from YouTube directly.
public class HlsServerModule: Module {
  private let queue = DispatchQueue(label: "app.simpios.hls-server")
  private var listener: NWListener?
  private var port: UInt16 = 0
  private var waiting: [Promise] = []
  private var files: [String: Data] = [:]

  public func definition() -> ModuleDefinition {
    Name("HlsServer")

    AsyncFunction("start") { (promise: Promise) in
      self.queue.async { self.start(promise) }
    }

    Function("put") { (path: String, body: String) in
      let data = Data(body.utf8)
      self.queue.sync { self.files[path] = data }
    }

    Function("drop") { (prefix: String) in
      self.queue.sync { self.files = self.files.filter { !$0.key.hasPrefix(prefix) } }
    }
  }

  // Runs on `queue`.
  private func start(_ promise: Promise) {
    if let l = listener, l.state == .ready, port != 0 {
      promise.resolve(Int(port))
      return
    }
    waiting.append(promise)
    if listener != nil { return }
    do {
      let params = NWParameters.tcp
      params.requiredLocalEndpoint = .hostPort(host: "127.0.0.1", port: .any)
      params.allowLocalEndpointReuse = true
      let l = try NWListener(using: params)
      l.stateUpdateHandler = { [weak self, weak l] state in
        guard let self, let l else { return }
        switch state {
        case .ready:
          self.port = l.port?.rawValue ?? 0
          let p = Int(self.port)
          self.flush { $0.resolve(p) }
        case .failed(let error):
          l.cancel()
          if self.listener === l { self.listener = nil; self.port = 0 }
          self.flush { $0.reject("ERR_HLS_SERVER", error.localizedDescription) }
        case .cancelled:
          if self.listener === l { self.listener = nil; self.port = 0 }
        default:
          break
        }
      }
      l.newConnectionHandler = { [weak self] c in self?.serve(c) }
      listener = l
      l.start(queue: queue)
    } catch {
      listener = nil
      flush { $0.reject("ERR_HLS_SERVER", error.localizedDescription) }
    }
  }

  private func flush(_ each: (Promise) -> Void) {
    let all = waiting
    waiting = []
    all.forEach(each)
  }

  private func serve(_ c: NWConnection) {
    c.start(queue: queue)
    c.receive(minimumIncompleteLength: 1, maximumLength: 16 * 1024) { [weak self] data, _, _, _ in
      guard let self else { c.cancel(); return }
      var status = "404 Not Found"
      var body = Data()
      var length = 0
      if let data, let request = String(data: data, encoding: .utf8),
         let line = request.components(separatedBy: "\r\n").first {
        let parts = line.split(separator: " ")
        if parts.count >= 2, parts[0] == "GET" || parts[0] == "HEAD" {
          let path = String(parts[1].split(separator: "?").first ?? "")
          if let file = self.files[path] {
            status = "200 OK"
            length = file.count
            if parts[0] == "GET" { body = file }
          }
        }
      }
      let head = "HTTP/1.1 \(status)\r\n" +
        "Content-Type: application/vnd.apple.mpegurl\r\n" +
        "Content-Length: \(length)\r\n" +
        "Cache-Control: no-store\r\n" +
        "Connection: close\r\n\r\n"
      var out = Data(head.utf8)
      out.append(body)
      c.send(content: out, completion: .contentProcessed { _ in c.cancel() })
    }
  }
}
