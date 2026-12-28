"""Graphiti Core projection. Relate stores episode references, never transcripts."""

import os

os.environ["GRAPHITI_TELEMETRY_ENABLED"] = "false"
from datetime import datetime, timezone
from uuid import uuid5, NAMESPACE_URL
from graphiti_core.driver.relate_driver import RelateDriver
from graphiti_core.nodes import EpisodicNode, EpisodeType, EntityNode
from graphiti_core.edges import EpisodicEdge


def key(*parts):
    return str(uuid5(NAMESPACE_URL, "bordo:" + ":".join(parts)))


async def project(path, pid, rows, shared=None):
    group = key(pid)
    driver = shared or RelateDriver(str(path))
    try:
        ops = driver.episode_node_ops
        existing = await ops.get_by_entity_node_uuid(driver, group, group)
        present = {n.uuid for n in existing}
        expected = {key(pid, r["revision"]): r for r in rows}
        if present - expected.keys():
            await ops.delete_by_uuids(driver, list(present - expected.keys()), group)
        if expected.keys() - present:
            entity = EntityNode(
                uuid=group, group_id=group, name=group, labels=["Project"]
            )
            await driver.entity_node_ops.save(driver, entity)
            episodes, edges, concepts = [], [], {}
            for uid in sorted(expected.keys() - present):
                row = expected[uid]
                date = datetime.fromisoformat(row["at"])
                ep = EpisodicNode(
                    uuid=uid,
                    name=row["source"],
                    group_id=group,
                    source=EpisodeType.json,
                    source_description="Bordo · referência de sessão",
                    content=row["revision"],
                    valid_at=date,
                )
                episodes.append(ep)
                edge = EpisodicEdge(
                    uuid=key(uid, group),
                    group_id=group,
                    source_node_uuid=uid,
                    target_node_uuid=group,
                    created_at=datetime.now(timezone.utc),
                )
                edges.append(edge)
                for topic in row.get("topics", []):
                    tid = key(group, "topic", topic)
                    concepts[tid] = EntityNode(
                        uuid=tid, group_id=group, name=topic, labels=["Concept"]
                    )
                    edges.append(
                        EpisodicEdge(
                            uuid=key(uid, tid),
                            group_id=group,
                            source_node_uuid=uid,
                            target_node_uuid=tid,
                            created_at=date,
                        )
                    )
            if concepts:
                await driver.entity_node_ops.save_bulk(driver, list(concepts.values()))
            for i in range(0, len(edges), 100):
                await ops.save_bulk(driver, episodes[i : i + 100])
                await driver.episodic_edge_ops.save_bulk(driver, edges[i : i + 100])
        nodes = await ops.get_by_entity_node_uuid(driver, group, group)
        return [
            expected[n.uuid]
            for n in nodes
            if n.uuid in expected and n.content == expected[n.uuid]["revision"]
        ]
    finally:
        if shared is None:
            await driver.close()
