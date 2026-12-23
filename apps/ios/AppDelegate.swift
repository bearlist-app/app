import UIKit
import WebKit

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    var window: UIWindow?
    func application(_ application: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        let window = UIWindow(frame: UIScreen.main.bounds)
        window.rootViewController = ChecklistController()
        window.makeKeyAndVisible()
        self.window = window
        return true
    }
}

final class ChecklistController: UIViewController, WKNavigationDelegate, WKUIDelegate {
    private let home = URL(string: (Bundle.main.object(forInfoDictionaryKey: "BearServer") as! String) + "/app")!
    private let browser = WKWebView()
    private let loading = UIActivityIndicatorView(style: .medium)
    private let retry = UIButton(type: .system)

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        browser.navigationDelegate = self
        browser.uiDelegate = self
        browser.allowsBackForwardNavigationGestures = true
        browser.scrollView.contentInsetAdjustmentBehavior = .never
        retry.setTitle("无法连接小熊日程，点击重试", for: .normal)
        retry.addTarget(self, action: #selector(openChecklist), for: .touchUpInside)
        for item in [browser, loading, retry] as [UIView] {
            item.translatesAutoresizingMaskIntoConstraints = false
            view.addSubview(item)
        }
        let safe = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            browser.topAnchor.constraint(equalTo: safe.topAnchor),
            browser.bottomAnchor.constraint(equalTo: safe.bottomAnchor),
            browser.leadingAnchor.constraint(equalTo: safe.leadingAnchor),
            browser.trailingAnchor.constraint(equalTo: safe.trailingAnchor),
            loading.centerXAnchor.constraint(equalTo: safe.centerXAnchor),
            loading.centerYAnchor.constraint(equalTo: safe.centerYAnchor),
            retry.centerXAnchor.constraint(equalTo: safe.centerXAnchor),
            retry.centerYAnchor.constraint(equalTo: safe.centerYAnchor)
        ])
        openChecklist()
    }

    @objc private func openChecklist() {
        retry.isHidden = true
        loading.startAnimating()
        browser.load(URLRequest(url: home))
    }
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        loading.stopAnimating()
        retry.isHidden = true
    }
    private func showError(_ error: Error) {
        if (error as NSError).code == NSURLErrorCancelled { return }
        loading.stopAnimating()
        retry.isHidden = false
    }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { showError(error) }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { showError(error) }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { openChecklist() }
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { decisionHandler(.cancel); return }
        if url.scheme == "https" { decisionHandler(.allow); return }
        decisionHandler(.cancel)
        if action.targetFrame?.isMainFrame == true && ["alipays","weixin","snssdk1128"].contains(url.scheme ?? "") {
            UIApplication.shared.open(url)
        }
    }
    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let alert = UIAlertController(title: frame.securityOrigin.host, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title:"好",style:.default) { _ in completionHandler() })
        present(alert, animated: true)
    }
    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let alert = UIAlertController(title: frame.securityOrigin.host, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title:"取消",style:.cancel) { _ in completionHandler(false) })
        alert.addAction(UIAlertAction(title:"确定",style:.default) { _ in completionHandler(true) })
        present(alert, animated: true)
    }
}
