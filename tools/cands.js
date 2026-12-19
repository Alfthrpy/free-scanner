const S=require('../app/core.js'), fs=require('fs'), {execFileSync}=require('child_process');
const dir=process.argv[2]; const truth=JSON.parse(fs.readFileSync(dir+'/truth.json'));
for(const name of Object.keys(truth)){
  const raw='/tmp/'+name+'.raw';
  const {w,h}=JSON.parse(execFileSync('python3',['tools/io.py','toraw',dir+'/'+name+'.jpg',raw]));
  const d=S.detect(new Uint8ClampedArray(fs.readFileSync(raw).buffer),w,h);
  const tq=truth[name].quad;
  const err=q=>Math.max(...q.map(p=>Math.min(...tq.map(t=>Math.hypot(t[0]-p[0],t[1]-p[1])))));
  console.log(name, 'FINAL err', err(d.corners.map(p=>[p.x,p.y])).toFixed(0));
  for(const c of d.cands) console.log('   ',c.l.padEnd(8),'s',c.s,'f',c.f,'e',c.e,'agree',c.a,'err',err(c.q).toFixed(0));
}
