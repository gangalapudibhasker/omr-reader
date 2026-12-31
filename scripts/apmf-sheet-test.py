# Synthetic-photo test of the Android app pipeline (OpenCV port of mobile/lib/services/omr_processor.dart).
# pip install opencv-python-headless pymupdf numpy  &&  python3 scripts/apmf-sheet-test.py
import cv2, numpy as np, pymupdf, sys
d=pymupdf.open(__import__('os').path.join(__import__('os').path.dirname(__file__),'../mobile/templates/omr_sheet_100mcq_a4.pdf'))
pm=d[0].get_pixmap(dpi=200)
sheet=cv2.cvtColor(np.frombuffer(pm.samples,np.uint8).reshape(pm.h,pm.w,pm.n),cv2.COLOR_RGB2GRAY)
pxmm=sheet.shape[1]/210
# find printed circles independently of the app's coordinates
_,bw=cv2.threshold(sheet,200,255,cv2.THRESH_BINARY_INV)
cs,_=cv2.findContours(bw,cv2.RETR_LIST,cv2.CHAIN_APPROX_NONE)
circ={}
for c in cs:
    x,y,w,h=cv2.boundingRect(c); a=cv2.contourArea(c)
    if abs(w-h)>3 or w<20 or w>48 or a/(np.pi*w*h/4)<0.87: continue
    key=(round((x+w/2)/6),round((y+h/2)/6))
    if key not in circ or w>circ[key][2]: circ[key]=(x+w/2,y+h/2,w)
P=[]
for p in sorted(circ.values(),key=lambda p:-p[2]):
    if all(np.hypot(p[0]-q[0],p[1]-q[1])>12 for q in P): P.append(p)
big=[p for p in P if p[2]/pxmm>4.2 and p[1]/pxmm>82]; small=[p for p in P if 3.0<p[2]/pxmm<=4.2 and p[0]/pxmm>150 and 32<p[1]/pxmm<80]
print('printed circles found: questions',len(big),' roll',len(small))
def grid(pts,nc):
    xs=sorted(p[0] for p in pts); n=len(pts)//nc
    return [sorted(sorted(pts,key=lambda p:p[0])[i*n:(i+1)*n],key=lambda p:p[1]) for i in range(nc)]
