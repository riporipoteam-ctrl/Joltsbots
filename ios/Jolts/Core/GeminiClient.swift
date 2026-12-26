import Foundation

/// Calls the Gemini API straight from the phone with the user's own free API key.
/// No server is involved. Free-tier models are tried in order, so one retired model
/// does not break replies.
struct GeminiClient {
    var apiKey: String

    static let models = ["gemini-4-hydrogen", "gemini-3.8-flash", "gemini-2.5-flash"]

    struct Reply { var text: String; var model: String }

    func reply(system: String, contents: [[String: Any]]) async throws -> Reply {
        var lastNotFound: String?
        for model in Self.models {
            do {
                let text = try await call(model: model, system: system, contents: contents)
                return Reply(text: text, model: model)
            } catch let e as ModelUnavailable {
                lastNotFound = e.message
                continue
            }
        }
        throw BackendError(message: lastNotFound ?? "No Gemini model answered. Try again in a moment.")
    }

    struct ModelUnavailable: Error { var message: String }

    private func call(model: String, system: String, contents: [[String: Any]]) async throws -> String {
        guard let url = URL(string: "https://generativelanguage.googleapis.com/v1beta/models/\(model):generateContent") else {
            throw BackendError(message: "Bad Gemini URL.")
        }
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.timeoutInterval = 90
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.setValue(apiKey, forHTTPHeaderField: "x-goog-api-key")
        let body: [String: Any] = [
            "system_instruction": ["parts": [["text": system]]],
            "contents": contents,
            "generationConfig": ["temperature": 0.8, "maxOutputTokens": 1400],
        ]
        req.httpBody = try JSONSerialization.data(withJSONObject: body)

        let data: Data
        let resp: URLResponse
        do {
            (data, resp) = try await URLSession.shared.data(for: req)
        } catch {
            throw BackendError(message: "Can't reach Gemini. Check your internet connection.")
        }
        let status = (resp as? HTTPURLResponse)?.statusCode ?? 0
        let json = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
        let serverMessage = ((json?["error"] as? [String: Any])?["message"] as? String) ?? ""

        if (200..<300).contains(status) {
            guard let candidates = json?["candidates"] as? [[String: Any]],
                  let content = candidates.first?["content"] as? [String: Any],
                  let parts = content["parts"] as? [[String: Any]] else {
                throw BackendError(message: "Gemini sent an empty answer. Try again.")
            }
            let text = parts.compactMap { $0["text"] as? String }.joined()
            if text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                throw BackendError(message: "Gemini sent an empty answer. Try again.")
            }
            return text
        }
        if status == 404 { throw ModelUnavailable(message: serverMessage.isEmpty ? "Model \(model) is not available." : serverMessage) }
        if status == 400 || status == 401 || status == 403 {
            if serverMessage.localizedCaseInsensitiveContains("api key") || status == 401 || status == 403 {
                throw BackendError(message: "Your Gemini API key was rejected. Check or replace it in Settings.")
            }
            throw BackendError(message: serverMessage.isEmpty ? "Gemini refused the request." : serverMessage)
        }
        if status == 429 { throw BackendError(message: "Gemini rate limit reached. Wait a minute and try again.") }
        throw BackendError(message: serverMessage.isEmpty ? "Gemini request failed (\(status))." : serverMessage)
    }
}
