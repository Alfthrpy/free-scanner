/* Ekspor PDF/JPG dengan batas ukuran. Halaman hitam putih disimpan sebagai
   gambar 1-bit terkompres (jauh lebih kecil dari JPEG, teks tetap tajam). */
(function () {
  'use strict';
  var P = window.__P;
  if (!P) return;
  var $ = function (id) { return document.getElementById(id); };

  function loadImg(blob) {
    if (window.createImageBitmap) return createImageBitmap(blob);
    return new Promise(function (res, rej) { var i = new Image(); i.onload = function () { res(i); }; i.onerror = rej; i.src = URL.createObjectURL(blob); });
  }
  function draw(img, scale) {
    var w = Math.max(1, Math.round(img.width * scale)), h = Math.max(1, Math.round(img.height * scale));
    var cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    var c = cv.getContext('2d', { willReadFrequently: true }); c.fillStyle = '#fff'; c.fillRect(0, 0, w, h);
    c.imageSmoothingQuality = 'high'; c.drawImage(img, 0, 0, w, h);
    return cv;
  }
  function jpeg(img, scale, q) {
    var cv = draw(img, scale);
    return new Promise(function (r) { cv.toBlob(function (b) { r({ blob: b, w: cv.width, h: cv.height, q: q, kind: 'jpeg' }); cv.width = cv.height = 1; }, 'image/jpeg', q); });
  }
  // kualitas setinggi mungkin di bawah target; kalau kualitas jadi terlalu rendah, kecilkan resolusi
  function fitJpeg(img, target) {
    if (!target) return jpeg(img, 1, 0.93);
    var scales = [1, 0.85, 0.72, 0.6, 0.5, 0.42, 0.35, 0.28], si = 0, fallback = null;
    function search(scale) {
      var lo = 0.35, hi = 0.93, best = null, n = 0;
      function step() {
        if (n++ >= 6) return Promise.resolve(best);
        var q = (lo + hi) / 2;
        return jpeg(img, scale, q).then(function (r) { if (r.blob.size <= target) { best = r; lo = q; } else hi = q; return step(); });
      }
      return jpeg(img, scale, 0.93).then(function (r) { return r.blob.size <= target ? r : step(); });
    }
    function next() {
      var scale = scales[si++];
      return search(scale).then(function (r) {
        var nextLong = Math.max(img.width, img.height) * (scales[si] || 0);
        if (r && (r.q >= 0.6 || nextLong < 1100)) return r;
        if (r && !fallback) fallback = r;
        if (si >= scales.length) return fallback || jpeg(img, scale, 0.3);
        return next();
      });
    }
    return next();
  }

  // apakah halaman pada dasarnya hitam putih (tanpa abu-abu dan warna)
  function isBinary(img) {
    var cv = draw(img, Math.min(1, 500 / Math.max(img.width, img.height)));
    var d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data, mid = 0, col = 0, n = d.length / 4;
    for (var i = 0; i < d.length; i += 4) {
      var r = d[i], g = d[i + 1], b = d[i + 2], mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      if (mx - mn > 40) col++;
      var y = 0.299 * r + 0.587 * g + 0.114 * b;
      if (y > 60 && y < 200) mid++;
    }
    return col / n < 0.004 && mid / n < 0.06;
  }
  function deflate(u8) {
    var cs = new CompressionStream('deflate'), w = cs.writable.getWriter();
    w.write(u8); w.close();
    return new Response(cs.readable).arrayBuffer().then(function (b) { return new Uint8Array(b); });
  }
  // gambar 1-bit (0 = hitam, 1 = putih), dikompres Flate
  function bits(img, scale) {
    var cv = draw(img, scale), w = cv.width, h = cv.height;
    var d = cv.getContext('2d').getImageData(0, 0, w, h).data, rb = (w + 7) >> 3, out = new Uint8Array(rb * h);
    for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) {
      var k = (y * w + x) * 4;
      if (0.299 * d[k] + 0.587 * d[k + 1] + 0.114 * d[k + 2] >= 140) out[y * rb + (x >> 3)] |= 0x80 >> (x & 7);
    }
    cv.width = cv.height = 1;
    return deflate(out).then(function (z) { return { kind: 'bits', bytes: z, w: w, h: h, size: z.length, scale: scale }; });
  }

  function makePdf(ims, sizes) {
    var enc = new TextEncoder(), parts = [], offs = [], len = 0;
    function add(x) { var b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); len += b.length; }
    var n = ims.length, objs = 2 + n * 3;
    add('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
    function obj(num, body) { offs[num] = len; add(num + ' 0 obj\n'); body(); add('\nendobj\n'); }
    obj(1, function () { add('<< /Type /Catalog /Pages 2 0 R >>'); });
    var kids = []; for (var i = 0; i < n; i++) kids.push((3 + i * 3) + ' 0 R');
    obj(2, function () { add('<< /Type /Pages /Count ' + n + ' /Kids [' + kids.join(' ') + '] >>'); });
    ims.forEach(function (im, i) {
      var pn = 3 + i * 3, inum = pn + 1, cnum = pn + 2, pw = sizes[i].pw.toFixed(2), ph = sizes[i].ph.toFixed(2);
      obj(pn, function () { add('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + pw + ' ' + ph + '] /Resources << /XObject << /Im' + i + ' ' + inum + ' 0 R >> >> /Contents ' + cnum + ' 0 R >>'); });
      obj(inum, function () {
        var head = im.kind === 'bits'
          ? '/ColorSpace /DeviceGray /BitsPerComponent 1 /Filter /FlateDecode'
          : '/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode';
        add('<< /Type /XObject /Subtype /Image /Width ' + im.w + ' /Height ' + im.h + ' ' + head + ' /Length ' + im.bytes.length + ' >>\nstream\n');
        add(im.bytes); add('\nendstream');
      });
      var content = 'q ' + pw + ' 0 0 ' + ph + ' 0 0 cm /Im' + i + ' Do Q';
      obj(cnum, function () { add('<< /Length ' + content.length + ' >>\nstream\n' + content + '\nendstream'); });
    });
    var xref = len, x = 'xref\n0 ' + (objs + 1) + '\n0000000000 65535 f \n';
    for (var k = 1; k <= objs; k++) x += String(offs[k]).padStart(10, '0') + ' 00000 n \n';
    add(x + 'trailer\n<< /Size ' + (objs + 1) + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF');
    return new Blob(parts, { type: 'application/pdf' });
  }
  function pageSize(p, w, h) {
    var mm = 72 / 25.4, r = w / h;
    if (p.ratio && Math.abs(p.ratio - 1.5852) < 0.01) return r >= 1 ? { pw: 85.6 * mm, ph: 85.6 * mm / r } : { pw: 54 * mm, ph: 54 * mm / r };
    if (p.ratio && (Math.abs(p.ratio - 0.6667) < 0.01 || Math.abs(p.ratio - 0.75) < 0.01)) return { pw: 40 * mm, ph: 40 * mm / r };
    return r <= 1 ? { pw: 210 * mm, ph: 210 * mm / r } : { pw: 210 * mm * r, ph: 210 * mm };
  }
  function kb(n) { return n >= 1048576 ? (n / 1048576).toFixed(2).replace('.', ',') + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB'; }
  function safeName(s) { return (s || 'dokumen').trim().replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, '_').slice(0, 80) || 'dokumen'; }
  var CHIP_ICON = { good: 'M5 12l5 5 9-10', warn: 'M12 8v5M12 16.5v.5', bad: 'M7 7l10 10M17 7L7 17' };
  var CHIP_TXT = { good: 'Aman', warn: 'Mepet', bad: 'Melebihi batas' };
  // kartu hasil: vonis ukuran terhadap batas (Aman <= 85%, Mepet sampai batas, Melebihi di atasnya)
  function addResult(blob, name, note, opt) {
    opt = opt || {};
    var url = URL.createObjectURL(blob), d = document.createElement('div'), size = blob.size, limit = opt.limit || 0;
    var st = !limit ? null : size > limit ? 'bad' : size > limit * 0.85 ? 'warn' : 'good';
    d.className = 'res' + (st === 'bad' || st === 'warn' ? ' ' + st : '');
    var sub = !limit ? 'Tanpa batas ukuran' : size > limit ? 'Lewat ' + kb(size - limit) + ' dari batas ' + kb(limit) : 'Sisa ' + kb(limit - size) + ' dari batas ' + kb(limit);
    var parts = opt.parts && opt.parts.length ? opt.parts : [{ label: '', size: size }];
    var scale = Math.max(limit, size) || 1;
    d.innerHTML = '<div class="top"><div><div class="big"></div><div class="sub"></div></div></div><div class="gauge"></div><div class="name"></div><div class="sub fmt"></div><div class="acts"><a download>Unduh</a></div>';
    d.querySelector('.big').textContent = kb(size);
    d.querySelector('.sub').textContent = sub;
    if (st) {
      var chip = document.createElement('span'); chip.className = 'chip ' + st;
      chip.innerHTML = '<svg viewBox="0 0 24 24"><path d="' + CHIP_ICON[st] + '"/></svg>';
      chip.appendChild(document.createTextNode(CHIP_TXT[st])); d.querySelector('.top').appendChild(chip);
    }
    var g = d.querySelector('.gauge');
    parts.forEach(function (p) { var i = document.createElement('i'); i.style.width = (p.size / scale * 100).toFixed(2) + '%'; g.appendChild(i); });
    if (limit) {
      var m = document.createElement('span'); m.className = 'lim'; m.style.left = (limit / scale * 100).toFixed(2) + '%'; g.appendChild(m);
      var lb = document.createElement('div'); lb.className = 'limlbl'; lb.textContent = 'batas ' + kb(limit); g.parentNode.insertBefore(lb, g.nextSibling);
    }
    if (opt.parts && opt.parts.length > 1) {
      var ul = document.createElement('ul');
      opt.parts.forEach(function (p) { var li = document.createElement('li'), a = document.createElement('span'), b = document.createElement('span'); a.textContent = p.label; b.textContent = kb(p.size); li.appendChild(a); li.appendChild(b); ul.appendChild(li); });
      d.insertBefore(ul, d.querySelector('.name'));
    }
    d.querySelector('.name').textContent = name;
    d.querySelector('.fmt').textContent = (blob.type === 'application/pdf' ? 'PDF' : 'JPG') + (note ? ' · ' + note : '');
    var acts = d.querySelector('.acts'), a = acts.querySelector('a'); a.href = url; a.download = name;
    try {
      var file = new File([blob], name, { type: blob.type });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        var b = document.createElement('button'); b.className = 'alt'; b.textContent = 'Bagikan';
        b.onclick = function () { navigator.share({ files: [file], title: name }).catch(function () {}); };
        acts.appendChild(b);
      }
    } catch (e) {}
    $('results').appendChild(d);
  }

  function seq(list, fn) {
    var out = [];
    return list.reduce(function (ch, x, i) { return ch.then(function () { return fn(x, i); }).then(function (r) { out[i] = r; }); }, Promise.resolve()).then(function () { return out; });
  }

  function buildPdf(pages, target) {
    var info = [], dpiNote = '';
    // 1) baca tiap halaman, tentukan jenis, kodekan halaman hitam putih sebagai 1-bit
    return seq(pages, function (p) {
      return loadImg(p.blob).then(function (img) {
        var bin = p.mode === 'bw' || (p.imported && isBinary(img));
        var it = { p: p, img: img, area: img.width * img.height, bin: bin };
        info.push(it);
        if (!bin) return;
        var s0 = Math.min(1, 2480 / Math.max(img.width, img.height));
        return bits(img, s0).then(function (r) { it.enc = r; });
      });
    }).then(function () {
      var overhead = 1500 + 700 * pages.length, jpgs = info.filter(function (x) { return !x.bin; });
      var jArea = jpgs.reduce(function (a, x) { return a + x.area; }, 0);
      function bitsTotal() { return info.reduce(function (a, x) { return a + (x.bin ? x.enc.size : 0); }, 0); }
      // 2) kalau halaman hitam putih saja sudah terlalu besar, kecilkan resolusinya
      function shrinkBits() {
        if (!target) return Promise.resolve();
        var room = target - overhead - jpgs.length * 25000;
        if (bitsTotal() <= room) return Promise.resolve();
        var big = info.filter(function (x) { return x.bin && Math.max(x.enc.w, x.enc.h) > 1100; });
        if (!big.length) return Promise.resolve();
        return seq(big, function (x) { return bits(x.img, x.enc.scale * 0.85).then(function (r) { x.enc = r; }); }).then(shrinkBits);
      }
      return shrinkBits().then(function () {
        // 3) sisa anggaran dibagi ke halaman berwarna/abu-abu sesuai luasnya
        function encodeJpgs(factor) {
          var budget = target ? Math.max(15000 * jpgs.length, target - overhead - bitsTotal()) : 0;
          return seq(jpgs, function (x) {
            var t = target ? Math.max(15000, budget * (x.area / jArea) * factor) : 0;
            return fitJpeg(x.img, t).then(function (r) {
              return r.blob.arrayBuffer().then(function (b) { x.enc = { kind: 'jpeg', bytes: new Uint8Array(b), w: r.w, h: r.h, size: b.byteLength }; });
            });
          });
        }
        function assemble() {
          var ims = info.map(function (x) { return x.enc; });
          return makePdf(ims, info.map(function (x) { return pageSize(x.p, x.img.width, x.img.height); }));
        }
        var tries = 0;
        function attempt(factor) {
          return encodeJpgs(factor).then(function () {
            var pdf = assemble();
            if (target && pdf.size > target && tries++ < 3 && jpgs.length) return attempt(factor * 0.82);
            return pdf;
          });
        }
        return attempt(1);
      });
    }).then(function (pdf) {
      var nb = info.filter(function (x) { return x.bin; }).length;
      info.forEach(function (x) { if (x.img.close) x.img.close(); });
      return { pdf: pdf, note: nb ? nb + ' hlm hitam putih dipadatkan' : '', parts: info.map(function (x, i) { return { label: 'Hal. ' + (i + 1), size: x.enc.size }; }) };
    });
  }

  $('btnMake').onclick = function () {
    var pages = P.selected ? P.selected() : P.pages();
    if (!pages.length) return;
    var lim = $('fLimit').value, limKB = lim === 'c' ? +$('fCustom').value : +lim;
    var target = limKB ? Math.floor(limKB * 1024 * 0.97) : 0;
    var name = safeName($('fName').value), btn = $('btnMake');
    var on = document.querySelector('#segFmt button.on'), fmt = on ? on.dataset.v : 'pdf';
    btn.disabled = true; btn.textContent = 'Membuat file…'; $('results').innerHTML = '';
    var done = function () { btn.disabled = false; btn.textContent = 'Buat file'; };
    var work;
    if (fmt === 'jpg') {
      work = seq(pages, function (p, i) {
        return loadImg(p.blob).then(function (img) {
          return fitJpeg(img, target).then(function (r) {
            if (img.close) img.close();
            addResult(r.blob, name + (pages.length > 1 ? '_' + (i + 1) : '') + '.jpg', '', { limit: limKB * 1024 });
            if (target && r.blob.size > target) P.toast('Halaman ' + (i + 1) + ' masih di atas batas. Coba mode Hitam putih.', 4000);
          });
        });
      });
    } else {
      work = buildPdf(pages, target).then(function (r) {
        addResult(r.pdf, name + '.pdf', r.note, { limit: limKB * 1024, parts: r.parts });
        if (target && r.pdf.size > target) P.toast('PDF masih di atas batas. Kurangi halaman atau pakai mode Hitam putih.', 4500);
      });
    }
    work.then(done).catch(function (e) { console.error(e); P.toast('Gagal membuat file: ' + e.message, 4000); done(); });
  };
})();
