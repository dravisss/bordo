// No WebView, database or external providers. Exercise the real TypeScript functions in memory.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const ts=require('../apps/desktop/node_modules/typescript')
function load(name,imports={}){
 const source=fs.readFileSync(path.resolve(__dirname,'../apps/desktop/src/features/core/'+name+'.ts'),'utf8')
 const js=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText
 const obj={}
 Function('exports','require',js)(obj,k=>{if(!imports[k]) throw Error(k);return imports[k]})
 return obj
}
const m=load('triageModel'), note={id:'t-local',title:'Conferir a tela',source:'Barra do Mac',createdAt:'2026-03-01T18:15:00Z',projectId:null,tags:[],status:'open'}
const a={id:'a1',kind:'deliverable',projectId:'A',title:'Entrega',projectName:'Projeto',evidence:'revA'}
const risk={...a,id:'a2',kind:'risk'}
let state={dataset:{projects:[{id:'A'},{id:'B',private:true}],tasks:[note],attention:[a,risk],memoryFacts:[m.captureEvent(note)]}}
let writes=[],fail=false
const {executeTriageAction:run}=load('triageActions',{'./triageModel':m,'../../store/useBordoStore':{
 useBordoStore:{getState:()=>state,setState:fn=>state=fn(state)},persistTriage:async p=>{if(fail)throw Error('offline');writes.push(p)}
}})
const call=(op,args,scope=[])=>run({op,args},scope)
;(async()=>{
 const args={captureId:note.id,projectId:'A'}
 await assert.rejects(call('linkCapture',args,['A']))
 await assert.rejects(call('linkCapture',{...args,projectId:'B'}))
 await call('linkCapture',args)
 await call('promoteCapture',args)
 await call('promoteCapture',args)
 assert.equal(state.dataset.tasks.length,1)
 assert.equal(state.dataset.memoryFacts.length,1)
 assert.equal(state.dataset.memoryFacts[0].entityId,note.id)
 assert.equal(state.dataset.memoryFacts[0].source,'Barra do Mac')
 assert.deepEqual(state.dataset.tasks[0].tags,['tarefa-local'])
 assert.equal(writes.length,2)
 const ids={attentionIds:['a1']}
 await assert.rejects(call('attention_snooze',ids))
 await assert.rejects(call('attention_preview',{attentionIds:['a2']}))
 const preview=await call('attention_preview',ids)
 assert.ok(preview.includes(Intl.DateTimeFormat().resolvedOptions().timeZone))
 assert.ok(preview.includes('Entrega'))
 a.evidence='revB'
 await assert.rejects(call('attention_snooze',ids))
 await call('attention_preview',ids)
 fail=true
 await assert.rejects(call('attention_snooze',ids))
 assert.ok(m.active(state.dataset.attention[0]))
 fail=false
 await call('attention_preview',ids)
 await call('attention_snooze',ids)
 const row=state.dataset.attention[0]
 assert.ok(!m.active(row))
 assert.ok(m.active(row,Date.parse(row.snoozedUntil)))
 assert.ok(m.active(state.dataset.attention[1]))
 assert.equal(new Date(row.snoozedUntil).getHours(),9)
 assert.equal(writes.at(-1).snoozedUntil.a1,row.snoozedUntil)
 assert.ok(m.active(m.resolve(row)))
 console.log('OK · nota, vínculo, escopo, duplicação, prévia, troca de versão, erro, adiamento, risco, retorno e desfazer')
})().catch(e=>{console.error(e);process.exitCode=1})
