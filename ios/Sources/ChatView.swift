import SwiftUI

// MARK: - Rozhovor cez API

struct ChatView: View {
    @EnvironmentObject var store: Store
    @EnvironmentObject var chat: ChatEngine
    @State private var draft = ""
    @State private var showTokens = false
    @FocusState private var focused: Bool

    var body: some View {
        VStack(spacing: 0) {
            if let conv = chat.current {
                ScrollViewReader { proxy in
                    ScrollView {
                        LazyVStack(alignment: .leading, spacing: 14) {
                            ForEach(blocks(conv), id: \.id) { b in
                                block(b, conv: conv)
                            }
                            Color.clear.frame(height: 1).id("bottom")
                        }
                        .padding(.horizontal, 12)
                        .padding(.vertical, 12)
                    }
                    .scrollDismissesKeyboard(.interactively)
                    .onAppear { proxy.scrollTo("bottom") }
                    .onChange(of: conv.messages.last?.text.count) { _ in proxy.scrollTo("bottom") }
                    .onChange(of: conv.messages.count) { _ in withAnimation { proxy.scrollTo("bottom") } }
                }
            } else {
                Welcome(draft: $draft)
            }
            composer
        }
        .sheet(isPresented: $showTokens) { TokenSheet() }
        .onChange(of: draft) { chat.scheduleCount(draft: $0) }
        .onChange(of: chat.currentID) { _ in chat.scheduleCount(draft: draft) }
        .onChange(of: chat.isRunning) { _ in chat.scheduleCount(draft: draft) }
        .onAppear { chat.scheduleCount(draft: draft) }
        .onReceive(NotificationCenter.default.publisher(for: .insertPrompt)) { n in
            if let t = n.object as? String { draft = draft.isEmpty ? t : draft + "\n" + t; focused = true }
        }
    }

    // správy zoskupené: otázka / odpovede na ňu
    private struct Block: Identifiable { let id: UUID; let user: ChatMessage?; let answers: [ChatMessage] }

    private func blocks(_ conv: Conversation) -> [Block] {
        var out: [Block] = []
        var i = 0
        let m = conv.messages
        while i < m.count {
            if m[i].role == "user" { out.append(Block(id: m[i].id, user: m[i], answers: [])); i += 1; continue }
            var answers: [ChatMessage] = []
            let g = m[i].group
            while i < m.count, m[i].role == "assistant", m[i].group == g { answers.append(m[i]); i += 1 }
            out.append(Block(id: g ?? answers[0].id, user: nil, answers: answers))
        }
        return out
    }

    @ViewBuilder private func block(_ b: Block, conv: Conversation) -> some View {
        if let u = b.user {
            HStack {
                Spacer(minLength: 40)
                Text(u.text)
                    .textSelection(.enabled)
                    .padding(.horizontal, 14).padding(.vertical, 10)
                    .background(Color(.secondarySystemBackground))
                    .clipShape(RoundedRectangle(cornerRadius: 18))
                    .contextMenu { copyButtons(u.text) }
            }
        } else if b.answers.count == 1 {
            AnswerCard(msg: b.answers[0], chosen: false, showChoose: false)
        } else {
            CompareView(answers: b.answers, group: b.id, chosen: conv.chosen[b.id])
        }
    }

    // MARK: písanie

    private var composer: some View {
        VStack(spacing: 6) {
            tokenLine
            HStack(alignment: .bottom, spacing: 8) {
                targetMenu
                TextField(store.apiAgents.isEmpty ? "Najprv pridaj API kľúč v Nastaveniach" : "Napíš otázku…", text: $draft, axis: .vertical)
                    .lineLimit(1...8)
                    .focused($focused)
                    .padding(.horizontal, 12).padding(.vertical, 9)
                    .background(Color(.secondarySystemBackground))
                    .clipShape(RoundedRectangle(cornerRadius: 20))
                    .disabled(store.apiAgents.isEmpty)
                Button {
                    if chat.isRunning { chat.stop() } else {
                        chat.send(draft)
                        draft = ""
                    }
                } label: {
                    Image(systemName: chat.isRunning ? "stop.circle.fill" : "arrow.up.circle.fill").font(.system(size: 32))
                }
                .disabled(!chat.isRunning && (draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || store.apiAgents.isEmpty))
            }
        }
        .padding(.horizontal, 10)
        .padding(.top, 6)
        .padding(.bottom, 8)
        .background(.bar)
    }

