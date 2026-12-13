"""The download must contain the files promised to a first-time user."""
import importlib.util
import json
from pathlib import Path
import unittest

ROOT=Path(__file__).resolve().parents[1]
SPEC=importlib.util.spec_from_file_location('release_package',ROOT/'tools/package.py')
package=importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(package)

class PackagingTests(unittest.TestCase):
    def test_complete_download_contains_preview_manual_and_installer(self):
        included={key for key, _ in package.download_entries(package.files())}
        required={'README.md','LICENSE','preview.html','VERSION','dist/Ebike_Smart_Charge.js','dist/manifest.json','tools/install.py','docs/manual.html','docs/quick-start.html','docs/screenshots/01-settings.svg','docs/screenshots/06-saved.svg'}
        self.assertTrue(required<=included,required-included)
        self.assertFalse(any(name.startswith(('artifacts/','.git/','.github/','variants/')) or '__pycache__' in name for name in included))

    def test_generic_readme_and_guide_match_the_download(self):
        entries = dict(package.download_entries(package.files()))
        version = entries['VERSION'].decode().strip()
        link = f'/releases/download/v{version}/e-bike-smart-charge-{version}.zip'.encode()
        for page in ('README.md', 'docs/manual.md', 'docs/index.html', 'docs/manual.html'):
            self.assertIn(link, entries[page], page)
        self.assertNotIn(b'repository-only', entries['README.md'])
        self.assertNotIn(b'/variants/', entries['README.md'])

    def test_controller_version_matches_the_script_and_demo(self):
        manifest = json.loads((ROOT / 'dist/manifest.json').read_text(encoding='utf-8'))
        version = manifest['version']
        script = (ROOT / 'dist/Ebike_Smart_Charge.js').read_text(encoding='utf-8')
        self.assertIn(f'E-bike Smart Charge {version} |', script.splitlines()[0])
        self.assertIn(f'var ESC_VERSION = "{version}";', script)
        for page in ('preview.html', 'docs/demo.html'):
            self.assertIn(f"version:'{version}'", (ROOT / page).read_text(encoding='utf-8'))

if __name__=='__main__':unittest.main()
