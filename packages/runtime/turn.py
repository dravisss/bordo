"""Turnos dos clientes locais. Uma linha JSON por delta e uma resposta final."""

import json
import os
import re
import signal
import subprocess as sp
import sys
import threading
from pathlib import Path as P
from collections import deque
from contextlib import contextmanager

H = P.home()
D = H / "Library/Application Support/BordoEstudo3"
bin = H / ".local/bin"
os.environ["PATH"] = str(bin) + ":/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
for k in list(os.environ):
    if k.startswith(("BORDO_", "CODEX_THREAD", "CLAUDECODE")):
        del os.environ[k]
DEFAULTS = {
    "Hermes": "deepseek-v4.1-flash",
    "Codex": "gpt-6-luna",
    "Claude": "haiku",
    "Antigravity": "gemini-helium-low",
}


def failure(message):
    for key, msg in [
        ("active writer", "Outro cliente controla esta sessão do Codex. O Bordo continua acompanhando a conversa. Para enviar por aqui, libere a sessão no outro cliente e tente novamente."),
        ("quota", "Cota esgotada."),
        ("rate limit", "Limite do provedor."),
        ("login", "Login necessário."),
        ("authentic", "Autenticação necessária."),
        ("not logged", "Faça login no aplicativo."),
        ("401", "Autenticação necessária."),
        ("not found", "Sessão ou cliente indisponível."),
        ("permission", "Permissão insuficiente."),
        ("trust", "A pasta precisa de confiança no cliente."),
        ("model", "Confira o modelo e a disponibilidade no cliente."),
        ("sessão não encontrada", "Sessão não encontrada."),
    ]:
        if key in message.lower():
            return RuntimeError(msg)
    return RuntimeError("O cliente não concluiu a solicitação.")


@contextmanager
def client(argv, cwd, **extra):
    proc = sp.Popen(
        argv,
        cwd=cwd,
        env={**os.environ, **extra},
        stdin=sp.PIPE,
        stdout=sp.PIPE,
        stderr=sp.PIPE,
        text=True,
        errors="replace",
        start_new_session=True,
    )
    errors = deque(maxlen=8)
    reader = threading.Thread(target=lambda: errors.extend(s[-512:] for s in proc.stderr), daemon=True)
    reader.start()

    def kill(sig):
        try:
            os.killpg(proc.pid, sig)
        except ProcessLookupError:
            pass
        except PermissionError:
            # macOS pode proteger um descendente mesmo após o servidor encerrar.
            if proc.poll() is None:
                proc.send_signal(sig)

    def cancel(*_):
        raise RuntimeError("Turno interrompido.")

    timer = threading.Timer(180, kill, args=(signal.SIGKILL,))
    timer.start()
    main = threading.current_thread() is threading.main_thread()
    if main:
        old = signal.signal(signal.SIGTERM, cancel)
    try:
        yield proc
        if not proc.stdin.closed:
            # EOF do app-server permite concluir a persistência antes do encerramento.
            proc.stdin.close()
            try:
                proc.wait(timeout=1)
            except sp.TimeoutExpired:
                pass
        elif proc.wait():
            reader.join(timeout=1)
            raise failure(" ".join(errors))
    finally:
        timer.cancel()
        if main:
            signal.signal(signal.SIGTERM, old)
        if proc.poll() is None:
            kill(signal.SIGTERM)
            try:
                proc.wait(timeout=1)
            except sp.TimeoutExpired:
                kill(signal.SIGKILL)
                proc.wait()


def events(proc, payload):
    proc.stdin.write(payload)
    proc.stdin.close()
    for line in proc.stdout:
        try:
            e = json.loads(line)
        except ValueError:
            continue
        if isinstance(e, dict):
            yield e


