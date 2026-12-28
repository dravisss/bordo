import Foundation

@main
struct RouteCheck {
    static func main() {
        let id = "e82ee026-bbd9-4e31-908d-3bfe22c50c77"
        func verify(_ tool: String, _ url: String, _ target: String? = nil, _ profile: String? = nil) -> Bool {
            BordoDestinos.matches(URL(string:url)!,tool:tool,id:target ?? id,profile:profile)
        }
        precondition(verify("Codex","app://localhost/thread/"+id))
        precondition(!verify("Codex","app://localhost/thread/"+id+"0"))
        precondition(!verify("Codex","app://localhost/thread/other?next="+id))
        precondition(verify("Claude","https://claude.ai/code/local_"+id,"local_"+id))
        precondition(!verify("Claude","https://claude.ai/code/local_"+id+"/other","local_"+id))
        precondition(verify("Hermes","hermes://open/foo?profile=default","foo","default"))
        precondition(!verify("Hermes","hermes://open/foo?profile=other","foo","default"))
        precondition(!verify("Hermes","hermes://open/foo?profile=other&profile=default","foo","default"))
        precondition(!verify("Hermes","hermes://open/foo","foo","default"))
        precondition(!verify("Hermes","hermes://open/bar?profile=default","foo","default"))
        let index = "file:///Applications/Hermes.app/Contents/Resources/app.asar.unpacked/dist/index.html"
        precondition(verify("Hermes",index+"#/local-abc?profile=default","local-abc","default"))
        precondition(!verify("Hermes",index+"?profile=test#/local-abc?profile=default","local-abc","default"))
        precondition(!verify("Hermes",index+"#/local-abc?profile=default","local-abc","test"))
        precondition(!verify("Hermes",index+"#/local-abc?profile=default","local-ab","default"))
        precondition(!verify("Claude","https://example.org/code/local_"+id,"local_"+id))
        precondition(!verify("Codex","app://localhost/archive/"+id))
        precondition(verify("Codex","app://-/index.html#/local/"+id))
        print("OK · ID exato, conversa, perfil e conflito de rotas")
    }
}
