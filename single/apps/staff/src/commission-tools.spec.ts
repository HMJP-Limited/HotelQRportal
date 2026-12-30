import {it,expect} from 'vitest'
import {draftNumbers} from '../../../packages/report-ui/src/commission-tools'
it('skips existing, pending and supplied personnel numbers',()=>{
expect(draftNumbers(['\tAda','EMP-003\tJo','\tSam'],0,'emp-','001',['emp-001'])).toEqual(['EMP-002\tAda','EMP-003\tJo','EMP-004\tSam'])
expect(()=>draftNumbers(['Ada'],0,'=','001',[])).toThrow()
})
