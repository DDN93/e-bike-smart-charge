/* Test del controller Shelly su un dispositivo simulato. Nessun dispositivo reale. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const sourcePath = path.join(__dirname, process.env.VSC_TEST_BUNDLE
  ? '../dist/Varstrom_Smart_Charge.js' : '../src/controller.js');
const source = fs.readFileSync(sourcePath, 'utf8');
const clone = value => value == null ? value : JSON.parse(JSON.stringify(value));

function device(options = {}) {
  let now = options.now ?? 100;
  let power = options.power ?? 180;
  let nativeDeadline = null;
  let timerSeq = 0;
  const pending = [];
  const calls = [];
  const timers = new Map();
  const endpoints = new Map();
  const storage = options.storage || new Map();
  const failWrites = new Set();
  const faults = new Map();
  const switchData = {
    output: options.output ?? false, apower: 0, current: 0, voltage: 230,
    aenergy: {total: options.totalWh ?? 1000}, errors: []
  };
  const switchConfig = {
    id: 0, initial_state: 'restore_last', auto_on: false,
    auto_off: false, auto_off_delay: 60, autorecover_voltage_errors: true
  };
  if (switchData.output) switchData.apower = power;
  const context = {
    WEB_HTML: '<html></html>', WEB_CSS: '', WEB_JS: '',
    console: {log() {}}, Math, JSON,
    Script: {
      id: 1,
      storage: {
        setItem(key, value) {
          if (failWrites.has('*') || failWrites.has(key)) throw new Error('simulated flash error');
          if (Buffer.byteLength(value, 'utf8') > 1024) throw new Error('storage value too big');
          storage.set(key, value);
        },
        getItem(key) { return storage.get(key) ?? null; }
      }
    },
    HTTPServer: {registerEndpoint(name, callback, userdata) {
      endpoints.set(name, {callback, userdata});
      return '/script/1/' + name;
    }},
    Timer: {
      set(ms, repeat, callback) {
        const id = ++timerSeq;
        timers.set(id, {ms, repeat, callback, at: now + ms / 1000});
        return id;
      },
      clear(id) { timers.delete(id); }
    },
    Shelly: {
      getDeviceInfo() { return {model: options.model || 'S3PL-30110EU', gen: 3}; },
      getComponentStatus(name) {
        if (name === 'sys') return {uptime: now, unixtime: null};
        if (name === 'switch:0') return switchData;
        return null;
      },
      call(method, params, callback) {
        const entry = {method, params: clone(params), callback};
        calls.push(entry);
        pending.push(entry);
        return true;
      }
    }
  };
  vm.createContext(context);

  function faultKey(call) {
    return call.method === 'Switch.Set' ? call.method + (call.params.on ? ':on' : ':off') : call.method;
  }
  function off() {
    switchData.output = false;
    switchData.apower = 0;
    switchData.current = 0;
    nativeDeadline = null;
  }
  function apply(call, invoke = true) {
    const key = faultKey(call);
    let error = 0;
    let result = null;
    const queued = faults.get(key);
    if (queued && queued.length) error = queued.shift();
    if (!error) {
      if (call.method === 'Switch.SetConfig') Object.assign(switchConfig, call.params.config);
      else if (call.method === 'Switch.GetConfig') result = clone(switchConfig);
      else if (call.method === 'Switch.Set') {
        result = {was_on: switchData.output};
        if (call.params.on) {
          switchData.output = true;
          switchData.apower = power;
          switchData.current = power / 230;
          const delay = call.params.toggle_after ?? (switchConfig.auto_off ? switchConfig.auto_off_delay : null);
          nativeDeadline = delay == null ? null : now + delay;
        } else off();
      } else throw new Error('Unhandled RPC: ' + call.method);
    }
    const complete = () => call.callback && call.callback(result, error, error ? 'simulated RPC error' : '');
    if (invoke) complete();
    return complete;
  }
  function flushOne(index = 0, invoke = true) {
    if (!pending[index]) throw new Error('Missing pending RPC');
    return apply(pending.splice(index, 1)[0], invoke);
  }
  function flush() {
    let count = 0;
    while (pending.length) {
      if (++count > 100) throw new Error('RPC loop');
      flushOne();
    }
  }
  function snapshot() { return clone(context.snapshot()); }
  function readRoute(name, extra = {}) {
    let sent;
    const endpoint = endpoints.get(name);
    assert.ok(endpoint, 'HTTP endpoint registered: ' + name);
    const req = {method: 'GET', headers: [['Host', '192.168.33.1']], body: '', ...extra};
    const res = {send() { sent = {code: this.code, body: JSON.parse(this.body)}; }};
    endpoint.callback(req, res, endpoint.userdata);
    assert.ok(sent, 'HTTP endpoint must respond: ' + name);
    return sent;
  }
  function command(data, extra = {}) {
    let sent;
    const req = {
      method: 'POST', headers: [['Host', '192.168.33.1'], ['Origin', 'http://192.168.33.1'], ['Content-Type', 'application/json']],
      body: JSON.stringify({token: context.token, ...data}), ...extra
    };
    const res = {send() { sent = {code: this.code, body: JSON.parse(this.body)}; }};
    endpoints.get('api').callback(req, res);
    assert.ok(sent, 'HTTP endpoint must respond');
    return sent;
  }
  function configure(change = {}) {
    const response = command({action: 'config', config: {...snapshot().config, confirmed: true, ...change}});
    assert.equal(response.code, 202, JSON.stringify(response.body));
    return response;
  }
  function start(change = {}, settle = true) {
    const response = command({action: 'start', soc: 30, mode: 'daily', ...change});
    if (settle) flush();
    return response;
  }
  function tick() { context.tick(); flush(); }
  function setPower(value) {
    power = value;
    if (switchData.output) {
      switchData.apower = value;
      switchData.current = value / 230;
    }
  }
  function advance(seconds, settings = {}) {
    const target = now + seconds;
    let count = 0;
    while (now < target) {
      if (++count > 100000) throw new Error('Timer loop');
      let next = target;
      if (nativeDeadline != null) next = Math.min(next, nativeDeadline);
      if (!settings.noScript) for (const t of timers.values()) next = Math.min(next, t.at);
      if (settings.integrate !== false && switchData.output && Number.isFinite(power) && switchData.aenergy)
        switchData.aenergy.total += power * (next - now) / 3600;
      now = next;
      if (nativeDeadline != null && nativeDeadline <= now) off();
      if (!settings.noScript) {
        for (const [id, timer] of [...timers]) {
          if (timer.at <= now) {
            if (timer.repeat) timer.at += timer.ms / 1000;
            else timers.delete(id);
            timer.callback();
          }
        }
        flush();
      }
    }
  }

  vm.runInContext(source, context, {filename: path.basename(sourcePath)});
  if (options.boot !== false) flush();
  return {
    context, storage, failWrites, faults, switchData, switchConfig, pending, calls,
    snapshot, readRoute, command, configure, start, tick, flush, flushOne, advance, setPower,
    setNow(value) { now = value; }, getNow() { return now; },
    getNativeDeadline() { return nativeDeadline; }, off,
    onCalls() { return calls.filter(c => c.method === 'Switch.Set' && c.params.on); }
  };
}

test('avvio: relè OFF, auto-on disabilitato, timer inattivo da 60 secondi', () => {
  const d = device({output: true});
  assert.equal(d.snapshot().state, 'idle');
  assert.equal(d.snapshot().ready, true);
  assert.equal(d.switchData.output, false);
  assert.equal(d.switchConfig.initial_state, 'off');
  assert.equal(d.switchConfig.auto_on, false);
  assert.equal(d.switchConfig.auto_off, true);
  assert.equal(d.switchConfig.auto_off_delay, 60);
  assert.equal(d.switchConfig.autorecover_voltage_errors, false);
  assert.equal(d.onCalls().length, 0);
});

test('modello non supportato e dati etichetta non confermati impediscono ON', () => {
  const wrong = device({model: 'SONOFF-S60'});
  assert.equal(wrong.snapshot().ready, false);
  assert.equal(wrong.start().code, 409);
  const d = device();
  assert.equal(d.start().code, 409);
  assert.equal(d.onCalls().length, 0);
});

test('30→80: 533,333 Wh, timer 285 minuti, un solo comando ON', () => {
  const d = device(); d.configure();
  assert.equal(d.start().code, 202);
  const s = d.snapshot();
  assert.equal(s.state, 'charging');
  assert.ok(Math.abs(s.session.budgetWh - 533.3333333333) < 0.00001);
  assert.equal(s.session.maxSec, 285 * 60);
  assert.equal(d.onCalls().length, 1);
  assert.equal(d.onCalls()[0].params.toggle_after, 285 * 60);
  assert.equal(d.switchConfig.auto_off_delay, 285 * 60);
});

test('rendimento della sessione: congelato e persistente anche se cambiano le impostazioni', () => {
  const d = device(); d.configure({efficiency: 0.8});
  assert.equal(d.start({soc: 50}).code, 202);
  const initial = d.snapshot().session;
  assert.equal(initial.energyEfficiency, 0.8);
  assert.ok(Math.abs(initial.budgetWh - 360) < 0.00001);
  d.advance(120);
  assert.equal(d.command({action: 'stop'}).code, 202); d.flush();
  const ended = d.snapshot().last;
  assert.equal(ended.energyEfficiency, 0.8);
  assert.ok(ended.usedWh > 0);
  d.configure({efficiency: 0.95});
  assert.equal(d.snapshot().config.efficiency, 0.95);
  assert.equal(d.snapshot().last.energyEfficiency, 0.8, 'a new setting cannot rewrite prior battery-energy estimates');
  assert.equal(d.snapshot().last.usedWh, ended.usedWh);
  const reloaded = device({storage: d.storage});
  assert.equal(reloaded.snapshot().config.efficiency, 0.95);
  assert.equal(reloaded.snapshot().last.energyEfficiency, 0.8);
  assert.equal(reloaded.snapshot().last.usedWh, ended.usedWh);
  assert.equal(reloaded.onCalls().length, 0, 'reading a persisted session cannot start charging');
});

test('obiettivo già raggiunto, SOC e modalità non validi non accendono la presa', () => {
  const d = device(); d.configure();
  for (const bad of [
    {soc: 60, mode: 'storage'}, {soc: 50, mode: 'storage'}, {soc: -1}, {soc: 101},
    {soc: '30'}, {soc: 30.5}, {soc: null}, {mode: 'missing'},
    {mode: 'custom', customTarget: 96}, {mode: 'custom', customTarget: 20}
  ]) assert.equal(d.start(bad).code, 409, JSON.stringify(bad));
  assert.equal(d.onCalls().length, 0);
});

test('doppio Start e modifiche durante avvio sono respinti prima delle RPC', () => {
  const d = device(); d.configure();
  assert.equal(d.start({}, false).code, 202);
  assert.equal(d.snapshot().state, 'starting');
  assert.equal(d.start({}, false).code, 409);
  assert.equal(d.command({action: 'config', config: d.snapshot().config}).code, 409);
  d.flush();
  assert.equal(d.onCalls().length, 1);
  assert.equal(d.start().code, 409);
});

test('soglia Wh raggiunta: arresto confermato, riepilogo persistito, nessuna riaccensione', () => {
  const d = device(); d.configure(); d.start();
  const budget = d.snapshot().session.budgetWh;
  d.switchData.aenergy.total += budget + 0.1;
  d.tick();
  assert.equal(d.snapshot().state, 'completed');
  assert.equal(d.snapshot().last.stopReason, 'ENERGY_TARGET');
  assert.equal(d.switchData.output, false);
  assert.equal(JSON.parse(d.storage.get('run')).active, false);
  assert.equal(d.switchConfig.auto_off_delay, 60);
  d.advance(120);
  assert.equal(d.onCalls().length, 1);
});

test('cutoff usa Wh misurati anche con potenza variabile, non il tempo trascorso', () => {
  const d = device(); d.configure(); d.start();
  d.advance(60);
  d.setPower(90); d.advance(60);
  const used = d.snapshot().session.usedWh;
  assert.ok(Math.abs(used - 4.5) < 1e-8);
  assert.equal(d.snapshot().state, 'charging');
  assert.equal(d.onCalls().length, 1);
});

test('timeout autonomo funziona senza NTP e senza UI con carico basso ma rilevato', () => {
  const d = device({power: 20}); d.configure(); d.start({soc: 79});
  const deadline = d.snapshot().session.maxSec;
  d.advance(deadline + 2);
  assert.equal(d.switchData.output, false);
  assert.equal(d.snapshot().last.stopReason, 'TIME_LIMIT');
  assert.equal(d.snapshot().state, 'stopped');
});

test('il timer del firmware interrompe anche se il controller non esegue più tick', () => {
  const d = device(); d.configure(); d.start();
  const maxSec = d.snapshot().session.maxSec;
  d.advance(maxSec - 1, {noScript: true});
  assert.equal(d.switchData.output, true);
  d.advance(1, {noScript: true});
  assert.equal(d.switchData.output, false);
  assert.equal(d.onCalls().length, 1);
});

test('calo del contatore rispetto all’ultima lettura viene riconosciuto anche sopra baseline', () => {
  const d = device(); d.configure(); d.start();
  d.switchData.aenergy.total += 50; d.tick();
  d.switchData.aenergy.total -= 10; d.tick();
  assert.equal(d.snapshot().last.stopReason, 'METER_RESET');
  assert.equal(d.snapshot().state, 'fault');
  assert.equal(d.switchData.output, false);
});

test('misura mancante/NaN e protezione nativa attiva interrompono la sessione', () => {
  for (const failure of ['missing', 'nan', 'errors']) {
    const d = device(); d.configure(); d.start();
    if (failure === 'missing') d.switchData.aenergy = null;
    if (failure === 'nan') d.switchData.aenergy.total = NaN;
    if (failure === 'errors') d.switchData.errors = ['overtemp'];
    d.tick();
    assert.equal(d.switchData.output, false, failure);
    assert.equal(d.snapshot().state, 'fault', failure);
    assert.equal(d.snapshot().last.stopReason, failure === 'errors' ? 'DEVICE_ERROR' : 'METER_INVALID');
    assert.equal(d.snapshot().last.etaSec, null);
    assert.equal(d.readRoute('history').body.points.at(-1)[6], null, 'a fault has no predicted completion time');
  }
});

test('contatore fermo con carico rilevato: arresto dopo 180 secondi', () => {
  const d = device(); d.configure(); d.start();
  d.advance(180, {integrate: false});
  assert.equal(d.snapshot().last.stopReason, 'METER_STALLED');
  assert.equal(d.switchData.output, false);
});

test('nessun assorbimento iniziale: arresto dopo 120 secondi', () => {
  const d = device({power: 0}); d.configure(); d.start();
  d.advance(120);
  assert.equal(d.snapshot().last.stopReason, 'NO_LOAD');
  assert.equal(d.switchData.output, false);
});

test('sovrapotenza sostenuta e tempo interno regressivo causano arresto', () => {
  const high = device({power: 500}); high.configure(); high.start(); high.advance(12);
  assert.equal(high.snapshot().last.stopReason, 'HIGH_POWER');
  const clock = device(); clock.configure(); clock.start(); clock.setNow(50); clock.tick();
  assert.equal(clock.snapshot().last.stopReason, 'CLOCK_ERROR');
  assert.equal(clock.switchData.output, false);
});

test('OFF esterno termina una sola volta e non viene seguito da ON', () => {
  const d = device(); d.configure(); d.start(); d.advance(20);
  d.off(); d.tick(); d.advance(20);
  assert.equal(d.snapshot().state, 'stopped');
  assert.equal(d.snapshot().last.stopReason, 'EXTERNAL_OFF');
  assert.equal(d.onCalls().length, 1);
});

test('ON fuori sessione viene annullato', () => {
  const d = device();
  d.switchData.output = true; d.switchData.apower = 180;
  d.tick();
  assert.equal(d.switchData.output, false);
  assert.equal(d.snapshot().state, 'fault');
  assert.equal(d.snapshot().message.includes('fuori sessione'), true);
});

test('errore OFF: resta in arresto, non promette relè spento, poi ritenta', () => {
  const d = device(); d.configure(); d.start();
  d.faults.set('Switch.Set:off', [-1]);
  d.command({action: 'stop'}); d.flush();
  assert.equal(d.snapshot().state, 'stopping');
  assert.equal(d.snapshot().relay, true);
  assert.equal(d.snapshot().last, null);
  assert.equal(d.start().code, 409);
  d.tick();
  assert.equal(d.snapshot().state, 'stopped');
  assert.equal(d.snapshot().relay, false);
});

test('Stop durante RPC ON: attende la conclusione e ribadisce OFF senza false conferme', () => {
  const d = device(); d.configure(); d.start({}, false);
  d.flushOne(); // SetConfig
  d.flushOne(); // GetConfig -> ON ora in coda
  assert.equal(d.pending[0].method, 'Switch.Set');
  assert.equal(d.pending[0].params.on, true);
  d.command({action: 'stop'});
  d.flushOne(1); // OFF prima dell'ON ancora pendente
  assert.equal(d.snapshot().state, 'stopping');
  assert.equal(d.snapshot().relay, false);
  d.flush(); // ON tardivo seguito dall'OFF richiesto dal callback
  assert.equal(d.snapshot().state, 'stopped');
  assert.equal(d.snapshot().relay, false);
  assert.equal(d.onCalls().length, 1);
});

test('Stop mentre configura il timer annulla l’avvio senza mai eseguire ON', () => {
  const d = device(); d.configure(); d.start({}, false);
  d.command({action: 'stop'}); d.flush();
  assert.equal(d.snapshot().state, 'stopped');
  assert.equal(d.onCalls().length, 0);
  assert.equal(d.snapshot().relay, false);
});

test('errore RPC ON e errore configurazione timer impediscono ricarica attiva', () => {
  for (const method of ['Switch.Set:on', 'Switch.SetConfig']) {
    const d = device(); d.configure();
    d.faults.set(method, [-1]); d.start();
    assert.equal(d.snapshot().state, 'fault', method);
    assert.equal(d.snapshot().relay, false, method);
  }
});

test('errore salvataggio prima dell’ON impedisce accensione', () => {
  const d = device(); d.configure(); d.failWrites.add('run');
  d.start();
  assert.equal(d.onCalls().length, 0);
  assert.equal(d.snapshot().relay, false);
  assert.equal(d.snapshot().ready, false);
});

test('blackout: conserva un’interruzione, riparte OFF, non riprende la sessione', () => {
  const before = device(); before.configure(); before.start(); before.advance(20);
  const after = device({storage: before.storage, output: true, now: 1});
  assert.equal(after.snapshot().state, 'idle');
  assert.equal(after.snapshot().relay, false);
  assert.equal(after.snapshot().last.stopReason, 'RESTART');
  assert.equal(after.snapshot().last.usedWh, null);
  assert.equal(after.snapshot().session, null);
  assert.equal(after.onCalls().length, 0);
});

test('full: nessun cutoff al budget Wh stimato e nessuna dichiarazione SOC 100 misurato', () => {
  const d = device(); d.configure(); d.start({soc: 50, mode: 'full'});
  assert.equal(d.snapshot().session.budgetWh, null);
  assert.equal(d.snapshot().session.estimatedSoc, null);
  d.switchData.aenergy.total += 900; d.tick();
  assert.equal(d.snapshot().state, 'charging');
  d.setPower(2); d.advance(1800);
  assert.equal(d.snapshot().state, 'charging');
  assert.equal(d.snapshot().session.estimatedSoc, null);
});

test('full: arresto opzionale per basso assorbimento dopo finestra minima e persistente', () => {
  const d = device(); d.configure({fullEndEnabled: true}); d.start({soc: 50, mode: 'full'});
  d.advance(1800); d.setPower(2); d.advance(1198);
  assert.equal(d.snapshot().state, 'charging');
  d.advance(4);
  assert.equal(d.snapshot().state, 'completed');
  assert.equal(d.snapshot().last.stopReason, 'LOW_POWER');
  assert.equal(d.snapshot().last.estimatedSoc, null);
});

test('full: una pausa breve non conclude e il ritorno del carico azzera l’attesa', () => {
  const d = device(); d.configure({fullEndEnabled: true}); d.start({soc: 50, mode: 'full'});
  d.advance(1800); d.setPower(2); d.advance(600);
  d.setPower(40); d.advance(10); d.setPower(2); d.advance(600);
  assert.equal(d.snapshot().state, 'charging');
  assert.equal(d.onCalls().length, 1);
});

function completedSession(d, soc, energy) {
  assert.equal(d.start({soc}).code, 202);
  d.switchData.aenergy.total += energy;
  d.command({action: 'stop'}); d.flush();
}

test('calibrazione manuale pesata, con controllo duplicati e persistenza', () => {
  const d = device(); d.configure();
  completedSession(d, 30, 310);
  assert.equal(d.command({action: 'calibrate', finalSoc: 60}).code, 202);
  assert.ok(Math.abs(d.snapshot().config.k - 310/30) < 1e-9);
  assert.equal(d.snapshot().calibration.samples, 1);
  assert.equal(d.command({action: 'calibrate', finalSoc: 60}).code, 409);
  completedSession(d, 30, 420);
  assert.equal(d.command({action: 'calibrate', finalSoc: 70}).code, 202);
  assert.ok(Math.abs(d.snapshot().config.k - 730/70) < 1e-9);
  const reboot = device({storage: d.storage, now: 1});
  assert.equal(reboot.snapshot().calibration.samples, 2);
  assert.ok(Math.abs(reboot.snapshot().config.k - 730/70) < 1e-9);
  assert.equal(reboot.snapshot().last.calibrated, true);
});

test('calibrazione rifiuta incrementi piccoli, fuori range, dati fisici cambiati e full', () => {
  const d = device(); d.configure(); completedSession(d, 30, 310);
  for (const finalSoc of [20, 40, 49, 91, '60', null])
    assert.equal(d.command({action: 'calibrate', finalSoc}).code, 409);
  d.configure({capacityAh: 25});
  assert.equal(d.command({action: 'calibrate', finalSoc: 60}).code, 409);
  d.start({soc: 30, mode: 'full'}); d.command({action: 'stop'}); d.flush();
  assert.equal(d.command({action: 'calibrate', finalSoc: 80}).code, 409);
});

test('salvataggio configurazione fallito lascia intatti coefficiente e profilo', () => {
  const d = device(); d.configure(); const before = d.snapshot().config;
  d.failWrites.add('settings');
  const res = d.command({action: 'config', config: {...before, capacityAh: 25}});
  assert.equal(res.code, 409);
  assert.deepEqual(d.snapshot().config, before);
});

test('POST rifiuta origine estranea e token obsoleto; GET non avvia nulla', () => {
  const d = device(); d.configure();
  assert.equal(d.command({action: 'start', soc: 30, mode: 'daily'}, {
    headers: [['Host', '192.168.33.1'], ['Origin', 'https://other.invalid'], ['Content-Type', 'application/json']]
  }).code, 403);
  assert.equal(d.command({action: 'start', soc: 30, mode: 'daily', token: 'old'}).code, 403);
  assert.equal(d.command({}, {method: 'GET'}).code, 200);
  assert.equal(d.onCalls().length, 0);
});

test('riepilogo concluso deve restare immutato se si preme Stop di nuovo', () => {
  const d = device(); d.configure(); completedSession(d, 30, 310);
  const before = d.snapshot().last;
  d.advance(30); d.command({action: 'stop'}); d.flush();
  assert.deepEqual(d.snapshot().last, before);
});

test('un ON estraneo dopo sessione conclusa non deve riscriverne il riepilogo', () => {
  const d = device(); d.configure(); completedSession(d, 30, 310);
  const before = d.snapshot().last;
  d.advance(30); d.switchData.output = true; d.switchData.apower = 180;
  d.switchData.aenergy.total += 1; d.tick();
  assert.equal(d.snapshot().relay, false);
  assert.deepEqual(d.snapshot().last, before);
});

test('ON esterno durante ripristino timer: resta in arresto finché OFF non è riconfermato', () => {
  const d = device(); d.configure(); d.start();
  d.command({action: 'stop'});
  d.flushOne(); // OFF confermato, ripristino timer ancora pendente
  assert.equal(d.pending[0].method, 'Switch.SetConfig');
  const restoreCallback = d.flushOne(0, false);
  d.switchData.output = true; d.switchData.apower = 180;
  restoreCallback();
  assert.equal(d.snapshot().state, 'stopping');
  assert.equal(d.snapshot().relay, true);
  d.flush();
  assert.equal(d.snapshot().state, 'stopped');
  assert.equal(d.snapshot().relay, false);
});

test('carico perso durante una ricarica parziale: arresta dopo due minuti continuativi', () => {
  const d = device(); d.configure(); d.start(); d.advance(60);
  d.setPower(2); d.advance(118);
  assert.equal(d.snapshot().state, 'charging');
  d.advance(4);
  assert.equal(d.snapshot().state, 'stopped');
  assert.equal(d.snapshot().last.stopReason, 'LOAD_LOST');
  assert.equal(d.snapshot().relay, false);
});

test('errore scrittura dello stato inattivo al boot blocca il servizio con relè OFF', () => {
  const d = device({boot: false}); d.failWrites.add('run'); d.flush();
  assert.equal(d.snapshot().state, 'fault');
  assert.equal(d.snapshot().ready, false);
  assert.equal(d.snapshot().relay, false);
  assert.equal(d.onCalls().length, 0);
});

test('ripristino calibrazione: solo inattivo, atomico e persistente, preserva il profilo', () => {
  const d = device(); d.configure({fullMaxHours: 7, endHoldMin: 25});
  completedSession(d, 30, 310);
  assert.equal(d.command({action: 'calibrate', finalSoc: 60}).code, 202);
  assert.equal(d.snapshot().calibration.samples, 1);
  d.start();
  assert.equal(d.command({action: 'resetCalibration'}).code, 409);
  assert.equal(d.snapshot().calibration.samples, 1);
  d.command({action: 'stop'}); d.flush();
  const calibrated = d.snapshot().config;
  d.failWrites.add('settings');
  assert.equal(d.command({action: 'resetCalibration'}).code, 409);
  assert.deepEqual(d.snapshot().config, calibrated);
  assert.equal(d.snapshot().calibration.samples, 1);
  d.failWrites.delete('settings');
  assert.equal(d.command({action: 'resetCalibration'}).code, 202);
  const expected = {...calibrated, k: calibrated.voltage * calibrated.capacityAh / (100 * calibrated.efficiency)};
  assert.deepEqual(d.snapshot().config, expected);
  assert.equal(d.snapshot().calibration.samples, 0);
  assert.equal(d.snapshot().last.calibrated, false);
  const reboot = device({storage: d.storage, now: 1});
  assert.deepEqual(reboot.snapshot().config, expected);
  assert.equal(reboot.snapshot().calibration.samples, 0);
  assert.equal(reboot.snapshot().last.calibrated, false);
});

test('storico: GET è in sola lettura, POST rifiutata, nessuna accensione o scrittura flash', () => {
  const d = device(); d.configure();
  const before = d.snapshot();
  const storage = [...d.storage];
  const rpcCount = d.calls.length;
  const first = d.readRoute('history');
  assert.equal(first.code, 200);
  assert.equal(first.body.ok, true);
  assert.deepEqual(first.body.points, []);
  assert.equal(first.body.sessionId, null);
  assert.equal(d.readRoute('history', {method: 'POST', body: JSON.stringify({action: 'start', soc: 30, mode: 'daily'})}).code, 405);
  for (let i = 0; i < 10; i++) assert.deepEqual(d.readRoute('history'), first);
  assert.deepEqual(d.snapshot(), before);
  assert.deepEqual([...d.storage], storage);
  assert.equal(d.calls.length, rpcCount);
  assert.equal(d.onCalls().length, 0);
});

test('storico: 12 ore senza telefono o NTP, dati limitati e inizio/fine conservati', () => {
  const d = device(); d.configure({fullMaxHours: 12});
  assert.equal(d.start({soc: 30, mode: 'full'}).code, 202);
  const id = d.snapshot().session.id;
  const storage = [...d.storage];
  const deadline = d.getNativeDeadline();
  // No UI/API reads during the charge; only the device's monotonic clock advances.
  d.advance(43190);
  assert.equal(d.switchData.output, true);
  assert.equal(d.getNativeDeadline(), deadline);
  assert.deepEqual([...d.storage], storage, 'periodic samples must not write flash');
  d.advance(20);
  const ended = d.snapshot();
  const history = d.readRoute('history').body;
  assert.equal(ended.last.stopReason, 'TIME_LIMIT');
  assert.equal(history.sessionId, id);
  assert.equal(history.truncated, false);
  assert.equal(history.downsampled, true);
  assert.ok(history.intervalSec > 60);
  assert.ok(history.points.length > 2 && history.points.length <= 121);
  assert.equal(history.points[0][0], 0);
  assert.equal(history.points[0][4], 0);
  const end = history.points.at(-1);
  assert.equal(end[0], ended.last.elapsedSec);
  assert.equal(end[0], 43200);
  assert.ok(Math.abs(end[4] - 2160) < 1e-6);
  assert.ok(Math.abs(end[4] - ended.last.usedWh) < 1e-6);
  for (let i = 0; i < history.points.length; i++) {
    const point = history.points[i];
    assert.equal(point.length, 7);
    assert.ok(point.slice(0, 5).every(value => Number.isFinite(value) && value >= 0));
    assert.equal(point[5], null, 'full charge has no fabricated battery percentage');
    assert.equal(point[6], null, 'full charge has no fabricated completion time');
    if (i) {
      assert.ok(point[0] > history.points[i - 1][0], 'history times must advance');
      assert.ok(point[4] >= history.points[i - 1][4], 'cumulative energy must not decrease');
    }
  }
  assert.equal(d.switchData.output, false);
  assert.equal(d.onCalls().length, 1);
  // A partial session has numerical ETA values: compaction keeps the ETA observed
  // at each retained timestamp, rather than averaging times from different moments.
  const partial = device({power: 60}); partial.configure(); partial.start();
  partial.advance(7140); partial.setPower(180); partial.advance(60);
  const before = partial.readRoute('history').body;
  assert.equal(before.points.length, 121);
  const recordedEta = new Map(before.points.map(point => [point[0], point[6]]));
  assert.ok(new Set(recordedEta.values()).size > 10, 'the test must contain changing historical estimates');
  partial.advance(60);
  const compact = partial.readRoute('history').body;
  assert.equal(compact.downsampled, true);
  assert.ok(compact.points.length <= 121);
  assert.deepEqual(compact.points[0], before.points[0]);
  for (const point of compact.points) if (recordedEta.has(point[0]))
    assert.equal(point[6], recordedEta.get(point[0]), 'retain the ETA recorded at ' + point[0] + ' seconds');
  assert.equal(compact.points.at(-1)[6], partial.snapshot().session.etaSec);
});

test('storico: riletture non alterano la sessione, Stop conserva il grafico, nuovo avvio lo azzera', () => {
  const d = device(); d.configure(); d.start(); d.advance(605);
  const running = d.readRoute('history').body;
  assert.ok(running.points.length > 5);
  assert.equal(d.readRoute('api').body.session.id, running.sessionId);
  assert.deepEqual(d.readRoute('history').body, running, 'reopening the UI must not reset history');
  d.command({action: 'stop'}); d.flush();
  const ended = d.readRoute('history').body;
  assert.equal(ended.points.at(-1)[0], 605, 'final sample must include a stop between regular samples');
  assert.ok(Math.abs(ended.points.at(-1)[4] - 30.25) < 1e-8);
  assert.equal(ended.points.at(-1)[6], null, 'manual stop has no completion estimate');
  assert.deepEqual(ended.points.slice(0, running.points.length), running.points, 'ending cannot rewrite earlier ETA samples');
  d.advance(180);
  assert.deepEqual(d.readRoute('history').body, ended, 'idle ticks cannot alter the completed graph');
  assert.equal(d.start({soc: 90, mode: 'daily'}).code, 409);
  assert.deepEqual(d.readRoute('history').body, ended, 'rejected starts cannot erase the last graph');
  assert.equal(d.start({soc: 40, mode: 'daily'}).code, 202);
  const next = d.readRoute('history').body;
  assert.notEqual(next.sessionId, ended.sessionId);
  assert.equal(next.sessionId, d.snapshot().session.id);
  assert.equal(next.points[0][0], 0);
  assert.equal(next.points[0][4], 0);
  assert.equal(next.points[0][5], 40);
  assert.equal(next.points[0][6], d.snapshot().session.etaSec);
  assert.ok(next.points.length <= 2);
  assert.equal(next.downsampled, false);
  assert.equal(d.onCalls().length, 2);
});

test('tempo stimato segue la potenza, senza cambiare timer nativo o cutoff a Wh', () => {
  const d = device(); d.configure(); d.start();
  const initial = d.snapshot().session;
  assert.equal(initial.etaReason, 'nominal');
  assert.ok(initial.etaSec > 0);
  assert.equal(d.readRoute('history').body.points[0][6], initial.etaSec);
  const deadline = d.getNativeDeadline();
  const configs = d.calls.filter(c => c.method === 'Switch.SetConfig').length;
  d.advance(180);
  const fast = d.snapshot().session;
  assert.equal(fast.etaReason, 'observed');
  assert.ok(fast.etaSec > 0);
  const fastHistory = d.readRoute('history').body.points;
  assert.equal(fastHistory.at(-1)[6], fast.etaSec, 'sample stores the ETA calculated at the same tick');
  d.setPower(90); d.advance(2);
  const firstDrop = d.snapshot().session.etaSec;
  assert.ok(firstDrop > fast.etaSec && firstDrop < fast.etaSec * 1.1, 'ETA updates after two seconds while smoothing a sudden power change');
  d.advance(238);
  const slow = d.snapshot().session;
  assert.equal(slow.etaReason, 'observed');
  assert.ok(slow.etaSec > fast.etaSec * 1.6, 'lower observed power must increase the remaining-time estimate');
  const slowHistory = d.readRoute('history').body.points;
  assert.deepEqual(slowHistory.slice(0, fastHistory.length), fastHistory, 'current power cannot recalculate historical ETA');
  assert.equal(slowHistory.at(-1)[6], slow.etaSec);
  assert.equal(slow.maxSec, initial.maxSec);
  assert.equal(slow.budgetWh, initial.budgetWh);
  assert.equal(d.getNativeDeadline(), deadline);
  assert.equal(d.calls.filter(c => c.method === 'Switch.SetConfig').length, configs);
  assert.equal(d.onCalls().length, 1);
  d.setPower(2); d.advance(2);
  assert.equal(d.snapshot().session.etaReason, 'low_power');
  assert.equal(d.snapshot().session.etaSec, null);
  assert.equal(d.snapshot().state, 'charging');
  assert.equal(d.getNativeDeadline(), deadline);
  d.advance(58);
  assert.equal(d.readRoute('history').body.points.at(-1)[6], null, 'low power is stored as unknown, not as a fabricated duration');
  d.setPower(180);
  d.switchData.aenergy.total += initial.budgetWh;
  d.tick();
  assert.equal(d.snapshot().last.stopReason, 'ENERGY_TARGET');
  assert.equal(d.snapshot().last.etaReason, 'ended');
  assert.equal(d.snapshot().last.etaSec, 0);
  assert.equal(d.readRoute('history').body.points.at(-1)[6], 0, 'the final target sample records zero remaining time');
  assert.equal(d.switchData.output, false);
  assert.equal(d.onCalls().length, 1);
});

test('ricarica completa: ETA e percentuale restano sconosciute anche a basso assorbimento', () => {
  const d = device(); d.configure(); d.start({soc: 30, mode: 'full'});
  d.advance(3600);
  d.setPower(2); d.advance(600);
  const current = d.snapshot();
  assert.equal(current.state, 'charging');
  assert.equal(current.session.etaReason, 'full');
  assert.equal(current.session.etaSec, null);
  assert.equal(current.session.estimatedSoc, null);
  assert.ok(d.readRoute('history').body.points.every(point => point[5] === null && point[6] === null));
  d.command({action: 'stop'}); d.flush();
  assert.equal(d.snapshot().last.etaReason, 'ended');
  assert.equal(d.snapshot().last.etaSec, null);
  assert.equal(d.snapshot().last.estimatedSoc, null);
});

test('riavvio: storico RAM perso dichiaratamente, nessun grafico ricostruito o riavvio di carica', () => {
  const before = device(); before.configure(); before.start(); before.advance(600);
  const prior = before.readRoute('history').body;
  assert.ok(prior.points.length > 5);
  const after = device({storage: before.storage, output: true, now: 1});
  const history = after.readRoute('history').body;
  assert.deepEqual(history.points, []);
  assert.equal(history.sessionId, null);
  assert.equal(history.downsampled, false);
  assert.equal(after.snapshot().last.stopReason, 'RESTART');
  assert.equal(after.snapshot().last.usedWh, null);
  assert.equal(after.snapshot().session, null);
  assert.equal(after.switchData.output, false);
  assert.equal(after.onCalls().length, 0);
});

test('avvio ritardato: intervallo 0–240 minuti interi, omissione compatibile con avvio immediato', () => {
  for (const delayMinutes of [-1, 241, 1.5, '60', null, true]) {
    const d = device(); d.configure();
    const before = [...d.storage], count = d.calls.length;
    assert.equal(d.start({delayMinutes}).code, 409, String(delayMinutes));
    assert.equal(d.snapshot().session, null);
    assert.equal(d.snapshot().state, 'idle');
    assert.equal(d.onCalls().length, 0);
    assert.equal(d.calls.length, count);
    assert.deepEqual([...d.storage], before);
  }
  for (const input of [{}, {delayMinutes: 0}]) {
    const d = device(); d.configure(); d.start(input);
    assert.equal(d.snapshot().state, 'charging');
    assert.equal(d.snapshot().session.delaySec, 0);
    assert.equal(d.snapshot().session.waitRemainingSec, 0);
    assert.equal(d.onCalls().length, 1);
  }
  const max = device(); max.configure();
  assert.equal(max.start({delayMinutes: 240}).code, 202);
  assert.equal(max.snapshot().state, 'waiting');
  assert.equal(max.snapshot().session.delaySec, 14400);
  assert.equal(max.snapshot().session.waitRemainingSec, 14400);
  assert.equal(max.onCalls().length, 0);
});

test('attesa: relè OFF, profilo congelato e comandi di modifica bloccati', () => {
  const d = device(); d.configure();
  const calls = d.calls.length;
  assert.equal(d.start({soc: 50, delayMinutes: 60}).code, 202);
  const waiting = d.snapshot();
  assert.equal(waiting.state, 'waiting');
  assert.equal(waiting.relay, false);
  assert.equal(waiting.session.started, false);
  assert.equal(waiting.session.elapsedSec, 0);
  assert.equal(waiting.session.usedWh, 0);
  assert.equal(waiting.session.estimatedSoc, 50);
  assert.equal(waiting.session.waitRemainingSec, 3600);
  assert.equal(d.calls.length, calls, 'scheduling must not reconfigure a native ON timer');
  assert.equal(d.switchConfig.auto_on, false);
  assert.equal(d.switchConfig.auto_off_delay, 60);
  assert.equal(d.getNativeDeadline(), null);
  assert.equal(JSON.parse(d.storage.get('run')).waiting, true);
  assert.equal(d.start({delayMinutes: 30}).code, 409);
  assert.equal(d.command({action: 'config', config: {...waiting.config, chargerA: 4}}).code, 409);
  assert.equal(d.command({action: 'calibrate', finalSoc: 80}).code, 409);
  assert.equal(d.command({action: 'resetCalibration'}).code, 409);
  assert.deepEqual(d.snapshot().config, waiting.config);
});

test('attesa senza telefono o NTP: scade una sola volta e non scrive campioni su flash', () => {
  const d = device(); d.configure(); d.start({delayMinutes: 60});
  const original = d.snapshot().session, persisted = [...d.storage];
  // No API reads while the local monotonic timer advances.
  d.advance(3598);
  assert.equal(d.switchData.output, false);
  assert.equal(d.onCalls().length, 0);
  assert.deepEqual([...d.storage], persisted, 'countdown ticks must not write flash');
  assert.equal(d.snapshot().state, 'waiting');
  assert.equal(d.snapshot().session.waitRemainingSec, 2);
  assert.equal(d.snapshot().session.usedWh, 0);
  assert.equal(d.snapshot().session.elapsedSec, 0);
  assert.deepEqual(d.readRoute('history').body.points, []);
  d.advance(2);
  const started = d.snapshot().session;
  assert.equal(d.snapshot().state, 'charging');
  assert.equal(started.waitRemainingSec, 0);
  assert.equal(started.started, true);
  assert.equal(started.elapsedSec, 0);
  assert.equal(started.usedWh, 0);
  assert.equal(started.maxSec, original.maxSec);
  assert.equal(started.budgetWh, original.budgetWh);
  assert.equal(d.getNativeDeadline(), d.getNow() + original.maxSec);
  assert.equal(d.onCalls().length, 1);
  assert.equal(d.readRoute('history').body.points[0][0], 0);
  d.advance(60);
  assert.equal(d.snapshot().session.elapsedSec, 60);
  assert.ok(Math.abs(d.snapshot().session.usedWh - 3) < 1e-8);
  assert.equal(d.onCalls().length, 1);
});

test('attesa: baseline Wh acquisita alla partenza, non alla programmazione', () => {
  const d = device(); d.configure(); d.start({delayMinutes: 30});
  d.switchData.aenergy.total += 25;
  d.advance(1800);
  assert.equal(d.snapshot().session.usedWh, 0, 'pre-start meter changes are outside the charging session');
  d.advance(120);
  assert.equal(d.snapshot().session.elapsedSec, 120);
  assert.ok(Math.abs(d.snapshot().session.usedWh - 6) < 1e-8);
});

test('annulla attesa: nessun ON tardivo, nessuna energia o calibrazione inventata', () => {
  const d = device(); d.configure(); d.start({delayMinutes: 60}); d.advance(3598);
  assert.equal(d.command({action: 'stop'}).code, 202); d.flush();
  const ended = d.snapshot();
  assert.equal(ended.state, 'stopped');
  assert.equal(ended.relay, false);
  assert.equal(ended.last.stopReason, 'CANCELLED');
  assert.equal(ended.last.started, false);
  assert.equal(ended.last.waitRemainingSec, 0);
  assert.equal(ended.last.usedWh, 0);
  assert.equal(ended.last.elapsedSec, 0);
  assert.equal(JSON.parse(d.storage.get('run')).active, false);
  assert.equal(d.command({action: 'calibrate', finalSoc: 80}).code, 409);
  d.advance(15000);
  assert.equal(d.onCalls().length, 0);
  assert.equal(d.snapshot().relay, false);
  assert.deepEqual(d.snapshot().last, ended.last);
  assert.deepEqual(d.readRoute('history').body.points, []);
});

test('annulla alla scadenza: SetConfig e GetConfig pendenti non possono accendere', () => {
  for (const completedRpc of [0, 1]) {
    const d = device(); d.configure(); d.start({delayMinutes: 1});
    d.setNow(d.getNow() + 60); d.context.tick();
    assert.equal(d.snapshot().state, 'starting');
    if (completedRpc) d.flushOne();
    assert.equal(d.command({action: 'stop'}).code, 202); d.flush();
    assert.equal(d.snapshot().relay, false);
    assert.equal(d.snapshot().state, 'stopped');
    assert.equal(d.snapshot().last.stopReason, 'CANCELLED');
    assert.equal(d.onCalls().length, 0);
  }
});

test('Stop alla scadenza con ON pendente: la conferma attende OFF e nessuna riaccensione', () => {
  const d = device(); d.configure(); d.start({delayMinutes: 1});
  d.setNow(d.getNow() + 60); d.context.tick();
  d.flushOne(); d.flushOne(); // configuration verified, ON still pending
  assert.equal(d.pending[0].params.on, true);
  d.command({action: 'stop'}); d.flushOne(1); // OFF may complete before the earlier ON
  assert.equal(d.snapshot().state, 'stopping');
  assert.equal(d.snapshot().last, null);
  d.flush();
  assert.equal(d.snapshot().state, 'stopped');
  assert.equal(d.snapshot().relay, false);
  assert.equal(d.onCalls().length, 1);
  const calls = d.onCalls().length;
  d.context.tick(); d.flush();
  assert.equal(d.onCalls().length, calls);
});

test('attesa: errore persistente iniziale rifiuta la programmazione e impedisce ON', () => {
  const d = device(); d.configure(); d.failWrites.add('run');
  assert.equal(d.start({delayMinutes: 1}).code, 409);
  assert.equal(d.snapshot().state, 'fault');
  assert.equal(d.snapshot().ready, false);
  assert.equal(d.snapshot().relay, false);
  d.advance(120);
  assert.equal(d.onCalls().length, 0);
});

test('attesa: errore salvataggio o configurazione alla partenza impedisce ON', () => {
  for (const failure of ['run', 'Switch.SetConfig', 'Switch.GetConfig']) {
    const d = device(); d.configure(); d.start({delayMinutes: 1});
    if (failure === 'run') d.failWrites.add('run'); else d.faults.set(failure, [-1]);
    d.advance(60);
    assert.equal(d.snapshot().state, 'fault', failure);
    assert.equal(d.snapshot().relay, false, failure);
    assert.equal(d.onCalls().length, 0, failure);
  }
});

test('blackout o riavvio durante attesa: programma cancellato e nessuna ripresa automatica', () => {
  const before = device(); before.configure(); before.start({delayMinutes: 60}); before.advance(1800);
  for (const output of [false, true]) {
    const after = device({storage: new Map(before.storage), output, now: 1});
    const ended = after.snapshot();
    assert.equal(ended.state, 'idle');
    assert.equal(ended.relay, false);
    assert.equal(ended.session, null);
    assert.equal(ended.last.stopReason, 'RESTART');
    assert.equal(ended.last.started, false);
    assert.equal(ended.last.waitRemainingSec, 0);
    assert.equal(ended.last.usedWh, 0);
    assert.equal(ended.last.elapsedSec, 0);
    assert.equal(after.command({action: 'calibrate', finalSoc: 80}).code, 409);
    after.advance(15000);
    assert.equal(after.onCalls().length, 0);
    assert.equal(after.switchData.output, false);
  }
});

test('script arrestato durante attesa: nessun timer nativo può avviare il caricabatterie', () => {
  const d = device(); d.configure(); d.start({delayMinutes: 1});
  d.advance(3600, {noScript: true});
  assert.equal(d.switchData.output, false);
  assert.equal(d.switchConfig.auto_on, false);
  assert.equal(d.getNativeDeadline(), null);
  assert.equal(d.onCalls().length, 0);
});

test('anomalie durante attesa annullano il programma: misure, protezioni, orologio e ON estraneo', () => {
  const cases = [
    ['METER_INVALID', d => { d.switchData.aenergy = null; }],
    ['METER_INVALID', d => { d.switchData.apower = NaN; }],
    ['DEVICE_ERROR', d => { d.switchData.errors = ['overtemp']; }],
    ['CLOCK_ERROR', d => { d.setNow(d.getNow() - 1); }],
    ['CLOCK_ERROR', d => { d.setNow(NaN); }],
    ['UNEXPECTED_ON', d => { d.switchData.output = true; d.switchData.apower = 180; }]
  ];
  for (const [reason, corrupt] of cases) {
    const d = device(); d.configure(); d.start({delayMinutes: 1});
    corrupt(d); d.tick();
    assert.equal(d.snapshot().state, 'fault', reason);
    assert.equal(d.snapshot().relay, false, reason);
    assert.equal(d.snapshot().last.stopReason, reason);
    assert.equal(d.snapshot().last.started, false);
    assert.equal(d.snapshot().last.waitRemainingSec, 0);
    assert.equal(d.snapshot().last.usedWh, 0);
    assert.equal(d.onCalls().length, 0);
  }
});

test('ritardo massimo e modalità completa: il limite di carica conta soltanto dopo ON', () => {
  const d = device(); d.configure({fullMaxHours: 1});
  d.start({soc: 50, mode: 'full', delayMinutes: 240});
  d.advance(14400);
  const s = d.snapshot().session;
  assert.equal(d.snapshot().state, 'charging');
  assert.equal(s.elapsedSec, 0);
  assert.equal(s.maxSec, 3600);
  assert.equal(s.estimatedSoc, null);
  assert.equal(s.budgetWh, null);
  assert.equal(d.getNativeDeadline(), d.getNow() + 3600);
  d.advance(3602);
  assert.equal(d.snapshot().last.stopReason, 'TIME_LIMIT');
  assert.equal(d.snapshot().last.elapsedSec, 3600);
  assert.equal(d.snapshot().relay, false);
  assert.equal(d.onCalls().length, 1);
});

module.exports = {device};
