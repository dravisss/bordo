import AppKit
import ApplicationServices
import Carbon
import Quartz
import QuickLookThumbnailing
import WebKit

final class BordoPanel: NSPanel {
    override var canBecomeKey: Bool { true }
}

final class BordoWebView: WKWebView {
    override func performKeyEquivalent(with event: NSEvent) -> Bool {
        if event.modifierFlags.intersection([.command,.control,.option,.shift]) == [.control,.option],
           !delegate.shortcut.isEmpty, event.charactersIgnoringModifiers?.uppercased() == delegate.shortcut {
            if !event.isARepeat { delegate.togglePopover() }
            return true
        }
        if event.modifierFlags.contains(.command), let chars = event.charactersIgnoringModifiers {
            if let selector = ["a": "selectAll:", "c": "copy:", "v": "paste:", "x": "cut:", "z": "undo:"][chars] {
                return NSApp.sendAction(NSSelectorFromString(selector), to: nil, from: self)
            }
        }
        return super.performKeyEquivalent(with: event)
    }
}

final class BordoSchemeHandler: NSObject, WKURLSchemeHandler {
    private let distDir: URL

    init(distDir: URL) {
        self.distDir = distDir
    }

    private func mimeType(for ext: String) -> String {
        switch ext.lowercased() {
        case "html": return "text/html; charset=utf-8"
        case "js", "mjs": return "application/javascript; charset=utf-8"
        case "css": return "text/css; charset=utf-8"
        case "json": return "application/json; charset=utf-8"
        case "svg": return "image/svg+xml"
        case "png": return "image/png"
        case "jpg", "jpeg": return "image/jpeg"
        case "woff2": return "font/woff2"
        default: return "application/octet-stream"
        }
    }

    func webView(_ webView: WKWebView, start urlSchemeTask: WKURLSchemeTask) {
        guard let url = urlSchemeTask.request.url else {
            urlSchemeTask.didFailWithError(NSError(domain: "BordoScheme", code: 400))
            return
        }
        var relPath = url.path
        if relPath.isEmpty || relPath == "/" { relPath = "/index.html" }
        let cleanRel = relPath.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        let fileURL = distDir.appendingPathComponent(cleanRel).standardizedFileURL
        guard fileURL.path.hasPrefix(distDir.standardizedFileURL.path),
              let data = try? Data(contentsOf: fileURL)
        else {
            let notFound = HTTPURLResponse(url: url, statusCode: 404, httpVersion: "HTTP/1.1", headerFields: nil)!
            urlSchemeTask.didReceive(notFound)
            urlSchemeTask.didFinish()
            return
        }
        let headers = [
            "Content-Type": mimeType(for: fileURL.pathExtension),
            "Content-Length": String(data.count),
            "Access-Control-Allow-Origin": "*",
            "Cache-Control": "no-cache",
        ]
        let response = HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: headers)!
        urlSchemeTask.didReceive(response)
        urlSchemeTask.didReceive(data)
        urlSchemeTask.didFinish()
    }

    func webView(_ webView: WKWebView, stop urlSchemeTask: WKURLSchemeTask) {}
}

final class BordoAppDelegate: NSObject, NSApplicationDelegate, WKScriptMessageHandler, NSWindowDelegate {
    #if BORDO_DEV
    let development = DevelopmentSession()
    #endif
    var statusItem: NSStatusItem!
    var window: NSWindow!
    var panel: BordoPanel!
    var centralWeb: BordoWebView!
    var popoverWeb: BordoWebView!
    var hotKeyRef: EventHotKeyRef?
    var schemeHandler: BordoSchemeHandler?
    var previewWindow: NSWindow?
    var workers = [String: Process]()
    var indexing = false
    private var nextIndexWaiters = [(Bool) -> Void]()
    private var resolvingOrigin = false
    let fm = FileManager.default

    private var runtimeDir: URL? {
        Bundle.main.url(forResource: "runtime", withExtension: nil)
    }

