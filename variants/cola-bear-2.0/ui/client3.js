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
