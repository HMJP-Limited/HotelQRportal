import {useState} from 'react'
export type Row=Record<string,string>
type Form={kind:string;title:string}
export type OpenTask=(kind:string,values?:Row)=>void
const steps=[
 ['Policy','Tools'],['Employee','Profile'],['Employee','FileReview'],['Grade','Contract'],['ClockRule','Balance'],['OpeningTrial','ParallelLedger'],['Grant'],['ParallelCheck','ParallelSignoff','Acceptance']
]
export function Launch({rows,forms,open}:{rows:Row[],forms:Form[],open:OpenTask}){
 const [selection,pick]=useState('')
 const current=rows.find(r=>r.step===selection)??rows.find(r=>r.next!=='Complete')??rows[0]
 if(!current)return null
 const i=rows.indexOf(current),done=rows.filter(r=>r.next==='Complete').length
 const ids=steps[i]??[]
 return <section className="pp-batch"><h2>Hotel commissioning · {done} of {rows.length} verified</h2>
 <progress aria-label="Verified stages" max={rows.length} value={done}/>
 <nav aria-label="Setup stages">{rows.map((r,j)=><button key={r.step} type="button" aria-pressed={i===j} onClick={()=>pick(r.step)}>{j+1}. {r.step} {r.next==='Complete'?'✓':''}</button>)}</nav>
 <h3>{current.step} · {current.next}</h3><p>Owner · {current.owner} · Evidence expiry · {current.renew}</p>
 <p>{['Confirm employer identity, currency and enabled payroll rules.','Check employment types and departments on every active file.','Match each person to a unique staff login. Record exceptions for offline staff.','Compare active contracts against approved salary grades.','Check leave balances and clock tolerances against policy.','Reconcile the trial balance with signed opening figures. Retain the reconciliation reference.','Confirm two independent, unexpired reviewers.','Compare each employee and resolve variances before independent sign-off.'][i]}</p>
 {forms.filter(f=>ids.includes(f.kind)).map(f=><button type="button" key={f.kind} onClick={()=>open(f.kind)}>{f.title}</button>)}
 {!forms.some(f=>ids.includes(f.kind))&&<p>Ask the responsible department to supply source evidence.</p>}
 {forms.some(f=>f.kind==='LaunchStep')&&<button type="button" onClick={()=>open('LaunchStep',{launchTask:current.step})}>Record evidence</button>}
 {done===rows.length&&forms.some(f=>f.kind==='LaunchControl')&&<button type="button" onClick={()=>open('LaunchControl')}>Review activation</button>}
 <button type="button" disabled={i>=rows.length-1} onClick={()=>pick(rows[i+1]!.step)}>Next stage</button>
 </section>
}
