/* Sentuhan tampilan: pilihan batas ukuran sebagai tombol, keterangan tiap mode. */
(function () {
  'use strict';
  var sel = document.getElementById('fLimit');
  if (sel) {
    var label = sel.parentNode, wrap = document.createElement('div');
    wrap.className = 'chips';
    [['100', '100 KB'], ['200', '200 KB'], ['300', '300 KB'], ['500', '500 KB'], ['1024', '1 MB'], ['2048', '2 MB'], ['0', 'Tanpa batas'], ['c', 'Lainnya…']].forEach(function (o) {
      var b = document.createElement('button'); b.type = 'button'; b.textContent = o[1]; b.dataset.v = o[0];
      b.onclick = function () { sel.value = o[0]; sel.dispatchEvent(new Event('change')); sync(); };
      wrap.appendChild(b);
    });
    label.parentNode.insertBefore(wrap, label.nextSibling);
    sel.classList.add('vh');
    var sync = function () { Array.prototype.forEach.call(wrap.children, function (b) { b.classList.toggle('on', b.dataset.v === sel.value); }); };
    sel.addEventListener('change', sync); sync();
  }
  var modes = document.getElementById('modes');
  if (modes) {
    var hints = { magic: 'Kertas putih bersih, teks tegas. Cocok untuk surat, ijazah, transkrip.', color: 'Warna asli tetap. Cocok untuk KTP, foto, sertifikat berwarna.', gray: 'Abu-abu rapi tanpa warna.', bw: 'Hitam putih tajam, ukuran file paling kecil.', original: 'Hanya diluruskan, tanpa pengolahan.' };
    var hint = document.createElement('div'); hint.className = 'modehint';
    modes.parentNode.insertBefore(hint, modes.nextSibling);
    var upd = function () { var on = modes.querySelector('.on'); hint.textContent = on ? hints[on.dataset.mode] || '' : ''; };
    new MutationObserver(upd).observe(modes, { subtree: true, attributes: true, attributeFilter: ['class'] }); upd();
  }
  // layar edit: panah kembali ke daftar (konfirmasi bila halaman belum disimpan)
  var P = window.__P, close = document.getElementById('editClose');
  if (P && close) {
    close.onclick = function () {
      var m = /(\d+)/.exec(document.getElementById('editTitle').textContent), n = m ? +m[1] : 0;
      var isNew = n > P.pages().length;
      if (isNew && !confirm('Halaman ini belum disimpan. Buang?')) return;
      P.close();
    };
  }
})();
