#!/usr/bin/env python3
"""Build the complete Shelly script and an offline demo. No dependencies or network."""
from pathlib import Path
import base64
import gzip
import hashlib
import json
import re
from icons import build as build_icons

ROOT=Path(__file__).resolve().parents[1]

def getter(name,raw):
    encoded=base64.b64encode(raw).decode('ascii')
    chunks=[encoded[i:i+1024] for i in range(0,len(encoded),1024)]
    return 'function '+name+'(){var d=atob("'+chunks[0]+'");'+''.join('d+=atob("'+c+'");' for c in chunks[1:])+'return d;}\n'

def build():
    build_icons(ROOT)
    # Installer-only releases must leave the script and its dashboard unchanged.
    controller=(ROOT/'src/controller.js').read_text(encoding='utf-8')
    version_match=re.search(r'^var ESC_VERSION = "([^"]+)";$',controller,re.MULTILINE)
    if not version_match:raise RuntimeError('Missing ESC_VERSION in the controller')
    version=version_match[1]
    html=(ROOT/'ui/index.html').read_text(encoding='utf-8')
    css=(ROOT/'ui/style.css').read_text(encoding='utf-8')
    parts=[(ROOT/('ui/client'+str(i)+'.js')).read_text(encoding='utf-8') for i in range(4)]
    output='/* E-bike Smart Charge '+version+' | Local charging controller | MIT */\n'
    resources={}
    for name,value in [('WEB_HTML',html),('WEB_CSS',css)]+[('WEB_JS'+str(i),part) for i,part in enumerate(parts)]:
        raw=value.encode('utf-8');compressed=gzip.compress(raw,compresslevel=9,mtime=0)
        if len(compressed)>2504:raise RuntimeError(name+' exceeds the verified HTTP response budget')
        output+=getter(name,compressed)
        resources[name]={'bytes':len(raw),'gzip_bytes':len(compressed),'sha256':hashlib.sha256(raw).hexdigest()}
    for name,path in [('WEB_ICON180','ui/assets/icon-180.png'),('WEB_ICON192','ui/assets/icon-192.png'),('WEB_MANIFEST','ui/app.webmanifest')]:
        output+=getter(name,(ROOT/path).read_bytes())
    output+='function WEB_JS(q){if(q==="part=1")return WEB_JS1();if(q==="part=2")return WEB_JS2();if(q==="part=3")return WEB_JS3();return WEB_JS0();}\n'
    output+=controller
    if len(output.encode('utf-8'))>=65535:raise RuntimeError('Script exceeds the device upload limit')
    (ROOT/'dist').mkdir(exist_ok=True)
    (ROOT/'dist/Ebike_Smart_Charge.js').write_bytes(output.encode('utf-8'))
    (ROOT/'ui/client.js').write_bytes('\n'.join(parts).encode('utf-8'))
    tags=''.join('<script src="client?part='+str(i)+'" defer></script>' for i in range(4))
    demo=html.replace('<link rel="stylesheet" href="style">','<style>'+css+'</style>')
    demo=demo.replace(tags,'<script>'+(ROOT/'ui/demo.js').read_text(encoding='utf-8')+'</script>'+''.join('<script>'+p+'</script>' for p in parts))
    demo=demo.replace('<link rel="manifest" href="client?asset=manifest-v1">','')
    for size in (180,192):
        demo=demo.replace('client?asset=icon'+str(size)+'-v1','data:image/png;base64,'+base64.b64encode((ROOT/('ui/assets/icon-'+str(size)+'.png')).read_bytes()).decode('ascii'))
    if tags in demo or 'src="client?' in demo:raise RuntimeError('Demo still references device assets')
    (ROOT/'preview.html').write_bytes(demo.encode('utf-8'))
    (ROOT/'docs').mkdir(exist_ok=True)
    (ROOT/'docs/demo.html').write_bytes(demo.encode('utf-8'))
    manifest={'name':'E-bike Smart Charge','version':version,'min_firmware':'2.2.0','device_models':['S3PL-30110EU'],'http_endpoints':5,'resources':resources,'files':{}}
    for file in ['dist/Ebike_Smart_Charge.js','preview.html','ui/assets/icon-180.png','ui/assets/icon-192.png','ui/app.webmanifest']:
        raw=(ROOT/file).read_bytes();manifest['files'][file]={'bytes':len(raw),'sha256':hashlib.sha256(raw).hexdigest()}
    (ROOT/'dist/manifest.json').write_text(json.dumps(manifest,indent=2)+'\n',encoding='utf-8',newline='')
    print(json.dumps(manifest,indent=2))

if __name__=='__main__':build()
