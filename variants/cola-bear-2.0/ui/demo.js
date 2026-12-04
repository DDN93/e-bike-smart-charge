/* Browser-only simulation. Never embedded in the device script. */
window.VSC_DEMO = (() => {
  'use strict';
  const mock={ok:true,version:'1.4.0',token:'demo',ready:true,state:'idle',message:'Pronta',relay:false,telemetry:{powerW:0,currentA:0,voltageV:230,totalWh:0},config:{voltage:48,capacityAh:20,chargerA:3,efficiency:.9,k:960/90,confirmed:false,fullMaxHours:8,fullEndEnabled:false,endPowerW:5,endHoldMin:20},session:null,last:null,calibration:{samples:0,source:'nominale'}};
  let points=[],serial=0,intervalSec=60,downsampled=false,etaBuckets=[],etaLastSample=-1,lastSample=0;
  const copy=value=>JSON.parse(JSON.stringify(value));
  const powerAt=seconds=>seconds<1800?170:seconds<3600?120:170;
  const active=()=>['waiting','starting','charging','stopping'].includes(mock.state);
  function eta(){
    const s=mock.session;if(!s)return;
    if(!mock.relay){s.etaSec=s.stopReason==='ENERGY_TARGET'?0:null;s.etaReason='ended';return;}
    if(s.mode==='full'){s.etaSec=null;s.etaReason='full';return;}
    const bucket=Math.floor(s.elapsedSec/30),slot=bucket%6;
    if(s.elapsedSec>etaLastSample){if(!etaBuckets[slot]||etaBuckets[slot][0]!==bucket)etaBuckets[slot]=[bucket,0,0];etaBuckets[slot][1]+=mock.telemetry.powerW;etaBuckets[slot][2]++;etaLastSample=s.elapsedSec;}
    if(mock.telemetry.powerW<=10){s.etaSec=null;s.etaReason='low_power';return;}
    if(s.elapsedSec<60){const profile=s.profile.split('/');s.etaSec=Math.ceil(Math.max(0,s.targetSoc-s.estimatedSoc)/100*Number(profile[1])/Number(profile[2])*3600);s.etaReason='nominal';return;}
    let watts=0,count=0;
    etaBuckets.forEach(value=>{if(value&&value[0]>=bucket-5&&value[0]<=bucket){watts+=value[1];count+=value[2];}});
    const average=count?watts/count:0;s.etaSec=average>10?Math.ceil(Math.max(0,s.budgetWh-s.usedWh)/average*3600):null;s.etaReason=average>10?'observed':'low_power';
  }
  function sample(){
    const s=mock.session;if(!s||!s.started)return;
    const p=[s.elapsedSec,mock.telemetry.powerW,mock.telemetry.currentA,mock.telemetry.voltageV,s.usedWh,s.estimatedSoc,s.etaSec];
    if(points.length&&points[points.length-1][0]===p[0])points[points.length-1]=p;else points.push(p);
    if(points.length>121){points=points.filter((p,i)=>i===0||i%2===0||i===points.length-1);intervalSec*=2;downsampled=true;}
    lastSample=s.elapsedSec;
  }
  function finish(reason){
    const s=mock.session;if(!s||(!mock.relay&&mock.state!=='waiting'))return;
    if(mock.state==='waiting')reason='CANCELLED';
    mock.state=reason==='ENERGY_TARGET'?'completed':'stopped';mock.message={ENERGY_TARGET:'Obiettivo stimato raggiunto',MANUAL:'Ricarica interrotta',CANCELLED:'Avvio annullato',TIME_LIMIT:'Tempo massimo raggiunto',FULL_LOW_POWER:'Consumo basso rilevato'}[reason];
    mock.relay=false;mock.telemetry.powerW=0;mock.telemetry.currentA=0;s.stopReason=reason;s.waitRemainingSec=0;eta();sample();mock.last={...s,calibrated:false};
  }
  function startCharging(){
    const s=mock.session;if(!s||s.started)return;
    s.started=true;s.waitRemainingSec=0;mock.state='charging';mock.relay=true;
    mock.telemetry.powerW=powerAt(0);mock.telemetry.currentA=mock.telemetry.powerW/230;mock.message='Ricarica in corso';eta();sample();
  }
  function request(body){
    if(!body)return copy(mock);
    if(['config','resetCalibration'].includes(body.action)&&active())throw Error('Annulla l’avvio o ferma la ricarica prima di modificare le impostazioni.');
    if(body.action==='config'){mock.config={...mock.config,...body.config};mock.config.k=mock.config.voltage*mock.config.capacityAh/100/mock.config.efficiency;mock.calibration={samples:0,source:'nominale'};mock.message='Impostazioni aggiornate';}
    if(body.action==='resetCalibration'){mock.config.k=mock.config.voltage*mock.config.capacityAh/100/mock.config.efficiency;mock.calibration={samples:0,source:'nominale'};if(mock.last)mock.last.calibrated=false;}
    if(body.action==='start'){
      if(active())throw Error('Una ricarica è già attiva o programmata.');
      if(!mock.config.confirmed||mock.relay)throw Error('Controlla prima i dati nelle impostazioni.');
      const delayMinutes=body.delayMinutes===undefined?0:body.delayMinutes;
      if(!Number.isInteger(delayMinutes)||delayMinutes<0||delayMinutes>240)throw Error('Scegli un’attesa da 0 a 240 minuti interi.');
      if(!Number.isInteger(body.soc)||body.soc<0||body.soc>100)throw Error('Inserisci una percentuale iniziale intera tra 0 e 100.');
      if(!['storage','daily','extended','custom','full'].includes(body.mode)||(body.mode==='custom'&&(!Number.isInteger(body.customTarget)||body.customTarget<30||body.customTarget>95)))throw Error('Scegli una modalità e un obiettivo validi.');
      const t={storage:50,daily:80,extended:90,full:100}[body.mode]||body.customTarget,delta=t-body.soc,c=mock.config;
      if(delta<=0)throw Error('La carica è già alla percentuale scelta.');
      mock.session={id:'demo-'+(++serial),energyEfficiency:c.efficiency,profile:[c.voltage,c.capacityAh,c.chargerA,c.efficiency].join('/'),k:c.k,startSoc:body.soc,targetSoc:t,mode:body.mode,budgetWh:body.mode==='full'?null:delta*c.k,usedWh:0,estimatedSoc:body.mode==='full'?null:body.soc,elapsedSec:0,maxSec:body.mode==='full'?c.fullMaxHours*3600:Math.max(900,Math.min(36000,Math.ceil((delta*c.capacityAh/c.chargerA*36*1.35+900)/60)*60)),stopReason:'',etaSec:null,etaReason:delayMinutes>0?'waiting':body.mode==='full'?'full':'nominal',delaySec:delayMinutes*60,waitRemainingSec:delayMinutes*60,started:false};
      points=[];intervalSec=60;downsampled=false;etaBuckets=[];etaLastSample=-1;lastSample=0;
      if(delayMinutes>0){mock.state='waiting';mock.relay=false;mock.telemetry.powerW=0;mock.telemetry.currentA=0;mock.message='Avvio programmato';}
      else startCharging();
    }
    if(body.action==='stop')finish('MANUAL');
    if(body.action==='calibrate'){
      const l=mock.last,d=body.finalSoc-(l?l.startSoc:0);
      if(active()||mock.relay||!l||!l.started||l.calibrated||l.mode==='full'||!['ENERGY_TARGET','MANUAL'].includes(l.stopReason)||!Number.isInteger(body.finalSoc)||d<20||body.finalSoc>90)throw Error('Per aggiornare la stima servono almeno 20 punti in più, con carica finale non oltre il 90%.');
      if(l.profile!==[mock.config.voltage,mock.config.capacityAh,mock.config.chargerA,mock.config.efficiency].join('/'))throw Error('I dati della batteria sono cambiati dopo questa ricarica.');
      if(!Number.isFinite(l.usedWh)||l.usedWh<=0)throw Error('Mancano le misure di questa ricarica.');
      const candidate=l.usedWh/d,nominal=mock.config.voltage*mock.config.capacityAh/100/mock.config.efficiency;
      if(!Number.isFinite(candidate)||candidate<nominal*.6||candidate>nominal*1.4)throw Error('Questa lettura è troppo diversa dalla stima iniziale. Controlla la percentuale e i dati della batteria.');
      mock.config.k=l.usedWh/d;mock.calibration={samples:mock.calibration.samples+1,source:'calibrato'};l.calibrated=true;l.finalSoc=body.finalSoc;
    }
    return {ok:true};
  }
  function advance(){
    let remaining=900;
    if(mock.state==='waiting'){
      const s=mock.session,step=Math.min(remaining,s.waitRemainingSec);
      s.waitRemainingSec-=step;remaining-=step;
      if(s.waitRemainingSec<=0)startCharging();
    }
    while(mock.relay&&remaining>0){
      const s=mock.session,power=powerAt(s.elapsedSec),untilEnergy=s.mode==='full'?Infinity:(s.budgetWh-s.usedWh)/power*3600;
      const boundary=s.elapsedSec<1800?1800:s.elapsedSec<3600?3600:Infinity;
      const step=Math.max(0,Math.min(2,remaining,s.maxSec-s.elapsedSec,untilEnergy,boundary-s.elapsedSec));
      s.elapsedSec+=step;remaining-=step;const wh=power*step/3600;s.usedWh+=wh;mock.telemetry.totalWh+=wh;
      mock.telemetry.powerW=powerAt(s.elapsedSec);mock.telemetry.currentA=mock.telemetry.powerW/230;
      if(s.mode!=='full')s.estimatedSoc=Math.min(s.targetSoc,s.startSoc+s.usedWh/s.k);
      eta();if(s.elapsedSec-lastSample>=intervalSec)sample();
      if(s.mode!=='full'&&s.budgetWh-s.usedWh<.000001)finish('ENERGY_TARGET');else if(s.elapsedSec>=s.maxSec)finish('TIME_LIMIT');else if(step===0)break;
    }
    sample();
  }
  function history(){return copy({ok:true,sessionId:mock.session&&mock.session.started?mock.session.id:null,intervalSec,truncated:false,downsampled,points});}
  return {request,advance,history};
})();
