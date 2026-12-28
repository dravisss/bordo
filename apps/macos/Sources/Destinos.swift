import AppKit
import ApplicationServices
import WebKit

enum BordoDestinos {
    static func notice(_ text: String, web: WKWebView) {
        DispatchQueue.main.async { [weak web] in
            web?.callAsyncJavaScript(
                "window.__bordoNotify && window.__bordoNotify(mensagem)",
                arguments: ["mensagem": text],
                in: nil,
                in: .page,
                completionHandler: nil
            )
        }
    }

    typealias Completion = (Bool, String) -> Void
    static func claude(id: String?, handedOff: Bool, finish: @escaping Completion) {
        func report(_ text: String) { finish(false, text) }
        let identifier = "com.anthropic.claudefordesktop"
        guard let id = id, id.range(of: "^local_[A-Za-z0-9-]{1,64}$", options: .regularExpression) != nil else {
            report(handedOff ? "O Claude Code recebeu a solicitação. Não foi possível confirmar a conversa no Desktop."
                             : "Faltou o identificador do Claude Desktop.")
            return
        }
        func check(_ running: NSRunningApplication?) {
            guard let running = running else {
                report("Não foi possível iniciar o Claude Desktop.")
                return
            }
            guard AXIsProcessTrusted() else {
                report(handedOff ? "Conversa importada pelo Claude. A janela ativa não pôde ser verificada."
                                 : "Link enviado ao Claude. A janela ativa não pôde ser verificada.")
                return
            }
            let pid = running.processIdentifier
            DispatchQueue.global(qos: .userInitiated).async {
                let confirmed = verifyRoute(pid: pid, tool: "Claude", id: id)
                finish(confirmed, confirmed ? "Conversa confirmada no Claude." : "O Claude não confirmou a abertura da conversa solicitada.")
            }
        }
        if handedOff {
            // O cliente já abriu o Desktop. Não repetir o link, nem roubar o foco.
            check(NSRunningApplication.runningApplications(withBundleIdentifier: identifier).first)
            return
        }
        guard let app = NSWorkspace.shared.urlForApplication(withBundleIdentifier: identifier),
              let url = URL(string: "claude://code/continue?session=" + id) else {
            report("Claude Desktop indisponível.")
            return
        }
        let config = NSWorkspace.OpenConfiguration()
        config.activates = true
        NSWorkspace.shared.open([url], withApplicationAt: app, configuration: config) { running, error in
            if error == nil { check(running) }
            else { report("O Claude não recebeu o link da conversa.") }
        }
    }

    static func matches(_ url: URL, tool: String, id: String, profile: String? = nil) -> Bool {
        let outer = URLComponents(url: url, resolvingAgainstBaseURL: false)
        let nested = (outer?.percentEncodedFragment).flatMap { URLComponents(string: $0) }
        let path = nested?.path.isEmpty == false ? nested!.path : url.path
        let segments = path.split(separator: "/").map(String.init)
        guard segments.last == id else { return false }
        switch tool {
        case "Claude":
            return id.hasPrefix("local_") && segments.first == "code" && url.host == "claude.ai"
        case "Codex":
            return UUID(uuidString: id) != nil && ["local", "threads", "thread"].contains(segments.dropLast().last ?? "")
                && ["app", "codex"].contains(url.scheme ?? "")
        case "Hermes":
            let desktop = url.isFileURL && url.path.hasSuffix("/Hermes.app/Contents/Resources/app.asar.unpacked/dist/index.html")
            guard (desktop || (url.scheme == "hermes" && url.host == "open")), segments == [id] else { return false }
            let query = (outer?.queryItems ?? []) + (nested?.queryItems ?? [])
            let profiles = query.filter { $0.name == "profile" }
            return profiles.count == 1 && profiles.first?.value == profile && profile != nil
        default: return false
        }
    }

