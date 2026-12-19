import SwiftUI

// MARK: - Agenti (rovnaký zoznam ako v Agenti pre Mac)

enum Mode: String, Codable { case web, api }

/// Druh API: Claude a Gemini majú vlastné, ostatné sú kompatibilné s OpenAI (Chat Completions).
enum APIKind: String, Codable { case none, claude, gemini, openai }

struct AgentDef: Identifiable, Codable, Hashable {
    var id: String
    var name: String
    var vendor: String
    var color: String          // #rrggbb
    var web: String            // adresa webového chatu ("" = len API)
    var api: String            // základná adresa API ("" = len web)
    var apiKind: APIKind
    var model: String          // predvolený model ("" = vyberie sa zo zoznamu)
    var keyUrl: String
    var keyHint: String
    var help: String
    var builtin: Bool
    var preset: String         // kľúč predvoľby, z ktorej vznikol pridaný agent

    var canWeb: Bool { !web.isEmpty }
    var canAPI: Bool { apiKind != .none && !api.isEmpty }
    var tint: Color { Color(hex: color) ?? .accentColor }
    var webHost: String { URL(string: web)?.host?.lowercased().replacingOccurrences(of: "www.", with: "") ?? "" }
}

enum Agents {
    static let builtin: [AgentDef] = [
        AgentDef(id: "claude", name: "Claude", vendor: "Anthropic", color: "#d97757", web: "https://claude.ai/new",
                 api: "https://api.anthropic.com/v1", apiKind: .claude, model: "claude-opus-5-5",
                 keyUrl: "https://platform.claude.com/settings/keys", keyHint: "sk-ant-…",
                 help: "Kľúč vytvoríš na platform.claude.com → API keys. API sa platí podľa spotreby, oddelene od predplatného Claude Pro / Max.",
                 builtin: true, preset: ""),
        AgentDef(id: "chatgpt", name: "ChatGPT", vendor: "OpenAI", color: "#10a37f", web: "https://chatgpt.com/",
                 api: "https://api.openai.com/v1", apiKind: .openai, model: "",
                 keyUrl: "https://platform.openai.com/api-keys", keyHint: "sk-…",
                 help: "Kľúč vytvoríš na platform.openai.com → API keys. API sa platí oddelene od ChatGPT Plus.",
                 builtin: true, preset: ""),
        AgentDef(id: "grok", name: "Grok", vendor: "xAI", color: "#1d1d1f", web: "https://grok.com/",
                 api: "https://api.x.ai/v1", apiKind: .openai, model: "",
                 keyUrl: "https://console.x.ai/", keyHint: "xai-…",
                 help: "Kľúč vytvoríš na console.x.ai → API Keys.",
                 builtin: true, preset: ""),
        AgentDef(id: "gemini", name: "Gemini", vendor: "Google", color: "#4f7cf7", web: "https://gemini.google.com/app",
                 api: "https://generativelanguage.googleapis.com/v1beta", apiKind: .gemini, model: "",
                 keyUrl: "https://aistudio.google.com/apikey", keyHint: "AIza…",
                 help: "Kľúč vytvoríš zadarmo na aistudio.google.com → Get API key. Gemini má bezplatnú úroveň.",
                 builtin: true, preset: ""),
        AgentDef(id: "groq", name: "Groq", vendor: "rýchle otvorené modely", color: "#f55036", web: "",
                 api: "https://api.groq.com/openai/v1", apiKind: .openai, model: "openai/gpt-oss-120b",
                 keyUrl: "https://console.groq.com/keys", keyHint: "gsk_…",
                 help: "Kľúč vytvoríš zadarmo na console.groq.com → API Keys (začína gsk_). Groq je veľmi rýchly a má štedrý bezplatný limit.",
                 builtin: true, preset: ""),
    ]

