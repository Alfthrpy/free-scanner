const S=require('../app/core.js'), fs=require('fs'), {execFileSync}=require('child_process');
const dir=process.argv[2], outd=process.argv[3]; fs.mkdirSync(outd,{recursive:true});
const truth=JSON.parse(fs.readFileSync(dir+'/truth.json'));
const modes=(process.argv[4]||'magic').split(',');
for(const name of Object.keys(truth)){
  const raw='/tmp/'+name+'.raw';
  const {w,h}=JSON.parse(execFileSync('python3',['tools/io.py','toraw',dir+'/'+name+'.jpg',raw]));
  const px=new Uint8ClampedArray(fs.readFileSync(raw).buffer);
  let t0=Date.now(); const d=S.detect(px,w,h); const td=Date.now()-t0;
  const tq=truth[name].quad; let err=0;
  for(let i=0;i<4;i++){ // match nearest true corner
    let m=1e9; for(const q of tq){m=Math.min(m,Math.hypot(q[0]-d.corners[i].x,q[1]-d.corners[i].y));} err=Math.max(err,m);}
  const ratio = truth[name].ratio || (truth[name].kind==='ktp'?85.6/54:210/297);
  const sz=S.outputSize(d.corners,w,h,null,2600);
  t0=Date.now(); const wp=S.warp(px,w,h,d.corners,sz.w,sz.h); const tw=Date.now()-t0;
  const est=sz.w/sz.h;
  let te=0;
  for(const m of modes){ t0=Date.now(); const e=S.enhance(wp,sz.w,sz.h,m,{}); te=Date.now()-t0;
    fs.writeFileSync('/tmp/o.raw',Buffer.from(e.buffer)); execFileSync('python3',['tools/io.py','fromraw','/tmp/o.raw',sz.w,sz.h,`${outd}/${name}_${m}.jpg`]); }
  console.log(name.padEnd(22), 'metode',d.method.padEnd(6),'conf',d.confidence.toFixed(2),'maxErr',err.toFixed(1)+'px','rasio',est.toFixed(3),'vs',(ratio>1?ratio:ratio).toFixed(3), `det ${td}ms warp ${tw}ms enh ${te}ms`, JSON.stringify(d.cands));
}
