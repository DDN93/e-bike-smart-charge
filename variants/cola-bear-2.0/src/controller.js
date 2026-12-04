/* Varstrom Smart Charge 1.4.0 — controllo locale Shelly Gen3.
 * Sorgente leggibile. Il file installabile include le risorse grafiche.
 * Solo API Shelly native; nessuna dipendenza da Internet, data/ora o telefono.
 * Non legge il BMS. I limiti SOC sono stime basate su energia AC.
 */
var VSC_VERSION = "1.4.0";
var cfg = {voltage:48, capacityAh:20, chargerA:3, efficiency:0.9,
  k:10.6666666667, confirmed:false, fullMaxHours:8,
  fullEndEnabled:false, endPowerW:5, endHoldMin:20};
var calibration = {wh:0, points:0, samples:0, lastId:""};
var state = "boot";
var message = "Avvio del servizio; la presa resta spenta.";
var ready = false;
var session = null;
var sessionOpen = false;
var last = null;
var baselineWh = 0;
var previousWh = 0;
var startedAt = 0;
var previousTick = 0;
var waitUntil = 0;
var waitPrevious = 0;
var lastEnergyAt = 0;
var activeSeconds = 0;
var lowSince = -1;
var noLoadSince = -1;
var highSince = -1;
var seenLoad = false;
var startPending = false;
var pendingOn = false;
var offPending = false;
var restoringIdle = false;
var offTries = 0;
var stopKind = "stopped";
var lastStop = "";
var deviceInfo = {};
var token = "";
var sequence = 0;
var storeAvailable = false;
var previousConfig = null;
/* RAM only: at most 121 chart points and six 30-second ETA buckets.
 * Point: [elapsedSec,powerW,currentA,voltageV,usedWh,estimatedSoc,etaSec].
 * ETA is the estimate at that instant, not an interval average.
 * Neither chart sampling nor ETA calculation writes to flash or changes a timer.
 */
var historyPoints = [];
var historyId = null;
var historyIntervalSec = 60;
var historyDownsampled = false;
var historyClosed = true;
var historyLastSampleSec = -1;
var historyLastFlushSec = 0;
var historySums = [0,0,0,0,0,0];
var etaBuckets = [];
var etaLastSampleSec = -1;

