import SwiftUI

// MARK: - Bočný panel (ako v Agenti pre Mac): Obľúbené, Na webe, Rozhovory cez API, dole Sťahovanie / Útrata / Nastavenia

struct SidePanel: View {
    @EnvironmentObject var store: Store
    @EnvironmentObject var web: WebManager
    @EnvironmentObject var chat: ChatEngine
    @ObservedObject var downloads = DownloadCenter.shared
    @Environment(\.dismiss) private var dismiss
    @Binding var showSettings: Bool
    @State private var query = ""
    @State private var newFav = ""
    @State private var addingFav = false
    @State private var info = ""
    @State private var path: [Page] = []
    @State private var renaming: Favorite?
    @State private var renameText = ""

    enum Page: Hashable { case downloads, usage }

    var body: some View {
        NavigationStack(path: $path) {
            List {
                favorites
                if !history.isEmpty { webSection }
                if !convs.isEmpty { convSection }
                if history.isEmpty && convs.isEmpty && store.s.favorites.isEmpty {
                    Text("Zatiaľ tu nič nie je. Rozhovory, ktoré otvoríš na stránkach agentov, sa objavia tu – a môžeš si ich pripnúť.")
                        .foregroundColor(.secondary).font(.subheadline)
                }
            }
            .listStyle(.insetGrouped)
            .searchable(text: $query, prompt: "Hľadať")
            .navigationTitle("Agenti")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Zavrieť") { dismiss() } }
                ToolbarItem(placement: .primaryAction) {
                    Button { newChat() } label: { Image(systemName: "square.and.pencil") }
                }
            }
            .safeAreaInset(edge: .bottom, spacing: 0) { bottomBar }
            .navigationDestination(for: Page.self) { p in
                switch p {
                case .downloads: DownloadsView()
                case .usage: UsageView()
                }
            }
            .alert("Nový obľúbený prompt", isPresented: $addingFav) {
                TextField("Text promptu", text: $newFav)
                Button("Zrušiť", role: .cancel) { newFav = "" }
                Button("Pridať") {
                    let t = newFav.trimmingCharacters(in: .whitespacesAndNewlines)
                    if !t.isEmpty { store.s.favorites.insert(Favorite(text: t), at: 0) }
                    newFav = ""
                }
            }
            .overlay(alignment: .bottom) {
                if !info.isEmpty {
                    Text(info).font(.footnote).padding(10).background(.thinMaterial).clipShape(Capsule()).padding(.bottom, 80)
                        .onAppear { DispatchQueue.main.asyncAfter(deadline: .now() + 2.5) { info = "" } }
                }
            }
        }
        .alert(renaming?.isPrompt == true ? "Upraviť prompt" : "Premenovať", isPresented: Binding(get: { renaming != nil }, set: { if !$0 { renaming = nil } })) {
            TextField("Názov", text: $renameText)
            Button("Zrušiť", role: .cancel) { renaming = nil }
            Button("Uložiť") {
                if let f = renaming { store.renameFavorite(f.id, to: renameText) }
                renaming = nil
            }
        }
    }

    private func startRename(_ f: Favorite) {
        renameText = f.text
        renaming = f
    }

    private func newChat() {
        if store.s.selection == "api" { chat.newConversation() } else if let a = store.agent(store.s.selection) { web.home(a) }
        dismiss()
    }

    // MARK: spodné tlačidlá

    private var bottomBar: some View {
        VStack(spacing: 0) {
            Divider()
            HStack(spacing: 0) {
                barButton("arrow.down.circle", "Sťahovanie", badge: downloads.active.isEmpty ? nil : "\(downloads.active.count)",
                          progress: downloads.active.isEmpty ? nil : downloads.active.map { max(0, $0.progress) }.reduce(0, +) / Double(downloads.active.count)) { path.append(.downloads) }
                barButton("chart.bar", "Útrata", badge: store.monthCost() > 0 ? money(store.monthCost()) : nil) { path.append(.usage) }
                barButton("gearshape", "Nastavenia", badge: nil) {
                    dismiss()
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { showSettings = true }
                }
            }
            .padding(.vertical, 6)
        }
        .background(.bar)
    }

    private func barButton(_ icon: String, _ title: String, badge: String?, progress: Double? = nil, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            VStack(spacing: 3) {
                ZStack(alignment: .topTrailing) {
                    Image(systemName: icon).font(.system(size: 20)).frame(height: 24)
                    if let badge, progress != nil {
                        Text(badge).font(.system(size: 10, weight: .bold)).foregroundColor(.white).padding(.horizontal, 5).padding(.vertical, 1)
                            .background(Color.agentiAccent).clipShape(Capsule()).offset(x: 12, y: -6)
                    }
                }
                Text(title).font(.caption2)
                if let progress {
                    ProgressView(value: progress).frame(width: 44).scaleEffect(y: 0.6)
                } else if let badge {
                    Text(badge).font(.system(size: 10).monospacedDigit()).foregroundColor(.secondary)
                } else {
                    Text(" ").font(.system(size: 10))
                }
            }
            .frame(maxWidth: .infinity)
            .foregroundColor(.primary)
        }
    }

    private func match(_ s: String) -> Bool { query.isEmpty || s.localizedCaseInsensitiveContains(query) }

    // MARK: Obľúbené (prompty a pripnuté rozhovory)

    private var favorites: some View {
        Section {
            ForEach(store.s.favorites.filter { match($0.text) }) { f in
                favRow(f)
                    .swipeActions(edge: .leading) {
                        Button { startRename(f) } label: { Label(f.isPrompt ? "Upraviť" : "Premenovať", systemImage: "pencil") }.tint(.blue)
                    }
                    .swipeActions {
                        Button(role: .destructive) { store.s.favorites.removeAll { $0.id == f.id } } label: { Label(f.isPrompt ? "Odstrániť" : "Odopnúť", systemImage: f.isPrompt ? "trash" : "pin.slash") }
                    }
                    .contextMenu {
                        Button { startRename(f) } label: { Label(f.isPrompt ? "Upraviť text" : "Premenovať", systemImage: "pencil") }
                        if f.isPrompt {
                            Button { use(f.text) } label: { Label("Vložiť", systemImage: "text.insert") }
                            Button { UIPasteboard.general.string = f.text; info = "Skopírované" } label: { Label("Kopírovať", systemImage: "doc.on.doc") }
                        }
                        Button(role: .destructive) { store.s.favorites.removeAll { $0.id == f.id } } label: { Label(f.isPrompt ? "Odstrániť" : "Odopnúť", systemImage: f.isPrompt ? "trash" : "pin.slash") }
                    }
            }
            .onMove { from, to in
                guard query.isEmpty else { return }
                store.s.favorites.move(fromOffsets: from, toOffset: to)
            }
            Button { addingFav = true } label: { Label("Pridať prompt", systemImage: "plus") }
        } header: {
            HStack { Text("Obľúbené"); Spacer(); if !store.s.favorites.isEmpty { EditButton().font(.caption) } }
        } footer: {
            Text("Pripni si rozhovor potiahnutím doľava (alebo dlhým podržaním) v zozname nižšie. Prompt sa po ťuknutí vloží do poľa na písanie.")
        }
    }

    @ViewBuilder private func favRow(_ f: Favorite) -> some View {
        switch f.kind ?? "prompt" {
        case "web":
            Button {
                guard let id = f.agent, let a = store.agent(id), let u = f.url else { return }
                store.s.selection = a.id
                web.show(a)
                web.open(a, url: u)
                dismiss()
            } label: {
                HStack(spacing: 10) {
                    if let a = f.agent.flatMap({ store.agent($0) }) { AgentIcon(agent: a, size: 20) }
                    Text(f.text).lineLimit(1).foregroundColor(.primary)
                    Spacer()
                    Image(systemName: "pin.fill").font(.caption).foregroundColor(.agentiAccent)
                }
            }
        case "conv":
            Button {
                guard let id = f.conv, store.convs.contains(where: { $0.id == id }) else { info = "Rozhovor už neexistuje."; return }
                chat.open(id)
                store.s.selection = "api"
                dismiss()
            } label: {
                HStack(spacing: 10) {
                    if let a = f.agent.flatMap({ store.agent($0) }) { AgentIcon(agent: a, size: 20) } else { APIIcon(size: 20) }
                    Text(f.text).lineLimit(1).foregroundColor(.primary)
                    Spacer()
                    Image(systemName: "pin.fill").font(.caption).foregroundColor(.agentiAccent)
                }
            }
        default:
            Button { use(f.text) } label: {
                HStack(spacing: 10) {
                    Image(systemName: "text.alignleft").foregroundColor(.agentiAccent).frame(width: 20)
                    Text(f.text).lineLimit(2).foregroundColor(.primary)
                }
            }
        }
    }

    private func use(_ text: String) {
        if store.s.selection == "api" {
            NotificationCenter.default.post(name: .insertPrompt, object: text)
            dismiss()
            return
        }
        dismiss()
        Task {
            try? await Task.sleep(nanoseconds: 350_000_000)
            if !(await web.insert(text)) { UIPasteboard.general.string = text }
        }
    }

    // MARK: Na webe

    private var history: [WebHistoryItem] {
        let ids = Set(store.webAgents.map(\.id))
        return store.s.webHistory.filter { ids.contains($0.agent) && match($0.title.isEmpty ? $0.url : $0.title) }
    }

    private var webSection: some View {
        Section("Na webe") {
            ForEach(history.prefix(query.isEmpty ? 40 : 150)) { h in
                let pinned = store.isPinnedWeb(h.url)
                Button {
                    guard let a = store.agent(h.agent) else { return }
                    store.s.selection = a.id
                    web.show(a)
                    web.open(a, url: h.url)
                    dismiss()
                } label: {
                    HStack(spacing: 10) {
                        if let a = store.agent(h.agent) { AgentIcon(agent: a, size: 20) }
                        VStack(alignment: .leading, spacing: 1) {
                            Text(h.title.isEmpty ? "Rozhovor bez názvu" : h.title).lineLimit(1).foregroundColor(.primary)
                            if h.kind == "code" { Text("Claude Code").font(.caption2).foregroundColor(.secondary) }
                        }
                        Spacer()
                        if pinned { Image(systemName: "pin.fill").font(.caption).foregroundColor(.agentiAccent) }
                        Text(h.at, style: .relative).font(.caption2).foregroundColor(.secondary)
                    }
                }
                .swipeActions(edge: .leading) {
                    Button { pinned ? store.unpinWeb(h.url) : store.pinWeb(agent: h.agent, url: h.url, title: h.title) } label: {
                        Label(pinned ? "Odopnúť" : "Pripnúť", systemImage: pinned ? "pin.slash" : "pin")
                    }.tint(.agentiAccent)
                }
                .swipeActions {
                    Button(role: .destructive) { store.s.webHistory.removeAll { $0.key == h.key } } label: { Label("Odstrániť", systemImage: "trash") }
                }
                .contextMenu {
                    Button { pinned ? store.unpinWeb(h.url) : store.pinWeb(agent: h.agent, url: h.url, title: h.title) } label: {
                        Label(pinned ? "Odopnúť z Obľúbených" : "Pripnúť do Obľúbených", systemImage: pinned ? "pin.slash" : "pin")
                    }
                    Button(role: .destructive) { store.s.webHistory.removeAll { $0.key == h.key } } label: { Label("Odstrániť zo zoznamu", systemImage: "trash") }
                }
            }
        }
    }

    // MARK: Rozhovory cez API

    private var convs: [Conversation] { store.convs.filter { match($0.title) } }

    private var convSection: some View {
        Section("Rozhovory cez API") {
            ForEach(convs.prefix(query.isEmpty ? 50 : 500)) { c in
                let pinned = store.isPinnedConv(c.id)
                Button {
                    chat.open(c.id)
                    store.s.selection = "api"
                    dismiss()
                } label: {
                    HStack(spacing: 10) {
                        let agents = Array(Set(c.messages.compactMap(\.agent))).sorted().compactMap { store.agent($0) }
                        if agents.count > 1 { APIIcon(size: 20) } else if let a = agents.first { AgentIcon(agent: a, size: 20) }
                        Text(c.title).lineLimit(1).foregroundColor(.primary)
                        Spacer()
                        if pinned { Image(systemName: "pin.fill").font(.caption).foregroundColor(.agentiAccent) }
                        if chat.currentID == c.id { Image(systemName: "checkmark").font(.caption).foregroundColor(.secondary) }
                    }
                }
                .swipeActions(edge: .leading) {
                    Button { pinned ? store.unpinConv(c.id) : store.pinConv(c) } label: {
                        Label(pinned ? "Odopnúť" : "Pripnúť", systemImage: pinned ? "pin.slash" : "pin")
                    }.tint(.agentiAccent)
                }
                .swipeActions {
                    Button(role: .destructive) { chat.delete(c.id) } label: { Label("Vymazať", systemImage: "trash") }
                }
                .contextMenu {
                    Button { pinned ? store.unpinConv(c.id) : store.pinConv(c) } label: {
                        Label(pinned ? "Odopnúť z Obľúbených" : "Pripnúť do Obľúbených", systemImage: pinned ? "pin.slash" : "pin")
                    }
                    Button(role: .destructive) { chat.delete(c.id) } label: { Label("Vymazať", systemImage: "trash") }
                }
            }
        }
    }
}
