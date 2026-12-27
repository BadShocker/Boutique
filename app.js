'use strict';
pdfjsLib.GlobalWorkerOptions.workerSrc='pdf.worker.min.js';
const $=s=>document.querySelector(s);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const num=v=>{const n=parseFloat(String(v??'').replace(',','.'));return isFinite(n)&&n>0?n:0};
const fmt=n=>(Math.round(n*100)/100).toLocaleString('it-IT');
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,7);
const TYPES={led:['LED','#d98300'],driver:['Driver','#1f5fbf'],lock:['Serratura','#b3261e'],reader:['Lettore','#1d7a4a'],ctrl:['Centralina','#6b3fa0']};

/* icone */
function drawIcon(g,t,s){g.save();g.scale(s/48,s/48);g.fillStyle=TYPES[t][1];g.beginPath();g.arc(24,24,23,0,7);g.fill();
 g.strokeStyle=g.fillStyle='#fff';g.lineWidth=3.5;g.lineCap=g.lineJoin='round';g.beginPath();
 if(t==='led'){g.arc(24,20,8,0,7);g.moveTo(20,32);g.lineTo(28,32);g.moveTo(21,38);g.lineTo(27,38);g.stroke()}
 if(t==='driver'){g.moveTo(27,8);g.lineTo(14,27);g.lineTo(23,27);g.lineTo(20,40);g.lineTo(34,21);g.lineTo(25,21);g.closePath();g.fill()}
 if(t==='lock'){g.arc(24,19,7,Math.PI,0);g.lineTo(31,23);g.moveTo(17,19);g.lineTo(17,23);g.stroke();g.fillRect(13,23,22,15)}
 if(t==='reader'){[4,11,18].forEach(r=>{g.beginPath();g.arc(15,24,r,-.9,.9);g.stroke()})}
 if(t==='ctrl'){g.strokeRect(15,15,18,18);for(const p of [20,28]){g.moveTo(p,15);g.lineTo(p,9);g.moveTo(p,33);g.lineTo(p,39);g.moveTo(15,p);g.lineTo(9,p);g.moveTo(33,p);g.lineTo(39,p)}g.stroke()}
 g.restore()}
const ICON={};for(const t in TYPES){const c=document.createElement('canvas');c.width=c.height=96;drawIcon(c.getContext('2d'),t,96);ICON[t]=c.toDataURL()}

/* icone centrate nel cerchio: coordinate in larghezza pagina = 1000 */
function layout(p){const t=[...new Set(p.els.map(e=>e.type))],s=38,cols=Math.min(3,t.length),rows=Math.ceil(t.length/3);
 return t.map((type,i)=>{const n=Math.min(cols,t.length-Math.floor(i/3)*3);return{type,s,x:p.x-n*s/2+(i%3)*s+1,y:p.y-rows*s/2+Math.floor(i/3)*s+1}})}

/* archivio sul dispositivo */
let idb;
const open=()=>new Promise((ok,ko)=>{const r=indexedDB.open('cantiere',1);r.onupgradeneeded=()=>{r.result.createObjectStore('projects',{keyPath:'id'});r.result.createObjectStore('files')};r.onsuccess=()=>ok(r.result);r.onerror=()=>ko(r.error)});
const tx=(store,mode,fn)=>new Promise((ok,ko)=>{const t=idb.transaction(store,mode),r=fn(t.objectStore(store));t.oncomplete=()=>ok(r&&r.result);t.onerror=t.onabort=()=>ko(t.error)});
let P=null,pdf=null,page=1,zoom=1,mode='move',tab='plan',sel=null,saveT=0,armed='';
function toast(t){const e=$('#toast');e.textContent=t;e.hidden=false;clearTimeout(e.t);e.t=setTimeout(()=>e.hidden=true,3500)}
function flush(){clearTimeout(saveT);if(!P)return Promise.resolve();return tx('projects','readwrite',s=>s.put(P)).catch(()=>toast('Salvataggio non riuscito: controlla lo spazio libero.'))}
function save(){clearTimeout(saveT);saveT=setTimeout(flush,400)}
document.addEventListener('visibilitychange',()=>{if(document.hidden)flush()});

