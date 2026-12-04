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
