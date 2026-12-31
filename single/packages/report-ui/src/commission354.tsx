import {useState} from 'react';
import {sheetDownload} from './spreadsheet';
type Data=Record<string,string>;
export function MigrationDesk({rows,open}:{rows:Data[];open:(k:string,f:Data)=>void}){
 const [filter,set]=useState(''),[q,search]=useState('');
 const visible=rows.filter(r=>(!filter||filter===r.status)&&Object.values(r).join(' ').toLowerCase().includes(q.toLowerCase()));
 if(!rows.length)return null;
 return <details className="pp-batch"><summary>Staff migration centre · {rows.filter(r=>r.status==='Linked').length} of {rows.length} linked</summary>
 <p>Confirm staff identity against the register before inviting a login. Use the employee workbook for batch entry. Keep account permissions unchanged.</p>
 <input aria-label="Filter staff migration" placeholder="Name, role or number" value={q} onChange={e=>search(e.target.value)}/>
 <select aria-label="File status" value={filter} onChange={e=>set(e.target.value)}><option value="">All stages</option>{[...new Set(rows.map(r=>r.status))].map(x=><option key={x}>{x}</option>)}</select>
 <button disabled={!visible.length} onClick={()=>sheetDownload('Onboarding follow-up',visible,'xlsx')}>Download follow-up list ({visible.length})</button>
 <table><thead><tr>{['Account','Role','Staff file','Invitation expires','Next step'].map(x=><th key={x}>{x}</th>)}</tr></thead>
 <tbody>{visible.map(r=><tr key={r.login}><td>{r.name} · {r.login.slice(-6)}{r.check}</td><td>{r.role}</td><td>{r.number} {r.status}</td><td>{r.expiry}</td><td>{['Unlinked','Expired'].includes(r.status)&&<button onClick={()=>open('StaffInvite',{login:r.login})}>Prepare invitation</button>}{!r.number&&r.status!=='Pending review'&&<button onClick={()=>open('Employee',{login:r.login})}>Prepare file</button>}</td></tr>)}</tbody></table></details>
}
