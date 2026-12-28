#!/usr/bin/env python3
"""Offscreen macOS acceptance check for the real WKWebView → Python → Atlas route.

From bordo-next, after the desktop build:
    ~/.codex/resource-guard/guard.py job python3 -B tests/memory_wk.py --source
Without --source, inspect the assets of /Applications/Bordo.app. No app restart,
UI automation permission, or test server. The host is a temporary build of the
production Swift sources with launch hooks omitted and a read-only op filter.
"""
import argparse
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
MAC = ROOT / "apps/macos/Sources"
BUNDLE = Path("/Applications/Bordo.app/Contents/Resources")

# The test reads engine metadata from the actual response and checks that the
# corresponding native IDs are requested and displayed. Never print payloads.
FILTER = r'''
        if op == "sessionSummary" { qaFail("attempted-external-summary") }
        guard ["loadDataset", "queryMemory", "sessionMessages"].contains(op) else {
            resolveJS(web, token: token, rawJSON: "null")
            return
        }
        if op == "queryMemory" {
            guard body["action"] as? String == "memory.query",
                  body["projectId"] as? String == qaProject,
                  body["query"] as? String == qaQuestion else { qaFail("query-scope") }
            queryToken = token
        }
        if op == "sessionMessages" {
            guard let tool = body["tool"] as? String,
                  let sid = body["id"] as? String,
                  tool.lowercased() + ":" + sid == qaSession else { qaFail("session-scope") }
            transcriptToken = token
        }
'''

CHECK = r'''
        if token == queryToken {
            guard let reply = try? JSONSerialization.jsonObject(with: Data(rawJSON.utf8)) as? [String:Any],
                  reply["engine"] as? String == "Graphiti / Relate",
                  let answer = reply["answer"] as? String, !answer.isEmpty,
                  let hits = reply["evidence"] as? [[String:Any]], !hits.isEmpty,
                  hits.allSatisfy({ $0["projectId"] as? String == qaProject }),
                  let indexed = reply["indexed"] as? Int, indexed > 0 else { qaFail("graphiti-reply") }
            let idx = hits.indices.first { i in
                (!qaRequireModel || answer.contains("[\(i+1)]")) &&
                hits[i]["kind"] as? String == "pedido" &&
                ((hits[i]["excerpt"] as? String)?.lowercased().contains("graphiti") == true)
            }
            guard let which = idx, let uid = hits[which]["sessionId"] as? String, !uid.isEmpty,
                  let excerpt = hits[which]["excerpt"] as? String, !excerpt.isEmpty else { qaFail("citation-missing") }
            qaHit = which
            qaModel = reply["model"] as? String
            if qaRequireModel && qaModel != "Qwen3-1.7B" { qaFail("local-synthesis") }
            if !qaExpected.isEmpty && uid != qaExpected { qaFail("unexpected-session") }
            qaSession = uid
            qaExcerpt = excerpt
            qaAnswer = answer
            qaCount = hits.count
        }
        if token == transcriptToken {
            guard let rows = try? JSONSerialization.jsonObject(with: Data(rawJSON.utf8)) as? [[Any]],
                  !rows.isEmpty else { qaFail("empty-transcript") }
            qaRead = true
        }
'''

