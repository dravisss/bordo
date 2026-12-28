import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
// Only these operations are exposed to the embedded WebView.
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const single = new Set(['createProject','createTask','logEvent','listRelations','listConstellations','createRelation','setConstellation','graph'])
const byId = new Set(['updateProject','archiveProject','unarchiveProject','updateTask','completeTask','archiveTask','unarchiveTask','getProject','getTask','updateRelation','deleteRelation'])
export async function dispatch(c,{action,id,input={},nativeReview=false}){
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error()
  if (['deleteTask','deleteProject','resetPositions'].includes(action)){
    if(nativeReview!==true)throw Error('Confirme no aplicativo.')
    if(action==='resetPositions'){
      if(input.label!=='Atlas completo')throw Error()
      return c.resetGraphPositions()
    }
    if(!uuid.test(id))throw Error()
    const task=action==='deleteTask', fetch=task?'getTask':'getProject'
    const row=await c[fetch](id)
    if(row.id!==id || (task?row.title:row.name)!==input.label || !input.version || Date.parse(row.updated_at)!==Date.parse(input.version) || (task&&row.project_id!==input.parent))throw Error('Alvo mudou.')
    const deleted=await c[action](id)
    if(deleted?.id!==id)throw Error()
    try{if(await c[fetch](id))throw Error()}catch(e){if(e.status!==404)throw e}
    return {deleted:id}
  }
  if (action === 'reproduce' || action === 'verifyChange') {
    const payload = JSON.stringify({action,input})
    if (Buffer.byteLength(payload) > 32000) throw Error()
    const script = fileURLToPath(new URL('./isolated_change.py', import.meta.url))
    return JSON.parse(execFileSync('/usr/bin/python3',['-B','-E','-s',script],{
      input:payload,encoding:'utf8',timeout:12000,maxBuffer:32768
    }))
  }
  if (action === 'assistantLookup') return lookup(c,input)
  if (single.has(action)) return c[action](input)
  if (action === 'deleteConstellation' && typeof id === 'string' && id.trim() && id.length <= 256 && !/[\/\x00-\x1f]/.test(id) && !/^\.{1,2}$/.test(id)) return c.deleteConstellation(id)
  if (action === 'taskArchive' && (!id || uuid.test(id))) {
    const items=[]
    let cursor=input.cursor
    do{
      const page=await c.listTasksPage({include_archived:true,project_id:id || undefined,cursor,limit:100})
      items.push(...page.items.filter(t=>t.archived_at))
      cursor=page.next_cursor
    }while(cursor && items.length<50)
    return {items,next_cursor:cursor}
  }
  if (typeof id !== 'string' || !uuid.test(id)) throw Error()
  if (action === 'taskJournal') return c.journalPage({task_id:id,limit:50,cursor:input.cursor})
  if (byId.has(action)) return c[action](id,input)
  throw Error()
}

// Search on the native side. Do not stream the journal of unrelated projects
// into the assistant to recover a receipt after a lost response.
async function lookup(c,{kind,project_id,operation,title,text,task_id}) {
  if (!['createProject','createTask','logEvent'].includes(kind) ||
      typeof operation !== 'string' || !operation || operation.length>256 ||
      (kind!=='createProject' && !uuid.test(project_id))) throw Error()
  const normalize = value => String(value || '').normalize('NFC').trim().replace(/\s+/g,' ').toLowerCase()
  const options = {limit:100}
  if (kind!=='logEvent') options.include_archived=true
  if (kind!=='createProject') options.project_id=project_id
  const method = kind==='createTask' ? 'listTasksPage' : kind==='createProject' ? 'listProjectsPage' : 'journalPage'
  let similar=false
  const cursors = new Set()
  do {
    const {items,next_cursor}=await c[method](options)
    for (const row of items) {
      if (kind!=='createProject' && row.project_id!==project_id) continue
      if (row.metadata?.bordo_operation===operation) {
        if (kind==='logEvent' && (row.text!==text || (row.task_id??null)!==(task_id??null))) throw Error('Registro divergente')
        return {id:row.id}
      }
      if (kind!=='logEvent' && title && normalize(row.title || row.name)===normalize(title)) similar=true
    }
    if (!next_cursor) break
    if (cursors.has(next_cursor)) throw Error()
    cursors.add(next_cursor)
    options.cursor=next_cursor
  } while (true)
  return {similar}
}
