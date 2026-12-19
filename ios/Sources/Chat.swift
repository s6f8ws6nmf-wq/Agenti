import SwiftUI

// MARK: - Odosielanie správ a počítanie tokenov

@MainActor
final class ChatEngine: ObservableObject {
    @Published var currentID: UUID?
    @Published var running: Set<UUID> = []       // rozhovory, v ktorých sa práve odpovedá
    @Published var tokens: [TokenCount] = []
    @Published var counting = false
    private var tasks: [UUID: [Task<Void, Never>]] = [:]
    private var countTask: Task<Void, Never>?
    private var histCache: [String: (Int, Bool)] = [:]
    unowned let store: Store

    init(store: Store) {
        self.store = store
        currentID = store.s.lastConv.flatMap { id in store.convs.contains { $0.id == id } ? id : nil }
    }

    var current: Conversation? { currentID.flatMap { id in store.convs.first { $0.id == id } } }
    var isRunning: Bool { currentID.map { running.contains($0) } ?? false }

    func newConversation() {
        currentID = nil
        store.s.lastConv = nil
    }

    func open(_ id: UUID) {
        currentID = id
        store.s.lastConv = id
    }

    func delete(_ id: UUID) {
        stop(id)
        store.unpinConv(id)
        store.convs.removeAll { $0.id == id }
        if currentID == id { newConversation() }
        store.saveConvs()
    }

    /// agenti, ktorým ide ďalšia otázka
    func targets() -> [AgentDef] {
        let list = store.apiAgents
        if store.s.apiTarget == "all" { return list }
        return list.filter { $0.id == store.s.apiTarget }.nilIfEmpty ?? Array(list.prefix(1))
    }

    func send(_ text: String) {
        let t = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !t.isEmpty else { return }
        let agents = targets()
        guard !agents.isEmpty else { return }
        var conv: Conversation
        if let c = current { conv = c } else {
            let title = t.replacingOccurrences(of: "\n", with: " ")
            conv = Conversation(title: title.count > 60 ? String(title.prefix(57)) + "…" : title)
            store.convs.insert(conv, at: 0)
        }
        // nevybrané porovnanie: pokračuje odpoveď prvého z vybraných agentov
        if let lastGroup = conv.messages.last(where: { $0.role == "assistant" })?.group, conv.chosen[lastGroup] == nil, agents.count == 1 {
            conv.chosen[lastGroup] = agents[0].id
        }
        conv.messages.append(ChatMessage(role: "user", text: t))
        let group = UUID()
        let upTo = conv.messages.count
        for a in agents {
            conv.messages.append(ChatMessage(role: "assistant", text: "", agent: a.id, model: store.model(a), group: group, pending: true))
        }
        conv.updated = Date()
        replace(conv)
        open(conv.id)
        for a in agents { start(conv.id, agent: a, group: group, upTo: upTo) }
    }

    /// znova odpovedať (jeden agent v skupine)
    func retry(_ msg: ChatMessage) {
        guard let cid = currentID, var conv = current, let aid = msg.agent, let a = store.agent(aid),
              let idx = conv.messages.firstIndex(where: { $0.id == msg.id }), let g = msg.group else { return }
        let upTo = conv.messages.firstIndex(where: { $0.group == g }) ?? idx
        conv.messages[idx].text = ""
        conv.messages[idx].error = nil
        conv.messages[idx].pending = true
        conv.messages[idx].model = store.model(a)
        replace(conv)
        start(cid, agent: a, group: g, upTo: upTo, messageID: msg.id)
    }

    func choose(_ group: UUID, agent: String) {
        guard var conv = current else { return }
        conv.chosen[group] = agent
        replace(conv)
    }

    func stop(_ id: UUID? = nil) {
        guard let cid = id ?? currentID else { return }
        for t in tasks[cid] ?? [] { t.cancel() }
        tasks[cid] = nil
        running.remove(cid)
    }

    private func replace(_ conv: Conversation) {
        if let i = store.convs.firstIndex(where: { $0.id == conv.id }) { store.convs[i] = conv } else { store.convs.insert(conv, at: 0) }
        store.saveConvs()
    }

    private func update(_ cid: UUID, _ mid: UUID, _ change: (inout ChatMessage) -> Void) {
        guard let ci = store.convs.firstIndex(where: { $0.id == cid }),
              let mi = store.convs[ci].messages.firstIndex(where: { $0.id == mid }) else { return }
        change(&store.convs[ci].messages[mi])
    }

