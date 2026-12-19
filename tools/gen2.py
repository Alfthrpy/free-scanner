import numpy as np, json, math, sys, os
from PIL import Image, ImageDraw, ImageFilter
sys.path.insert(0, os.path.dirname(__file__))
import importlib.util
spec=importlib.util.spec_from_file_location('g',os.path.join(os.path.dirname(__file__),'gen.py'))
OUT=sys.argv[1]; os.makedirs(OUT,exist_ok=True)
sys.argv=['x','/tmp/genjunk']; g=importlib.util.module_from_spec(spec); spec.loader.exec_module(g)
rng=np.random.default_rng(11)
def rot(ax,ay,az):
    cx,sx,cy,sy,cz,sz=math.cos(ax),math.sin(ax),math.cos(ay),math.sin(ay),math.cos(az),math.sin(az)
    Rx=np.array([[1,0,0],[0,cx,-sx],[0,sx,cx]]);Ry=np.array([[cy,0,sy],[0,1,0],[-sy,0,cy]]);Rz=np.array([[cz,-sz,0],[sz,cz,0],[0,0,1]])
    return Rz@Ry@Rx
W,H=3000,4000; f=0.75*math.hypot(W,H)
cases=[('cam_a4_condong','a4','kayu',25,5,8,0.62,'bayangan'),('cam_a4_samping','a4','gelap',8,22,-5,0.6,'none'),
       ('cam_ktp_condong','ktp','putih',20,-10,3,0.4,'vignet'),('cam_a4_redup_ramai','a4','ramai',15,10,-12,0.55,'redup'),
       ('cam_a4_tegak','a4','hijau',3,2,1,0.75,'none'),('cam_f4_condong','f4','kayu',28,-8,92,0.6,'bayangan')]
meta={}
for name,kind,bk,pitch,yaw,roll,fill,light in cases:
    if kind=='ktp': doc=g.doc_ktp(); mm=(85.6,54)
    else:
        doc=g.doc_a4(); mm=(210,297) if kind=='a4' else (215,330)
        if kind=='f4': doc=doc.resize((1240,int(1240*330/215)))
    dw,dh=doc.size
    R=rot(math.radians(pitch),math.radians(yaw),math.radians(roll))
    P=np.array([[-mm[0]/2,-mm[1]/2,0],[mm[0]/2,-mm[1]/2,0],[mm[0]/2,mm[1]/2,0],[-mm[0]/2,mm[1]/2,0]])@R.T
    # choose z so projected height ~ fill*H
    z=f*max(mm)/(fill*H); P[:,2]+=z
    quad=[(W/2+f*p[0]/p[2]+rng.normal(0,40), H/2+f*p[1]/p[2]+rng.normal(0,40)) for p in P]
    # recompute exact projection with translation offset applied consistently (offset whole image center shift)
    off=(rng.normal(0,120),rng.normal(0,120))
    quad=[(W/2+f*p[0]/p[2]+off[0], H/2+f*p[1]/p[2]+off[1]) for p in P]
    B=g.bg(bk,W,H)
    c=g.coeffs([(0,0),(dw,0),(dw,dh),(0,dh)],quad)
    warped=doc.transform((W,H),Image.PERSPECTIVE,tuple(c),Image.BICUBIC)
    mask=Image.new('L',(dw,dh),255).transform((W,H),Image.PERSPECTIVE,tuple(c),Image.BILINEAR,fillcolor=0)
    m=np.asarray(mask)[...,None]/255.0
    img=B*(1-m)+np.asarray(warped).astype(float)*m
    yy,xx=np.mgrid[0:H,0:W]
    if light=='bayangan': img*=(0.5+0.5*np.clip((xx*0.7+yy)/(W*1.3),0,1))[...,None]
    if light=='vignet': img*=(1-0.5*(((xx-W/2)/W)**2+((yy-H/2)/H)**2)*2)[...,None]
    noise=3
    if light=='redup': img=img*0.5*np.array([1.0,0.95,0.8]); noise=7
    img+=rng.normal(0,noise,img.shape)
    Image.fromarray(np.clip(img,0,255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.2)).save(f'{OUT}/{name}.jpg',quality=88)
    meta[name]={'quad':quad,'kind':kind,'ratio':mm[0]/mm[1]}
json.dump(meta,open(f'{OUT}/truth.json','w')); print('ok')