cols=grid(big,16); rolls=grid(small,3)
def bubble(q,o): return cols[((q-1)//25)*4+o][(q-1)%25]

def classify(f):
    s=sorted(range(4),key=lambda i:-f[i]); b,s2=f[s[0]],f[s[1]]
    if b<0.28: return '-'
    if s2>=0.28 and b-s2<0.15: return '*'
    return 'ABCD'[s[0]]

def corners(gray):
    blur=cv2.GaussianBlur(gray,(5,5),0)
    th=cv2.adaptiveThreshold(blur,255,cv2.ADAPTIVE_THRESH_GAUSSIAN_C,cv2.THRESH_BINARY_INV,31,12)
    cs,_=cv2.findContours(th,cv2.RETR_LIST,cv2.CHAIN_APPROX_SIMPLE)
    area=gray.shape[0]*gray.shape[1]; mx,my=gray.shape[1]/2,gray.shape[0]/2; best=[None]*4
    for c in cs:
        a=cv2.contourArea(c)
        if a<area*0.0003 or a>area*0.03: continue
        x,y,w,h=cv2.boundingRect(c)
        if not 0.72<=w/max(h,1)<=1.38 or a/(w*h)<0.72: continue
        ap=cv2.approxPolyDP(c,0.04*cv2.arcLength(c,True),True)
        if not 4<=len(ap)<=6: continue
        cx,cy=x+w/2,y+h/2; score=a/(w*h)*np.hypot(cx-mx,cy-my)
        i=(0 if cx<mx else 1) if cy<my else (3 if cx<mx else 2)
        if best[i] is None or score>best[i][0]: best[i]=(score,(cx,cy))
    return None if any(b is None for b in best) else np.float32([b[1] for b in best])

def process(photo,block,C):
    pts=corners(photo)
    if pts is None: return None
    if np.linalg.norm(pts[0]-pts[1])>np.linalg.norm(pts[0]-pts[3]): pts=pts[[3,0,1,2]]
    M=cv2.getPerspectiveTransform(pts,np.float32([[0,0],[1274,0],[1274,1883],[0,1883]]))
    w=cv2.warpPerspective(photo,M,(1274,1883))
    b=cv2.adaptiveThreshold(cv2.GaussianBlur(w,(5,5),0),255,cv2.ADAPTIVE_THRESH_GAUSSIAN_C,cv2.THRESH_BINARY_INV,block,C)
    top=cv2.countNonZero(b[42:70,70:140]); bot=cv2.countNonZero(b[1883-70:1883-42,1274-140:1274-70])
    rot=bot>top*1.6 and bot>70*28*0.25
    if rot: b=cv2.rotate(b,cv2.ROTATE_180)
    def fill(xmm,ymm,hmm):
        h=round(hmm*7); cx,cy=round(xmm*7),round(ymm*7)
        return cv2.countNonZero(b[cy-h:cy+h,cx-h:cx+h])/(4*h*h)
    ans=''.join(classify([fill(5+((q-1)//25)*44.5+7.5+(o+.5)*7.75, 71+((q-1)%25+.5)*7.5,1.55) for o in range(4)]) for q in range(1,101))
    roll=''
    for c in range(3):
        f=sorted(((fill(131+8+(c+.5)*10.5,18+(dg+.5)*4.45,1.05),dg) for dg in range(10)),reverse=True)
        roll+=str(f[0][1]) if f[0][0]>=0.25 and f[0][0]-f[1][0]>=0.12 else '?'
    return ans,roll,rot

def photo(seed,ink,height,rot180=False,fill_frac=0.92):
    r=np.random.default_rng(seed); s=sheet.copy(); truth=''
    for q in range(1,101):
        u=r.random()
        if u<0.07: truth+='-'; continue
        o=int(r.integers(4)); marks=[o]
        if u>0.96: marks.append((o+1+int(r.integers(3)))%4); truth+='*'
        else: truth+='ABCD'[o]
        for m in marks:
            x,y,w=bubble(q,m); cv2.circle(s,(int(x),int(y)),int(w/2*fill_frac),int(ink),-1)
    roll=''
    for c in range(3):
        dg=int(r.integers(10)); roll+=str(dg); x,y,w=rolls[c][dg]; cv2.circle(s,(int(x),int(y)),int(w/2*fill_frac),int(ink),-1)
    if rot180: s=cv2.rotate(s,cv2.ROTATE_180)
    H=height; W=int(H*0.75); sh=H*0.92; sw=sh*s.shape[1]/s.shape[0]
    s=cv2.resize(s,(int(sw),int(sh)),interpolation=cv2.INTER_AREA)
    src=np.float32([[0,0],[s.shape[1],0],[s.shape[1],s.shape[0]],[0,s.shape[0]]])
    off=np.float32([(W-sw)/2,(H-sh)/2])
    dst=np.float32(src+off+r.uniform(-0.02,0.02,(4,2))*[sw,sh])
    M=cv2.getPerspectiveTransform(src,dst)
    ang=np.radians(r.uniform(-6,6)); c0=np.float32([W/2,H/2]); Rm=np.float32([[np.cos(ang),-np.sin(ang)],[np.sin(ang),np.cos(ang)]]); dst=np.float32((dst-c0)@Rm.T*0.94+c0); M=cv2.getPerspectiveTransform(src,dst)
    out=cv2.warpPerspective(s,M,(W,H),borderValue=110).astype(np.float32)
    mask=cv2.warpPerspective(np.full(s.shape,255,np.uint8),M,(W,H))
    out[mask<128]=105+r.normal(0,8,(mask<128).sum())
    shade=np.linspace(0.97,0.74,W)[None,:]; out=out*shade
    out=cv2.GaussianBlur(out,(3,3),0.7)+r.normal(0,3,out.shape)
    return np.clip(out,0,255).astype(np.uint8),truth,roll

def sideways():
    ok=tot=rok=0
    for seed in range(6):
        img,truth,roll=photo(seed,25 if seed%2 else 95,1280,rot180=False)
        img=cv2.rotate(img,[cv2.ROTATE_90_CLOCKWISE,cv2.ROTATE_90_COUNTERCLOCKWISE,cv2.ROTATE_180][seed%3])
        res=process(img,101,15)
        if res is None: print('detect fail',seed); tot+=100; continue
        a,rl,_=res; ok+=sum(x==y for x,y in zip(a,truth)); tot+=100; rok+=rl==roll
    print(f'sideways/upside-down: answers {ok}/{tot}, roll {rok}/6')
def run(block,C):
    total=ok=rok=0; fails=0; n=0; det={'blank_wrong':0}
    for height in (1280,1920):
      for ink,name in ((25,'pen'),(95,'pencil')):
        for seed in range(4):
            img,truth,roll=photo(seed,ink,height,rot180=(seed==3))
            res=process(img,block,C); n+=1
            if res is None: fails+=1; continue
            a,rl,_=res; hit=sum(x==y for x,y in zip(a,truth)); ok+=hit; total+=100; rok+=rl==roll
    print(f'block={block} C={C}: photos {n}, corner-detect fails {fails}, answers {ok}/{total} = {100*ok/max(total,1):.1f}%, roll correct {rok}/{n-fails}')
run(101,15); sideways()
