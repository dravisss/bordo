"""Local ONNX multilingual E5. Tokenization and encoding never use a hub client."""

from functools import lru_cache
from knowledge import ROOT
import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer


@lru_cache(maxsize=1)
def model():
    opts = ort.SessionOptions()
    opts.intra_op_num_threads = 2
    opts.inter_op_num_threads = 1
    tok = Tokenizer.from_file(str(ROOT / "tokenizer.json"))
    tok.enable_padding(pad_id=1, pad_token="<pad>")
    tok.enable_truncation(max_length=128)
    return tok, ort.InferenceSession(
        str(ROOT / "model.onnx"), opts, providers=["CPUExecutionProvider"]
    )


def encode(texts):
    tok, session = model()
    for start in range(0, len(texts), 8):
        batch = tok.encode_batch(texts[start : start + 8])
        ids = np.asarray([s.ids for s in batch], dtype="int64")
        mask = np.asarray([s.attention_mask for s in batch], dtype="int64")
        hidden = session.run(
            None,
            dict(input_ids=ids, attention_mask=mask, token_type_ids=np.zeros_like(ids)),
        )[0]
        pooled = (hidden * mask[:, :, None]).sum(axis=1) / mask.sum(axis=1)[:, None]
        yield from (pooled / np.linalg.norm(pooled, axis=1, keepdims=True)).astype(
            "float32"
        )


def rank(db, rows, question):
    db.execute("CREATE TABLE IF NOT EXISTS vectors(id TEXT PRIMARY KEY,vec BLOB)")
    missing = []
    cache = {}
    for item in rows:
        k = item["revision"]
        row = db.execute("SELECT vec FROM vectors WHERE id=?", (k,)).fetchone()
        if row:
            cache[k] = np.frombuffer(row[0], dtype="float32")
        else:
            missing.append(item)
    vectors = encode(
        ["query: " + question] + ["passage: " + r["excerpt"][:380] for r in missing]
    )
    q = next(vectors)
    with db:
        for item, vector in zip(missing, vectors):
            k = item["revision"]
            db.execute(
                "INSERT OR REPLACE INTO vectors VALUES (?,?)", (k, vector.tobytes())
            )
            cache[k] = vector
    return {k: float(q @ v) for k, v in cache.items()}
