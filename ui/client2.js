'use strict';
  function render(){
    if(!data){plan();return;}
    const d=data,c=d.config,s=session(),locked=active()||busy;
    if(d.session&&['waiting','starting','charging','stopping'].includes(d.state)){
      shownSession=d.session.id;$('soc').value=String(d.session.startSoc);$('mode').value=d.session.mode;
      if(d.session.mode==='custom')$('customTarget').value=String(d.session.targetSoc);
      restoreDelay(d.session);
    }else if(shownSession!==null){$('soc').value='';shownSession=null;}
    $('connection').textContent=stale?'Plug unreachable':demo?'Simulation':'Plug connected';$('connection').className='connection '+(stale?'offline':'online');
    $('chargeFields').disabled=locked;$('configFields').disabled=locked||stale;$('saveConfig').disabled=locked||stale;$('stop').disabled=busy||!(d.relay||active());
    $('stop').textContent=d.state==='waiting'?'Cancel start':'Stop charging';
    if(!configDirty&&(!configLoaded||!locked))loadConfig(c);
    $('stateLabel').textContent=(stale?'Last data · ':'')+(d.state==='stopped'&&s&&s.stopReason==='CANCELLED'?'Start cancelled':names[d.state]||d.state);
    $('relay').textContent=d.relay===true?'Plug on':d.relay===false?'Plug off':'Plug —';$('relay').classList.toggle('on',d.relay===true);
    const full=!!s&&s.mode==='full',est=s&&!full?s.estimatedSoc:null;
    $('estimated').textContent=finite(est)?number(est)+'%':'—';$('progress').hidden=full;$('progress').classList.toggle('unknown',full);$('fill').style.width=(finite(est)?Math.min(100,Math.max(0,est)):0)+'%';
    if(finite(est))$('progress').setAttribute('aria-valuenow',String(est));else $('progress').removeAttribute('aria-valuenow');
    renderEnergy(s);
    $('initialSoc').textContent=s?number(s.startSoc)+'%':'—';$('monitorTarget').textContent=s?number(s.targetSoc)+'%':'—';
    const waiting=d.state==='waiting';
    $('elapsed').textContent=s?time(s.elapsedSec):'—';$('etaLabel').textContent=waiting?'Starting in':'Estimated time remaining';
    $('eta').textContent=waiting&&s?(stale?'Unavailable':time(s.waitRemainingSec)):!full&&s&&active()?(stale?'Unavailable':finite(s.etaSec)?time(s.etaSec):s.etaReason==='low_power'?'Waiting…':'Calculating…'):'—';
    $('etaWarning').hidden=waiting||stale||!s||!active()||full||!finite(s.etaSec)||!finite(s.maxSec)||!finite(s.elapsedSec)||s.etaSec<=Math.max(0,s.maxSec-s.elapsedSec);
    const reason=s&&s.stopReason,problem=d.state==='fault'||d.state==='stopping'&&/Cannot|Disconnect/i.test(d.message||'');
    const status=problem?d.message:reason==='TIME_LIMIT'?'Time limit reached':reason==='RESTART'?(s.started===false&&s.delaySec>0?'Start cancelled by a restart':'Charging interrupted by a restart'):reason==='EXTERNAL_OFF'?'Plug switched off by another command':reason==='LOAD_LOST'?'Charging interrupted · check connections':reason==='LOW_POWER'||reason==='FULL_LOW_POWER'?'Low power · check the charger indicator':'';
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
    if(!first){ctx.textAlign='center';ctx.fillText(history.unavailable?'No stored data':points.length?'Estimate unavailable':'Waiting for data',width/2,height/2);return;}
    const baseline=first[0]+first[6],variation=p=>((p[0]+p[6])-baseline)/60;
    const values=points.filter(valid).map(variation),span=Math.max(5,Math.ceil(Math.max(...values.map(Math.abs))/5)*5);
    const left=48,right=14,top=20,bottom=32,w=width-left-right,h=height-top-bottom;
    const end=Math.max(60,...points.map(p=>p[0])),x=sec=>left+w*sec/end,y=value=>top+h/2-value/(2*span)*h;
    ctx.lineWidth=1;ctx.textAlign='right';
    [-span,0,span].forEach(value=>{const yy=y(value);ctx.strokeStyle=value===0?'#99afa4':'#e2e8df';ctx.setLineDash(value===0?[4,4]:[]);ctx.beginPath();ctx.moveTo(left,yy);ctx.lineTo(width-right,yy);ctx.stroke();ctx.fillText((value>0?'+':'')+number(value),left-8,yy+5);});
    ctx.setLineDash([]);ctx.fillStyle='#60716b';ctx.textAlign='left';ctx.fillText('min',left,12);ctx.fillText('0 min',left,height-7);ctx.textAlign='right';ctx.fillText(time(end),width-right,height-7);
    ctx.strokeStyle='#185c47';ctx.lineWidth=2.5;ctx.lineJoin='round';ctx.lineCap='round';ctx.beginPath();let drawing=false,last=null;
    points.forEach(p=>{if(!valid(p)){drawing=false;return;}if(drawing)ctx.lineTo(x(p[0]),y(variation(p)));else ctx.moveTo(x(p[0]),y(variation(p)));drawing=true;last=p;});ctx.stroke();
    if(last){const value=variation(last);ctx.fillStyle='#185c47';ctx.beginPath();ctx.arc(x(last[0]),y(value),3.2,0,Math.PI*2);ctx.fill();canvas.setAttribute('aria-label','Predicted finish-time change: '+(value>0?'+':'')+number(value)+' minutes from the initial estimate.');}
  }
