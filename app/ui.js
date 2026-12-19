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
  // layar edit: tombol Kembali ke daftar, dan Atur tepi pindah ke baris alat
  var P = window.__P, back = document.getElementById('editBack'), tools = document.querySelector('#edit .tools');
  if (P && back && tools) {
    var tb = document.createElement('button'); tb.className = 'tool'; tb.type = 'button';
    tb.innerHTML = '<svg viewBox="0 0 24 24"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/></svg>Atur tepi';
    tb.onclick = function () { back.click(); };
    tools.insertBefore(tb, tools.firstChild);
    var kb = back.cloneNode(false); kb.id = 'editClose'; kb.textContent = '‹ Daftar';
    back.parentNode.replaceChild(kb, back); back.hidden = true; document.body.appendChild(back);
    kb.onclick = function () {
      var m = /(\d+)/.exec(document.getElementById('editTitle').textContent), n = m ? +m[1] : 0;
      var isNew = n > P.pages().length;
      if (isNew && !confirm('Halaman ini belum disimpan. Buang?')) return;
      P.close();
    };
  }
})();
