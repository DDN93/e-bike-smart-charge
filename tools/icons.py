"""Original battery icon. Generate small indexed PNGs using the standard library."""
from pathlib import Path
import struct
import zlib

SVG='''<svg xmlns="http://www.w3.org/2000/svg" width="192" height="192" viewBox="0 0 192 192"><rect width="192" height="192" rx="36" fill="#174a3b"/><rect x="38" y="60" width="108" height="74" rx="10" fill="none" stroke="white" stroke-width="8"/><rect x="150" y="83" width="10" height="28" rx="3" fill="white"/><path d="M99 70 76 103h20l-8 22 31-37h-21z" fill="white"/></svg>'''

def rounded(x,y,x0,y0,x1,y1,r):
    if not (x0<=x<=x1 and y0<=y<=y1):return False
    cx=min(max(x,x0+r),x1-r);cy=min(max(y,y0+r),y1-r)
    return (x-cx)**2+(y-cy)**2<=r*r

def polygon(x,y):
    points=[(99,70),(76,103),(96,103),(88,125),(119,88),(98,88)]
    inside=False
    for (x1,y1),(x2,y2) in zip(points,points[1:]+points[:1]):
        if (y1>y)!=(y2>y) and x<(x2-x1)*(y-y1)/(y2-y1)+x1:inside=not inside
    return inside

def sample(x,y):
    if not rounded(x,y,0,0,192,192,36):return 4 # White corner, no transparent dependency.
    if rounded(x,y,34,56,150,138,14) and not rounded(x,y,42,64,142,130,6):return 4
    if rounded(x,y,150,83,160,111,3) or polygon(x,y):return 4
    return 0

def chunk(name,data):
    return struct.pack('>I',len(data))+name+data+struct.pack('>I',zlib.crc32(name+data)&0xffffffff)

def build(root):
    folder=root/'ui/assets';folder.mkdir(parents=True,exist_ok=True)
    (folder/'icon.svg').write_text(SVG,encoding='utf-8',newline='')
    base=(23,74,59)
    palette=bytes(round(c+(255-c)*i/4) for i in range(5) for c in base)
    for size in (180,192):
        raw=bytearray()
        for y in range(size):
            raw.append(0)
            for x in range(size):
                raw.append(sum(sample((x+dx)*192/size,(y+dy)*192/size) for dx,dy in ((.25,.25),(.75,.25),(.25,.75),(.75,.75)))//4)
        png=b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',size,size,8,3,0,0,0))+chunk(b'PLTE',palette)+chunk(b'IDAT',zlib.compress(raw,9))+chunk(b'IEND',b'')
        if len(png)>2504:raise RuntimeError('Icon exceeds the verified response budget')
        (folder/('icon-'+str(size)+'.png')).write_bytes(png)
