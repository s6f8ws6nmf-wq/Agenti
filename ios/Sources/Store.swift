import SwiftUI
import Security

// MARK: - Kľúčenka (API kľúče nikdy nie sú v nastaveniach ani v súboroch)

enum Keychain {
    private static let service = "app.agenti.ios.keys"

    static func get(_ id: String) -> String {
        let q: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service,
                                kSecAttrAccount as String: id, kSecReturnData as String: true, kSecMatchLimit as String: kSecMatchLimitOne]
        var out: AnyObject?
        guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let d = out as? Data else { return "" }
        return String(data: d, encoding: .utf8) ?? ""
    }

    static func set(_ id: String, _ value: String) {
        let base: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service, kSecAttrAccount as String: id]
        SecItemDelete(base as CFDictionary)
        guard !value.isEmpty else { return }
        var add = base
        add[kSecValueData as String] = Data(value.utf8)
        add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        SecItemAdd(add as CFDictionary, nil)
    }
}

// MARK: - Uložené údaje

/// Obľúbené: prompt, pripnutý rozhovor z webu alebo pripnutý rozhovor cez API
struct Favorite: Identifiable, Codable, Hashable {
    var id = UUID()
    var text: String               // prompt, alebo názov pripnutého rozhovoru
    var kind: String? = nil        // nil / "prompt", "web", "conv"
    var agent: String? = nil
    var url: String? = nil         // web
    var conv: UUID? = nil          // API
    var isPrompt: Bool { kind == nil || kind == "prompt" }
}

struct WebHistoryItem: Identifiable, Codable, Hashable {
    var id: String { key }
    var key: String
    var agent: String
    var kind: String
    var url: String
    var title: String
    var at: Date
}

struct Settings: Codable {
    var onboarded = false
    var custom: [AgentDef] = []
    var order: [String] = []
    var enabled: [String: Bool] = [:]
    var modes: [String: Mode] = [:]
    var models: [String: String] = [:]
    var modelCache: [String: [String]] = [:]
    var hasKey: [String: String] = [:]          // agent -> posledné 4 znaky kľúča (na zobrazenie)
    var favorites: [Favorite] = []
    var webHistory: [WebHistoryItem] = []
    var selection = "claude"                    // agent na webe alebo "api"
    var apiTarget = "all"                       // "all" alebo id agenta
    var system = ""
    var lastConv: UUID?
    var prices: [String: ModelPrice] = [:]
    var budget: Double?
    var inputScale: Double = 1.3                // zväčšenie poľa na písanie a tlačidla odoslania na webe

    init() {}

    // staršie uložené nastavenia nemajú nové položky – chýbajúce sa doplnia predvolenými hodnotami
    init(from d: Decoder) throws {
        let c = try d.container(keyedBy: CodingKeys.self)
        onboarded = try c.decodeIfPresent(Bool.self, forKey: .onboarded) ?? false
        custom = try c.decodeIfPresent([AgentDef].self, forKey: .custom) ?? []
        order = try c.decodeIfPresent([String].self, forKey: .order) ?? []
        enabled = try c.decodeIfPresent([String: Bool].self, forKey: .enabled) ?? [:]
        modes = try c.decodeIfPresent([String: Mode].self, forKey: .modes) ?? [:]
        models = try c.decodeIfPresent([String: String].self, forKey: .models) ?? [:]
        modelCache = try c.decodeIfPresent([String: [String]].self, forKey: .modelCache) ?? [:]
        hasKey = try c.decodeIfPresent([String: String].self, forKey: .hasKey) ?? [:]
        favorites = try c.decodeIfPresent([Favorite].self, forKey: .favorites) ?? []
        webHistory = try c.decodeIfPresent([WebHistoryItem].self, forKey: .webHistory) ?? []
        selection = try c.decodeIfPresent(String.self, forKey: .selection) ?? "claude"
        apiTarget = try c.decodeIfPresent(String.self, forKey: .apiTarget) ?? "all"
        system = try c.decodeIfPresent(String.self, forKey: .system) ?? ""
        lastConv = try c.decodeIfPresent(UUID.self, forKey: .lastConv)
        prices = try c.decodeIfPresent([String: ModelPrice].self, forKey: .prices) ?? [:]
        budget = try c.decodeIfPresent(Double.self, forKey: .budget)
        inputScale = try c.decodeIfPresent(Double.self, forKey: .inputScale) ?? 1.3
    }
}

@MainActor
final class Store: ObservableObject {
    @Published var s: Settings { didSet { save() } }
    @Published var convs: [Conversation] = []
    @Published var usage: [UsageEntry] = []
    @Published var appUpdate: AppUpdate?
    @Published var updateInfo = ""
    @Published var hiddenUpdate = ""
    var lastUpdateCheck: Date?

