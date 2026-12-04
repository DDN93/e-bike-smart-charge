"""Add vector callouts around untouched demo screenshots; generate two diagrams."""
import base64
import html
import json

TITLES=['Battery and charger','Choose target and start time','Waiting: check or cancel','Read the charging status','Enter the final reading','Estimate saved']

def build(root):
    folder=root/'docs/screenshots'
    captures=json.loads((folder/'captures.json').read_text(encoding='utf-8'))
    for index,capture in enumerate(captures):
        width=capture['width'];height=capture['height'];name=capture['name']
        encoded=base64.b64encode((folder/(name+'.jpg')).read_bytes()).decode('ascii')
        svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+str(width)+'" height="'+str(height+160)+'" viewBox="0 0 '+str(width)+' '+str(height+160)+'" role="img" aria-label="'+html.escape(TITLES[index],quote=True)+'"><rect width="100%" height="100%" fill="#ffffff"/><rect width="'+str(width)+'" height="100" fill="#174a3b"/><text x="34" y="46" fill="white" font-family="Arial,sans-serif" font-size="29" font-weight="700">'+str(index+1)+' · '+TITLES[index]+'</text><text x="34" y="78" fill="#d5eddb" font-family="Arial,sans-serif" font-size="18">E-bike Smart Charge · Demo screenshot · Example data</text><image x="0" y="100" width="'+str(width)+'" height="'+str(height)+'" href="data:image/jpeg;base64,'+encoded+'"/>'
        for mark in capture['marks']:
            x=max(26,mark['x']);y=mark['y']+100
            svg+='<g aria-label="Callout '+str(mark['number'])+'"><circle cx="'+str(x)+'" cy="'+str(y)+'" r="23" fill="#ffce46" stroke="#ffffff" stroke-width="4"/><text x="'+str(x)+'" y="'+str(y+9)+'" text-anchor="middle" fill="#172e25" font-family="Arial,sans-serif" font-size="27" font-weight="700">'+str(mark['number'])+'</text></g>'
        svg+='<text x="34" y="'+str(height+138)+'" fill="#174a3b" font-family="Arial,sans-serif" font-size="18">Follow the matching numbers in the guide. Use your own battery and charger values.</text></svg>'
        (folder/(name+'.svg')).write_text(svg,encoding='utf-8',newline='')
    for name,title,steps in [
        ('00-install','Before the first charge', [('1','DISCONNECT','Charger unplugged','Relay OFF'),('2','INSTALL','Shelly → Scripts','Paste the built script'),('3','CHECK STARTUP','Run on startup ON','Native Auto ON OFF'),('4','OPEN DASHBOARD','/script/ID/ui','Ready · Plug off')]),
        ('07-direct-wifi','Connect in the garage', [('1','JOIN WI-FI','ShellyPlugMG3-','XXXXXXXXXXXX'),('2','KEEP CONNECTION','No Internet is normal','Stay on this Wi-Fi'),('3','OPEN IN BROWSER','192.168.33.1','/script/ID/ui'),('4','ADD TO HOME','Use your browser menu','Save the local page')])]:
        svg='<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="390" viewBox="0 0 1200 390" role="img" aria-label="'+title+'"><rect width="1200" height="390" rx="18" fill="#f1f5ea"/><text x="30" y="45" font-size="27" font-family="Arial,sans-serif" font-weight="700" fill="#174a3b">'+title+'</text>'
        for i,(number,label,line1,line2) in enumerate(steps):
            x=24+i*296
            svg+='<rect x="'+str(x)+'" y="80" width="270" height="240" rx="12" fill="white" stroke="#b9cbb5"/><circle cx="'+str(x+135)+'" cy="130" r="29" fill="#174a3b"/><text x="'+str(x+135)+'" y="140" text-anchor="middle" font-size="30" font-weight="700" font-family="Arial,sans-serif" fill="white">'+number+'</text><text x="'+str(x+135)+'" y="190" text-anchor="middle" font-size="18" font-weight="700" font-family="Arial,sans-serif" fill="#174a3b">'+html.escape(label)+'</text><text x="'+str(x+135)+'" y="232" text-anchor="middle" font-size="19" font-family="Arial,sans-serif" fill="#253d30">'+html.escape(line1)+'</text><text x="'+str(x+135)+'" y="264" text-anchor="middle" font-size="18" font-family="Arial,sans-serif" fill="#253d30">'+html.escape(line2)+'</text>'
            if i<3:svg+='<path d="M'+str(x+274)+' 203h18m-8-7 8 7-8 7" fill="none" stroke="#174a3b" stroke-width="3"/>'
        svg+='<text x="30" y="362" font-size="17" font-family="Arial,sans-serif" fill="#476354">Illustrated sequence. Replace ID with the number assigned to your script. Read the full manual before installation.</text></svg>'
        (folder/(name+'.svg')).write_text(svg,encoding='utf-8',newline='')
