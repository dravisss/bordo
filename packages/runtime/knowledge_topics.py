"""Controlled concepts extracted from authorized local session metadata only."""

import asyncio
from collections import defaultdict
from datetime import datetime, timezone
import re
from knowledge import STATE, allowed, dataset, rows_for, norm

CONCEPTS = {
    "Graphiti": r"graphiti|grafo temporal",
    "Convex": r"convex",
    "Worktrees": r"worktrees?|arvores? secundarias?",
    "Design system": r"design system|shadcn|biblioteca de componentes",
    "Chat com agentes": r"assistant-ui|copilotkit|composer|chat com agentes",
    "Modelos locais": r"ollama|llama\.cpp|mlx|gguf",
    "Acessibilidade": r"acessibilidade|accessibility|acessivel",
    "Autenticação": r"login|oauth|autenticacao",
    "Supabase": r"supabase",
    "PostgreSQL": r"postgres(?:ql)?",
    "Mapas": r"atlas|mapa de projetos|mapa interativo",
    "Telemetria": r"telemetria|observabilidade|prometheus",
    "MCP": r"mcp",
    "Skills": r"skills?",
    "Automação": r"rotina automatica|agendamento|automacao",
    "React": r"react|typescript",
    "Histórico de sessões": r"historico (?:das |de )?(?:sessoes|conversas)",
    "Vínculos entre projetos": r"relacoes entre projetos|grafo de projetos",
    "Orquestração": r"orquestra(?:r|cao|dor)",
    "WebKit": r"wkwebview|webkit",
    "Entrega contínua": r"github actions|ci/cd|coolify|netlify",
    "Conhecimento": r"embeddings?|vetoria[il]s?|base de conhecimento",
}
PATTERNS = {k: re.compile(r"\b(?:" + v + r")\b") for k, v in CONCEPTS.items()}


def tags(text):
    text = norm(text)
    return [k for k, p in PATTERNS.items() if p.search(text)]


def neighbors(req):
    pid = req.get("projectId")
    data = dataset()
    allowed(data, pid)
    until = (
        datetime.fromisoformat(req["valid_at"])
        if req.get("valid_at")
        else datetime.now(timezone.utc)
    )
    grouped = projection(data, {p["id"] for p in data["projects"] if p.get("private") is False})
    links = []

    def eligible(project_id):
        return [
            e for e in grouped[project_id] if datetime.fromisoformat(e["at"]) <= until
        ]

    source = eligible(pid)
    for target in list(grouped):
        if target == pid:
            continue
        candidates = []
        for a in source:
            for b in eligible(target):
                common = sorted(set(a["topics"]) & set(b["topics"]))
                if common:
                    candidates.append(
                        dict(
                            source=pid,
                            target=target,
                            topics=common,
                            sourceSession=a["sessionId"],
                            targetSession=b["sessionId"],
                            at=max(a["at"], b["at"]),
                        )
                    )
        if candidates:
            links.append(max(candidates, key=lambda l: (len(l["topics"]), l["at"])))
    fresh = dataset()
    allowed(fresh, pid)
    live = {
        (s["projectId"], s["uid"]) for s in fresh["sessions"] if not s.get("archived")
    }
    visible = {p["id"] for p in fresh["projects"] if not p.get("private")}
    links = [
        l
        for l in links
        if l["target"] in visible
        and (pid, l["sourceSession"]) in live
        and (l["target"], l["targetSession"]) in live
    ]
    return dict(
        links=sorted(links, key=lambda l: (len(l["topics"]), l["at"]), reverse=True)[
            :12
        ],
        coverage="Graphiti · temas de sessões por data de atualização. Afinidades sugeridas, sem dependência confirmada.",
    )


def projection(data, scope):
    pids = {s["projectId"] for s in data["sessions"]}
    grouped = defaultdict(list)
    for p in data["projects"]:
        if p["id"] in scope and p["id"] in pids:
            for r in rows_for(data, p["id"]):
                r["topics"] = tags(r["excerpt"])
                if r["topics"]:
                    grouped[p["id"]].append(r)
    from knowledge_graph import project

    async def read():
        from graphiti_core.driver.relate_driver import RelateDriver

        db = RelateDriver(str(STATE / "topics.relate"))
        try:
            for group, rows in grouped.items():
                grouped[group] = await project(None, group, rows, db)
        finally:
            await db.close()

    asyncio.run(read())
    return grouped


def universe():
    """Read one verified Graphiti projection for all eligible Atlas projects."""
    from collections import Counter

    def scope(data):
        ids = Counter(p["id"] for p in data["projects"])
        return {p["id"] for p in data["projects"] if ids[p["id"]] == 1
                and p.get("private") is False and p.get("status") != "archived"}

    data = dataset()
    visible = scope(data)
    groups = projection(data, visible)
    fresh = dataset()
    visible &= scope(fresh)
    now = datetime.now(timezone.utc)
    mentions = []
    for pid in sorted(visible & groups.keys()):
        revisions = {r["revision"] for r in rows_for(fresh, pid)}
        for row in groups[pid]:
            if row["revision"] in revisions and datetime.fromisoformat(row["at"]) <= now:
                mentions.append(dict(project=pid, session=row["sessionId"],
                                     topics=row["topics"], at=row["at"]))
    from semantic_atlas import semantic_links
    health={}
    try:
        coverage={}
        extras=[]
        links = semantic_links(fresh,coverage,extras,health)
    except Exception:
        links = None
        extras=[]
        coverage={}
    if health: health["curation"]=dict(Counter(s.get("memoryKind","work") for s in fresh["sessions"] if s["projectId"] in visible))
    return dict(projects=sorted(visible), mentions=mentions, engine="Graphiti / Relate", semantic=links,coverage=coverage,recovered=extras,health=health or None)