/* dati derivati */
const all=()=>P.points.flatMap(pt=>pt.els.map(e=>({pt,e})));
const metres=e=>num(e.m)||1;
const ledW=e=>num(e.qty)*num(e.w)*metres(e);
const driverName=(pt,e)=>pt.label+(e.model?' · '+e.model:'');
function load(id){const leds=all().filter(x=>x.e.type==='led'&&x.e.driver===id);return{leds,w:leds.reduce((s,x)=>s+ledW(x.e),0)}}
const suggest=w=>String(P.sizes).split(/[\s;]+/).map(num).filter(Boolean).sort((a,b)=>a-b).find(s=>s>=w*(1+num(P.margin)/100)-1e-9);
function problems(pt){const out=[];if(!pt.els.length)out.push('Nessun elemento');
 pt.els.forEach(e=>{const miss=[],n=TYPES[e.type][0];
  if(!e.model)miss.push('modello');if(!num(e.qty))miss.push('quantità');
  if(e.type==='led'){if(!num(e.w))miss.push('watt');if(!e.k)miss.push('kelvin');const d=all().find(x=>x.e.id===e.driver);
   if(!d)miss.push('driver');else if(e.feed==='i'){if(!num(d.e.mA))out.push('Il driver di questi LED non ha i mA')}}
  if(e.type==='driver'){if(!e.access)miss.push('accesso');const l=load(e.id);
   if(e.feed==='i'){if(!num(e.mA))miss.push('mA');if(l.leds.some(x=>x.e.feed!=='i'||num(x.e.mA)!==num(e.mA)))out.push(`Driver ${e.model||''}: i LED collegati non hanno la stessa corrente`)}
   else{if(!num(e.power))miss.push('potenza');else if(l.w*(1+num(P.margin)/100)>num(e.power)*Math.max(1,num(e.qty))+1e-9)out.push(`Driver ${e.model||''}: ${fmt(l.w)} W di carico, troppo con il margine`);
    if(l.leds.some(x=>x.e.feed==='i'))out.push(`Driver ${e.model||''}: LED in corrente su driver a 24 V`)}}
  if(e.type==='lock'&&!e.emergency)miss.push('apertura di emergenza');
  if((e.type==='ctrl'||e.type==='reader')&&!e.access)miss.push('accesso');
  if(miss.length)out.push(`${n}: manca ${miss.join(', ')}`)});
 return out}
function driverInfo(e){const l=load(e.id);if(!l.leds.length)return'Nessun LED collegato';
 if(e.feed==='i'){const W=l.w;return`${fmt(W)} W in serie`+(num(e.mA)?`, tensione stimata ${fmt(W/(num(e.mA)/1000))} V (verifica sul datasheet)`:'')}
 const s=suggest(l.w);return`Carico ${fmt(l.w)} W. Con margine ${fmt(num(P.margin))}%: ${s?'taglia '+fmt(s)+' W':'nessuna taglia basta, dividi su più driver'}`}
function materials(){const m={};all().forEach(({e})=>{const q=num(e.qty)*(e.type==='led'?metres(e):1);
  const spec=e.type==='driver'?(e.feed==='i'?fmt(num(e.mA))+' mA':fmt(num(e.power))+' W'):e.type==='led'?[e.k&&e.k+' K',num(e.m)?'metri':''].filter(Boolean).join(', '):'';
  const k=[e.type,e.model||'(senza modello)',spec].join('|');(m[k]=m[k]||{k,type:e.type,model:e.model||'(senza modello)',spec,need:0}).need+=q});
 return Object.values(m)}

/* viste */
async function home(){await flush();P=null;pdf=null;sel=null;sheet();
 const list=(await tx('projects','readonly',s=>s.getAll())).sort((a,b)=>b.created-a.created);
 $('#bar').innerHTML='<h1>Le mie boutique <span class="mute">v2</span></h1><button data-a="importAll">Importa backup</button>'+(list.length?'<button data-a="exportAll">Backup di tutto</button>':'');
 $('#view').innerHTML=`<div class="card"><h2 style="margin-top:0">Nuova boutique</h2><div class="row"><label>Nome<input id="nName"></label><label>Riferimento<input id="nRef"></label></div><p><label>Pianta in PDF<input id="nPdf" type="file" accept="application/pdf,.pdf"></label></p><button class="pri" data-a="create">Crea</button></div>`+
 (list.map(p=>`<div class="card row"><div style="flex:1"><strong>${esc(p.name)}</strong><div class="mute">${esc(p.ref)} · ${p.points.length} punti${p.backup?' · backup '+new Date(p.backup).toLocaleDateString('it-IT'):' · nessun backup'}</div></div><button class="pri" data-a="open" data-id="${esc(p.id)}">Apri</button></div>`).join('')||'<p class="mute">Ancora nessuna boutique. I dati restano su questo dispositivo.</p>')}
