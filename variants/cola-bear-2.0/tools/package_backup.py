"""Create a deterministic code-only ZIP for the Cola Bear archive. No network."""
from pathlib import Path
import hashlib
import zipfile

ROOT=Path(__file__).resolve().parents[1]
NAME='Varstrom_Smart_Charge_Cola_Bear_2.0_v1.4.0.zip'
TOP={'README.md','RIPRISTINO.md','NOTICE.md','LICENSE','LEGGIMI.html','profile.json','provenance.json','verification.json','VARIANTE_GZIP.json','Varstrom_Anteprima_v1.4.0.html'}
FOLDERS={'src':{'.js'},'ui':{'.js','.css','.html','.png','.json','.webmanifest'},'tools':{'.py'},'tests':{'.py','.cjs'},'dist':{'.js','.html','.json'}}

def files():
    out=[]
    for path in ROOT.rglob('*'):
        if not path.is_file():continue
        rel=path.relative_to(ROOT)
        if '__pycache__' in rel.parts:continue
        if rel.as_posix() in TOP or len(rel.parts)>1 and path.suffix in FOLDERS.get(rel.parts[0],set()):out.append(path)
    return sorted(out)

def main():
    selected=files()
    sums=''.join(hashlib.sha256(p.read_bytes()).hexdigest()+'  '+p.relative_to(ROOT).as_posix()+'\n' for p in selected)
    (ROOT/'SHA256SUMS.txt').write_text(sums,encoding='utf-8',newline='')
    archive=ROOT/NAME
    with zipfile.ZipFile(archive,'w',compression=zipfile.ZIP_DEFLATED,compresslevel=9) as z:
        for path in selected+[ROOT/'SHA256SUMS.txt']:
            name='cola-bear-2.0/'+path.relative_to(ROOT).as_posix()
            info=zipfile.ZipInfo(name,date_time=(2026,12,13,0,0,0));info.compress_type=zipfile.ZIP_DEFLATED;info.external_attr=0o100644<<16
            z.writestr(info,path.read_bytes())
    digest=hashlib.sha256(archive.read_bytes()).hexdigest()
    (ROOT/(NAME+'.sha256')).write_text(digest+'  '+NAME+'\n',encoding='utf-8',newline='')
    print(archive)
    print('SHA256:',digest)
    print('Archived files:',len(selected)+1)

if __name__=='__main__':main()
