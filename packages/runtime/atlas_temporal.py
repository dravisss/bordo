"""One-shot typed Graphiti projection; no network, prompts, transcripts or raw titles."""

from knowledge_graph import (
    key,
    RelateDriver,
    EntityNode,
    EpisodicNode,
    EpisodeType,
    EpisodicEdge,
)
from graphiti_core.edges import EntityEdge
from datetime import datetime, timezone
from knowledge import digest
import asyncio, json, sys
from pathlib import Path


async def project(snapshot, path):
    group = key("semantic-v3", snapshot["at"])
    nodes = {}
    episodes = {}
    edges = {}
    mentions = {}

    def entity(kind, uid):
        ident = key(group, kind, uid)
        if ident not in nodes:
            nodes[ident] = EntityNode(
                uuid=ident,
                name=kind + "-" + digest(uid)[:20],
                labels=[kind],
                group_id=group,
            )
        return ident

    def relate(a, b, kind, ep, at, fact):
        ident = key(group, a, b, kind, ep)
        edges[ident] = EntityEdge(
            uuid=ident,
            created_at=datetime.now(timezone.utc),
            group_id=group,
            source_node_uuid=a,
            target_node_uuid=b,
            name=kind,
            fact=fact,
            episodes=[ep],
            valid_at=at,
            reference_time=at,
        )

    def episode(ident, at, kind, targets):
        ep = key(group, ident)
        episodes[ep] = EpisodicNode(
            uuid=ep,
            name=kind,
            group_id=group,
            source=EpisodeType.json,
            source_description="Bordo · referência local",
            content=ident,
            valid_at=at,
        )
        for target in set(targets):
            u = key(ep, target)
            mentions[u] = EpisodicEdge(
                uuid=u,
                group_id=group,
                source_node_uuid=ep,
                target_node_uuid=target,
                created_at=at,
            )
        return ep

    refs = snapshot["refs"]

    def endpoint(r):
        return entity("Thread", r["uid"]) if r["uid"] else entity("Project", r["pid"])

    contexts = {}
    for ref, r in refs.items():
        pid = entity("Project", r["pid"])
        thread = endpoint(r)
        last = None
        for block in r.get("analysis", []):
            at = datetime.fromisoformat(block["at"].replace("Z", "+00:00"))
            ident = digest(ref, block)
            step = entity("Context", ident)
            contexts[ref, block.get("ordinal"), block["at"]] = step
            ep = episode(ident, at, "context", [pid, thread, step])
            relate(
                thread,
                pid,
                "SUGGESTED_PROJECT"
                if r["uid"] in snapshot["recovered"]
                else "IN_PROJECT",
                ep,
                at,
                digest(r["rev"]),
            )
            relate(thread, step, "HAS_CONTEXT", ep, at, ident)
            if block.get("decision"):
                decision = entity("DecisionSignal", digest(block["decision"], ref))
                relate(step, decision, "DISCUSSES_DECISION", ep, at, ident)
            for term in block.get("tags", [])[:3]:
                relate(step, entity("Concept", term), "DISCUSSES", ep, at, ident)
            if last:
                relate(last, step, "NEXT_CONTEXT", ep, at, ident)
            last = step
    for c in snapshot.get("changes", []):
        a = contexts[c["a"], c["first"], c["start"]]
        b = contexts[c["b"], c["last"], c["end"]]
        at = datetime.fromisoformat(c["end"])
        ep = episode(digest(c), at, "transition", [a, b])
        relate(a, b, "TEMPORAL_" + c["kind"].upper(), ep, at, digest(c))
    for l in snapshot["links"]:
        a, b = (refs[l[k]] for k in "ab")
        at = max(
            datetime.fromisoformat(x.replace("Z", "+00:00"))
            for x in (l.get("dates") or [r["at"] for r in (a, b) if r["uid"]])
        )
        src, dst = endpoint(a), endpoint(b)
        ep = episode(
            digest(l),
            at,
            "relation",
            [src, dst, entity("Project", a["pid"]), entity("Project", b["pid"])],
        )
        relate(src, dst, l.get("type", "RELATED_CANDIDATE"), ep, at, digest(l))
    d = RelateDriver(str(path))

    async def bulk(ops, values):
        data = list(values.values())
        for i in range(0, len(data), 250):
            await ops.save_bulk(d, data[i : i + 250])

    try:
        await bulk(d.entity_node_ops, nodes)
        await bulk(d.episode_node_ops, episodes)
        await bulk(d.episodic_edge_ops, mentions)
        await bulk(d.entity_edge_ops, edges)
    finally:
        await d.close()
    d = RelateDriver(str(path))
    try:
        back = await d.entity_edge_ops.get_by_uuids(d, list(edges), group)
        source = await d.episode_node_ops.get_by_uuids(d, list(episodes), group)
        assert {n.uuid: n.content for n in source} == {
            k: v.content for k, v in episodes.items()
        }
        assert {
            e.uuid: (e.name, e.fact, e.source_node_uuid, e.target_node_uuid)
            for e in back
        } == {
            k: (v.name, v.fact, v.source_node_uuid, v.target_node_uuid)
            for k, v in edges.items()
        }
        assert all(e.valid_at and e.episodes for e in back)
        print("verified", len(nodes), len(episodes), len(back), flush=True)
        return dict(
            group=group, nodes=len(nodes), episodes=len(episodes), edges=len(back)
        )
    finally:
        await d.close()


if __name__ == "__main__":
    snap = json.load(open(sys.argv[1]))
    snap["typed"] = asyncio.run(project(snap, Path(sys.argv[2]).resolve()))
    Path(sys.argv[1]).write_text(json.dumps(snap, ensure_ascii=False))
