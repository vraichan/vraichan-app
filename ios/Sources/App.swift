import SafariServices
import UIKit
import WebKit

/// Journal, lu par l'essai automatique.
private func note(_ t: String) { fputs("VRAICHAN \(t)\n", stderr) }

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    var window: UIWindow?

    func application(_ application: UIApplication,
                     didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        window = UIWindow(frame: UIScreen.main.bounds)
        window?.rootViewController = PageController()
        window?.makeKeyAndVisible()
        // Appui long sur l'icône : appeler ou écrire sans ouvrir la page.
        application.shortcutItems = [
            UIApplicationShortcutItem(type: "https://wa.me/2250758866886", localizedTitle: "Écrire sur WhatsApp",
                                      localizedSubtitle: nil, icon: UIApplicationShortcutIcon(type: .message)),
            UIApplicationShortcutItem(type: "tel:+2252722498231", localizedTitle: "Appeler VRAICHAN",
                                      localizedSubtitle: nil, icon: UIApplicationShortcutIcon(systemImageName: "phone.fill"))
        ]
        return true
    }

    func application(_ application: UIApplication, performActionFor item: UIApplicationShortcutItem,
                     completionHandler: @escaping (Bool) -> Void) {
        guard let u = URL(string: item.type) else { return completionHandler(false) }
        application.open(u, options: [:], completionHandler: completionHandler)
    }
}

/// Affiche la page en ligne : chaque mise à jour publiée arrive chez tous les clients.
/// Sans réseau : la copie livrée dans l'appli.
final class PageController: UIViewController, WKNavigationDelegate, WKUIDelegate {
    private let page = URL(string: "https://vraichan.github.io/vraichan-app/")!
    private let vert = UIColor(red: 0x24 / 255, green: 0x47 / 255, blue: 0x1b / 255, alpha: 1)
    private var web: WKWebView!
    private var secours = false
    private var quitte: Date?
    private var attente: Timer?
    private let accueil = UIView()
    private let roue = UIActivityIndicatorView(style: .large)
    private let mot = UILabel()
    private let encore = UIButton(type: .system)

