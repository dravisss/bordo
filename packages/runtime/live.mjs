import {dispatch} from './requests.mjs'
import os from 'node:os'
import path from 'node:path'
import {pathToFileURL} from 'node:url'
const apiRoot = process.env.BORDO_API_ROOT || path.join(os.homedir(), 'Projects/bordo')
const {createClientFromEnv} = await import(pathToFileURL(path.join(apiRoot, 'packages/client/dist/index.js')).href)
import {readFileSync} from 'node:fs'
import {parseEnv} from 'node:util'
const config=parseEnv(readFileSync(path.join(apiRoot, '.env'),'utf8'))
if(config.BORDO_URL!=='http://127.0.0.1:8090')process.exit(2)
const c=createClientFromEnv(config)
async function all(method){
 let items=[],cursor
 do{let page=await c[method]({cursor,limit:100,...(method==="listProjectsPage"?{include_archived:true}:{})});items.push(...page.items);cursor=page.next_cursor}while(cursor&&items.length<10000)
 return items
}
try{
 if(process.argv[2]==='--request'){
   const result=await dispatch(c,JSON.parse(readFileSync(0,'utf8')))
   console.log(JSON.stringify({ok:true,result}))
 }else if(process.argv[2])console.log(JSON.stringify(await c.graph({at:process.argv[2]})))
 else {const [projects,tasks,graph,activity,lanes]=await Promise.all([all('listProjectsPage'),all('listTasksPage'),c.graph(),c.graphActivity(),c.graphLanes()])
 const events=lanes.lanes.flatMap(l=>l.marks.map(m=>({project_id:l.project_id,created_at:m.t,text:m.text,type:m.k}))).sort((a,b)=>a.created_at.localeCompare(b.created_at))
 for(const project of projects)if(typeof project.metadata?.root==="string" && project.metadata.root.startsWith("/"))project.localRoot=project.metadata.root
 for(const project of projects){
   const step=project.metadata?.next_step ?? project.metadata?.nextStep
   if(typeof step==='string') project.nextStep=step
 }
 for(const task of tasks)for(const key of ["owner","criteria","sessionUid","decisionId"])task[key]=typeof task.metadata?.[key]==="string"?task.metadata[key]:null
 for(let r of [...projects,...tasks])delete r.metadata
 console.log(JSON.stringify({projects,tasks,events,graph,activity,lanes,online:true,end:new Date().toISOString()}))
}}catch(e){
 if(process.argv[2]!=='--request')process.exit(3)
 const error=({400:'Confira os campos e tente novamente.',404:'Registro ausente. Atualize o índice.',409:'Conflito de dados. Reabra o registro antes de editar.',422:'Dados inválidos. Confira os campos.'})[e.status] || 'A API local não confirmou a operação. Confira o registro antes de repetir.'
 console.log(JSON.stringify({ok:false,error}))
}
