"""Scoped, read-only macOS sampling. Never persist command lines, file paths or raw process lists."""
from __future__ import annotations

from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path
import hashlib
import json
import os
import re
import subprocess
import tempfile
import unicodedata

HISTORY = Path.home() / "Library/Application Support/BordoEstudo3/medicoes"
LIMITS = ("RSS pode contar páginas compartilhadas e não mede pressão do sistema. CPU em % de um núcleo. "
          "O diretório atual sugere vínculo, não prova autoria. A soma inclui só processos atribuídos. "
          "Uma variação entre amostras não identifica a causa.")


def _output(*args):
    res = subprocess.run(args, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                         timeout=5, env={"LC_ALL":"C", "PATH":"/usr/bin:/bin:/usr/sbin:/sbin"})
    if res.returncode:
        raise OSError("Amostra indisponível")
    return res.stdout.decode("utf8", errors="replace")


def _ps():
    table = {}
    for line in _output("/bin/ps","-U",str(os.getuid()),"-o","pid=,ppid=,rss=,%cpu=,lstart=,comm=").splitlines():
        fields = line.split(None,9)
        if len(fields) != 10 or not all(v.isdigit() for v in fields[:3]):
            continue
        command = Path(fields[9]).name.lower()
        name = next((s for s in ("node","python","swift","clang","java","go","ruby","cargo","rustc","xcodebuild")
                     if re.fullmatch(s+r"[0-9.]*",command)), "outro")
        table[int(fields[0])] = (int(fields[1]),round(int(fields[2])/1024,2),float(fields[3]),
                                 " ".join(fields[4:9]),name)
    if not table:
        raise OSError()
    return table


def _lsof(*args):
    raw = _output("/usr/sbin/lsof","-nP","-a","-u",str(os.getuid()),*args,"-F0pn")
    pid = None
    for field in raw.split("\0"):
        field = field.lstrip("\n")
        if field.startswith("p") and field[1:].isdigit():
            pid = int(field[1:])
        elif field.startswith("n") and pid:
            yield pid, field[1:]


def _key(path):
    return unicodedata.normalize("NFC",os.path.normpath(path)).casefold()


def _roots(data):
    result = defaultdict(set)
    def add(path, pid):
        if pid and path and path.startswith("/") and path not in ("/",str(Path.home())):
            result[_key(path)].add(pid)
    for p in data["projects"]:
        for path in [p["root"],*p.get("roots",[])]:
            add(path,p["id"])
    for tree in data.get("environment",{}).get("worktrees",[]):
        if tree.get("exists") and not tree.get("orphan"):
            add(tree.get("path"),tree.get("projectId"))
    return result


def _totals(rows):
    return {"count":len(rows),
            "rssMiB":round(sum(r["rssMiB"] for r in rows),2) if rows else None,
            "cpuPercent":round(sum(r["cpuPercent"] for r in rows),1) if rows else None}


def _top(rows, count):
    rss = sorted(rows,key=lambda r:-r["rssMiB"])[:count]
    cpu = sorted(rows,key=lambda r:-r["cpuPercent"])[:count]
    return rss + [r for r in cpu if r not in rss]


def sample(roots, selected, show_unassigned):
    start = _ps()
    cwd = {pid:path for pid,path in _lsof("-d","cwd") if path.startswith("/")}
    if not cwd:
        raise OSError()
    warnings = []
    ports = defaultdict(set)
    owners = defaultdict(set)
    try:
        for pid, name in _lsof("-iTCP","-sTCP:LISTEN"):
            tail = name.rsplit(":",1)[-1]
            if tail.isdigit():
                ports[pid].add(int(tail))
                owners[int(tail)].add(pid)
    except (OSError,subprocess.TimeoutExpired):
        warnings.append("Portas TCP não confirmadas.")
        ports = None
    end = _ps()
    excluded = {os.getpid(),os.getppid()}
    while True:
        more = {pid for pid,row in end.items() if row[0] in excluded} - excluded
        if not more:
            break
        excluded.update(more)
    grouped = defaultdict(list)
    unknown = []
    observed = 0
    for pid, path in cwd.items():
        # PID alone is not identity. Require a stable start time and executable class.
        if pid in excluded or pid not in start or pid not in end or start[pid][3:] != end[pid][3:]:
            continue
        observed += 1
        here = _key(path)
        while here not in roots and here != "/":
            here = os.path.dirname(here)
        matches = roots.get(here,set())
        if matches and (len(matches) != 1 or not matches <= selected):
            continue
        _,rss,cpu,_,name = end[pid]
        row = dict(pid=pid,rssMiB=rss,cpuPercent=cpu)
        if not matches:
            if show_unassigned:
                unknown.append(row)
            continue
        project = next(iter(matches))
        listeners = None if ports is None else sorted(ports[pid])
        row.update(projectId=project,name=name,ports=listeners,attribution="diretório atual mais específico")
        if listeners and any(len(owners[port]) > 1 for port in listeners):
            row["sharedPort"] = True
        grouped[project].append(row)
    if not observed:
        raise OSError()
    try:
        pressure = {1:"normal",2:"alerta",4:"crítica"}.get(int(_output("/usr/sbin/sysctl","-n","kern.memorystatus_vm_pressure_level")))
    except (ValueError,OSError,subprocess.TimeoutExpired):
        pressure = None
    if pressure is None:
        warnings.append("Pressão da memória indisponível.")
    rows = [row for group in grouped.values() for row in group]
    projects = [dict(projectId=pid,**_totals(group)) for pid,group in grouped.items()]
    result = dict(sampledAt=datetime.now(timezone.utc).isoformat(timespec="milliseconds"),pressure=pressure,
                  totals=_totals(rows),projects=_top(projects,6),processes=_top(rows,8),
                  attributedProjects=len(projects),warnings=warnings,limits=LIMITS,
                  method="ps e lsof do usuário local, PID e início conferidos, processos sem diretório confirmado excluídos. Destaques por RSS e CPU.")
    if show_unassigned:
        result["unassigned"] = _totals(unknown)
    if not rows:
        warnings.append("Sem processos atribuídos nesta leitura. Consumo desconhecido.")
    return result


