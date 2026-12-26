import Foundation

/// Effort levels offered in the composer. Low is fast and quota-saving, Medium is the
/// everyday default, High thinks longer, and Max is the xhigh S2-only setting that
/// uses credits fastest.
enum EffortLevel: String, CaseIterable, Identifiable {
    case low, medium, high, max

    var id: String { rawValue }

    var label: String {
        switch self {
        case .low: return "Low"
        case .medium: return "Medium"
        case .high: return "High"
        case .max: return "Max"
        }
    }

    var blurb: String {
        switch self {
        case .low: return "Minimal thinking · fastest · saves daily quota"
        case .medium: return "Balanced everyday work · the default"
        case .high: return "Deep thinking for multi-step tasks"
        case .max: return "xhigh effort · S2 only · 2 credits a message"
        }
    }

    /// Credits charged for one message at this level.
    var credits: Int { self == .max ? 2 : 0 }

    /// Thinking budget passed to Gemini as thinkingConfig.thinkingBudget.
    var thinkingBudget: Int {
        switch self {
        case .low: return 0
        case .medium: return 1024
        case .high: return 4096
        case .max: return 8192
        }
    }

    /// Room for the answer itself. Thinking tokens come out of the same budget, so
    /// higher effort levels need more output tokens.
    var maxOutput: Int {
        switch self {
        case .low: return 900
        case .medium: return 2500
        case .high: return 6000
        case .max: return 10000
        }
    }

    static func from(_ raw: String?) -> EffortLevel {
        guard let raw, let level = EffortLevel(rawValue: raw) else { return .medium }
        return level
    }
}

/// Calls the Gemini API straight from the phone with the app's own API key.
///
/// The old client treated the first 503 "high demand" answer as final. Now every model
/// gets retried with backoff, then the client falls through an announced chain of
/// models that the key can actually use, and reports which model answered.
struct GeminiClient {
    var apiKey: String = Secrets.geminiKey

    struct Reply {
        var text: String
        var model: String
        var fallbacks: [String]
        var effort: EffortLevel
    }

    /// A failure that already carries a user-readable reason.
    struct Failure: Error, LocalizedError {
        var message: String
        var kind: Kind = .other

        var errorDescription: String? { message }

        enum Kind { case retry, auth, skip, noThinking, other }
    }

    /// Models we try first, strongest free model first. S2 starts from its own tier.
    static func preferred(tier: String) -> [String] {
        if tier == "s2" {
            return ["gemini-helium", "gemini-4-hydrogen", "gemini-3.8-flash", "gemini-2.5-flash", "gemini-2.5-flash-lite"]
        }
        return ["gemini-3.8-flash", "gemini-4-hydrogen", "gemini-2.5-flash", "gemini-2.5-flash-lite"]
    }

    /// Asks the API which models this key can call, so a renamed model never breaks replies.
    func discoverModels() async -> [String] {
        guard let url = URL(string: "https://generativelanguage.googleapis.com/v1beta/models?pageSize=200") else { return [] }
        var req = URLRequest(url: url)
        req.timeoutInterval = 20
        req.setValue(apiKey, forHTTPHeaderField: "x-goog-api-key")
        guard let (data, resp) = try? await URLSession.shared.data(for: req),
              let http = resp as? HTTPURLResponse, (200..<300).contains(http.statusCode),
              let json = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
              let models = json["models"] as? [[String: Any]] else { return [] }
        var ids: [String] = []
        for m in models {
            guard let name = m["name"] as? String else { continue }
            let methods = (m["supportedGenerationMethods"] as? [String]) ?? []
            if !methods.isEmpty && !methods.contains("generateContent") { continue }
            let id = name.hasPrefix("models/") ? String(name.dropFirst("models/".count)) : name
            let lower = id.lowercased()
            if lower.contains("embed") || lower.contains("aqa") || lower.contains("tts") || lower.contains("image")
                || lower.contains("audio") || lower.contains("live") || lower.contains("learnlm") || lower.contains("veo") { continue }
            ids.append(id)
        }
        return ids
    }

    /// Builds the chain of models to try: preferred first, then anything else the key can see.
    func chain(tier: String, available: [String]) -> [String] {
        var ordered: [String] = []
        for m in Self.preferred(tier: tier) {
            if available.isEmpty || available.contains(m) { ordered.append(m) }
        }
        for m in available where !ordered.contains(m) { ordered.append(m) }
        return Array(ordered.prefix(6))
    }