async function readPdf(buf){return pdfjsLib.getDocument({data:new Uint8Array(buf.slice(0)),isEvalSupported:false}).promise}
async function openProject(id){P=await tx('projects','readonly',s=>s.get(id));const f=await tx('files','readonly',s=>s.get(id));
 try{pdf=await readPdf(f)}catch(e){pdf=null;toast('Non riesco ad aprire il PDF.')}page=1;zoom=1;mode='move';tab='plan';render()}
function header(){$('#bar').innerHTML=`<button data-a="home">‹ Boutique</button><h1>${esc(P.name)} <span class="mute">${esc(P.ref)}</span></h1>`+
 [['plan','Pianta'],['list','Elenco'],['mat','Materiali'],['end','Stampa e backup']].map(([k,t])=>`<button data-a="tab" data-v="${k}" aria-pressed="${tab===k}">${t}</button>`).join('')}
function render(){header();const v=$('#view');
 if(tab==='plan'){v.innerHTML=`<div class="row" style="margin-bottom:8px"><button data-a="mode" data-v="move" aria-pressed="${mode==='move'}">Sposta e apri</button><button data-a="mode" data-v="draw" aria-pressed="${mode==='draw'}">Cerchia</button><button data-a="zoom" data-v="-1" aria-label="Riduci">−</button><button data-a="zoom" data-v="1" aria-label="Ingrandisci">+</button>${pdf&&pdf.numPages>1?`<button data-a="page" data-v="-1">‹</button><span>Tavola ${page}/${pdf.numPages}</span><button data-a="page" data-v="1">›</button>`:''}</div><div id="plan"><div id="stage"></div></div>`;drawPlan()}
 if(tab==='list')v.innerHTML=P.points.slice().sort((a,b)=>a.label.localeCompare(b.label,'it',{numeric:true})).map(pt=>{const pr=problems(pt);return`<div class="card"><div class="row"><strong style="font-size:20px">${esc(pt.label)}</strong>${[...new Set(pt.els.map(e=>e.type))].map(t=>`<img src="${ICON[t]}" width="26" height="26" alt="${TYPES[t][0]}">`).join('')}<span style="flex:1">${esc(pt.zone)}</span><span class="${pt.done?'ok':'mute'}">${pt.done?'✓ Fatto':'Da fare'}</span><button data-a="point" data-id="${pt.id}">Apri</button></div>
   ${pt.els.map(e=>`<div class="mute">${TYPES[e.type][0]}: ${esc(e.qty)} × ${esc(e.model||'?')}</div>`).join('')}${pr.map(x=>`<div class="warn">${esc(x)}</div>`).join('')}</div>`}).join('')||'<p class="mute">Nessun punto. Vai su Pianta, scegli Cerchia e disegna un cerchio.</p>';
 if(tab==='mat')v.innerHTML=`<div class="card row"><label>Margine driver %<input data-p="margin" inputmode="decimal" value="${esc(P.margin)}"></label><label>Taglie driver 24 V in W (le tue)<input data-p="sizes" value="${esc(P.sizes)}"></label></div>`+(materials().map(m=>{const g=num(P.got[m.k]);return`<div class="card row"><img src="${ICON[m.type]}" width="26" height="26" alt=""><div style="flex:1;min-width:150px"><strong>${esc(m.model)}</strong><div class="mute">${TYPES[m.type][0]} ${esc(m.spec)}</div></div><div>Serve <strong>${fmt(m.need)}</strong></div><label style="flex:0 0 100px">Arrivato<input inputmode="decimal" data-got="${esc(m.k)}" value="${g||''}"></label><button data-a="got" data-v="${esc(m.k)}" data-n="${m.need}">${g>=m.need&&m.need?'✓ Completo':'Tutto'}</button></div>`}).join('')||'<p class="mute">La lista si riempie da sola con quello che inserisci nei punti.</p>');
 if(tab==='end'){const bad=P.points.filter(p=>problems(p).length).length;v.innerHTML=`<div class="card"><h2 style="margin-top:0">Archivio stampabile</h2><p>Un PDF con pianta cerchiata, elenco dei punti, serrature ed emergenze, materiali.</p>${bad?`<p class="warn">${bad} punti hanno ancora dati mancanti.</p>`:''}<button class="pri" data-a="pdf">Prepara PDF</button> <span id="ready"></span></div>
  <div class="card"><h2 style="margin-top:0">Backup</h2><p>Il file contiene dati e pianta: serve per ripristinare il lavoro. Salvalo in File o su un disco.</p><button class="pri" data-a="export">Esporta backup</button> <span id="ready2"></span></div>
  <div class="card"><h2 style="margin-top:0">Elimina</h2><p class="mute">Cancella la boutique da questo dispositivo.</p><button data-a="del">${armed==='del'?'Tocca ancora per eliminare':'Elimina boutique'}</button></div>`}}

