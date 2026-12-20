import SwiftUI

// MARK: - Nastavenia

struct SettingsView: View {
    @EnvironmentObject var store: Store
    @EnvironmentObject var web: WebManager
    @Environment(\.dismiss) private var dismiss
    @State private var adding = false
    @State private var confirmLogout = false
    @State private var confirmClear = false

    var body: some View {
        NavigationStack {
            List {
                Section {
                    ForEach(store.all) { a in
                        NavigationLink { AgentSettings(agentID: a.id) } label: { agentRow(a) }
                    }
                    .onMove { from, to in
                        var ids = store.all.map(\.id)
                        ids.move(fromOffsets: from, toOffset: to)
                        store.s.order = ids
                    }
                    Button { adding = true } label: { Label("Pridať agenta", systemImage: "plus") }
                } header: {
                    HStack { Text("Agenti"); Spacer(); EditButton().font(.caption) }
                } footer: {
                    Text("Web – stránka agenta, prihlásiš sa svojím účtom. API – rozhovor cez API kľúč (platí sa podľa spotreby, oddelene od predplatného). Poradie zmeníš cez Upraviť.")
                }

                Section {
                    TextField("Napr. Odpovedaj stručne a po slovensky.", text: $store.s.system, axis: .vertical).lineLimit(2...8)
                } header: { Text("Systémový prompt (API)") } footer: {
                    Text("Pokyn, ktorý dostane každý agent pri rozhovore cez API.")
                }

                Section {
                    HStack {
                        Image(systemName: "textformat.size.smaller")
                        Slider(value: $store.s.inputScale, in: 1.0...1.8, step: 0.05)
                        Image(systemName: "textformat.size.larger")
                    }
                    .onChange(of: store.s.inputScale) { v in web.applyInputScale(v) }
                } header: { Text("Pole na písanie na webe") } footer: {
                    Text("Zväčší pole na písanie a tlačidlo odoslania na stránkach agentov (\(String(format: "%.2f", store.s.inputScale))×). Funguje podľa rozloženia stránky – ak sa na niektorej nezväčší, daj vedieť.")
                }

                UpdateSection()

                Section("Údaje") {
                    Button("Odhlásiť sa zo všetkých webov…") { confirmLogout = true }
                    Button("Vymazať rozhovory cez API…", role: .destructive) { confirmClear = true }
                }

                Section {
                    HStack(spacing: 14) {
                        Image("AboutIcon").resizable().frame(width: 52, height: 52).clipShape(RoundedRectangle(cornerRadius: 12))
                        VStack(alignment: .leading, spacing: 2) {
                            Text("Agenti pre iPhone").font(.headline)
                            Text("Verzia \(Updater.current) (\(Updater.build))\(BuildInfo.commit.isEmpty ? "" : " · \(BuildInfo.commit)")")
                                .font(.caption).foregroundColor(.secondary)
                            Text("Všetci AI agenti v jednej appke – rovnako ako Agenti na Macu.").font(.caption).foregroundColor(.secondary)
                        }
                    }
                }
            }
            .navigationTitle("Nastavenia")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Hotovo") { dismiss() } } }
            .sheet(isPresented: $adding) { AddAgent() }
            .confirmationDialog("Odhlásiť sa zo všetkých webov agentov? Vymažú sa ich cookies a uložené údaje.", isPresented: $confirmLogout, titleVisibility: .visible) {
                Button("Odhlásiť", role: .destructive) { Task { await web.clearData(); store.s.selection = store.s.selection } }
            }
            .confirmationDialog("Vymazať všetky rozhovory cez API?", isPresented: $confirmClear, titleVisibility: .visible) {
                Button("Vymazať", role: .destructive) { store.convs = []; store.saveConvs(now: true) }
            }
        }
    }

