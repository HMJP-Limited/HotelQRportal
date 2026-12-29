import {useState} from 'react'
import {unzipSync,strFromU8} from 'fflate'
type Fields=Record<string,string>
type Form={kind:string;title:string;fields:{key:string;choices?:[string,string][];options?:string[];optional:boolean}[]}
export async function workbook(file:File){
 if(file.size>2000000)throw Error('Select a workbook under 2 MB')
 let size=0
 const files=unzipSync(new Uint8Array(await file.arrayBuffer()),{filter:e=>{
 if(!['xl/sharedStrings.xml','xl/worksheets/sheet1.xml'].includes(e.name))return false
 size+=e.originalSize
 if(size>8000000)throw Error('Workbook too large')
 return true}})
 const xml=(key:string)=>new DOMParser().parseFromString(strFromU8(files[key]!),'application/xml')
 const strings=files['xl/sharedStrings.xml']?[...xml('xl/sharedStrings.xml').querySelectorAll('si')].map(s=>s.textContent):[]
 return [...xml('xl/worksheets/sheet1.xml').querySelectorAll('row')].map(r=>{
 const cells:string[]=[]
 for(const c of r.querySelectorAll('c')){
 const code=c.getAttribute('r')?.match(/^([A-Z])\d+$/)
 if(!code||c.querySelector('f')||c.getAttribute('t')==='e')throw Error('Use plain values in columns A to Z')
 const v=c.querySelector('v')?.textContent??''
 const text=c.getAttribute('t')==='s'?strings[+v]:c.querySelector('is')?.textContent??v
 if(text&&/[\t\r\n]/.test(text))throw Error('Use one line per cell')
 cells[code[1]!.charCodeAt(0)-65]=text??''
 }
 return cells.join('\t')
 }).join('\n')
}
export function Batch({form,post}:{form:Form;post:(rows:Fields[])=>Promise<void>}){
 const [value,set]=useState(''),[error,fail]=useState(''),[busy,wait]=useState(false)
 const keys=form.fields.map(f=>f.key)
 const lines=value.split(/\r?\n/).filter(s=>s.trim())
 if(lines[0]===keys.join('\t'))lines.shift()
 async function submit(){
 wait(true);fail('')
 try{
 if(!lines.length||lines.length>25)throw Error('Select 1 to 25 rows')
 const rows=lines.map((line,i)=>{
 const values=line.split('\t').map(v=>v.trim())
 if(values.length!==keys.length)throw Error('Check column count on row '+(i+1))
 return Object.fromEntries(form.fields.map((f,j)=>{
 const v=values[j]!,choices=f.choices?.filter(([id,label])=>id===v||label===v||(f.key==='employee'&&label.startsWith(v+' · ')))
 if((!v&&!f.optional)||(v&&f.options&&!f.options.includes(v))||(v&&choices&&choices.length!==1))throw Error('Check '+f.key+' on row '+(i+1))
 return [f.key,choices?.[0]?.[0]??v]
 }))
 })
 await post(rows);set('')
 }catch(e){fail((e as Error).message)}finally{wait(false)}
 }
 return <details className="pp-batch"><summary>Import {form.title.toLowerCase()} from Excel</summary>
 <p>Use the first sheet or paste tab-separated rows. Format dates as text (YYYY-MM-DD). Enter the staff number for employee and exact names for supervisors. Limit 25 rows.</p>
 <pre>{keys.join('\t')}</pre>
 <input type="file" accept=".xlsx" disabled={busy} onChange={async e=>{const f=e.target.files?.[0];if(f){set('');try{set(await workbook(f));fail('')}catch{fail('Check the workbook. Use plain values on sheet 1.')}}}}/>
 <textarea aria-label="Batch preview" disabled={busy} value={value} onChange={e=>set(e.target.value)}/>
 {error&&<p role="alert">{error}</p>}
 <button type="button" disabled={!lines.length||busy} onClick={submit}>Send {lines.length} for review</button></details>
}