/* pianta */
let token=0;
async function drawPlan(){const st=$('#stage'),box=$('#plan');if(!st||!pdf)return;const t=++token,pg=await pdf.getPage(page);if(t!==token)return;
 const base=pg.getViewport({scale:1}),cssW=Math.max(280,box.clientWidth-2)*zoom,cssH=cssW*base.height/base.width;
 let s=cssW*Math.min(devicePixelRatio||1,2)/base.width;s=Math.min(s,Math.sqrt(14e6/(base.width*base.height)));
 const vp=pg.getViewport({scale:s}),c=document.createElement('canvas');c.width=vp.width;c.height=vp.height;
 st.style.width=cssW+'px';st.style.height=cssH+'px';st.className=mode==='draw'?'draw':'';st.dataset.h=1000*base.height/base.width;st.querySelectorAll('canvas').forEach(o=>o.width=o.height=0);st.replaceChildren(c);markers();
 await pg.render({canvasContext:c.getContext('2d'),viewport:vp}).promise}
/* zoom che tiene fermo il punto (cx,cy) dello schermo */
function setZoom(z,cx,cy){const box=$('#plan'),st=$('#stage');if(!box||!st.offsetWidth)return;z=Math.min(6,Math.max(1,z));
 const a=st.getBoundingClientRect(),fx=(cx-a.left)/a.width,fy=(cy-a.top)/a.height,k=z/zoom,w=a.width*k,h=a.height*k;zoom=z;
 st.style.width=w+'px';st.style.height=h+'px';const b=st.getBoundingClientRect();box.scrollLeft+=b.left+fx*w-cx;box.scrollTop+=b.top+fy*h-cy}
let pinch=null,pinched=0;
const two=e=>{const[a,b]=e.touches;return{d:Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY),x:(a.clientX+b.clientX)/2,y:(a.clientY+b.clientY)/2}};
document.addEventListener('touchstart',e=>{if(e.touches.length===2&&e.target.closest('#plan')){e.preventDefault();pinch=two(e);pinched=Date.now();const s=$('#stage svg');s?.querySelectorAll('polyline').forEach(l=>l.remove());s?.onpointercancel()}},{passive:false});
document.addEventListener('touchmove',e=>{if(!pinch||e.touches.length<2)return;e.preventDefault();const n=two(e),box=$('#plan');setZoom(zoom*n.d/pinch.d,pinch.x,pinch.y);box.scrollLeft-=n.x-pinch.x;box.scrollTop-=n.y-pinch.y;pinch=n;pinched=Date.now()},{passive:false});
const endPinch=e=>{if(pinch&&e.touches.length<2){pinch=null;pinched=Date.now();drawPlan()}};
document.addEventListener('touchend',endPinch);document.addEventListener('touchcancel',endPinch);
document.addEventListener('gesturestart',e=>{if(e.target.closest('#plan'))e.preventDefault()});