def codex(cwd, q, sid, model, delta, effort, mode, notify):
    if effort not in ("low", "medium", "high"):
        effort = "low"
    usage, parts = {}, []
    args=[str(bin / "codex"), "app-server"]
    if mode != "work":
        args.extend(["-c", "mcp_servers={}"])
    with client(args, cwd) as proc:

        def send(method, params, serial=None):
            obj = dict(method=method, params=params)
            if serial is not None:
                obj["id"] = serial
            print(json.dumps(obj), file=proc.stdin, flush=True)

        send("initialize", dict(clientInfo=dict(name="bordo", title="Bordo", version="3")), 1)
        for line in proc.stdout:
            e = json.loads(line)
            if e.get("error"):
                raise failure(str(e["error"]))
            serial, method, p = e.get("id"), e.get("method"), e.get("params", {})
            if method and serial is not None:
                print(
                    json.dumps(dict(id=serial, error=dict(code=-32601, message="Unsupported"))),
                    file=proc.stdin,
                    flush=True,
                )
            elif serial == 1:
                send("initialized", {})
                params = dict(
                    model=model,
                    cwd=cwd,
                    approvalPolicy="never",
                    sandbox="workspace-write" if mode=="work" else "read-only",
                    config={"model_reasoning_effort": effort},
                )
                if sid:
                    params["threadId"] = sid
                send("thread/resume" if sid else "thread/start", params, 2)
            elif serial == 2:
                r = e["result"]
                if r["model"] != model or (sid and sid != r["thread"]["id"]):
                    raise RuntimeError("Codex devolveu outro modelo ou sessão.")
                sid = r["thread"]["id"]
                send(
                    "turn/start",
                    dict(threadId=sid, model=model, effort=effort, input=[dict(type="text", text=q)]),
                    3,
                )
            elif p.get("threadId") != sid:
                continue
            elif method == "item/started" and p["item"]["type"] in ("commandExecution","fileChange","mcpToolCall","webSearch","dynamicToolCall"):
                notify(p["item"].get("tool") or p["item"]["type"])
            elif method == "item/agentMessage/delta":
                delta(p["delta"])
            elif method == "item/completed" and p["item"]["type"] == "agentMessage":
                parts.append(p["item"]["text"])
            elif method == "thread/tokenUsage/updated":
                usage = {
                    k: p["tokenUsage"]["last"][v]
                    for k, v in [
                        ("input_tokens", "inputTokens"),
                        ("output_tokens", "outputTokens"),
                        ("total_tokens", "totalTokens"),
                    ]
                }
            elif method == "turn/completed":
                if p["turn"]["status"] != "completed":
                    raise failure(str(p["turn"].get("error")))
                return "\n\n".join(parts), sid, usage
    raise RuntimeError("O Codex encerrou antes de concluir o turno.")


def run(x):
    if x.get("tool")=="Hermes" or "projectIds" not in x or x.get("delegated") or x.get("access")=="work":
        return client_round(x)
    from agent_exchange import Exchange
    from bordo_adapter import load_dataset
    exchange=Exchange(load_dataset(),x["projectIds"])
    payload=dict(x,text=exchange.prompt()+x["text"])
    for step in range(5):
        exchange.pending=''
        reply=client_round(payload,exchange)
        exchange.record(reply)
        next_text=exchange.parse(reply["text"])
        if next_text is None:return exchange.finish(reply)
        if not reply.get("id") or step==4:raise RuntimeError("Consulta incompleta. Delimite a pergunta ou abra o Hermes para continuar.")
        if x.get("stream"):
            print(json.dumps(dict(tool=x['tool'],delta="",toolCall=dict(id="local-"+str(step),name=exchange.calls[-1]))),flush=True)
        payload=dict(x,text=next_text,id=reply["id"])
    raise RuntimeError("Limite de consultas atingido.")

def validate_workspace(x,cwd,mode,data):
    ids=x.get("projectIds")
    if not isinstance(ids,list) or len(ids)!=1 or not isinstance(ids[0],str):
        raise RuntimeError("Escolha um único projeto local antes de usar arquivos.")
    project=next((p for p in data["projects"] if p["id"]==ids[0]),None)
    if not project or project.get("private") or project.get("status")=="archived":
        raise RuntimeError("Projeto indisponível. Atualize o índice antes de continuar.")
    root=P(project["root"])
    requested=P(cwd)
    if not root.is_absolute() or root.resolve()!=root or requested.resolve()!=requested or not requested.is_relative_to(root):
        raise RuntimeError("A pasta da conversa não pertence ao projeto selecionado. Abra uma nova conversa ou use somente contexto.")
    if x.get("delegated") and (requested!=root or mode=="work"):
        raise RuntimeError("A delegação exige a pasta revisada e não autoriza editar o original.")
    for other in data["projects"]:
        if other["id"]==ids[0]:continue
        for folder in [other["root"],*other.get("roots",[])]:
            path=P(folder)
            if path.is_absolute() and requested.is_relative_to(path) and (path.is_relative_to(root) or other.get("private")):
                raise RuntimeError("A pasta está vinculada a outro projeto. Confira o escopo.")

