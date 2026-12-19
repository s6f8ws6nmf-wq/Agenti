import Foundation

// MARK: - Rozhovory cez API

struct ChatMessage: Identifiable, Codable, Hashable {
    var id = UUID()
    var role: String                 // "user" | "assistant"
    var text: String
    var agent: String? = nil         // pri odpovedi
    var model: String? = nil
    var group: UUID? = nil           // odpovede na tú istú otázku (porovnanie)
    var error: String? = nil
    var pending = false
    var at = Date()
}

struct Conversation: Identifiable, Codable, Hashable {
    var id = UUID()
    var title: String
    var created = Date()
    var updated = Date()
    var messages: [ChatMessage] = []
    var chosen: [UUID: String] = [:] // skupina -> agent, ktorého odpoveď pokračuje v rozhovore
}

struct Usage: Codable, Hashable { var input = 0, cacheRead = 0, cacheWrite = 0, output = 0
    var isEmpty: Bool { input + cacheRead + cacheWrite + output == 0 } }

struct APIError: Error { var message: String; var status: Int = 0 }

/// limit tokenov za minútu u poskytovateľa (z hlavičiek poslednej odpovede)
struct RateLimit: Codable, Hashable { var remaining: Int; var limit: Int?; var resetAt: Date? }

struct TokenCount: Identifiable, Hashable {
    var id: String
    var name: String
    var model: String
    var tokens: Int
    var prompt: Int
    var exact: Bool
    var limit: Int?
    var rate: RateLimit?
    var remaining: Int? { limit.map { max(0, $0 - tokens) } }
}

enum API {
    // MARK: pomocné

    static var rateLimits: [String: RateLimit] = [:]

    /// história pre agenta: otázky + jeho odpovede (pri porovnaní vybraná / jeho / prvá dobrá)
    static func history(_ conv: Conversation, for agent: String, upTo: Int? = nil) -> [(role: String, text: String)] {
        var out: [(String, String)] = []
        let msgs = Array(conv.messages.prefix(upTo ?? conv.messages.count))
        var i = 0
        while i < msgs.count {
            let m = msgs[i]
            if m.role == "user" { out.append(("user", m.text)); i += 1; continue }
            // skupina odpovedí
            var answers: [ChatMessage] = []
            let g = m.group
            while i < msgs.count, msgs[i].role == "assistant", msgs[i].group == g { answers.append(msgs[i]); i += 1 }
            let ok = answers.filter { $0.error == nil && !$0.text.isEmpty && !$0.pending }
            let chosen = g.flatMap { conv.chosen[$0] }
            if let pick = ok.first(where: { $0.agent == chosen }) ?? ok.first(where: { $0.agent == agent }) ?? ok.first {
                out.append(("assistant", pick.text))
            }
        }
        // zlúčiť po sebe idúce správy rovnakej roly, začať otázkou
        var merged: [(role: String, text: String)] = []
        for (r, t) in out where !t.isEmpty {
            if let last = merged.last, last.role == r { merged[merged.count - 1].text += "\n\n" + t } else { merged.append((r, t)) }
        }
        while let f = merged.first, f.role != "user" { merged.removeFirst() }
        return merged
    }

    static func friendly(_ name: String, _ status: Int, _ msg: String) -> String {
        let m = msg.trimmingCharacters(in: .whitespacesAndNewlines)
        switch status {
        case 0: return "\(name): nepodarilo sa spojiť so serverom. Skontroluj pripojenie na internet."
        case 401, 403: return "\(name): API kľúč nie je platný alebo nemá prístup. Skontroluj ho v Nastaveniach.\(m.isEmpty ? "" : " (\(m))")"
        case 402: return "\(name): na účte nie je kredit. Dobi ho u poskytovateľa.\(m.isEmpty ? "" : " (\(m))")"
        case 404: return "\(name): model sa nenašiel – vyber iný v Nastaveniach.\(m.isEmpty ? "" : " (\(m))")"
        case 429: return "\(name): prekročený limit alebo minutý kredit. Chvíľu počkaj alebo skontroluj fakturáciu.\(m.isEmpty ? "" : " (\(m))")"
        case 500...599: return "\(name): služba je preťažená alebo nedostupná, skús to o chvíľu.\(m.isEmpty ? "" : " (\(m))")"
        default: return "\(name): \(m.isEmpty ? "chyba \(status)" : m)"
        }
    }

