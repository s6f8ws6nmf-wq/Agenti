import SwiftUI
import WebKit
import SafariServices

// MARK: - Webové verzie agentov
// Každý agent má vlastnú stránku (WKWebView). Pri prepínaní sa stránky nenačítavajú nanovo –
// v pamäti ostane naraz najviac 10 agentov (najdlhšie nepoužitý sa zahodí, prihlásenie ostáva).

@MainActor
final class WebManager: NSObject, ObservableObject, WKNavigationDelegate, WKUIDelegate {
    @Published var activeID: String?
    @Published var canBack = false
    @Published var canForward = false
    @Published var loading = false
    @Published var title = ""
    @Published var host = ""
    @Published var popup: PopupPage?
    @Published var external: URL?
    @Published var errorText = ""

    private var views: [String: WKWebView] = [:]
    private var lastUsed: [String: Date] = [:]
    private var observers: [String: [NSKeyValueObservation]] = [:]
    let container = FillView()
    weak var store: Store?
    private let maxViews = 10

    struct PopupPage: Identifiable { let id = UUID(); let view: WKWebView }

    private static let pool = WKProcessPool()

    private func makeConfig() -> WKWebViewConfiguration {
        let c = WKWebViewConfiguration()
        c.websiteDataStore = .default()
        c.processPool = Self.pool
        c.allowsInlineMediaPlayback = true
        c.mediaTypesRequiringUserActionForPlayback = []
        c.preferences.javaScriptCanOpenWindowsAutomatically = true
        // Google a ďalší pri prihlásení odmietajú „vložené prehliadače“ – stránka sa predstaví ako Safari
        let ucc = WKUserContentController()
        ucc.addUserScript(WKUserScript(source: Self.scaleScript(store?.s.inputScale ?? 1.3), injectionTime: .atDocumentEnd, forMainFrameOnly: true))
        c.userContentController = ucc
        c.applicationNameForUserAgent = "Version/18.0 Mobile/15E148 Safari/604.1"
        return c
    }

    /// Zväčší pole na písanie spolu s tlačidlami okolo (CSS zoom na nadradený blok poľa). Hľadá sa viditeľné
    /// textové pole; blok sa vyberie ako najbližší <fieldset>/<form>, inak pár úrovní nad poľom.
    static func scaleScript(_ scale: Double) -> String {
        """
        (function () {
          window.__agentiScale = \(scale);
          if (window.__agentiScaleInstalled) { window.__agentiApply && window.__agentiApply(); return; }
          window.__agentiScaleInstalled = true;
          const box = (el) => el.closest('fieldset, form') || el.parentElement?.parentElement?.parentElement || el.parentElement;
          window.__agentiApply = () => {
            const s = window.__agentiScale || 1;
            const tb = [...document.querySelectorAll('textarea, [contenteditable="true"], [role="textbox"]')]
              .filter((e) => { const r = e.getBoundingClientRect(); return r.width > 80 && r.height > 14; });
            for (const e of tb) {
              const b = box(e);
              if (!b || b === document.body) continue;
              if (b.dataset.agentiScale === String(s)) continue;
              b.style.zoom = s === 1 ? '' : String(s);
              b.dataset.agentiScale = String(s);
            }
          };
          new MutationObserver(() => window.__agentiApply()).observe(document.documentElement, { childList: true, subtree: true });
          window.__agentiApply();
        })();
        """
    }

    /// nové zväčšenie použije na všetky otvorené stránky
    func applyInputScale(_ scale: Double) {
        let js = "window.__agentiScale = \(scale); document.querySelectorAll('[data-agenti-scale]').forEach(e => { e.style.zoom = ''; delete e.dataset.agentiScale; }); window.__agentiApply && window.__agentiApply();"
        for v in views.values { v.evaluateJavaScript(js, completionHandler: nil) }
    }