function finite(n) { return typeof n === "number" && n === n && n > -1e15 && n < 1e15; }
function between(n, a, b) { return finite(n) && n >= a && n <= b; }
function copy(x) { return JSON.parse(JSON.stringify(x)); }
function uptime() {
  var s = Shelly.getComponentStatus("sys");
  if (!s || !finite(s.uptime)) return -1;
  return s.uptime;
}
function swStatus() { return Shelly.getComponentStatus("switch:0"); }
function numeric(n) { return finite(n) ? n : null; }
function energyOf(s) {
  if (!s || !s.aenergy || !between(s.aenergy.total,0,1e12)) return null;
  return s.aenergy.total;
}
function validMeter(s) {
  return s && typeof s.output === "boolean" && energyOf(s) !== null && between(s.apower,0,5000);
}
function hasErrors(s) { return s && s.errors && s.errors.length > 0; }
function active() { return state === "waiting" || state === "starting" || state === "charging" || state === "stopping"; }
function nominalK(c) { return c.voltage * c.capacityAh / (100 * c.efficiency); }
function profile(c) { return "" + c.voltage + "/" + c.capacityAh + "/" + c.chargerA + "/" + c.efficiency; }
function validateConfig(c) {
  if (!c || !between(c.voltage,24,72) || !between(c.capacityAh,5,60) ||
      !between(c.chargerA,0.5,10) || !between(c.efficiency,0.7,1) ||
      !between(c.fullMaxHours,1,12) || !between(c.endPowerW,1,20) ||
      !between(c.endHoldMin,10,60) || typeof c.confirmed !== "boolean" ||
      typeof c.fullEndEnabled !== "boolean") return false;
  return true;
}
function writeStore(key, value) {
  if (!storeAvailable) return false;
  try {
    var raw = JSON.stringify(value);
    if (raw.length > 1000) return false;
    Script.storage.setItem(key,raw);
    return Script.storage.getItem(key) === raw;
  } catch (e) { console.log("VSC: errore memoria persistente",key); return false; }
}
function readStore(key) {
  try {
    var raw = Script.storage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch (e) { return null; }
}
function saveSettings(c, cal) { return writeStore("settings", {config:c,cal:cal}); }
function loadSettings() {
  var saved = readStore("settings");
  if (saved && validateConfig(saved.config)) {
    cfg = saved.config;
    var c = saved.cal;
    if (c && between(c.samples,0,10000) && between(c.wh,0,1e9) &&
        between(c.points,0,1e6) && typeof c.lastId === "string" &&
        (c.samples === 0 || c.points >= 20)) calibration = c;
    cfg.k = calibration.points > 0 ? calibration.wh / calibration.points : nominalK(cfg);
    if (!between(cfg.k,nominalK(cfg)*0.6,nominalK(cfg)*1.4)) {
      calibration = {wh:0,points:0,samples:0,lastId:""};
      cfg.k = nominalK(cfg); cfg.confirmed = false;
    }
  }
  var old = readStore("last");
  if (old && typeof old.id === "string") last = old;
  var interrupted = readStore("run");
  if (interrupted && interrupted.active) {
    last = interrupted.session;
    if (last) {
      last.usedWh = interrupted.waiting ? 0 : null;
      last.estimatedSoc = interrupted.waiting && last.mode !== "full" ? last.startSoc : null;
      last.stopReason = "RESTART"; last.waitRemainingSec = 0;
      last.calibrated = false; last.elapsedSec = interrupted.waiting ? 0 : null; last.etaSec = null; last.etaReason = "ended";
      writeStore("last",last);
    }
    message = "Sessione precedente interrotta. Nessuna ripartenza automatica.";
  }
  if (last) {
    last.calibrated = calibration.lastId === last.id;
    last.etaSec = last.stopReason === "ENERGY_TARGET" ? 0 : null;
    last.etaReason = "ended";
  }
}
function telemetry(s) {
  return {powerW:s ? numeric(s.apower) : null, currentA:s ? numeric(s.current) : null,
    voltageV:s ? numeric(s.voltage) : null, totalWh:energyOf(s)};
}
function snapshot() {
  var s = swStatus();
  return {ok:true,version:VSC_VERSION,token:token,ready:ready,state:state,message:message,
    relay:s && typeof s.output === "boolean" ? s.output : null,
    telemetry:telemetry(s),config:cfg,session:session,last:last,
    calibration:{samples:calibration.samples,source:calibration.samples > 0 ? "calibrato" : "nominale"}};
}
function reasonMessage(reason) {
  if (reason === "ENERGY_TARGET") return "Obiettivo stimato raggiunto. Ricarica fermata: controlla la percentuale sulla bici.";
  if (reason === "MANUAL") return "Hai fermato la ricarica.";
  if (reason === "CANCELLED") return "Avvio programmato annullato. La ricarica non e' iniziata.";
  if (reason === "TIME_LIMIT") return "Ricarica fermata: tempo massimo raggiunto. La batteria potrebbe non essere piena.";
  if (reason === "LOW_POWER") return "Il caricabatterie sta consumando poco da diversi minuti. Controlla se segnala carica completa.";
  if (reason === "NO_LOAD") return "La ricarica non e' iniziata entro 2 minuti. Controlla i collegamenti.";
  if (reason === "LOAD_LOST") return "La ricarica si e' interrotta prima dell'obiettivo. Controlla caricabatterie e percentuale sulla bici.";
  if (reason === "EXTERNAL_OFF") return "La presa e' stata spenta da un altro comando o dal suo timer. La ricarica resta ferma.";
  if (reason === "UNEXPECTED_ON") return "Accensione fuori sessione annullata. Avvia la ricarica da questa pagina.";
  if (reason === "METER_RESET") return "Il contatore della presa e' ripartito da un valore piu' basso. Ricarica fermata.";
  if (reason === "METER_INVALID") return "La presa non sta misurando correttamente. Ricarica fermata.";
  if (reason === "METER_STALLED") return "La presa consuma energia ma il contatore non la registra. Ricarica fermata.";
  if (reason === "DEVICE_ERROR") return "La presa segnala un errore o una protezione attiva.";
  if (reason === "HIGH_POWER") return "Il caricabatterie consuma piu' del previsto. Ricarica fermata.";
  if (reason === "CLOCK_ERROR") return "La presa non riesce a contare il tempo correttamente. Ricarica fermata.";
  if (reason === "CONFIG_ERROR") return "Non riesco a impostare lo spegnimento automatico. Ricarica annullata.";
  if (reason === "STORAGE_ERROR") return "Non riesco a salvare i dati. La ricarica resta ferma.";
  if (reason === "START_ERROR") return "Avvio non confermato dalla presa. Ricarica annullata.";
  return "Sessione interrotta: " + reason;
}
function collect(s, now) {
  if (!session || !sessionOpen) return;
  var e = energyOf(s);
  if (validMeter(s) && !hasErrors(s) && session.started && e >= baselineWh &&
      e >= baselineWh+session.usedWh-0.001 && now >= startedAt && now >= previousTick) {
    session.usedWh = Math.max(session.usedWh,e-baselineWh);
    if (session.mode !== "full") session.estimatedSoc = Math.min(100,session.startSoc + session.usedWh/session.k);
  }
  if (session.started && now >= startedAt && now >= previousTick) session.elapsedSec = Math.max(session.elapsedSec,now-startedAt);
}
function rounded(n) { return finite(n) ? Math.round(n*100)/100 : null; }
function meanPair(a,b) {
  if (a === null) return b;
  if (b === null) return a;
  return rounded((a+b)/2);
}
function resetHistory() {
  historyPoints = []; historyId = session.id; historyIntervalSec = 60;
  historyDownsampled = false; historyClosed = false;
  historyLastSampleSec = -1; historyLastFlushSec = 0;
  historySums = [0,0,0,0,0,0]; etaBuckets = []; etaLastSampleSec = -1;
}
function compactHistory() {
  var old = historyPoints;
  var compact = [old[0]];
  var end = old.length-1;
  for (var i=1;i<end;i+=2) {
    var a = old[i];
    if (i+1 < end) {
      var b = old[i+1];
      compact.push([b[0],meanPair(a[1],b[1]),meanPair(a[2],b[2]),meanPair(a[3],b[3]),b[4],b[5],b[6]]);
    } else compact.push(a);
  }
  compact.push(old[end]);
  historyPoints = compact;
  historyIntervalSec *= 2; historyDownsampled = true;
}
function appendHistory(point) {
  var n = historyPoints.length;
  if (n > 0 && point[0] <= historyPoints[n-1][0]) {
    if (point[0] === historyPoints[n-1][0]) {
      /* Keep the interval average when OFF is confirmed at that same instant. */
      historyPoints[n-1][4] = point[4]; historyPoints[n-1][5] = point[5];
      historyPoints[n-1][6] = point[6];
    }
    return;
  }
  if (n >= 121) compactHistory();
  historyPoints.push(point);
}
function historyPoint(s, averaged) {
  var p = numeric(s.apower), a = numeric(s.current), v = numeric(s.voltage);
  if (averaged) {
    p = historySums[1] > 0 ? historySums[0]/historySums[1] : p;
    a = historySums[3] > 0 ? historySums[2]/historySums[3] : a;
    v = historySums[5] > 0 ? historySums[4]/historySums[5] : v;
  }
  return [Math.floor(session.elapsedSec),rounded(p),rounded(a),rounded(v),rounded(session.usedWh),rounded(session.estimatedSoc),numeric(session.etaSec)];
}
function startHistory(s) {
  if (!session || !session.started || historyClosed) return;
  appendHistory(historyPoint(s,false)); historyLastSampleSec = 0;
}
function observeHistory(s) {
  if (!session || !session.started || !sessionOpen || historyClosed || historyId !== session.id ||
      !validMeter(s) || hasErrors(s) || energyOf(s) < baselineWh+session.usedWh-0.001 ||
      session.elapsedSec <= historyLastSampleSec) return;
  historyLastSampleSec = session.elapsedSec;
  var values = [s.apower,s.current,s.voltage];
  for (var i=0;i<3;i++) if (finite(values[i])) {
    historySums[i*2] += values[i]; historySums[i*2+1]++;
  }
  if (session.elapsedSec-historyLastFlushSec >= historyIntervalSec) {
    appendHistory(historyPoint(s,true)); historyLastFlushSec = session.elapsedSec;
    historySums = [0,0,0,0,0,0];
  }
}
function finishHistory(s) {
  if (historyClosed || !session || historyId !== session.id) return;
  if (session.started) appendHistory(historyPoint(s,true));
  historyClosed = true; historySums = [0,0,0,0,0,0];
}
function updateEta(s) {
  if (!session || !sessionOpen || !session.started || state !== "charging") return;
  if (session.mode === "full") { session.etaSec = null; session.etaReason = "full"; return; }
  var bucket = Math.floor(session.elapsedSec/30);
  if (session.elapsedSec > etaLastSampleSec) {
    var slot = bucket % 6;
    if (!etaBuckets[slot] || etaBuckets[slot][0] !== bucket) etaBuckets[slot] = [bucket,0,0];
    etaBuckets[slot][1] += s.apower; etaBuckets[slot][2]++;
    etaLastSampleSec = session.elapsedSec;
  }
  if (s.apower <= 10) { session.etaSec = null; session.etaReason = "low_power"; return; }
  if (session.elapsedSec < 60) {
    session.etaSec = Math.ceil(Math.max(0,session.targetSoc-session.estimatedSoc)/100*cfg.capacityAh/cfg.chargerA*3600);
    session.etaReason = "nominal"; return;
  }
  var watts = 0, count = 0;
  for (var i=0;i<6;i++) if (etaBuckets[i] && etaBuckets[i][0] <= bucket && etaBuckets[i][0] >= bucket-5) {
    watts += etaBuckets[i][1]; count += etaBuckets[i][2];
  }
  var average = count > 0 ? watts/count : 0;
  if (average <= 10) { session.etaSec = null; session.etaReason = "low_power"; return; }
  session.etaSec = Math.ceil(Math.max(0,session.budgetWh-session.usedWh)/average*3600);
  session.etaReason = "observed";
}
function endEta() {
  if (!session || !sessionOpen) return;
  session.etaSec = lastStop === "ENERGY_TARGET" ? 0 : null; session.etaReason = "ended";
}
function nativeConfig(seconds) {
  var c = {initial_state:"off",auto_on:false,auto_off:true,auto_off_delay:seconds};
  if (previousConfig && typeof previousConfig.autorecover_voltage_errors === "boolean") c.autorecover_voltage_errors = false;
  return c;
}
function configIsSafe(c, seconds) {
  return c && c.initial_state === "off" && c.auto_on === false && c.auto_off === true &&
    c.auto_off_delay === seconds && (typeof c.autorecover_voltage_errors !== "boolean" || c.autorecover_voltage_errors === false);
}
function idleRestored(result, err) {
  restoringIdle = false;
  var s = swStatus();
  if (!s || s.output !== false) { requestOff(); return; }
  if (err !== 0) {
    ready = false; state = "fault";
    message = "La presa e' spenta, ma non riesco a prepararla per la prossima ricarica. Riavvia il servizio.";
    return;
  }
  state = stopKind;
  message = reasonMessage(lastStop);
}
function finalizeStop() {
  var s = swStatus();
  if (!s || s.output !== false || startPending || pendingOn || offPending || restoringIdle) return;
  collect(s,uptime());
  if (session && sessionOpen) {
    session.stopReason = lastStop;
    session.calibrated = false;
    endEta(); finishHistory(s);
    last = copy(session);
    if (!writeStore("last",last) || !writeStore("run",{active:false})) {
      ready = false; stopKind = "fault"; lastStop = "STORAGE_ERROR";
    }
    sessionOpen = false;
  }
  restoringIdle = true;
  Shelly.call("Switch.SetConfig",{id:0,config:nativeConfig(60)},idleRestored);
}
function offResult(result, err) {
  offPending = false;
  var s = swStatus();
  if (s && s.output === false) { finalizeStop(); return; }
  message = "Non riesco a confermare lo spegnimento. Scollega il caricabatterie per interrompere la ricarica; la presa sta riprovando.";
}
function requestOff() {
  if (offPending || restoringIdle) return;
  offPending = true; offTries++;
  Shelly.call("Switch.Set",{id:0,on:false},offResult);
}
function stopSession(reason, kind) {
  var stopped = swStatus();
  if (!active() && stopped && stopped.output === false) return;
  if (state !== "stopping") {
    if (reason === "MANUAL" && session && sessionOpen && !session.started && session.delaySec > 0) reason = "CANCELLED";
    collect(swStatus(),uptime());
    waitUntil = 0; waitPrevious = 0;
    if (session && sessionOpen) session.waitRemainingSec = 0;
    state = "stopping"; lastStop = reason; stopKind = kind; offTries = 0;
    endEta();
    observeHistory(swStatus());
    message = "Spegnimento in corso: " + reasonMessage(reason);
  }
  requestOff();
}
function startOnResult(result, err) {
  pendingOn = false;
  if (state !== "starting") { requestOff(); return; }
  var s = swStatus();
  if (err !== 0 || !s || s.output !== true) { stopSession("START_ERROR","fault"); return; }
  state = "charging";
  message = session.mode === "full" ? "Ricarica completa in corso. Il caricabatterie regola la carica; il tempo massimo resta attivo." : "Ricarica in corso. La percentuale e' una stima.";
  if (validMeter(s)) updateEta(s);
}
function startVerified(result, err) {
  startPending = false;
  if (state !== "starting") { requestOff(); return; }
  if (err !== 0 || !configIsSafe(result,session.maxSec)) { ready = false; stopSession("CONFIG_ERROR","fault"); return; }
  previousConfig = result;
  var s = swStatus();
  if (!validMeter(s) || s.output || hasErrors(s)) { stopSession("METER_INVALID","fault"); return; }
  var now = uptime();
  if (now < 0) { stopSession("CLOCK_ERROR","fault"); return; }
  baselineWh = energyOf(s); previousWh = baselineWh;
  startedAt = now; previousTick = now; lastEnergyAt = now;
  activeSeconds = 0; lowSince = -1; noLoadSince = -1; highSince = -1; seenLoad = false;
  session.started = true;
  startHistory(s);
  if (!writeStore("run",{active:true,session:session})) { stopSession("STORAGE_ERROR","fault"); return; }
  pendingOn = true;
  Shelly.call("Switch.Set",{id:0,on:true,toggle_after:session.maxSec},startOnResult);
}
function startConfigured(result, err) {
  startPending = false;
  if (state !== "starting") { requestOff(); return; }
  if (err !== 0) { ready = false; stopSession("CONFIG_ERROR","fault"); return; }
  startPending = true;
  Shelly.call("Switch.GetConfig",{id:0},startVerified);
}
function prepareStart() {
  state = "starting"; message = "Preparo lo spegnimento automatico e avvio la ricarica.";
  session.waitRemainingSec = 0; waitUntil = 0; waitPrevious = 0;
  startPending = true;
  Shelly.call("Switch.SetConfig",{id:0,config:nativeConfig(session.maxSec)},startConfigured);
}
function beginSession(data) {
  if (!ready) return "Servizio non pronto. Controlla la configurazione della presa.";
  if (active()) return "Una sessione e' gia' attiva o in arresto.";
  if (!cfg.confirmed) return "Conferma prima i dati delle etichette in Impostazioni.";
  if (!between(data.soc,0,100) || Math.floor(data.soc) !== data.soc) return "Inserisci una percentuale iniziale intera tra 0 e 100.";
  var delayMinutes = typeof data.delayMinutes === "undefined" ? 0 : data.delayMinutes;
  if (!between(delayMinutes,0,240) || Math.floor(delayMinutes) !== delayMinutes) return "L'attesa deve essere un numero intero tra 0 e 240 minuti.";
  var target = 0;
  if (data.mode === "storage") target = 50;
  else if (data.mode === "daily") target = 80;
  else if (data.mode === "extended") target = 90;
  else if (data.mode === "full") target = 100;
  else if (data.mode === "custom" && between(data.customTarget,30,95) && Math.floor(data.customTarget) === data.customTarget) target = data.customTarget;
  else return "Modalita' o percentuale personalizzata non valida.";
  if (target <= data.soc) return "La carica iniziale raggiunge gia' l'obiettivo. La presa non puo' scaricare la batteria.";
  var s = swStatus();
  if (!validMeter(s) || hasErrors(s)) return "Misure o stato della presa non validi.";
  if (s.output) return "Spegni la presa prima di iniziare una sessione.";
  var now = uptime();
  if (delayMinutes > 0 && now < 0) return "La presa non riesce a contare il tempo correttamente. Avvio annullato.";
  var delta = target-data.soc;
  var theory = cfg.capacityAh * delta / 100 / cfg.chargerA * 3600;
  var seconds = data.mode === "full" ? Math.round(cfg.fullMaxHours*3600) : Math.max(900,Math.ceil((theory*1.35+900)/60)*60);
  if (seconds > 43200 || (data.mode !== "full" && seconds > 36000)) return "Il tempo calcolato e' troppo lungo. Controlla capacita' e corrente del caricabatterie.";
  sequence++;
  session = {id:token+"-"+sequence,startSoc:data.soc,targetSoc:target,mode:data.mode,
    budgetWh:data.mode === "full" ? null : delta*cfg.k,usedWh:0,
    estimatedSoc:data.mode === "full" ? null : data.soc,elapsedSec:0,maxSec:seconds,
    delaySec:delayMinutes*60,waitRemainingSec:delayMinutes*60,
    etaSec:data.mode === "full" ? null : Math.ceil(theory),etaReason:data.mode === "full" ? "full" : "nominal",
    stopReason:"",k:cfg.k,profile:profile(cfg),energyEfficiency:cfg.efficiency,started:false,calibrated:false};
  sessionOpen = true;
  resetHistory();
  if (delayMinutes > 0) {
    state = "waiting"; message = "Avvio programmato. La presa resta spenta durante l'attesa.";
    waitUntil = now+session.delaySec; waitPrevious = now;
    if (!writeStore("run",{active:true,waiting:true,session:session})) {
      ready = false; stopSession("STORAGE_ERROR","fault");
      return "Non riesco a salvare l'avvio programmato. La presa resta spenta.";
    }
  } else prepareStart();
  return null;
}
function updateConfig(data) {
  if (active()) return "Arresta la sessione prima di modificare le impostazioni.";
  if (!validateConfig(data)) return "Parametri non validi. Controlla gli intervalli indicati.";
  var c = {voltage:data.voltage,capacityAh:data.capacityAh,chargerA:data.chargerA,efficiency:data.efficiency,
    confirmed:data.confirmed,fullMaxHours:data.fullMaxHours,fullEndEnabled:data.fullEndEnabled,
    endPowerW:data.endPowerW,endHoldMin:data.endHoldMin,k:cfg.k};
  var cal = copy(calibration);
  if (profile(c) !== profile(cfg)) { cal = {wh:0,points:0,samples:0,lastId:""}; c.k = nominalK(c); }
  if (!saveSettings(c,cal)) return "Salvataggio non riuscito. Impostazioni precedenti mantenute.";
  cfg = c; calibration = cal;
  if (last) last.calibrated = calibration.lastId === last.id;
  return null;
}
function calibrate(finalSoc) {
  if (active()) return "Puoi migliorare la stima quando la ricarica e' terminata.";
  if (!last || !last.started || last.mode === "full" || (last.stopReason !== "ENERGY_TARGET" && last.stopReason !== "MANUAL")) return "Questa ricarica non puo' essere usata per migliorare la stima.";
  if (calibration.lastId === last.id) return "Questa ricarica e' gia' stata usata per migliorare la stima.";
  if (last.profile !== profile(cfg)) return "I dati della batteria sono cambiati dopo la sessione.";
  if (!between(finalSoc,0,90) || Math.floor(finalSoc) !== finalSoc || finalSoc-last.startSoc < 20) return "Servono almeno 20 punti percentuali di aumento e una lettura finale non oltre il 90%.";
  if (!finite(last.usedWh) || last.usedWh <= 0) return "Mancano le misure di questa ricarica: non posso aggiornare la stima.";
  var points = finalSoc-last.startSoc;
  var candidate = last.usedWh/points;
  if (!between(candidate,nominalK(cfg)*0.6,nominalK(cfg)*1.4)) return "Questi dati non sono coerenti con la batteria impostata. Controlla le percentuali e i dati delle etichette.";
  var cal = {wh:calibration.wh+last.usedWh,points:calibration.points+points,
    samples:calibration.samples+1,lastId:last.id};
  var c = copy(cfg); c.k = cal.wh/cal.points;
  if (!saveSettings(c,cal)) return "Non riesco a salvare la modifica. Continuo a usare la stima precedente.";
  cfg = c; calibration = cal;
  last.calibrated = true; last.finalSoc = finalSoc;
  writeStore("last",last);
  return null;
}
function resetCalibration() {
  if (active()) return "Ferma la ricarica prima di ripristinare la stima iniziale.";
  var c = copy(cfg); c.k = nominalK(c);
  var cal = {wh:0,points:0,samples:0,lastId:""};
  if (!saveSettings(c,cal)) return "Ripristino non riuscito. Continuo a usare la stima precedente.";
  cfg = c; calibration = cal;
  if (last) last.calibrated = false;
  return null;
}
function tick() {
  var s = swStatus();
  var now = uptime();
  if (state === "boot") return;
  if (state === "waiting") {
    if (!validMeter(s)) { stopSession("METER_INVALID","fault"); return; }
    if (hasErrors(s)) { stopSession("DEVICE_ERROR","fault"); return; }
    if (s.output) { stopSession("UNEXPECTED_ON","fault"); return; }
    if (now < 0 || now < waitPrevious) { stopSession("CLOCK_ERROR","fault"); return; }
    waitPrevious = now;
    session.waitRemainingSec = Math.max(0,Math.ceil(waitUntil-now));
    if (session.waitRemainingSec === 0) prepareStart();
    return;
  }
  if (state === "stopping") {
    collect(s,now); observeHistory(s);
    if (s && s.output === false) finalizeStop();
    else requestOff();
    return;
  }
  if (state === "starting") return;
  if (state !== "charging") {
    if (s && s.output === true) stopSession("UNEXPECTED_ON","fault");
    return;
  }
  if (!validMeter(s)) { stopSession("METER_INVALID","fault"); return; }
  if (hasErrors(s)) { stopSession("DEVICE_ERROR","fault"); return; }
  if (now < startedAt || now < previousTick) { stopSession("CLOCK_ERROR","fault"); return; }
  var step = Math.min(now-previousTick,10);
  previousTick = now;
  var e = energyOf(s);
  if (e < previousWh-0.001 || e < baselineWh-0.001) { stopSession("METER_RESET","fault"); return; }
  if (e > previousWh+0.001) lastEnergyAt = now;
  previousWh = Math.max(previousWh,e);
  collect(s,now);
  updateEta(s); observeHistory(s);
  if (!s.output) { stopSession(session.elapsedSec >= session.maxSec-2 ? "TIME_LIMIT" : "EXTERNAL_OFF","stopped"); return; }
  if (session.elapsedSec >= session.maxSec) { stopSession("TIME_LIMIT","stopped"); return; }
  if (session.mode !== "full" && session.usedWh >= session.budgetWh) { stopSession("ENERGY_TARGET","completed"); return; }
  var maxPower = cfg.voltage*1.14*cfg.chargerA/0.70*1.5+30;
  if (s.apower > maxPower) {
    if (highSince < 0) highSince = now;
    if (now-highSince >= 10) { stopSession("HIGH_POWER","fault"); return; }
  } else highSince = -1;
  if (s.apower > 10) {
    seenLoad = true;
    if (now-lastEnergyAt >= 180) { stopSession("METER_STALLED","fault"); return; }
  } else lastEnergyAt = now;
  if (!seenLoad && session.elapsedSec >= 120) { stopSession("NO_LOAD","fault"); return; }
  if (session.mode !== "full" && seenLoad && s.apower <= 5) {
    if (noLoadSince < 0) noLoadSince = now;
    if (now-noLoadSince >= 120) { stopSession("LOAD_LOST","stopped"); return; }
  } else noLoadSince = -1;
  if (s.apower >= 30) activeSeconds += step;
  if (session.mode === "full" && cfg.fullEndEnabled && activeSeconds >= 300 && session.elapsedSec >= 1800) {
    if (s.apower <= cfg.endPowerW) {
      if (lowSince < 0) lowSince = now;
      if (now-lowSince >= cfg.endHoldMin*60) { stopSession("LOW_POWER","completed"); return; }
    } else lowSince = -1;
  }
}
function bootVerified(result, err) {
  if (err !== 0 || !configIsSafe(result,60)) { state = "fault"; message = "Non riesco a verificare lo spegnimento automatico. La ricarica resta bloccata."; return; }
  previousConfig = result;
  var s = swStatus();
  if (!validMeter(s) || s.output || hasErrors(s)) { state = "fault"; message = "Presa o misuratore non pronti. Riavvia il servizio dopo la verifica."; return; }
  ready = true; state = "idle";
  if (!last || last.stopReason !== "RESTART") message = "Pronto. Indica la percentuale sulla bici e scegli quando fermare la ricarica.";
  if (!writeStore("run",{active:false})) {
    ready = false; state = "fault"; message = "Non riesco a salvare i dati sulla presa. La ricarica resta ferma.";
  }
}
function bootConfigured(result, err) {
  if (err !== 0) { state = "fault"; message = "Non riesco a impostare lo spegnimento automatico."; return; }
  Shelly.call("Switch.GetConfig",{id:0},bootVerified);
}
function bootGotConfig(result, err) {
  if (err !== 0 || !result) { state = "fault"; message = "Configurazione della presa non leggibile."; return; }
  previousConfig = result;
  if (!readStore("original")) writeStore("original",result);
  Shelly.call("Switch.SetConfig",{id:0,config:nativeConfig(60)},bootConfigured);
}
function bootOff(result, err) {
  var s = swStatus();
  if (err !== 0 || !s || s.output !== false) { state = "fault"; message = "Spegnimento iniziale non confermato. Scollega il caricabatterie e riprova."; return; }
  if (!storeAvailable) { state = "fault"; message = "Aggiorna il firmware della presa alla versione 1.5.0 o successiva per salvare le impostazioni."; return; }
  if (deviceInfo.model !== "S3PL-30110EU" && deviceInfo.model !== "S3PL-00112EU") {
    state = "fault"; message = "Modello non previsto: usare Shelly Plug M Gen3 o Plug S Gen3 EU."; return;
  }
  loadSettings();
  if (!saveSettings(cfg,calibration)) { state = "fault"; message = "Non riesco a salvare le impostazioni sulla presa."; return; }
  Shelly.call("Switch.GetConfig",{id:0},bootGotConfig);
}
function getHeader(req, name) {
  if (!req.headers) return "";
  for (var i=0;i<req.headers.length;i++) if (req.headers[i][0].toLowerCase() === name) return req.headers[i][1];
  return "";
}
function reply(res, code, body) {
  res.code = code;
  res.headers = [["Content-Type","application/json; charset=utf-8"],["Cache-Control","no-store"],["X-Content-Type-Options","nosniff"]];
  res.body = JSON.stringify(body); res.send();
}
function api(req,res) {
  if (req.method === "GET") { reply(res,200,snapshot()); return; }
  if (req.method !== "POST") { reply(res,405,{ok:false,error:"Metodo non consentito."}); return; }
  var origin = getHeader(req,"origin");
  var host = getHeader(req,"host");
  if (origin && origin !== "http://"+host && origin !== "https://"+host) { reply(res,403,{ok:false,error:"Origine non consentita."}); return; }
  if (getHeader(req,"content-type").indexOf("application/json") !== 0 || !req.body || req.body.length > 1400) { reply(res,400,{ok:false,error:"Richiesta JSON non valida."}); return; }
  var data = null;
  try { data = JSON.parse(req.body); } catch (e) { reply(res,400,{ok:false,error:"JSON non valido."}); return; }
  if (!data || !token || data.token !== token) { reply(res,403,{ok:false,error:"Sessione pagina scaduta. Ricarica la pagina."}); return; }
  var error = null;
  if (data.action === "start") error = beginSession(data);
  else if (data.action === "stop") {
    if (state === "boot") error = "Avvio del servizio in corso.";
    else stopSession("MANUAL","stopped");
  }
  else if (data.action === "config") error = updateConfig(data.config);
  else if (data.action === "calibrate") error = calibrate(data.finalSoc);
  else if (data.action === "resetCalibration") error = resetCalibration();
  else error = "Comando non riconosciuto.";
  if (error) reply(res,409,{ok:false,error:error});
  else reply(res,202,{ok:true});
}
function historyApi(req,res) {
  if (req.method !== "GET") { reply(res,405,{ok:false,error:"Metodo non consentito."}); return; }
  reply(res,200,{ok:true,sessionId:historyId,intervalSec:historyIntervalSec,
    truncated:false,downsampled:historyDownsampled,points:historyPoints});
}
function serveAsset(req,res,asset) {
  if (req.method !== "GET") { reply(res,405,{ok:false,error:"Metodo non consentito."}); return; }
  res.code = 200;
  res.headers = [["Content-Type",asset.type],["Content-Encoding","gzip"],["Cache-Control","no-store"],["X-Content-Type-Options","nosniff"],
    ["Content-Security-Policy","default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'"]];
  res.body = asset.body(req.query); res.send();
}
function sendStatic(req,res,getter,type) {
  if (req.method !== "GET") { reply(res,405,{ok:false,error:"Metodo non consentito."}); return; }
  res.code = 200;
  res.headers = [["Content-Type",type],["Cache-Control","no-store"],["X-Content-Type-Options","nosniff"]];
  res.body = getter(); res.send();
}
function serveClient(req,res,asset) {
  var q = req.query || "";
  if (q === "asset=icon180-v1") { sendStatic(req,res,WEB_ICON180,"image/png"); return; }
  if (q === "asset=icon192-v1") { sendStatic(req,res,WEB_ICON192,"image/png"); return; }
  if (q === "asset=manifest-v1") { sendStatic(req,res,WEB_MANIFEST,"application/manifest+json; charset=utf-8"); return; }
  serveAsset(req,res,asset);
}
function startService() {
  deviceInfo = Shelly.getDeviceInfo();
  token = "vsc-" + Math.floor(Math.random()*1000000000) + "-" + Math.max(0,uptime());
  storeAvailable = typeof Script !== "undefined" && Script.storage && typeof Script.storage.setItem === "function";
  HTTPServer.registerEndpoint("api",api);
  HTTPServer.registerEndpoint("ui",serveAsset,{type:"text/html; charset=utf-8",body:WEB_HTML});
  HTTPServer.registerEndpoint("style",serveAsset,{type:"text/css; charset=utf-8",body:WEB_CSS});
  HTTPServer.registerEndpoint("client",serveClient,{type:"application/javascript; charset=utf-8",body:WEB_JS});
  HTTPServer.registerEndpoint("history",historyApi);
  Timer.set(2000,true,tick);
  Shelly.call("Switch.Set",{id:0,on:false},bootOff);
  console.log("Varstrom Smart Charge",VSC_VERSION,"/script/"+Script.id+"/ui");
}

/* build.py prepends WEB_HTML / WEB_CSS / WEB_JS. All functions are bound before boot. */
startService();
