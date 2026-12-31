// All property text is assigned through textContent. The private recovery key travels only in POST bodies.
export const directPage = String.raw`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Reserve a stay · HotelQR</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f5f3ec;color:#193d39;font:16px/1.55 system-ui,sans-serif}
header{background:#103e3c;color:white;padding:28px max(5vw,calc(50% - 490px)) 74px;border-bottom:5px solid #d5b77b}
header small{color:#e7c88d;letter-spacing:.17em;font-weight:700}h1,h2{font:normal clamp(32px,5vw,50px)/1.14 Georgia,serif;margin:.6em 0 .2em}h2{font-size:28px;margin-top:0}
main{width:min(980px,92%);margin:-45px auto 48px}article,form,section,details{padding:clamp(16px,3vw,30px);border:1px solid #d5ded6;border-radius:14px;background:white;margin-bottom:18px;overflow-wrap:anywhere}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,180px),1fr));gap:14px}
label,summary{display:block;font-weight:600;font-size:15px}summary{cursor:pointer;color:#126154}
input,select,button,a{display:block;max-width:100%;min-width:0;border-radius:7px;padding:12px;font:inherit;margin:6px 0 14px;border:1px solid #aebeb4;width:100%;color:inherit;background:white}
button,a{background:#126154;color:white;cursor:pointer;border:none;text-align:center;font-weight:600;text-decoration:none}button:hover,a:hover{background:#08433b}
button:disabled{opacity:.6;cursor:wait}input[type=checkbox]{display:inline;width:20px;height:20px;vertical-align:middle;margin:5px}
p{white-space:pre-line;margin:8px 0 14px}strong{font-size:21px}#notice:not(:empty){background:#fff4d8;padding:14px;border-radius:8px;margin:12px 0}
.line{display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;border-top:1px solid #d5ded6;padding:10px 0}code{display:block;overflow-wrap:anywhere;background:#edf5ee;padding:15px;user-select:all}
[hidden]{display:none!important}footer{font-size:13px;color:#506360;margin:22px 0}
</style></head><body>
<header><small>HOTELQR　 /　 RESERVATIONS</small><h1 id="hotel">Reserve a stay</h1></header>
<main>
<section id="intro">Checking booking availability…</section>
<form id="dates" hidden><h2>Find a room</h2><div class="grid">
<label>Arrival<input id="arrive" type="date" required></label>
<label>Departure<input id="leave" type="date" required></label>
<label>Guests<input id="party" type="number" min="1" max="100" value="1" required></label>
<label>Category<select id="category"><option value="">All categories</option></select></label></div>
<button>Check availability</button></form>
<div id="notice" role="status"></div>
<div id="offers"></div>
<form hidden id="guest"><h2>Guest details</h2>
<div class="grid"><label>Full name<input autocomplete="name" id="fullname" maxlength="100" minlength="2" required></label>
<label>Email<input id="email" type="email" autocomplete="email" maxlength="200" required></label></div>
<label><input type="checkbox" id="agree" required>I accept the displayed rate and cancellation terms and have read the privacy notice.</label>
<button id="commit">Reserve</button></form>
<section id="result" hidden></section>
<details id="recover"><summary>Retrieve a booking with your private access code</summary>
<form id="lookup"><label>Private access code<input type="password" id="secret" pattern="[a-f0-9]{64}" autocomplete="off" required></label><button>Check booking</button></form></details>
<footer>All prices in Nigerian naira · Hotel time in West Africa Time · Keep your private code safe.</footer>
</main>
<script>
const el=id=>document.getElementById(id),notice=s=>el('notice').textContent=s;
const add=(parent,tag,text)=>{const x=document.createElement(tag);x.textContent=text;parent.append(x);return x};
const money=n=>new Intl.NumberFormat('en-NG',{style:'currency',currency:'NGN'}).format(n/100);
const when=t=>new Date(t).toLocaleString('en-GB',{timeZone:'Africa/Lagos'})+' WAT';
const path=location.pathname.replace(/\/$/,'');
let selection,request,processing=false,access;
async function call(action,data={}){
 const res=await fetch(path+'/'+action,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),cache:'no-store',credentials:'omit'});
 if(!res.ok)throw Error(res.status===409?'The price or room changed. Search again.':res.status===404?'Check the access code or contact reception.':res.status===429?'Too many requests. Please wait before retrying.':'Unable to complete this step. Check your details and try again.');
 return res.json();
}
async function run(fn){
 if(processing)return;processing=true;notice('');
 document.querySelectorAll('button').forEach(x=>x.disabled=true);
 try{await fn()}catch(e){notice(e.message);el('notice').scrollIntoView()}finally{processing=false;document.querySelectorAll('button').forEach(x=>x.disabled=false)}
}
function reset(){el('offers').replaceChildren();el('guest').hidden=true;el('agree').checked=false;selection=null}
el('dates').oninput=reset;
el('guest').oninput=()=>{if(request)request=null};
el('arrive').onchange=()=>{if(el('arrive').value)el('leave').min=new Date(Date.parse(el('arrive').value)+86400000).toISOString().slice(0,10)};
function showOffer(o,q){
 const box=add(el('offers'),'article','');
 add(box,'h2',o.category+' · '+o.plan);
 for(const l of o.price.lines){
 const row=add(box,'div','');row.className='line';add(row,'span',l.date+' · '+l.name);add(row,'b',money(l.total));
 add(box,'small','Base '+money(l.base)+' · Extra '+money(l.supplement)+' · Fee '+money(l.fee)+' · Tax '+money(l.tax)+(o.price.inclusive?' included':'')+(l.terms?' · '+l.terms:''));
 }
 add(box,'p','');add(box,'strong','Total '+money(o.price.total));
 add(box,'p','Deposit '+money(o.deposit)+' · Balance '+money(o.price.total-o.deposit));
 add(box,'p','Quote expires '+when(o.until)+(o.deposit?'. Payment hold lasts '+o.webMinutes+' minutes after reservation.':' · Pay at the hotel.'));
 add(box,'b','Cancellation and refunds');add(box,'p',o.cancellationText);
 add(box,'b','Privacy');add(box,'p',o.privacyText);
 add(box,'button','Select this rate').onclick=e=>{
 selection={...q,offer:o.offer,until:o.until};request=null;
 el('offers').replaceChildren(box);e.target.remove();el('guest').hidden=false;
 el('commit').textContent=o.deposit?'Hold room for payment':'Confirm booking';el('fullname').focus();
 };
}
el('dates').onsubmit=e=>{e.preventDefault();run(async()=>{
 reset();const q={start:el('arrive').value,end:el('leave').value,guests:Number(el('party').value),category:el('category').value};
 const rows=await call('search',q);
 if(!rows.length)notice('No matching rooms. Try different dates or contact reception.');
 for(const o of rows)showOffer(o,q);
})};
function render(s){
 reset();el('dates').hidden=true;el('intro').hidden=true;el('recover').open=false;
 const b=el('result');b.hidden=false;b.replaceChildren();
 add(b,'h2',s.state+' · '+s.reference);add(b,'p',s.arrival+' to '+s.departure);
 add(b,'p','Total '+money(s.total)+' · Paid '+money(s.paid)+' · '+s.payment);
 add(b,'b','Save this private access code');add(b,'p','You need it to return. Anyone with this code can view the booking.');add(b,'code',access);
 if(s.payment==='Review'||s.state==='Expired')add(b,'p','Contact reception about any payment. Do not pay again.');
 if(s.state==='Held'&&s.payment==='Pending'){
 add(b,'p','Hold expires '+when(s.expires)+'. After payment, return here and refresh. Confirmation requires verification.');
 if(s.url){const a=add(b,'a','Pay '+money(s.deposit)+' with Paystack');a.href=s.url;a.target='_blank';a.rel='noopener noreferrer'}
 else add(b,'button','Prepare secure payment · '+money(s.deposit)).onclick=()=>run(async()=>{await call('pay',{secret:access});await refresh()});
 }
 add(b,'button','Refresh booking').onclick=()=>run(refresh);b.scrollIntoView();
}
async function refresh(){render(await call('status',{secret:access}))}
el('guest').onsubmit=e=>{e.preventDefault();run(async()=>{
 if(!request){
 access=Array.from(crypto.getRandomValues(new Uint8Array(32)),n=>n.toString(16).padStart(2,'0')).join('');
 request={...selection,accepted:true,name:el('fullname').value,email:el('email').value,secret:access};
 }
 el('secret').value=request.secret;
 try{const s=await call('reserve',request);render(s)}catch(error){
 el('recover').open=true;
 notice(error.message+' Use Check booking before trying again. Keep this private code for recovery. '+request.secret);
 el('notice').scrollIntoView();
 }
})};
el('lookup').onsubmit=e=>{e.preventDefault();run(async()=>{const saved=el('secret').value;const s=await call('status',{secret:saved});access=saved;render(s);el('secret').value=''})};
run(async()=>{
 const h=await call('info');el('hotel').textContent=h.name;el('intro').hidden=h.open;
 if(!h.open)el('intro').textContent='Online bookings are closed. Contact reception to enquire about a stay.';
 el('dates').hidden=!h.open;el('arrive').min=h.today;
 for(const t of h.categories)el('category').add(new Option(t,t));
});
</script></body></html>`;