    private func agentRow(_ a: AgentDef) -> some View {
        HStack(spacing: 10) {
            AgentIcon(agent: a, size: 26)
            VStack(alignment: .leading, spacing: 1) {
                Text(a.name).foregroundColor(store.isOn(a) ? .primary : .secondary)
                Text(status(a)).font(.caption).foregroundColor(.secondary).lineLimit(1)
            }
        }
    }

    private func status(_ a: AgentDef) -> String {
        if !store.isOn(a) { return "Nepoužívať" }
        if store.mode(a) == .web { return "Web · \(a.webHost)" }
        if !store.hasKey(a.id) { return "API · chýba kľúč" }
        return "API · \(store.model(a))"
    }
}

// MARK: - jeden agent

struct AgentSettings: View {
    @EnvironmentObject var store: Store
    @Environment(\.dismiss) private var dismiss
    let agentID: String
    @State private var key = ""
    @State private var busy = false
    @State private var message = ""
    @State private var failed = false

    var body: some View {
        Group {
            if let a = store.agent(agentID) { form(a) } else { Text("Agent bol odstránený.").foregroundColor(.secondary) }
        }
    }

    private func form(_ a: AgentDef) -> some View {
        List {
            Section {
                HStack(spacing: 12) {
                    AgentIcon(agent: a, size: 40)
                    VStack(alignment: .leading) {
                        Text(a.name).font(.title3.bold())
                        Text(a.vendor).font(.subheadline).foregroundColor(.secondary)
                    }
                }
                Toggle("Používať", isOn: Binding(get: { store.isOn(a) }, set: { store.s.enabled[a.id] = $0 }))
                if a.canWeb && a.canAPI {
                    Picker("Spôsob", selection: Binding(get: { store.mode(a) }, set: { store.s.modes[a.id] = $0 })) {
                        Text("Web").tag(Mode.web)
                        Text("API").tag(Mode.api)
                    }
                    .pickerStyle(.segmented)
                }
            } footer: {
                if !a.help.isEmpty { Text(a.help) }
            }

            if a.canWeb {
                Section("Web") {
                    LabeledContent("Stránka", value: a.webHost)
                }
            }

            if a.canAPI {
                Section {
                    if let tail = store.s.hasKey[a.id] {
                        LabeledContent("Uložený kľúč", value: "••••\(tail)")
                    }
                    SecureField(store.hasKey(a.id) ? "Nový kľúč" : (a.keyHint.isEmpty ? "API kľúč" : a.keyHint), text: $key)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                    HStack {
                        Button(store.hasKey(a.id) ? "Uložiť nový kľúč" : "Overiť a uložiť") { save(a) }
                            .disabled(key.trimmingCharacters(in: .whitespaces).isEmpty || busy)
                        if busy { Spacer(); ProgressView() }
                    }
                    if store.hasKey(a.id) {
                        Button("Odstrániť kľúč", role: .destructive) { Task { _ = await store.setKey(a, ""); message = "Kľúč je odstránený." } }
                    }
                    if !a.keyUrl.isEmpty, let u = URL(string: a.keyUrl) {
                        Link(destination: u) { Label("Kde získam API kľúč", systemImage: "arrow.up.right.square") }
                    }
                    if !message.isEmpty { Text(message).font(.footnote).foregroundColor(failed ? .red : .green) }
                } header: { Text("API kľúč") } footer: {
                    Text("Kľúč sa overí a uloží do Kľúčenky v tomto zariadení. Do appky ani na iné miesto sa nedostane.")
                }

                if store.hasKey(a.id) {
                    Section {
                        let ids = store.s.modelCache[a.id] ?? []
                        if ids.isEmpty {
                            TextField("Model", text: Binding(get: { store.s.models[a.id] ?? a.model }, set: { store.s.models[a.id] = $0 }))
                                .textInputAutocapitalization(.never).autocorrectionDisabled()
                        } else {
                            Picker("Model", selection: Binding(get: { store.model(a) }, set: { store.s.models[a.id] = $0 })) {
                                ForEach(ids.contains(store.model(a)) ? ids : [store.model(a)] + ids, id: \.self) { Text($0).tag($0) }
                            }
                            .pickerStyle(.navigationLink)
                        }
                        Button("Obnoviť zoznam modelov") { Task { busy = true; await store.refreshModels(a); busy = false } }
                    } header: { Text("Model") }
                }
            }

            if !a.builtin {
                Section {
                    Button("Odstrániť agenta", role: .destructive) { store.removeCustom(a); dismiss() }
                }
            }
        }
        .navigationTitle(a.name)
        .navigationBarTitleDisplayMode(.inline)
    }

