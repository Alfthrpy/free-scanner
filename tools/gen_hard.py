"""Kasus sulit untuk deteksi tepi: meja putih, kertas terpotong, dua dokumen, glare, tangan menutup sudut, dll.
Pakai: python3 tools/gen_hard.py test/hard   (butuh numpy + Pillow)"""
import sys,json,numpy as np
import os
src=open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'gen.py')).read().split('cases=[')[0]
sys.argv=['x',sys.argv[1]]
exec(src)
from PIL import Image, ImageFilter, ImageDraw
def compose(name,docs,bgkind,light='none',gain=1.0,W=3000,H=4000,extra=None,noise=3):
    B=bg(bgkind,W,H); img=B.copy(); truths=[]
    for doc,quad in docs:
        dw,dh=doc.size
        c=coeffs([(0,0),(dw,0),(dw,dh),(0,dh)],quad)
        warped=doc.transform((W,H),Image.PERSPECTIVE,tuple(c),Image.BICUBIC,fillcolor=(0,0,0))
        mask=Image.new('L',(dw,dh),255).transform((W,H),Image.PERSPECTIVE,tuple(c),Image.BILINEAR,fillcolor=0)
        m=np.asarray(mask)[...,None]/255.0
        # shadow drop
        sh=np.asarray(mask.filter(ImageFilter.GaussianBlur(25)).transform((W,H),Image.AFFINE,(1,0,-18,0,1,-18)))[...,None]/255.0
        img=img*(1-0.25*sh)
        img=img*(1-m)+np.asarray(warped).astype(float)*m
        truths.append(quad)
    yy,xx=np.mgrid[0:H,0:W]
    if light=='glare':
        g=np.exp(-(((xx-1500)/450)**2+((yy-1500)/300)**2))*160; img=img+g[...,None]
    if light=='bayangan':
        img*= (0.55+0.45*np.clip((xx+yy*0.6)/(W*1.2),0,1))[...,None]
    if extra: img=extra(img,xx,yy)
    img=img*gain+np.random.default_rng(1).normal(0,noise,img.shape)
    Image.fromarray(np.clip(img,0,255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.3)).save(f'{OUT}/{name}.jpg',quality=88)
    return {'quad':truths[0],'n':len(docs)}
meta={}
a4=doc_a4(); ktp=doc_ktp()
meta['h1_putih_di_putih']=compose('h1_putih_di_putih',[(a4,[(520,420),(2480,470),(2560,3300),(430,3220)])],'putih')
# meja hampir sama dengan kertas
def bgwhite(img,xx,yy): return img
B0=bg
def bg(kind,W,H):
    if kind=='sangat_putih': return np.full((H,W,3),[238,236,230],float)+rng.normal(0,2,(H,W,3))
    return B0(kind,W,H)
meta['h2_meja_putih_sekali']=compose('h2_meja_putih_sekali',[(a4,[(520,420),(2480,470),(2560,3300),(430,3220)])],'sangat_putih')
meta['h3_terpotong_frame']=compose('h3_terpotong_frame',[(a4,[(700,-250),(2800,-150),(2900,3300),(600,3250)])],'gelap')
meta['h4_dua_dokumen']=compose('h4_dua_dokumen',[(a4,[(250,300),(1550,320),(1600,2300),(200,2250)]),(ktp,[(1700,2500),(2800,2550),(2780,3250),(1680,3200)])],'kayu')
meta['h5_glare']=compose('h5_glare',[(a4,[(500,350),(2500,380),(2600,3300),(420,3250)])],'gelap',light='glare')
meta['h6_penuh_frame']=compose('h6_penuh_frame',[(a4,[(40,30),(2960,50),(2950,3960),(30,3940)])],'gelap')
meta['h7_ktp_kecil_jauh']=compose('h7_ktp_kecil_jauh',[(ktp,[(1000,1700),(1900,1740),(1880,2300),(980,2260)])],'kayu')
meta['h8_ramai_redup']=compose('h8_ramai_redup',[(a4,[(600,600),(2400,650),(2500,3100),(500,3000)])],'ramai',light='bayangan',gain=0.45,noise=9)
# tangan menutupi sudut
def hand(img,xx,yy):
    d=((xx-2650)/260)**2+((yy-3300)/330)**2<1
    img[d]=np.array([205,150,120])+np.random.default_rng(2).normal(0,6,(d.sum(),3)); return img
meta['h9_tangan_di_sudut']=compose('h9_tangan_di_sudut',[(a4,[(520,420),(2480,470),(2560,3300),(430,3220)])],'gelap',extra=hand)
# kertas terbalik 180 derajat dan landscape (teks tegak tidak terdeteksi orientasi)
meta['h10_terbalik']=compose('h10_terbalik',[(a4.rotate(180),[(520,420),(2480,470),(2560,3300),(430,3220)])],'kayu')
json.dump(meta,open(f'{OUT}/truth.json','w')); print('ok')
