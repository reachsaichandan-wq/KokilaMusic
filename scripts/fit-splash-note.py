import numpy as np, math, random, json, sys
from PIL import Image, ImageDraw
S = 256; K = S/1024
target = np.asarray(Image.open(sys.argv[1]).convert('L').resize((S,S), Image.BILINEAR)) > 127

def rounded_poly(pts, radii, seg=10):
    out = []; n = len(pts)
    for i in range(n):
        p0, p1, p2 = np.array(pts[i-1]), np.array(pts[i]), np.array(pts[(i+1)%n]); r = radii[i]
        if r <= 0: out.append(tuple(p1)); continue
        a = p0-p1; b = p2-p1; la=np.linalg.norm(a); lb=np.linalg.norm(b); a/=la; b/=lb
        ang = math.acos(max(-1,min(1,float(a@b))))
        t = r/math.tan(ang/2); t = min(t, la*0.49, lb*0.49); r = t*math.tan(ang/2)
        s, e = p1+a*t, p1+b*t
        bis = a+b; bis/=np.linalg.norm(bis); c = p1+bis*(r/math.sin(ang/2))
        a0 = math.atan2(*(s-c)[::-1]); a1 = math.atan2(*(e-c)[::-1])
        d = a1-a0
        while d > math.pi: d -= 2*math.pi
        while d < -math.pi: d += 2*math.pi
        for k in range(seg+1):
            th = a0 + d*k/seg; out.append((c[0]+r*math.cos(th), c[1]+r*math.sin(th)))
    return out

def ellipse(cx,cy,rx,ry,ang,n=72):
    ca,sa=math.cos(math.radians(ang)),math.sin(math.radians(ang))
    return [(cx+rx*math.cos(t)*ca-ry*math.sin(t)*sa, cy+rx*math.cos(t)*sa+ry*math.sin(t)*ca) for t in (2*math.pi*k/n for k in range(n))]

def shapes(p):
    top = lambda x: p['ta'] + p['tb']*(x-500)
    bot = lambda x: p['ba'] + p['bb']*(x-500)
    L0,L1,R0,R1 = p['L0'],p['L0']+p['sw'],p['R1']-p['sw'],p['R1']
    pts = [(L0,p['hLy']),(L0,top(L0)),(R1,top(R1)),(R1,p['hRy']),(R0,p['hRy']),(R0,bot(R0)),(L1,bot(L1)),(L1,p['hLy'])]
    rad = [0,p['rTL'],p['rTR'],0,0,p['rin'],p['rin'],0]
    body = rounded_poly(pts, rad)
    hl = ellipse(p['hLx'],p['hLy'],p['hLrx'],p['hLry'],p['hLa'])
    hr = ellipse(p['hRx'],p['hRy'],p['hRrx'],p['hRry'],p['hLa'] if p.get('same') else p['hRa'])
    return body, hl, hr

def render(p, S=S):
    im = Image.new('L',(S,S),0); d = ImageDraw.Draw(im); k = S/1024
    for poly in shapes(p): d.polygon([(x*k,y*k) for x,y in poly], fill=255)
    return np.asarray(im) > 127

def score(p):
    r = render(p); i = (r&target).sum(); u = (r|target).sum(); return i/u

p = dict(L0=370, sw=43, R1=772, ta=270, tb=-0.245, ba=425, bb=-0.23, rTL=90, rTR=40, rin=14,
         hLx=302, hLy=720, hLrx=108, hLry=96, hLa=-22, hRx=658, hRy=655, hRrx=114, hRry=98, hRa=-22)
best = score(p); steps = {k:(abs(v)*0.03+1 if abs(v)>1 else 0.01) for k,v in p.items()}
random.seed(1)
for it in range(6000):
    q = dict(p); for_k = random.sample(list(p), random.choice([1,1,2,3]))
    scale = 1.0 if it < 3000 else 0.4
    for k in for_k: q[k] += random.gauss(0, steps[k]*scale)
    q['rTL']=max(0,q['rTL']); q['rTR']=max(0,q['rTR']); q['rin']=max(0,q['rin'])
    s = score(q)
    if s > best: best, p = s, q
print('IoU', round(best,4))
json.dump(p, open(sys.argv[2],'w'), indent=1)
# overlay preview at 512
S2=512; r = render(p, S2); t = np.asarray(Image.open(sys.argv[1]).convert('L').resize((S2,S2))) > 127
rgb = np.zeros((S2,S2,3),'uint8'); rgb[t&r]=(255,255,255); rgb[t&~r]=(255,60,60); rgb[r&~t]=(60,160,255)
Image.fromarray(rgb).save(sys.argv[3])
