# Simulasi fitJpeg (app.js) dengan PIL untuk cek keterbacaan teks di batas kecil
import io, sys
from PIL import Image
def enc(img,s,q):
    w,h=max(1,round(img.width*s)),max(1,round(img.height*s)); im=img.resize((w,h),Image.LANCZOS) if s!=1 else img
    b=io.BytesIO(); im.save(b,'JPEG',quality=int(q*100)); return b.getvalue(),w,h
def fit(img,t):
    scales=[1,.85,.72,.6,.5,.42,.35,.28]; fb=None
    for si,s in enumerate(scales):
        d,w,h=enc(img,s,.93)
        if len(d)<=t: return d,w,h,.93
        lo,hi,best=.35,.93,None
        for _ in range(6):
            q=(lo+hi)/2; d,w,h=enc(img,s,q)
            if len(d)<=t: best=(d,w,h,q); lo=q
            else: hi=q
        nl=max(img.size)*(scales[si+1] if si+1<len(scales) else 0)
        if best and (best[3]>=.6 or nl<1100): return best
        if best and not fb: fb=best
    return fb
for f,t in [(sys.argv[1],int(sys.argv[2])*1024)]:
    img=Image.open(f).convert('RGB'); d,w,h,q=fit(img,t)
    open(sys.argv[3],'wb').write(d); print(f, len(d)//1024,'KB',w,h,round(q,2))