    override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = vert
        let reglages = WKWebViewConfiguration()
        reglages.applicationNameForUserAgent = "VRAICHAN-Appli iOS"
        reglages.allowsInlineMediaPlayback = true
        web = WKWebView(frame: .zero, configuration: reglages)
        web.navigationDelegate = self
        web.uiDelegate = self
        web.allowsBackForwardNavigationGestures = true
        web.isOpaque = false
        web.backgroundColor = UIColor(red: 0.945, green: 0.957, blue: 0.933, alpha: 1)
        web.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(web)
        let g = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            web.topAnchor.constraint(equalTo: g.topAnchor), web.bottomAnchor.constraint(equalTo: g.bottomAnchor),
            web.leadingAnchor.constraint(equalTo: g.leadingAnchor), web.trailingAnchor.constraint(equalTo: g.trailingAnchor)
        ])
        let tirer = UIRefreshControl()
        tirer.addTarget(self, action: #selector(actualiser(_:)), for: .valueChanged)
        web.scrollView.refreshControl = tirer
        preparerAccueil()
        let centre = NotificationCenter.default
        centre.addObserver(self, selector: #selector(pause), name: UIApplication.didEnterBackgroundNotification, object: nil)
        centre.addObserver(self, selector: #selector(retour), name: UIApplication.willEnterForegroundNotification, object: nil)
        charger()
    }

    /// Logo et roue pendant le chargement, pour ne jamais montrer un écran vide.
    private func preparerAccueil() {
        accueil.backgroundColor = web.backgroundColor
        accueil.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(accueil)
        let logo = UIImageView(image: UIImage(named: "Logo"))
        logo.layer.cornerRadius = 26
        logo.clipsToBounds = true
        roue.color = vert
        mot.textColor = vert
        mot.font = .preferredFont(forTextStyle: .body)
        mot.numberOfLines = 0
        mot.textAlignment = .center
        encore.setTitle("Réessayer", for: .normal)
        encore.titleLabel?.font = .preferredFont(forTextStyle: .headline)
        encore.tintColor = vert
        encore.addTarget(self, action: #selector(reessayer), for: .touchUpInside)
        let pile = UIStackView(arrangedSubviews: [logo, roue, mot, encore])
        pile.axis = .vertical
        pile.alignment = .center
        pile.spacing = 20
        pile.translatesAutoresizingMaskIntoConstraints = false
        accueil.addSubview(pile)
        NSLayoutConstraint.activate([
            accueil.topAnchor.constraint(equalTo: web.topAnchor), accueil.bottomAnchor.constraint(equalTo: web.bottomAnchor),
            accueil.leadingAnchor.constraint(equalTo: web.leadingAnchor), accueil.trailingAnchor.constraint(equalTo: web.trailingAnchor),
            pile.centerXAnchor.constraint(equalTo: accueil.centerXAnchor), pile.centerYAnchor.constraint(equalTo: accueil.centerYAnchor),
            pile.widthAnchor.constraint(lessThanOrEqualTo: accueil.widthAnchor, constant: -48),
            logo.widthAnchor.constraint(equalToConstant: 120), logo.heightAnchor.constraint(equalToConstant: 120)
        ])
        montrerAccueil()
    }

    private func montrerAccueil() {
        accueil.isHidden = false
        roue.startAnimating()
        mot.text = "Chargement des prix…"
        encore.isHidden = true
    }

    private func panne() {
        accueil.isHidden = false
        roue.stopAnimating()
        mot.text = "La page ne s'ouvre pas. Vérifiez votre connexion."
        encore.isHidden = false
    }

    @objc private func reessayer() { montrerAccueil(); charger() }

    private func charger() {
        note("chargement")
        secours = false
        web.load(URLRequest(url: page, timeoutInterval: 15))
        attente?.invalidate()
        attente = Timer.scheduledTimer(withTimeInterval: 15, repeats: false) { [weak self] _ in self?.copie() }
    }

    private func copie() {
        attente?.invalidate()
        if secours { return }
        guard let f = Bundle.main.url(forResource: "index", withExtension: "html", subdirectory: "assets")
        else { return panne() }
        secours = true
        note("copie sans reseau")
        web.loadFileURL(f, allowingReadAccessTo: f.deletingLastPathComponent())
    }

    @objc private func actualiser(_ c: UIRefreshControl) { charger(); c.endRefreshing() }
    @objc private func pause() { quitte = Date() }
    @objc private func retour() {
        if let q = quitte, Date().timeIntervalSince(q) > 1800 { charger() }
    }

    private func dansLAppli(_ u: URL) -> Bool {
        u.isFileURL || (u.host == page.host && [page.path, page.path + "/", page.path + "/index.html"].contains(u.path))
    }

    private func dehors(_ u: URL) {
        let web = u.scheme == "http" || u.scheme == "https"
        if web && u.host != "wa.me" && u.host != "pay.wave.com" {
            present(SFSafariViewController(url: u), animated: true)
        } else {
            UIApplication.shared.open(u)
        }
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let u = action.request.url, action.targetFrame?.isMainFrame ?? true,
              !dansLAppli(u), u.scheme != "about" else { return decisionHandler(.allow) }
        decisionHandler(.cancel)
        dehors(u)
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let u = action.request.url, action.targetFrame == nil, dansLAppli(u) { webView.load(action.request) }
        return nil
    }

    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) { attente?.invalidate() }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        note("page affichee \(webView.url?.absoluteString ?? "")")
        roue.stopAnimating()
        accueil.isHidden = true
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        if (error as NSError).code != NSURLErrorCancelled { accueil.isHidden = true }
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        note("page arretee")
        montrerAccueil()
        charger()
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        let e = error as NSError
        note("echec \(e.domain) \(e.code)")
        if e.code == NSURLErrorCancelled || e.domain == "WebKitErrorDomain" { return }
        if secours { panne() } else { copie() }
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let a = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() })
        present(a, animated: true)
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let a = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "Annuler", style: .cancel) { _ in completionHandler(false) })
        a.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(true) })
        present(a, animated: true)
    }
}