    private static func verifyRoute(pid: pid_t, tool: String, id: String, profile: String? = nil) -> Bool {
        let app = AXUIElementCreateApplication(pid)
        AXUIElementSetMessagingTimeout(app, 0.5)
        AXUIElementSetAttributeValue(app, "AXManualAccessibility" as CFString, kCFBooleanTrue)
        let deadline = Date().addingTimeInterval(10)
        while Date() < deadline {
            Thread.sleep(forTimeInterval: 0.3)
            guard NSWorkspace.shared.frontmostApplication?.processIdentifier == pid,
                  let window = attr(app, "AXFocusedWindow"), CFGetTypeID(window) == AXUIElementGetTypeID() else { continue }
            var queue = [window as! AXUIElement]
            var i = 0
            while i < queue.count && i < 140 && Date() < deadline {
                let node = queue[i]
                i += 1
                if attr(node, "AXRole") as? String == "AXWebArea" {
                    if let url = attr(node, "AXURL") as? URL, matches(url, tool: tool, id: id, profile: profile) { return true }
                    continue
                }
                if let children = attr(node, "AXChildren") as? [AXUIElement] { queue.append(contentsOf: children) }
            }
        }
        return false
    }

    static func open(tool: String, id: String, finish: @escaping Completion) {
        func warn(_ text: String) { finish(false,text) }
        let workspace = NSWorkspace.shared
        let conf = NSWorkspace.OpenConfiguration()
        conf.activates = true
        if tool == "Codex" || tool == "Hermes" {
            let identifier = tool == "Codex" ? "com.openai.codex" : "com.nousresearch.hermes"
            var route = URLComponents()
            var target = id
            var profile: String?
            if tool == "Hermes" {
                let parts = id.components(separatedBy: "/")
                guard parts.count == 2, parts[0].range(of: "^(?:[.]hermes|[A-Za-z0-9_-]{1,96})$",options:.regularExpression) != nil,
                      parts[1].range(of: "^[A-Za-z0-9_-]{1,160}$",options:.regularExpression) != nil else {
                    warn("Perfil ou sessão do Hermes inválidos."); return
                }
                profile = parts[0] == ".hermes" ? "default" : parts[0]
                target = parts[1]
                route.scheme = "hermes"
                route.host = "open"
                route.queryItems = [URLQueryItem(name:"profile",value:profile)]
            } else {
                guard id == "new" || UUID(uuidString:id) != nil else { warn("Identificador inválido."); return }
                route.scheme = "codex"
                route.host = "threads"
            }
            route.path = "/" + target
            guard let url = route.url, let app = workspace.urlForApplication(withBundleIdentifier:identifier) else {
                warn("Aplicativo do " + tool + " indisponível."); return
            }
            let session = target, account = profile
            workspace.open([url], withApplicationAt: app, configuration: conf) { running, error in
                guard let running = running, error == nil else { warn("O " + tool + " não recebeu o link."); return }
                guard AXIsProcessTrusted(), session != "new" else {
                    warn("Link enviado ao " + tool + ". A conversa não pôde ser verificada."); return
                }
                let pid = running.processIdentifier
                DispatchQueue.global(qos:.userInitiated).async {
                    let confirmed = verifyRoute(pid:pid,tool:tool,id:session,profile:account)
                    finish(confirmed, confirmed ? "Conversa confirmada no " + tool + "." : "Link enviado ao " + tool + ". Não consegui confirmar " + (tool == "Hermes" ? "a conversa e o perfil." : "a conversa.") + " Continue pelo histórico no Bordo.")
                }
            }
            return
        }
        guard UUID(uuidString:id) != nil else { warn("Identificador inválido."); return }
        guard tool == "Antigravity",
              let app = workspace.urlForApplication(withBundleIdentifier: "com.google.antigravity")
        else {
            warn("Antigravity Desktop indisponível.")
            return
        }
        guard AXIsProcessTrusted() else {
            let info = NSAlert()
            info.messageText = "Localizar a conversa no Antigravity"
            info.informativeText =
                "O Bordo usa Acessibilidade para localizar o ID no Antigravity e confirmar a conversa aberta. Ative Bordo em Privacidade e Segurança › Acessibilidade e tente novamente.\n\nID da conversa:\n" + id
            info.addButton(withTitle: "Abrir Ajustes")
            info.addButton(withTitle: "Copiar ID e abrir o app")
            info.addButton(withTitle: "Cancelar")
            let result = info.runModal()
            if result == .alertFirstButtonReturn,
               let url = URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility")
            {
                workspace.open(url)
            } else if result == .alertSecondButtonReturn {
                NSPasteboard.general.clearContents()
                NSPasteboard.general.setString(id, forType: .string)
                workspace.open(app)
            }
            warn("A conversa não foi verificada. Confira a permissão de Acessibilidade.")
            return
        }
        workspace.openApplication(at: app, configuration: conf) { running, error in
            guard let running = running, error == nil else {
                warn("Não foi possível iniciar o Antigravity.")
                return
            }
            let pid = running.processIdentifier
            DispatchQueue.global(qos: .userInitiated).async {
                let target = id.lowercased()
                let confirmed = selectAntigravity(pid, target) || verifyAntigravityRoute(pid, target)
                finish(confirmed, confirmed ? "Conversa confirmada no Antigravity."
                               : "O Antigravity não confirmou a conversa. Limpe a busca de conversas (⌘K) e tente novamente.")
            }
        }
    }

