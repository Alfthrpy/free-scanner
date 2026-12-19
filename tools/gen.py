import numpy as np, json, math, random, os, sys
from PIL import Image, ImageDraw, ImageFont, ImageFilter
OUT=sys.argv[1]; os.makedirs(OUT,exist_ok=True)
rng=np.random.default_rng(3); random.seed(3)
F='/usr/share/fonts/truetype/dejavu/'
def font(n,s): return ImageFont.truetype(F+n,s)
words="pemerintah republik indonesia surat keterangan nomor tanggal kepala dinas pendidikan menerangkan bahwa nama tempat lahir jabatan pegawai negeri sipil berdasarkan peraturan yang berlaku demikian dibuat untuk dipergunakan sebagaimana mestinya".split()
def doc_a4(W=1240,H=1754):
    im=Image.new('RGB',(W,H),(248,246,240)); d=ImageDraw.Draw(im)
    d.text((W//2,90),"KEMENTERIAN PENDIDIKAN",font=font('DejaVuSans-Bold.ttf',44),fill=(20,20,20),anchor='mm')
    d.text((W//2,145),"SURAT KETERANGAN AKTIF KULIAH",font=font('DejaVuSans-Bold.ttf',34),fill=(20,20,20),anchor='mm')
    d.line((80,185,W-80,185),fill=(0,0,0),width=4)
    f=font('DejaVuSerif.ttf',24); y=230
    for li in range(34):
        line=' '.join(random.choice(words) for _ in range(random.randint(7,10)))
        d.text((100,y),line.capitalize(),font=f,fill=(25,25,30)); y+=36
    # stamp
    st=Image.new('RGBA',(260,260),(0,0,0,0)); sd=ImageDraw.Draw(st)
    sd.ellipse((10,10,250,250),outline=(40,60,170,200),width=8); sd.ellipse((40,40,220,220),outline=(40,60,170,180),width=3)
    sd.text((130,130),"CAP\nRESMI",font=font('DejaVuSans-Bold.ttf',36),fill=(40,60,170,200),anchor='mm',align='center')
    im.paste(st,(W-470,y+10),st)
    # signature
    pts=[(W-380+i*3, y+120+30*math.sin(i/6)+15*math.sin(i/2.3)) for i in range(90)]
    d.line(pts,fill=(15,20,90),width=4)
    d.text((W-420,y+200),"Dr. Budi Santoso, M.Pd",font=font('DejaVuSans.ttf',24),fill=(20,20,20))
    # photo block
    ph=(rng.random((240,180,3))*60+np.array([150,110,90])).astype(np.uint8)
    phi=Image.fromarray(ph).filter(ImageFilter.GaussianBlur(3)); pd=ImageDraw.Draw(phi)
    pd.ellipse((50,40,130,130),fill=(90,60,50)); pd.rectangle((30,140,150,240),fill=(30,40,80))
    im.paste(phi,(100,y+20))
    return im
def doc_ktp(W=1012,H=638):
    im=Image.new('RGB',(W,H),(150,200,230)); d=ImageDraw.Draw(im)
    for i in range(0,W,6): d.line((i,0,i-200,H),fill=(160,208,236))
    d.text((W//2,50),"PROVINSI JAWA BARAT",font=font('DejaVuSans-Bold.ttf',34),fill=(10,10,10),anchor='mm')
    f=font('DejaVuSans.ttf',26); y=120
    for k,v in [("NIK","3201xxxxxxxxxxxx"),("Nama","CONTOH NAMA"),("Tempat/Tgl Lahir","BANDUNG, 01-01-2000"),("Alamat","JL. CONTOH NO. 1"),("Agama","-"),("Pekerjaan","PELAJAR")]:
        d.text((40,y),f"{k:<18}: {v}",font=f,fill=(10,10,10)); y+=60
    d.rectangle((W-260,110,W-50,390),fill=(200,40,40)); d.ellipse((W-210,140,W-100,260),fill=(220,180,150)); d.rectangle((W-230,270,W-80,390),fill=(240,240,240))
    return im
def bg(kind,W,H):
    if kind=='kayu':
        x=np.linspace(0,1,W)[None,:]; y=np.linspace(0,1,H)[:,None]
        t=np.sin((x*30+np.sin(y*8)*2+rng.random((H,W))*0.3)*3)
        a=np.stack([140+30*t,90+20*t,55+15*t],-1)
    elif kind=='gelap': a=np.full((H,W,3),35.0)+rng.normal(0,4,(H,W,3))
    elif kind=='putih': a=np.full((H,W,3),[225,225,220],float)+rng.normal(0,3,(H,W,3))
    elif kind=='ramai':
        a=np.full((H,W,3),[110,120,130],float)
        im=Image.fromarray(a.astype(np.uint8)); d=ImageDraw.Draw(im)
        for _ in range(25):
            c=tuple(int(v) for v in rng.integers(0,255,3)); x0,y0=int(rng.integers(0,W)),int(rng.integers(0,H))
            d.rectangle((x0,y0,x0+int(rng.integers(60,400)),y0+int(rng.integers(60,400))),fill=c)
        a=np.asarray(im).astype(float)
    else: a=np.full((H,W,3),[60,90,70],float)
    return a
def coeffs(src,dst):
    A=[];B=[]
    for (x,y),(u,v) in zip(dst,src):
        A.append([x,y,1,0,0,0,-u*x,-u*y]);B.append(u);A.append([0,0,0,x,y,1,-v*x,-v*y]);B.append(v)
    return np.linalg.solve(np.array(A,float),np.array(B,float))
cases=[
 ('a4_kayu_miring','a4','kayu',[(620,380),(2380,520),(2520,3180),(380,2980)],'bayangan',1.0),
 ('a4_gelap_lurus','a4','gelap',[(500,300),(2500,300),(2500,3130),(500,3130)],'none',1.0),
 ('a4_putih_bayangan','a4','putih',[(450,420),(2560,350),(2650,3350),(380,3300)],'bayangan_keras',1.0),
 ('a4_ramai_redup','a4','ramai',[(700,600),(2300,700),(2450,2900),(560,2800)],'redup',0.6),
 ('a4_perspektif_kuat','a4','hijau',[(900,500),(2100,520),(2700,3400),(300,3350)],'vignet',0.85),
 ('ktp_kayu','ktp','kayu',[(800,1100),(2300,1250),(2200,2200),(700,2000)],'bayangan',1.0),
 ('a4_putar_kayu','a4','kayu',[(1500,200),(2900,1700),(1500,3800),(100,2300)],'none',1.0),
]
meta={}
for name,kind,bk,quad,light,gain in cases:
    W,H=3000,4000
    doc=doc_a4() if kind=='a4' else doc_ktp()
    dw,dh=doc.size
    B=bg(bk,W,H)
    c=coeffs([(0,0),(dw,0),(dw,dh),(0,dh)],quad)
    warped=doc.transform((W,H),Image.PERSPECTIVE,tuple(c),Image.BICUBIC,fillcolor=(0,0,0))
    mask=Image.new('L',(dw,dh),255).transform((W,H),Image.PERSPECTIVE,tuple(c),Image.BILINEAR,fillcolor=0)
    m=np.asarray(mask)[...,None]/255.0
    img=B*(1-m)+np.asarray(warped).astype(float)*m
    yy,xx=np.mgrid[0:H,0:W]
    if light=='bayangan': img*= (0.55+0.45*np.clip((xx+yy*0.6)/(W*1.2),0,1))[...,None]
    if light=='bayangan_keras':
        s=np.where(xx*0.8+yy*0.3 < 1800, 0.55, 1.0); s=np.asarray(Image.fromarray((s*255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(40)))/255.0
        img*=s[...,None]
    if light=='vignet': img*=(1-0.5*(((xx-W/2)/W)**2+((yy-H/2)/H)**2)*2)[...,None]
    img*=gain
    img=img*np.array([1.0,0.97,0.88]) if light=='redup' else img  # warm cast
    img+=rng.normal(0,6 if gain<1 else 3,img.shape)
    im=Image.fromarray(np.clip(img,0,255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.3))
    im.save(f'{OUT}/{name}.jpg',quality=88)
    meta[name]={'quad':quad,'kind':kind}
json.dump(meta,open(f'{OUT}/truth.json','w'))
print('ok')
