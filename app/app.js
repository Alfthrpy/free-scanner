/* Pindai Berkas: tampilan dan alur. Pengolahan gambar ada di worker.js + core.js */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var MAX_SRC = 3200;            // sisi terpanjang foto sumber yang diproses
  var worker = new Worker('worker.js?v=3');
  var seq = 0, waiting = {};
  worker.onmessage = function (ev) {
    var m = ev.data, p = waiting[m.id]; delete waiting[m.id];
    if (!p) return;
    if (m.err) p.reject(new Error(m.err)); else p.resolve(m.res);
  };
  function call(msg, transfer) {
    return new Promise(function (resolve, reject) {
      msg.id = ++seq; waiting[msg.id] = { resolve: resolve, reject: reject };
      worker.postMessage(msg, transfer || []);
    });
  }

  // ---------- data halaman ----------
  // page: { id, key, src:{w,h,canvas}, corners, ratio, rot, mode, sharp, contrast, blob, w, h, url }
  var pages = [], cur = null, editingIndex = -1;
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

  // ---------- penyimpanan lokal (IndexedDB) supaya hasil tidak hilang saat halaman dimuat ulang ----------
  var dbp = null;
  function db() {
    if (dbp) return dbp;
    dbp = new Promise(function (res, rej) {
      if (!window.indexedDB) return rej(new Error('no idb'));
      var r = indexedDB.open('pindai', 1);
      r.onupgradeneeded = function () { r.result.createObjectStore('pages', { keyPath: 'id' }); };
      r.onsuccess = function () { res(r.result); }; r.onerror = function () { rej(r.error); };
    });
    return dbp;
  }
  function saveAll() {
    db().then(function (d) {
      var tx = d.transaction('pages', 'readwrite'), st = tx.objectStore('pages');
      st.clear();
      pages.forEach(function (p, i) { st.put({ id: p.id, order: i, blob: p.blob, w: p.w, h: p.h, ratio: p.ratio, mode: p.mode, q: p.q || null }); });
    }).catch(function () {});
  }
  function loadAll() {
    return db().then(function (d) {
      return new Promise(function (res) {
        var out = [], r = d.transaction('pages').objectStore('pages').openCursor();
        r.onsuccess = function () { var c = r.result; if (c) { out.push(c.value); c.continue(); } else res(out); };
        r.onerror = function () { res([]); };
      });
    }).then(function (rows) {
      rows.sort(function (a, b) { return a.order - b.order; });
      rows.forEach(function (r) { pages.push({ id: r.id, blob: r.blob, w: r.w, h: r.h, ratio: r.ratio, mode: r.mode, q: r.q || null, url: URL.createObjectURL(r.blob) }); });
      renderPages();
    }).catch(function () {});
  }

  // ---------- layar ----------
  function show(id) {
    ['home', 'crop', 'edit'].forEach(function (s) { $(s).classList.toggle('active', s === id); });
    if (id !== 'edit') resetCmp();
    if (id === 'crop') { syncCrop(); requestAnimationFrame(drawCrop); }
  }
  function syncCrop() {
    $('cropSub').textContent = 'Halaman ' + (editingIndex >= 0 ? editingIndex + 1 : pages.length + 1);
    $('cropRetake').hidden = !(cur && cur.isNew);
  }
  function toast(msg, ms) {
    var t = $('toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(toast._t); toast._t = setTimeout(function () { t.hidden = true; }, ms || 2600);
  }

  // ---------- muat foto ----------
  function loadImage(file) {
    if (window.createImageBitmap) {
      return createImageBitmap(file, { imageOrientation: 'from-image' }).catch(function () { return createImageBitmap(file); }).catch(function () { return viaImg(file); });
    }
    return viaImg(file);
  }
  function viaImg(file) {
    return new Promise(function (res, rej) {
      var img = new Image(), u = URL.createObjectURL(file);
      img.onload = function () { res(img); }; img.onerror = function () { rej(new Error('Foto tidak bisa dibuka')); };
      img.src = u;
    });
  }

  var queue = [];
  function onFiles(files) {
    files = Array.prototype.slice.call(files || []);
    if (!files.length) return;
    queue = queue.concat(files);
    if (!cur) nextFromQueue();
  }
  function nextFromQueue() {
    var f = queue.shift();
    if (!f) return;
    startPage(f).catch(function (e) { console.error(e); toast('Foto tidak bisa dibuka. Coba foto lain.'); cur = null; show('home'); nextFromQueue(); });
  }

  function startPage(file) {
    show('crop'); $('cropBusy').hidden = false;
    return loadImage(file).then(function (img) {
      var iw = img.width || img.naturalWidth, ih = img.height || img.naturalHeight;
      var s = Math.min(1, MAX_SRC / Math.max(iw, ih));
      var w = Math.round(iw * s), h = Math.round(ih * s);
      var cv = document.createElement('canvas'); cv.width = w; cv.height = h;
      var cx = cv.getContext('2d', { willReadFrequently: true });
      cx.imageSmoothingQuality = 'high';
      cx.drawImage(img, 0, 0, w, h);
      if (img.close) img.close();
      var data = cx.getImageData(0, 0, w, h);
      // salinan kecil untuk layar atur tepi (hemat memori)
      var k = Math.min(1, 1600 / Math.max(w, h)), dv = cv;
      if (k < 1) {
        dv = document.createElement('canvas'); dv.width = Math.round(w * k); dv.height = Math.round(h * k);
        var dx = dv.getContext('2d'); dx.imageSmoothingQuality = 'high'; dx.drawImage(cv, 0, 0, dv.width, dv.height);
        cv.width = cv.height = 1;
      }
      var key = uid();
      cur = { id: uid(), key: key, src: { w: w, h: h, canvas: dv, k: dv.width / w }, corners: null, ratio: 0, rot: 0, mode: 'auto', sharp: 1, contrast: 0, isNew: true };
      editingIndex = -1;
      $('selRatio').value = '0';
      $('rSharp').value = 1; $('oSharp').textContent = '1.0'; $('rCon').value = 0; $('oCon').textContent = '0.0';
      return call({ op: 'load', key: key, buf: data.data.buffer, w: w, h: h }, [data.data.buffer]);
    }).then(function () { return runDetect(); });
  }

  function runDetect() {
    $('cropBusy').hidden = false;
    return call({ op: 'detect', key: cur.key }).then(function (r) {
      cur.corners = r.corners; cur.det = r; cur.qa = null; cur.qaKey = null;
      syncCrop();
      $('cropBusy').hidden = true;
      updateHint();
      drawCrop();
    }).catch(function (e) {
      console.error(e); $('cropBusy').hidden = true;
      setFull(); toast('Deteksi otomatis gagal, atur sudut manual ya.');
    });
  }
  // Petunjuk sesuai hasil deteksi: yang diminta bukan sekadar "geser kalau belum pas",
  // tapi apa yang sebenarnya bermasalah dan apa yang harus dilakukan.
  function weakSides() {
    var d = cur && cur.det, out = [];
    if (d && d.sides) d.sides.forEach(function (v, i) { if (v < 0.6) out.push(i); });
    return out;
  }
  function setHint(sev, title, text) {
    var el = $('cropHint'), b = document.createElement('b');
    el.className = 'note-card ' + sev; el.textContent = ''; b.textContent = title;
    el.appendChild(b); el.appendChild(document.createTextNode(text));
  }
  function updateHint() {
    var d = cur && cur.det;
    if (!d) { setHint('', 'Atur sudut', 'Geser titik bulat ke sudut kertas.'); return; }
    var touch = d.touches ? d.touches.filter(Boolean).length : 0, weak = weakSides();
    if (d.confidence <= 0) setHint('bad', 'Tepi belum ketemu', 'Geser titik bulat ke sudut kertas, atau foto ulang di alas yang warnanya beda.');
    else if (touch > 0 && touch < 4) setHint('warn', 'Kertas terpotong di tepi foto', 'Sudutnya tebakan. Foto ulang dengan seluruh kertas masuk, atau pilih Ukuran kertas.');
    else if (weak.length) setHint('warn', 'Sisi bergaris merah belum pasti', 'Tertutup tangan, bayangan, atau warnanya sama dengan meja. Geser titik di ujungnya.');
    else if (d.confidence < 0.6) setHint('warn', 'Tepi kurang yakin', 'Periksa tiap sudut sebelum lanjut.');
    else if (d.confidence >= 0.85) setHint('good', 'Tepi pas', 'Keempat sudut menempel di tepi kertas. Geser titik bila masih ada yang meleset.');
    else setHint('', 'Tepi ditemukan', 'Geser titik bulat kalau belum pas.');
  }
  function setFull() {
    cur.det = null; updateHint();
    var w = cur.src.w, h = cur.src.h;
    cur.corners = [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }];
    drawCrop();
  }

  // ---------- layar atur tepi ----------
  var cc = $('cropCanvas'), ctx = cc.getContext('2d'), view = { s: 1, ox: 0, oy: 0 }, drag = -1, dragOff = null;
  function drawCrop() {
    if (!cur || !cur.corners || !$('crop').classList.contains('active')) return;
    var r = cc.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
    cc.width = Math.round(r.width * dpr); cc.height = Math.round(r.height * dpr);
    var pad = 22 * dpr, w = cur.src.w, h = cur.src.h;
    var s = Math.min((cc.width - pad * 2) / w, (cc.height - pad * 2) / h);
    view = { s: s, ox: (cc.width - w * s) / 2, oy: (cc.height - h * s) / 2, dpr: dpr };
    ctx.clearRect(0, 0, cc.width, cc.height);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(cur.src.canvas, view.ox, view.oy, w * s, h * s);
    var P = cur.corners.map(toScreen);
    // gelapkan luar area
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.beginPath(); ctx.rect(view.ox, view.oy, w * s, h * s);
    ctx.moveTo(P[0].x, P[0].y); for (var i = 3; i >= 0; i--) ctx.lineTo(P[i].x, P[i].y);
    ctx.closePath(); ctx.fill('evenodd');
    ctx.restore();
    ctx.lineWidth = 2.5 * dpr; ctx.strokeStyle = '#2E3AD6';
    ctx.beginPath(); P.forEach(function (p, i) { if (i) ctx.lineTo(p.x, p.y); else ctx.moveTo(p.x, p.y); }); ctx.closePath(); ctx.stroke();
    weakSides().forEach(function (i) {
      var a = P[i], b = P[(i + 1) % 4];
      ctx.save(); ctx.setLineDash([9 * dpr, 7 * dpr]); ctx.lineWidth = 3.5 * dpr; ctx.strokeStyle = '#D92D20';
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); ctx.restore();
    });
    P.forEach(function (p, i) {
      if (drag === i) { ctx.beginPath(); ctx.arc(p.x, p.y, 19 * dpr, 0, Math.PI * 2); ctx.fillStyle = 'rgba(46,58,214,0.25)'; ctx.fill(); }
      ctx.beginPath(); ctx.arc(p.x, p.y, 11 * dpr, 0, Math.PI * 2);
      ctx.fillStyle = '#fff'; ctx.fill();
      ctx.lineWidth = 3 * dpr; ctx.strokeStyle = '#2E3AD6'; ctx.stroke();
    });
    if (drag >= 0) drawLoupe(cur.corners[drag]);
  }
  function toScreen(p) { return { x: view.ox + p.x * view.s, y: view.oy + p.y * view.s }; }
  function toImage(x, y) { return { x: (x - view.ox) / view.s, y: (y - view.oy) / view.s }; }
  function evPos(e) { var r = cc.getBoundingClientRect(); return { x: (e.clientX - r.left) * view.dpr, y: (e.clientY - r.top) * view.dpr }; }

  var lp = $('loupe'), lctx = lp.getContext('2d');
  function drawLoupe(p) {
    lp.style.display = 'block';
    // pindah ke sisi seberang jari
    var onLeft = toScreen(p).x < cc.width / 2;
    lp.style.left = onLeft ? '' : '10px'; lp.style.right = onLeft ? '10px' : '';
    var z = 3.2, sz = 150, srcSize = sz / (view.s * z) * view.dpr * 0.8;
    lctx.fillStyle = '#000'; lctx.fillRect(0, 0, sz, sz);
    lctx.imageSmoothingEnabled = true;
    var kk = cur.src.k || 1;
    lctx.drawImage(cur.src.canvas, (p.x - srcSize / 2) * kk, (p.y - srcSize / 2) * kk, srcSize * kk, srcSize * kk, 0, 0, sz, sz);
    // garis tepi di kaca pembesar
    var k = sz / srcSize, i0 = drag;
    lctx.strokeStyle = '#2E3AD6'; lctx.lineWidth = 2;
    [cur.corners[(i0 + 1) % 4], cur.corners[(i0 + 3) % 4]].forEach(function (q) {
      lctx.beginPath(); lctx.moveTo(sz / 2, sz / 2); lctx.lineTo(sz / 2 + (q.x - p.x) * k, sz / 2 + (q.y - p.y) * k); lctx.stroke();
    });
    lctx.strokeStyle = '#fff'; lctx.lineWidth = 1.5;
    lctx.beginPath(); lctx.moveTo(sz / 2 - 12, sz / 2); lctx.lineTo(sz / 2 + 12, sz / 2); lctx.moveTo(sz / 2, sz / 2 - 12); lctx.lineTo(sz / 2, sz / 2 + 12); lctx.stroke();
  }

  cc.addEventListener('pointerdown', function (e) {
    if (!cur || !cur.corners) return;
    var p = evPos(e), best = -1, bd = 44 * view.dpr;
    cur.corners.forEach(function (c, i) { var s = toScreen(c), d = Math.hypot(s.x - p.x, s.y - p.y); if (d < bd) { bd = d; best = i; } });
    if (best < 0) return;
    drag = best; var s0 = toScreen(cur.corners[best]); dragOff = { x: s0.x - p.x, y: s0.y - p.y };
    cc.setPointerCapture(e.pointerId); e.preventDefault(); drawCrop();
  });
  cc.addEventListener('pointermove', function (e) {
    if (drag < 0) return;
    var p = evPos(e), q = toImage(p.x + dragOff.x, p.y + dragOff.y);
    cur.corners[drag] = { x: Math.max(0, Math.min(cur.src.w, q.x)), y: Math.max(0, Math.min(cur.src.h, q.y)) };
    drawCrop();
  });
  function endDrag() {
    if (drag < 0) return;
    if (cur.det && cur.det.sides) { cur.det.sides[drag] = 1; cur.det.sides[(drag + 3) % 4] = 1; cur.det.touches = cur.det.touches.map(function (t, i) { return i === drag ? false : t; }); }
    cur.qa = null; cur.qaKey = null;   // sudut berubah: penilaian kejelasan harus diulang
    drag = -1; lp.style.display = 'none'; updateHint(); drawCrop();
  }
  cc.addEventListener('pointerup', endDrag); cc.addEventListener('pointercancel', endDrag);
  window.addEventListener('resize', function () { drawCrop(); });

  function validQuad(c) {
    // cembung dan tidak terlalu kecil
    var sign = 0;
    for (var i = 0; i < 4; i++) {
      var a = c[i], b = c[(i + 1) % 4], d = c[(i + 2) % 4];
      var cr = (b.x - a.x) * (d.y - b.y) - (b.y - a.y) * (d.x - b.x);
      if (Math.abs(cr) < 1e-6) return false;
      if (!sign) sign = Math.sign(cr); else if (Math.sign(cr) !== sign) return false;
    }
    return true;
  }

  $('btnDetect').onclick = function () { if (cur) runDetect(); };
  $('cropRetake').onclick = function () { retake(); };
  $('btnFull').onclick = function () { if (cur) setFull(); };
  $('selRatio').onchange = function () { if (cur) { cur.ratio = +this.value; cur.qa = null; cur.qaKey = null; } };
  $('cropBack').onclick = function () {
    if (cur && cur.isNew) { call({ op: 'drop', key: cur.key }); cur = null; queue = []; }
    show(editingIndex >= 0 || cur ? 'edit' : 'home');
    if (!cur) show('home');
  };
  $('cropNext').onclick = function () {
    if (!cur || !cur.corners) return;
    if (!validQuad(cur.corners)) { toast('Sudutnya bersilangan. Atur ulang titiknya ya.'); return; }
    show('edit'); updatePreview();
  };

  // ---------- layar peningkatan ----------
  var prevUrl = null, prevBefore = null, pending = 0;
  function setModeButtons() {
    Array.prototype.forEach.call($('modes').children, function (b) { b.classList.toggle('on', b.dataset.mode === cur.mode); });
  }
  function rgbaToBlob(res, type, q) {
    var cv = document.createElement('canvas'); cv.width = res.w; cv.height = res.h;
    cv.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(res.buf), res.w, res.h), 0, 0);
    return new Promise(function (r) { cv.toBlob(function (b) { r({ blob: b, canvas: cv }); }, type, q); });
  }
  function updatePreview() {
    var my = ++pending;
    $('editBusy').hidden = false;
    $('editTitle').textContent = editingIndex >= 0 ? 'Halaman ' + (editingIndex + 1) : 'Halaman ' + (pages.length + 1);
    call({ op: 'process', key: cur.key, corners: cur.corners, ratio: cur.ratio, rot: cur.rot, mode: cur.mode, sharp: cur.sharp, contrast: cur.contrast, preview: true })
      .then(function (res) {
        if (my !== pending) return;
        if (cur.mode === 'auto') cur.mode = res.mode;
        setModeButtons();
        return rgbaToBlob(res, 'image/jpeg', 0.9).then(function (o) {
          if (my !== pending) return;
          if (prevUrl) URL.revokeObjectURL(prevUrl);
          prevUrl = URL.createObjectURL(o.blob); $('editImg').src = prevUrl;
          $('editBusy').hidden = true;
          loadBefore();
          runAssess(my);
        });
      }).catch(function (e) { console.error(e); $('editBusy').hidden = true; toast('Gagal memproses. Coba atur tepi lagi.'); });
  }
  // ---------- kejelasan foto: peringatan yang tidak memblokir ----------
  function runAssess(my) {
    if (!cur || cur.imported || cur.noQa || !cur.key) { renderQa(); return; }
    var key = JSON.stringify([cur.corners, cur.ratio || 0]);
    if (cur.qa && cur.qaKey === key) { renderQa(); return; }
    var target = cur;
    call({ op: 'assess', key: cur.key, corners: cur.corners, ratio: cur.ratio })
      .then(function (qa) { if (cur !== target) return; target.qa = qa; target.qaKey = key; target.qaSeen = {}; renderQa(); })
      .catch(function (e) { console.error(e); });
  }
  function retake() {
    if (!cur || !cur.isNew) return;
    call({ op: 'drop', key: cur.key }); cur = null; queue = []; show('home'); $('inCam').click();
  }
  function renderQa() {
    var box = $('qa'), q = cur && cur.qa, items = [];
    box.innerHTML = '';
    if (q) {
      var canRetake = cur.isNew;
      if ((q.blur === 'bad' || q.blur === 'soft') && !cur.qaSeen.blur) items.push({ k: 'blur', sev: q.blur === 'bad' ? 'bad' : 'warn', t: q.blur === 'bad' ? 'Foto buram' : 'Foto agak buram', s: 'Teks kecil bisa sulit dibaca. Tahan HP sampai fokus, lalu ambil lagi.', retake: canRetake });
      if (q.glare && !cur.qaSeen.glare) items.push({ k: 'glare', sev: 'warn', t: 'Ada pantulan cahaya', s: 'Bagian kertas terlalu terang dan tulisannya bisa hilang. Miringkan HP sedikit atau matikan lampu kilat.', retake: canRetake });
      if (q.dark && !cur.qaSeen.dark) items.push({ k: 'dark', sev: 'warn', t: 'Foto terlalu gelap', s: 'Cari tempat lebih terang lalu ambil lagi.', retake: canRetake });
      if (q.orient && q.orient.sideways && cur.rot % 2 === 0 && !cur.qaSeen.side) items.push({ k: 'side', sev: 'info', t: 'Teksnya tampak menyamping', s: 'Pilih arah putar sampai teks tegak.', rot: true });
    }
    items.slice(0, 2).forEach(function (it) {
      var d = document.createElement('div'); d.className = 'qa-item ' + it.sev;
      d.innerHTML = '<b class="qa-h"></b><span class="qa-s"></span><div class="qa-b"></div>';
      d.querySelector('.qa-h').textContent = it.t; d.querySelector('.qa-s').textContent = it.s || '';
      var b = d.querySelector('.qa-b');
      function btn(label, fn, alt) { var x = document.createElement('button'); x.type = 'button'; x.textContent = label; if (alt) x.className = 'alt'; x.onclick = fn; b.appendChild(x); }
      if (it.rot) {
        btn('Putar kiri', function () { cur.rot = (cur.rot + 3) % 4; cur.qaSeen.side = true; updatePreview(); });
        btn('Putar kanan', function () { cur.rot = (cur.rot + 1) % 4; cur.qaSeen.side = true; updatePreview(); });
        btn('Biarkan', function () { cur.qaSeen.side = true; renderQa(); }, true);
      } else {
        if (it.retake) btn('Foto ulang', retake);
        btn('Lanjutkan saja', function () { cur.qaSeen[it.k] = true; renderQa(); }, true);
      }
      box.appendChild(d);
    });
    box.hidden = !items.length;
  }
  Array.prototype.forEach.call($('modes').children, function (b) {
    b.onclick = function () { cur.mode = b.dataset.mode; setModeButtons(); updatePreview(); };
  });
  var deb;
  function slider(id, out, prop) {
    $(id).oninput = function () {
      cur[prop] = +this.value; $(out).textContent = (+this.value).toFixed(prop === 'sharp' ? 1 : 1);
      clearTimeout(deb); deb = setTimeout(updatePreview, 180);
    };
  }
  slider('rSharp', 'oSharp', 'sharp'); slider('rCon', 'oCon', 'contrast');
  $('rotL').onclick = function () { cur.rot = (cur.rot + 3) % 4; updatePreview(); };
  $('rotR').onclick = function () { cur.rot = (cur.rot + 1) % 4; updatePreview(); };
  // pembanding sebelum/sesudah: geser garis untuk melihat hasil diluruskan saja (kiri) dan hasil olahan (kanan)
  var cmpOn = false;
  function fitBox() {
    var st = $('editStage'), im = $('editImg'), box = $('imgBox');
    if (!im.naturalWidth) return;
    var s = Math.min((st.clientWidth - 32) / im.naturalWidth, (st.clientHeight - 32) / im.naturalHeight);
    box.style.width = Math.max(40, Math.round(im.naturalWidth * s)) + 'px';
    box.style.height = Math.max(40, Math.round(im.naturalHeight * s)) + 'px';
  }
  $('editImg').onload = fitBox; window.addEventListener('resize', fitBox);
  if (window.ResizeObserver) new ResizeObserver(fitBox).observe($('editStage'));
  function setCmp(p) {
    p = Math.max(0, Math.min(100, p));
    $('editBefore').style.clipPath = 'inset(0 ' + (100 - p) + '% 0 0)';
    $('cmpLine').style.left = p + '%'; $('cmpKnob').style.left = p + '%'; $('cmpRange').value = Math.round(p);
  }
  function loadBefore() {
    if (!cur || !cmpOn) return;
    var key = cur.key, c = cur;
    call({ op: 'process', key: key, corners: c.corners, ratio: c.ratio, rot: c.rot, mode: 'original', sharp: 0, contrast: 0, preview: true })
      .then(function (res) { return rgbaToBlob(res, 'image/jpeg', 0.85); })
      .then(function (o) {
        if (!cmpOn) return;
        if (prevBefore) URL.revokeObjectURL(prevBefore);
        prevBefore = URL.createObjectURL(o.blob); $('editBefore').src = prevBefore;
      }).catch(function (e) { console.error(e); });
  }
  function resetCmp() {
    cmpOn = false; $('cmpBtn').setAttribute('aria-pressed', 'false');
    $('editBefore').hidden = true; $('cmpUi').hidden = true; $('editBefore').removeAttribute('src');
    if (prevBefore) { URL.revokeObjectURL(prevBefore); prevBefore = null; }
  }
  $('cmpBtn').onclick = function () {
    cmpOn = !cmpOn; this.setAttribute('aria-pressed', String(cmpOn));
    $('editBefore').hidden = !cmpOn; $('cmpUi').hidden = !cmpOn;
    if (cmpOn) { setCmp(50); loadBefore(); }
  };
  var cmpDrag = false;
  function cmpFrom(e) { var r = $('imgBox').getBoundingClientRect(); setCmp((e.clientX - r.left) / r.width * 100); }
  $('imgBox').addEventListener('pointerdown', function (e) { if (!cmpOn) return; cmpDrag = true; this.setPointerCapture(e.pointerId); cmpFrom(e); e.preventDefault(); });
  $('imgBox').addEventListener('pointermove', function (e) { if (cmpDrag) cmpFrom(e); });
  ['pointerup', 'pointercancel'].forEach(function (t) { $('imgBox').addEventListener(t, function () { cmpDrag = false; }); });
  $('cmpRange').oninput = function () { setCmp(+this.value); };
  $('editBack').onclick = function () { show('crop'); };

  $('editSave').onclick = function () {
    $('editBusy').hidden = false; $('editBusy').querySelector('span').textContent = 'Menyimpan resolusi penuh…';
    var page = cur;
    call({ op: 'process', key: page.key, corners: page.corners, ratio: page.ratio, rot: page.rot, mode: page.mode, sharp: page.sharp, contrast: page.contrast, preview: false })
      .then(function (res) { return rgbaToBlob(res, 'image/jpeg', 0.95).then(function (o) { return { o: o, res: res }; }); })
      .then(function (x) {
        if (page.url) URL.revokeObjectURL(page.url);
        page.blob = x.o.blob; page.w = x.res.w; page.h = x.res.h; page.url = URL.createObjectURL(x.o.blob);
        page.q = page.qa && page.qa.blur !== 'unknown' ? page.qa.blur : (page.q || null);
        if (editingIndex >= 0) pages[editingIndex] = page; else pages.push(page);
        page.isNew = false;
        $('editBusy').hidden = true; $('editBusy').querySelector('span').textContent = 'Memproses…';
        saveAll(); renderPages();
        call({ op: 'trim', key: page.key });
        // hemat memori: simpan foto sumber hanya untuk 2 halaman terakhir
        var withSrc = pages.filter(function (q) { return q.key; });
        withSrc.slice(0, Math.max(0, withSrc.length - 2)).forEach(function (q) { call({ op: 'drop', key: q.key }); q.key = null; q.src = null; });
        cur = null; editingIndex = -1;
        show('home');
        toast('Halaman tersimpan. Tambah halaman lagi atau tekan Simpan.');
        nextFromQueue();
      }).catch(function (e) {
        console.error(e); $('editBusy').hidden = true;
        toast('Gagal menyimpan: memori HP mungkin penuh. Tutup aplikasi lain lalu coba lagi.', 4000);
      });
  };

  function openEdit(i) {
    var p = pages[i];
    if (!p.key) { // tanpa foto sumber (hasil gabung / sesi lama): buka lewat import.js
      if (window.__pindaiReopen) window.__pindaiReopen(i); else window.open(p.url, '_blank');
      return;
    }
    cur = p; editingIndex = i;
    $('rSharp').value = p.sharp; $('oSharp').textContent = (+p.sharp).toFixed(1);
    $('rCon').value = p.contrast; $('oCon').textContent = (+p.contrast).toFixed(1);
    $('selRatio').value = String(p.ratio || 0);
    show('edit'); updatePreview();
  }

  // ---------- daftar halaman ----------
  var ICON = {
    left: '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>',
    right: '<svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg>',
    del: '<svg viewBox="0 0 24 24"><path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/></svg>'
  };
  function renderPages() {
    var box = $('pages'); box.innerHTML = '';
    pages.forEach(function (p, i) {
      var d = document.createElement('div'); d.className = 'page';
      var qc = { ok: ['good', 'Tajam', 'M5 12l5 5 9-10'], soft: ['warn', 'Agak buram', 'M12 8v5M12 16.5v.5'], bad: ['bad', 'Buram', 'M12 8v5M12 16.5v.5'] }[p.q];
      d.innerHTML = '<span class="num">' + (i + 1) + '</span><div class="thumb"><img alt="Halaman ' + (i + 1) + '"></div>' +
        '<div class="meta"><b>Halaman ' + (i + 1) + '</b></div>' +
        (qc ? '<span class="chip ' + qc[0] + '"><svg viewBox="0 0 24 24"><path d="' + qc[2] + '"/></svg>' + qc[1] + '</span>' : '') +
        '<div class="row"><button data-a="l" title="Geser kiri" aria-label="Geser kiri">' + ICON.left + '</button><button data-a="d" title="Hapus" aria-label="Hapus halaman">' + ICON.del + '</button><button data-a="r" title="Geser kanan" aria-label="Geser kanan">' + ICON.right + '</button></div>';
      d.querySelector('img').src = p.url;
      d.querySelector('img').onclick = function () { openEdit(i); };
      d.querySelector('[data-a=l]').onclick = function () { if (i > 0) { pages.splice(i - 1, 0, pages.splice(i, 1)[0]); saveAll(); renderPages(); } };
      d.querySelector('[data-a=r]').onclick = function () { if (i < pages.length - 1) { pages.splice(i + 1, 0, pages.splice(i, 1)[0]); saveAll(); renderPages(); } };
      d.querySelector('[data-a=d]').onclick = function () {
        if (!confirm('Hapus halaman ' + (i + 1) + '?')) return;
        var p2 = pages.splice(i, 1)[0]; if (p2.key) call({ op: 'drop', key: p2.key });
        saveAll(); renderPages();
      };
      box.appendChild(d);
    });
    $('empty').style.display = pages.length ? 'none' : '';
    $('home').classList.toggle('has-pages', pages.length > 0);
    $('btnExport').disabled = !pages.length;
    $('btnClear').hidden = !pages.length;
    $('nPages').textContent = pages.length ? '(' + pages.length + ')' : '';
  }
  $('btnClear').onclick = function () {
    if (!confirm('Hapus semua halaman?')) return;
    pages.forEach(function (p) { if (p.key) call({ op: 'drop', key: p.key }); if (p.url) URL.revokeObjectURL(p.url); });
    pages = []; saveAll(); renderPages();
  };

  $('inCam').onchange = function () { onFiles(this.files); this.value = ''; };
  $('inGal').onchange = function () { onFiles(this.files); this.value = ''; };

  // ---------- ekspor ----------
  var fmt = 'pdf';
  Array.prototype.forEach.call($('segFmt').children, function (b) {
    b.onclick = function () { fmt = b.dataset.v; Array.prototype.forEach.call($('segFmt').children, function (x) { x.classList.toggle('on', x === b); }); };
  });
  $('fLimit').onchange = function () { $('customWrap').hidden = this.value !== 'c'; };
  $('btnExport').onclick = function () { $('results').innerHTML = ''; $('sheet').hidden = false; };
  $('sheetClose').onclick = function () { $('sheet').hidden = true; };
  $('sheet').addEventListener('click', function (e) { if (e.target === $('sheet')) $('sheet').hidden = true; });

  function blobToImage(blob) {
    if (window.createImageBitmap) return createImageBitmap(blob);
    return new Promise(function (res, rej) { var i = new Image(); i.onload = function () { res(i); }; i.onerror = rej; i.src = URL.createObjectURL(blob); });
  }
  function encode(img, scale, q) {
    var w = Math.max(1, Math.round(img.width * scale)), h = Math.max(1, Math.round(img.height * scale));
    var cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    var c = cv.getContext('2d'); c.fillStyle = '#fff'; c.fillRect(0, 0, w, h); c.imageSmoothingQuality = 'high';
    c.drawImage(img, 0, 0, w, h);
    return new Promise(function (r) { cv.toBlob(function (b) { r({ blob: b, w: w, h: h }); }, 'image/jpeg', q); });
  }
  // cari kualitas JPEG tertinggi yang muat di target byte; kalau kualitas jadi terlalu rendah
  // (teks kotor), resolusi dikecilkan sedikit lalu dicoba lagi
  function fitJpeg(img, target) {
    if (!target) return encode(img, 1, 0.93);
    var scales = [1, 0.85, 0.72, 0.6, 0.5, 0.42, 0.35, 0.28], si = 0, fallback = null;
    function search(scale) {
      var lo = 0.35, hi = 0.93, best = null, n = 0;
      function step() {
        if (n++ >= 6) return Promise.resolve(best);
        var q = (lo + hi) / 2;
        return encode(img, scale, q).then(function (r) {
          if (r.blob.size <= target) { r.q = q; best = r; lo = q; } else hi = q;
          return step();
        });
      }
      return encode(img, scale, 0.93).then(function (r) { if (r.blob.size <= target) { r.q = 0.93; return r; } return step(); });
    }
    function next() {
      var scale = scales[si++];
      return search(scale).then(function (r) {
        var nextLong = Math.max(img.width, img.height) * (scales[si] || 0);
        if (r && (r.q >= 0.6 || nextLong < 1100)) return r;
        if (r && !fallback) fallback = r;
        if (si >= scales.length) return fallback || encode(img, scale, 0.3);
        return next();
      });
    }
    return next();
  }

  function makePdf(images, pageSizes) {
    // images: [{bytes:Uint8Array, w, h}] JPEG; pageSizes: [{pw, ph}] dalam point
    var enc = new TextEncoder(), parts = [], offs = [], len = 0;
    function add(x) { var b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); len += b.length; }
    var n = images.length, objs = 2 + n * 3;
    add('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
    function obj(num, body) { offs[num] = len; add(num + ' 0 obj\n'); body(); add('\nendobj\n'); }
    obj(1, function () { add('<< /Type /Catalog /Pages 2 0 R >>'); });
    var kids = []; for (var i = 0; i < n; i++) kids.push((3 + i * 3) + ' 0 R');
    obj(2, function () { add('<< /Type /Pages /Count ' + n + ' /Kids [' + kids.join(' ') + '] >>'); });
    images.forEach(function (im, i) {
      var pn = 3 + i * 3, inum = pn + 1, cnum = pn + 2, ps = pageSizes[i];
      var pw = ps.pw.toFixed(2), ph = ps.ph.toFixed(2);
      obj(pn, function () { add('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + pw + ' ' + ph + '] /Resources << /XObject << /Im' + i + ' ' + inum + ' 0 R >> >> /Contents ' + cnum + ' 0 R >>'); });
      obj(inum, function () {
        add('<< /Type /XObject /Subtype /Image /Width ' + im.w + ' /Height ' + im.h + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + im.bytes.length + ' >>\nstream\n');
        add(im.bytes); add('\nendstream');
      });
      var content = 'q ' + pw + ' 0 0 ' + ph + ' 0 0 cm /Im' + i + ' Do Q';
      obj(cnum, function () { add('<< /Length ' + content.length + ' >>\nstream\n' + content + '\nendstream'); });
    });
    var xref = len;
    var x = 'xref\n0 ' + (objs + 1) + '\n0000000000 65535 f \n';
    for (var k = 1; k <= objs; k++) x += String(offs[k]).padStart(10, '0') + ' 00000 n \n';
    add(x + 'trailer\n<< /Size ' + (objs + 1) + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF');
    return new Blob(parts, { type: 'application/pdf' });
  }
  function pageSize(p, w, h) {
    // ukuran fisik: KTP 85,6x54 mm; selain itu lebar A4 (210 mm) untuk tegak, tinggi A4 untuk mendatar
    var mm = 72 / 25.4, r = w / h;
    if (p.ratio && Math.abs(p.ratio - 1.5852) < 0.01) {
      return r >= 1 ? { pw: 85.6 * mm, ph: 85.6 * mm / r } : { pw: 54 * mm, ph: 54 * mm / r };
    }
    if (p.ratio && (Math.abs(p.ratio - 0.6667) < 0.01 || Math.abs(p.ratio - 0.75) < 0.01)) {
      return { pw: 40 * mm, ph: 40 * mm / r };
    }
    return r <= 1 ? { pw: 210 * mm, ph: 210 * mm / r } : { pw: 210 * mm * r, ph: 210 * mm };
  }
  function kb(n) { return n >= 1024 * 1024 ? (n / 1048576).toFixed(2).replace('.', ',') + ' MB' : Math.round(n / 1024) + ' KB'; }
  function safeName(s) { return (s || 'dokumen').trim().replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, '_').slice(0, 80) || 'dokumen'; }

  function addResult(blob, name) {
    var url = URL.createObjectURL(blob), d = document.createElement('div'); d.className = 'res';
    d.innerHTML = '<div class="meta"><b></b><span></span></div><a download>Unduh</a>';
    d.querySelector('b').textContent = name;
    d.querySelector('span').textContent = kb(blob.size) + (blob.type === 'application/pdf' ? ' · PDF' : ' · JPG');
    var a = d.querySelector('a'); a.href = url; a.download = name;
    try {
      var file = new File([blob], name, { type: blob.type });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        var b = document.createElement('button'); b.className = 'alt'; b.textContent = 'Bagikan';
        b.onclick = function () { navigator.share({ files: [file], title: name }).catch(function () {}); };
        d.appendChild(b);
      }
    } catch (e) {}
    $('results').appendChild(d);
  }

  $('btnMake').onclick = function () {
    if (!pages.length) return;
    var lim = $('fLimit').value, limKB = lim === 'c' ? +$('fCustom').value : +lim;
    var target = limKB ? Math.floor(limKB * 1024 * 0.97) : 0; // sisakan 3%
    var name = safeName($('fName').value), btn = $('btnMake');
    btn.disabled = true; btn.textContent = 'Membuat file…'; $('results').innerHTML = '';
    var done = function () { btn.disabled = false; btn.textContent = 'Buat file'; };
    var areas = pages.map(function (p) { return p.w * p.h; }), area = areas.reduce(function (a, b) { return a + b; }, 0);
    function encodePage(i, t) {
      return blobToImage(pages[i].blob).then(function (img) {
        return fitJpeg(img, t).then(function (r) { if (img.close) img.close(); return r; });
      });
    }
    var work;
    if (fmt === 'jpg') {
      work = pages.reduce(function (chain, p, i) {
        return chain.then(function () { return encodePage(i, target); }).then(function (r) {
          addResult(r.blob, name + (pages.length > 1 ? '_' + (i + 1) : '') + '.jpg');
          if (target && r.blob.size > target) toast('Halaman ' + (i + 1) + ' masih di atas batas. Coba mode Hitam putih.', 4000);
        });
      }, Promise.resolve());
    } else {
      // PDF: bagi anggaran per halaman sesuai luas gambar
      var overhead = 1500 + 700 * pages.length;
      var build = function (factor) {
        var ims = [];
        return pages.reduce(function (chain, p, i) {
          return chain.then(function () {
            var t = target ? Math.max(15000, (target - overhead) * (areas[i] / area) * factor) : 0;
            return encodePage(i, t);
          }).then(function (r) { return r.blob.arrayBuffer().then(function (b) { ims.push({ bytes: new Uint8Array(b), w: r.w, h: r.h }); }); });
        }, Promise.resolve()).then(function () {
          return makePdf(ims, ims.map(function (im, i) { return pageSize(pages[i], im.w, im.h); }));
        });
      };
      work = build(1).then(function (pdf) {
        if (target && pdf.size > target) return build(0.8);
        return pdf;
      }).then(function (pdf) {
        addResult(pdf, name + '.pdf');
        if (target && pdf.size > target) toast('PDF masih di atas batas. Kurangi halaman atau pakai mode Hitam putih.', 4500);
      });
    }
    work.then(done).catch(function (e) { console.error(e); toast('Gagal membuat file: ' + e.message, 4000); done(); });
  };

  // dipakai import.js dan export.js
  window.__P = {
    pages: function () { return pages; }, uid: uid,
    close: function () { cur = null; editingIndex = -1; show('home'); }, save: saveAll, render: renderPages, toast: toast, call: call,
    openEdit: function (i) {
      var p = pages[i]; cur = p; editingIndex = i;
      $('rSharp').value = p.sharp; $('oSharp').textContent = (+p.sharp).toFixed(1);
      $('rCon').value = p.contrast; $('oCon').textContent = (+p.contrast).toFixed(1);
      $('selRatio').value = String(p.ratio || 0);
      show('edit'); updatePreview();
    }
  };

  // ---------- mulai ----------
  loadAll();
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(function () {});
  }
})();
