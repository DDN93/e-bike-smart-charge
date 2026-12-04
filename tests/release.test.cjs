const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.join(__dirname,'..');
test('English public interface has a neutral name and no manufacturer logo dependency',()=>{
  const html=fs.readFileSync(path.join(root,'ui/index.html'),'utf8');
  assert.match(html,/<html lang="en">/);assert.match(html,/<title>E-bike Smart Charge/);
  assert.match(html,/E-BIKE CHARGING/);assert.match(html,/Your next ride starts here/);
  assert.ok(!/<(?:script|link)[^>]+(?:src|href)="https?:/.test(html));
  const manifest=JSON.parse(fs.readFileSync(path.join(root,'ui/app.webmanifest'),'utf8'));
  assert.equal(manifest.name,'E-bike Smart Charge');
});
test('Online demo works without fetch and never calls a real device',()=>{
  const page=fs.readFileSync(path.join(root,'docs/demo.html'),'utf8');
  assert.match(page,/ESC_DEMO/);assert.ok(!/src="client\?/.test(page));
  const context={window:{}};vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(root,'ui/demo.js'),'utf8'),context);
  const demo=context.window.ESC_DEMO;
  assert.equal(demo.request().config.confirmed,false);
  assert.equal(demo.request().relay,false);
  assert.throws(()=>demo.request({action:'start',soc:40,mode:'daily'}),/Settings/);
  demo.request({action:'config',config:{...demo.request().config,confirmed:true}});
  demo.request({action:'start',soc:40,mode:'daily',delayMinutes:30});
  assert.equal(demo.request().state,'waiting');assert.equal(demo.request().relay,false);
  demo.advance();assert.equal(demo.request().session.waitRemainingSec,900);
  demo.request({action:'stop'});demo.advance();demo.advance();
  assert.equal(demo.request().relay,false);assert.equal(demo.request().session.stopReason,'CANCELLED');
});
test('Published site files and manual links exist',()=>{
  for(const name of ['index.html','manual.html','demo.html','quick-start.html']){
    const html=fs.readFileSync(path.join(root,'docs',name),'utf8');
    assert.ok(!/href="[^":]+\.md(?:#[^"]*)?"/.test(html),'online documentation links must open rendered HTML');
    for(const m of html.matchAll(/(?:href|src)="([^"#]+)(?:#[^"]*)?"/g)){
      if(/^(?:https?:|data:)/.test(m[1]))continue;
      assert.ok(fs.existsSync(path.resolve(root,'docs',m[1])),m[1]);
    }
  }
});