    private var targetMenu: some View {
        Menu {
            if store.apiAgents.count > 1 {
                Button { store.s.apiTarget = "all" } label: {
                    Label("Všetci (\(store.apiAgents.count)) – porovnanie", systemImage: store.s.apiTarget == "all" ? "checkmark" : "person.3")
                }
            }
            ForEach(store.apiAgents) { a in
                Button { store.s.apiTarget = a.id } label: {
                    Label("\(a.name) · \(store.model(a))", systemImage: store.s.apiTarget == a.id || store.apiAgents.count == 1 ? "checkmark" : "circle")
                }
            }
        } label: {
            Group {
                let t = chat.targets()
                if t.count > 1 { APIIcon(size: 30) } else if let a = t.first { AgentIcon(agent: a, size: 30) } else { Image(systemName: "key").frame(width: 30, height: 30) }
            }
            .padding(.bottom, 3)
        }
        .disabled(store.apiAgents.isEmpty)
    }

    /// počítadlo tokenov: aktuálny agent alebo najplnší pri porovnaní
    private var tokenLine: some View {
        Group {
            if let r = mainCount {
                Button { showTokens = true } label: {
                    HStack(spacing: 6) {
                        Image(systemName: "number.circle").font(.caption)
                        Text(tokenText(r)).font(.caption.monospacedDigit())
                        if let lim = r.limit {
                            ProgressView(value: min(1, Double(r.tokens) / Double(lim))).frame(width: 60).tint(level(r))
                        }
                        if let rt = r.rate, r.tokens > rt.remaining {
                            Image(systemName: "exclamationmark.triangle.fill").font(.caption).foregroundColor(.red)
                        }
                        Spacer()
                        if chat.tokens.count > 1 { Text("\(chat.tokens.count) agenti ›").font(.caption).foregroundColor(.secondary) }
                    }
                    .foregroundColor(.secondary)
                }
                .buttonStyle(.plain)
            }
        }
        .padding(.horizontal, 4)
    }

    private var mainCount: TokenCount? {
        let t = chat.tokens
        if t.isEmpty { return nil }
        if store.s.apiTarget != "all", let r = t.first(where: { $0.id == store.s.apiTarget }) { return r }
        return t.max { frac($0) < frac($1) }
    }

    private func frac(_ r: TokenCount) -> Double { r.limit.map { Double(r.tokens) / Double($0) } ?? 0 }
    private func level(_ r: TokenCount) -> Color { frac(r) >= 0.95 ? .red : frac(r) >= 0.75 ? .orange : .green }

    private func tokenText(_ r: TokenCount) -> String {
        let a = r.exact ? "" : "≈"
        var s = "\(a)\(fmt(r.tokens))"
        if let l = r.limit { s += " / \(fmt(l)) tokenov" } else { s += " tokenov" }
        if r.prompt > 0 { s += " · prompt \(a)\(fmt(r.prompt))" }
        return s
    }
}

extension Notification.Name {
    static let insertPrompt = Notification.Name("agenti.insertPrompt")
}

func fmt(_ n: Int) -> String {
    if n < 1000 { return "\(n)" }
    let f = NumberFormatter()
    f.locale = Locale(identifier: "sk_SK")
    f.maximumFractionDigits = n < 10_000 ? 1 : 0
    f.minimumFractionDigits = 0
    if n < 1_000_000 { return (f.string(from: NSNumber(value: Double(n) / 1000)) ?? "\(n / 1000)") + "k" }
    f.maximumFractionDigits = n < 10_000_000 ? 2 : 1
    return (f.string(from: NSNumber(value: Double(n) / 1_000_000)) ?? "\(n / 1_000_000)") + "M"
}

func fmtFull(_ n: Int) -> String {
    let f = NumberFormatter()
    f.locale = Locale(identifier: "sk_SK")
    f.numberStyle = .decimal
    return f.string(from: NSNumber(value: n)) ?? "\(n)"
}

@ViewBuilder func copyButtons(_ text: String) -> some View {
    Button { UIPasteboard.general.string = text } label: { Label("Kopírovať", systemImage: "doc.on.doc") }
    ShareLink(item: text) { Label("Zdieľať", systemImage: "square.and.arrow.up") }
}

// MARK: - odpoveď

struct AnswerCard: View {
    @EnvironmentObject var store: Store
    @EnvironmentObject var chat: ChatEngine
    let msg: ChatMessage
    let chosen: Bool
    let showChoose: Bool
    var group: UUID? = nil

