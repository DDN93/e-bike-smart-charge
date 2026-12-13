#!/usr/bin/env python3
"""Run offline release checks. Does not connect to a plug."""
from pathlib import Path
import ast
import hashlib
import json
import os
import re
import subprocess
import sys

ROOT=Path(__file__).resolve().parents[1]

def run(name,args):
    result=subprocess.run(args,cwd=ROOT,env={**os.environ,'ESC_TEST_BUNDLE':'1'},capture_output=True,text=True,encoding='utf-8',errors='replace')
    combined=result.stdout+result.stderr
    (ROOT/'artifacts').mkdir(exist_ok=True)
    (ROOT/'artifacts'/ (name+'.log')).write_text(combined,encoding='utf-8')
    if result.returncode:
        print(combined);raise SystemExit(result.returncode)
    print(name+': PASS')
    return combined

def main():
    for folder in ('src','ui','tools','tests'):
        for path in (ROOT/folder).rglob('*.py'):ast.parse(path.read_text(encoding='utf-8'),filename=path.name)
    manifest=json.loads((ROOT/'dist/manifest.json').read_text(encoding='utf-8'))
    for name,value in manifest['files'].items():
        raw=(ROOT/name).read_bytes()
        assert len(raw)==value['bytes'] and hashlib.sha256(raw).hexdigest()==value['sha256'],name
    assert manifest['http_endpoints']==5 and manifest['device_models']==['S3PL-30110EU']
    assert all(v['gzip_bytes']<=2504 for v in manifest['resources'].values())
    assert manifest['files']['dist/Ebike_Smart_Charge.js']['bytes']<65535
    run('syntax',['node','--check','dist/Ebike_Smart_Charge.js'])
    controller=run('controller',['node','--test','--test-reporter=tap','tests/controller.test.cjs','tests/home-icons.test.cjs','tests/release.test.cjs'])
    ui=run('ui',['node','tests/ui.test.cjs'])
    installer=run('installer',[sys.executable,'-m','unittest','discover','-s','tests','-p','*_test.py','-v'])
    summary={'version':(ROOT/'VERSION').read_text(encoding='utf-8').strip(),'controller_version':manifest['version'],'controller_icon_release_tests':int(re.search(r'# tests (\d+)',controller)[1]),'ui_assertions':int(re.search(r'PASS (\d+) DOM assertions',ui)[1]),'installer_and_packaging_tests':int(re.search(r'Ran (\d+) tests',installer)[1]),'result':'PASS','hardware_test_of_this_public_binary':False,'files':manifest['files']}
    (ROOT/'docs/validation.json').write_text(json.dumps(summary,indent=2)+'\n',encoding='utf-8',newline='')
    print(json.dumps({k:v for k,v in summary.items() if k!='files'},indent=2))

if __name__=='__main__':main()
