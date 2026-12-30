import {it,expect} from 'vitest'
import * as ops from './operations324.js'
const day='2027-01-01'
it('holds incomplete separation and detects missed personnel deadlines',()=>{
const fields={employee:'a',day,deadline:day,caseType:'Final clearance',milestoneStatus:'Completed',owner:'HR',outcomeNote:'Reviewed',reference:'a'}
expect(()=>ops.caseCheck([],fields)).toThrow()
expect(ops.cases([{id:'1',kind:'PersonnelCase',fields:{...fields,milestoneStatus:'Assigned'}}],'2027-01-02')[0].followUp).toBe('Overdue')
})
