#if BORDO_DEV
import AppKit
import WebKit

// Compiled only into the development bundle. Never grant native access to
// arbitrary localhost pages, iframes or a new server reusing the port.
final class DevelopmentSession: NSObject, WKNavigationDelegate {
    static let origin = "http://127.0.0.1:5197"
    let store = WKWebsiteDataStore.nonPersistent()
    private let secret: String
    private var trusted = Set<ObjectIdentifier>()

    override init() {
        guard let key = ProcessInfo.processInfo.environment["BORDO_DEV_SESSION"], key.count == 64 else {
            fatalError("Inicie pelo comando dev:mac.")
        }
        secret = key
        unsetenv("BORDO_DEV_SESSION")
        super.init()
    }

    private func valid(_ url: URL?) -> Bool {
        guard let url, url.user == nil, url.password == nil else { return false }
        return url.absoluteString == Self.origin + "/index.html" ||
               url.absoluteString == Self.origin + "/index.html?mode=popover"
    }

    func start(_ web: WKWebView, popover: Bool) {
        web.navigationDelegate = self
        let url = URL(string: Self.origin + "/index.html" + (popover ? "?mode=popover" : ""))!
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData)
        request.setValue(String(secret.prefix(32)), forHTTPHeaderField: "X-Bordo-Session")
        web.load(request)
    }

    func allows(_ web: WKWebView, _ frame: WKFrameInfo) -> Bool {
        let origin = frame.securityOrigin
        return trusted.contains(ObjectIdentifier(web)) && frame.isMainFrame &&
            origin.protocol == "http" && origin.host == "127.0.0.1" && origin.port == 5197 &&
            valid(web.url) && valid(frame.request.url)
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard action.targetFrame?.isMainFrame == true, valid(action.request.url) else {
            decisionHandler(.cancel)
            return
        }
        trusted.remove(ObjectIdentifier(webView))
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse,
                 decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        guard response.isForMainFrame, let http = response.response as? HTTPURLResponse,
              valid(http.url), http.statusCode == 200, http.mimeType == "text/html",
              http.value(forHTTPHeaderField: "X-Bordo-Ready") == String(secret.suffix(32)) else {
            decisionHandler(.cancel)
            return
        }
        trusted.insert(ObjectIdentifier(webView))
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        print("Bordo Dev · documento carregado: " + (webView.url?.query ?? "central"))
        fflush(stdout)
    }
}
#endif
