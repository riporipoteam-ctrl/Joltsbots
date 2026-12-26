import Foundation
import UIKit

/// Live view of a jolt's own server-side Chromium over /ws/browser (same protocol as the web client).
/// Frames are JPEG screenshots pulled on an interval; input (tap, type, key, scroll, navigate,
/// handback) puts the browser into take-over mode on the server until handed back.
@MainActor
final class BrowserSocket: ObservableObject {
    @Published var frame: UIImage?
    @Published var url: String = ""
    @Published var awake = false
    @Published var takeOver = false
    @Published var connected = false
    @Published var error: String?

    private var task: URLSessionWebSocketTask?
    private var timer: Task<Void, Never>?
    private let joltId: String

    init(joltId: String) { self.joltId = joltId }

    func connect(baseURL: URL, token: String) {
        disconnect()
        var comps = URLComponents(url: baseURL, resolvingAgainstBaseURL: false)!
        comps.scheme = comps.scheme == "https" ? "wss" : "ws"
        comps.path = "/ws/browser"
        comps.queryItems = [URLQueryItem(name: "joltId", value: joltId), URLQueryItem(name: "token", value: token)]
        guard let u = comps.url else { return }
        let t = URLSession.shared.webSocketTask(with: u)
        task = t
        t.resume()
        connected = true
        receive()
        timer = Task { [weak self] in
            while !Task.isCancelled {
                self?.send(["type": "frame"])
                try? await Task.sleep(nanoseconds: 1_200_000_000)
            }
        }
    }

    func disconnect() {
        timer?.cancel(); timer = nil
        task?.cancel(with: .goingAway, reason: nil); task = nil
        connected = false
    }

    func wake() { send(["type": "wake"]) }
    func sleep() { send(["type": "sleep"]) }
    func click(x: Double, y: Double) { send(["type": "input", "kind": "click", "x": x, "y": y]) }
    func type(_ text: String) { send(["type": "input", "kind": "type", "text": text]) }
    func key(_ k: String) { send(["type": "input", "kind": "key", "key": k]) }
    func scroll(_ dy: Double) { send(["type": "input", "kind": "scroll", "dy": dy]) }
    func navigate(_ u: String) { send(["type": "input", "kind": "navigate", "url": u]) }
    func handBack() { send(["type": "input", "kind": "handback"]) }

    private func send(_ obj: [String: Any]) {
        guard let task, let d = try? JSONSerialization.data(withJSONObject: obj), let s = String(data: d, encoding: .utf8) else { return }
        task.send(.string(s)) { [weak self] err in
            if let err { Task { @MainActor in self?.error = err.localizedDescription } }
        }
    }

    private func receive() {
        task?.receive { [weak self] result in
            Task { @MainActor in
                guard let self else { return }
                switch result {
                case .failure(let e):
                    self.connected = false
                    self.error = "Browser stream closed: \(e.localizedDescription)"
                case .success(let msg):
                    if case .string(let s) = msg { self.handle(s) }
                    self.receive()
                }
            }
        }
    }

    private func handle(_ s: String) {
        guard let d = s.data(using: .utf8), let obj = try? JSONSerialization.jsonObject(with: d) as? [String: Any] else { return }
        switch obj["type"] as? String {
        case "frame":
            awake = (obj["awake"] as? Bool) ?? false
            takeOver = (obj["takeOver"] as? Bool) ?? false
            if let u = obj["url"] as? String { url = u }
            if let img = obj["image"] as? String, let comma = img.firstIndex(of: ","),
               let data = Data(base64Encoded: String(img[img.index(after: comma)...])) {
                frame = UIImage(data: data)
            } else if !awake { frame = nil }
        case "awake": awake = true
        case "error": error = obj["error"] as? String
        default: break
        }
    }
}
