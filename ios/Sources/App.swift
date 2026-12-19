import SwiftUI

@main
struct AgentiApp: App {
    @StateObject private var store: Store
    @StateObject private var web: WebManager
    @StateObject private var chat: ChatEngine

    init() {
        let s = Store()
        let w = WebManager()
        w.store = s
        _store = StateObject(wrappedValue: s)
        _web = StateObject(wrappedValue: w)
        _chat = StateObject(wrappedValue: ChatEngine(store: s))
    }

    var body: some Scene {
        WindowGroup {
            RootView()
                .environmentObject(store)
                .environmentObject(web)
                .environmentObject(chat)
                .tint(Color.agentiAccent)
        }
    }
}

extension Color {
    static let agentiAccent = Color(hex: "#f2621f")!
}

struct RootView: View {
    @EnvironmentObject var store: Store
    @EnvironmentObject var web: WebManager
    @EnvironmentObject var chat: ChatEngine
    @Environment(\.scenePhase) private var phase
    @State private var showPanel = false
    @State private var showSettings = false
    @State private var showAgents = false
    @State private var keyboardUp = false   // s klávesnicou sa stránka zmenší nad ňu (inak by pod ňou ostal čierny pás)

    var body: some View {
        VStack(spacing: 0) {
            TopBar(showPanel: $showPanel, showSettings: $showSettings, showAgents: $showAgents)
            UpdateBanner().padding(.horizontal, 10).padding(.bottom, 4)
            ZStack {
                // stránka siaha až po spodný okraj displeja (pod pruh domovskej obrazovky) –
                // WebKit si okraje dorovná sám farbou stránky, inak tam ostane čierny pás
                WebContainer(manager: web)
                    .ignoresSafeArea(.container, edges: keyboardUp ? Edge.Set([]) : Edge.Set.bottom)
                    .opacity(isWeb ? 1 : 0)
                    .allowsHitTesting(isWeb)
                if isWeb, !web.errorText.isEmpty {
                    VStack(spacing: 10) {
                        Image(systemName: "wifi.exclamationmark").font(.largeTitle).foregroundColor(.secondary)
                        Text(web.errorText).multilineTextAlignment(.center).foregroundColor(.secondary)
                        Button("Skúsiť znova") { web.reload() }.buttonStyle(.borderedProminent)
                    }
                    .padding(30)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .background(Color(.systemBackground))
                }
                if !isWeb { ChatView() }
            }
        }
        .overlay(alignment: .bottom) { DownloadToast().padding(.bottom, 10) }
        .overlay(alignment: .topLeading) {
            if showAgents {
                ZStack(alignment: .topLeading) {
                    Color.black.opacity(0.001).ignoresSafeArea().onTapGesture { showAgents = false }
                    AgentDropdown(close: { showAgents = false }).padding(.top, 50).padding(.leading, 50)
                }
            }
        }
        .sheet(isPresented: $showPanel) { SidePanel(showSettings: $showSettings) }
        .sheet(isPresented: $showSettings) { SettingsView() }
        .sheet(item: $web.popup) { p in
            NavigationStack {
                PopupWebView(view: p.view)
                    .ignoresSafeArea(edges: .bottom)
                    .navigationTitle(p.view.url?.host ?? "")
                    .navigationBarTitleDisplayMode(.inline)
                    .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Zavrieť") { web.popup = nil } } }
            }
        }
        .fullScreenCover(isPresented: Binding(get: { !store.s.onboarded }, set: { _ in })) { Onboarding() }
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillShowNotification)) { _ in keyboardUp = true }
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillHideNotification)) { _ in keyboardUp = false }
        .onAppear(perform: sync)
        .onChange(of: store.s.selection) { _ in sync() }
        .onChange(of: store.webAgents.map(\.id)) { ids in
            web.prune(keep: Set(ids))
            sync()
        }
        .onChange(of: phase) { p in
            if p == .active { Task { await store.checkForUpdate() } } else { web.saveAll() }
        }
        .task { await store.checkForUpdate() }
    }

    private var isWeb: Bool { store.s.selection != "api" }

    /// zobrazí vybraného agenta (ak už nie je na webe, prepne na prvého dostupného)
    private func sync() {
        if store.s.selection == "api" {
            if store.apiAgents.isEmpty, let first = store.webAgents.first { store.s.selection = first.id }
            return
        }
        if let a = store.webAgents.first(where: { $0.id == store.s.selection }) {
            web.show(a)
        } else if let first = store.webAgents.first {
            store.s.selection = first.id
        } else if !store.apiAgents.isEmpty {
            store.s.selection = "api"
        }
    }
}