    private static func errorMessage(_ data: Data) -> String {
        guard let j = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
            return String(data: data.prefix(300), encoding: .utf8) ?? ""
        }
        if let e = j["error"] as? [String: Any] { return (e["message"] as? String) ?? "" }
        if let e = j["error"] as? String { return e }
        return (j["message"] as? String) ?? ""
    }

    private static func request(_ url: String, key: String, kind: APIKind, body: [String: Any]? = nil) throws -> URLRequest {
        guard let u = URL(string: url) else { throw APIError(message: "Neplatná adresa API: \(url)") }
        var r = URLRequest(url: u)
        r.timeoutInterval = 300
        switch kind {
        case .claude:
            r.setValue(key, forHTTPHeaderField: "x-api-key")
            r.setValue("2023-06-01", forHTTPHeaderField: "anthropic-version")
        case .gemini:
            r.setValue(key, forHTTPHeaderField: "x-goog-api-key")
        default:
            r.setValue("Bearer \(key)", forHTTPHeaderField: "Authorization")
        }
        if let body {
            r.httpMethod = "POST"
            r.setValue("application/json", forHTTPHeaderField: "content-type")
            r.httpBody = try JSONSerialization.data(withJSONObject: body)
        }
        return r
    }

    private static func getJSON(_ r: URLRequest, name: String) async throws -> [String: Any] {
        let data: Data, resp: URLResponse
        do { (data, resp) = try await URLSession.shared.data(for: r) } catch { throw APIError(message: friendly(name, 0, "")) }
        let code = (resp as? HTTPURLResponse)?.statusCode ?? 0
        guard code == 200 else { throw APIError(message: friendly(name, code, errorMessage(data)), status: code) }
        return (try? JSONSerialization.jsonObject(with: data) as? [String: Any]) ?? [:]
    }

    private static func recordRate(_ agent: AgentDef, _ resp: HTTPURLResponse) {
        func num(_ h: String) -> Int? { (resp.value(forHTTPHeaderField: h)).flatMap { Int($0) } }
        if agent.apiKind == .claude {
            let pre = num("anthropic-ratelimit-input-tokens-remaining") != nil ? "anthropic-ratelimit-input-tokens" : "anthropic-ratelimit-tokens"
            guard let rem = num("\(pre)-remaining") else { return }
            let reset = resp.value(forHTTPHeaderField: "\(pre)-reset").flatMap { ISO8601DateFormatter().date(from: $0) }
            rateLimits[agent.id] = RateLimit(remaining: rem, limit: num("\(pre)-limit"), resetAt: reset)
        } else if agent.apiKind == .openai {
            guard let rem = num("x-ratelimit-remaining-tokens") else { return }
            var reset: Date?
            if let v = resp.value(forHTTPHeaderField: "x-ratelimit-reset-tokens") {
                var ms = 0.0
                let re = try? NSRegularExpression(pattern: #"([\d.]+)(ms|h|m|s)"#)
                for m in re?.matches(in: v, range: NSRange(v.startIndex..., in: v)) ?? [] {
                    guard let a = Range(m.range(at: 1), in: v), let b = Range(m.range(at: 2), in: v), let n = Double(v[a]) else { continue }
                    ms += n * (["ms": 1, "s": 1000, "m": 60000, "h": 3_600_000][String(v[b])] ?? 0)
                }
                if ms > 0 { reset = Date().addingTimeInterval(ms / 1000) }
            }
            rateLimits[agent.id] = RateLimit(remaining: rem, limit: num("x-ratelimit-limit-tokens"), resetAt: reset)
        }
    }

    static func rate(_ id: String) -> RateLimit? {
        guard var r = rateLimits[id] else { return nil }
        if let t = r.resetAt, Date() >= t, let l = r.limit { r.remaining = l; r.resetAt = nil }
        return r
    }

    // MARK: modely

    static func listModels(_ a: AgentDef, key: String) async throws -> [String] {
        switch a.apiKind {
        case .none:
            return []
        case .claude:
            let j = try await getJSON(try request("\(a.api)/models?limit=100", key: key, kind: .claude), name: a.name)
            return ((j["data"] as? [[String: Any]]) ?? []).compactMap { $0["id"] as? String }.filter { $0.hasPrefix("claude") }.sorted()
        case .gemini:
            let j = try await getJSON(try request("\(a.api)/models?pageSize=1000", key: key, kind: .gemini), name: a.name)
            let exclude = #"(embedding|image|tts|audio|live|robotics|computer-use|aqa|learnlm|veo|imagen)"#
            return ((j["models"] as? [[String: Any]]) ?? []).filter { (($0["supportedGenerationMethods"] as? [String]) ?? []).contains("generateContent") }
                .compactMap { ($0["name"] as? String)?.replacingOccurrences(of: "models/", with: "") }
                .filter { $0.lowercased().hasPrefix("gemini") && $0.range(of: exclude, options: [.regularExpression, .caseInsensitive]) == nil }.sorted()
        case .openai:
            let r = try request("\(a.api)/models", key: key, kind: .openai)
            let j: [String: Any]
            do { j = try await getJSON(r, name: a.name) } catch let e as APIError where !a.builtin && (e.status == 404 || e.status == 405) { return [] }
            let ids = (((j["data"] as? [[String: Any]]) ?? (j["models"] as? [[String: Any]]) ?? []).compactMap { ($0["id"] as? String) ?? ($0["name"] as? String) })
            let rx = { (s: String, p: String) in s.range(of: p, options: [.regularExpression, .caseInsensitive]) != nil }
            switch a.id {
            case "chatgpt": return ids.filter { rx($0, #"^(gpt-|o\d|chatgpt)"#) && !rx($0, #"(audio|realtime|tts|transcribe|image|embedding|search|instruct|moderation|dall-e|whisper|babbage|davinci|codex|computer-use|deep-research)"#) }.sorted()
            case "grok": return ids.filter { rx($0, "^grok") && !rx($0, "(image|imagine|video)") }.sorted()
            case "groq": return ids.filter { !rx($0, "(whisper|guard|tts|playai|orpheus|safeguard|distil|compound)") }.sorted()
            default: return ids.sorted()
            }
        }
    }

    /// najnovší plnohodnotný model zo zoznamu (ako v Agenti pre Mac)
    static func pickDefault(_ a: AgentDef, _ ids: [String]) -> String {
        if ids.isEmpty { return "" }
        if !a.model.isEmpty, ids.contains(a.model) { return a.model }
        func version(_ id: String) -> Double {
            guard let r = id.range(of: #"\d+(?:[.-]\d+)?"#, options: .regularExpression) else { return 0 }
            return Double(id[r].replacingOccurrences(of: "-", with: ".")) ?? 0
        }
        func has(_ id: String, _ p: String) -> Bool { id.range(of: p, options: [.regularExpression, .caseInsensitive]) != nil }
        func score(_ id: String) -> Double {
            var s = version(id) * 100
            if has(id, "(mini|nano|lite|flash-8b|small)") { s -= 40 }
            if has(id, "flash") { s -= 15 }
            if has(id, "(preview|exp|experimental|beta)") { s -= 20 }
            if has(id, #"\d{4}-?\d{2}-?\d{2}|\d{4}$"#) { s -= 5 }
            if has(id, "(pro|opus)") { s += 10 }
            if has(id, "latest") { s += 2 }
            return s - Double(id.count) * 0.01
        }
        return ids.max { score($0) < score($1) } ?? ids[0]
    }

    // MARK: odpoveď po kúskoch (stream)

    /// Pošle rozhovor agentovi a priebežne volá onText s novým textom. Vráti model, ktorý odpovedal.
    static func stream(_ a: AgentDef, key: String, model: String, system: String,
                       messages: [(role: String, text: String)], onText: @escaping (String) async -> Void) async throws -> (model: String, usage: Usage) {
        guard !key.isEmpty else { throw APIError(message: "\(a.name): chýba API kľúč. Pridaj ho v Nastaveniach.") }
        guard !model.isEmpty else { throw APIError(message: "\(a.name): nie je vybraný model. Vyber ho v Nastaveniach.") }
        var req: URLRequest
        var openaiPlain: URLRequest?
        switch a.apiKind {
        case .none:
            throw APIError(message: "\(a.name) nemá API.")
        case .claude:
            var body: [String: Any] = ["model": model, "max_tokens": 32000, "stream": true,
                                       "messages": messages.map { ["role": $0.role, "content": $0.text] }]
            if !system.isEmpty { body["system"] = system }
            req = try request("\(a.api)/messages", key: key, kind: .claude, body: body)
        case .gemini:
            var body: [String: Any] = ["contents": messages.map { ["role": $0.role == "assistant" ? "model" : "user", "parts": [["text": $0.text]]] }]
            if !system.isEmpty { body["systemInstruction"] = ["parts": [["text": system]]] }
            let m = model.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? model
            req = try request("\(a.api)/models/\(m):streamGenerateContent?alt=sse", key: key, kind: .gemini, body: body)
        case .openai:
            var msgs: [[String: Any]] = []
            if !system.isEmpty { msgs.append(["role": "system", "content": system]) }
            msgs += messages.map { ["role": $0.role, "content": $0.text] }
            req = try request("\(a.api)/chat/completions", key: key, kind: .openai, body: ["model": model, "messages": msgs, "stream": true, "stream_options": ["include_usage": true]])
            openaiPlain = try request("\(a.api)/chat/completions", key: key, kind: .openai, body: ["model": model, "messages": msgs, "stream": true])
        }

        var bytes: URLSession.AsyncBytes, resp: URLResponse
        do { (bytes, resp) = try await URLSession.shared.bytes(for: req) } catch {
            if Task.isCancelled { throw CancellationError() }
            throw APIError(message: friendly(a.name, 0, ""))
        }
        var http = resp as? HTTPURLResponse
        // server nepozná stream_options → skúsime bez počítania tokenov
        if http?.statusCode == 400, let plain = openaiPlain {
            var data = Data()
            for try await b in bytes { data.append(b); if data.count > 5000 { break } }
            if (String(data: data, encoding: .utf8) ?? "").range(of: "stream_options|include_usage", options: [.regularExpression, .caseInsensitive]) != nil {
                req = plain
                do { (bytes, resp) = try await URLSession.shared.bytes(for: req) } catch { throw APIError(message: friendly(a.name, 0, "")) }
                http = resp as? HTTPURLResponse
            } else {
                throw APIError(message: friendly(a.name, 400, errorMessage(data)), status: 400)
            }
        }
        if let http { recordRate(a, http) }
        let code = http?.statusCode ?? 0
        if code != 200 {
            var data = Data()
            for try await b in bytes { data.append(b); if data.count > 20000 { break } }
            throw APIError(message: friendly(a.name, code, errorMessage(data)), status: code)
        }

        var served = model
        var stop = ""
        var usage = Usage()
        for try await line in bytes.lines {
            if Task.isCancelled { throw CancellationError() }
            guard line.hasPrefix("data:") else { continue }
            let payload = line.dropFirst(5).trimmingCharacters(in: .whitespaces)
            if payload == "[DONE]" { break }
            guard let d = payload.data(using: .utf8), let j = try? JSONSerialization.jsonObject(with: d) as? [String: Any] else { continue }
            if let e = j["error"] as? [String: Any] { throw APIError(message: friendly(a.name, (e["code"] as? Int) ?? -1, (e["message"] as? String) ?? "")) }
            switch a.apiKind {
            case .claude:
                let type = j["type"] as? String
                if type == "message_start", let msg = j["message"] as? [String: Any] {
                    if let m = msg["model"] as? String { served = m }
                    if let u = msg["usage"] as? [String: Any] {
                        usage.input = (u["input_tokens"] as? Int) ?? 0
                        usage.cacheRead = (u["cache_read_input_tokens"] as? Int) ?? 0
                        usage.cacheWrite = (u["cache_creation_input_tokens"] as? Int) ?? 0
                        usage.output = (u["output_tokens"] as? Int) ?? 0
                    }
                }
                if type == "message_delta", let u = j["usage"] as? [String: Any], let o = u["output_tokens"] as? Int { usage.output = o }
                if type == "content_block_delta", let delta = j["delta"] as? [String: Any], delta["type"] as? String == "text_delta",
                   let t = delta["text"] as? String { await onText(t) }
                if type == "message_delta", let s = (j["delta"] as? [String: Any])?["stop_reason"] as? String { stop = s }
            case .gemini:
                if let u = j["usageMetadata"] as? [String: Any] {
                    let cached = (u["cachedContentTokenCount"] as? Int) ?? 0
                    usage.input = max(0, ((u["promptTokenCount"] as? Int) ?? 0) - cached)
                    usage.cacheRead = cached
                    usage.output = ((u["candidatesTokenCount"] as? Int) ?? 0) + ((u["thoughtsTokenCount"] as? Int) ?? 0)
                }
                if let c = (j["candidates"] as? [[String: Any]])?.first {
                    for p in ((c["content"] as? [String: Any])?["parts"] as? [[String: Any]]) ?? [] where p["thought"] as? Bool != true {
                        if let t = p["text"] as? String { await onText(t) }
                    }
                    if let f = c["finishReason"] as? String { stop = f }
                }
            case .openai:
                if let m = j["model"] as? String { served = m }
                if let u = j["usage"] as? [String: Any] {
                    let cached = ((u["prompt_tokens_details"] as? [String: Any])?["cached_tokens"] as? Int) ?? 0
                    usage.input = max(0, ((u["prompt_tokens"] as? Int) ?? 0) - cached)
                    usage.cacheRead = cached
                    usage.output = (u["completion_tokens"] as? Int) ?? 0
                }
                if let c = (j["choices"] as? [[String: Any]])?.first {
                    if let t = (c["delta"] as? [String: Any])?["content"] as? String { await onText(t) }
                    if let f = c["finish_reason"] as? String { stop = f }
                }
            case .none: break
            }
        }
        if stop == "refusal" { throw APIError(message: "\(a.name) túto požiadavku odmietol.") }
        if ["max_tokens", "length", "MAX_TOKENS"].contains(stop) { await onText("\n\n_(Odpoveď bola skrátená – dosiahla maximálnu dĺžku.)_") }
        return (served, usage)
    }

    // MARK: tokeny

    /// odhad pre agentov bez API na počítanie (≈ 1 token na 3,5 znaku)
    static func estimate(system: String, messages: [(role: String, text: String)]) -> Int {
        let chars = system.count + messages.reduce(0) { $0 + $1.text.count }
        return Int((Double(chars) / 3.5).rounded(.up)) + messages.count * 4
    }

    /// presný počet (Claude, Gemini – bezplatné API), inak odhad
    static func countTokens(_ a: AgentDef, key: String, model: String, system: String, messages: [(role: String, text: String)]) async -> (Int, Bool) {
        if messages.isEmpty { return (estimate(system: system, messages: []), false) }
        do {
            switch a.apiKind {
            case .claude:
                var body: [String: Any] = ["model": model, "messages": messages.map { ["role": $0.role, "content": $0.text] }]
                if !system.isEmpty { body["system"] = system }
                let j = try await getJSON(try request("\(a.api)/messages/count_tokens", key: key, kind: .claude, body: body), name: a.name)
                if let n = j["input_tokens"] as? Int { return (n, true) }
            case .gemini:
                var req: [String: Any] = ["model": "models/\(model)",
                                          "contents": messages.map { ["role": $0.role == "assistant" ? "model" : "user", "parts": [["text": $0.text]]] }]
                if !system.isEmpty { req["systemInstruction"] = ["parts": [["text": system]]] }
                let m = model.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? model
                let j = try await getJSON(try request("\(a.api)/models/\(m):countTokens", key: key, kind: .gemini, body: ["generateContentRequest": req]), name: a.name)
                if let n = j["totalTokens"] as? Int { return (n, true) }
            default: break
            }
        } catch {}
        return (estimate(system: system, messages: messages), false)
    }

    private static var limitCache: [String: Int] = [:]

    /// veľkosť kontextového okna modelu
    static func contextLimit(_ a: AgentDef, key: String, model: String) async -> Int? {
        let ck = "\(a.id)|\(model)"
        if let n = limitCache[ck] { return n }
        var n: Int?
        let m = model.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? model
        switch a.apiKind {
        case .claude:
            if let j = try? await getJSON(try request("\(a.api)/models/\(m)", key: key, kind: .claude), name: a.name) { n = j["max_input_tokens"] as? Int }
        case .gemini:
            if let j = try? await getJSON(try request("\(a.api)/models/\(m)", key: key, kind: .gemini), name: a.name) { n = j["inputTokenLimit"] as? Int }
        case .openai:
            if let j = try? await getJSON(try request("\(a.api)/models/\(m)", key: key, kind: .openai), name: a.name) {
                n = (j["context_window"] as? Int) ?? (j["context_length"] as? Int)
            }
        case .none: break
        }
        let result = n ?? fallbackLimit(model)
        if let result { limitCache[ck] = result }
        return result
    }

    static func fallbackLimit(_ model: String) -> Int? {
        let table: [(String, Int)] = [
            (#"^claude-(opus|sonnet)-(4-[6-9]|5)"#, 1_000_000), ("^claude", 200_000), ("^gpt-5", 400_000), (#"^gpt-4\.1"#, 1_047_576),
            ("^(gpt-4o|gpt-4-turbo|chatgpt-4o)", 128_000), (#"^o\d"#, 200_000), ("^grok-4.*fast", 2_000_000), ("^grok-4", 256_000),
            ("^grok", 131_072), ("^gemini", 1_048_576), ("(llama|qwen|kimi|gpt-oss|deepseek|mistral)", 131_072),
        ]
        return table.first { model.range(of: $0.0, options: [.regularExpression, .caseInsensitive]) != nil }?.1
    }
}