    /// agenti na pridanie jedným ťuknutím
    static let presets: [AgentDef] = [
        preset("arena", "Arena", "porovnanie modelov naslepo (LMArena)", "#111827", web: "https://arena.ai/",
               help: "Arena (predtým LMArena) je bezplatný web na porovnávanie AI modelov: na otázku odpovedia dva anonymné modely a ty vyberieš lepšiu odpoveď. V režime Direct si vyberieš konkrétny model. Funguje len cez web."),
        preset("perplexity", "Perplexity", "Perplexity AI", "#20808d", web: "https://www.perplexity.ai/", api: "https://api.perplexity.ai", model: "sonar-pro",
               keyUrl: "https://www.perplexity.ai/account/api", keyHint: "pplx-…"),
        preset("mistral", "Le Chat", "Mistral AI", "#fa520f", web: "https://chat.mistral.ai/chat", api: "https://api.mistral.ai/v1",
               keyUrl: "https://console.mistral.ai/api-keys", keyHint: "kľúč Mistral"),
        preset("deepseek", "DeepSeek", "DeepSeek", "#4d6bfe", web: "https://chat.deepseek.com/", api: "https://api.deepseek.com/v1",
               keyUrl: "https://platform.deepseek.com/api_keys", keyHint: "sk-…"),
        preset("copilot", "Copilot", "Microsoft", "#0f6cbd", web: "https://copilot.microsoft.com/"),
        preset("nolanai", "NolanAI", "scenáre a filmová tvorba", "#7c3aed", web: "https://nolanai.app/"),
        preset("tipsport", "Tipsport", "živé prenosy po prihlásení", "#0b3d91", web: "https://www.tipsport.sk/"),
        preset("metaai", "Meta AI", "Meta", "#0866ff", web: "https://www.meta.ai/"),
        preset("qwen", "Qwen", "Alibaba", "#615ced", web: "https://chat.qwen.ai/", api: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1",
               keyUrl: "https://modelstudio.console.alibabacloud.com/", keyHint: "sk-…"),
        preset("kimi", "Kimi", "Moonshot AI", "#1f2937", web: "https://www.kimi.com/", api: "https://api.moonshot.ai/v1",
               keyUrl: "https://platform.moonshot.ai/console/api-keys", keyHint: "sk-…"),
        preset("huggingface", "Hugging Face", "tisíce otvorených modelov", "#ff9d00", web: "https://huggingface.co/chat/", api: "https://router.huggingface.co/v1",
               model: "openai/gpt-oss-120b", keyUrl: "https://huggingface.co/settings/tokens", keyHint: "hf_…",
               help: "Bezplatný účet má cez API len veľmi malý mesačný kredit. Zadarmo cez API je lepší Groq alebo Gemini; Hugging Face môžeš zadarmo používať cez web."),
        preset("openrouter", "OpenRouter", "stovky modelov cez jeden kľúč", "#6467f2", api: "https://openrouter.ai/api/v1",
               keyUrl: "https://openrouter.ai/keys", keyHint: "sk-or-…"),
    ]

    private static func preset(_ key: String, _ name: String, _ vendor: String, _ color: String, web: String = "", api: String = "",
                               model: String = "", keyUrl: String = "", keyHint: String = "", help: String = "") -> AgentDef {
        AgentDef(id: key, name: name, vendor: vendor, color: color, web: web, api: api, apiKind: api.isEmpty ? .none : .openai,
                 model: model, keyUrl: keyUrl, keyHint: keyHint, help: help, builtin: false, preset: key)
    }

    /// Prihlasovacie stránky, ktoré sa smú otvoriť vnútri aplikácie.
    static let signIn = ["appleid.apple.com", "login.live.com", "login.microsoftonline.com", "accounts.google.com",
                         "accounts.youtube.com", "auth.openai.com", "github.com", "claude.com", "anthropic.com",
                         "openai.com", "x.ai", "x.com", "twitter.com", "google.com"]
    /// Weby, ktoré presmerúvajú na inú doménu
    static let aliases: [String: [String]] = ["arena.ai": ["lmarena.ai"], "lmarena.ai": ["arena.ai"]]

    static func hostMatches(_ host: String, _ domain: String) -> Bool { host == domain || host.hasSuffix("." + domain) }