    var body: some View {
        let agent = msg.agent.flatMap { store.agent($0) }
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 6) {
                if let agent { AgentIcon(agent: agent, size: 18) }
                Text(agent?.name ?? "Agent").font(.subheadline.bold())
                if let m = msg.model { Text(m).font(.caption).foregroundColor(.secondary).lineLimit(1) }
                Spacer()
                if msg.pending { ProgressView().scaleEffect(0.7) }
                if chosen { Image(systemName: "checkmark.circle.fill").foregroundColor(.green) }
            }
            if let e = msg.error {
                Text(e).font(.subheadline).foregroundColor(.red)
                if !msg.text.isEmpty { Markdown(text: msg.text) }
            } else if msg.text.isEmpty && msg.pending {
                Text("Píše…").foregroundColor(.secondary).font(.subheadline)
            } else {
                Markdown(text: msg.text)
            }
            if !msg.pending {
                HStack(spacing: 16) {
                    Button { UIPasteboard.general.string = msg.text } label: { Image(systemName: "doc.on.doc") }.disabled(msg.text.isEmpty)
                    Button { chat.retry(msg) } label: { Image(systemName: "arrow.clockwise") }
                    ShareLink(item: msg.text) { Image(systemName: "square.and.arrow.up") }.disabled(msg.text.isEmpty)
                    Spacer()
                    if showChoose, let g = group, let a = msg.agent, msg.error == nil, !chosen {
                        Button("Pokračovať s touto") { chat.choose(g, agent: a) }.font(.caption.bold())
                    }
                }
                .font(.footnote)
                .foregroundColor(.secondary)
            }
        }
        .padding(12)
        .background(RoundedRectangle(cornerRadius: 16).fill(Color(.systemBackground)))
        .overlay(RoundedRectangle(cornerRadius: 16).stroke(chosen ? Color.green.opacity(0.6) : Color(.separator), lineWidth: chosen ? 1.5 : 0.5))
        .contextMenu { copyButtons(msg.text) }
    }
}

/// odpovede viacerých agentov na jednu otázku – posúvanie do strán
struct CompareView: View {
    let answers: [ChatMessage]
    let group: UUID
    let chosen: String?
    @State private var page = 0

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 4) {
                ForEach(Array(answers.enumerated()), id: \.element.id) { i, a in
                    Button { withAnimation { page = i } } label: {
                        Capsule().fill(i == page ? Color.agentiAccent : Color(.tertiarySystemFill)).frame(height: 4)
                    }
                }
            }
            .padding(.horizontal, 4)
            TabView(selection: $page) {
                ForEach(Array(answers.enumerated()), id: \.element.id) { i, a in
                    ScrollView {
                        AnswerCard(msg: a, chosen: chosen == a.agent, showChoose: true, group: group).padding(.horizontal, 2)
                    }
                    .tag(i)
                }
            }
            .tabViewStyle(.page(indexDisplayMode: .never))
            .frame(height: 440)
            Text("Potiahni do strán – odpovede \(answers.count) agentov. Ďalšia otázka pokračuje s odpoveďou, ktorú vyberieš.")
                .font(.caption2).foregroundColor(.secondary).padding(.horizontal, 4)
        }
    }
}

/// jednoduché zobrazenie Markdownu (tučné, kurzíva, kód, odkazy; bloky kódu zvlášť)
struct Markdown: View {
    let text: String
    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            ForEach(Array(parts.enumerated()), id: \.offset) { _, p in
                if p.code {
                    ScrollView(.horizontal, showsIndicators: false) {
                        Text(p.text).font(.system(.footnote, design: .monospaced)).textSelection(.enabled).padding(10)
                    }
                    .background(Color(.secondarySystemBackground))
                    .clipShape(RoundedRectangle(cornerRadius: 10))
                } else {
                    Text(attributed(p.text)).textSelection(.enabled)
                }
            }
        }
    }

    private var parts: [(text: String, code: Bool)] {
        var out: [(text: String, code: Bool)] = []
        var buf: [String] = []
        var inCode = false
        for line in text.components(separatedBy: "\n") {
            if line.trimmingCharacters(in: .whitespaces).hasPrefix("```") {
                let chunk = buf.joined(separator: "\n")
                if !chunk.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || inCode { out.append((text: chunk, code: inCode)) }
                buf = []
                inCode.toggle()
                continue
            }
            buf.append(line)
        }
        let rest = buf.joined(separator: "\n")
        if !rest.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { out.append((text: rest, code: inCode)) }
        return out
    }

    private func attributed(_ s: String) -> AttributedString {
        // nadpisy a odrážky ako obyčajný text s výraznejším písmom
        let lines = s.components(separatedBy: "\n").map { line -> String in
            var l = line
            if let r = l.range(of: #"^#{1,6}\s+"#, options: .regularExpression) { l = "**" + l[r.upperBound...] + "**" }
            if let r = l.range(of: #"^(\s*)[-*]\s+"#, options: .regularExpression) { l = l[r].replacingOccurrences(of: "-", with: "•").replacingOccurrences(of: "*", with: "•") + l[r.upperBound...] }
            return l
        }
        let joined = lines.joined(separator: "\n")
        return (try? AttributedString(markdown: joined, options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace))) ?? AttributedString(joined)
    }
}

// MARK: - úvod bez rozhovoru

