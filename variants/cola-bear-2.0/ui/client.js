'use strict';

  'use strict';
  const $ = id => document.getElementById(id);
  const demo = !!window.VSC_DEMO;
  const endpoint = demo ? null : new URL('api', location.href).href;
  const historyEndpoint = demo ? null : new URL('history', location.href).href;
  const defaults = {voltage:48,capacityAh:20,chargerA:3,efficiency:.9,k:960/90,confirmed:false,fullMaxHours:8,fullEndEnabled:false,endPowerW:5,endHoldMin:20};
  const names = {boot:'Avvio',idle:'Pronta',waiting:'Avvio programmato',starting:'Avvio ricarica',charging:'Ricarica in corso',stopping:'Arresto in corso',completed:'Ricarica terminata',stopped:'Ricarica interrotta',fault:'Controlla la presa'};
  let data=null,stale=true,busy=false,readTask=null,configDirty=false,configLoaded=false,shownSession=null,feedbackSession=null;
  let history={sessionId:null,points:[]},historyAt=0,historyState='',historyError=false;
  const schema = [
    ['voltage','Tensione della batteria (V)',24,72,1,'configInputs'],
    ['capacityAh','Capacità della batteria (Ah)',5,60,.1,'configInputs'],
    ['chargerA','Corrente del caricabatterie (A)',.5,10,.1,'configInputs'],
    ['efficiency','Rendimento stimato (%)',70,100,1,'configInputs'],
    ['fullMaxHours','Interrompi comunque dopo (ore)',1,12,.5,'fullTimeInputs'],
    ['endPowerW','Consumo considerato basso (W)',1,20,.5,'lowPowerInputs'],
    ['endHoldMin','Per almeno (minuti)',10,60,1,'lowPowerInputs']
  ];
  schema.forEach(s=>{
    const label=document.createElement('label');label.htmlFor='cfg_'+s[0];
    const caption=document.createElement('span');caption.textContent=s[1];
    const input=document.createElement('input');input.id=label.htmlFor;input.type='number';input.min=s[2];input.max=s[3];input.step=s[4];input.required=true;input.inputMode='decimal';
    label.append(caption,input);$(s[5]).append(label);
  });
  function number(n,d=0){return typeof n==='number'&&Number.isFinite(n)?n.toLocaleString('it-IT',{maximumFractionDigits:d,minimumFractionDigits:d}):'—';}
  function finite(n){return typeof n==='number'&&Number.isFinite(n);}
  function efficiency(s){
    if(!s)return null;
    let value=s.energyEfficiency;
    if(value===undefined&&typeof s.profile==='string'){
      const parts=s.profile.split('/');
      if(parts.length===4)value=Number(parts[3]);
    }
    return finite(value)&&value>=.7&&value<=1?value:null;
  }
  function renderEnergy(s){
    const factor=efficiency(s),added=factor!==null&&s&&finite(s.usedWh)&&s.usedWh>=0?s.usedWh*factor:null;
    const goal=factor!==null&&s&&s.mode!=='full'&&finite(s.budgetWh)&&s.budgetWh>0?s.budgetWh*factor:null;
    const known=finite(added)&&finite(goal),bar=$('energyProgress');
    $('energyAdded').textContent=finite(added)?number(added)+' Wh':'—';
    $('energyTarget').textContent=finite(goal)?number(goal)+' Wh':'—';
    $('energyFill').style.width=(known?Math.min(100,Math.max(0,added/goal*100)):0)+'%';
    bar.classList.toggle('neutral',!known);$('energyPanel').classList.toggle('stale',stale);
    if(known){
      bar.setAttribute('aria-valuemin','0');bar.setAttribute('aria-valuemax',String(goal));bar.setAttribute('aria-valuenow',String(Math.min(goal,Math.max(0,added))));
      bar.setAttribute('aria-valuetext',number(added)+' Wh immessi stimati su '+number(goal)+' Wh');
    }else{
      ['aria-valuemin','aria-valuemax','aria-valuenow'].forEach(name=>bar.removeAttribute(name));
      bar.setAttribute('aria-valuetext',finite(added)?number(added)+' Wh immessi stimati, obiettivo non disponibile':'Energia non disponibile');
    }
  }

