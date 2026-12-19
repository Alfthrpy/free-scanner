import sys, numpy as np, json
from PIL import Image
cmd=sys.argv[1]
if cmd=='toraw':
    im=Image.open(sys.argv[2]).convert('RGBA'); a=np.asarray(im)
    open(sys.argv[3],'wb').write(a.tobytes()); print(json.dumps({'w':im.width,'h':im.height}))
else:
    w,h=int(sys.argv[3]),int(sys.argv[4])
    a=np.frombuffer(open(sys.argv[2],'rb').read(),np.uint8).reshape(h,w,4)
    Image.fromarray(a[...,:3]).save(sys.argv[5], quality=92)
