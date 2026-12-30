import {requireThat, type Data,amount} from './model.js'
import {duties} from './rota.js'
import {interval,type Entry} from './pay-engine.js'
export function caseCheck(rows:Entry[],v:Data){
 const prev=rows.find(x=>x.kind==='PersonnelCase'&&x.fields.reference===v.reference)?.fields
 requireThat(v.day<=v.deadline&&v.owner.trim()&&v.outcomeNote.trim(),'Specify the owner, outcome and a valid follow-up date')
 requireThat(!prev||(prev.employee===v.employee&&prev.caseType===v.caseType&&prev.day<=v.day&&!['Completed','Waived'].includes(prev.milestoneStatus)),'Use a new case reference or review the latest decision')
 if(v.caseType==='Final clearance'&&v.milestoneStatus==='Completed'){
 const steps=rows.filter(x=>x.kind==='ExitStep'&&x.fields.employee===v.employee)
 requireThat(['Notice','Handover','Property returned','Access review','Exit interview','Final settlement review'].every(s=>steps.find(x=>x.fields.handoverStep===s)?.fields.milestoneStatus==='Completed'),'Resolve all separation steps first')
 }
}
export function cases(rows:Entry[],today:string):Data[]{
 const seen=new Set<string>()
 return rows.filter(x=>['PersonnelCase','CandidateStage','ProbationReview','JoinCheck','ExitStep','StaffAppraisal'].includes(x.kind)).flatMap(({kind,fields:f})=>{
 const key=kind+'|'+(f.candidateCode||f.employee)+'|'+(f.joinStep||f.handoverStep||(kind==='PersonnelCase'?f.reference:''))
 if(seen.has(key))return []
 seen.add(key)
 const status=f.hiringStage||f.milestoneStatus||'Review'
 return [{person:f.candidateCode||rows.find(x=>x.id===f.employee)?.fields.number||'Unknown',stage:f.caseType||f.joinStep||f.handoverStep||kind,status,owner:f.owner||'HR',due:f.deadline||'—',followUp:['Completed','Rejected','Withdrawn','Waived'].includes(status)?'Closed':f.deadline<today?'Overdue':status==='Hired'&&!rows.some(x=>x.kind==='HireLink'&&x.fields.candidateCode===f.candidateCode)?'Link employee file':'Review evidence',reference:f.reference}]
 })
}
