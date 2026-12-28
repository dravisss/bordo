"""Reverse JSONL reader for local evidence. Skip large tool responses without parsing."""


def backwards(stream, cap=128 * 1024 * 1024, chunk=512 * 1024):
    end = stream.seek(0, 2)
    floor = max(0, end - cap)
    partial = b""
    while end > floor:
        start = max(floor, end - chunk)
        stream.seek(start)
        lines = (stream.read(end - start) + partial).split(b"\n")
        partial = lines[0] if len(lines[0]) < 2 * 1024 * 1024 else b""
        for line in reversed(lines[1:]):
            if b'"message"' in line:
                yield line
        end = start
    if not floor and partial:
        yield partial


from contextlib import contextmanager


@contextmanager
def open_history(path, tool):
    """Read compressed Codex rollouts without leaving decompressed history on disk."""
    import subprocess
    from collections import deque
    from io import BytesIO

    if path.is_file() or tool != "Codex":
        with path.open("rb") as stream:
            yield stream
        return
    compressed = path.with_suffix(path.suffix + ".zst")
    if compressed.is_symlink() or not compressed.is_file():
        raise FileNotFoundError(path)
    # Keep the same recent-message window without buffering large tool outputs.
    messages = deque()
    size = 0
    with subprocess.Popen(
        ["/opt/homebrew/bin/zstd", "-dc", "--", str(compressed)],
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
    ) as child:
        for line in child.stdout:
            if len(line) > 2 * 1024 * 1024 or b'"message"' not in line:
                continue
            messages.append(line)
            size += len(line)
            while size > 16 * 1024 * 1024:
                size -= len(messages.popleft())
        if child.wait() != 0:
            raise IOError("Histórico compactado ilegível.")
    with BytesIO(b"".join(messages)) as stream:
        yield stream