'use strict';
  function time(s){if(!finite(s))return '—';const m=Math.max(0,Math.ceil(s/60));return m<60?m+' min':Math.floor(m/60)+' h'+(m%60?' '+m%60+' min':'');}
  function active(){return data&&['boot','waiting','starting','charging','stopping'].includes(data.state);}
  function session(){return data&&(data.session||data.last);}
  function notice(text,error=false){$('notice').textContent=text;$('notice').hidden=!text;$('notice').className='banner'+(error?' error':'');}
  function tab(config){$('chargeView').hidden=config;$('configView').hidden=!config;['tabCharge','tabConfig'].forEach((id,i)=>{$(id).classList.toggle('selected',!!i===config);$(id).setAttribute('aria-pressed',String(!!i===config));});if(!config){drawCharts();refresh();}}
  function target(){return {storage:50,daily:80,extended:90,full:100}[$('mode').value]||Number($('customTarget').value);}
  function delayMinutes(){
    const selection=$('delay').value;
    if(selection==='custom'){
      const raw=$('customDelay').value.trim(),minutes=Number(raw);
      return raw!==''&&Number.isInteger(minutes)&&minutes>=1&&minutes<=240?minutes:null;
    }
    return ['0','30','60','90','120'].includes(selection)?Number(selection):null;
  }
  function restoreDelay(s){
    const minutes=finite(s.delaySec)&&s.delaySec>=0?s.delaySec/60:0;
    const preset=String(minutes);
    $('delay').value=['0','30','60','90','120'].includes(preset)?preset:'custom';
    if($('delay').value==='custom')$('customDelay').value=preset;
  }
  function confirmLabel(){$('confirmationText').textContent='Dati verificati sulle etichette';}
  function advancedSettings(){
    const enabled=$('fullEndEnabled').checked;
    $('lowPowerFields').hidden=!enabled;
    ['endPowerW','endHoldMin'].forEach(key=>{$('cfg_'+key).disabled=!enabled;});
  }
  function loadConfig(c){schema.forEach(s=>{$('cfg_'+s[0]).value=s[0]==='efficiency'?Math.round(c[s[0]]*100):c[s[0]];});$('confirmed').checked=!!c.confirmed;$('fullEndEnabled').checked=!!c.fullEndEnabled;confirmLabel();advancedSettings();configLoaded=true;}
  function plan(){
    const c=data?data.config:defaults,soc=Number($('soc').value),hasSoc=$('soc').value!=='',t=target(),delay=delayMinutes();
    $('customRow').hidden=$('mode').value!=='custom';$('customTarget').disabled=$('mode').value!=='custom';
    $('customDelayRow').hidden=$('delay').value!=='custom';$('customDelay').disabled=$('delay').value!=='custom';
    $('start').disabled=stale||busy||!data||!data.ready||!c.confirmed||active()||delay===null||!Number.isInteger(soc)||!hasSoc||soc<0||soc>100||t<=soc||t>100||($('mode').value==='custom'&&(!Number.isInteger(t)||t<30||t>95));
    $('setupLink').hidden=!!c.confirmed;$('start').textContent=busy?'Attendi…':delay>0?'Programma ricarica':'Avvia ricarica';
  }
  function calibrationRange(last,c){
    if(!last||!c||last.started!==true||last.mode==='full'||!['ENERGY_TARGET','MANUAL'].includes(last.stopReason)||!Number.isInteger(last.startSoc)||last.startSoc<0||last.startSoc>70||!finite(last.usedWh)||last.usedWh<=0)return null;
    if(last.profile!==[c.voltage,c.capacityAh,c.chargerA,c.efficiency].join('/'))return null;
    const nominal=c.voltage*c.capacityAh/100/c.efficiency;
    if(!finite(nominal)||nominal<=0)return null;
    let min=null,max=null;
    for(let value=last.startSoc+20;value<=90;value++){
      const candidate=last.usedWh/(value-last.startSoc);
      if(candidate>=nominal*.6&&candidate<=nominal*1.4){if(min===null)min=value;max=value;}
    }
    return min===null?null:{min,max};
  }
  function renderCalibration(){
    if(!data)return false;
    const last=data.last,locked=active()||busy||stale||!data.ready;
    const saved=!!last&&!active()&&last.mode!=='full'&&['ENERGY_TARGET','MANUAL'].includes(last.stopReason)&&!!last.calibrated;
    const range=!active()&&!saved?calibrationRange(last,data.config):null,eligible=!!range;
    const input=$('finalSoc');
    if(last&&String(last.id)!==feedbackSession){feedbackSession=String(last.id);input.value='';$('calibrationError').textContent='';$('calibrationError').hidden=true;}
    $('calibrationPanel').hidden=!eligible&&!saved;$('calibrationForm').hidden=!eligible;
    input.disabled=locked||!eligible;$('calibrationHint').hidden=!eligible;
    if(eligible){input.min=String(range.min);input.max=String(range.max);$('calibrationHint').textContent='Intervallo valido: '+(range.min===range.max?number(range.min):number(range.min)+'–'+number(range.max))+'%';}
    const raw=input.value.trim(),value=raw===''?null:Number(raw);
    const valid=eligible&&raw!==''&&Number.isInteger(value)&&value>=range.min&&value<=range.max;
    $('calibrate').disabled=locked||!valid;
    input.setAttribute('aria-invalid',String(eligible&&raw!==''&&!valid));
    if(eligible&&raw!==''&&!valid){
      let reason;
      if(!Number.isInteger(value))reason='Inserisci una percentuale intera.';
      else if(value>90)reason='La lettura finale deve essere al massimo 90%.';
      else if(value-last.startSoc<20)reason='Servono almeno 20 punti in più rispetto alla carica iniziale.';
      else reason='La lettura non è coerente con l’energia di questa ricarica.';
      $('calibrationError').textContent=reason;$('calibrationError').hidden=false;
    }
    $('calibrationSaved').hidden=!saved;
    if(saved){$('calibrationSaved').textContent=finite(last.finalSoc)?number(last.finalSoc)+'% registrato · stima aggiornata':'Percentuale salvata · stima aggiornata';input.value='';$('calibrationError').hidden=true;}
    $('resetCalibration').disabled=locked||!data.calibration.samples;
    $('calibrationSettings').hidden=!data.calibration.samples;
    return !locked&&valid;
  }

