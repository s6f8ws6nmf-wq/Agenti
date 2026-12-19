import SwiftUI
import WebKit

// MARK: - Sťahovanie súborov zo stránok agentov (obrázky, dokumenty…)
// Súbory sa ukladajú do priečinka appky (viditeľný aj v appke Súbory) a ostávajú v zozname Sťahovanie.

struct DownloadItem: Identifiable, Codable, Hashable {
    var id = UUID()
    var name: String
    var file: String          // názov súboru v priečinku Stiahnute
    var date = Date()
    var size: Int64 = 0
}

struct ActiveDownload: Identifiable {
    let id = UUID()
    var name: String
    var progress: Double      // 0…1, -1 = neznáme
}

final class DownloadCenter: NSObject, ObservableObject, WKDownloadDelegate {
    static let shared = DownloadCenter()

    @Published var items: [DownloadItem] = []
    @Published var active: [ActiveDownload] = []
    @Published var lastDone: DownloadItem?     // na krátke oznámenie „Stiahnuté“

    private var targets: [ObjectIdentifier: URL] = [:]
    private var activeIDs: [ObjectIdentifier: UUID] = [:]
    private var observers: [ObjectIdentifier: NSKeyValueObservation] = [:]
    private let key = "agenti.downloads"

    static var folder: URL {
        let d = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0].appendingPathComponent("Stiahnute", isDirectory: true)
        try? FileManager.default.createDirectory(at: d, withIntermediateDirectories: true)
        return d
    }

    override init() {
        super.init()
        if let d = UserDefaults.standard.data(forKey: key), let v = try? JSONDecoder().decode([DownloadItem].self, from: d) {
            items = v.filter { FileManager.default.fileExists(atPath: Self.folder.appendingPathComponent($0.file).path) }
        }
    }

    func url(_ i: DownloadItem) -> URL { Self.folder.appendingPathComponent(i.file) }

    private func save() {
        if let d = try? JSONEncoder().encode(items) { UserDefaults.standard.set(d, forKey: key) }
    }

    func remove(_ i: DownloadItem) {
        try? FileManager.default.removeItem(at: url(i))
        items.removeAll { $0.id == i.id }
        save()
    }

    func removeAll() {
        for i in items { try? FileManager.default.removeItem(at: url(i)) }
        items = []
        save()
    }

    // MARK: WKDownloadDelegate

    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
        var name = suggestedFilename.isEmpty ? "subor" : suggestedFilename.replacingOccurrences(of: "/", with: "-")
        // rovnaký názov → pridá sa číslo
        let base = (name as NSString).deletingPathExtension, ext = (name as NSString).pathExtension
        var n = 1
        while FileManager.default.fileExists(atPath: Self.folder.appendingPathComponent(name).path) {
            n += 1
            name = ext.isEmpty ? "\(base) \(n)" : "\(base) \(n).\(ext)"
        }
        let url = Self.folder.appendingPathComponent(name)
        let id = ObjectIdentifier(download)
        targets[id] = url
        let a = ActiveDownload(name: name, progress: response.expectedContentLength > 0 ? 0 : -1)
        activeIDs[id] = a.id
        observers[id] = download.progress.observe(\.fractionCompleted) { [weak self] p, _ in
            DispatchQueue.main.async {
                guard let self, let aid = self.activeIDs[id], let i = self.active.firstIndex(where: { $0.id == aid }) else { return }
                self.active[i].progress = p.totalUnitCount > 0 ? p.fractionCompleted : -1
            }
        }
        DispatchQueue.main.async { self.active.append(a) }
        completionHandler(url)
    }

    private func finish(_ download: WKDownload, ok: Bool) {
        let id = ObjectIdentifier(download)
        observers[id] = nil
        let url = targets.removeValue(forKey: id)
        let aid = activeIDs.removeValue(forKey: id)
        DispatchQueue.main.async {
            self.active.removeAll { $0.id == aid }
            guard ok, let url else { return }
            let size = (try? FileManager.default.attributesOfItem(atPath: url.path)[.size] as? Int64) ?? 0
            let item = DownloadItem(name: url.lastPathComponent, file: url.lastPathComponent, size: size)
            self.items.insert(item, at: 0)
            self.save()
            self.lastDone = item
        }
    }

    func downloadDidFinish(_ download: WKDownload) { finish(download, ok: true) }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        if let u = targets[ObjectIdentifier(download)] { try? FileManager.default.removeItem(at: u) }
        finish(download, ok: false)
    }
}