/* coordinate: larghezza pagina = 1000 */
function markers(){const st=$('#stage');if(!st)return;st.querySelector('svg')?.remove();const H=+st.dataset.h,ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');svg.setAttribute('viewBox',`0 0 1000 ${H}`);
 svg.innerHTML=P.points.filter(p=>p.page===page).map(p=>{return`<g data-id="${p.id}"><circle cx="${p.x}" cy="${p.y}" r="${p.r}" fill="#1f5fbf18" stroke="${p.done?'#1d7a4a':'#e0245e'}" stroke-width="2.5"/>
  <text x="${p.x-p.r}" y="${p.y-p.r}" font-size="22" font-weight="700" fill="#e0245e" stroke="#fff" stroke-width="4" paint-order="stroke">${esc(p.label)}</text>${layout(p).map(i=>`<image href="${ICON[i.type]}" x="${i.x}" y="${i.y}" width="${i.s-2}" height="${i.s-2}"/>`).join('')}</g>`}).join('');
 st.append(svg);let pts=null,line=null;
 const pos=e=>{const r=svg.getBoundingClientRect();return[(e.clientX-r.left)*1000/r.width,(e.clientY-r.top)*H/r.height]};
 svg.onpointerdown=e=>{if(mode!=='draw'||!e.isPrimary||pinch)return;svg.setPointerCapture(e.pointerId);pts=[pos(e)];line=document.createElementNS(ns,'polyline');line.setAttribute('fill','none');line.setAttribute('stroke','#e0245e');line.setAttribute('stroke-width','3');svg.append(line)};
 svg.onpointermove=e=>{if(pts){pts.push(pos(e));line.setAttribute('points',pts.join(' '))}};
 svg.onpointercancel=()=>{pts=null;line?.remove()};
 svg.onpointerup=()=>{if(!pts)return;const xs=pts.map(p=>p[0]),ys=pts.map(p=>p[1]),x=(Math.min(...xs)+Math.max(...xs))/2,y=(Math.min(...ys)+Math.max(...ys))/2,r=Math.max((Math.max(...xs)-Math.min(...xs))/2,(Math.max(...ys)-Math.min(...ys))/2);pts=null;
  const pt={id:uid(),label:nextLabel(),page,x,y,r:r<8?34:r,zone:'',notes:'',done:false,els:[]};P.points.push(pt);save();sel=pt.id;markers();sheet()};
 svg.onclick=e=>{if(mode!=='move'||Date.now()-pinched<400)return;const g=e.target.closest('g[data-id]');if(g){sel=g.dataset.id;sheet()}}}
function nextLabel(){const used=new Set(P.points.map(p=>p.label));for(let i=0;;i++){const l=(i>=26?String.fromCharCode(64+Math.floor(i/26)):'')+String.fromCharCode(65+i%26);if(!used.has(l))return l}}

/* scheda punto */
function sheet(){const s=$('#sheet'),pt=P&&P.points.find(p=>p.id===sel);if(!pt){s.hidden=true;s.innerHTML='';return}const y=s.scrollTop;s.hidden=false;
 const drivers=all().filter(x=>x.e.type==='driver');
 const f=(e,k,l,num_)=>`<label>${l}<input data-e="${e.id}" data-k="${k}" ${num_?'inputmode="decimal"':''} value="${esc(e[k])}"></label>`;
 const se=(e,k,l,o)=>`<label>${l}<select data-e="${e.id}" data-k="${k}">${o.map(([v,t])=>`<option value="${esc(v)}" ${String(e[k]??'')===v?'selected':''}>${esc(t)}</option>`).join('')}</select></label>`;
 const feed=e=>se(e,'feed','Alimentazione',[['v','24 V'],['i','Corrente']]);
 s.innerHTML=`<div class="row"><label style="flex:0 0 80px">Sigla<input data-pt="label" value="${esc(pt.label)}"></label><label>Zona<input data-pt="zone" value="${esc(pt.zone)}"></label><button class="pri" data-a="close">Chiudi</button></div>
 <p class="row">${Object.entries(TYPES).map(([t,[n]])=>`<button data-a="add" data-v="${t}"><img src="${ICON[t]}" alt="">+ ${n}</button>`).join('')}</p>
 ${pt.els.map(e=>`<div class="card"><div class="row"><img src="${ICON[e.type]}" width="28" height="28" alt=""><strong style="flex:1">${TYPES[e.type][0]}</strong><button data-a="delEl" data-v="${e.id}">${armed===e.id?'Conferma':'Togli'}</button></div><div class="row">${f(e,'model','Modello / codice')}${f(e,'qty','Quantità',1)}
  ${e.type==='led'?feed(e)+f(e,'w',num(e.m)?'W al metro':'W per pezzo',1)+f(e,'m','Metri (solo strip)',1)+(e.feed==='i'?f(e,'mA','mA',1):'')+se(e,'k','Kelvin',[['','Scegli'],['3500','3500 (perimetrali)'],['4000','4000 (vetrine)'],['2700','2700'],['3000','3000'],['5000','5000'],['altro','Altro']])+se(e,'driver','Alimentato da',[['','Scegli un driver'],...drivers.map(x=>[x.e.id,driverName(x.pt,x.e)])])+se(e,'dali','Controllo',[['','On/off'],['dali','DALI']]):''}
  ${e.type==='driver'?feed(e)+(e.feed==='i'?f(e,'mA','mA',1):f(e,'power','Potenza W',1))+se(e,'dali','Controllo',[['','On/off'],['dali','DALI']])+f(e,'access','Dove e come si accede'):''}
  ${e.type==='lock'?f(e,'emergency','Apertura di emergenza (o "non prevista")')+f(e,'access','Accesso / note'):''}
  ${e.type==='ctrl'||e.type==='reader'?f(e,'access','Dove e come si accede'):''}</div>${e.type==='driver'?`<p class="mute" data-info="${e.id}">${esc(driverInfo(e))}</p>`:''}</div>`).join('')||'<p class="mute">Aggiungi cosa va in questo punto. Per collegare i LED, crea prima il driver (in questo o in un altro punto).</p>'}
 <p><label>Note<textarea data-pt="notes" rows="2">${esc(pt.notes)}</textarea></label></p><div id="probs">${problems(pt).map(x=>`<div class="warn">${esc(x)}</div>`).join('')}</div>
 <p class="row"><label style="flex:0 0 auto;flex-direction:row;align-items:center;gap:8px;font-size:16px"><input type="checkbox" data-pt="done" ${pt.done?'checked':''}> Fatto</label><span style="flex:1"></span><button data-a="delPt">${armed===pt.id?'Tocca ancora per eliminare':'Elimina punto'}</button></p>`;s.scrollTop=y}

