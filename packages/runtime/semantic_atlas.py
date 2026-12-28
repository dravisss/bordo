"""Read a one-shot, local semantic snapshot. Never initiate inference here."""

import asyncio
from datetime import datetime
import json
import sqlite3
from contextlib import closing
from collections import Counter
from knowledge import STATE, ROOT, digest, rows_for


def semantic_links(data, coverage, extras=None, health=None, include_rejected=False):
    path = STATE / "semantic.json"
    if not path.is_file():
        return []
    snapshot = json.loads(path.read_text())
    # A restored snapshot may predate a revocation. Fail closed on policy changes.
    policy = ROOT / "revoked.sqlite"
    if not policy.is_file():
        return []
    with closing(sqlite3.connect(policy.as_uri() + "?mode=ro", uri=True)) as con:
        if (
            digest(sorted(x[0] for x in con.execute("SELECT id FROM denied")))
            != snapshot["policy"]
        ):
            return []
    counts = Counter(p["id"] for p in data["projects"])
    projects = {
        p["id"]: p
        for p in data["projects"]
        if counts[p["id"]] == 1
        and p.get("private") is False
        and p.get("status") == "active"
    }
    from live_memory import overlay
    dynamic = extras is not None and overlay(data,snapshot,extras,health)
    referenced = {ref["pid"] for ref in snapshot["refs"].values() if ref["uid"]}
    sessions = {
        (pid, r["sessionId"]): r["revision"]
        for pid in referenced & projects.keys()
        for r in rows_for(data, pid)
    }
    redirects=data.get('projectRedirects',{})
    for prev,dest in redirects.items():
        if dest in projects and prev in referenced:
            for row in rows_for(data,dest):
                sessions[prev,row['sessionId']]=digest(prev,row['sessionId'],row['at'],row['excerpt'])
    if extras is not None and snapshot.get("recovered"):
        from atlas_recovery import recovered

        found = {s["uid"]:s for s in extras} if dynamic else recovered(data, snapshot)
        from curation import visible
        found={uid:s for uid,s in found.items() if visible(s)}
        for uid, s in found.items():
            sessions[s["projectId"], uid] = snapshot["recovered"][uid]["stamp"]
        if not dynamic: extras.extend(found.values())
    refs = {}
    for k, ref in snapshot["refs"].items():
        pid, uid = ref["pid"], ref["uid"]
        origin=pid
        pid=redirects.get(pid,pid)
        if pid not in projects:
            continue
        p = projects[pid]
        revision = (
            sessions.get((origin, uid))
            if uid
            else digest(p["name"], p.get("tags"), p.get("nextStep"), p.get("context"))
        )
        if revision == ref["rev"]:
            refs[k] = dict(project=pid, session=uid, at=ref["at"])
            item = coverage.setdefault(
                pid, dict(sessions=0, terms=Counter(), at=snapshot["at"])
            )
            if k.startswith("live:"): item["at"]=health.get("at",ref["at"]) if health else ref["at"]
            if uid and ref.get("read"):
                item["sessions"] += 1
                if ref.get("analysis"):
                    item.setdefault("stories", []).append(
                        dict(uid=uid, at=ref["at"], blocks=ref["analysis"])
                    )
            if not uid or ref.get("read"):
                item["terms"].update(ref.get("terms", []))
    for transition in snapshot.get("changes", []):
        a, b = (refs.get(transition[k]) for k in ("a", "b"))
        if not a or not b or a["project"] != b["project"]:
            continue
        coverage[a["project"]].setdefault("changes", []).append(
            dict(transition, a=a["session"], b=b["session"])
        )
    for item in coverage.values():
        if "changes" in item:
            item["changes"].sort(key=lambda r: r["end"], reverse=True)
        if "stories" in item:
            item["stories"].sort(key=lambda r: r["at"], reverse=True)
        item["terms"] = [t for t, _ in item["terms"].most_common(5)]
    links = []
    for link in snapshot["links"]:
        a, b = refs.get(link["a"]), refs.get(link["b"])
        if not a or not b or a == b:
            continue
        links.append(
            dict(
                left=a,
                right=b,
                label=link["label"],
                question=link["question"],
                evidence=link["evidence"],
                reviewed=link.get("reviewed", False),
            )
        )
    # One Graphiti episode mentions both projects, their threads and the
    # shared concept. The private evidence remains outside the projection.
    from knowledge_graph import project

    rows = []
    for link in links:
        topics = {link["label"]}
        for endpoint in (link["left"], link["right"]):
            topics.add("project-" + digest(endpoint["project"]))
            if endpoint["session"]:
                topics.add("thread-" + digest(endpoint["session"]))
        rows.append(
            dict(
                revision=digest(link),
                source="semantic",
                at=max(
                    (link[k]["at"] for k in ("left", "right") if link[k]["session"]),
                    key=lambda t: datetime.fromisoformat(t),
                    default=snapshot["at"],
                ),
                topics=sorted(topics),
            )
        )
    visible = {
        row["revision"]
        for row in asyncio.run(
            project(STATE / "semantic.relate", "semantic-atlas-v1", rows)
        )
    }
    verified=[link for link in links if digest(link) in visible]
    from shared_memory import reviews,link_id
    decisions=reviews()
    verified=[dict(link,verdict=decisions[link_id(link)]) if link_id(link) in decisions else link for link in verified
              if include_rejected or decisions.get(link_id(link))!='reject']
    if health:
        with_source={pid for pid,_ in sessions}
        suggestions={link[a]["project"] for link in verified for a,b in (("left","right"),("right","left"))
            if not link[a]["session"] and link[b]["session"]} - with_source
        health["suggested"]=len(suggestions)
    return verified
