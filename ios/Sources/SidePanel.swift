import SwiftUI

// MARK: - Bočný panel: Obľúbené, Na webe, Rozhovory cez API

struct SidePanel: View {
    @EnvironmentObject var store: Store
    @EnvironmentObject var web: WebManager
    @EnvironmentObject var chat: ChatEngine
    @Environment(\.dismiss) private var dismiss
    @Binding var showSettings: Bool
    @State private var query = ""
    @State private var newFav = ""
    @State private var addingFav = false
    @State private var info = ""

    var body: some View {
        NavigationStack {
            List {
                favorites
                if !history.isEmpty { webSection }
                if !convs.isEmpty { convSection }
                if history.isEmpty && convs.isEmpty && store.s.favorites.isEmpty {
                    Text("Zatiaľ tu nič nie je. Rozhovory, ktoré otvoríš na stránkach agentov, sa objavia tu.")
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
                    Button { dismiss(); DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { showSettings = true } } label: { Image(systemName: "gearshape") }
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
                    Text(info).font(.footnote).padding(10).background(.thinMaterial).clipShape(Capsule()).padding(.bottom, 20)
                        .onAppear { DispatchQueue.main.asyncAfter(deadline: .now() + 2.5) { info = "" } }
                }
            }
        }
    }

    private func match(_ s: String) -> Bool { query.isEmpty || s.localizedCaseInsensitiveContains(query) }

    // MARK: Obľúbené

    private var favorites: some View {
        Section {
            ForEach(store.s.favorites.filter { match($0.text) }) { f in
                Button { use(f.text) } label: {
                    HStack(spacing: 10) {
                        Image(systemName: "text.alignleft").foregroundColor(.agentiAccent)
                        Text(f.text).lineLimit(2).foregroundColor(.primary)
                    }
                }
                .swipeActions {
                    Button(role: .destructive) { store.s.favorites.removeAll { $0.id == f.id } } label: { Label("Odstrániť", systemImage: "trash") }
                }
                .contextMenu {
                    Button { use(f.text) } label: { Label("Vložiť", systemImage: "text.insert") }
                    Button { UIPasteboard.general.string = f.text; info = "Skopírované" } label: { Label("Kopírovať", systemImage: "doc.on.doc") }
                    Button(role: .destructive) { store.s.favorites.removeAll { $0.id == f.id } } label: { Label("Odstrániť", systemImage: "trash") }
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
            Text("Ťuknutím sa prompt vloží do poľa na písanie – na stránke agenta aj v rozhovore cez API.")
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
            if !(await web.insert(text)) {
                UIPasteboard.general.string = text
            }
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
                        Text(h.at, style: .relative).font(.caption2).foregroundColor(.secondary)
                    }
                }
                .swipeActions {
                    Button(role: .destructive) { store.s.webHistory.removeAll { $0.key == h.key } } label: { Label("Odstrániť", systemImage: "trash") }
                }
            }
        }
    }

    // MARK: Rozhovory cez API

    private var convs: [Conversation] { store.convs.filter { match($0.title) } }

    private var convSection: some View {
        Section("Rozhovory cez API") {
            ForEach(convs.prefix(query.isEmpty ? 50 : 500)) { c in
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
                        if chat.currentID == c.id { Image(systemName: "checkmark").font(.caption).foregroundColor(.secondary) }
                    }
                }
                .swipeActions {
                    Button(role: .destructive) { chat.delete(c.id) } label: { Label("Vymazať", systemImage: "trash") }
                }
            }
        }
    }
}
