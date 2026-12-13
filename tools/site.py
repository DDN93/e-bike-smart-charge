"""Render the deliberately small Markdown subset used by the user manual."""
from pathlib import Path
import html
import re
from illustrate import build as build_illustrations

ROOT=Path(__file__).resolve().parents[1]
CSS='''*{box-sizing:border-box}body{margin:0;background:#f4f6ef;color:#16382d;font:17px/1.65 system-ui,-apple-system,Segoe UI,sans-serif}a{color:#176847;text-underline-offset:3px}header{border-bottom:1px solid #d5dfd3;background:#fff}header nav,main,footer{max-width:1000px;margin:auto;padding:24px}nav{display:flex;align-items:center;gap:24px;flex-wrap:wrap}nav strong{margin-right:auto}nav a{text-decoration:none}h1,h2,h3{line-height:1.16;letter-spacing:-.03em}h1{font-size:clamp(38px,6vw,66px);max-width:850px;margin:32px 0 24px}h2{font-size:29px;margin-top:54px}p,li{max-width:78ch}pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#153e30;color:#f5fff7;padding:22px;border-radius:14px;font-size:14px}code{font-size:.9em}table{width:100%;border-collapse:collapse;display:block;overflow-x:auto;background:white;font-size:15px}td,th{text-align:left;padding:13px;border-bottom:1px solid #d8e1d4;min-width:120px;vertical-align:top}th{background:#e8eee1}footer{margin-top:60px;border-top:1px solid #d5dfd3;font-size:14px}.eyebrow{text-transform:uppercase;letter-spacing:.13em;font-weight:650;font-size:13px}.hero{padding:40px 0}.hero p{font-size:21px;max-width:640px}.button{display:inline-block;background:#174a3b;color:white;padding:13px 22px;border-radius:9px;text-decoration:none;font-weight:650;margin:10px 12px 10px 0}.button.alt{background:#e4eadc;color:#174a3b}.cards{display:grid;grid-template-columns:repeat(3,1fr);gap:18px;margin:36px 0}.card{background:white;border:1px solid #dae1d3;border-radius:16px;padding:24px}.card h2{font-size:21px;margin:0 0 12px}.card p{font-size:16px;margin:0}.tag{display:inline-block;font-size:13px;padding:5px 12px;background:#e5eecf;border-radius:30px}.brand{display:flex;align-items:center;gap:12px}.brand img{width:36px;height:36px;border-radius:9px}.note{border-left:4px solid #80994c;padding:14px 20px;background:#eaf0dc}.toc a{display:block;font-size:15px;margin:8px 0}@media(max-width:650px){main,header nav,footer{padding:20px}.cards{grid-template-columns:1fr}nav{gap:15px}h1{font-size:42px}.hero{padding-top:20px}}'''

def inline(text):
    out=[]
    for token in re.split(r'(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\))',text):
        if token.startswith('`') and token.endswith('`'):out.append('<code>'+html.escape(token[1:-1])+'</code>')
        elif token.startswith('**') and token.endswith('**'):out.append('<strong>'+html.escape(token[2:-2])+'</strong>')
        elif (m:=re.fullmatch(r'\[([^\]]+)\]\(([^)]+)\)',token)):
            url=m[2]
            if re.fullmatch(r'[\w./-]+\.md(?:#[\w-]+)?',url):url=url.replace('.md','.html',1)
            if not (url.startswith(('https://','http://','#')) or re.fullmatch(r'[\w./-]+(?:#[\w-]+)?',url)):raise ValueError('Unsupported link')
            out.append('<a href="'+html.escape(url,quote=True)+'">'+html.escape(m[1])+'</a>')
        else:out.append(html.escape(token))
    return ''.join(out)

def render(text):
    lines=text.splitlines();out=[];i=0
    while i<len(lines):
        line=lines[i]
        if not line.strip():i+=1;continue
        if (image:=re.fullmatch(r'!\[([^\]]*)\]\(([\w./-]+)\)',line)):
            alt=html.escape(image[1]);src=html.escape(image[2],quote=True)
            out.append('<figure class="guide-shot"><a href="'+src+'"><img src="'+src+'" alt="'+alt+'" loading="lazy"></a><figcaption>'+alt+' · Tap the image to enlarge.</figcaption></figure>');i+=1;continue
        if line.startswith('```'):
            block=[];i+=1
            while i<len(lines) and not lines[i].startswith('```'):block.append(lines[i]);i+=1
            out.append('<pre><code>'+html.escape('\n'.join(block))+'</code></pre>');i+=1;continue
        if line.startswith('#'):
            m=re.match(r'(#{1,3}) (.*)',line);level=len(m[1]);title=m[2]
            ident=re.sub(r'[^a-z0-9]+','-',title.lower()).strip('-')
            out.append('<h'+str(level)+' id="'+ident+'">'+inline(title)+'</h'+str(level)+'>');i+=1;continue
        if line.startswith('|'):
            rows=[]
            while i<len(lines) and lines[i].startswith('|'):rows.append([c.strip() for c in lines[i].strip('|').split('|')]);i+=1
            out.append('<table><thead><tr>'+''.join('<th>'+inline(c)+'</th>' for c in rows[0])+'</tr></thead><tbody>')
            for row in rows[2:]:out.append('<tr>'+''.join('<td>'+inline(c)+'</td>' for c in row)+'</tr>')
            out.append('</tbody></table>');continue
        if re.match(r'(- |\d+\. )',line):
            ordered=not line.startswith('- ');tag='ol' if ordered else 'ul';out.append('<'+tag+'>')
            while i<len(lines) and re.match(r'(- |\d+\. )',lines[i]):out.append('<li>'+inline(re.sub(r'^(- |\d+\. )','',lines[i]))+'</li>');i+=1
            out.append('</'+tag+'>');continue
        block=[]
        while i<len(lines) and lines[i].strip():block.append(lines[i]);i+=1
        out.append('<p>'+inline(' '.join(block))+'</p>')
    return '\n'.join(out)