    /// hlavná doména (chat.mistral.ai → mistral.ai)
    static func siteDomain(_ host: String) -> String {
        let parts = host.split(separator: ".")
        guard parts.count > 2 else { return host }
        let two = parts.suffix(2).joined(separator: ".")
        if two.range(of: #"^(co|com|org|net|ac|gov)\.[a-z]{2}$"#, options: .regularExpression) != nil { return parts.suffix(3).joined(separator: ".") }
        return two
    }

    // MARK: rozhovory na webe (pre zoznam „Na webe“)
    struct HistoryRule { let pattern: String; let kind: String }
    static let historyRules: [String: [HistoryRule]] = [
        "claude": [HistoryRule(pattern: #"^https://claude\.ai/code/(session_[A-Za-z0-9_-]{6,80})/?(?:[?#].*)?$"#, kind: "code"),
                   HistoryRule(pattern: #"^https://claude\.ai/chat/([0-9a-f-]{36})/?(?:[?#].*)?$"#, kind: "chat")],
        "chatgpt": [HistoryRule(pattern: #"^https://chatgpt\.com/(?:g/[A-Za-z0-9_-]+/)?c/([A-Za-z0-9-]{8,80})/?(?:[?#].*)?$"#, kind: "chat")],
        "grok": [HistoryRule(pattern: #"^https://grok\.com/(?:c|chat)/([A-Za-z0-9-]{8,80})/?(?:[?#].*)?$"#, kind: "chat")],
        "gemini": [HistoryRule(pattern: #"^https://gemini\.google\.com/(?:u/\d+/)?app/([0-9a-f]{8,40})/?(?:[?#].*)?$"#, kind: "chat")],
    ]
}

extension Color {
    init?(hex: String) {
        var s = hex.trimmingCharacters(in: .whitespaces)
        if s.hasPrefix("#") { s.removeFirst() }
        guard s.count == 6, let v = UInt32(s, radix: 16) else { return nil }
        self.init(red: Double((v >> 16) & 0xff) / 255, green: Double((v >> 8) & 0xff) / 255, blue: Double(v & 0xff) / 255)
    }
}

/// Názov obrázka so symbolom služby (rovnaké symboly ako v aplikácii pre Mac); nil pre vlastných agentov
func glyphName(_ a: AgentDef) -> String? {
    let key = a.preset.isEmpty ? a.id : a.preset
    return UIImage(named: "G-" + key) != nil ? "G-" + key : nil
}

/// Symbol služby ako obrázok vhodný do rozbaľovacieho menu (menu inak obrázky zafarbí na jednu farbu)
func menuGlyph(_ a: AgentDef, size: CGFloat = 22) -> UIImage? {
    guard let n = glyphName(a), let img = UIImage(named: n) else { return nil }
    let r = UIGraphicsImageRenderer(size: CGSize(width: size, height: size))
    let out = r.image { _ in img.withRenderingMode(.alwaysOriginal).draw(in: CGRect(x: 0, y: 0, width: size, height: size)) }
    // jednofarebné symboly (čierne) nechaj systém zafarbiť podľa režimu, farebné ostanú pôvodné
    let mono = ["G-chatgpt", "G-grok", "G-ollama", "G-arena"].contains(n)
    return out.withRenderingMode(mono ? .alwaysTemplate : .alwaysOriginal)
}

/// Ikona agenta: symbol služby, pri vlastných agentoch farebný krúžok s písmenom
struct AgentIcon: View {
    let agent: AgentDef
    var size: CGFloat = 22
    var body: some View {
        if let n = glyphName(agent) {
            Image(n).resizable().scaledToFit().foregroundColor(.primary).frame(width: size, height: size)
        } else {
            ZStack {
                Circle().fill(agent.tint)
                Text(String(agent.name.prefix(1)).uppercased())
                    .font(.system(size: size * 0.52, weight: .bold, design: .rounded))
                    .foregroundColor(.white)
            }
            .frame(width: size, height: size)
        }
    }
}

/// Ikona pre režim API – odpovede od všetkých
struct APIIcon: View {
    var size: CGFloat = 22
    var body: some View {
        ZStack {
            Circle().fill(LinearGradient(colors: [Color(hex: "#ff9433")!, Color(hex: "#f2621f")!], startPoint: .topLeading, endPoint: .bottomTrailing))
            Image(systemName: "bubble.left.and.text.bubble.right.fill").font(.system(size: size * 0.45)).foregroundColor(.white)
        }
        .frame(width: size, height: size)
    }
}
