import SwiftUI
import UIKit

// MARK: - Aktualizácie iPhone appky (inštalovanej cez Sideloadly / SideStore)
// Zostavenie na GitHube zverejní sidestore.json (zdroj pre SideStore / AltStore). Appka ho číta
// a pri novej verzii ponúkne aktualizáciu: SideStore ju nainštaluje sám, inak sa stiahne .ipa.

struct AppUpdate: Equatable { var version: String; var url: String; var notes: String }

enum Updater {
    static let sourceURL = "https://github.com/s6f8ws6nmf-wq/Agenti/releases/download/ios/sidestore.json"
    static var current: String { (Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String) ?? "0" }
    static var build: String { (Bundle.main.infoDictionary?["CFBundleVersion"] as? String) ?? "0" }

    static func newer(_ a: String, _ b: String) -> Bool {
        let pa = a.split(separator: ".").map { Int($0) ?? 0 }, pb = b.split(separator: ".").map { Int($0) ?? 0 }
        for i in 0..<max(pa.count, pb.count) {
            let x = i < pa.count ? pa[i] : 0, y = i < pb.count ? pb[i] : 0
            if x != y { return x > y }
        }
        return false
    }

    struct Source: Decodable {
        struct Ver: Decodable { var version: String; var downloadURL: String; var localizedDescription: String? }
        struct App: Decodable { var version: String?; var downloadURL: String?; var versionDescription: String?; var versions: [Ver]? }
        var apps: [App]
    }

    static func fetch() async -> AppUpdate? {
        guard let url = URL(string: sourceURL + "?t=\(Int(Date().timeIntervalSince1970))") else { return nil }
        var r = URLRequest(url: url)
        r.cachePolicy = .reloadIgnoringLocalCacheData
        r.timeoutInterval = 10
        guard let res = try? await URLSession.shared.data(for: r), (res.1 as? HTTPURLResponse)?.statusCode == 200,
              let s = try? JSONDecoder().decode(Source.self, from: res.0), let app = s.apps.first else { return nil }
        let v = app.versions?.first
        guard let version = v?.version ?? app.version, let dl = v?.downloadURL ?? app.downloadURL else { return nil }
        return AppUpdate(version: version, url: dl, notes: v?.localizedDescription ?? app.versionDescription ?? "")
    }

    static var hasSideStore: Bool {
        ["sidestore://", "altstore://"].contains { URL(string: $0).map { UIApplication.shared.canOpenURL($0) } ?? false }
    }

    static func download(_ u: AppUpdate) async -> URL? {
        guard let url = URL(string: u.url),
              let res = try? await URLSession.shared.download(from: url), (res.1 as? HTTPURLResponse)?.statusCode == 200 else { return nil }
        let dest = FileManager.default.temporaryDirectory.appendingPathComponent("Agenti-\(u.version).ipa")
        try? FileManager.default.removeItem(at: dest)
        do { try FileManager.default.moveItem(at: res.0, to: dest); return dest } catch { return nil }
    }

    static func install(_ u: AppUpdate, done: @escaping (Bool) -> Void) {
        open("install?url=", u.url, done: done)
    }

    static func addSource(done: @escaping (Bool) -> Void) {
        open("source?url=", sourceURL, done: done)
    }

    private static func open(_ path: String, _ target: String, done: @escaping (Bool) -> Void) {
        let enc = target.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? target
        guard let side = URL(string: "sidestore://\(path)\(enc)"), let alt = URL(string: "altstore://\(path)\(enc)") else { done(false); return }
        UIApplication.shared.open(side, options: [:]) { ok in
            if ok { done(true); return }
            UIApplication.shared.open(alt, options: [:]) { ok2 in done(ok2) }
        }
    }
}

extension Store {
    func checkForUpdate(force: Bool = false) async {
        if !force, let last = lastUpdateCheck, Date().timeIntervalSince(last) < 3600 { return }
        lastUpdateCheck = Date()
        guard let u = await Updater.fetch() else {
            if force { updateInfo = "Aktualizácie sa nepodarilo skontrolovať." }
            return
        }
        if Updater.newer(u.version, Updater.current) {
            appUpdate = u
            updateInfo = "Je dostupná nová verzia \(u.version)."
        } else {
            appUpdate = nil
            updateInfo = "Máš najnovšiu verziu (\(Updater.current))."
        }
    }
}