    private func scriptURL(_ name: String) -> URL? {
        runtimeDir?.appendingPathComponent(name)
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        // Atualiza o Dock e o alternador mesmo após uma instalação com ícone em cache.
        if let url = Bundle.main.url(forResource: "Bordo", withExtension: "icns"),
           let icon = NSImage(contentsOf: url) {
            NSApp.applicationIconImage = icon
        }
        statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        statusItem.button?.title = "bordo."
        statusItem.button?.target = self
        statusItem.button?.action = #selector(togglePopover)

        InstallEventHandler(
            GetApplicationEventTarget(),
            { _, _, _ in
                DispatchQueue.main.async { delegate.togglePopover() }
                return noErr
            },
            1,
            [EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))],
            nil,
            nil
        )
        let preferred = UserDefaults.standard.string(forKey:"shortcut") ?? UserDefaults(suiteName:"local.ravi.bordo.estudo3")?.string(forKey:"key") ?? "B"
        for key in [preferred,"B","J","K","O"] { if bindShortcut(key) {break} }

        let screen = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1280, height: 820)
        window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: min(1400, screen.width - 40), height: min(880, screen.height - 56)),
            styleMask: [.titled, .closable, .miniaturizable, .resizable],
            backing: .buffered,
            defer: false
        )
        window.title = "Bordo — Central Unificada"
        #if BORDO_DEV
        window.title = "Bordo Dev — Central Unificada"
        statusItem.button?.title = "bordo.dev"
        #endif
        window.isReleasedWhenClosed = false
        window.minSize = NSSize(width: 990, height: 570)
        window.center()

        panel = BordoPanel(
            contentRect: NSRect(x: 0, y: 0, width: 460, height: min(620, screen.height - 28)),
            styleMask: [.borderless],
            backing: .buffered,
            defer: false
        )
        panel.title = "Bordo — Acesso rápido"
        panel.setAccessibilityLabel("Bordo — Acesso rápido")
        panel.level = .popUpMenu
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hasShadow = true
        panel.delegate = self

        if let distDir = Bundle.main.url(forResource: "dist", withExtension: nil) {
            schemeHandler = BordoSchemeHandler(distDir: distDir)
        }

        centralWeb = makeWebView(isPopover: false)
        popoverWeb = makeWebView(isPopover: true)
        window.contentView = centralWeb
        panel.contentView = popoverWeb
        popoverWeb.wantsLayer = true
        popoverWeb.layer?.cornerRadius = 14
        popoverWeb.layer?.masksToBounds = true

        showCentral()

        // Atualiza índice real do Mac em segundo plano a cada 90s
        Timer.scheduledTimer(withTimeInterval: 90, repeats: true) { [weak self] _ in
            self?.refreshIndex(pushToWeb: true)
        }
        refreshIndex(pushToWeb: true)
    }

    private func makeWebView(isPopover: Bool) -> BordoWebView {
        let cfg = WKWebViewConfiguration()
        cfg.userContentController.add(self, name: "bordo")
        if let handler = schemeHandler {
            cfg.setURLSchemeHandler(handler, forURLScheme: "bordo")
        }
        #if BORDO_DEV
        cfg.websiteDataStore = development.store
        #endif
        let web = BordoWebView(frame: .zero, configuration: cfg)
        if #available(macOS 13.3, *) {
            web.isInspectable = true
        }
        #if BORDO_DEV
        development.start(web, popover: isPopover)
        #else
        let urlStr = isPopover ? "bordo://app/index.html?mode=popover" : "bordo://app/index.html"
        if let url = URL(string: urlStr) {
            web.load(URLRequest(url: url))
        }
        #endif
        return web
    }

    var shortcut=""
    @discardableResult private func bindShortcut(_ requested:String) -> Bool {
        let keys=["B":kVK_ANSI_B,"J":kVK_ANSI_J,"K":kVK_ANSI_K,"O":kVK_ANSI_O]
        guard let code=keys[requested] else {return false}
        if requested==shortcut && hotKeyRef != nil {return true}
        var next:EventHotKeyRef?
        guard RegisterEventHotKey(UInt32(code),UInt32(controlKey|optionKey),EventHotKeyID(signature:0x4252444F,id:UInt32(code)),GetApplicationEventTarget(),0,&next)==noErr else {return false}
        if let old=hotKeyRef {UnregisterEventHotKey(old)}
        hotKeyRef=next
        shortcut=requested
        statusItem.button?.toolTip="Bordo · ⌃⌥"+requested
        UserDefaults.standard.set(requested,forKey:"shortcut")
        return true
    }

    @objc func togglePopover() {
        if panel.isVisible {
            panel.orderOut(nil)
            return
        }
        let screen = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1280, height: 820)
        let x = statusItem.button?.window?.frame.midX ?? (screen.maxX - 240)
        panel.setFrameTopLeftPoint(NSPoint(x: max(screen.minX + 8, min(x - 230, screen.maxX - 468)), y: screen.maxY - 6))
        NSApp.activate(ignoringOtherApps: true)
        panel.makeKeyAndOrderFront(nil)
        panel.makeFirstResponder(popoverWeb)
    }

    func showCentral() {
        panel.orderOut(nil)
        NSApp.activate(ignoringOtherApps: true)
        window.makeKeyAndOrderFront(nil)
        window.makeFirstResponder(centralWeb)
    }

    func windowDidResignKey(_ notification: Notification) {
        panel.orderOut(nil)
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        showCentral()
        return true
    }

    private func refreshIndex(pushToWeb: Bool, completion: ((Bool) -> Void)? = nil) {
        if indexing {
            // A write may have happened after the running scan took its snapshot.
            if let completion = completion { nextIndexWaiters.append(completion) }
            return
        }
        guard let idxScript = scriptURL("indexar.py") else {
            completion?(false)
            return
        }
        indexing = true
        DispatchQueue.global(qos: .utility).async {
            let proc = Process()
            proc.executableURL = URL(fileURLWithPath: "/usr/bin/python3")
            proc.arguments = ["-B", idxScript.path]
            proc.currentDirectoryURL = self.runtimeDir
            proc.standardOutput = FileHandle.nullDevice
            proc.standardError = FileHandle.nullDevice
            var ok = false
            do {
                try proc.run()
                proc.waitUntilExit()
                ok = proc.terminationStatus == 0
            } catch {}
            DispatchQueue.main.async {
                let finish: (Bool) -> Void = { success in
                    self.indexing = false
                    let waiters = self.nextIndexWaiters
                    self.nextIndexWaiters = []
                    completion?(success)
                    if !waiters.isEmpty {
                        self.refreshIndex(pushToWeb: true) { result in waiters.forEach { $0(result) } }
                    }
                }
                // The optional local projection has its own cursor and never blocks the UI.
                if ok, let worker = self.scriptURL("bordo_runtime.py") {
                    self.runPythonJSON(script: worker, payload: ["op":"knowledgeRefresh"]) { _ in }
                }
                if ok && pushToWeb { self.pushUpdatedDataset(completion:finish) }
                else { finish(ok) }
            }
        }
    }

    private func pushUpdatedDataset(completion: @escaping (Bool) -> Void) {
        guard let adapter = scriptURL("bordo_adapter.py") else { completion(false); return }
        runPythonJSON(script: adapter, payload: ["op": "loadDataset"]) { [weak self] jsonStr in
            guard let self = self, let jsonStr = jsonStr else { completion(false); return }
            let script = "(()=>{const payload=\(jsonStr);if(!payload?.ok||!payload.data||!window.__bordoDatasetUpdated)return false; window.__bordoDatasetUpdated(payload);return true})()"
            self.popoverWeb.evaluateJavaScript(script)
            self.centralWeb.evaluateJavaScript(script) { result, error in
                completion(error == nil && (result as? Bool) == true)
            }
        }
    }

    private let writes = DispatchQueue(label: "bordo.writes")
    private func runPythonJSON(script: URL, args: [String] = [], payload: [String: Any]? = nil, completion: @escaping (String?) -> Void) {
        let queue = script.lastPathComponent == "bordo_adapter.py" ? writes : DispatchQueue.global(qos: .userInitiated)
        queue.async {
            let proc = Process()
            let stdinPipe = Pipe()
            let stdoutPipe = Pipe()
            proc.executableURL = URL(fileURLWithPath: "/usr/bin/python3")
            proc.arguments = ["-B", script.path] + args
            proc.currentDirectoryURL = self.runtimeDir
            proc.standardInput = stdinPipe
            proc.standardOutput = stdoutPipe
            proc.standardError = FileHandle.nullDevice

            var out: String? = nil
            do {
                try proc.run()
                if let payload = payload, let data = try? JSONSerialization.data(withJSONObject: payload) {
                    stdinPipe.fileHandleForWriting.write(data)
                }
                stdinPipe.fileHandleForWriting.closeFile()
                let bytes = stdoutPipe.fileHandleForReading.readDataToEndOfFile()
                proc.waitUntilExit()
                if !bytes.isEmpty {
                    out = String(decoding: bytes, as: UTF8.self)
                }
            } catch {}
            DispatchQueue.main.async { completion(out) }
        }
    }

    private func resolveJS(_ web: WKWebView, token: String, rawJSON: String) {
        let escaped = token.replacingOccurrences(of: "'", with: "\\'")
        web.evaluateJavaScript("window.__bordoNativeResolve && window.__bordoNativeResolve('\(escaped)', \(rawJSON));")
    }

    private func streamJS(_ web: WKWebView, token: String, rawJSON: String) {
        let escaped = token.replacingOccurrences(of: "'", with: "\\'")
        web.evaluateJavaScript("window.__bordoStreamEvent && window.__bordoStreamEvent('\(escaped)', \(rawJSON));")
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any],
              let op = body["op"] as? String,
              let web = message.webView
        else { return }
        #if BORDO_DEV
        guard development.allows(web, message.frameInfo) else { return }
        #else
        guard message.frameInfo.isMainFrame, message.frameInfo.request.url?.scheme == "bordo" else { return }
        #endif
        let token = body["token"] as? String ?? ""

        switch op {
        case "shortcut":
            if let key=body["key"] as? String {bindShortcut(key)}
            resolveJS(web,token:token,rawJSON:"{\"key\":\""+shortcut+"\"}")
        case "captureFromMenu":
            guard let text=body["text"] as? String, !text.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty else {
                resolveJS(web,token:token,rawJSON:"null");return
            }
            centralWeb.callAsyncJavaScript("return await window.bordoCapture(text)",arguments:["text":text],in:nil,in:.page){ [weak self] result in
                let success=(try? result.get() as? Bool) == true
                self?.resolveJS(web,token:token,rawJSON:success ? #"{"ok":true}"# : #"{"error":"Não foi possível registrar."}"#)
            }
        case "openCentral":
            showCentral()
            if let data = try? JSONSerialization.data(withJSONObject: body) {
                centralWeb.evaluateJavaScript("window.dispatchEvent(new CustomEvent('bordo:navigate',{detail:" + String(decoding:data,as:UTF8.self) + "}))")
            }
            resolveJS(web,token:token,rawJSON:"{}")
        case "listFolder", "openFile", "thumbnail":
            guard let script = scriptURL("files.py") else { return }
            runPythonJSON(script:script,payload:body) { [weak self] out in
                guard let self = self else {return}
                guard let raw = out, let obj = try? JSONSerialization.jsonObject(with:Data(raw.utf8)) as? [String:Any], let path = obj["path"] as? String else {
                    self.resolveJS(web,token:token,rawJSON:out ?? "null")
                    return
                }
                let url=URL(fileURLWithPath:path)
                if op=="openFile" {
                    self.resolveJS(web,token:token,rawJSON:NSWorkspace.shared.open(url) ? #"{"ok":true}"# : #"{"error":"Não foi possível abrir."}"#)
                    return
                }
                let req=QLThumbnailGenerator.Request(fileAt:url,size:CGSize(width:340,height:200),scale:1.5,representationTypes:.thumbnail)
                QLThumbnailGenerator.shared.generateBestRepresentation(for:req) { rep,_ in
                    DispatchQueue.main.async {
                        guard let image=rep?.cgImage, let bytes=NSBitmapImageRep(cgImage:image).representation(using:.png,properties:[:]) else {
                            self.resolveJS(web,token:token,rawJSON:"{}"); return
                        }
                        self.resolveJS(web,token:token,rawJSON:#"{"dataUrl":"data:image/png;base64,"# + bytes.base64EncodedString() + #""}"#)
                    }
                }
            }

        case "bordoApi", "loadDataset", "saveState", "saveRooms", "saveDrafts":
            guard let adapter = scriptURL("bordo_adapter.py") else { return }
            var checked = body
            if op == "bordoApi", let action = body["action"] as? String, ["deleteTask","deleteProject","resetPositions"].contains(action) {
                guard let input = body["input"] as? [String: Any], let label = input["label"] as? String, !label.isEmpty else {
                    resolveJS(web, token: token, rawJSON: #"{"error":"Confira o alvo."}"#); return
                }
                let alert = NSAlert()
                alert.alertStyle = .critical
                alert.messageText = action == "resetPositions" ? "Redefinir todas as posições do Atlas?" : (action == "deleteTask" ? "Excluir a tarefa definitivamente?" : "Excluir o projeto definitivamente?")
                let effect = action == "resetPositions" ? "O mapa inteiro será recalculado." : (action == "deleteProject" ? "Remove o cadastro e as relações. As tarefas ficam sem projeto. A pasta é preservada." : "Remove o registro e suas relações.")
                alert.informativeText = String(label.prefix(320)) + "\n" + (body["id"] as? String ?? "") + "\n" + effect + " Não é possível desfazer."
                alert.addButton(withTitle: "Cancelar")
                alert.addButton(withTitle: action == "resetPositions" ? "Redefinir" : "Excluir definitivamente")
                guard alert.runModal() == .alertSecondButtonReturn else {
                    resolveJS(web,token:token,rawJSON:#"{"error":"Cancelado. Nenhuma alteração."}"#);return
                }
                checked["nativeReview"] = true
            }
            runPythonJSON(script: adapter, payload: checked) { [weak self] out in
                self?.resolveJS(web, token: token, rawJSON: out ?? "null")
            }

        case "refreshIndex":
            refreshIndex(pushToWeb: true) { [weak self] ok in
                self?.resolveJS(web, token: token, rawJSON: ok ? "{\"ok\":true}" : "{\"ok\":false}")
            }

        case "recordFact", "queryMemory", "graphitiStatus", "reflectionStatus":
            guard let rt = scriptURL("bordo_runtime.py") else { return }
            runPythonJSON(script: rt, payload: body) { [weak self] out in
                self?.resolveJS(web, token: token, rawJSON: out ?? "null")
            }

        case "openPort":
            if let port=body["port"] as? Int, (1...65535).contains(port), let url=URL(string:"http://127.0.0.1:"+String(port)+"/") {
                resolveJS(web,token:token,rawJSON:NSWorkspace.shared.open(url) ? #"{"ok":true}"# : "null")
            } else {resolveJS(web,token:token,rawJSON:"null")}
        case "changes":
            guard let bridge=scriptURL("bridge.py"),let path=body["path"] as? String else{return}
            runPythonJSON(script:bridge,args:["changes","git",path]) { [weak self] out in
                self?.resolveJS(web,token:token,rawJSON:out ?? "null")
            }
        case "codexQueue":
            guard let bridge = scriptURL("bridge.py"), let sid = body["id"] as? String,
                  UUID(uuidString:sid) != nil, let text = body["text"] as? String else { return }
            runPythonJSON(script:bridge, args:["codexQueue","Codex",sid], payload:["text":text]) { [weak self] out in
                self?.resolveJS(web,token:token,rawJSON:out ?? "null")
            }
        case "codexLive":
            guard let bridge = scriptURL("bridge.py") else { return }
            let args = ["codexLive", "Codex", body["id"] as? String ?? "",
                        body["since"] as? String ?? "", body["revision"] as? String ?? ""]
            runPythonJSON(script: bridge, args: args) { [weak self] out in
                self?.resolveJS(web,token:token,rawJSON:out ?? "null")
            }
        case "sessionMessages":
            guard let bridge = scriptURL("bridge.py") else { return }
            let tool = body["tool"] as? String ?? ""
            let sid = body["id"] as? String ?? ""
            runPythonJSON(script: bridge, args: [body["localOnly"] as? Bool == true ? "chatLocal" : "chat", tool, sid]) { [weak self] out in
                self?.resolveJS(web, token: token, rawJSON: out ?? "null")
            }

        case "sessionSummary", "semanticGroup", "automatico":
            guard let autoScript = scriptURL("automatico.py") else { return }
            runPythonJSON(script: autoScript, payload: body) { [weak self] out in
                self?.resolveJS(web, token: token, rawJSON: out ?? "{\"error\":\"Serviço indisponível.\"}")
            }

        case "modelCatalog", "skillRead":
            guard let sk = scriptURL(op == "modelCatalog" ? "model_catalog.py" : "skills.py") else { return }
            runPythonJSON(script: sk, payload: body) { [weak self] out in
                self?.resolveJS(web, token: token, rawJSON: out ?? "{\"error\":\"Skill indisponível.\"}")
            }

        case "ambiente":
            guard let amb = scriptURL("ambiente.py") else { return }
            let req = body["request"] as? [String: Any] ?? body
            runPythonJSON(script: amb, payload: req) { [weak self] out in
                self?.resolveJS(web, token: token, rawJSON: out ?? "{\"error\":\"Falha na verificação.\"}")
            }

        case "cancelTurn":
            if let target = body["target"] as? String, let job = workers["turn:" + target], job.isRunning {
                job.terminate()
            }
            resolveJS(web,token:token,rawJSON:"{}")

        case "turn":
            guard let turnScript = scriptURL("turn.py"),
                  let req = body["request"] as? [String: Any],
                  let inputData = try? JSONSerialization.data(withJSONObject: req)
            else {
                resolveJS(web, token: token, rawJSON: "{\"error\":\"Requisição de turno inválida.\"}")
                return
            }
            let key = "turn:" + token
            let proc = Process()
            let feed = Pipe()
            let io = Pipe()
            proc.executableURL = URL(fileURLWithPath: "/usr/bin/python3")
            proc.arguments = ["-B", turnScript.path]
            proc.currentDirectoryURL = runtimeDir
            proc.standardInput = feed
            proc.standardOutput = io
            proc.standardError = FileHandle.nullDevice
            do {
                try proc.run()
            } catch {
                resolveJS(web, token: token, rawJSON: "{\"error\":\"Não foi possível iniciar o cliente local.\"}")
                return
            }
            workers[key] = proc
            DispatchQueue.global(qos: .userInitiated).async {
                try? feed.fileHandleForWriting.write(contentsOf: inputData)
                feed.fileHandleForWriting.closeFile()
                var finalBytes = Data()
                var rest = Data()
                while true {
                    let chunk = io.fileHandleForReading.availableData
                    if chunk.isEmpty { break }
                    rest.append(chunk)
                    while let nl = rest.firstIndex(of: 10) {
                        let line = Data(rest[..<nl])
                        rest.removeSubrange(...nl)
                        guard let pkt = (try? JSONSerialization.jsonObject(with: line)) as? [String: Any] else { continue }
                        if pkt["delta"] != nil {
                            let s = String(decoding: line, as: UTF8.self)
                            DispatchQueue.main.async { [weak self] in self?.streamJS(web, token: token, rawJSON: s) }
                        } else {
                            finalBytes = line
                        }
                    }
                }
                if !rest.isEmpty { finalBytes = rest }
                proc.waitUntilExit()
                let finalStr = finalBytes.isEmpty
                    ? "{\"error\":\"Turno interrompido ou cliente indisponível.\"}"
                    : String(decoding: finalBytes, as: UTF8.self)
                DispatchQueue.main.async { [weak self] in
                    self?.workers.removeValue(forKey: key)
                    self?.resolveJS(web, token: token, rawJSON: finalStr)
                }
            }

        case "openOrigin":
            let tool = body["tool"] as? String ?? ""
            let id = body["id"] as? String ?? ""
            func reply(_ confirmed: Bool, _ message: String) {
                BordoDestinos.notice(message, web:web)
                guard !token.isEmpty else { return }
                let response: [String:Any] = ["confirmed":confirmed,"message":message,"tool":tool,"id":id]
                if let data = try? JSONSerialization.data(withJSONObject:response), let raw = String(data:data,encoding:.utf8) {
                    self.resolveJS(web,token:token,rawJSON:raw)
                }
            }
            guard !resolvingOrigin else { reply(false,"Aguarde a localização da conversa anterior."); return }
            resolvingOrigin = true
            let finish: BordoDestinos.Completion = { confirmed, text in
                DispatchQueue.main.async {
                    self.resolvingOrigin = false
                    reply(confirmed,text)
                }
            }
            BordoDestinos.notice("Localizando a conversa no " + tool + "…", web:web)
            if tool == "Codex" || tool == "Hermes" {
                BordoDestinos.open(tool:tool,id:id,finish:finish)
            } else if tool == "Antigravity" || tool == "Claude" {
                guard let script = scriptURL("destinos.py") else { finish(false,"Catálogo indisponível."); return }
                runPythonJSON(script:script,payload:body) { out in
                    let record = (try? JSONSerialization.jsonObject(with:Data((out ?? "").utf8))) as? [String:Any]
                    guard let result = record, result["error"] == nil else {
                        finish(false,record?["error"] as? String ?? "Não foi possível localizar a conversa."); return
                    }
                    if tool == "Claude" {
                        BordoDestinos.claude(id:result["desktop"] as? String,handedOff:result["handoff"] as? Bool == true,finish:finish)
                    } else if result["desktop"] as? String == id {
                        BordoDestinos.open(tool:tool,id:id,finish:finish)
                    } else { finish(false,"O destino não corresponde à conversa.") }
                }
            } else { finish(false,"Cliente de origem desconhecido.") }

        case "showInstalledApp":
            NSWorkspace.shared.activateFileViewerSelecting([Bundle.main.bundleURL])
            resolveJS(web,token:token,rawJSON:"{}")
        case "revealFile":
            if let path = body["path"] as? String, fm.fileExists(atPath: path) {
                NSWorkspace.shared.activateFileViewerSelecting([URL(fileURLWithPath: path)])
            }

        case "quickLook":
            if let path = body["path"] as? String, fm.fileExists(atPath: path) {
                let frame = NSRect(x: 0, y: 0, width: 820, height: 630)
                let q = NSWindow(contentRect: frame, styleMask: [.titled, .closable, .resizable], backing: .buffered, defer: false)
                let view = QLPreviewView(frame: frame, style: .normal)!
                view.autostarts = false
                view.previewItem = NSURL(fileURLWithPath: path)
                q.contentView = view
                q.title = URL(fileURLWithPath: path).lastPathComponent
                q.isReleasedWhenClosed = false
                q.center()
                previewWindow?.close()
                previewWindow = q
                q.makeKeyAndOrderFront(nil)
            }

        case "clientHealth":
            let claudeBin = fm.homeDirectoryForCurrentUser.appendingPathComponent(".local/bin/claude")
            DispatchQueue.global(qos: .utility).async {
                let proc = Process()
                let output = Pipe()
                proc.executableURL = claudeBin
                proc.arguments = ["auth", "status", "--json"]
                proc.standardOutput = output
                proc.standardError = FileHandle.nullDevice
                var claudeStatus = "unknown"
                do {
                    try proc.run()
                    let data = output.fileHandleForReading.readDataToEndOfFile()
                    proc.waitUntilExit()
                    if let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                       let loggedIn = obj["loggedIn"] as? Bool
                    {
                        claudeStatus = loggedIn ? "yes" : "no"
                    }
                } catch {}
                let ax = AXIsProcessTrusted()
                let res = "{\"claudeLoggedIn\":\"\(claudeStatus)\",\"accessibilityGranted\":\(ax ? "true" : "false")}"
                DispatchQueue.main.async { [weak self] in
                    self?.resolveJS(web, token: token, rawJSON: res)
                }
            }

        default:
            resolveJS(web, token: token, rawJSON: "{\"ok\":false,\"error\":\"Operação desconhecida.\"}")
        }
    }
}

let app = NSApplication.shared
let delegate = BordoAppDelegate()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
