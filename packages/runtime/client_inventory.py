"""Read only aggregate source metadata. Raw counts include unindexed records."""
import sqlite3
from pathlib import Path
from datetime import datetime, timezone

def inventory(agent):
    home=Path.home()
    result=dict(records=0,sources=0,unreadable=0,checkedAt=datetime.now(timezone.utc).isoformat())
    if agent=='Claude':
        base=home/'.claude/projects'
        desktop=home/'Library/Application Support/Claude/claude-code-sessions'
        for directory,key in [(base,'records'),(desktop,'desktopLinks')]:
            try:
                if directory.is_symlink() or not directory.is_dir(): continue
                result[key]=0
                for f in directory.glob('*/*.jsonl' if directory==base else '**/local_*.json'):
                    if f.is_file() and f.resolve().is_relative_to(directory.resolve()):
                        result[key]+=1
                if directory==base: result['sources']=1
            except OSError: result['unreadable']+=1
    else:
        if agent=='Codex':
            files,table=[home/'.codex/state_5.sqlite'],'threads'
        elif agent=='Hermes':
            files,table=[home/'.hermes/state.db',*home.glob('.hermes/profiles/*/state.db')],'sessions'
        elif agent=='Antigravity':
            files,table=home.glob('.gemini/antigravity*/conversation_summaries.db'),'conversation_summaries'
        else: return None
        for file in files:
            try:
                if not file.is_file() or not file.resolve().is_relative_to(home.resolve()): continue
                db=sqlite3.connect(file.as_uri()+'?mode=ro',uri=True,timeout=.25)
                try:
                    db.execute('pragma query_only=1')
                    result['records']+=db.execute('select count(*) from '+table).fetchone()[0]
                    result['sources']+=1
                finally: db.close()
            except (OSError,sqlite3.Error): result['unreadable']+=1
    return result