'use strict';
  function render(){
    if(!data){plan();return;}
    const d=data,c=d.config,s=session(),locked=active()||busy;
    if(d.session&&['waiting','starting','charging','stopping'].includes(d.state)){
      shownSession=d.session.id;$('soc').value=String(d.session.startSoc);$('mode').value=d.session.mode;
      if(d.session.mode==='custom')$('customTarget').value=String(d.session.targetSoc);
      restoreDelay(d.session);
    }else if(shownSession!==null){$('soc').value='';shownSession=null;}
    $('connection').textContent=stale?'Presa non raggiungibile':demo?'Simulazione':'Presa collegata';$('connection').className='connection '+(stale?'offline':'online');
    $('chargeFields').disabled=locked;$('configFields').disabled=locked||stale;$('saveConfig').disabled=locked||stale;$('stop').disabled=busy||!(d.relay||active());
    $('stop').textContent=d.state==='waiting'?'Annulla avvio':'Ferma ricarica';
    if(!configDirty&&(!configLoaded||!locked))loadConfig(c);
    $('stateLabel').textContent=(stale?'Ultimi dati · ':'')+(d.state==='stopped'&&s&&s.stopReason==='CANCELLED'?'Avvio annullato':names[d.state]||d.state);
    $('relay').textContent=d.relay===true?'Presa accesa':d.relay===false?'Presa spenta':'Presa —';$('relay').classList.toggle('on',d.relay===true);
    const full=!!s&&s.mode==='full',est=s&&!full?s.estimatedSoc:null;
    $('estimated').textContent=finite(est)?number(est)+'%':'—';$('progress').hidden=full;$('progress').classList.toggle('unknown',full);$('fill').style.width=(finite(est)?Math.min(100,Math.max(0,est)):0)+'%';
    if(finite(est))$('progress').setAttribute('aria-valuenow',String(est));else $('progress').removeAttribute('aria-valuenow');
    renderEnergy(s);
    $('initialSoc').textContent=s?number(s.startSoc)+'%':'—';$('monitorTarget').textContent=s?number(s.targetSoc)+'%':'—';
    const waiting=d.state==='waiting';
    $('elapsed').textContent=s?time(s.elapsedSec):'—';$('etaLabel').textContent=waiting?'Partenza tra':'Tempo rimanente stimato';
    $('eta').textContent=waiting&&s?(stale?'Non disponibile':time(s.waitRemainingSec)):!full&&s&&active()?(stale?'Non disponibile':finite(s.etaSec)?time(s.etaSec):s.etaReason==='low_power'?'In attesa…':'Calcolo…'):'—';
    $('etaWarning').hidden=waiting||stale||!s||!active()||full||!finite(s.etaSec)||!finite(s.maxSec)||!finite(s.elapsedSec)||s.etaSec<=Math.max(0,s.maxSec-s.elapsedSec);
    const reason=s&&s.stopReason,problem=d.state==='fault'||d.state==='stopping'&&/Non riesco|Scollega/i.test(d.message||'');
    const status=problem?d.message:reason==='TIME_LIMIT'?'Tempo massimo raggiunto':reason==='RESTART'?(s.started===false&&s.delaySec>0?'Avvio annullato da un riavvio':'Ricarica interrotta da un riavvio'):reason==='EXTERNAL_OFF'?'Presa spenta da un altro comando':reason==='LOAD_LOST'?'Ricarica interrotta · controlla i collegamenti':reason==='LOW_POWER'||reason==='FULL_LOW_POWER'?'Consumo basso · controlla la spia':'';
    $('deviceMessage').textContent=status||'';$('deviceMessage').hidden=!status;
    renderCalibration();
    $('chartPanel').hidden=!s||full||waiting||s.started===false;
    if(s&&String(history.sessionId)!==String(s.id)){history={sessionId:s.id,points:[]};historyAt=0;historyState='';historyError=false;}
    plan();drawCharts();
  }
  function chartsWanted(){const s=session();return !!s&&s.mode!=='full'&&!$('chargeView').hidden&&!$('chartPanel').hidden&&$('chartPanel').open;}
  function chart(){
    const canvas=$('chartForecast');if(typeof canvas.getContext!=='function')return;
    const ctx=canvas.getContext('2d');if(!ctx)return;
    const width=Math.max(180,canvas.clientWidth||480),height=220,ratio=Math.min(3,window.devicePixelRatio||1);
    canvas.width=Math.round(width*ratio);canvas.height=Math.round(height*ratio);ctx.setTransform(ratio,0,0,ratio,0,0);ctx.clearRect(0,0,width,height);
    const points=history.points.filter(p=>Array.isArray(p)&&finite(p[0])&&p[0]>=0);
    const valid=p=>finite(p[6])&&p[6]>=0,first=points.find(valid);
    ctx.font='400 14px system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif';ctx.fillStyle='#60716b';
    if(!first){ctx.textAlign='center';ctx.fillText(history.unavailable?'Nessun dato conservato':points.length?'Stima non disponibile':'In attesa dei dati',width/2,height/2);return;}
    const baseline=first[0]+first[6],variation=p=>((p[0]+p[6])-baseline)/60;
    const values=points.filter(valid).map(variation),span=Math.max(5,Math.ceil(Math.max(...values.map(Math.abs))/5)*5);
    const left=48,right=14,top=20,bottom=32,w=width-left-right,h=height-top-bottom;
    const end=Math.max(60,...points.map(p=>p[0])),x=sec=>left+w*sec/end,y=value=>top+h/2-value/(2*span)*h;
    ctx.lineWidth=1;ctx.textAlign='right';
    [-span,0,span].forEach(value=>{const yy=y(value);ctx.strokeStyle=value===0?'#99afa4':'#e2e8df';ctx.setLineDash(value===0?[4,4]:[]);ctx.beginPath();ctx.moveTo(left,yy);ctx.lineTo(width-right,yy);ctx.stroke();ctx.fillText((value>0?'+':'')+number(value),left-8,yy+5);});
    ctx.setLineDash([]);ctx.fillStyle='#60716b';ctx.textAlign='left';ctx.fillText('min',left,12);ctx.fillText('0 min',left,height-7);ctx.textAlign='right';ctx.fillText(time(end),width-right,height-7);
    ctx.strokeStyle='#185c47';ctx.lineWidth=2.5;ctx.lineJoin='round';ctx.lineCap='round';ctx.beginPath();let drawing=false,last=null;
    points.forEach(p=>{if(!valid(p)){drawing=false;return;}if(drawing)ctx.lineTo(x(p[0]),y(variation(p)));else ctx.moveTo(x(p[0]),y(variation(p)));drawing=true;last=p;});ctx.stroke();
    if(last){const value=variation(last);ctx.fillStyle='#185c47';ctx.beginPath();ctx.arc(x(last[0]),y(value),3.2,0,Math.PI*2);ctx.fill();canvas.setAttribute('aria-label','Variazione del tempo previsto: '+(value>0?'+':'')+number(value)+' minuti rispetto alla previsione iniziale.');}
  }

