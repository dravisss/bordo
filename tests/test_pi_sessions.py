import json, sqlite3, sys, tempfile, unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'packages/runtime'))
import pi_sessions as pi
from unittest.mock import patch

class PiSources(unittest.TestCase):
    sid='12345678-1234-1234-1234-123456789abc'

    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.home=Path(tmp.name).resolve()

    def test_cli_active_branch_append_reset(self):
        root=self.home/'.pi/agent/sessions/--project--'
        root.mkdir(parents=True)
        log=root/('date_'+self.sid+'.jsonl')
        def add(key,parent,text):
            return json.dumps(dict(id=key,parentId=parent,type='message',timestamp='2026-12-01T15:00:00Z',
                message=dict(role='user',content=[dict(type='thinking',text='omit'),dict(type='text',text=text)])))+'\n'
        start=json.dumps(dict(type='session',id=self.sid,cwd=str(self.home)))+'\n'+add('a',None,'request')
        log.write_text(start+add('b','a','old')+add('c','a','current')+'{')
        with patch.object(pi,'history',wraps=lambda uid: next(pi.cli(self.home,uid))[1]):
            uid='cli:'+self.sid
            rows,cursor,more,reset=pi.delta(uid,{},0)
            self.assertEqual([x[3] for x in rows],['request','current'])
            self.assertFalse(reset or more)
            self.assertEqual(pi.delta(uid,cursor,0)[0],[])
            log.write_text(start+add('c','a','current')+add('d','c','next'))
            self.assertEqual(pi.delta(uid,cursor,0)[0][0][-1],'next')
            log.write_text(start+add('z','a','changed'))
            self.assertTrue(pi.delta(uid,cursor,0)[3])
        self.assertEqual(pi.history('cli:../../oops',self.home),[])
        moved=self.home/'outside'
        log.rename(moved);log.symlink_to(moved)
        self.assertFalse(list(pi.cli(self.home)))

    def test_authorship_deletion(self):
        d=self.home/'Library/Application Support/Pi/pis/default'
        server=d/'server';worker=d/'workers'/self.sid
        server.mkdir(parents=True);worker.mkdir(parents=True)
        with sqlite3.connect(server/'store.sqlite') as db:
            db.executescript('''create table "pi.sessions.store:pi.sessions.agents"(agentThing,session);
            create table "pi.sessions.store:pi.sessions.conversations"(agentThing,conversation,location,name,lastActivityAt,archived,subagent,model);
            create table "pi.things.store:pi.things.things"(thing,archivedAt);
            insert into "pi.things.store:pi.things.things" values(1,0);
            insert into "pi.sessions.store:pi.sessions.conversations" values(1,'1','{"folder":"/project"}','main',1000,0,0,'{}');''')
            db.execute('insert into "pi.sessions.store:pi.sessions.agents" values(1,?)',(self.sid,))
        with sqlite3.connect(worker/'store.sqlite') as db:
            db.execute('create table "pi.harness.durable:entries"(id,conversation_id,record)')
            for i,k in enumerate(['person','subagent','conversation']):
                db.execute('insert into "pi.harness.durable:entries" values(?,1,?)',(i,json.dumps(dict(kind='pi.harness.input',data=dict(author=dict(kind=k))))))
        with sqlite3.connect(server/'search.sqlite') as db:
            db.executescript('create table messages(session,conversation,entry,messageAt,role,text);create table deleted_sessions(session);')
            for i in range(3):
                db.execute("insert into messages values(?,'1',?,1000,'user','text')",(self.sid,i))
        self.assertEqual(next(pi.desktop(self.home))[1],[(0,1,'user','text')])
        with sqlite3.connect(server/'search.sqlite') as db:
            db.execute('insert into deleted_sessions values(?)',(self.sid,))
        self.assertFalse(list(pi.desktop(self.home)))
