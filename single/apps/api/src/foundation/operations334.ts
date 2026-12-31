import {dayOffset, type Data, requireThat,amount} from './model.js'
import type {Entry} from './pay-engine.js'
export function renewals(rows:Entry[],id:string,today:string):Data[]{
 const reminders:Data[]=[]
 const seen=new Set<string>()
 for(const r of rows){
  const f=r.fields
  if(!((r.id===id&&r.kind==='Employee')||(f.employee===id&&['Profile','Document','Contract'].includes(r.kind))))continue
  const item=r.kind==='Document'?f.documentType:r.kind==='Employee'||r.kind==='Profile'?'Contact and identity review':'Contract'
  const due=f.verifiedThrough||f.end
  if(!item||!due||seen.has(item))continue
  seen.add(item)
  if(due<=dayOffset(today,30))reminders.push({item,due,status:due<today?'Overdue':'Due within 30 days'})
 }
 return reminders.sort((a,b)=>a.due.localeCompare(b.due))
}