# No user-facing windows. The injected observer returns only step numbers.
SUFFIX = r'''
let app = NSApplication.shared
let delegate = BordoAppDelegate()
let qaEnv = ProcessInfo.processInfo.environment
let qaProject = qaEnv["QA_PROJECT"]!
let qaQuestion = qaEnv["QA_QUESTION"]!
let qaExpected = qaEnv["QA_SESSION"] ?? ""
let qaRequireModel = qaEnv["QA_REQUIRE_MODEL"] == "1"
var queryToken: String?
var transcriptToken: String?
var qaSession = ""
var qaExcerpt = ""
var qaAnswer = ""
var qaModel: String?
var qaHit = 0
var qaCount = 0
var qaRead = false
var step = 0

func qaFail(_ code: String) -> Never {
    print("WK_FAIL \(code) step=\(step)")
    fflush(stdout)
    exit(1)
}
let script = #"""
const byLabel = text => document.querySelector('[aria-label="' + text + '"]');
const btn = (text, root=document) => [...root.querySelectorAll('button')].find(b=>b.textContent.trim()===text);
const setValue = (el, value, type) => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),'value').set.call(el,value);
    el.dispatchEvent(new Event(type,{bubbles:true}));
};
switch (stage) {
    case 0: {
        if (!document.querySelector('main') || document.querySelector('main').textContent.includes('Carregando seu Bordo')) return stage;
        const target = btn('Assistente');
        if (!target) return stage;
        target.click();
        break;
    }
    case 1: {
        const button = document.querySelector('aside[data-bordo-assistant] [aria-label="Consultar memória local do projeto"]');
        if (!button) return stage;
        button.click();
        break;
    }
    case 2: {
        const select = byLabel("Projeto da consulta");
        if (!select) return stage;
        if (![...select.options].some(o=>o.value===pid)) return -2;
        setValue(select, pid, 'change');
        break;
    }
    case 3: {
        const input = byLabel("Pergunta sobre o projeto");
        if (!input || byLabel("Projeto da consulta").value!==pid) return stage;
        setValue(input, question, 'input');
        break;
    }
    case 4: {
        const button = byLabel("Consultar memória");
        if (!button || button.disabled) return stage;
        button.click();
        break;
    }
    case 5: {
        const popover = byLabel("Memória local do projeto");
        if (!popover || !answer || !popover.textContent.includes(answer)) return stage;
        const button = [...popover.querySelectorAll('button')].filter(b=>b.textContent.trim()==='Abrir no Atlas')[hit];
        if (!button) return stage;
        button.click();
        break;
    }
    case 6: {
        const region = byLabel('Evidência da memória');
        if (!region) return stage;
        if (region.querySelector('blockquote')?.textContent.trim()!==excerpt.trim()) return -6;
        const button = btn('Abrir sessão no Bordo',region);
        if (!button) return stage;
        button.click();
        break;
    }
    case 7: {
        if (!byLabel("Fechar sessão") || !read) return stage;
        const sid=uid.slice(uid.indexOf(':')+1);
        const found=[...document.querySelectorAll('main details p')].some(el=>el.textContent===sid);
        if (!found) return -7;
        if (![...document.querySelectorAll('main .bordo-md')].some(el=>el.textContent.toLowerCase().includes('graphiti'))) return stage;
        break;
    }
}
return stage+1;
"""#

func tick() {
    let args: [String: Any] = ["stage":step,"pid":qaProject,"question":qaQuestion,
        "answer":qaAnswer,"hit":qaHit,"excerpt":qaExcerpt,"read":qaRead,"uid":qaSession]
    delegate.centralWeb.callAsyncJavaScript(script, arguments:args, in:nil, in:.page) { result in
        guard case .success(let value) = result, let next = value as? Int else {
            qaFail("webview-evaluation")
        }
        if next < 0 { qaFail("ui-contract") }
        step = next
        if step == 8 {
            let model = qaModel == "Qwen3-1.7B" ? "Qwen3-1.7B" : "unavailable"
            print("WK_OK engine=Graphiti/Relate model=\(model) evidence=\(qaCount) answer=matched atlas=matched session=matched transcript=read")
            fflush(stdout)
            exit(0)
        }
        DispatchQueue.main.asyncAfter(deadline:.now()+0.2) { tick() }
    }
}
app.setActivationPolicy(.prohibited)
DispatchQueue.main.async {
    delegate.schemeHandler = BordoSchemeHandler(distDir: URL(fileURLWithPath:qaEnv["QA_DIST"]!, isDirectory:true))
    delegate.centralWeb = delegate.makeWebView(isPopover:false)
    delegate.centralWeb.frame = NSRect(x:0,y:0,width:1360,height:900)
    DispatchQueue.main.asyncAfter(deadline:.now()+0.3) { tick() }
    DispatchQueue.main.asyncAfter(deadline:.now()+145) { qaFail("timeout") }
}
app.run()
'''

