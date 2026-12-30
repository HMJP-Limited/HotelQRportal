import { duties } from './rota.js'
import { interval,type Entry } from './pay-engine.js'
import type {Data} from './model.js'

export function exceptions(rows:Entry[],today:string):Data[]{
 const report:Data[]=[]
 const times=rows.filter(x=>x.kind==='Time').map(x=>x.fields)
 for(const duty of duties(rows)){
 if(duty.departure.slice(0,10)>=today)continue
 const actual=times.filter(t=>t.employee===duty.employee&&t.arrival<duty.departure&&t.departure>duty.arrival)
 const late=actual.length===1?Math.max(0,(Date.parse(actual[0].arrival+'Z')-Date.parse(duty.arrival+'Z'))/60000):0
 const variance=actual.length===1?interval(actual[0]).minutes-interval(duty).minutes:0
 if(actual.length!==1||late||variance)report.push({reference:duty.reference,scheduled:duty.arrival,outlet:duty.outlet,issue:!actual.length?'No approved time':actual.length>1?'Multiple intervals':'Time variance',lateMinutes:actual.length===1?String(late):'—',varianceMinutes:actual.length===1?String(variance):'—'})
 }
 return report
}
