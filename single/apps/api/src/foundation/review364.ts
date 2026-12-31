import {amount,dayOffset,requireThat,type Data} from './model.js';
import {money,payslip,interval,type Entry} from './pay-engine.js';
export function renewals(rows:Entry[],today:string):Data[]{
 const report:Data[]=[];
 for(const e of rows.filter(x=>x.kind==='Employee')){
  const own=rows.filter(x=>x.fields.employee===e.id);
  if(own.some(x=>x.kind==='Exit'&&x.fields.day<=today))continue;
  const seen=new Set<string>();
  for(const x of own){
   if(!['Document','JoinCheck','FileReview','Contract'].includes(x.kind))continue;
   const v=x.fields;
   const check=v.documentType||v.joinStep||x.kind;
   if(seen.has(x.kind+check))continue;
   seen.add(x.kind+check);
   const incomplete=x.kind==='JoinCheck'&&v.milestoneStatus!=='Completed';
   const due=(incomplete?v.deadline:v.verifiedThrough)||v.end;
   if(!due||due>dayOffset(today,30))continue;
   report.push({employee:e.id,number:e.fields.number,department:e.fields.department,check,kind:x.kind,due,owner:v.owner||'HR',priority:due<today?'Overdue':due<=dayOffset(today,7)?'This week':'Within 30 days',action:incomplete?'Complete onboarding':'Verify renewal'});
  }
 }
 return report.sort((a,b)=>a.due.localeCompare(b.due));
}
export function correction(rows:Entry[],v:Data){
 const before=payslip(rows,v.employee,v.period);
 const after=payslip([{kind:'Correction',id:'simulation',fields:v},...rows],v.employee,v.period);
 return ['gross','paye','deductions','net','employerCost'].map(metric=>({metric,before:before[metric],after:after[metric],change:money(amount(after[metric],true)-amount(before[metric],true))}));
}