def compare(previous, current):
    if not previous:
        return {"status":"inconclusivo","reason":"Sem amostra anterior do mesmo escopo."}
    interval = (datetime.fromisoformat(current["sampledAt"]) - datetime.fromisoformat(previous["sampledAt"])).total_seconds()
    result = dict(previous=previous,intervalSeconds=round(interval,3),status="inconclusivo")
    a,b = previous["totals"],current["totals"]
    if interval <= 0 or interval > 86400 or not a["count"] or not b["count"]:
        result["reason"] = "Intervalo inválido, amostra com mais de um dia ou atribuição insuficiente."
        return result
    rss,cpu = (round(b[k]-a[k],2) for k in ("rssMiB","cpuPercent"))
    result.update(deltaRssMiB=rss,deltaCpuPoints=cpu)
    if interval < 1:
        result["reason"] = "Amostras próximas demais. Meça novamente após estabilização."
    elif rss <= 0 and cpu <= 0 and (rss < 0 or cpu < 0):
        result["status"] = "redução observada na carga atribuída, sem prova de melhora do Mac"
    elif rss >= 0 and cpu >= 0 and (rss > 0 or cpu > 0):
        result["status"] = "aumento observado na carga atribuída"
    else:
        result["reason"] = "Indicadores estáveis ou em sentidos opostos."
    return result


def measure(data, projects, global_scope, args, history=HISTORY):
    pid = args.get("projectId")
    allowed = {p["id"] for p in data["projects"] if not p.get("private") and p["id"] in projects}
    if (pid is not None and (not isinstance(pid,str) or pid not in allowed)) or not allowed:
        return {"error":"Projeto indisponível ou fora do escopo."}
    selected = {pid} if pid is not None else allowed
    roots = _roots(data)
    show_unassigned = global_scope and pid is None
    scope = "todos autorizados" if show_unassigned else sorted(selected)
    binding = [scope,sorted(selected),sorted((root,sorted(ids)) for root,ids in roots.items())]
    key = hashlib.sha256(json.dumps(binding).encode()).hexdigest()
    dest = history / (key + ".json")
    previous = None
    try:
        previous = json.loads(dest.read_text())
        if previous.get("scopeKey") != key:
            previous = None
    except (OSError,ValueError,AttributeError):
        previous = None
    try:
        current = sample(roots,selected,show_unassigned)
    except (OSError,ValueError,subprocess.TimeoutExpired):
        return dict(error="Medição atual indisponível. Não use valores anteriores como atuais.",
                    scope=scope,lastValid=previous)
    current["scope"] = scope
    for row in current["projects"]:
        project = projects[row["projectId"]]
        if project.get("name"):
            row["name"] = str(project["name"])[:100]
    for proc in current['processes']:
        proc['project']=str(projects[proc['projectId']].get('name') or proc['projectId'])[:100]
    if args.get("compare") is True:
        try:
            current["comparison"] = compare(previous,current)
        except (ValueError,KeyError,TypeError):
            current["comparison"] = {"status":"inconclusivo","reason":"Amostra anterior inválida."}
    if not current['totals']['count']:
        current['lastValid']=previous
        return current
    summary = {k:current[k] for k in ("sampledAt","totals","pressure")}
    temp_path = None
    try:
        history.mkdir(parents=True,mode=0o700,exist_ok=True)
        with tempfile.NamedTemporaryFile("w",dir=history,delete=False) as tmp:
            temp_path = Path(tmp.name)
            json.dump(dict(scopeKey=key,**summary),tmp)
        os.replace(temp_path,dest)
    except OSError:
        current["warnings"].append("Não foi possível registrar a amostra para comparação futura.")
    finally:
        if temp_path:
            temp_path.unlink(missing_ok=True)
    return current


def register_observations(tool,data,projects,global_scope,reports):
    def run(args,**kw):
        result=measure(data,projects,global_scope,args)
        reports['measurement']=result
        return json.dumps(result,ensure_ascii=False)
    tool("bordo_medir",
         "Mede agora RSS, CPU, pressão, PIDs e portas TCP no Mac. Sem projectId usa todo o escopo autorizado. "
         "Após ajuste, compare=true compara com a leitura anterior no mesmo escopo. Diferencie observações, "
         "hipóteses e um experimento reversível para testar a causa. Nenhuma intervenção é executada.",
         run,{"projectId":{"type":"string"},"compare":{"type":"boolean"}},[])