struct Welcome: View {
    @EnvironmentObject var store: Store
    @Binding var draft: String
    private let ideas = ["Vysvetli mi jednoducho, ako funguje inflácia", "Napíš zdvorilý e-mail s ospravedlnením za meškanie",
                         "Navrhni 5 nápadov na víkendový výlet na Slovensku", "Pomôž mi zlepšiť tento text:"]
    var body: some View {
        ScrollView {
            VStack(spacing: 16) {
                HStack(spacing: -6) { ForEach(store.apiAgents.prefix(5)) { AgentIcon(agent: $0, size: 34) } }.padding(.top, 40)
                Text("Čo dnes vyriešime?").font(.title2.bold())
                if store.apiAgents.isEmpty {
                    Text("Na rozhovor cez API pridaj API kľúč aspoň jednému agentovi: ⋯ › Nastavenia › agent › API kľúč.")
                        .multilineTextAlignment(.center).foregroundColor(.secondary)
                } else if store.apiAgents.count > 1 && store.s.apiTarget == "all" {
                    Text("Otázka ide naraz všetkým \(store.apiAgents.count) agentom – odpovede porovnáš vedľa seba.")
                        .multilineTextAlignment(.center).foregroundColor(.secondary)
                }
                VStack(spacing: 8) {
                    ForEach(ideas, id: \.self) { s in
                        Button { draft = s } label: {
                            Text(s).font(.subheadline).frame(maxWidth: .infinity, alignment: .leading).padding(12)
                                .background(RoundedRectangle(cornerRadius: 12).stroke(Color(.separator)))
                        }
                        .buttonStyle(.plain)
                    }
                }
                .disabled(store.apiAgents.isEmpty)
            }
            .padding(20)
            .frame(maxWidth: 560)
            .frame(maxWidth: .infinity)
        }
        .scrollDismissesKeyboard(.interactively)
    }
}

// MARK: - tokeny pre všetkých agentov

struct TokenSheet: View {
    @EnvironmentObject var store: Store
    @EnvironmentObject var chat: ChatEngine
    @Environment(\.dismiss) private var dismiss
    var body: some View {
        NavigationStack {
            List {
                Section(footer: Text("Počíta sa celý vstup, ktorý agent dostane: systémový prompt, doterajší rozhovor a rozpísaný text. Claude a Gemini počítajú presne cez svoje API (zadarmo), pri ostatných je to odhad (≈). „Zostáva“ je voľné miesto v kontextovom okne modelu. Limit za minútu sa číta z poslednej odpovede API.")) {
                    ForEach(chat.tokens) { r in
                        VStack(alignment: .leading, spacing: 6) {
                            HStack {
                                if let a = store.agent(r.id) { AgentIcon(agent: a, size: 20) }
                                Text(r.name).font(.headline)
                                Spacer()
                                Text(r.model).font(.caption).foregroundColor(.secondary).lineLimit(1)
                            }
                            let ap = r.exact ? "" : "≈"
                            HStack(spacing: 14) {
                                stat("Prompt", ap + fmtFull(r.prompt))
                                stat("Spolu", ap + fmtFull(r.tokens))
                                stat("Zostáva", r.remaining.map { ap + fmtFull($0) } ?? "neznáme")
                            }
                            if let l = r.limit {
                                ProgressView(value: min(1, Double(r.tokens) / Double(l)))
                                    .tint(Double(r.tokens) / Double(l) >= 0.95 ? .red : Double(r.tokens) / Double(l) >= 0.75 ? .orange : .green)
                            }
                            if let rt = r.rate {
                                let over = r.tokens > rt.remaining
                                let wait = rt.resetAt.map { max(0, Int($0.timeIntervalSinceNow.rounded(.up))) } ?? 0
                                Text("Limit u poskytovateľa: \(fmtFull(rt.remaining))\(rt.limit.map { " z \(fmtFull($0))" } ?? "") tokenov/min\(wait > 0 ? " · obnoví sa o \(wait < 90 ? "\(wait) s" : "\(wait / 60 + 1) min")" : "")")
                                    .font(.caption).foregroundColor(over ? .red : .secondary)
                                if over { Text("Prompt je väčší než zostávajúci limit – počkaj na obnovenie, inak API odpovie chybou 429.").font(.caption).foregroundColor(.red) }
                            } else {
                                Text(r.id == "gemini" ? "Limit za minútu Gemini neoznamuje." : "Limit za minútu sa ukáže po prvej odpovedi.")
                                    .font(.caption).foregroundColor(.secondary)
                            }
                        }
                        .padding(.vertical, 4)
                    }
                }
            }
            .navigationTitle("Tokeny")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Hotovo") { dismiss() } } }
        }
        .presentationDetents([.medium, .large])
    }

    private func stat(_ t: String, _ v: String) -> some View {
        HStack(spacing: 4) { Text(t).foregroundColor(.secondary); Text(v).bold().monospacedDigit() }.font(.caption)
    }
}