    func view(for agent: AgentDef) -> WKWebView {
        if let v = views[agent.id] { return v }
        let v = WKWebView(frame: container.bounds, configuration: makeConfig())
        v.navigationDelegate = self
        v.uiDelegate = self
        v.allowsBackForwardNavigationGestures = true
        v.isOpaque = false
        v.backgroundColor = .systemBackground
        v.scrollView.keyboardDismissMode = .interactive
        v.translatesAutoresizingMaskIntoConstraints = true
        v.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        let refresh = UIRefreshControl()
        refresh.addAction(UIAction { [weak v] _ in v?.reload(); refresh.endRefreshing() }, for: .valueChanged)
        v.scrollView.refreshControl = refresh
        views[agent.id] = v
        let id = agent.id
        observers[id] = [
            v.observe(\.url, options: [.new]) { [weak self] wv, _ in Task { @MainActor in self?.changed(id, wv) } },
            v.observe(\.title, options: [.new]) { [weak self] wv, _ in Task { @MainActor in self?.changed(id, wv) } },
            v.observe(\.canGoBack, options: [.new]) { [weak self] wv, _ in Task { @MainActor in self?.changed(id, wv) } },
            v.observe(\.isLoading, options: [.new]) { [weak self] wv, _ in Task { @MainActor in self?.changed(id, wv) } },
        ]
        if let d = loadState(id) { v.interactionState = d }          // obnoví posledný rozhovor (stránku aj históriu)
        if v.url == nil, let u = URL(string: agent.web) { v.load(URLRequest(url: u)) }
        trim()
        return v
    }

    /// zobrazí stránku agenta
    func show(_ agent: AgentDef) {
        let v = view(for: agent)
        activeID = agent.id
        lastUsed[agent.id] = Date()
        for sub in container.subviews where sub !== v { sub.removeFromSuperview() }
        if v.superview !== container {
            v.frame = container.bounds
            container.addSubview(v)
        }
        errorText = ""
        changed(agent.id, v)
    }

    private func trim() {
        guard views.count > maxViews else { return }
        let old = views.keys.filter { $0 != activeID }.sorted { (lastUsed[$0] ?? .distantPast) < (lastUsed[$1] ?? .distantPast) }
        for id in old.prefix(views.count - maxViews) { discard(id) }
    }

    // MARK: uloženie rozhovorov (prežije zahodenie stránky aj reštart aplikácie)

    private func stateURL(_ id: String) -> URL? {
        guard let base = try? FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true) else { return nil }
        let dir = base.appendingPathComponent("web-state", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir.appendingPathComponent(id.replacingOccurrences(of: "/", with: "_") + ".bin")
    }

    private func loadState(_ id: String) -> Data? { stateURL(id).flatMap { try? Data(contentsOf: $0) } }

    func saveState(_ id: String) {
        guard let v = views[id], v.url != nil, let d = v.interactionState as? Data, let u = stateURL(id) else { return }
        try? d.write(to: u, options: .atomic)
    }

    /// uloží stav všetkých otvorených stránok (pri odchode do pozadia)
    func saveAll() { for id in views.keys { saveState(id) } }

    func discard(_ id: String) {
        saveState(id)
        views[id]?.removeFromSuperview()
        views[id] = nil
        observers[id] = nil
        lastUsed[id] = nil
        if activeID == id { activeID = nil }
    }

    /// zahodí stránky agentov, ktorí už nie sú na webe
    func prune(keep ids: Set<String>) {
        for id in views.keys where !ids.contains(id) { discard(id) }
    }

    private func changed(_ id: String, _ v: WKWebView) {
        if let url = v.url?.absoluteString, !url.isEmpty { store?.remember(agent: id, url: url, title: v.title ?? "") }
        if !v.isLoading { saveState(id) }
        guard id == activeID else { return }
        canBack = v.canGoBack
        canForward = v.canGoForward
        loading = v.isLoading
        title = v.title ?? ""
        host = v.url?.host ?? ""
    }

    var active: WKWebView? { activeID.flatMap { views[$0] } }

    func back() { active?.goBack() }
    func forward() { active?.goForward() }
    func reload() { active?.reload() }
    func home(_ agent: AgentDef) { if let u = URL(string: agent.web) { view(for: agent).load(URLRequest(url: u)) } }

    func open(_ agent: AgentDef, url: String) {
        guard let u = URL(string: url) else { return }
        let v = view(for: agent)
        if v.url?.absoluteString != url { v.load(URLRequest(url: u)) }
    }

