// Dependency-free DOM contract tests. These do not replace browser rendering tests.
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),assert=require('node:assert/strict');
const dir=path.join(__dirname,'..','ui');
const html=fs.readFileSync(path.join(dir,'index.html'),'utf8');
const client=fs.readFileSync(path.join(dir,'client.js'),'utf8');
const demo=fs.readFileSync(path.join(dir,'demo.js'),'utf8');
function surface(withDemo=true,backend=null){
 const nodes={}, timers=[], draws=[];
 class El{
  constructor(tag='div'){this.tag=tag;this.textContent='';this.hidden=false;this.disabled=false;this.checked=false;this.open=false;this.value='';this.attrs={};this.style={};this.listeners={};this.children=[];this.className='';this.clientWidth=360;this.clientHeight=180;this.classList={toggle:(n,on)=>{let a=this.className.split(' ').filter(Boolean).filter(k=>k!==n);if(on)a.push(n);this.className=a.join(' ');}};}
  set id(v){this._id=v;nodes[v]=this;}get id(){return this._id;}
  append(...v){this.children.push(...v);for(const child of v)if(child&&typeof child==='object')child.parentElement=this;}
  setAttribute(k,v){this.attrs[k]=v;}removeAttribute(k){delete this.attrs[k];}addEventListener(k,f){this.listeners[k]=f;}
  contains(child){return child===this||this.children.some(c=>c&&typeof c.contains==='function'&&c.contains(child));}
  getBoundingClientRect(){return{width:this.clientWidth,height:this.clientHeight,left:0,top:0};}
  getContext(kind){
   if(this.tag!=='canvas'||kind!=='2d')return null;
   if(!this.ctx){this.ctx={measureText:text=>({width:String(text).length*6})};
    for(const name of ['setTransform','clearRect','beginPath','moveTo','lineTo','stroke','fill','fillRect','strokeRect','fillText','save','restore','rect','clip','arc','closePath','setLineDash'])
     this.ctx[name]=(...args)=>{for(const n of args)if(typeof n==='number')assert.ok(Number.isFinite(n),'Canvas '+name+' received non-finite coordinate');draws.push({id:this.id,name,args});};
   }return this.ctx;
  }
 }
 const root=new El('root'),stack=[root],voidTags=new Set(['area','base','br','col','embed','hr','img','input','link','meta','param','source','track','wbr']);
 for(const match of html.matchAll(/<(\/?)([a-z][a-z0-9]*)\b[^>]*>/gi)){
  const tag=match[2].toLowerCase();
  if(match[1]){for(let i=stack.length-1;i>0;i--)if(stack[i].tag===tag){stack.length=i;break;}continue;}
  const e=new El(tag);for(const a of match[0].matchAll(/\b([\w:-]+)="([^"]*)"/g))e.attrs[a[1]]=a[2];
  if(e.attrs.id)e.id=e.attrs.id;e.className=e.attrs.class||'';e.value=e.attrs.value||'';
  e.disabled=/\sdisabled(?:\s|=|>)/.test(match[0]);e.hidden=/\shidden(?:\s|=|>)/.test(match[0]);e.open=/\sopen(?:\s|=|>)/.test(match[0]);
  stack.at(-1).append(e);if(!voidTags.has(tag)&&!match[0].endsWith('/>'))stack.push(e);
 }
 nodes.mode.value='daily';if(nodes.delay)nodes.delay.value='0';
 const fetches=[];
 const c={console,URL,URLSearchParams,AbortController,Date,JSON,Math,Number,String,Object,Promise,Error,devicePixelRatio:1,location:{href:'http://192.168.33.1/script/7/ui',protocol:'http:',search:''},document:{getElementById:id=>{if(!nodes[id])throw Error('Missing element '+id);return nodes[id];},createElement:tag=>new El(tag)},setTimeout:f=>{timers.push(f);return timers.length;},clearTimeout:()=>{},addEventListener:()=>{},fetch:async(url,opt)=>{fetches.push([url,opt]);if(!backend||withDemo)throw Error('offline');const method=new URL(url).pathname.endsWith('/history')?'history':'request';const value=await backend[method](opt.body?JSON.parse(opt.body):undefined);return{ok:true,status:200,json:async()=>value};}};
 c.window=c;vm.createContext(c);if(withDemo){if(backend)c.VSC_DEMO=backend;else vm.runInContext(demo,c);}vm.runInContext(client,c);return{c,nodes,timers,fetches,draws,root};
}
const flush=()=>new Promise(r=>setImmediate(r));
let checks=0;
function check(value,message){checks++;assert(value,message);}
function equal(actual,expected,message){checks++;assert.equal(actual,expected,message);}
function deep(actual,expected,message){checks++;assert.deepEqual(actual,expected,message);}
function toggle(node,open){node.open=open;if(node.listeners.toggle)node.listeners.toggle();}
function input(node,value){node.value=String(value);if(node.listeners.input)node.listeners.input({target:node});}
function descendants(node){return[node,...node.children.flatMap(child=>descendants(child))];}
function lastCurve(draws,id){const frame=draws.slice(draws.findLastIndex(op=>op.id===id&&op.name==='clearRect')+1).filter(op=>op.id===id);const end=frame.findLastIndex(op=>op.name==='stroke');const start=frame.slice(0,end).findLastIndex(op=>op.name==='beginPath');return frame.slice(start+1,end).filter(op=>['moveTo','lineTo'].includes(op.name)).map(op=>({name:op.name,args:op.args}));}
(async()=>{
 const ui=surface(),{c,nodes:n,fetches,draws}=ui;await flush();
 check(n.start.disabled);equal(n.demoBanner.hidden,false);equal(n.soc.value,'');
 for(const removed of ['planNote','estimateNote','fullSummary','fullChartNote','planStart','target','planTime','lastPanel','coefficient','calibrationDetails','lastText'])check(!n[removed],'instruction-only or replaced element removed: '+removed);
 // Preserve the original four configuration values and all five charging modes.
 equal(n.configInputs.children.length,4);check(n.configInputs.contains(n.cfg_voltage));check(n.configInputs.contains(n.cfg_capacityAh));check(n.configInputs.contains(n.cfg_chargerA));check(n.configInputs.contains(n.cfg_efficiency));
 check(n.configInputs.children.every(label=>!label.children.some(node=>node.tag==='small')),'configuration retains fields without instructional paragraphs');
 check(!n.advancedSettings.open);check(n.advancedSettings.contains(n.cfg_fullMaxHours));check(!n.chartPanel.open);check(n.calibrationPanel.hidden);check(n.calibrationSaved.hidden);
 check(n.configView.contains(n.calibrationSettings));check(n.calibrationSettings.contains(n.resetCalibration));check(n.calibrationSettings.hidden,'reset settings stay hidden until a calibration exists');
 check(!n.configForm.contains(n.calibrationForm),'calibration is not nested inside the settings form');
 deep(n.mode.children.map(option=>option.value),['storage','daily','extended','custom','full']);
 const monitor=descendants(n.chargeView).find(node=>node.className.split(' ').includes('monitor'));
 check(monitor.contains(n.calibrationPanel),'final battery reading belongs to the charging status card');
 check(n.calibrationPanel.contains(n.calibrationForm));check(n.calibrationForm.contains(n.finalSoc));check(n.calibrationForm.contains(n.calibrate));
 for(let node=n.calibrationForm;node&&node!==monitor;node=node.parentElement)check(node.tag!=='details','the final reading must not be hidden inside a collapsed menu');
 const metrics=descendants(monitor).find(node=>node.className.split(' ').includes('metrics'));
 deep(metrics.children.map(box=>box.children.find(node=>node.tag==='strong').id),['initialSoc','monitorTarget','elapsed','eta'],'monitor contains only bike percentages and times');
 deep(descendants(n.chargeView).filter(node=>node.tag==='canvas').map(node=>node.id),['chartForecast'],'only the forecast-variation graph remains');
 for(const old of ['power','current','voltage','used','budget','remaining','addedCharge','chartPower','chartEnergy','chartCurrent','chartVoltage','electricalDetails'])check(!n[old],'no AC widget: '+old);
 check(n.lowPowerFields.hidden);check(n.cfg_endPowerW.disabled&&n.cfg_endHoldMin.disabled);
 n.fullEndEnabled.checked=true;n.fullEndEnabled.listeners.change();check(!n.lowPowerFields.hidden);check(!n.cfg_endPowerW.disabled&&!n.cfg_endHoldMin.disabled);
 n.fullEndEnabled.checked=false;n.fullEndEnabled.listeners.change();check(n.lowPowerFields.hidden);check(n.cfg_endPowerW.disabled&&n.cfg_endHoldMin.disabled);
 n.soc.value='50';n.soc.listeners.input();check(n.start.disabled,'a percentage cannot bypass unconfirmed battery labels');
 n.confirmed.checked=true;n.configForm.listeners.input({target:n.cfg_capacityAh});check(!n.confirmed.checked,'changing a physical label value invalidates its confirmation');
 n.soc.value='';n.soc.listeners.input();n.confirmed.checked=true;n.configForm.onsubmit({preventDefault(){}});await flush();check(n.start.disabled);
 n.soc.value='50';n.soc.listeners.input();check(!n.start.disabled);
 n.chargeForm.onsubmit({preventDefault(){}});await flush();check(n.chargeFields.disabled);equal(n.relay.textContent,'Presa accesa');check(n.eta.textContent!=='—');equal(n.initialSoc.textContent,'50%');equal(n.monitorTarget.textContent,'80%');
 check(n.calibrationPanel.hidden,'no final-reading form while the charge is active');
 // The simulation integrates its advertised 170 / 120 / 170 W phases without fabricated energy.
 equal(c.VSC_DEMO.request().session.etaSec,7200,'first ETA uses nominal battery/charger data');
 toggle(n.chartPanel,true);await flush();
 for(let i=1;i<=9;i++){
  n.advance.onclick();await flush();const simulated=c.VSC_DEMO.request();
  if(i===2)check(Math.abs(simulated.session.usedWh-85)<1e-6,'first 30 minutes at 170 W add 85 Wh');
  if(i===3)check(Math.abs(simulated.session.etaSec-6150)<=1,'after slowdown settles, ETA follows 120 W');
  if(i===4)check(Math.abs(simulated.session.usedWh-145)<1e-6,'second 30 minutes at 120 W add 60 Wh');
  if(i===5)check(Math.abs(simulated.session.etaSec-2806)<=1,'after recovery settles, ETA follows 170 W');
  if(i===8){check(Math.abs(simulated.session.usedWh-315)<1e-6);equal(simulated.state,'charging','315 Wh must not satisfy the 320 Wh target');}
 }
 check(Math.abs(c.VSC_DEMO.request().session.elapsedSec-(3600+175/170*3600))<.001,'completion time agrees with the power integral');
 equal(n.relay.textContent,'Presa spenta');equal(n.estimated.textContent,'80%');equal(n.soc.value,'');check(n.start.disabled);check(!n.calibrationPanel.hidden);check(!n.calibrationForm.hidden);check(n.calibrationSaved.hidden);check(!n.finalSoc.disabled&&n.calibrate.disabled,'the final-reading field is available but empty values cannot be saved');
 const partialState=c.VSC_DEMO.request(),partialHistory=c.VSC_DEMO.history();
 equal(partialHistory.sessionId,partialState.session.id);check(partialHistory.points.length>2);check(partialHistory.points.every(point=>point.length===7));equal(partialHistory.points.at(-1)[6],0);
 check(draws.some(op=>op.id==='chartForecast'&&op.name==='arc'),'draw a final forecast-variation point');
 check(/min/.test(n.chartForecast.attrs['aria-label'])&&!/NaN|undefined/.test(n.chartForecast.attrs['aria-label']),'accessible variation value in minutes');
 const demoRequest=c.VSC_DEMO.request;let demoCalibrationRequests=0;
 c.VSC_DEMO.request=body=>{if(body&&body.action==='calibrate')demoCalibrationRequests++;return demoRequest(body);};
 input(n.finalSoc,55);check(n.calibrate.disabled,'a five-point increase is blocked before submission');n.calibrationForm.onsubmit({preventDefault(){}});await flush();
 check(!n.calibrationForm.hidden&&n.calibrationSaved.hidden,'a blocked reading cannot display a saved confirmation');equal(n.finalSoc.value,'55','a blocked reading stays available to correct');equal(c.VSC_DEMO.request().calibration.samples,0,'a blocked reading must not update calibration');equal(demoCalibrationRequests,0,'invalid input sends no calibration command');
 n.tabCharge.onclick();await flush();equal(n.finalSoc.value,'55');check(n.calibrate.disabled,'polling keeps the invalid reading blocked');
 input(n.finalSoc,81);check(!n.calibrate.disabled,'a valid final reading enables saving');n.tabCharge.onclick();await flush();equal(n.finalSoc.value,'81','status refresh must preserve a reading being typed');
 n.calibrationForm.onsubmit({preventDefault(){}});n.calibrationForm.onsubmit({preventDefault(){}});await flush();equal(demoCalibrationRequests,1,'two concurrent submits send only one calibration command');
 const savedState=c.VSC_DEMO.request();equal(savedState.calibration.samples,1,'concurrent save clicks count the session only once');equal(savedState.last.finalSoc,81);check(savedState.last.calibrated);check(savedState.config.k!==partialState.config.k,'saving the measured percentage updates the next-charge coefficient');
 check(n.calibrationForm.hidden);check(!n.calibrationPanel.hidden);check(!n.calibrationSaved.hidden);check(!!n.calibrationSaved.textContent,'saved confirmation is visible in the charging status card');check(n.calibrationError.hidden,'a successful correction clears the previous validation error');
 check(!n.calibrationSettings.hidden,'settings keep the reset control reachable after calibration');check(!n.resetCalibration.disabled);
 const savedReload=surface(true,c.VSC_DEMO);await flush();check(!savedReload.nodes.calibrationPanel.hidden);check(savedReload.nodes.calibrationForm.hidden);check(!savedReload.nodes.calibrationSaved.hidden,'reopening shows the persisted calibration result instead of a new form');equal(c.VSC_DEMO.request().calibration.samples,1);
 n.resetCalibration.onclick();await flush();check(n.resetCalibration.disabled&&c.VSC_DEMO.request().calibration.samples===0);check(n.calibrationSettings.hidden);check(!n.calibrationPanel.hidden&&!n.calibrationForm.hidden,'reset makes the eligible reading available again');
 n.soc.value='50';n.mode.value='custom';n.customTarget.value='96';n.mode.listeners.input();check(n.start.disabled);
 n.customTarget.value='70';n.mode.listeners.input();check(!n.start.disabled);
 n.soc.value='30';n.mode.value='full';n.mode.listeners.input();n.chargeForm.onsubmit({preventDefault(){}});await flush();
 equal(n.estimated.textContent,'—');check(n.customTarget.disabled);equal(n.eta.textContent,'—');check(n.chartPanel.hidden);check(n.progress.hidden);check(!('aria-valuenow' in n.progress.attrs));check(n.etaWarning.hidden);check(n.calibrationPanel.hidden,'a new active charge hides the previous feedback');
 const fullState=c.VSC_DEMO.request();
 const fullNetwork=surface(false,{request:()=>fullState,history:()=>{throw Error('full mode must not request estimated history');}});await flush();toggle(fullNetwork.nodes.chartPanel,true);await flush();
 check(!fullNetwork.fetches.some(([url])=>url.endsWith('/history')));check(!fullNetwork.draws.some(op=>op.name==='arc'));
 const reload=surface(true,c.VSC_DEMO);await flush();
 equal(reload.nodes.soc.value,'30');equal(reload.nodes.mode.value,'full');equal(reload.nodes.monitorTarget.textContent,'100%');check(reload.nodes.chargeFields.disabled);check(reload.nodes.start.disabled);equal(reload.nodes.eta.textContent,'—');
 reload.nodes.stop.onclick();await flush();equal(reload.nodes.relay.textContent,'Presa spenta');equal(reload.nodes.soc.value,'');check(reload.nodes.start.disabled);check(reload.nodes.calibrationForm.hidden);check(reload.nodes.calibrationPanel.hidden,'full charge is not used for percentage calibration');equal(fetches.length,0);
 reload.nodes.soc.value='40';reload.nodes.mode.value='extended';reload.nodes.mode.listeners.input();reload.nodes.chargeForm.onsubmit({preventDefault(){}});await flush();equal(reload.nodes.monitorTarget.textContent,'90%');
 const extended=surface(true,c.VSC_DEMO);await flush();equal(extended.nodes.soc.value,'40');equal(extended.nodes.mode.value,'extended');equal(extended.nodes.monitorTarget.textContent,'90%');check(extended.nodes.chargeFields.disabled);
 for(let i=0;i<4;i++){extended.nodes.advance.onclick();await flush();}
 extended.nodes.stop.onclick();await flush();check(!extended.nodes.calibrationPanel.hidden&&!extended.nodes.calibrationForm.hidden,'a valid manual stop offers the same visible final-reading form');
 input(extended.nodes.finalSoc,60);extended.nodes.calibrationForm.onsubmit({preventDefault(){}});await flush();equal(c.VSC_DEMO.request().last.finalSoc,60);check(!extended.nodes.calibrationSaved.hidden);check(extended.nodes.calibrationForm.hidden);
 const failed=c.VSC_DEMO.request();failed.session=null;failed.last.mode='daily';failed.last.stopReason='TIME_LIMIT';failed.last.calibrated=false;
 const fault=surface(true,{request:()=>failed,advance(){}});await flush();check(fault.nodes.calibrationForm.hidden);check(fault.nodes.calibrationPanel.hidden,'an incomplete session must not offer calibration');
 // Calibration eligibility uses the measured final reading, not the target or current estimate.
 const gateState=JSON.parse(JSON.stringify(partialState));gateState.session=null;gateState.state='stopped';gateState.relay=false;gateState.calibration={samples:0,source:'nominale'};
 const baseLast={...gateState.last,id:'gate-range',startSoc:50,targetSoc:80,estimatedSoc:80,usedWh:280,started:true,calibrated:false,stopReason:'MANUAL',profile:'48/20/3/0.9'};gateState.last={...baseLast};
 const gatePosts=[];
 const gated=surface(false,{request:body=>{if(body){gatePosts.push(body);throw Error('Salvataggio non riuscito: riprova.');}return gateState;}});await flush();const gn=gated.nodes;
 check(!gn.calibrationPanel.hidden&&!gn.finalSoc.disabled&&gn.calibrate.disabled,'eligible completed charge shows an empty field with Save disabled');
 check(typeof gn.finalSoc.listeners.input==='function','input changes must update the calibration gate immediately');
 equal(Number(gn.finalSoc.min??gn.finalSoc.attrs.min),70,'minimum final reading is start plus twenty points');equal(Number(gn.finalSoc.max??gn.finalSoc.attrs.max),90,'maximum final reading is ninety percent');
 check(!gn.calibrationHint.hidden&&/70/.test(gn.calibrationHint.textContent)&&/90/.test(gn.calibrationHint.textContent),'the allowed interval is visible next to the field');
 for(const invalid of ['',69,70.5,91]){input(gn.finalSoc,invalid);check(gn.calibrate.disabled,'invalid reading is blocked: '+invalid);gn.calibrationForm.onsubmit({preventDefault(){}});await flush();}
 equal(gatePosts.length,0,'empty, too-small, fractional and above-90 values never reach the backend');
 input(gn.finalSoc,70);check(!gn.calibrate.disabled,'exactly twenty percentage points is accepted');
 input(gn.finalSoc,90);check(!gn.calibrate.disabled,'exactly ninety percent is accepted');
 gn.finalSoc.value='91';gn.calibrationForm.onsubmit({preventDefault(){}});await flush();equal(gatePosts.length,0,'submit revalidates even without a preceding input event');check(gn.calibrate.disabled);
 input(gn.finalSoc,80);gn.calibrationForm.onsubmit({preventDefault(){}});await flush();equal(gatePosts.length,1);equal(gatePosts[0].finalSoc,80);
 check(!gn.calibrationError.hidden&&!!gn.calibrationError.textContent,'a backend rejection remains visible beside the field');check(gn.calibrationPanel.contains(gn.calibrationError));
 check(!gn.calibrationForm.hidden&&gn.calibrationSaved.hidden,'failed storage cannot show a saved confirmation');equal(gn.finalSoc.value,'80','backend rejection preserves the number to retry');
 gn.tabCharge.onclick();await flush();equal(gn.finalSoc.value,'80');check(!gn.calibrationError.hidden,'polling does not erase the backend error');
 for(const [name,patch] of [['start above seventy',{startSoc:71}],['never started',{started:false}],['zero energy',{usedWh:0}],['missing energy',{usedWh:null}],['too little energy for twenty points',{usedWh:1}],['different battery profile',{profile:'48/20/3/0.8'}]]){
  gateState.last={...baseLast,...patch};gn.tabCharge.onclick();await flush();check(gn.calibrationPanel.hidden,'hide unusable session: '+name);check(gn.calibrationForm.hidden&&gn.calibrate.disabled,'unusable session cannot submit: '+name);
 }
 gateState.last={...baseLast,id:'boundary-ninety',startSoc:70,targetSoc:90,estimatedSoc:90,usedWh:200};gn.tabCharge.onclick();await flush();
 check(!gn.calibrationPanel.hidden,'start at seventy still permits a final reading of ninety');equal(Number(gn.finalSoc.min??gn.finalSoc.attrs.min),90);equal(Number(gn.finalSoc.max??gn.finalSoc.attrs.max),90);
 input(gn.finalSoc,90);check(!gn.calibrate.disabled,'the exact start70/final90 boundary remains usable');
 gateState.last={...baseLast,id:'estimated-short',targetSoc:60,estimatedSoc:60,usedWh:140};gn.tabCharge.onclick();await flush();
 check(!gn.calibrationPanel.hidden,'an estimated gain below twenty cannot exclude a plausible measured gain');input(gn.finalSoc,70);check(!gn.calibrate.disabled,'actual final reading, not estimate or target, determines the increase');
 equal(gatePosts.length,1,'eligibility checks and reading changes perform no extra writes');
 // Reopening a real-device page is read-only, and closed graphs do not fetch history.
 let readingStatus=false;
 const network=surface(false,{request:async()=>{readingStatus=true;await Promise.resolve();readingStatus=false;return partialState;},history:()=>{check(!readingStatus,'history must wait for the status response');return partialHistory;}});await flush();
 equal(network.fetches.length,1);equal(network.fetches[0][0],'http://192.168.33.1/script/7/api');
 toggle(network.nodes.chartPanel,true);await flush();
 equal(network.fetches.at(-1)[0],'http://192.168.33.1/script/7/history');check(network.fetches.every(([,options])=>options.method==='GET'));
 check(network.draws.some(op=>op.id==='chartForecast'&&op.name==='arc'));equal(network.nodes.estimated.textContent,'80%');check(network.nodes.start.disabled,'reopening must still require a fresh starting percentage');
 const historyReads=network.fetches.filter(([url])=>url.endsWith('/history')).length;
 toggle(network.nodes.chartPanel,false);toggle(network.nodes.chartPanel,true);await flush();equal(network.fetches.filter(([url])=>url.endsWith('/history')).length,historyReads,'history reads are throttled');
 // Battery-input energy is explicitly estimated using the session's frozen efficiency.
 const energyState=JSON.parse(JSON.stringify(partialState));energyState.state='charging';energyState.relay=true;energyState.last=null;
 Object.assign(energyState.session,{startSoc:50,targetSoc:80,mode:'daily',budgetWh:320,usedWh:160,profile:'48/20/3/0.9',energyEfficiency:.9,estimatedSoc:65,elapsedSec:120,etaSec:3000,maxSec:6000,stopReason:''});
 const energy=surface(false,{request:()=>energyState});await flush();const en=energy.nodes;
 check(!en.energyPanel.hidden);equal(en.energyAdded.textContent,'144 Wh');equal(en.energyTarget.textContent,'288 Wh');equal(en.energyFill.style.width,'50%');
 equal(Number(en.energyProgress.attrs['aria-valuenow']),144);equal(Number(en.energyProgress.attrs['aria-valuemax']),288);
 energyState.session.usedWh=0;en.tabCharge.onclick();await flush();equal(en.energyAdded.textContent,'0 Wh');equal(en.energyFill.style.width,'0%');equal(Number(en.energyProgress.attrs['aria-valuenow']),0);
 energyState.session.usedWh=400;en.tabCharge.onclick();await flush();equal(en.energyAdded.textContent,'360 Wh');equal(en.energyTarget.textContent,'288 Wh');equal(en.energyFill.style.width,'100%');equal(Number(en.energyProgress.attrs['aria-valuenow']),288,'progress is clamped, displayed estimated Wh are not');
 energyState.session.usedWh=160;energyState.state='stopped';energyState.relay=false;energyState.session.stopReason='MANUAL';energyState.config.efficiency=.7;en.tabCharge.onclick();await flush();
 equal(en.energyAdded.textContent,'144 Wh');equal(en.energyTarget.textContent,'288 Wh','editing configuration cannot rewrite a completed session');
 delete energyState.session.energyEfficiency;en.tabCharge.onclick();await flush();equal(en.energyAdded.textContent,'144 Wh');equal(en.energyTarget.textContent,'288 Wh','legacy sessions use their stored profile, not current configuration');
 for(const invalid of [null,0,1.5,'0.9']){
  energyState.session.energyEfficiency=invalid;en.tabCharge.onclick();await flush();
  equal(en.energyAdded.textContent,'—');equal(en.energyTarget.textContent,'—');check(!('aria-valuenow' in en.energyProgress.attrs),'an invalid explicit efficiency cannot silently fall back to profile');
 }
 delete energyState.session.energyEfficiency;energyState.session.profile='missing';en.tabCharge.onclick();await flush();equal(en.energyAdded.textContent,'—');equal(en.energyTarget.textContent,'—');
 energyState.session.energyEfficiency=.9;energyState.session.usedWh=null;en.tabCharge.onclick();await flush();equal(en.energyAdded.textContent,'—');check(!('aria-valuenow' in en.energyProgress.attrs));equal(en.energyFill.style.width,'0%');
 energyState.state='charging';energyState.relay=true;Object.assign(energyState.session,{mode:'full',usedWh:160,budgetWh:null,estimatedSoc:null,etaSec:null,etaReason:'full',stopReason:''});en.tabCharge.onclick();await flush();
 equal(en.energyAdded.textContent,'144 Wh');equal(en.energyTarget.textContent,'—');check(!('aria-valuenow' in en.energyProgress.attrs));check(!('aria-valuemax' in en.energyProgress.attrs));equal(en.energyFill.style.width,'0%','full charge has no fabricated energy-completion percentage');
 // Forecast variation is relative to the first valid finish estimate, not the live ETA.
 const evolvingState=JSON.parse(JSON.stringify(partialState));evolvingState.state='charging';evolvingState.relay=true;evolvingState.last=null;
 Object.assign(evolvingState.session,{elapsedSec:420,etaSec:7200,etaReason:'observed',maxSec:3600,stopReason:'',estimatedSoc:50.3});
 const recorded={ok:true,sessionId:evolvingState.session.id,intervalSec:60,truncated:false,downsampled:false,points:[
  [0,180,.78,230,0,50,null],
  [60,180,.78,230,3,50.1,5940],
  [120,180,.78,230,6,50.2,5880],
  [180,90,.39,230,7.5,50.3,6420],
  [240,180,.78,230,10.5,50.4,5760],
  [300,180,.78,230,13.5,50.5,5580],
  [360,0,0,230,13.5,50.5,null],
  [420,180,.78,230,16.5,50.6,5700]
 ]};
 const originalHistory=JSON.stringify(recorded);
 let statusOnline=true;
 const evolving=surface(false,{request:()=>{if(!statusOnline)throw Error('offline');return evolvingState;},history:()=>recorded});await flush();toggle(evolving.nodes.chartPanel,true);await flush();
 const curve=lastCurve(evolving.draws,'chartForecast'),ys=curve.map(point=>point.args[1]);
 equal(curve.length,6,'only valid estimates enter the graph');
 deep(curve.map(point=>point.name),['moveTo','lineTo','lineTo','lineTo','lineTo','moveTo'],'a missing estimate creates a gap instead of interpolation');
 equal(ys[0],ys[1],'a countdown decreasing with elapsed time keeps the finish prediction unchanged');
 equal(ys[0],ys[3],'recovering the original finish prediction returns to zero');
 check(ys[2]<ys[0]&&ys[4]>ys[0]&&ys[5]<ys[0]&&ys[5]>ys[2],'delays are positive, earlier completion negative, recovery reduces the delay');
 check(Math.abs((ys[0]-ys[2])-5*(ys[4]-ys[0]))<1e-8,'+10 and -2 minutes retain their numeric relationship');
 check(Math.abs((ys[0]-ys[5])-(ys[4]-ys[0]))<1e-8,'+2 and -2 minutes are equally distant from zero');
 check(/(?:^|[^0-9])\+?2\s*min/.test(evolving.nodes.chartForecast.attrs['aria-label']),'last prediction is two minutes later than the first valid prediction');
 equal(JSON.stringify(recorded),originalHistory,'graph conversion cannot alter raw history');
 check(!evolving.nodes.etaWarning.hidden,'warn when estimated finish exceeds the fixed maximum');
 evolvingState.session.etaSec=1800;evolving.nodes.tabCharge.onclick();await flush();
 equal(evolving.nodes.eta.textContent,'30 min');check(evolving.nodes.etaWarning.hidden);deep(lastCurve(evolving.draws,'chartForecast'),curve,'a new live ETA cannot redraw the past');
 evolvingState.session.etaSec=null;evolvingState.session.etaReason='low_power';evolving.nodes.tabCharge.onclick();await flush();check(!/\d/.test(evolving.nodes.eta.textContent));check(evolving.nodes.etaWarning.hidden);deep(lastCurve(evolving.draws,'chartForecast'),curve,'an unavailable live ETA cannot erase prior estimates');
 evolvingState.session.etaSec=7200;evolvingState.session.etaReason='observed';evolving.nodes.tabCharge.onclick();await flush();check(!evolving.nodes.etaWarning.hidden);
 const lastEnergyValue=evolving.nodes.energyAdded.textContent,lastEnergyFill=evolving.nodes.energyFill.style.width;
 statusOnline=false;evolving.nodes.tabCharge.onclick();await flush();check(evolving.nodes.etaWarning.hidden);equal(evolving.nodes.eta.textContent,'Non disponibile');
 equal(evolving.nodes.energyAdded.textContent,lastEnergyValue);equal(evolving.nodes.energyFill.style.width,lastEnergyFill);check(evolving.nodes.energyPanel.className.split(' ').includes('stale'),'offline energy remains visibly stale, never extrapolated');
 const failedHistory=surface(false,{request:()=>partialState,history:()=>{throw Error('history unavailable');}});await flush();toggle(failedHistory.nodes.chartPanel,true);await flush();
 equal(failedHistory.nodes.connection.textContent,'Presa collegata');check(!!failedHistory.nodes.historyNote.textContent&&!failedHistory.nodes.historyNote.hidden,'a graph error remains visible');
 failedHistory.nodes.soc.value='50';failedHistory.nodes.soc.listeners.input();check(!failedHistory.nodes.start.disabled,'a graph fetch error must not invalidate a valid status response');
 // If a start was accepted but its reply is lost, status recovery must not resend it.
 const uncertainState=JSON.parse(JSON.stringify(partialState));uncertainState.state='idle';uncertainState.relay=false;uncertainState.session=null;
 let startAttempts=0;
 const uncertain=surface(false,{request:body=>{
  if(body){startAttempts++;equal(body.action,'start');uncertainState.state='charging';uncertainState.relay=true;uncertainState.session={...partialState.session,startSoc:50,usedWh:0,elapsedSec:0,estimatedSoc:50,stopReason:''};throw Error('Esito del comando non confermato.');}
  return uncertainState;
 }});await flush();uncertain.nodes.soc.value='50';uncertain.nodes.soc.listeners.input();uncertain.nodes.chargeForm.onsubmit({preventDefault(){}});await flush();
 equal(startAttempts,1);equal(uncertain.nodes.relay.textContent,'Presa accesa');check(uncertain.nodes.start.disabled&&uncertain.nodes.chargeFields.disabled);
 uncertain.nodes.tabCharge.onclick();await flush();equal(startAttempts,1,'status reconciliation does not retry POST');
 const rebootState=JSON.parse(JSON.stringify(partialState));rebootState.state='idle';rebootState.session=null;rebootState.last.stopReason='RESTART';rebootState.last.usedWh=null;rebootState.last.estimatedSoc=null;
 const reboot=surface(false,{request:()=>rebootState,history:()=>({ok:true,sessionId:null,intervalSec:60,truncated:false,downsampled:false,points:[]})});await flush();toggle(reboot.nodes.chartPanel,true);await flush();
 equal(reboot.nodes.estimated.textContent,'—');check(!reboot.draws.some(op=>op.name==='arc'),'a reboot cannot invent missing graph samples');check(!!reboot.nodes.historyNote.textContent&&!reboot.nodes.historyNote.hidden,'lost history is declared without invented samples');equal(reboot.nodes.connection.textContent,'Presa collegata');
 const live=surface(false);await flush();check(live.nodes.start.disabled);equal(live.nodes.connection.textContent,'Presa non raggiungibile');equal(live.fetches[0][0],'http://192.168.33.1/script/7/api');check(live.nodes.demoBanner.hidden);
 // Delayed starts retain the same charging budget while the output stays off during the wait.
 const delayed=surface();await flush();const dn=delayed.nodes,dc=delayed.c;
 deep(dn.delay.children.map(option=>option.value),['0','30','60','90','120','custom']);equal(dn.delay.value,'0');check(dn.customDelayRow.hidden);
 dn.confirmed.checked=true;dn.configForm.onsubmit({preventDefault(){}});await flush();input(dn.soc,50);input(dn.delay,'custom');check(!dn.customDelayRow.hidden);
 const delayPosts=[],delayRequest=dc.VSC_DEMO.request;
 dc.VSC_DEMO.request=body=>{if(body&&body.action==='start')delayPosts.push(body);return delayRequest(body);};
 for(const invalid of ['',0,-1,241,1.5]){input(dn.customDelay,invalid);check(dn.start.disabled,'invalid custom delay cannot start: '+invalid);dn.chargeForm.onsubmit({preventDefault(){}});await flush();}
 equal(delayPosts.length,0,'invalid delays send no start command');
 input(dn.customDelay,20);check(!dn.start.disabled);equal(dn.start.textContent,'Programma ricarica');dn.chargeForm.onsubmit({preventDefault(){}});await flush();
 equal(delayPosts.length,1);equal(delayPosts[0].delayMinutes,20);
 const waitingState=dc.VSC_DEMO.request();equal(waitingState.state,'waiting');check(!waitingState.relay&&!waitingState.session.started);equal(waitingState.session.delaySec,1200);equal(waitingState.session.waitRemainingSec,1200);
 equal(waitingState.session.elapsedSec,0);equal(waitingState.session.usedWh,0);equal(waitingState.session.maxSec,partialState.session.maxSec,'delay does not enlarge or consume the charge timeout');
 equal(dn.stateLabel.textContent,'Avvio programmato');equal(dn.relay.textContent,'Presa spenta');equal(dn.etaLabel.textContent,'Partenza tra');equal(dn.eta.textContent,'20 min');equal(dn.stop.textContent,'Annulla avvio');check(!dn.stop.disabled);
 check(dn.chargeFields.disabled&&dn.configFields.disabled&&dn.saveConfig.disabled&&dn.calibrate.disabled,'waiting locks charging parameters, settings and calibration');check(dn.calibrationPanel.hidden&&dn.chartPanel.hidden&&dn.etaWarning.hidden,'waiting is not a recorded or calibratable charge');equal(dn.energyAdded.textContent,'0 Wh');equal(dc.VSC_DEMO.history().points.length,0);
 dn.tabCharge.onclick();await flush();equal(dc.VSC_DEMO.request().session.waitRemainingSec,1200,'reading status cannot advance the scheduled start');equal(delayPosts.length,1);
 const waitingReload=surface(true,dc.VSC_DEMO);await flush();equal(waitingReload.nodes.soc.value,'50');equal(waitingReload.nodes.mode.value,'daily');equal(waitingReload.nodes.delay.value,'custom');equal(Number(waitingReload.nodes.customDelay.value),20);check(waitingReload.nodes.chargeFields.disabled);equal(waitingReload.nodes.eta.textContent,'20 min');
 dn.advance.onclick();await flush();const stillWaiting=dc.VSC_DEMO.request();equal(stillWaiting.state,'waiting');equal(stillWaiting.session.waitRemainingSec,300);equal(stillWaiting.session.elapsedSec,0);equal(stillWaiting.session.usedWh,0);equal(stillWaiting.telemetry.totalWh,0);equal(dn.eta.textContent,'5 min');check(!stillWaiting.relay);
 dn.advance.onclick();await flush();const afterWait=dc.VSC_DEMO.request();equal(afterWait.state,'charging');check(afterWait.relay&&afterWait.session.started);equal(afterWait.session.waitRemainingSec,0);equal(afterWait.session.elapsedSec,600,'only ten of the second fifteen-minute step are charging');check(Math.abs(afterWait.session.usedWh-170/6)<1e-6,'energy starts integrating only after the twenty-minute wait');equal(afterWait.session.maxSec,waitingState.session.maxSec);
 equal(dn.elapsed.textContent,'10 min');equal(dn.etaLabel.textContent,'Tempo rimanente stimato');equal(dn.stop.textContent,'Ferma ricarica');equal(dc.VSC_DEMO.history().points[0][0],0,'history begins at actual charge start');equal(dc.VSC_DEMO.history().points[0][4],0);
 // A cancelled pending start must not turn into a charge when the original delay expires.
 const cancelledUi=surface();await flush();const cn=cancelledUi.nodes,cc=cancelledUi.c;
 cn.confirmed.checked=true;cn.configForm.onsubmit({preventDefault(){}});await flush();input(cn.soc,50);input(cn.delay,'30');cn.chargeForm.onsubmit({preventDefault(){}});await flush();
 equal(cc.VSC_DEMO.request().state,'waiting');cn.stop.onclick();await flush();const cancelled=cc.VSC_DEMO.request();check(!cancelled.relay&&!cancelled.session.started);equal(cancelled.session.stopReason,'CANCELLED');equal(cancelled.session.usedWh,0);check(cn.calibrationPanel.hidden);check(/Avvio annullato/.test(cn.stateLabel.textContent+' '+cn.deviceMessage.textContent));
 for(let i=0;i<3;i++){cn.advance.onclick();await flush();}check(!cc.VSC_DEMO.request().relay,'advancing past a cancelled deadline never turns on the relay');equal(cc.VSC_DEMO.request().session.usedWh,0);check(cn.start.disabled,'a new attempt requires a fresh initial reading');
 // Reopening the real-device page retrieves the controller's pending state with GET only.
 const pendingServer=JSON.parse(JSON.stringify(waitingState));let pendingOnline=true;
 const pendingUi=surface(false,{request:body=>{if(body)throw Error('No command expected while reopening');if(!pendingOnline)throw Error('offline');return pendingServer;},history:()=>{throw Error('No charging history while waiting');}});await flush();const pn=pendingUi.nodes;
 equal(pn.delay.value,'custom');equal(Number(pn.customDelay.value),20);equal(pn.soc.value,'50');equal(pn.eta.textContent,'20 min');check(pn.start.disabled&&pn.chargeFields.disabled&&pn.chartPanel.hidden);check(pendingUi.fetches.every(([,options])=>options.method==='GET'));
 pendingServer.session.waitRemainingSec=900;pn.tabCharge.onclick();await flush();equal(pn.eta.textContent,'15 min');equal(pn.elapsed.textContent,'0 min');equal(pn.energyAdded.textContent,'0 Wh');
 pendingOnline=false;pn.tabCharge.onclick();await flush();equal(pn.connection.textContent,'Presa non raggiungibile');check(!/\d/.test(pn.eta.textContent),'offline status must not invent a running countdown');check(pendingUi.fetches.every(([,options])=>options.method==='GET'));
 // A lost acknowledgement after scheduling is reconciled without a duplicate start.
 const scheduleState=JSON.parse(JSON.stringify(partialState));scheduleState.state='idle';scheduleState.relay=false;scheduleState.session=null;let scheduleAttempts=0;
 const uncertainSchedule=surface(false,{request:body=>{if(body){scheduleAttempts++;equal(body.action,'start');equal(body.delayMinutes,60);Object.assign(scheduleState,{state:'waiting',relay:false,session:{...waitingState.session,id:'uncertain-wait',delaySec:3600,waitRemainingSec:3600}});throw Error('Esito del comando non confermato.');}return scheduleState;}});await flush();
 input(uncertainSchedule.nodes.soc,50);input(uncertainSchedule.nodes.delay,'60');uncertainSchedule.nodes.chargeForm.onsubmit({preventDefault(){}});await flush();equal(scheduleAttempts,1);equal(uncertainSchedule.nodes.stateLabel.textContent,'Avvio programmato');equal(uncertainSchedule.nodes.relay.textContent,'Presa spenta');equal(uncertainSchedule.nodes.delay.value,'60');check(uncertainSchedule.nodes.start.disabled&&uncertainSchedule.nodes.chargeFields.disabled);
 uncertainSchedule.nodes.tabCharge.onclick();await flush();equal(scheduleAttempts,1,'status reconciliation does not retry the scheduled POST');
 console.log('PASS '+checks+' DOM assertions: original configuration and five modes, bike/time monitor with estimated battery-energy bar, frozen efficiency and legacy profile fallback, no AC widgets, low-power toggle, confirmation gate, commands and locks, fresh SOC, one forecast-variation graph with fixed baseline and null gaps, variable-power simulation, recorded predictions unaffected by live updates, deadline warning, full/extended reload, directly visible final-reading form with preventive gates for impossible sessions and invalid readings, exact twenty-point/ninety-percent boundaries, no invalid calibration requests, stable input on refresh, single calibration save with persistent confirmation and settings reset, delayed-start bounds, relay-off waiting with no energy/time consumption, delay-boundary simulation, cancellation, read-only pending-state recovery, lost-acknowledgement reconciliation, sequential read-only history, history error isolation, reboot and offline status. Not a real browser rendering test.');
})().catch(e=>{console.error(e);process.exit(1);});
