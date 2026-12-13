"""Verify the code archive and any included ZIP without connecting to a plug."""
from pathlib import Path
import hashlib
import json
import zipfile

ROOT=Path(__file__).resolve().parents[1]
EXPECTED='9ac6cd8872ecdbdea1be86f99712977445424a2800401650e3767b262d973f6a'
NAME='Varstrom_Smart_Charge_Cola_Bear_2.0_v1.4.0.zip'

def main():
    raw=(ROOT/'dist/Varstrom_Smart_Charge.js').read_bytes()
    assert len(raw)==56900 and hashlib.sha256(raw).hexdigest()==EXPECTED,'Installed code copy differs'
    sums=(ROOT/'SHA256SUMS.txt').read_text(encoding='utf-8').splitlines()
    members={line.split('  ',1)[1] for line in sums}
    assert len(members)==len(sums) and {'tools/install.py','tests/installer_test.py','RIPRISTINO.md','dist/Varstrom_Smart_Charge.js'}<=members,'Incomplete file list'
    for line in sums:
        digest,name=line.split('  ',1)
        path=(ROOT/name).resolve()
        assert ROOT==path or ROOT in path.parents,'Path outside the archive'
        assert hashlib.sha256(path.read_bytes()).hexdigest()==digest,name
    archive=ROOT/NAME
    if archive.exists():
        expected=(ROOT/(NAME+'.sha256')).read_text(encoding='utf-8').split()[0]
        assert hashlib.sha256(archive.read_bytes()).hexdigest()==expected,'ZIP checksum mismatch'
        with zipfile.ZipFile(archive) as z:
            assert z.testzip() is None
            expected_members={'cola-bear-2.0/'+n for n in members | {'SHA256SUMS.txt'}}
            assert sorted(z.namelist())==sorted(expected_members),'Unexpected ZIP contents'
            assert z.read('cola-bear-2.0/SHA256SUMS.txt')==(ROOT/'SHA256SUMS.txt').read_bytes(),'Outdated checksum list'
            assert z.read('cola-bear-2.0/dist/Varstrom_Smart_Charge.js')==raw
            for line in sums:
                digest,name=line.split('  ',1)
                assert hashlib.sha256(z.read('cola-bear-2.0/'+name)).hexdigest()==digest,name
    profile=json.loads((ROOT/'profile.json').read_text(encoding='utf-8'))
    assert profile['reference_config']['voltage']==48 and profile['reference_config']['capacityAh']==20 and profile['reference_config']['chargerA']==3
    print(json.dumps({'exact_installed_code':True,'script_bytes':len(raw),'script_sha256':EXPECTED,'files_verified':len(sums),'zip_verified':archive.exists(),'network_access':False},indent=2))

if __name__=='__main__':main()