// MARK: - horná lišta: panel, prepínač agentov, ponuka

struct TopBar: View {
    @EnvironmentObject var store: Store
    @EnvironmentObject var web: WebManager
    @EnvironmentObject var chat: ChatEngine
    @Binding var showPanel: Bool
    @Binding var showSettings: Bool
    @Binding var showAgents: Bool

    var body: some View {
        HStack(spacing: 6) {
            Button { showPanel = true } label: { Image(systemName: "sidebar.left").font(.system(size: 18)) }
                .frame(width: 36, height: 36)
                .accessibilityLabel("Bočný panel")
            agentMenu
            Spacer(minLength: 0)
            menu
        }
        .padding(.horizontal, 8)
        .padding(.vertical, 6)
        .background(.bar)
    }

    private var currentLabel: String {
        if store.s.selection == "api" { return store.apiAgents.count > 1 ? "API" : "API · \(store.apiAgents.first?.name ?? "")" }
        return store.agent(store.s.selection)?.name ?? "Agent"
    }

    private var agentMenu: some View {
        Button { withAnimation(.easeOut(duration: 0.15)) { showAgents.toggle() } } label: {
            HStack(spacing: 6) {
                if store.s.selection == "api" { APIIcon(size: 18) }
                else if let a = store.agent(store.s.selection) { AgentIcon(agent: a, size: 18) }
                Text(currentLabel).font(.subheadline.weight(.semibold)).lineLimit(1)
                Image(systemName: "chevron.down").font(.caption2.weight(.bold)).rotationEffect(.degrees(showAgents ? 180 : 0))
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 7)
            .background(Color(.secondarySystemFill))
            .clipShape(Capsule())
            .foregroundColor(.primary)
        }
    }

    private var currentAPI: String { store.apiAgents.count > 1 ? "API (všetci)" : "API · \(store.apiAgents.first?.name ?? "")" }

    private var menu: some View {
        Menu {
            if store.s.selection == "api" {
                Button { chat.newConversation() } label: { Label("Nový rozhovor", systemImage: "square.and.pencil") }
                if let c = chat.current {
                    if store.isPinnedConv(c.id) {
                        Button { store.unpinConv(c.id) } label: { Label("Odopnúť rozhovor", systemImage: "pin.slash") }
                    } else {
                        Button { store.pinConv(c) } label: { Label("Pripnúť rozhovor", systemImage: "pin") }
                    }
                }
            } else if let a = store.agent(store.s.selection) {
                Button { web.home(a) } label: { Label("Nový rozhovor", systemImage: "square.and.pencil") }
                Button { web.back() } label: { Label("Späť", systemImage: "chevron.backward") }.disabled(!web.canBack)
                Button { web.forward() } label: { Label("Dopredu", systemImage: "chevron.forward") }.disabled(!web.canForward)
                Button { web.reload() } label: { Label("Obnoviť", systemImage: "arrow.clockwise") }
                if let u = web.active?.url, let clean = store.chatURL(agent: a.id, url: u.absoluteString) {
                    if store.isPinnedWeb(clean) {
                        Button { store.unpinWeb(clean) } label: { Label("Odopnúť rozhovor", systemImage: "pin.slash") }
                    } else {
                        Button { store.pinWeb(agent: a.id, url: clean, title: web.title) } label: { Label("Pripnúť rozhovor", systemImage: "pin") }
                    }
                }
                if let u = web.active?.url {
                    ShareLink(item: u) { Label("Zdieľať odkaz", systemImage: "square.and.arrow.up") }
                    Button { UIApplication.shared.open(u) } label: { Label("Otvoriť v Safari", systemImage: "safari") }
                }
            }
            Divider()
            Button { showSettings = true } label: { Label("Nastavenia", systemImage: "gearshape") }
        } label: {
            ZStack {
                Image(systemName: "ellipsis.circle").font(.system(size: 20))
                if web.loading && store.s.selection != "api" { ProgressView().scaleEffect(0.6).offset(x: 12, y: 12) }
            }
            .frame(width: 36, height: 36)
        }
    }
}