def make_host():
    src = (MAC / "main.swift").read_text()
    src, sep, _ = src.partition("let app = NSApplication.shared")
    if not sep:
        raise SystemExit("Swift host entrypoint changed, review test harness.")
    for before, after in [
        ('Bundle.main.url(forResource: "runtime", withExtension: nil)',
         'URL(fileURLWithPath:ProcessInfo.processInfo.environment["QA_RUNTIME"]!,isDirectory:true)'),
        ("private func makeWebView(", "func makeWebView("),
        ("let cfg = WKWebViewConfiguration()", "let cfg = WKWebViewConfiguration()\n        cfg.websiteDataStore = .nonPersistent()"),
        ("web.isInspectable = true", "web.isInspectable = false"),
        ("        switch op {", FILTER + "\n        switch op {"),
        ("    private func resolveJS(_ web: WKWebView, token: String, rawJSON: String) {",
         "    private func resolveJS(_ web: WKWebView, token: String, rawJSON: String) {" + CHECK),
    ]:
        if src.count(before) != 1:
            raise SystemExit("Review Swift harness anchor " + before)
        src = src.replace(before, after)
    return src + SUFFIX


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--source", action="store_true")
    cli.add_argument("--project-id", default="bordo-next-63a3b0")
    cli.add_argument("--question", default="O que foi solicitado sobre Graphiti?", help="Must target Graphiti history.")
    cli.add_argument("--session-uid", default="")
    cli.add_argument("--allow-extract-only", action="store_true")
    args = cli.parse_args()
    if sys.platform != "darwin":
        raise SystemExit("macOS required")
    if shutil.disk_usage("/System/Volumes/Data").free < 20 * 1024**3:
        raise SystemExit("Check available disk space before compiling.")
    dist = ROOT / "apps/desktop/dist" if args.source else BUNDLE / "dist"
    runtime = ROOT / "packages/runtime" if args.source else BUNDLE / "runtime"
    if not (dist / "index.html").is_file() or not (runtime / "knowledge.py").is_file():
        raise SystemExit("Desktop assets or knowledge runtime missing.")
    if "BORDO_GRAPH_TEST_DIR" not in (runtime / "knowledge.py").read_text():
        raise SystemExit("Refusing to start without graph isolation.")
    os.umask(0o077)
    wd = Path(tempfile.gettempdir()).resolve() / "bordo-wk-memory-check"
    wd.mkdir(mode=0o700, exist_ok=False)
    try:
        (wd / "main.swift").write_text(make_host())
        state = wd / "graph"
        state.mkdir(mode=0o700)
        exe = wd / "check"
        subprocess.run(["swiftc", "-swift-version", "5", "-module-cache-path", str(wd / "module-cache"),
                        str(MAC / "Destinos.swift"), str(wd / "main.swift"), "-o", str(exe),
                        "-framework", "AppKit", "-framework", "WebKit", "-framework", "Carbon",
                        "-framework", "Quartz"], check=True, timeout=180)
        env = {k: os.environ[k] for k in ("HOME", "USER", "TMPDIR", "PATH", "LANG") if k in os.environ}
        env.update(QA_DIST=str(dist), QA_RUNTIME=str(runtime), QA_PROJECT=args.project_id,
                   QA_QUESTION=args.question.strip(), QA_SESSION=args.session_uid,
                   QA_REQUIRE_MODEL="0" if args.allow_extract_only else "1",
                   BORDO_GRAPH_TEST_DIR=str(state), GRAPHITI_TELEMETRY_ENABLED="false")
        result = subprocess.run([str(exe)], env=env, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                                timeout=160, text=True)
        for line in result.stdout.splitlines():
            if line.startswith(("WK_OK ", "WK_FAIL ")):
                print(line)
        if result.returncode or not any(line.startswith("WK_OK ") for line in result.stdout.splitlines()):
            raise SystemExit("Offscreen test failed, exit " + str(result.returncode))
        if not any(state.glob("*.relate*")):
            raise SystemExit("Isolated graph missing")
    finally:
        shutil.rmtree(wd)


if __name__ == "__main__":
    main()