    private func save(_ a: AgentDef) {
        busy = true
        message = ""
        Task {
            if let err = await store.setKey(a, key) {
                failed = true
                message = err
            } else {
                failed = false
                message = "Kľúč je overený a uložený. \(a.name) teraz odpovedá cez API."
                key = ""
            }
            busy = false
        }
    }
}

// MARK: - pridanie agenta

struct AddAgent: View {
    @EnvironmentObject var store: Store
    @Environment(\.dismiss) private var dismiss
    @State private var name = ""
    @State private var web = ""
    @State private var api = ""
    @State private var model = ""
    @State private var error = ""

    var body: some View {
        NavigationStack {
            List {
                Section("Známi agenti") {
                    ForEach(Agents.presets) { p in
                        Button {
                            let a = store.addPreset(p)
                            if a.canWeb { store.s.selection = a.id }
                            dismiss()
                        } label: {
                            HStack(spacing: 10) {
                                AgentIcon(agent: p, size: 28)
                                VStack(alignment: .leading, spacing: 1) {
                                    Text(p.name).foregroundColor(.primary)
                                    Text([p.vendor, p.canWeb ? "Web" : nil, p.canAPI ? "API" : nil].compactMap { $0 }.joined(separator: " · "))
                                        .font(.caption).foregroundColor(.secondary)
                                }
                                Spacer()
                                if store.s.custom.contains(where: { $0.preset == p.preset }) { Image(systemName: "checkmark").foregroundColor(.secondary) }
                            }
                        }
                    }
                }
                Section {
                    TextField("Názov", text: $name)
                    TextField("Webová adresa (https://…)", text: $web).keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
                    TextField("API adresa kompatibilná s OpenAI (nepovinné)", text: $api).keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
                    TextField("Model (nepovinné)", text: $model).textInputAutocapitalization(.never).autocorrectionDisabled()
                    if !error.isEmpty { Text(error).font(.footnote).foregroundColor(.red) }
                    Button("Pridať vlastného agenta") { addCustom() }
                } header: { Text("Vlastný agent") } footer: {
                    Text("Stačí webová adresa, API adresa, alebo obe. API kľúč zadáš potom v nastaveniach agenta.")
                }
            }
            .navigationTitle("Pridať agenta")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Zavrieť") { dismiss() } } }
        }
    }

    private func addCustom() {
        let n = name.trimmingCharacters(in: .whitespaces)
        var w = web.trimmingCharacters(in: .whitespaces)
        var p = api.trimmingCharacters(in: .whitespaces)
        if !w.isEmpty && !w.lowercased().hasPrefix("http") { w = "https://" + w }
        while p.hasSuffix("/") { p.removeLast() }
        guard !n.isEmpty else { error = "Zadaj názov."; return }
        guard !w.isEmpty || !p.isEmpty else { error = "Zadaj webovú alebo API adresu."; return }
        if !w.isEmpty, URL(string: w)?.host == nil || !w.lowercased().hasPrefix("https://") { error = "Webová adresa musí začínať https://"; return }
        if !p.isEmpty, URL(string: p)?.host == nil { error = "API adresa nie je platná."; return }
        let a = store.addCustom(name: n, web: w, api: p, model: model.trimmingCharacters(in: .whitespaces))
        if a.canWeb { store.s.selection = a.id }
        dismiss()
    }
}