// MARK: - stránka Sťahovanie

struct DownloadsView: View {
    @ObservedObject var center = DownloadCenter.shared
    @State private var share: ShareItem?
    @State private var confirm = false

    var body: some View {
        List {
            if center.active.isEmpty && center.items.isEmpty {
                Text("Zatiaľ nič nie je stiahnuté. Súbory, ktoré stiahneš zo stránok agentov (obrázky, dokumenty), sa zobrazia tu.")
                    .foregroundColor(.secondary).font(.subheadline)
            }
            if !center.active.isEmpty {
                Section("Sťahuje sa") {
                    ForEach(center.active) { a in
                        VStack(alignment: .leading, spacing: 6) {
                            Text(a.name).lineLimit(1)
                            if a.progress >= 0 { ProgressView(value: a.progress) } else { ProgressView().progressViewStyle(.linear) }
                        }
                    }
                }
            }
            if !center.items.isEmpty {
                Section("Stiahnuté") {
                    ForEach(center.items) { i in
                        Button { share = ShareItem(url: center.url(i)) } label: {
                            HStack(spacing: 12) {
                                Image(systemName: icon(i.name)).font(.title3).foregroundColor(.agentiAccent).frame(width: 28)
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(i.name).lineLimit(1).foregroundColor(.primary)
                                    Text("\(ByteCountFormatter.string(fromByteCount: i.size, countStyle: .file)) · \(i.date.formatted(date: .abbreviated, time: .shortened))")
                                        .font(.caption).foregroundColor(.secondary)
                                }
                                Spacer()
                                Image(systemName: "square.and.arrow.up").foregroundColor(.secondary)
                            }
                        }
                        .swipeActions { Button(role: .destructive) { center.remove(i) } label: { Label("Vymazať", systemImage: "trash") } }
                    }
                }
                Section { Button("Vymazať všetky stiahnuté súbory…", role: .destructive) { confirm = true } }
            }
        }
        .navigationTitle("Sťahovanie")
        .navigationBarTitleDisplayMode(.inline)
        .sheet(item: $share) { ShareSheet(items: [$0.url]) }
        .confirmationDialog("Vymazať všetky stiahnuté súbory?", isPresented: $confirm, titleVisibility: .visible) {
            Button("Vymazať", role: .destructive) { center.removeAll() }
        }
    }

    private func icon(_ name: String) -> String {
        switch (name as NSString).pathExtension.lowercased() {
        case "png", "jpg", "jpeg", "gif", "webp", "heic": return "photo"
        case "pdf": return "doc.richtext"
        case "zip": return "doc.zipper"
        case "mp3", "wav", "m4a": return "waveform"
        case "mp4", "mov": return "film"
        default: return "doc"
        }
    }
}

/// krátke oznámenie po dokončení sťahovania
struct DownloadToast: View {
    @ObservedObject var center = DownloadCenter.shared
    @State private var share: ShareItem?

    var body: some View {
        Group {
            if let d = center.lastDone {
                HStack(spacing: 10) {
                    Image(systemName: "checkmark.circle.fill").foregroundColor(.green)
                    VStack(alignment: .leading, spacing: 0) {
                        Text("Stiahnuté").font(.caption).foregroundColor(.secondary)
                        Text(d.name).font(.subheadline).lineLimit(1)
                    }
                    Spacer()
                    Button("Otvoriť") { share = ShareItem(url: center.url(d)) }.font(.subheadline.bold())
                    Button { center.lastDone = nil } label: { Image(systemName: "xmark").font(.caption.bold()) }.buttonStyle(.plain).foregroundColor(.secondary)
                }
                .padding(12)
                .background(.regularMaterial)
                .clipShape(RoundedRectangle(cornerRadius: 14))
                .shadow(radius: 8, y: 3)
                .padding(.horizontal, 12)
                .transition(.move(edge: .bottom).combined(with: .opacity))
                .task(id: d.id) {
                    try? await Task.sleep(nanoseconds: 6_000_000_000)
                    if center.lastDone?.id == d.id { center.lastDone = nil }
                }
            }
        }
        .animation(.default, value: center.lastDone?.id)
        .sheet(item: $share) { ShareSheet(items: [$0.url]) }
    }
}