def client_round(x,exchange=None):
    usage = {}
    tool = x["tool"]
    q = x["text"].strip()
    sid = x.get("id", "")
    cwd = (x.get("cwd") or str(H / "Apps/Bordo")) if x.get("globalScope") else x.get("cwd")
    if not cwd: raise RuntimeError("Selecione uma pasta local para este projeto.")
    if not q or len(q) > 50000:
        raise RuntimeError("Use de 1 a 50.000 caracteres.")
    db = json.loads((D / "acervo.json").read_text())
    rec = None
    if sid:
        rec = next((s for s in db["sessions"] if s["tool"] == tool and s["id"] == sid), None)
        if rec:
            cwd = rec["cwd"]
            if tool == "Antigravity" and not rec.get("cli"):
                raise RuntimeError("Sessão exclusiva do Desktop.")
    roots = [p["root"] for p in db["projects"]] + [str(H / "Apps/Bordo")]
    external = (
        tool == "Claude"
        and rec
        and rec.get("external")
        and not rec.get("desktopOnly")
        and P(cwd).resolve() == P(cwd)
        and str(P(cwd)).startswith(str(H) + "/")
    )
    if not external and not any(
        str(P(cwd).resolve()) == r or str(P(cwd).resolve()).startswith(r + "/") for r in roots
    ):
        raise RuntimeError("Pasta não indexada.")
    if not P(cwd).is_dir():
        raise RuntimeError("Pasta ausente.")
    if sid and not re.fullmatch(r"[a-zA-Z0-9_.][a-zA-Z0-9_:./-]{0,175}", sid):
        raise RuntimeError("ID inválido")
    if tool not in DEFAULTS:
        raise RuntimeError("Harness inválido.")
    model = x.get("model") or DEFAULTS[tool]
    if not isinstance(model, str) or not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,127}", model):
        raise RuntimeError("Modelo inválido.")
    streaming = x.get("stream") is True
    effort = x.get("effort") if x.get("effort") in ("low", "medium", "high") else "low"

    def delta(text):
        if streaming and isinstance(text, str) and text:
            def emit(part):print(json.dumps(dict(delta=part,tool=tool),ensure_ascii=False),flush=True)
            if exchange:exchange.stream(text,emit)
            else:emit(text)

    mode=x.get("access","context")
    if mode not in ("context","inspect","work"):
        raise RuntimeError("Modo de ferramentas inválido.")
    if x.get("globalScope") or external:
        mode="context"
    if mode!="context" or x.get("delegated"):
        from bordo_adapter import load_dataset
        validate_workspace(x,cwd,mode,load_dataset())
    if mode!="context" and P(cwd).resolve()!=P(x["cwd"]).resolve():
        raise RuntimeError("A conversa usa outra pasta. Abra uma nova conversa no projeto escolhido.")
    refs,proposals=[],[]
    reports={}
    used=[]
    metrics=None
    def notify(name):
        name=re.sub(r"[^a-zA-Z0-9_./:-]", "", str(name))[:70] or "tool"
        used.append(name)
        if streaming:
            print(json.dumps(dict(tool=tool,delta="",toolCall=dict(id=str(len(used)),name=name))),flush=True)
    answer = ""
    if tool == "Codex":
        answer, sid, usage = codex(cwd, q, sid, model, delta, effort, mode, notify)
    elif tool == "Claude":
        args = [
            str(bin / "claude"),
            "-p",
            "--model",
            model,
            "--output-format",
            "stream-json",
            "--verbose",
            "--include-partial-messages",
            "--permission-mode", "acceptEdits" if mode=="work" else "dontAsk",
        ] + ([] if mode=="work" else ["--tools", "Read,Glob,Grep" if mode=="inspect" else "", "--strict-mcp-config"]) + (["--resume", sid] if sid else [])
        with client(args, cwd) as proc:
            for e in events(proc, q):
                if e.get("type") == "stream_event":
                    block=e["event"].get("content_block") or {}
                    if block.get("type") in ("tool_use","server_tool_use"):
                        notify(block.get("name"))
                    part = e["event"].get("delta") or {}
                    if part.get("type") == "text_delta":
                        delta(part["text"])
                elif e.get("type") == "result":
                    if e.get("is_error"):
                        raise failure(str(e.get("result")))
                    answer, sid = e["result"], e["session_id"]
                    usage = e.get("usage") or {}
                    usage["estimated_cost_usd"] = e.get("total_cost_usd")
    elif tool == "Hermes":
        prof, sep, key = sid.partition("/") if sid else (".hermes", "/", "")
        if not sep or prof in (".", "..") or "/" in key or key.startswith("-"):
            raise RuntimeError("Perfil inválido.")
        args = [
            str(H / ".hermes/hermes-agent/venv/bin/python"),
            "-I",
            "-B",
            str(P(__file__).resolve().with_name("hermes_local.py")),
        ]
        with client(args, cwd, BORDO_HERMES_PROFILE=prof) as proc:
            payload=dict(text=q, key=key, model=model, stream=streaming, access=mode)
            if "projectIds" in x and not (x.get("delegated") and mode=="context"):
                payload["projectIds"]=x["projectIds"]
            for e in events(proc, json.dumps(payload)):
                if "called" in e:
                    notify(e["called"])
                elif "delta" in e:
                    delta(e["delta"])
                elif "text" in e:
                    metrics=e.get("metrics")
                    reports=e.get("reports",{})
                    refs,proposals=e.get("references",[]),e.get("proposals",[])
                    answer, sid, usage = e["text"], prof + "/" + e["id"], e.get("usage", {})
    elif tool == "Antigravity":
        args = (
            [
                "/opt/homebrew/bin/agy",
                "--sandbox",
                "--mode", "accept-edits" if mode=="work" else "plan",
                *(["--disable-slash-commands"] if mode=="context" else []),
                "--output-format",
                "stream-json",
                "--model",
                model,
            ]
            + (["--conversation", sid] if sid else [])
            + ["--print", q]
        )
        with client(args, cwd) as proc:
            for e in events(proc, ""):
                step = e.get("step_update") or {}
                if step.get("step_type") not in (None,"agent_response","user_input","thinking","planner_response","user_request","checkpoint","notify_user","task_boundary") and not step.get("text_delta"):
                    name=step.get("step_type")
                    if not used or used[-1]!=name: notify(name)
                if step.get("step_type") == "agent_response":
                    delta(step.get("text_delta"))
                    usage = step.get("usage") or usage
                elif e.get("event") == "result":
                    r = e["result"]
                    if r.get("status") != "SUCCESS":
                        raise failure(str(r.get("error")))
                    answer, sid = r["response"], r["conversation_id"]
                    usage = r.get("usage") or usage
                elif e.get("event") == "error":
                    raise failure(str(e.get("error")))

    if not isinstance(answer, str) or not answer.strip():
        raise RuntimeError("Sem resposta legível.")
    allowed = ("input_tokens", "output_tokens", "estimated_cost_usd", "total_tokens")
    return dict(
        text=answer[:80000], reports=reports, references=refs, proposals=proposals, toolsUsed=used, access=mode, metrics=metrics,
        id=sid,
        tool=tool,
        model=model,
        usage={k: v for k, v in usage.items() if k in allowed},
    )


if __name__ == "__main__":
    try:
        print(json.dumps(run(json.load(sys.stdin)), ensure_ascii=False), flush=True)
    except RuntimeError as e:
        print(json.dumps({"error": str(e)}))
    except Exception as e:
        print(json.dumps({"error": "Não foi possível ler a resposta · " + type(e).__name__}))
