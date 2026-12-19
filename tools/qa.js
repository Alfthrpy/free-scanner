/* Uji deteksi + penilaian kejelasan foto.
   node tools/qa.js <folder-foto> [truth.json]
   Mencetak keyakinan deteksi, sisi lemah, sudut yang menempel tepi foto, serta
   hasil assess(): buram (sigma), pantulan, gelap, teks menyamping. */
const S = require('../app/core.js'), fs = require('fs'), path = require('path'), os = require('os'), { execFileSync } = require('child_process');
const dir = process.argv[2]; if (!dir) { console.error('pakai: node tools/qa.js <folder-foto>'); process.exit(1); }
const tf = process.argv[3] || path.join(dir, 'truth.json'), truth = fs.existsSync(tf) ? JSON.parse(fs.readFileSync(tf)) : null;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pindai-')), io = path.join(__dirname, 'io.py');
const names = truth ? Object.keys(truth) : fs.readdirSync(dir).filter(f => /\.(jpe?g|png)$/i.test(f)).map(f => f.replace(/\.[^.]+$/, ''));
for (const name of names) {
  const file = ['.jpg', '.jpeg', '.png'].map(e => path.join(dir, name + e)).find(fs.existsSync); if (!file) continue;
  const raw = path.join(tmp, 'a.raw'), { w, h } = JSON.parse(execFileSync('python3', [io, 'toraw', file, raw]));
  const px = new Uint8ClampedArray(fs.readFileSync(raw).buffer), d = S.detect(px, w, h);
  let err = '';
  if (truth) { const tq = truth[name].quad; let e = 0; for (let i = 0; i < 4; i++) { let m = 1e9; for (const q of tq) m = Math.min(m, Math.hypot(q[0] - d.corners[i].x, q[1] - d.corners[i].y)); e = Math.max(e, m); } err = ' galat ' + e.toFixed(0) + 'px'; }
  const sz = S.outputSize(d.corners, w, h, null, 3000), q = S.assess(S.warp(px, w, h, d.corners, sz.w, sz.h), sz.w, sz.h);
  console.log(name.padEnd(24), 'yakin', d.confidence.toFixed(2), 'sisi', JSON.stringify(d.sides), 'menempel', d.touches.map(Number).join(''), err,
    '| buram', q.blur, '(σ ' + q.sigma + ')', q.glare ? 'PANTULAN' : '', q.dark ? 'GELAP' : '', q.orient.sideways ? 'MENYAMPING' : '');
}
fs.rmSync(tmp, { recursive: true, force: true });
