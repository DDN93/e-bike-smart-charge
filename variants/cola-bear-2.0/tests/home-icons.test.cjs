const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const zlib=require('node:zlib');
const root=path.join(__dirname,'..');
const bundle=fs.readFileSync(path.join(root,'dist/Varstrom_Smart_Charge.js'),'utf8');
function device(){
  const endpoints=new Map(),calls=[];
  const c=vm.createContext({atob:s=>Buffer.from(s,'base64').toString('latin1'),console:{log(){}},
    Script:{id:1,storage:{setItem(){}}},Timer:{set(){}},
    HTTPServer:{registerEndpoint(name,callback,userdata){endpoints.set(name,{callback,userdata});}},
    Shelly:{getDeviceInfo(){return {model:'S3PL-30110EU'};},getComponentStatus(){return {uptime:100};},call(method,params){calls.push({method,params});}}
  });
  vm.runInContext(bundle,c);
  function get(query,method='GET'){
    const handler=endpoints.get('client'),res={send(){this.sent=true;}};
    handler.callback({method,query},res,handler.userdata);
    assert.equal(res.sent,true);return res;
  }
  return {c,endpoints,calls,get};
}
test('icone Apple e Android: PNG locali corretti, dimensioni e risposta contenuta',()=>{
  const d=device();
  for(const size of [180,192]){
    const res=d.get('asset=icon'+size+'-v1');
    const actual=Buffer.from(res.body,'latin1');
    assert.equal(res.code,200);assert.ok(res.headers.some(h=>h[0]==='Content-Type'&&h[1]==='image/png'));
    assert.ok(!res.headers.some(h=>h[0]==='Content-Encoding'));
    assert.deepEqual(actual,fs.readFileSync(path.join(root,'ui/assets/icon-'+size+'.png')));
    assert.equal(actual.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
    assert.equal(actual.readUInt32BE(16),size);assert.equal(actual.readUInt32BE(20),size);
    assert.ok(actual.length<=2504);
  }
});
test('manifest e URL delle icone funzionano sia sul router sia sulla rete del garage',()=>{
  const d=device(),res=d.get('asset=manifest-v1');
  assert.ok(res.headers.some(h=>h[0]==='Content-Type'&&h[1].startsWith('application/manifest+json')));
  const manifest=JSON.parse(res.body);
  assert.equal(manifest.name,'Varstrom Smart Charge');
  for(const origin of ['http://192.0.2.1','http://192.168.33.1']){
    const url=origin+'/script/1/client?asset=manifest-v1';
    assert.equal(new URL(manifest.start_url,url).href,origin+'/script/1/ui');
    assert.equal(new URL(manifest.icons[0].src,url).href,origin+'/script/1/client?asset=icon192-v1');
  }
  const html=zlib.gunzipSync(Buffer.from(d.c.WEB_HTML(),'latin1')).toString('utf8');
  assert.ok(html.includes('rel="apple-touch-icon" sizes="180x180" href="client?asset=icon180-v1"'));
  assert.ok(html.includes('rel="icon" type="image/png" sizes="192x192" href="client?asset=icon192-v1"'));
  assert.ok(html.includes('rel="manifest" href="client?asset=manifest-v1"'));
});
test('cinque endpoint, quattro parti JS conservate e nessun comando ON per servire le icone',()=>{
  const d=device();assert.equal(d.endpoints.size,5);
  for(let i=0;i<4;i++){
    const res=d.get('part='+i);
    assert.deepEqual(zlib.gunzipSync(Buffer.from(res.body,'latin1')),fs.readFileSync(path.join(root,'ui/client'+i+'.js')));
  }
  assert.equal(d.get('asset=icon192-v1','POST').code,405);
  assert.equal(d.get('asset=manifest-v1','POST').code,405);
  assert.ok(!d.calls.some(c=>c.method==='Switch.Set'&&c.params.on===true));
});
