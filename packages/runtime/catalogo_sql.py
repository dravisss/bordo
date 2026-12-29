"""Lê bases locais sem criar journals no diretório do cliente."""
import sqlite3
from contextlib import closing

def query(path, sql, params=()):
    if not path.is_file():
        return []
    uri = path.as_uri() + '?mode=ro'
    def rows(url):
        with closing(sqlite3.connect(url, uri=True, timeout=.4)) as db:
            return db.execute(sql, params).fetchall()
    try:
        return rows(uri)
    except sqlite3.OperationalError:
        # SQLite do macOS pode recusar um banco WAL já fechado, sem -shm.
        # Somente o catálogo estável e sem transações auxiliares admite esta leitura.
        if path.name not in ('conversation_summaries.db','bordo.sqlite3','store.sqlite','search.sqlite'):
            return []
        def stable():
            if any(path.with_name(path.name + suffix).exists() for suffix in ('-wal','-journal','-shm')):
                return None
            s=path.stat()
            return s.st_ino,s.st_size,s.st_mtime_ns
        try:
            version=stable()
            if not version:
                return []
            result=rows(uri+'&immutable=1')
            return result if version==stable() else []
        except (OSError,sqlite3.Error):
            return []
    except sqlite3.Error:
        return []