    /// vloží text do poľa na písanie na stránke agenta (ako keby si ho napísal)
    func insert(_ text: String) async -> Bool {
        guard let v = active else { return false }
        let body = """
        ((TEXT) => {
          const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 40 && r.height > 10 && getComputedStyle(e).visibility !== "hidden"; };
          const cands = [...document.querySelectorAll('textarea, [contenteditable="true"], [contenteditable=""], [role="textbox"]')].filter((e) => !e.disabled && !e.readOnly && vis(e));
          if (!cands.length) return false;
          const pick = cands.find((e) => e === document.activeElement) || cands.sort((a, b) => b.getBoundingClientRect().bottom - a.getBoundingClientRect().bottom)[0];
          pick.focus();
          if (pick.isContentEditable) { const s = getSelection(); s.selectAllChildren(pick); s.collapseToEnd(); }
          else pick.setSelectionRange(pick.value.length, pick.value.length);
          if (document.execCommand("insertText", false, TEXT)) return true;
          if (pick.isContentEditable) pick.textContent += TEXT; else pick.value += TEXT;
          pick.dispatchEvent(new InputEvent("input", { bubbles: true, data: TEXT, inputType: "insertText" }));
          return true;
        })
        """
        let data = (try? JSONSerialization.data(withJSONObject: [text])).flatMap { String(data: $0, encoding: .utf8) } ?? "[\"\"]"
        let script = body + "(\(data)[0])"
        for _ in 0..<10 {
            if let ok = try? await v.evaluateJavaScript(script) as? Bool, ok { return true }
            try? await Task.sleep(nanoseconds: 500_000_000)
        }
        return false
    }

    // MARK: pravidlá navigácie

    private func allowedHosts() -> [String] {
        var hosts = Agents.signIn
        for a in store?.all ?? [] where a.canWeb {
            let d = Agents.siteDomain(a.webHost)
            hosts.append(d)
            hosts += Agents.aliases[d] ?? []
        }
        return hosts + ["claude.ai", "chatgpt.com", "grok.com", "gemini.google.com"]
    }