    private static func attr(_ e: AXUIElement, _ key: String) -> CFTypeRef? {
        var value: CFTypeRef?
        return AXUIElementCopyAttributeValue(e, key as CFString, &value) == .success ? value : nil
    }

    // O Chromium expõe a opção ora como texto, ora como grupo, e às vezes
    // insere um nível intermediário entre AXList e a opção.
    private static func containsID(_ node: AXUIElement, _ id: String) -> Bool {
        ["AXTitle", "AXDescription", "AXValue"].contains { key in
            (attr(node, key) as? String)?.lowercased().split(whereSeparator: { $0.isWhitespace })
                .contains(Substring(id)) == true
        }
    }

    private static func exactResult(_ list: AXUIElement, _ id: String) -> AXUIElement? {
        var q = (attr(list, "AXChildren") as? [AXUIElement]) ?? []
        var fallback: AXUIElement?
        var i = 0
        while i < q.count && i < 80 {
            let item = q[i]
            i += 1
            let role = attr(item, "AXRole") as? String
            if role == "AXComboBox" || role == "AXTextField" || role == "AXSearchField" { continue }
            if containsID(item, id) {
                if attr(item, "AXSelected") as? Bool == true { return item }
                if fallback == nil { fallback = item }
            }
            q += (attr(item, "AXChildren") as? [AXUIElement]) ?? []
        }
        return fallback
    }

    // Se AXPress só mudou a seleção, valide o ponto na própria linha antes
    // do clique local. Nunca envie Return, que poderia enviar um rascunho.
    private static func clickResult(_ row: AXUIElement, _ id: String, _ pid: pid_t, _ field: AXUIElement) -> Bool {
        guard let origin = attr(row, "AXPosition"), CFGetTypeID(origin) == AXValueGetTypeID(),
              let size = attr(row, "AXSize"), CFGetTypeID(size) == AXValueGetTypeID() else { return false }
        var p = CGPoint.zero
        var s = CGSize.zero
        guard AXValueGetValue(origin as! AXValue, .cgPoint, &p),
              AXValueGetValue(size as! AXValue, .cgSize, &s), s.width > 1, s.height > 1 else { return false }
        p.x += s.width / 2
        p.y += s.height / 2
        var hit: AXUIElement?
        guard AXUIElementCopyElementAtPosition(AXUIElementCreateSystemWide(), Float(p.x), Float(p.y), &hit) == .success else { return false }
        for _ in 0..<6 {
            guard let item = hit else { break }
            if CFEqual(item, row) {
                guard containsID(row, id), attr(field, "AXValue") as? String == id,
                      NSWorkspace.shared.frontmostApplication?.processIdentifier == pid,
                      let down = CGEvent(mouseEventSource: nil, mouseType: .leftMouseDown, mouseCursorPosition: p, mouseButton: .left),
                      let up = CGEvent(mouseEventSource: nil, mouseType: .leftMouseUp, mouseCursorPosition: p, mouseButton: .left) else { return false }
                down.setIntegerValueField(.mouseEventClickState, value: 1)
                up.setIntegerValueField(.mouseEventClickState, value: 1)
                down.postToPid(pid)
                up.postToPid(pid)
                return true
            }
            guard let parent = attr(item, "AXParent"), CFGetTypeID(parent) == AXUIElementGetTypeID() else { break }
            hit = (parent as! AXUIElement)
        }
        return false
    }

