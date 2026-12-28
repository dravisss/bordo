import React, { useState } from 'react';
import type { SessionRecord } from '@bordo/domain';
import type { Change, Story } from './universeModel';

const date = (s:string) => new Date(s).toLocaleDateString('pt-BR',{day:'2-digit',month:'short',year:'numeric'});
export function ConversationHistory({stories, sessions, open, focused}:{
  stories:Story[]; sessions:SessionRecord[]; open?:(s:SessionRecord)=>void; focused:boolean
}) {
  const [query, setQuery] = useState('');
  const normalize = (s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  const sources = new Map(sessions.map(s=>[s.uid,s]));
  const records = stories.filter(r=>sources.has(r.uid) && (query.trim()==='' ||
    normalize([sources.get(r.uid)?.title,...r.blocks.flatMap(b=>[b.goal,b.decision,b.concepts,b.issue,b.quote])].join(' ')).includes(normalize(query.trim()))));
  return <details className="ug-history" open={focused || undefined}>
    <summary>{focused?'Percurso da conversa':'Conversas analisadas · '+stories.length}</summary>
    {!focused && stories.length>4 && <input type="search" placeholder="Buscar decisões e temas…" aria-label="Buscar nas análises" value={query} onChange={e=>setQuery(e.target.value)}/>}
    {!records.length && <p>Nenhuma conversa encontrada.</p>}
    {records.map(r=>{
      const s=sources.get(r.uid)!;
      return <details key={r.uid} open={focused || undefined} className="ug-story">
        <summary><small>{s.tool} · {date(r.at)} · {r.blocks.length===1?'1 bloco':r.blocks.length+' blocos'}</small>
          <span>{s.title || r.blocks[0]?.goal}</span></summary>
        {[...r.blocks].sort((a,b)=>Number(b.method.startsWith("Hermes"))-Number(a.method.startsWith("Hermes"))).map((b,i)=><article key={i}>
          <small>{b.method} · {b.exactTime?date(b.at):'ordem na conversa'} · #{b.ordinal}</small>
          {b.goal && <h4>{b.goal}</h4>}
          {b.decision && <p>{b.decision}</p>}
          {b.issue && <p>{b.issue}</p>}
          {b.concepts && <small>{b.concepts}</small>}
          <details><summary>Trecho de origem · {b.role==='user'?'pedido':b.role==='preview'?'prévia':'resposta'}</summary>
          <blockquote>{b.quote}</blockquote></details>
        </article>)}
        <button className="ug-drill" onClick={()=>open?.(s)}>Abrir histórico ↗</button>
      </details>;
    })}
  </details>;
}

export function Changes({changes,stories,open}:{
  changes:Change[]; stories:Story[]; open:(id:string)=>void
}) {
  const byId = new Map(stories.map(s=>[s.uid,s]));
  return <details className="ug-history ug-changes">
    <summary>O que mudou · {changes.length}</summary>
    <p>Leitura do DeepSeek. Compare as mensagens antes de assumir que uma decisão substituiu outra.</p>
    {changes.map((c,i)=><details className="ug-story" key={i}>
      <summary><small>{date(c.start)} → {date(c.end)} · {c.kind}</small><span>{c.title}</span></summary>
      <p>{c.note}</p>
      {[c.a,c.b].map((id,j)=>{
        const ordinal=j===0?c.first:c.last;
        const b=byId.get(id)?.blocks.find(b=>b.ordinal===ordinal);
        return b && <article key={j}>
          <small>{date(b.at)} · #{b.ordinal} · {b.role==='user'?'Pedido':'Resposta'}</small>
          <blockquote>{b.quote}</blockquote>
          <button className="ug-drill" onClick={()=>open(id)}>Ver conversa ↗</button>
        </article>
      })}
    </details>)}
  </details>;
}
