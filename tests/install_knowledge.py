"""Recreate the local-only model environment. Run explicitly, never at app startup."""

from pathlib import Path
import hashlib
import os
import shutil
import subprocess
import urllib.request

D = Path.home() / "Library/Application Support/BordoNext/intelligence"
FILES = [
    (
        "qwen.gguf",
        "unsloth/Qwen3-1.7B-GGUF/resolve/main/Qwen3-1.7B-Q4_K_M.gguf",
        "b139949c5bd74937ad8ed8c8cf3d9ffb1e99c866c823204dc42c0d91fa181897",
    ),
    (
        "model.onnx",
        "intfloat/multilingual-e5-small/resolve/main/onnx/model.onnx",
        "ca456c06b3a9505ddfd9131408916dd79290368331e7d76bb621f1cba6bc8665",
    ),
    (
        "tokenizer.json",
        "intfloat/multilingual-e5-small/resolve/main/onnx/tokenizer.json",
        "0b44a9d7b51c3c62626640cda0e2c2f70fdacdc25bbbd68038369d14ebdf4c39",
    ),
]


def verify(p, sha):
    with p.open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != sha:
            raise ValueError("Checksum inválido em " + p.name)


def setup():
    if shutil.disk_usage("/System/Volumes/Data").free < 20 * 1024**3:
        raise SystemExit("Espaço insuficiente.")
    if not Path("/opt/homebrew/bin/llama-completion").is_file():
        raise SystemExit("Instale llama.cpp para Apple Silicon antes de continuar.")
    os.umask(0o077)
    D.mkdir(parents=True, exist_ok=True)
    if not (D / "env/bin/python").exists():
        subprocess.run(["uv", "venv", "--python", "3.12", D / "env"], check=True)
    subprocess.run(
        [
            "uv",
            "pip",
            "install",
            "--python",
            D / "env/bin/python",
            "-r",
            Path(__file__).with_name("knowledge-requirements.txt"),
        ],
        check=True,
    )
    for name, url, sha in FILES:
        p = D / name
        if not p.exists():
            tmp = D / (name + ".install")
            with (
                urllib.request.urlopen(
                    "https://huggingface.co/" + url, timeout=90
                ) as response,
                tmp.open("wb") as f,
            ):
                shutil.copyfileobj(response, f)
            verify(tmp, sha)
            tmp.replace(p)
        verify(p, sha)


if __name__ == "__main__":
    setup()