def page(title,body):
    return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="description" content="Local e-bike charging targets for Shelly Plug M Gen3 EU. English manual and simulated demo."><title>'+html.escape(title)+'</title><link rel="icon" href="icon.png"><link rel="stylesheet" href="site.css"></head><body><header><nav><strong class="brand"><img src="icon.png" alt="">E-bike Smart Charge</strong><a href="index.html">Overview</a><a href="quick-start.html">Picture guide</a><a href="manual.html">Manual</a><a href="demo.html">Try the demo</a></nav></header><main>'+body+'</main><footer>Independent community project · MIT license · The online demo uses simulated data.</footer></body></html>'

def build():
    docs=ROOT/'docs'
    build_illustrations(ROOT)
    guide_css='.guide-shot{margin:28px 0 42px}.guide-shot img{display:block;width:100%;height:auto;border-radius:12px;border:1px solid #bccdb9}.guide-shot figcaption{font-size:14px;color:#476354;margin-top:8px}h2{scroll-margin-top:24px}@media print{header,footer{display:none}.guide-shot{break-inside:avoid}h2{break-before:page}body{background:white;color:black}}'
    (docs/'site.css').write_text(CSS+guide_css,encoding='utf-8',newline='')
    (docs/'icon.png').write_bytes((ROOT/'ui/assets/icon-192.png').read_bytes())
    (docs/'manual.html').write_text(page('User manual · E-bike Smart Charge',render((docs/'manual.md').read_text(encoding='utf-8'))),encoding='utf-8',newline='')
    (docs/'quick-start.html').write_text(page('Picture guide · E-bike Smart Charge',render((docs/'quick-start.md').read_text(encoding='utf-8'))),encoding='utf-8',newline='')
    release=(ROOT/'VERSION').read_text(encoding='utf-8').strip()
    body=f'''<section class="hero"><p class="eyebrow">A local tool for your next ride</p><span class="tag">{release} · Public release candidate</span><h1>Your battery.<br>Your charging target.</h1><p>Choose when charging starts and where it stops. E-bike Smart Charge runs on your Shelly plug, even when your phone and Internet are out of reach.</p><a class="button" href="demo.html">Try the interactive demo</a><a class="button alt" href="quick-start.html">Follow the picture guide</a><a class="button alt" href="https://github.com/DDN93/e-bike-smart-charge/releases/download/v{release}/e-bike-smart-charge-{release}.zip">Download {release} ZIP</a></section><div class="cards"><section class="card"><h2>Choose your target</h2><p>Storage, daily use, longer range or a custom percentage. Measured AC energy guides partial-charge estimates.</p></section><section class="card"><h2>Start when it suits you</h2><p>Charge now or schedule a delay of up to four hours. The plug keeps time without the browser.</p></section><section class="card"><h2>Keep it local</h2><p>Use your home Wi-Fi or connect directly to the plug. No cloud account is required for charging.</p></section></div><section><h2>Already using the dashboard?</h2><p>The {release} package improves the installer on your computer. Your controller and the demo still show 1.0.0-rc.2. You can keep using your plug without reinstalling anything.</p><a href="manual.html#if-installation-stops-with-an-error">Help with an interrupted installation</a></section><section><h2>Made for one supported plug</h2><p>This release accepts <strong>Shelly Plug M Gen3 EU · S3PL-30110EU</strong>, with official stable firmware 2.2.0 or later, scripting available and Matter disabled. Review existing integrations before changing their settings.</p><p class="note">The public English build is a release candidate. Percentages are estimates, not BMS readings. The charger regulates the battery; this project switches its AC supply.</p></section><section><h2>From download to first charge</h2><ol><li>Download the release ZIP, disconnect the charger and check that the relay is off.</li><li>Run the local installer or paste the built script into the Shelly interface.</li><li>Enter and confirm your own battery and charger label values.</li><li>Check Ready, Plug off and automatic service startup before the first observed charge.</li></ol><a class="button alt" href="manual.html#2-install-on-a-new-plug">Follow installation instructions</a></section><section><h2>Explore before installing</h2><p>The English demo behaves like the local dashboard and can advance time in 15-minute steps. It uses simulated measurements and cannot connect to or switch a real plug.</p><a class="button" href="demo.html">Open the simulated dashboard</a></section>'''
    (docs/'index.html').write_text(page('E-bike Smart Charge · Local charging for Shelly',body),encoding='utf-8',newline='')
    (docs/'.nojekyll').write_text('',encoding='utf-8')

if __name__=='__main__':build()
