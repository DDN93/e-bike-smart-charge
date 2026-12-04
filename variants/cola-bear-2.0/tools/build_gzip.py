"""Ricostruisce la variante 1.4.0 con risorse gzip caricate su richiesta."""
from pathlib import Path
import base64
import gzip
import hashlib
import json

ROOT=Path(__file__).resolve().parents[1]
def build():
    html=(ROOT/'ui/index.html').read_text(encoding='utf-8')
    css=(ROOT/'ui/style.css').read_text(encoding='utf-8')
    parts=[(ROOT/('ui/client'+str(i)+'.js')).read_text(encoding='utf-8') for i in range(4)]
    output='/* Varstrom Smart Charge 1.4.0 - risorse UI gzip suddivise; algoritmi invariati. */\n'
    resources={}
    for name,text in [('WEB_HTML',html),('WEB_CSS',css)]+[('WEB_JS'+str(i),part) for i,part in enumerate(parts)]:
        raw=text.encode('utf-8')
        compressed=gzip.compress(raw,compresslevel=9,mtime=0)
        resources[name]={'bytes':len(raw),'gzip_bytes':len(compressed),'sha256':hashlib.sha256(raw).hexdigest()}
        encoded=base64.b64encode(compressed).decode('ascii')
        chunks=[encoded[i:i+1024] for i in range(0,len(encoded),1024)]
        output+='function '+name+'(){var d=atob("'+chunks[0]+'");'
        output+=''.join('d+=atob("'+chunk+'");' for chunk in chunks[1:])+'return d;}\n'
    icon_files=[('WEB_ICON180','ui/assets/icon-180.png'),('WEB_ICON192','ui/assets/icon-192.png'),('WEB_MANIFEST','ui/app.webmanifest')]
    for name,file in icon_files:
        raw=(ROOT/file).read_bytes()
        if name != 'WEB_MANIFEST' and len(raw)>2504:
            raise RuntimeError('Icona troppo grande per il limite di risposta verificato sulla presa: '+file)
        encoded=base64.b64encode(raw).decode('ascii')
        chunks=[encoded[i:i+1024] for i in range(0,len(encoded),1024)]
        output+='function '+name+'(){var d=atob("'+chunks[0]+'");'
        output+=''.join('d+=atob("'+chunk+'");' for chunk in chunks[1:])+'return d;}\n'
    output+='function WEB_JS(q){if(q==="part=1")return WEB_JS1();if(q==="part=2")return WEB_JS2();if(q==="part=3")return WEB_JS3();return WEB_JS0();}\n'
    output+=(ROOT/'src/controller.js').read_text(encoding='utf-8')
    if len(output.encode('utf-8'))>=65535:
        raise RuntimeError('Il bundle supera il limite della presa')
    destination=ROOT/'dist/Varstrom_Smart_Charge.js'
    destination.write_bytes(output.encode('utf-8'))
    (ROOT/'dist/ui.html').write_bytes(html.encode('utf-8'))
    (ROOT/'ui/client.js').write_bytes('\n'.join(parts).encode('utf-8'))
    tags=''.join('<script src="client?part='+str(i)+'" defer></script>' for i in range(4))
    demo=html.replace('<link rel="stylesheet" href="style">','<style>'+css+'</style>')
    demo=demo.replace(tags,'<script>'+(ROOT/'ui/demo.js').read_text(encoding='utf-8')+'</script>'+''.join('<script>'+part+'</script>' for part in parts))
    for size in [180,192]:
        embedded='data:image/png;base64,'+base64.b64encode((ROOT/('ui/assets/icon-'+str(size)+'.png')).read_bytes()).decode('ascii')
        demo=demo.replace('client?asset=icon'+str(size)+'-v1',embedded)
    demo=demo.replace('<link rel="manifest" href="client?asset=manifest-v1">','')
    preview=ROOT/'Varstrom_Anteprima_v1.4.0.html'
    preview.write_bytes(demo.encode('utf-8'))
    manifest={'version':'1.4.0','variant':'gzip in quattro parti','min_firmware':'1.5.0','device_models':['S3PL-30110EU','S3PL-00112EU'],'files':{}}
    for file in [destination,preview]+[ROOT/file for _,file in icon_files]:
        data=file.read_bytes(); manifest['files'][file.relative_to(ROOT).as_posix()]={'bytes':len(data),'sha256':hashlib.sha256(data).hexdigest()}
    (ROOT/'dist/manifest.json').write_text(json.dumps(manifest,indent=2)+'\n',encoding='utf-8',newline='')
    proof_path=ROOT/'VARIANTE_GZIP.json'
    if proof_path.exists():
        proof=json.loads(proof_path.read_text(encoding='utf-8'))
        proof['bundle_bytes']=len(output.encode('utf-8'))
        proof['sha256_bundle']=hashlib.sha256(output.encode('utf-8')).hexdigest()
        proof['resources']=resources
        proof['sole_modifiche_controller']='Risorse UI gzip generate su richiesta in serveAsset; sendStatic e serveClient aggiunti per icone e manifest locali, serviti tramite lo stesso endpoint client. Registrazione client aggiornata. Algoritmi, controlli di ricarica e persistenza invariati.'
        proof['home_icons']={'source':'https://varstrom.com/','apple_touch_icon':180,'android_icon':192,'offline':True,'additional_http_endpoints':0}
        proof_path.write_text(json.dumps(proof,indent=2),encoding='utf-8',newline='')
    print(json.dumps(manifest,indent=2))
if __name__=='__main__': build()