    // A pesquisa pode desaparecer antes de o Chromium publicar a nova URL.
    // Releia somente a janela ativa, sem repetir o clique nem alterar a busca.
    private static func verifyAntigravityRoute(_ pid: pid_t, _ id: String) -> Bool {
        let app = AXUIElementCreateApplication(pid)
        AXUIElementSetMessagingTimeout(app, 0.4)
        let deadline = Date().addingTimeInterval(4)
        while Date() < deadline {
            Thread.sleep(forTimeInterval: 0.2)
            guard NSWorkspace.shared.frontmostApplication?.processIdentifier == pid,
                  let window = attr(app, "AXFocusedWindow"),
                  CFGetTypeID(window) == AXUIElementGetTypeID() else { continue }
            var queue = [window as! AXUIElement]
            var index = 0
            while index < min(queue.count, 100) && Date() < deadline {
                let node = queue[index]
                index += 1
                if attr(node, "AXRole") as? String == "AXWebArea" {
                    if let url = attr(node, "AXURL") as? URL, url.path.lowercased() == "/c/" + id { return true }
                    continue
                }
                queue += (attr(node, "AXChildren") as? [AXUIElement]) ?? []
            }
        }
        return false
    }

    private static func selectAntigravity(_ pid: pid_t, _ id: String) -> Bool {
        let app = AXUIElementCreateApplication(pid)
        AXUIElementSetMessagingTimeout(app, 0.65)
        AXUIElementSetAttributeValue(app, "AXManualAccessibility" as CFString, kCFBooleanTrue)
        let deadline = Date().addingTimeInterval(22)
        var opened = false
        var typed = false
        var selected = false
        var search: AXUIElement?
        var pressedAt: Date?
        var candidateAt: Date?
        while Date() < deadline {
            Thread.sleep(forTimeInterval: 0.22)
            guard NSWorkspace.shared.frontmostApplication?.processIdentifier == pid else {
                if !opened && !typed && deadline.timeIntervalSinceNow > 17 { continue }
                return false
            }
            guard let window = attr(app, "AXFocusedWindow"), CFGetTypeID(window) == AXUIElementGetTypeID() else { continue }
            var queue = [window as! AXUIElement]
            var index = 0
            while index < queue.count && index < 1800 && Date() < deadline {
                let node = queue[index]
                index += 1
                let role = attr(node, "AXRole") as? String ?? ""
                if role == "AXWebArea" {
                    if let url = attr(node, "AXURL") as? URL, url.path.lowercased() == "/c/" + id { return true }
                    if selected { continue }
                }
                if !opened && role == "AXButton" {
                    if ["AXTitle", "AXDescription", "AXHelp"].contains(where: {
                        let label = (attr(node, $0) as? String ?? "").lowercased()
                            .trimmingCharacters(in: CharacterSet(charactersIn: "… ."))
                        return ["search conversations", "search for conversations", "pesquisar conversas", "pesquise conversas", "buscar conversas"].contains(label)
                    }) {
                        guard AXUIElementPerformAction(node, "AXPress" as CFString) == .success else { return false }
                        opened = true
                        break
                    }
                }
                if !typed && (role == "AXComboBox" || role == "AXTextField" || role == "AXSearchField") {
                    if ["AXPlaceholderValue", "AXDescription", "AXTitle"].contains(where: {
                        let label = (attr(node, $0) as? String ?? "").lowercased()
                            .trimmingCharacters(in: CharacterSet(charactersIn: "… ."))
                        return ["search for conversations", "search conversations", "pesquise conversas", "pesquisar conversas", "buscar conversas", "filtrar conversas"].contains(label)
                    }) {
                        let value = attr(node, "AXValue") as? String ?? ""
                        if value != id {
                            guard value.isEmpty, AXUIElementSetAttributeValue(node, "AXValue" as CFString, id as CFString) == .success else { return false }
                        }
                        search = node
                        opened = true
                        typed = true
                        break
                    }
                }
                if typed && !selected && (role == "AXList" || role == "AXListBox"),
                   let field = search, let row = exactResult(node, id) {
                    guard attr(field, "AXValue") as? String == id,
                          NSWorkspace.shared.frontmostApplication?.processIdentifier == pid else { return false }
                    // Espere a busca substituir as linhas anteriores antes de agir.
                    if candidateAt == nil { candidateAt = Date(); break }
                    if let first = pressedAt {
                        if Date().timeIntervalSince(first) > 1.2 {
                            selected = clickResult(row, id, pid, field)
                            if !selected { return false }
                        }
                    } else {
                        _ = AXUIElementPerformAction(row, "AXPress" as CFString)
                        pressedAt = Date()
                    }
                    break
                }
                if let children = attr(node, "AXChildren") as? [AXUIElement] { queue.append(contentsOf: children) }
            }
        }
        return false
    }
}
