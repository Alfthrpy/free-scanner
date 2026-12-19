/* Gabung file: tambah PDF atau gambar yang sudah ada sebagai halaman, lalu
   bisa diurutkan, dihapus, diberi mode (mis. Hitam putih) dan dikompres saat Simpan.
   Semua diproses di HP. Pustaka pdf.js (Mozilla, Apache-2.0) dimuat hanya saat membuka PDF. */
(function () {
  'use strict';
  var P = window.__P;
  if (!P) return;
  var PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/legacy/build/';
  var MAX = 2600; // sisi terpanjang hasil render (~300 dpi untuk A4)
  var lib = null;

  function pdfLib() {
    if (lib) return lib;
    lib = import(PDFJS + 'pdf.min.mjs').then(function (m) {
      m.GlobalWorkerOptions.workerSrc = PDFJS + 'pdf.worker.min.mjs';
      return m;
    }).catch(function (e) { lib = null; throw e; });
    return lib;
  }
  function canvasBlob(cv, q) {
    return new Promise(function (r) { cv.toBlob(r, 'image/jpeg', q || 0.92); });
  }
  function addPage(blob, w, h) {
    P.pages().push({ id: P.uid(), blob: blob, w: w, h: h, url: URL.createObjectURL(blob), ratio: 0, rot: 0, mode: 'original', sharp: 0, contrast: 0, imported: true });
  }

  function addImage(file) {
    var load = window.createImageBitmap
      ? createImageBitmap(file, { imageOrientation: 'from-image' }).catch(function () { return createImageBitmap(file); })
      : new Promise(function (res, rej) { var i = new Image(); i.onload = function () { res(i); }; i.onerror = rej; i.src = URL.createObjectURL(file); });
    return load.then(function (img) {
      var iw = img.width || img.naturalWidth, ih = img.height || img.naturalHeight;
      var s = Math.min(1, MAX / Math.max(iw, ih)), w = Math.round(iw * s), h = Math.round(ih * s);
      var cv = document.createElement('canvas'); cv.width = w; cv.height = h;
      var c = cv.getContext('2d'); c.fillStyle = '#fff'; c.fillRect(0, 0, w, h); c.imageSmoothingQuality = 'high';
      c.drawImage(img, 0, 0, w, h); if (img.close) img.close();
      return canvasBlob(cv).then(function (b) { addPage(b, w, h); return 1; });
    });
  }

  function addPdf(file, progress) {
    return Promise.all([pdfLib(), file.arrayBuffer()]).then(function (x) {
      return x[0].getDocument({ data: new Uint8Array(x[1]) }).promise;
    }).then(function (doc) {
      var n = doc.numPages, i = 0;
      function next() {
        if (++i > n) { doc.destroy(); return n; }
        progress(i, n);
        return doc.getPage(i).then(function (pg) {
          var v1 = pg.getViewport({ scale: 1 });
          var sc = Math.min(MAX / Math.max(v1.width, v1.height), 300 / 72);
          var vp = pg.getViewport({ scale: sc });
          var cv = document.createElement('canvas'); cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
          var c = cv.getContext('2d'); c.fillStyle = '#fff'; c.fillRect(0, 0, cv.width, cv.height);
          return pg.render({ canvasContext: c, viewport: vp }).promise.then(function () {
            pg.cleanup();
            return canvasBlob(cv);
          }).then(function (b) { addPage(b, cv.width, cv.height); cv.width = cv.height = 1; return next(); });
        });
      }
      return next();
    });
  }

  var busy = document.getElementById('importBusy'), busyText = busy.querySelector('span');
  function run(files) {
    var total = 0, chain = Promise.resolve();
    busy.hidden = false;
    files.forEach(function (f) {
      chain = chain.then(function () {
        var isPdf = f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
        busyText.textContent = 'Membuka ' + f.name + '…';
        var job = isPdf
          ? addPdf(f, function (i, n) { busyText.textContent = f.name + ': halaman ' + i + ' dari ' + n; })
          : addImage(f);
        return job.then(function (k) { total += k; }).catch(function (e) {
          console.error(e);
          var msg = String(e && (e.name || e.message) || e);
          if (/Password/i.test(msg)) P.toast(f.name + ' dikunci kata sandi, buka kuncinya dulu.', 4500);
          else if (isPdf && !lib) P.toast('Pembaca PDF belum bisa dimuat. Cek internet lalu coba lagi.', 4500);
          else P.toast(f.name + ' tidak bisa dibuka.', 4000);
        });
      });
    });
    return chain.then(function () {
      busy.hidden = true;
      if (total) { P.save(); P.render(); P.toast(total + ' halaman ditambahkan. Urutkan, lalu tekan Simpan.', 3500); }
    });
  }
  document.getElementById('inFile').onchange = function () {
    var files = Array.prototype.slice.call(this.files || []); this.value = '';
    if (files.length) run(files);
  };

  // Buka halaman yang tidak punya foto sumber (hasil gabung atau dari sesi lama) di layar edit
  window.__pindaiReopen = function (i) {
    var p = P.pages()[i];
    if (!p || !p.blob) return;
    busy.hidden = false; busyText.textContent = 'Membuka halaman…';
    createImageBitmap(p.blob).then(function (img) {
      var w = img.width, h = img.height;
      var cv = document.createElement('canvas'); cv.width = w; cv.height = h;
      var c = cv.getContext('2d', { willReadFrequently: true }); c.drawImage(img, 0, 0); img.close();
      var data = c.getImageData(0, 0, w, h);
      var k = Math.min(1, 1600 / Math.max(w, h)), dv = cv;
      if (k < 1) {
        dv = document.createElement('canvas'); dv.width = Math.round(w * k); dv.height = Math.round(h * k);
        dv.getContext('2d').drawImage(cv, 0, 0, dv.width, dv.height); cv.width = cv.height = 1;
      }
      var key = P.uid();
      return P.call({ op: 'load', key: key, buf: data.data.buffer, w: w, h: h }, [data.data.buffer]).then(function () {
        p.key = key; p.src = { w: w, h: h, canvas: dv, k: dv.width / w };
        p.corners = [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }];
        p.rot = 0; p.mode = 'original'; p.sharp = 0; p.contrast = 0; p.ratio = p.ratio || 0; p.noQa = true;
        busy.hidden = true;
        P.openEdit(i);
      });
    }).catch(function (e) { console.error(e); busy.hidden = true; P.toast('Halaman tidak bisa dibuka.'); });
  };
})();
