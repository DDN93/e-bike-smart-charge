#!/usr/bin/env python3
"""Package only explicit public project files. Exclude local state and diagnostics."""
from pathlib import Path
import hashlib
import zipfile

ROOT=Path(__file__).resolve().parents[1]
TOP={'README.md','CHANGELOG.md','LICENSE','VERSION','preview.html','.gitignore','.gitattributes','.mailmap'}
FOLDERS={'src':{'.js'},'ui':{'.js','.css','.html','.svg','.png','.webmanifest'},'tools':{'.py'},'tests':{'.py','.cjs'},'docs':{'.html','.css','.png','.jpg','.svg','.md'},'dist':{'.js'},'.github':{'.yml'}}
EXACT={'dist/manifest.json','docs/validation.json','docs/.nojekyll','docs/screenshots/captures.json'}

def files():
    result=[]
    for path in ROOT.rglob('*'):
        if not path.is_file():continue
        relative=path.relative_to(ROOT)
        if '__pycache__' in relative.parts or '.git' in relative.parts:continue
        key=relative.as_posix()
        if key in TOP or key in EXACT or (len(relative.parts)>1 and path.suffix in FOLDERS.get(relative.parts[0],set())):result.append(path)
    return sorted(result)

def download_entries(selected):
    """Keep the generic ZIP independent of project-only archives and CI jobs."""
    for path in selected:
        key=path.relative_to(ROOT).as_posix()
        if key.startswith('.github/') or key=='.mailmap':
            continue
        data=path.read_bytes()
        if key=='README.md':
            first,marker,tail=data.partition(b'<!-- repository-only -->')
            if marker:
                _,close,last=tail.partition(b'<!-- /repository-only -->')
                if not close:
                    raise ValueError('Unclosed repository-only section in README.md')
                data=first+last.lstrip(b'\r\n')
        yield key,data

def checksums(entries):
    return ''.join(hashlib.sha256(data).hexdigest()+'  '+name+'\n' for name,data in entries)

def main():
    version=(ROOT/'VERSION').read_text(encoding='utf-8').strip()
    selected=files()
    repo_sums=checksums((p.relative_to(ROOT).as_posix(),p.read_bytes()) for p in selected)
    (ROOT/'SHA256SUMS.txt').write_bytes(repo_sums.encode('utf-8'))
    entries=list(download_entries(selected))
    sums=checksums(entries)
    entries.append(('SHA256SUMS.txt',sums.encode('utf-8')))
    folder=ROOT/'artifacts';folder.mkdir(exist_ok=True)
    archive=folder/('e-bike-smart-charge-'+version+'.zip')
    with zipfile.ZipFile(archive,'w',compression=zipfile.ZIP_DEFLATED,compresslevel=9) as z:
        for key,data in entries:
            name='e-bike-smart-charge/'+key
            info=zipfile.ZipInfo(name,date_time=(2026,1,1,0,0,0));info.compress_type=zipfile.ZIP_DEFLATED;info.external_attr=0o100644<<16
            z.writestr(info,data)
    with zipfile.ZipFile(archive) as z:
        assert z.testzip() is None
        for line in sums.splitlines():
            digest,name=line.split('  ',1)
            assert hashlib.sha256(z.read('e-bike-smart-charge/'+name)).hexdigest()==digest,name
    print(archive)
    print('SHA256:',hashlib.sha256(archive.read_bytes()).hexdigest())
    print('Public files:',len(entries))

if __name__=='__main__':main()
