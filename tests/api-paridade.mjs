// Run with the original project's tsx. No listener and no access to the user's rows.
import {createRequire} from 'node:module'
import {randomUUID} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {parseEnv} from 'node:util'
import assert from 'node:assert/strict'
import {dispatch} from '../packages/runtime/requests.mjs'
import {BordoClient} from '/Users/demo/Projects/bordo/packages/client/dist/index.js'
import {buildApp} from '/Users/demo/Projects/bordo/apps/api/src/app.ts'
import {migrate,createCore} from '/Users/demo/Projects/bordo/packages/core/dist/index.js'
const root='/Users/demo/Projects/bordo'
const {Pool}=createRequire(root+'/apps/api/package.json')('pg')
const env=parseEnv(readFileSync(root+'/.env','utf8'))
const cfg={host:'127.0.0.1',port:Number(env.BORDO_PG_PORT||5433),user:env.BORDO_PG_USER||'bordo',password:env.BORDO_PG_PASSWORD||'bordo',database:env.BORDO_PG_DB||'bordo',connectionTimeoutMillis:4000}
const admin=new Pool(cfg), db='bordo_qa_'+randomUUID().replaceAll('-','')
let pool,app,created=false
try {
 await admin.query('CREATE DATABASE '+db);created=true
 pool=new Pool({...cfg,database:db})
 await migrate(pool,root+'/db/migrations/')
 const token=randomUUID()
 app=buildApp({core:createCore(pool),token,logger:false})
 await app.ready()
 const c=new BordoClient({baseUrl:'http://localhost',token,fetch:async(url,init)=>{
  const res=await app.inject({method:init.method||'GET',url:new URL(url).pathname+new URL(url).search,headers:Object.fromEntries(new Headers(init.headers)),payload:init.body})
  return new Response(res.body,{status:res.statusCode,headers:res.headers})
 }})
 const run=(action,input,id)=>dispatch(c,{action,input,id})
 const a=await run('createProject',{name:'Alfa',tags:['teste']}),b=await run('createProject',{name:'Beta',tags:['teste']})
 const operation=randomUUID(),pending={kind:'createTask',title:'Revisar fluxo',project_id:a.id,operation}
 const other=await run('createTask',{title:pending.title,project_id:b.id})
 assert.equal((await run('assistantLookup',pending)).similar,false)
 const metadata={bordo_operation:operation,criteria:'Verificar retorno',sessionUid:'claude:verde',decisionId:'azul'}
 const drop=async()=>{await run('createTask',{title:pending.title,project_id:a.id,metadata});throw Error('resposta perdida')}
 await assert.rejects(drop(),/resposta perdida/)
 const recovered=await run('assistantLookup',pending)
 const recoveredTask=await run('getTask',{},recovered.id)
 assert.equal(recoveredTask.project_id,a.id);assert.equal(recoveredTask.metadata.decisionId,'azul')
 assert.equal((await c.listTasksPage({project_id:a.id,limit:50})).items.filter(x=>x.metadata.bordo_operation===operation).length,1)
 const graph=await run('graph',{tasks:'open'})
 assert(graph.nodes.some(n=>n.id===recovered.id))
 assert.equal((await run('getTask',{},other.id)).project_id,b.id)
 console.log('OK resposta perdida, tarefa homônima, ID único na API e Atlas, decisão vinculada')
 const t=await run('createTask',{title:'Verificar',project_id:a.id,metadata:{origem:'qa'}})
 await run('updateTask',{status:'doing',description:'Instruções',due_date:'2027-01-02',metadata:{verificado:true},project_id:b.id},t.id)
 const task=await run('getTask',{},t.id)
 assert.equal(task.description,'Instruções');assert.equal(task.project_id,b.id);assert.equal(task.metadata.origem,'qa');assert.equal(task.metadata.verificado,true)
 await run('logEvent',{text:'Verificação',task_id:t.id,project_id:b.id})
 assert((await run('taskJournal',{},t.id)).items.some(e=>e.text==='Verificação'))
 await run('completeTask',{},t.id);await run('archiveTask',{},t.id)
 assert((await run('taskArchive',{},b.id)).items.some(e=>e.id===t.id && e.archived_at))
 await run('unarchiveTask',{},t.id);await run('updateTask',{status:'open'},t.id)
 assert.equal((await run('getTask',{},t.id)).status,'open')
 console.log('OK ficha, mudança de projeto, diário, metadados, conclusão, arquivo e reabertura')
 const r=await run('createRelation',{source_id:a.id,target_id:b.id,relation_type:'uses',metadata:{evidence:'Teste'}})
 const yesterday=new Date(Date.now()-86400000).toISOString().slice(0,10)
 const historical=await run('graph',{at:yesterday,tasks:'open'})
 assert(historical.meta.at && historical.groups && historical.constellations)
 assert((await run('graph',{})).edges.some(e=>e.source===a.id&&e.target===b.id))
 await run('updateRelation',{state:'rejected'},r.id)
 assert((await run('listRelations',{state:'rejected'})).some(e=>e.id===r.id))
 await run('deleteRelation',{},r.id)
 const taskRelation=await run('createRelation',{source_id:a.id,target_id:t.id,relation_type:'blocks',metadata:{evidence:['Aguardar entrega']}})
 await run('updateRelation',{metadata:{evidence:['Confirmar nova versão']}},taskRelation.id)
 const updated=(await run('listRelations',{entity_id:t.id})).find(e=>e.id===taskRelation.id)
 assert.equal(updated.metadata.evidence[0],'Confirmar nova versão')
 await run('deleteRelation',{},taskRelation.id)
 await run('setConstellation',{tag:'teste',name:'Ensaios',state:'declared'})
 assert((await run('listConstellations')).some(e=>e.name==='Ensaios'))
 await run('deleteConstellation',{},'teste')
 assert(!(await run('listConstellations')).some(e=>e.name==='Ensaios'))
 await assert.rejects(run('deleteProject',{},a.id))
 const reviewed=(action,id,input)=>dispatch(c,{action,id,input,nativeReview:true})
 const snapshot=await run('getTask',{},t.id)
 await assert.rejects(reviewed('deleteTask',t.id,{label:snapshot.title,version:'2020-05-01',parent:b.id}))
 assert.equal((await reviewed('deleteTask',t.id,{label:snapshot.title,version:snapshot.updated_at,parent:b.id})).deleted,t.id)
 const saved=await run('getProject',{},a.id)
 assert.equal((await reviewed('deleteProject',a.id,{label:saved.name,version:saved.updated_at})).deleted,a.id)
 assert.equal(typeof (await reviewed('resetPositions',undefined,{label:'Atlas completo'})).deleted,'number')
 console.log('OK confirmação, versão, exclusões descartáveis e posições')
 console.log('OK vínculo, grafo, rejeição, remoção, constelação e bloqueio de operação indevida')
} catch(err){console.error(err.code,err.status,err.message?.replace(/user ".+?"/g,'user'),err.stack?.split('\n').slice(1,4));process.exitCode=1}
finally{await app?.close();await pool?.end();if(created)await admin.query('DROP DATABASE '+db);await admin.end()}