    private static let settingsKey = "agenti.settings"
    private var convURL: URL {
        FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0].appendingPathComponent("rozhovory.json")
    }

    private var usageURL: URL {
        FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0].appendingPathComponent("spotreba.json")
    }

    func saveUsage() {
        let list = usage, url = usageURL
        DispatchQueue.global(qos: .utility).async {
            if let d = try? JSONEncoder().encode(list) { try? d.write(to: url, options: [.atomic, .completeFileProtection]) }
        }
    }

    // MARK: pripnuté rozhovory

    func isPinnedWeb(_ url: String) -> Bool { s.favorites.contains { $0.kind == "web" && $0.url == url } }
    func isPinnedConv(_ id: UUID) -> Bool { s.favorites.contains { $0.kind == "conv" && $0.conv == id } }

    func pinWeb(agent: String, url: String, title: String) {
        guard !isPinnedWeb(url) else { return }
        let t = title.isEmpty ? (s.webHistory.first { $0.url == url }?.title ?? "") : title
        s.favorites.insert(Favorite(text: t.isEmpty ? "Rozhovor bez názvu" : t, kind: "web", agent: agent, url: url), at: 0)
    }

    func unpinWeb(_ url: String) { s.favorites.removeAll { $0.kind == "web" && $0.url == url } }

    func pinConv(_ c: Conversation) {
        guard !isPinnedConv(c.id) else { return }
        let agent = Array(Set(c.messages.compactMap(\.agent))).sorted().first
        s.favorites.insert(Favorite(text: c.title, kind: "conv", agent: agent, conv: c.id), at: 0)
    }

    /// premenuje obľúbenú položku (pri pripnutom rozhovore cez API aj samotný rozhovor)
    func renameFavorite(_ id: UUID, to name: String) {
        let t = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !t.isEmpty, let i = s.favorites.firstIndex(where: { $0.id == id }) else { return }
        s.favorites[i].text = t
        if s.favorites[i].kind == "conv", let cid = s.favorites[i].conv, let c = convs.firstIndex(where: { $0.id == cid }) {
            convs[c].title = t
            saveConvs()
        }
    }

    func unpinConv(_ id: UUID) { s.favorites.removeAll { $0.kind == "conv" && $0.conv == id } }

    /// adresa rozhovoru na stránke agenta (len ak ide o rozhovor, nie úvodná stránka)
    func chatURL(agent: String, url: String) -> String? { matchHistory(agent, url)?.url }

    init() {
        if let d = UserDefaults.standard.data(forKey: Self.settingsKey), let v = try? JSONDecoder().decode(Settings.self, from: d) {
            s = v
        } else {
            s = Settings()
        }
        if let d = try? Data(contentsOf: convURL), let v = try? JSONDecoder().decode([Conversation].self, from: d) {
            convs = v
        }
        if let d = try? Data(contentsOf: usageURL), let v = try? JSONDecoder().decode([UsageEntry].self, from: d) { usage = v }
        // odpovede, ktoré sa nedokončili pri zatvorení appky
        for i in convs.indices {
            for j in convs[i].messages.indices where convs[i].messages[j].pending {
                convs[i].messages[j].pending = false
                if convs[i].messages[j].text.isEmpty { convs[i].messages[j].error = "Odpoveď sa prerušila." }
            }
        }
    }

    private func save() {
        if let d = try? JSONEncoder().encode(s) { UserDefaults.standard.set(d, forKey: Self.settingsKey) }
    }

    private var saveTask: Task<Void, Never>?
    func saveConvs(now: Bool = false) {
        saveTask?.cancel()
        let list = convs
        let url = convURL
        let write = {
            if let d = try? JSONEncoder().encode(list) { try? d.write(to: url, options: [.atomic, .completeFileProtection]) }
        }
        if now { write(); return }
        saveTask = Task {
            try? await Task.sleep(nanoseconds: 600_000_000)
            if !Task.isCancelled { write() }
        }
    }

    // MARK: agenti

    var all: [AgentDef] {
        let list = Agents.builtin + s.custom
        let pos = Dictionary(uniqueKeysWithValues: s.order.enumerated().map { ($1, $0) })
        return list.enumerated().sorted { a, b in
            (pos[a.element.id] ?? 1000 + a.offset) < (pos[b.element.id] ?? 1000 + b.offset)
        }.map { $0.element }
    }

    func agent(_ id: String) -> AgentDef? { all.first { $0.id == id } }

    func mode(_ a: AgentDef) -> Mode {
        if !a.canAPI { return .web }
        if !a.canWeb { return .api }
        return s.modes[a.id] ?? .web
    }

    func isOn(_ a: AgentDef) -> Bool {
        if let v = s.enabled[a.id] { return v }
        return a.builtin && a.id != "groq" ? true : !a.builtin
    }

    func key(_ id: String) -> String { Keychain.get(id) }
    func hasKey(_ id: String) -> Bool { s.hasKey[id] != nil }

    /// agenti v prepínači cez web
    var webAgents: [AgentDef] { all.filter { isOn($0) && mode($0) == .web && $0.canWeb } }
    /// agenti, ktorým ide rozhovor cez API (majú kľúč)
    var apiAgents: [AgentDef] { all.filter { isOn($0) && mode($0) == .api && hasKey($0.id) } }

    func model(_ a: AgentDef) -> String {
        if let m = s.models[a.id], !m.isEmpty { return m }
        if !a.builtin && !a.model.isEmpty { return a.model }
        return API.pickDefault(a, s.modelCache[a.id] ?? []).nilIfEmpty ?? a.model
    }

    func setKey(_ a: AgentDef, _ value: String) async -> String? {
        let v = value.trimmingCharacters(in: .whitespacesAndNewlines)
        if v.isEmpty {
            Keychain.set(a.id, "")
            s.hasKey[a.id] = nil
            s.modelCache[a.id] = nil
            return nil
        }
        do {
            let ids = try await API.listModels(a, key: v)
            Keychain.set(a.id, v)
            s.hasKey[a.id] = String(v.suffix(4))
            s.modelCache[a.id] = ids
            if a.canWeb { s.modes[a.id] = .api }
            s.enabled[a.id] = true
            return nil
        } catch {
            return (error as? APIError)?.message ?? error.localizedDescription
        }
    }

    func refreshModels(_ a: AgentDef) async {
        guard hasKey(a.id), let ids = try? await API.listModels(a, key: key(a.id)) else { return }
        s.modelCache[a.id] = ids
    }

    func addPreset(_ p: AgentDef) -> AgentDef {
        var a = p
        if s.custom.contains(where: { $0.id == a.id }) || Agents.builtin.contains(where: { $0.id == a.id }) {
            a.id = "\(p.preset)-\(Int(Date().timeIntervalSince1970) % 100000)"
        }
        s.custom.append(a)
        s.enabled[a.id] = true
        return a
    }

    func addCustom(name: String, web: String, api: String, model: String) -> AgentDef {
        let colors = ["#6366f1", "#0ea5e9", "#10b981", "#f59e0b", "#ef4444", "#8b5cf6", "#ec4899"]
        let a = AgentDef(id: "c-" + UUID().uuidString.prefix(8).lowercased(), name: name, vendor: "Vlastný agent",
                         color: colors[abs(name.hashValue) % colors.count], web: web, api: api, apiKind: api.isEmpty ? .none : .openai,
                         model: model, keyUrl: "", keyHint: "", help: "", builtin: false, preset: "")
        s.custom.append(a)
        s.enabled[a.id] = true
        return a
    }

    func removeCustom(_ a: AgentDef) {
        s.custom.removeAll { $0.id == a.id }
        Keychain.set(a.id, "")
        s.hasKey[a.id] = nil
        s.webHistory.removeAll { $0.agent == a.id }
        if s.selection == a.id { s.selection = webAgents.first?.id ?? "api" }
    }

    // MARK: história webových rozhovorov

    func remember(agent id: String, url: String, title: String) {
        guard let hit = matchHistory(id, url) else { return }
        let t = cleanTitle(title, agent: agent(id)?.name ?? "")
        var list = s.webHistory
        let old = list.first { $0.key == hit.key }
        if t.isEmpty, old != nil { return }
        list.removeAll { $0.key == hit.key }
        list.insert(WebHistoryItem(key: hit.key, agent: id, kind: hit.kind, url: hit.url, title: t.isEmpty ? (old?.title ?? "") : t, at: Date()), at: 0)
        s.webHistory = Array(list.prefix(150))
    }

    fileprivate func matchHistory(_ id: String, _ url: String) -> (key: String, kind: String, url: String)? {
        let clean = url.components(separatedBy: CharacterSet(charactersIn: "?#")).first ?? url
        for rule in Agents.historyRules[id] ?? [] {
            if let re = try? NSRegularExpression(pattern: rule.pattern),
               let m = re.firstMatch(in: url, range: NSRange(url.startIndex..., in: url)), m.numberOfRanges > 1,
               let r = Range(m.range(at: 1), in: url) {
                return ("\(id):\(url[r])", rule.kind, clean)
            }
        }
        // pridaný agent: každá podstránka jeho webu okrem úvodnej
        guard let a = agent(id), !a.builtin, let u = URL(string: url), let home = URL(string: a.web), let host = u.host?.lowercased() else { return nil }
        let hh = (home.host ?? "").lowercased().replacingOccurrences(of: "www.", with: "")
        let same = ([hh] + (Agents.aliases[hh] ?? [])).contains { Agents.hostMatches(host, $0) }
        let p = u.path.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        guard same, p.count >= 2, p != home.path.trimmingCharacters(in: CharacterSet(charactersIn: "/")) else { return nil }
        return ("\(id):/\(p)", "chat", clean)
    }

    private func cleanTitle(_ t: String, agent: String) -> String {
        var out = t.trimmingCharacters(in: .whitespacesAndNewlines)
        for n in ["Claude Code", "Claude", "ChatGPT", "Grok", "Google Gemini", "Gemini", "LMArena", agent] where !n.isEmpty {
            for sep in [" - ", " | ", " – ", " · ", ": "] where out.hasSuffix(sep + n) { out = String(out.dropLast(sep.count + n.count)) }
        }
        let generic = ["claude", "claude code", "chatgpt", "grok", "gemini", "google gemini", "arena", "lmarena", "new chat", "nový chat", "untitled", agent.lowercased()]
        return generic.contains(out.lowercased()) ? "" : String(out.prefix(140))
    }
}

extension String {
    var nilIfEmpty: String? { isEmpty ? nil : self }
}