/* PDF di archivio */
const clean=s=>String(s??'').replace(/[≥]/g,'>=').replace(/[‘’]/g,"'").replace(/[“”]/g,'"').replace(/[^\x20-\x7e\xa0-\xff\n]/g,'?');
async function report(){const {jsPDF}=window.jspdf,doc=new jsPDF({unit:'mm',format:'a4'});
 doc.setFontSize(20);doc.text(clean(P.name),14,22);doc.setFontSize(11);doc.text(clean(`Riferimento: ${P.ref}\nStampato il ${new Date().toLocaleDateString('it-IT')}`),14,31);
 const table=(title,head,body)=>{if(!body.length)return;doc.addPage('a4','landscape');doc.setFontSize(14);doc.text(title,14,14);doc.autoTable({startY:18,head:[head],body:body.map(r=>r.map(clean)),styles:{fontSize:9,cellPadding:2,overflow:'linebreak'},headStyles:{fillColor:[31,95,191]}})};
 if(pdf)for(let n=1;n<=pdf.numPages;n++){const pg=await pdf.getPage(n),b=pg.getViewport({scale:1}),s=Math.min(2600/b.width,Math.sqrt(8e6/(b.width*b.height))),vp=pg.getViewport({scale:s}),c=document.createElement('canvas');c.width=vp.width;c.height=vp.height;const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);await pg.render({canvasContext:g,viewport:vp}).promise;
  const k=c.width/1000;for(const p of P.points.filter(p=>p.page===n)){g.strokeStyle='#e0245e';g.lineWidth=2.5*k;g.beginPath();g.arc(p.x*k,p.y*k,p.r*k,0,7);g.stroke();g.font=`700 ${22*k}px sans-serif`;g.lineWidth=4*k;g.strokeStyle='#fff';g.strokeText(p.label,(p.x-p.r)*k,(p.y-p.r)*k);g.fillStyle='#e0245e';g.fillText(p.label,(p.x-p.r)*k,(p.y-p.r)*k);
    layout(p).forEach(i=>{g.save();g.translate(i.x*k,i.y*k);drawIcon(g,i.type,(i.s-2)*k);g.restore()})}
  const land=c.width>c.height;doc.addPage('a4',land?'landscape':'portrait');const W=land?297:210,H=land?210:297,r=Math.min((W-16)/c.width,(H-24)/c.height);doc.setFontSize(10);doc.text(clean(`${P.name} - tavola ${n}   |   Legenda: fulmine driver, lampadina LED, lucchetto serratura, onde lettore, chip centralina`),8,9);doc.addImage(c.toDataURL('image/jpeg',.85),'JPEG',8,14,c.width*r,c.height*r)}
 const sorted=P.points.slice().sort((a,b)=>a.label.localeCompare(b.label,'it',{numeric:true}));
 const detail=e=>{const d=all().find(x=>x.e.id===e.driver);return[e.type==='led'&&`${e.feed==='i'?fmt(num(e.mA))+' mA':'24 V'}, ${num(e.w)} W${num(e.m)?'/m x '+fmt(num(e.m))+' m':''}, ${e.k||'?'} K`,e.type==='led'&&`driver ${d?driverName(d.pt,d.e):'?'}`,e.type==='driver'&&(e.feed==='i'?fmt(num(e.mA))+' mA':fmt(num(e.power))+' W'),e.type==='driver'&&driverInfo(e),e.dali&&'DALI',e.emergency&&'Emergenza: '+e.emergency,e.access&&'Accesso: '+e.access].filter(Boolean).join('; ')};
 table('Elenco dei punti',['Punto','Zona','Cosa','Q.tà','Modello','Dettagli','Note','Fatto'],sorted.flatMap(p=>(p.els.length?p.els:[null]).map((e,i)=>[p.label,p.zone,e?TYPES[e.type][0]:'-',e?e.qty:'',e?e.model:'',e?detail(e):'',i?'':p.notes,p.done?'si':'no'])));
 table('Serrature e aperture di emergenza',['Punto','Zona','Modello','Apertura di emergenza','Accesso'],sorted.flatMap(p=>p.els.filter(e=>e.type==='lock').map(e=>[p.label,p.zone,e.model,e.emergency,e.access])));
 table('Materiali',['Tipo','Modello','Specifica','Serve','Arrivato'],materials().map(m=>[TYPES[m.type][0],m.model,m.spec,fmt(m.need),fmt(num(P.got[m.k]))]));
 return doc.output('blob')}