    private func start(_ cid: UUID, agent a: AgentDef, group: UUID, upTo: Int, messageID: UUID? = nil) {
        guard let conv = store.convs.first(where: { $0.id == cid }) else { return }
        guard let mid = messageID ?? conv.messages.first(where: { $0.group == group && $0.agent == a.id })?.id else { return }
        let history = API.history(conv, for: a.id, upTo: upTo)
        let key = store.key(a.id)
        let model = store.model(a)
        let system = store.s.system.trimmingCharacters(in: .whitespacesAndNewlines)
        running.insert(cid)
        let task = Task { [weak self] in
            var buffer = ""
            var lastFlush = Date()
            do {
                let result = try await API.stream(a, key: key, model: model, system: system, messages: history) { delta in
                    buffer += delta
                    if Date().timeIntervalSince(lastFlush) > 0.08 {
                        let chunk = buffer
                        buffer = ""
                        lastFlush = Date()
                        await MainActor.run { self?.update(cid, mid) { $0.text += chunk } }
                    }
                }
                let rest = buffer
                let served = result.model
                self?.store.recordUsage(agent: a.id, model: served, result.usage)
                self?.update(cid, mid) { m in
                    m.text += rest
                    m.model = served
                    m.pending = false
                    if m.text.isEmpty { m.error = "\(a.name) neposlal žiadny text." }
                }
            } catch {
                let rest = buffer
                let cancelled = error is CancellationError || Task.isCancelled || (error as? URLError)?.code == .cancelled
                self?.update(cid, mid) { m in
                    m.text += rest
                    m.pending = false
                    if cancelled { if m.text.isEmpty { m.error = "Zastavené." } } else { m.error = (error as? APIError)?.message ?? error.localizedDescription }
                }
            }
            self?.finished(cid)
        }
        tasks[cid, default: []].append(task)
    }

    private func finished(_ cid: UUID) {
        let pending = store.convs.first { $0.id == cid }?.messages.contains { $0.pending } ?? false
        if !pending {
            running.remove(cid)
            tasks[cid] = nil
            if let i = store.convs.firstIndex(where: { $0.id == cid }) { store.convs[i].updated = Date() }
        }
        store.saveConvs()
    }

    // MARK: tokeny

    /// prepočíta tokeny pre rozpísaný text (s krátkym oneskorením)
    func scheduleCount(draft: String) {
        countTask?.cancel()
        countTask = Task { [weak self] in
            try? await Task.sleep(nanoseconds: 700_000_000)
            guard !Task.isCancelled else { return }
            await self?.count(draft: draft)
        }
    }

    private func count(draft: String) async {
        let agents = store.apiAgents
        guard !agents.isEmpty else { tokens = []; return }
        counting = true
        let conv = current
        let system = store.s.system.trimmingCharacters(in: .whitespacesAndNewlines)
        let text = draft.trimmingCharacters(in: .whitespacesAndNewlines)
        var rows: [TokenCount] = []
        await withTaskGroup(of: TokenCount?.self) { group in
            for a in agents {
                let key = store.key(a.id)
                let model = store.model(a)
                let hist = conv.map { API.history($0, for: a.id) } ?? []
                let hk = "\(a.id)|\(model)|\(conv?.id.uuidString ?? "")|\(conv?.messages.count ?? 0)|\(system.count)"
                let cachedHist = histCache[hk]
                group.addTask {
                    var h = cachedHist ?? (0, true)
                    if cachedHist == nil, !hist.isEmpty { h = await API.countTokens(a, key: key, model: model, system: system, messages: hist) }
                    var total = h
                    if !text.isEmpty {
                        var msgs = hist
                        if let last = msgs.last, last.role == "user" { msgs[msgs.count - 1].text += "\n\n" + text } else { msgs.append((role: "user", text: text)) }
                        total = await API.countTokens(a, key: key, model: model, system: system, messages: msgs)
                    }
                    let limit = await API.contextLimit(a, key: key, model: model)
                    let histFinal = h
                    let totalFinal = total
                    if !hist.isEmpty { await MainActor.run { [weak self] in self?.histCache[hk] = histFinal } }
                    return TokenCount(id: a.id, name: a.name, model: model, tokens: totalFinal.0, prompt: text.isEmpty ? 0 : max(0, totalFinal.0 - histFinal.0),
                                      exact: totalFinal.1 && histFinal.1, limit: limit, rate: API.rate(a.id))
                }
            }
            for await r in group { if let r { rows.append(r) } }
        }
        if Task.isCancelled { return }
        let order = agents.map(\.id)
        tokens = rows.sorted { (order.firstIndex(of: $0.id) ?? 0) < (order.firstIndex(of: $1.id) ?? 0) }
        if histCache.count > 60 { histCache.removeAll() }
        counting = false
    }
}

extension Array {
    var nilIfEmpty: [Element]? { isEmpty ? nil : self }
}
