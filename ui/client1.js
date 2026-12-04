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
  function confirmLabel(){$('confirmationText').textContent='I checked the battery and charger labels';}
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
    $('setupLink').hidden=!!c.confirmed;$('start').textContent=busy?'Please wait…':delay>0?'Schedule charging':'Start charging';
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
    if(eligible){input.min=String(range.min);input.max=String(range.max);$('calibrationHint').textContent='Valid range: '+(range.min===range.max?number(range.min):number(range.min)+'–'+number(range.max))+'%';}
    const raw=input.value.trim(),value=raw===''?null:Number(raw);
    const valid=eligible&&raw!==''&&Number.isInteger(value)&&value>=range.min&&value<=range.max;
    $('calibrate').disabled=locked||!valid;
    input.setAttribute('aria-invalid',String(eligible&&raw!==''&&!valid));
    if(eligible&&raw!==''&&!valid){
      let reason;
      if(!Number.isInteger(value))reason='Enter a whole percentage.';
      else if(value>90)reason='The final reading must be no higher than 90%.';
      else if(value-last.startSoc<20)reason='At least 20 percentage points above the starting charge are required.';
      else reason='This reading does not match the energy measured during this charge.';
      $('calibrationError').textContent=reason;$('calibrationError').hidden=false;
    }
    $('calibrationSaved').hidden=!saved;
    if(saved){$('calibrationSaved').textContent=finite(last.finalSoc)?number(last.finalSoc)+'% recorded · estimate updated':'Percentage saved · estimate updated';input.value='';$('calibrationError').hidden=true;}
    $('resetCalibration').disabled=locked||!data.calibration.samples;
    $('calibrationSettings').hidden=!data.calibration.samples;
    return !locked&&valid;
  }
