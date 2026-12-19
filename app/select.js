/* Pilih halaman yang mau disimpan. Halaman yang tidak dipilih tetap ada di daftar,
   jadi bisa disimpan jadi file lain (mis. KTP sendiri, ijazah sendiri) tanpa scan ulang. */
(function () {
  'use strict';
  var P = window.__P;
  if (!P) return;
  var box = document.getElementById('pages'), btn = document.getElementById('btnExport'), cnt = document.getElementById('nPages');
  function isSel(p) { return p.sel !== false; }
  P.selected = function () { return P.pages().filter(isSel); };

  var bar = document.createElement('div');
  bar.className = 'selbar'; bar.hidden = true;
  bar.innerHTML = '<span class="selinfo"></span><button type="button" data-a="all">Pilih semua</button><button type="button" data-a="none">Batal pilih</button>';
  box.parentNode.insertBefore(bar, box);
  var info = bar.querySelector('.selinfo');
  bar.querySelector('[data-a=all]').onclick = function () { P.pages().forEach(function (p) { p.sel = true; }); decorate(); };
  bar.querySelector('[data-a=none]').onclick = function () { P.pages().forEach(function (p) { p.sel = false; }); decorate(); };

  var busy = false;
  function decorate() {
    if (busy) return; busy = true;
    var pages = P.pages(), cards = box.querySelectorAll('.page'), n = 0;
    Array.prototype.forEach.call(cards, function (card, i) {
      var p = pages[i]; if (!p) return;
      var cb = card.querySelector('.pick');
      if (!cb) {
        var lab = document.createElement('label'); lab.className = 'pickwrap'; lab.title = 'Pilih untuk disimpan';
        lab.innerHTML = '<input type="checkbox" class="pick" aria-label="Pilih halaman ' + (i + 1) + '">';
        card.appendChild(lab); cb = lab.firstChild;
        cb.onchange = (function (pp) { return function () { pp.sel = this.checked; decorate(); }; })(p);
      }
      cb.checked = isSel(p);
      card.classList.toggle('off', !isSel(p));
      if (isSel(p)) n++;
    });
    bar.hidden = !pages.length;
    info.textContent = n + ' dari ' + pages.length + ' halaman dipilih';
    if (pages.length) { cnt.textContent = '(' + n + ')'; btn.disabled = !n; }
    busy = false;
  }
  new MutationObserver(function () { decorate(); }).observe(box, { childList: true });
  decorate();

  // keterangan di lembar Simpan
  var note = document.createElement('p'); note.className = 'selnote';
  var sheetBody = document.querySelector('#sheet .sheet-body');
  sheetBody.insertBefore(note, sheetBody.children[1]);
  btn.addEventListener('click', function () {
    var all = P.pages().length, n = P.selected().length;
    note.textContent = n === all
      ? 'Semua ' + n + ' halaman akan disimpan.'
      : n + ' dari ' + all + ' halaman yang dipilih akan disimpan. Halaman lain tetap ada untuk disimpan jadi file lain.';
  });
})();