/* file */
let outFile=null;
function offer(where,blob,name){outFile=new File([blob],name,{type:blob.type});$(where).innerHTML='<button class="pri" data-a="share">Salva o condividi il file</button>'}
const safe=s=>s.replace(/[^\p{L}\p{N} _-]/gu,'').trim()||'boutique';
const b64=buf=>new Promise(ok=>{const r=new FileReader();r.onload=()=>ok(r.result.split(',')[1]);r.readAsDataURL(new Blob([buf]))});
const unb64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0)).buffer;
async function backupBlob(list){const items=[];for(const p of list)items.push({project:p,pdf:await b64(await tx('files','readonly',s=>s.get(p.id)))});return new Blob([JSON.stringify({app:'cantiere',v:1,items})],{type:'application/json'})}
const validId=s=>typeof s==='string'&&/^[a-z0-9]{1,30}$/.test(s);
async function restore(file){try{const d=JSON.parse(await file.text());if(d.app!=='cantiere'||!Array.isArray(d.items))throw 0;let n=0;
  for(const it of d.items){const p=it.project;if(!validId(p.id)||!p.points.every(x=>validId(x.id)&&x.els.every(e=>validId(e.id)&&TYPES[e.type])&&[x.x,x.y,x.r,x.page].every(Number.isFinite)))throw 0;
   if(await tx('projects','readonly',s=>s.get(p.id))){p.id=uid();p.name+=' (ripristinato)'}
   await tx('files','readwrite',s=>s.put(unb64(it.pdf),p.id));await tx('projects','readwrite',s=>s.put(p));n++}
  toast(`Ripristinate: ${n}`);home()}catch(e){toast('Questo file non è un backup valido.')}}

