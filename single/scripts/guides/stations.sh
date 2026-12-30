set -eu
app=repo/single/apps
sed -e '/import { ownerApi/d' -e '/import { useSettingsGuard/c const useSettingsGuard=()=>{}' -e 's|import .\./backup-settings.css.|import "./repo/single/apps/superadmin/src/administration/backup-settings.css"|' -e '/^export function BackupSettings/,$d' "$app/superadmin/src/administration/backup-settings.tsx" >stations.tsx
cat >>stations.tsx <<'TS'
import { Production } from './repo/single/apps/staff/src/features/kitchen/production'
import { createRoot } from 'react-dom/client'
const failure=window.fixture==='Failure'
const now=Date.parse('2026-12-31T10:00Z')
const entries=['Jollof Rice','Beef in Sauce','Fried Yam'].map((name,i)=>({ticket:{id:String(i),number:'DEMO-0'+i,placedAt:new Date(now-(i+2)*600000).toISOString(),printJob:{status:failure&&!i?'failed':'printed',attempts:2}},items:[{menuItemSnapshot:{name},quantity:i+1,outletMenuItemId:String(i),outletMenuItem:{kitchenStation:'hot'}}]}))
const stampNow=new Date().toISOString()
createRoot(document.getElementById('app')).render(['Kitchen','Failure'].includes(window.fixture)?<Production entries={entries} now={now} outlet="Training Restaurant" stale={false}/>:<DatabasePanel db={{plan:{enabled:true,time:'02:00',frequency:'daily',day:1,retention:14},history:[],ready:true,escrow:true,latest:{at:stampNow,bytes:104857600},rehearsal:{at:stampNow,passed:true,seconds:34}}} blocked={false}/>)
TS
"$NODE_PATH/.bin/esbuild" stations.tsx --bundle --jsx=automatic --outfile=station.js