// MARK: - prvé spustenie

struct Onboarding: View {
    @EnvironmentObject var store: Store
    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 18) {
                    Image("AboutIcon").resizable().frame(width: 96, height: 96).clipShape(RoundedRectangle(cornerRadius: 22))
                        .shadow(radius: 6, y: 3).padding(.top, 30)
                    Text("Vitaj v Agenti").font(.largeTitle.bold())
                    Text("Všetci AI agenti v jednej appke. Prepínaš ich hore jedným ťuknutím a každý si pamätá prihlásenie aj otvorený rozhovor.")
                        .multilineTextAlignment(.center).foregroundColor(.secondary)
                    VStack(alignment: .leading, spacing: 14) {
                        row("globe", "Cez web", "Stránka agenta – prihlásiš sa svojím účtom (predplatné alebo zadarmo).")
                        row("key.fill", "Cez API", "Vložíš API kľúč a pýtaš sa jedného alebo všetkých agentov naraz. Kľúč je v Kľúčenke.")
                        row("star.fill", "Obľúbené", "Pripni si prompty a vkladaj ich jedným ťuknutím.")
                        row("number", "Tokeny", "Pri API vidíš, koľko tokenov zaberie otázka a koľko ešte zostáva.")
                    }
                    .padding()
                    .background(Color(.secondarySystemBackground))
                    .clipShape(RoundedRectangle(cornerRadius: 16))
                    Text("Agentov a API kľúče nastavíš v ponuke ⋯ › Nastavenia.").font(.footnote).foregroundColor(.secondary)
                    Button { store.s.onboarded = true } label: { Text("Začať").font(.headline).frame(maxWidth: .infinity).padding(.vertical, 6) }
                        .buttonStyle(.borderedProminent)
                }
                .padding(24)
                .frame(maxWidth: 520)
                .frame(maxWidth: .infinity)
            }
        }
    }
    private func row(_ icon: String, _ title: String, _ text: String) -> some View {
        HStack(alignment: .top, spacing: 12) {
            Image(systemName: icon).foregroundColor(.agentiAccent).frame(width: 26)
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(.headline)
                Text(text).font(.subheadline).foregroundColor(.secondary)
            }
        }
    }
}


/// rozbaľovací zoznam agentov – vlastný (systémové menu zafarbí všetky ikony na oranžovo)
struct AgentDropdown: View {
    @EnvironmentObject var store: Store
    @EnvironmentObject var web: WebManager
    let close: () -> Void

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                ForEach(store.webAgents) { a in
                    row(selected: store.s.selection == a.id, title: a.name) { AgentIcon(agent: a, size: 24) } action: {
                        if store.s.selection == a.id { web.home(a) } else { store.s.selection = a.id }
                    }
                }
                if !store.apiAgents.isEmpty {
                    Divider().padding(.vertical, 2)
                    row(selected: store.s.selection == "api", title: store.apiAgents.count > 1 ? "API (všetci)" : "API · \(store.apiAgents[0].name)") { APIIcon(size: 24) } action: {
                        store.s.selection = "api"
                    }
                }
            }
            .padding(6)
        }
        .frame(width: 250)
        .frame(maxHeight: 420)
        .fixedSize(horizontal: false, vertical: true)
        .background(.regularMaterial)
        .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
        .shadow(color: .black.opacity(0.25), radius: 14, y: 6)
        .transition(.opacity.combined(with: .scale(scale: 0.96, anchor: .topLeading)))
    }

    private func row<I: View>(selected: Bool, title: String, @ViewBuilder icon: () -> I, action: @escaping () -> Void) -> some View {
        Button { action(); close() } label: {
            HStack(spacing: 12) {
                icon()
                Text(title).foregroundColor(.primary).lineLimit(1)
                Spacer(minLength: 0)
                if selected { Image(systemName: "checkmark").font(.subheadline.weight(.semibold)).foregroundColor(.agentiAccent) }
            }
            .padding(.horizontal, 10).padding(.vertical, 9)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}
