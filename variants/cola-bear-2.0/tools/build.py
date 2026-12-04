#!/usr/bin/env python3
"""Build riproducibile con Python standard; non modifica la logica JS."""
import hashlib
import json
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]


def build():
    assets = {}
    for name,file in (("WEB_HTML","index.html"),("WEB_CSS","style.css"),("WEB_JS","client.js")):
        text = (ROOT/"ui"/file).read_text(encoding="utf-8")
        # Riduzione sicura: nessuna trasformazione semantica del JavaScript.
        if file.endswith(".html"):
            text = re.sub(r">\s+<", "><", text)
        assets[name] = text
    output = "/* Varstrom Smart Charge 1.4.0 — file completo da installare sulla Shelly. */\n"
    for name,text in assets.items():
        output += "var " + name + " = " + json.dumps(text,ensure_ascii=False) + ";\n"
    output += (ROOT/"src"/"controller.js").read_text(encoding="utf-8")
    destination = ROOT/"dist"/"Varstrom_Smart_Charge.js"
    destination.parent.mkdir(exist_ok=True)
    destination.write_text(output,encoding="utf-8")
    page = (ROOT/"ui"/"index.html").read_text(encoding="utf-8")
    css = (ROOT/"ui"/"style.css").read_text(encoding="utf-8")
    js = (ROOT/"ui"/"client.js").read_text(encoding="utf-8")
    demo = (ROOT/"ui"/"demo.js").read_text(encoding="utf-8")
    page = page.replace('<link rel="stylesheet" href="style">',"<style>"+css+"</style>")
    page = page.replace('<script src="client" defer></script>',"<script defer>"+demo+"\n"+js+"</script>")
    # Inline scripts are deferred by placing them after the document contents.
    if '<script src="client"' in page or '<link rel="stylesheet" href="style"' in page:
        raise RuntimeError("Asset markers changed: update build.py before delivery.")
    (ROOT/"Varstrom_Anteprima_v1.4.0.html").write_text(page,encoding="utf-8")
    manifest = {"version":"1.4.0","min_firmware":"1.5.0","device_models":["S3PL-30110EU","S3PL-00112EU"],
        "files":{}}
    for file in (destination,ROOT/"Varstrom_Anteprima_v1.4.0.html"):
        data = file.read_bytes()
        manifest["files"][file.relative_to(ROOT).as_posix()] = {"bytes":len(data),"sha256":hashlib.sha256(data).hexdigest()}
    (ROOT/"dist"/"manifest.json").write_text(json.dumps(manifest,indent=2)+"\n",encoding="utf-8")
    print(json.dumps(manifest,indent=2))


if __name__ == "__main__":
    from build_gzip import build as build_gzip
    build_gzip()
