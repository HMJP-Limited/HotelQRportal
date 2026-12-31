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
import { duties } from './rota.js'
import { coverage } from './operations324.js'
import { interval, money } from './pay-engine.js'

export function attendanceAudit(rows:(Entry&{author?:string})[],now:string,zone:string):Data[]{
 const local=new Intl.DateTimeFormat('sv-SE',{timeZone:zone,dateStyle:'short',timeStyle:'short',hourCycle:'h23'})
 const events=rows.filter(x=>x.kind==='KioskEvent').sort((a,b)=>+a.fields.captured- +b.fields.captured)
 const output:Data[]=[]
 for(const staff of rows.filter(x=>x.kind==='Employee')){
 const number=staff.fields.number
 const times=rows.filter(t=>t.kind==='Time'&&t.fields.employee===staff.id).map(t=>t.fields)
 const plan=duties(rows).filter(t=>t.employee===staff.id&&t.departure<=now&&t.departure>=dayOffset(now.slice(0,10),-31))
 for(const d of plan){
 const worked=times.filter(t=>t.arrival<d.departure&&t.departure>d.arrival)
 const excused=rows.some(x=>x.kind==='Leave'&&x.fields.employee===staff.id&&x.fields.start<d.departure&&dayOffset(x.fields.end,1)>d.arrival)
 const status=excused?'Check approved leave':!worked.length?'Missing hours':worked.length>1?'Split hours':worked[0].outlet!==d.outlet?'Outlet differs':worked[0].arrival>d.arrival||worked[0].departure<d.departure?'Partial coverage':'Covered'
 output.push({number,source:'Duty',start:d.arrival,end:d.departure,outlet:d.outlet,status,reference:d.reference})
 }
 let prior:Data|undefined
 for(const e of events.filter(x=>x.author&&x.author===staff.fields.login)){
 const f=e.fields,stamp=local.format(new Date(+f.captured)).replace(' ','T')
 if(f.direction==='IN'){
 if(prior)output.push({...prior,status:'Repeated arrival · review'})
 prior={number,source:'Station',start:stamp,end:'—',outlet:f.stationKey,status:'Missing departure',reference:f.reference}
 }else{
 const matching=prior&&times.find(t=>t.arrival===prior?.start&&t.departure===stamp)
 output.push({number,source:'Station',start:prior?.start??'—',end:stamp,outlet:f.stationKey,status:!prior?'Missing arrival':prior.outlet!==f.stationKey?'Changed station':matching?'Verified hours':'Compare with worked shifts',reference:f.reference})
 prior=undefined
 }
 }
 if(prior)output.push(prior)
 }
 return output.sort((a,b)=>b.start.localeCompare(a.start))
}
