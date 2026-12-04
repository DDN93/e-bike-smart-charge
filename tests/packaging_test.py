"""The download must contain the files promised to a first-time user."""
import importlib.util
from pathlib import Path
import unittest

ROOT=Path(__file__).resolve().parents[1]
SPEC=importlib.util.spec_from_file_location('release_package',ROOT/'tools/package.py')
package=importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(package)

class PackagingTests(unittest.TestCase):
    def test_complete_download_contains_preview_manual_and_installer(self):
        included={p.relative_to(ROOT).as_posix() for p in package.files()}
        required={'README.md','LICENSE','preview.html','VERSION','dist/Ebike_Smart_Charge.js','dist/manifest.json','tools/install.py','docs/manual.html','docs/quick-start.html','docs/screenshots/01-settings.svg','docs/screenshots/06-saved.svg'}
        self.assertTrue(required<=included,required-included)
        self.assertFalse(any(name.startswith(('artifacts/','.git/')) or '__pycache__' in name for name in included))

if __name__=='__main__':unittest.main()