struct ShareItem: Identifiable { let id = UUID(); let url: URL }

struct ShareSheet: UIViewControllerRepresentable {
    let items: [Any]
    func makeUIViewController(context: Context) -> UIActivityViewController { UIActivityViewController(activityItems: items, applicationActivities: nil) }
    func updateUIViewController(_ vc: UIActivityViewController, context: Context) {}
}

/// pruh nad obsahom, keď je k dispozícii nová verzia
struct UpdateBanner: View {
    @EnvironmentObject var store: Store
    @State private var failed = false
    @State private var busy = false
    @State private var info = ""
    @State private var ipa: ShareItem?

    var body: some View {
        if let u = store.appUpdate, store.hiddenUpdate != u.version {
            HStack(spacing: 10) {
                Image(systemName: "arrow.down.circle.fill").font(.title3).foregroundColor(.agentiAccent)
                VStack(alignment: .leading, spacing: 1) {
                    Text("Nová verzia \(u.version)").font(.subheadline.bold())
                    Text(!info.isEmpty ? info : Updater.hasSideStore ? (failed ? "Otvor SideStore a aktualizuj Agenti tam." : "Nainštaluje sa cez SideStore.")
                         : "Stiahne sa .ipa – otvor ju v inštalátore alebo v Sideloadly na Macu.")
                        .font(.caption2).foregroundColor(.secondary).lineLimit(3)
                }
                Spacer(minLength: 4)
                if busy { ProgressView() }
                Button("Aktualizovať") {
                    if Updater.hasSideStore { Updater.install(u) { ok in failed = !ok } } else {
                        busy = true
                        Task {
                            if let f = await Updater.download(u) { ipa = ShareItem(url: f) } else { info = "Stiahnutie sa nepodarilo." }
                            busy = false
                        }
                    }
                }
                .font(.subheadline.bold())
                .buttonStyle(.borderedProminent)
                .disabled(busy)
                Button { store.hiddenUpdate = u.version } label: { Image(systemName: "xmark").font(.caption.bold()).foregroundColor(.secondary) }
                    .buttonStyle(.plain)
            }
            .padding(10)
            .background(Color(.secondarySystemBackground))
            .clipShape(RoundedRectangle(cornerRadius: 12))
            .sheet(item: $ipa) { item in ShareSheet(items: [item.url]) }
        }
    }
}

/// časť Nastavení
struct UpdateSection: View {
    @EnvironmentObject var store: Store
    @State private var checking = false
    @State private var info = ""

    var body: some View {
        Section {
            LabeledContent("Verzia", value: "\(Updater.current) (\(Updater.build))")
            Button {
                checking = true
                Task { await store.checkForUpdate(force: true); info = store.updateInfo; checking = false }
            } label: { HStack { Label("Skontrolovať aktualizácie", systemImage: "arrow.clockwise"); if checking { Spacer(); ProgressView() } } }
            if Updater.hasSideStore {
                Button { Updater.addSource { ok in if !ok { info = "SideStore sa nepodarilo otvoriť. Zdroj pridaj ručne: \(Updater.sourceURL)" } } } label: {
                    Label("Pridať zdroj do SideStore", systemImage: "plus.app")
                }
            }
            Button { UIPasteboard.general.string = Updater.sourceURL; info = "Adresa zdroja je skopírovaná." } label: {
                Label("Kopírovať adresu zdroja (SideStore / AltStore)", systemImage: "doc.on.doc")
            }
            if !info.isEmpty { Text(info).font(.footnote).foregroundColor(.secondary) }
        } header: { Text("Aktualizácie") } footer: {
            Text("Appka sama upozorní na novú verziu. So zdrojom v SideStore sa nové verzie inštalujú jedným ťuknutím; inak sa stiahne súbor .ipa.")
        }
    }
}
