import {type Data,amount,dayOffset} from './model.js'
import {type Entry,money} from './pay-engine.js'
import type {Sheet} from './workforce-board.js'
export type Run=Entry&{lines?:{number:string;employee:string;details:Data}[]}
export function centre(rows:Entry[],runs:Run[],today:string,scope:{admin:boolean;hr:boolean;pay:boolean;review:boolean;treasury:boolean;team:string[];me?:string;lead:boolean}){
const {admin,hr,pay,review,treasury,team,me,lead}=scope
const sheets:Sheet[]=[]
const add=(area:string,title:string,data:Data[])=>{if(data.length)sheets.push({area,title,rows:data})}
const of=(kind:string)=>rows.filter(x=>x.kind===kind)
const people=of('Employee').filter(e=>!of('Exit').some(x=>x.fields.employee===e.id&&x.fields.day<today))
const own=(id:string,kind:string)=>of(kind).filter(x=>x.fields.employee===id)
const number=(id:string)=>people.find(e=>e.id===id)?.fields.number??'Former employee'
if(admin||hr||pay||review||treasury){
 const ready=people.filter(e=>own(e.id,'Contract').some(x=>x.fields.start<=today&&x.fields.end>=today))
 const controls=[
 ['Employer policy',of('Policy').some(x=>x.fields.start<=today),'Approve effective employer settings'],
 ['Grade structure',of('Grade').some(x=>x.fields.start<=today),'Add approved grades'],
 ['Employee register',people.length>0,'Import staff in People'],
 ['Contract coverage',people.length>0&&ready.length===people.length,'Check active dates and outlet assignments'],
 ['Payment beneficiaries',people.length>0&&people.every(e=>own(e.id,'Bank')[0]?.fields.verifiedThrough>=today),'Treasury must verify bank evidence'],
 ['Parallel payroll',of('ParallelCheck').length>0,'Check the latest reconciled run against an independent register']
 ] as const
 add('Overview','Implementation readiness · indicative checks only',controls.map(([step,ok,action])=>({step,status:ok?'Recorded':'Needs review',action:ok?'Review evidence':action})))
}
return sheets
}