'use strict';
  function drawCharts(){
    if(!chartsWanted())return;
    const chartStatus=historyError?'Grafico non aggiornato':history.unavailable?'Grafico non disponibile':'';
    $('historyNote').textContent=chartStatus;$('historyNote').hidden=!chartStatus;
    chart();
  }
  async function request(body,historyRequest=false){
    if(demo)return historyRequest?window.VSC_DEMO.history():window.VSC_DEMO.request(body);
    const ac=new AbortController(),timer=setTimeout(()=>ac.abort(),6000);
    try{
      const response=await fetch(historyRequest?historyEndpoint:endpoint,{method:body?'POST':'GET',credentials:'same-origin',cache:'no-store',headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined,signal:ac.signal});
      let value;try{value=await response.json();}catch(e){throw Error('La presa ha inviato una risposta incompleta.');}
      if(!response.ok||!value.ok)throw Error(value.error||'La presa non ha accettato la richiesta.');return value;
    }finally{clearTimeout(timer);}
  }
  async function refreshHistory(force){
    if(!chartsWanted())return;
    const s=session();if(!force&&historyAt&&Date.now()-historyAt<15000&&historyState===data.state)return;
    historyAt=Date.now();historyState=data.state;
    try{
      const h=await request(undefined,true);
      if(!Array.isArray(h.points))throw Error('Dati della ricarica non ancora disponibili.');
      if(h.sessionId===null&&!h.points.length)history={...h,sessionId:s.id,unavailable:!active()};
      else if(String(h.sessionId)===String(s.id))history=h;
      else throw Error('Dati della ricarica non ancora disponibili.');
      historyError=false;
    }catch(e){historyError=true;}
    drawCharts();
  }
  async function refresh(force=false){
    if(busy&&!force)return;if(readTask)return readTask;
    readTask=(async()=>{try{data=await request();stale=false;render();await refreshHistory(force);}catch(e){stale=true;$('connection').textContent='Presa non raggiungibile';$('connection').className='connection offline';render();}finally{readTask=null;}})();return readTask;
  }
  async function command(body){
    if(busy||!data)return;busy=true;
    if(body.action==='calibrate'){$('calibrationError').textContent='';$('calibrationError').hidden=true;}
    render();
    try{if(readTask)await readTask;await request({...body,token:data.token});notice('');if(body.action==='config')configDirty=false;}
    catch(e){const message=e.name==='AbortError'?'Non ho ricevuto conferma. Il comando potrebbe essere partito: controlla lo stato prima di riprovare.':e.message;if(body.action==='calibrate'){$('calibrationError').textContent=message;$('calibrationError').hidden=false;}else notice(message,true);}
    finally{await refresh(true);busy=false;render();}
  }
  $('tabCharge').onclick=()=>tab(false);$('tabConfig').onclick=()=>tab(true);$('setupLink').onclick=()=>tab(true);
  ['soc','mode','customTarget','delay','customDelay'].forEach(id=>$(id).addEventListener('input',plan));
  $('chargeForm').onsubmit=e=>{e.preventDefault();plan();if(!$('start').disabled)command({action:'start',soc:Number($('soc').value),mode:$('mode').value,customTarget:Number($('customTarget').value),delayMinutes:delayMinutes()});};
  $('stop').onclick=()=>command({action:'stop'});
  $('configForm').addEventListener('input',e=>{configDirty=true;if(['cfg_voltage','cfg_capacityAh','cfg_chargerA'].includes(e.target.id))$('confirmed').checked=false;confirmLabel();advancedSettings();});
  $('fullEndEnabled').addEventListener('change',advancedSettings);
  $('configForm').onsubmit=e=>{e.preventDefault();const c={};schema.forEach(s=>{c[s[0]]=Number($('cfg_'+s[0]).value)/(s[0]==='efficiency'?100:1);});c.confirmed=$('confirmed').checked;c.fullEndEnabled=$('fullEndEnabled').checked;command({action:'config',config:c});};
  $('finalSoc').addEventListener('input',()=>{$('calibrationError').textContent='';$('calibrationError').hidden=true;renderCalibration();});
  $('calibrationForm').onsubmit=e=>{e.preventDefault();if(renderCalibration())command({action:'calibrate',finalSoc:Number($('finalSoc').value)});};
  $('resetCalibration').onclick=()=>command({action:'resetCalibration'});
  $('chartPanel').addEventListener('toggle',()=>{if($('chartPanel').open){drawCharts();refresh();}});
  if(typeof window.addEventListener==='function')window.addEventListener('resize',drawCharts);
  $('advance').onclick=()=>{if(demo){window.VSC_DEMO.advance();historyAt=0;refresh();}};
  $('demoBanner').hidden=!demo;loadConfig(defaults);plan();
  async function loop(){await refresh();setTimeout(loop,3000);}loop();