    private func isInApp(_ url: URL) -> Bool {
        guard let scheme = url.scheme?.lowercased() else { return true }
        if ["about", "blob", "data"].contains(scheme) { return true }
        guard scheme == "https" else { return false }
        let h = (url.host ?? "").lowercased()
        if h.range(of: #"(^|\.)google\.[a-z]{2,3}(\.[a-z]{2})?$"#, options: .regularExpression) != nil { return true }
        if ["googleusercontent.com", "gstatic.com", "googleapis.com", "youtube.com", "cloudflare.com", "hcaptcha.com", "recaptcha.net",
            "microsoft.com", "live.com", "apple.com", "icloud.com",
            "facebook.com", "facebook.net", "fb.com", "fb.me", "metastatic.net", "cdninstagram.com", "whatsapp.com", "whatsapp.net", "fbcdn.net", "fbsbx.com", "meta.com", "meta.ai", "instagram.com", "messenger.com"].contains(where: { Agents.hostMatches(h, $0) }) { return true }
        return allowedHosts().contains { Agents.hostMatches(h, $0) }
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { decisionHandler(.allow); return }
        // vnorené rámce (prihlásenie, overenie) nechaj tak
        if action.targetFrame != nil, action.targetFrame?.isMainFrame == false { decisionHandler(.allow); return }
        if isInApp(url) { decisionHandler(.allow); return }
        decisionHandler(.cancel)
        openOutside(url)
    }

    /// odkaz mimo aplikácie: web otvorí Safari; vlastné schémy (fb://, intent: …) sa ignorujú,
    /// aby stránka (napr. Meta AI) nevyhodila používateľa do natívnej aplikácie
    private func openOutside(_ url: URL) {
        let sc = url.scheme?.lowercased() ?? ""
        if ["http", "https", "mailto", "tel", "sms"].contains(sc) { UIApplication.shared.open(url) }
    }

    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        decisionHandler(response.canShowMIMEType ? .allow : .download)
    }

    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) {
        download.delegate = DownloadCenter.shared
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = DownloadCenter.shared
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        let e = error as NSError
        guard e.code != NSURLErrorCancelled, webView === active else { return }
        errorText = "Stránku sa nepodarilo načítať (\(e.localizedDescription))."
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        if webView === active { errorText = "" }
        if let id = views.first(where: { $0.value === webView })?.key { saveState(id) }
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { webView.reload() }

    // okno otvorené stránkou (prihlásenie cez Google/Apple, odkazy s target=_blank)
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction,
                 windowFeatures: WKWindowFeatures) -> WKWebView? {
        guard let url = action.request.url else { return nil }
        if !isInApp(url) {
            openOutside(url)
            return nil
        }
        // odkaz na rovnaký web agenta → otvorí sa v tej istej stránke
        if let a = activeID.flatMap({ store?.agent($0) }), Agents.hostMatches((url.host ?? "").lowercased(), Agents.siteDomain(a.webHost)),
           windowFeatures.width == nil {
            webView.load(action.request)
            return nil
        }
        let v = WKWebView(frame: .zero, configuration: configuration)
        v.navigationDelegate = self
        v.uiDelegate = self
        popup = PopupPage(view: v)
        return v
    }

    func webViewDidClose(_ webView: WKWebView) {
        if popup?.view === webView { popup = nil }
    }

    // dialógy stránky (alert, confirm, prompt)
    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        present(UIAlertController(title: nil, message: message, preferredStyle: .alert), actions: [("OK", .default, completionHandler)])
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        present(UIAlertController(title: nil, message: message, preferredStyle: .alert),
                actions: [("Zrušiť", .cancel, { completionHandler(false) }), ("OK", .default, { completionHandler(true) })])
    }

    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
        let a = UIAlertController(title: nil, message: prompt, preferredStyle: .alert)
        a.addTextField { $0.text = defaultText }
        a.addAction(UIAlertAction(title: "Zrušiť", style: .cancel) { _ in completionHandler(nil) })
        a.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(a.textFields?.first?.text) })
        Self.topController()?.present(a, animated: true)
    }

    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo,
                 type: WKMediaCaptureType, decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        decisionHandler(.prompt)
    }

    private func present(_ a: UIAlertController, actions: [(String, UIAlertAction.Style, () -> Void)]) {
        for (t, s, f) in actions { a.addAction(UIAlertAction(title: t, style: s) { _ in f() }) }
        if let top = Self.topController() { top.present(a, animated: true) } else { actions.last?.2() }
    }

    static func topController() -> UIViewController? {
        let scene = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first { $0.activationState == .foregroundActive }
            ?? UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first
        var top = scene?.windows.first { $0.isKeyWindow }?.rootViewController ?? scene?.windows.first?.rootViewController
        while let p = top?.presentedViewController { top = p }
        return top
    }

    /// odhlásenie zo všetkých agentov
    func clearData() async {
        let store = WKWebsiteDataStore.default()
        let types = WKWebsiteDataStore.allWebsiteDataTypes()
        await store.removeData(ofTypes: types, modifiedSince: .distantPast)
        for id in Array(views.keys) { discard(id) }
    }
}

// MARK: - SwiftUI obaly

/// kontajner, v ktorom stránka vždy vyplní celú plochu (aj po otočení či zmene okrajov)
final class FillView: UIView {
    override func layoutSubviews() {
        super.layoutSubviews()
        for v in subviews where v.frame != bounds { v.frame = bounds }
    }
}

struct WebContainer: UIViewRepresentable {
    let manager: WebManager
    func makeUIView(context: Context) -> UIView {
        manager.container.backgroundColor = .systemBackground
        return manager.container
    }
    func updateUIView(_ uiView: UIView, context: Context) {}
}

struct PopupWebView: UIViewRepresentable {
    let view: WKWebView
    func makeUIView(context: Context) -> WKWebView { view }
    func updateUIView(_ uiView: WKWebView, context: Context) {}
}

struct SafariView: UIViewControllerRepresentable {
    let url: URL
    func makeUIViewController(context: Context) -> SFSafariViewController { SFSafariViewController(url: url) }
    func updateUIViewController(_ vc: SFSafariViewController, context: Context) {}
}

extension URL: Identifiable { public var id: String { absoluteString } }