/* eventi */
const twice=key=>{if(armed===key){armed='';return true}armed=key;return false};
document.addEventListener('click',async ev=>{const b=ev.target.closest('button[data-a]');if(!b)return;const {a,v,id}=b.dataset,pt=P&&P.points.find(p=>p.id===sel);
 if(a==='home')home();
 else if(a==='create'){const name=$('#nName').value.trim(),file=$('#nPdf').files[0];if(!name||!file){toast('Servono il nome e il PDF della pianta.');return}
  const buf=await file.arrayBuffer();try{await readPdf(buf)}catch(e){toast('PDF non leggibile (protetto o danneggiato).');return}
  const p={id:uid(),name,ref:$('#nRef').value.trim(),created:Date.now(),margin:30,sizes:'15 30 60 100 150',points:[],got:{}};
  try{await tx('files','readwrite',s=>s.put(buf,p.id));await tx('projects','readwrite',s=>s.put(p))}catch(e){toast('Spazio insufficiente per salvare la pianta.');return}openProject(p.id)}
 else if(a==='open')openProject(id);
 else if(a==='tab'){tab=v;sel=null;armed='';sheet();render()}
 else if(a==='mode'){mode=v;render()}
 else if(a==='zoom'){const box=$('#plan'),r=box.getBoundingClientRect();setZoom(zoom*(v>0?1.4:1/1.4),r.left+r.width/2,r.top+r.height/2);drawPlan()}
 else if(a==='page'){page=Math.min(pdf.numPages,Math.max(1,page+ +v));render()}
 else if(a==='point'){sel=id;sheet()}
 else if(a==='close'){sel=null;armed='';sheet();render()}
 else if(a==='add'){const e={id:uid(),type:v,model:'',qty:'1'};if(v==='led'||v==='driver')e.feed='v';if(v==='led'){e.w='';e.m='';e.k='';const d=pt.els.find(x=>x.type==='driver');e.driver=d?d.id:''}pt.els.push(e);save();sheet();markers()}
 else if(a==='delEl'){if(twice(v)){pt.els=pt.els.filter(e=>e.id!==v);save();markers()}sheet()}
 else if(a==='delPt'){if(twice(pt.id)){P.points=P.points.filter(p=>p!==pt);sel=null;save();render()}sheet()}
 else if(a==='got'){P.got[v]=+b.dataset.n;save();render()}
 else if(a==='pdf'){b.disabled=true;b.textContent='Preparo…';try{const blob=await report();b.textContent='Prepara PDF';offer('#ready',blob,safe(P.name)+'.pdf')}catch(e){console.error(e);toast('PDF non creato.');b.textContent='Prepara PDF'}b.disabled=false}
 else if(a==='export'){P.backup=Date.now();await flush();offer('#ready2',await backupBlob([P]),safe(P.name)+' backup.json')}
 else if(a==='exportAll'){const list=await tx('projects','readonly',s=>s.getAll());list.forEach(p=>p.backup=Date.now());for(const p of list)await tx('projects','readwrite',s=>s.put(p));
  outFile=new File([await backupBlob(list)],'cantiere backup completo.json',{type:'application/json'});b.dataset.a='share';b.textContent='Salva il backup'}
 else if(a==='share'){if(navigator.canShare?.({files:[outFile]})){try{await navigator.share({files:[outFile]});return}catch(e){if(e.name==='AbortError')return}}
  const l=document.createElement('a');l.href=URL.createObjectURL(outFile);l.download=outFile.name;document.body.append(l);l.click();l.remove()}
 else if(a==='importAll'){const i=document.createElement('input');i.type='file';i.accept='.json,application/json';i.onchange=()=>restore(i.files[0]);i.click()}
 else if(a==='del'){if(twice('del')){const pid=P.id;clearTimeout(saveT);P=null;await tx('projects','readwrite',s=>s.delete(pid));await tx('files','readwrite',s=>s.delete(pid));home()}else render()}});
function edit(ev){const t=ev.target,d=t.dataset;if(!P)return;const pt=P.points.find(p=>p.id===sel);
 if(d.pt&&pt){pt[d.pt]=t.type==='checkbox'?t.checked:t.value;markers()}
 else if(d.e&&pt){pt.els.find(e=>e.id===d.e)[d.k]=t.value}
 else if(d.p){P[d.p]=t.value}else if(d.got!==undefined){P.got[d.got]=t.value}else return;
 save();if(pt&&!$('#sheet').hidden){$('#probs').innerHTML=problems(pt).map(x=>`<div class="warn">${esc(x)}</div>`).join('');pt.els.filter(e=>e.type==='driver').forEach(e=>{const p=$(`[data-info="${e.id}"]`);if(p)p.textContent=driverInfo(e)})}}
document.addEventListener('input',edit);
document.addEventListener('change',ev=>{edit(ev);const k=ev.target.dataset.k;if(ev.target.tagName==='SELECT'&&(k==='feed'))sheet()});

(async()=>{try{idb=await open()}catch(e){$('#view').textContent='Questo browser non permette di salvare i dati (navigazione privata?).';return}
 navigator.storage?.persist?.();if('serviceWorker'in navigator)navigator.serviceWorker.register('sw.js');home()})();