    func reply(system: String, contents: [[String: Any]], effort: EffortLevel, tier: String) async throws -> Reply {
        let available = await discoverModels()
        let models = chain(tier: tier, available: available)
        guard !models.isEmpty else {
            throw Failure(message: "No Gemini model is available for this key right now. Check that the Gemini API is enabled for the key.", kind: .skip)
        }
        var tried: [String] = []
        var lastMessage = ""
        for model in models {
            do {
                let text = try await call(model: model, system: system, contents: contents, effort: effort)
                return Reply(text: text, model: model, fallbacks: tried, effort: effort)
            } catch let e as Failure {
                lastMessage = e.message
                tried.append("\(model): \(e.message)")
                if e.kind == .auth { throw Failure(message: "AI replies are not available right now. The Gemini key was refused.", kind: .auth) }
                continue
            } catch {
                lastMessage = error.localizedDescription
                tried.append("\(model): \(error.localizedDescription)")
                continue
            }
        }
        let tail = lastMessage.isEmpty ? "" : "Last reason: \(lastMessage)."
        throw Failure(message: "Every Gemini model was busy or unavailable (\(models.count) tried). \(tail) Try again in a minute.", kind: .retry)
    }

    /// One model: up to three attempts for rate limits and overloads, with backoff.
    private func call(model: String, system: String, contents: [[String: Any]], effort: EffortLevel) async throws -> String {
        var thinking = true
        var backoff: UInt64 = 900_000_000
        var lastMessage = "no answer"
        for attempt in 1...3 {
            do {
                return try await once(model: model, system: system, contents: contents, effort: effort, thinking: thinking)
            } catch let e as Failure {
                lastMessage = e.message
                switch e.kind {
                case .noThinking:
                    thinking = false
                    continue
                case .retry:
                    if attempt == 3 { throw e }
                    try? await Task.sleep(nanoseconds: backoff)
                    backoff *= 2
                case .auth, .skip, .other:
                    throw e
                }
            } catch {
                throw Failure(message: error.localizedDescription, kind: .other)
            }
        }
        throw Failure(message: lastMessage, kind: .retry)
    }

    private func once(model: String, system: String, contents: [[String: Any]], effort: EffortLevel, thinking: Bool) async throws -> String {
        guard let url = URL(string: "https://generativelanguage.googleapis.com/v1beta/models/\(model):generateContent") else {
            throw Failure(message: "Bad Gemini URL.", kind: .other)
        }
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.timeoutInterval = 90
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.setValue(apiKey, forHTTPHeaderField: "x-goog-api-key")
        var gen: [String: Any] = ["temperature": 0.75, "maxOutputTokens": effort.maxOutput]
        if thinking { gen["thinkingConfig"] = ["thinkingBudget": effort.thinkingBudget] }
        let body: [String: Any] = [
            "system_instruction": ["parts": [["text": system]]],
            "contents": contents,
            "generationConfig": gen,
        ]
        req.httpBody = try JSONSerialization.data(withJSONObject: body)

        let data: Data
        let resp: URLResponse
        do {
            (data, resp) = try await URLSession.shared.data(for: req)
        } catch {
            throw Failure(message: "Can't reach Gemini. Check your internet connection.", kind: .other)
        }
        let status = (resp as? HTTPURLResponse)?.statusCode ?? 0
        let json = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
        let serverMessage = ((json?["error"] as? [String: Any])?["message"] as? String) ?? ""

        if (200..<300).contains(status) {
            let candidates = (json?["candidates"] as? [[String: Any]]) ?? []
            let parts = (candidates.first?["content"] as? [String: Any])?["parts"] as? [[String: Any]] ?? []
            let text = parts.compactMap { $0["text"] as? String }.joined()
            if text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                let reason = (candidates.first?["finishReason"] as? String) ?? ""
                if reason == "MAX_TOKENS" { throw Failure(message: "the answer ran out of room — lower the effort or shorten the request", kind: .other) }
                throw Failure(message: "the model sent an empty answer", kind: .retry)
            }
            return text
        }

        // A model that rejects thinkingConfig still answers without it.
        if status == 400 && thinking { throw Failure(message: serverMessage, kind: .noThinking) }

        switch status {
        case 400:
            if serverMessage.localizedCaseInsensitiveContains("api key") { throw Failure(message: "key refused", kind: .auth) }
            throw Failure(message: serverMessage.isEmpty ? "request refused" : String(serverMessage.prefix(140)), kind: .skip)
        case 401, 403:
            throw Failure(message: "key refused", kind: .auth)
        case 404:
            throw Failure(message: "not available for this key", kind: .skip)
        case 429:
            throw Failure(message: "rate limit reached", kind: .retry)
        case 500, 502, 503, 504, 529:
            let short = serverMessage.isEmpty ? "overloaded (\(status))" : String(serverMessage.prefix(120))
            throw Failure(message: "busy: \(short)", kind: .retry)
        default:
            throw Failure(message: serverMessage.isEmpty ? "request failed (\(status))" : String(serverMessage.prefix(140)), kind: .skip)
        }
    }
}
