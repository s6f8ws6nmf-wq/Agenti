import SwiftUI

// MARK: - Prehľad útraty
// Ukladajú sa len počty tokenov; cena sa počíta pri zobrazení, takže po doplnení ceny modelu sa prepočíta aj história.

struct UsageEntry: Codable, Hashable {
    var t: Date
    var a: String      // agent
    var m: String      // model
    var i: Int         // vstup
    var cr: Int        // čítanie z vyrovnávacej pamäte
    var cw: Int        // zápis do vyrovnávacej pamäte
    var o: Int         // výstup
}

/// cena v USD za 1 milión tokenov
struct ModelPrice: Codable, Hashable {
    var input: Double
    var output: Double
    var cacheRead: Double?
}

enum Pricing {
    private static let claude: [(String, ModelPrice)] = [
        (#"^claude-(fable|mythos)-5-2"#, ModelPrice(input: 8, output: 40, cacheRead: 0.2)),
        (#"^claude-(fable|mythos)-5-1"#, ModelPrice(input: 10, output: 50, cacheRead: 0.25)),
        (#"^claude-(fable|mythos)-5(?!-)"#, ModelPrice(input: 10, output: 50, cacheRead: 1)),
        (#"^claude-opus-5-5"#, ModelPrice(input: 4, output: 20, cacheRead: 0.2)),
        (#"^claude-opus-5(?!-)"#, ModelPrice(input: 5, output: 25, cacheRead: 0.5)),
        (#"^claude-opus-4-[5-8]"#, ModelPrice(input: 5, output: 25, cacheRead: 0.5)),
        (#"^claude-sonnet-5-5"#, ModelPrice(input: 2, output: 10, cacheRead: 0.1)),
        (#"^claude-sonnet-5(?!-)"#, ModelPrice(input: 2, output: 10, cacheRead: 0.2)),
        (#"^claude-sonnet-4"#, ModelPrice(input: 3, output: 15, cacheRead: 0.3)),
        (#"^claude-haiku-5-5"#, ModelPrice(input: 0.1, output: 0.5, cacheRead: 0.01)),
        (#"^claude-haiku-4-5"#, ModelPrice(input: 1, output: 5, cacheRead: 0.1)),
    ]

    static func price(agent: String, model: String, custom: [String: ModelPrice]) -> (ModelPrice, builtin: Bool)? {
        if let c = custom[model] { return (c, false) }
        if agent == "claude", let hit = claude.first(where: { model.range(of: $0.0, options: .regularExpression) != nil }) { return (hit.1, true) }
        return nil
    }

    static func cost(_ e: UsageEntry, custom: [String: ModelPrice]) -> Double? {
        guard let (p, builtin) = price(agent: e.a, model: e.m, custom: custom) else { return nil }
        let cacheRead = p.cacheRead ?? p.input
        let cacheWrite = builtin ? p.input * 1.25 : p.input     // zápis do pamäte Claude stojí 1,25× vstup
        return (Double(e.i) * p.input + Double(e.cr) * cacheRead + Double(e.cw) * cacheWrite + Double(e.o) * p.output) / 1_000_000
    }
}

func money(_ v: Double) -> String {
    let f = NumberFormatter()
    f.locale = Locale(identifier: "sk_SK")
    f.minimumFractionDigits = v < 10 ? 2 : 0
    f.maximumFractionDigits = v < 10 ? 3 : 0
    return (f.string(from: NSNumber(value: v)) ?? String(format: "%.2f", v)) + " $"
}

extension Store {
    func recordUsage(agent: String, model: String, _ u: Usage) {
        guard !u.isEmpty else { return }
        usage.append(UsageEntry(t: Date(), a: agent, m: model, i: u.input, cr: u.cacheRead, cw: u.cacheWrite, o: u.output))
        let cutoff = Date().addingTimeInterval(-400 * 86400)
        usage.removeAll { $0.t < cutoff }
        saveUsage()
    }

    func monthCost(_ month: Date = Date()) -> Double {
        let cal = Calendar.current
        return usage.filter { cal.isDate($0.t, equalTo: month, toGranularity: .month) }
            .reduce(0) { $0 + (Pricing.cost($1, custom: s.prices) ?? 0) }
    }
}

// MARK: - stránka Tokeny a útrata

struct UsageView: View {
    @EnvironmentObject var store: Store
    @State private var month = Date()
    @State private var priceFor: String?
    @State private var pIn = ""
    @State private var pOut = ""
    @State private var budget = ""
    @State private var confirmClear = false

    private var months: [Date] {
        let cal = Calendar.current
        var set = Set(store.usage.map { cal.date(from: cal.dateComponents([.year, .month], from: $0.t))! })
        set.insert(cal.date(from: cal.dateComponents([.year, .month], from: Date()))!)
        return set.sorted(by: >)
    }

    private var entries: [UsageEntry] {
        store.usage.filter { Calendar.current.isDate($0.t, equalTo: month, toGranularity: .month) }
    }

    private struct Row: Identifiable { let id: String; let agent: String; let model: String; var i = 0, cr = 0, cw = 0, o = 0, n = 0; var cost: Double? = 0 }

    private var rows: [Row] {
        var d: [String: Row] = [:]
        for e in entries {
            var r = d[e.m] ?? Row(id: e.m, agent: e.a, model: e.m)
            r.i += e.i; r.cr += e.cr; r.cw += e.cw; r.o += e.o; r.n += 1
            if let c = Pricing.cost(e, custom: store.s.prices) { r.cost = (r.cost ?? 0) + c } else { r.cost = nil }
            d[e.m] = r
        }
        return d.values.sorted { ($0.cost ?? -1) > ($1.cost ?? -1) }
    }

    var body: some View {
        let total = entries.reduce(0.0) { $0 + (Pricing.cost($1, custom: store.s.prices) ?? 0) }
        let limit = store.s.budget ?? 0
        List {
            Section {
                VStack(alignment: .leading, spacing: 4) {
                    Text(money(total)).font(.system(size: 36, weight: .semibold, design: .rounded)).monospacedDigit()
                        .foregroundColor(limit > 0 && total >= limit ? .red : .primary)
                    Text("\(month.formatted(.dateTime.month(.wide).year())) · \(entries.count) odpovedí").font(.subheadline).foregroundColor(.secondary)
                    if limit > 0 {
                        ProgressView(value: min(1, total / limit)).tint(total >= limit ? .red : total >= limit * 0.8 ? .orange : .green)
                        Text("Mesačný limit \(money(limit))").font(.caption).foregroundColor(.secondary)
                    }
                }
                .padding(.vertical, 4)
                if months.count > 1 {
                    Picker("Mesiac", selection: $month) {
                        ForEach(months, id: \.self) { Text($0.formatted(.dateTime.month(.wide).year())).tag($0) }
                    }
                }
                HStack {
                    Text("Mesačný limit (USD)")
                    Spacer()
                    TextField("bez limitu", text: $budget).keyboardType(.decimalPad).multilineTextAlignment(.trailing).frame(width: 110)
                        .onChange(of: budget) { v in store.s.budget = Double(v.replacingOccurrences(of: ",", with: ".")).flatMap { $0 > 0 ? $0 : nil } }
                }
            }

            Section("Podľa modelu") {
                if rows.isEmpty { Text("V tomto mesiaci zatiaľ žiadne odpovede cez API.").foregroundColor(.secondary).font(.subheadline) }
                ForEach(rows) { r in
                    VStack(alignment: .leading, spacing: 4) {
                        HStack {
                            if let a = store.agent(r.agent) { AgentIcon(agent: a, size: 20) }
                            Text(r.model).lineLimit(1)
                            Spacer()
                            if let c = r.cost { Text(money(c)).bold().monospacedDigit() } else { Text("cena neznáma").font(.caption).foregroundColor(.orange) }
                        }
                        Text("vstup \(fmtFull(r.i + r.cr + r.cw)) · výstup \(fmtFull(r.o)) · \(r.n)× odpoveď")
                            .font(.caption).foregroundColor(.secondary)
                        HStack(spacing: 16) {
                            Button(store.s.prices[r.model] != nil ? "Upraviť cenu" : "Zadať cenu") {
                                let p = store.s.prices[r.model]
                                pIn = p.map { String($0.input) } ?? ""
                                pOut = p.map { String($0.output) } ?? ""
                                priceFor = r.model
                            }
                            if store.s.prices[r.model] != nil { Button("Zrušiť vlastnú cenu") { store.s.prices[r.model] = nil } }
                        }
                        .font(.caption)
                        .buttonStyle(.borderless)
                    }
                    .padding(.vertical, 2)
                }
            }

            Section {
                Button("Vymazať prehľad…", role: .destructive) { confirmClear = true }
            } footer: {
                Text("Odhad podľa cenníka z počtu tokenov, ktoré vrátilo API. Presnú sumu vidíš vo fakturácii poskytovateľa – tam si nastav aj pevný limit. Ceny Claude sú zabudované; pri ostatných modeloch zadaj cenu za 1 milión tokenov. Claude si históriu rozhovoru ukladá do vyrovnávacej pamäte, takže ďalšie správy sú lacnejšie.")
            }
        }
        .navigationTitle("Útrata")
        .navigationBarTitleDisplayMode(.inline)
        .onAppear { if let b = store.s.budget { budget = String(b) } }
        .alert("Cena za 1 milión tokenov (USD)", isPresented: Binding(get: { priceFor != nil }, set: { if !$0 { priceFor = nil } })) {
            TextField("Vstup", text: $pIn).keyboardType(.decimalPad)
            TextField("Výstup", text: $pOut).keyboardType(.decimalPad)
            Button("Zrušiť", role: .cancel) {}
            Button("Uložiť") {
                if let m = priceFor, let i = Double(pIn.replacingOccurrences(of: ",", with: ".")), let o = Double(pOut.replacingOccurrences(of: ",", with: ".")) {
                    store.s.prices[m] = ModelPrice(input: i, output: o, cacheRead: nil)
                }
            }
        } message: { Text(priceFor ?? "") }
        .confirmationDialog("Vymazať celý prehľad útraty?", isPresented: $confirmClear, titleVisibility: .visible) {
            Button("Vymazať", role: .destructive) { store.usage = []; store.saveUsage() }
        }
    }
}
