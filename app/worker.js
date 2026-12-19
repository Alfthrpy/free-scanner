/* Web Worker: semua pengolahan berat di sini supaya layar tetap lancar. */
importScripts('core.js?v=2');
var S = self.ScanCore;
var store = {}; // key -> { rgba, w, h, warpKey, warp, ww, wh }

function downsize(px, w, h, maxSide) {
  var s = Math.min(1, maxSide / Math.max(w, h));
  if (s >= 1) return { px: px, w: w, h: h };
  var nw = Math.round(w * s), nh = Math.round(h * s);
  var corners = [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }];
  return { px: S.warp(px, w, h, corners, nw, nh), w: nw, h: nh };
}

function getWarp(e) {
  var it = store[e.key];
  var k = JSON.stringify([e.corners, e.ratio || 0]);
  if (it.warpKey !== k) {
    var sz = S.outputSize(e.corners, it.w, it.h, e.ratio || null, 3000);
    // warp tanpa inset tambahan di core: core sudah memberi inset kecil
    it.warp = S.warp(it.rgba, it.w, it.h, e.corners, sz.w, sz.h);
    it.ww = sz.w; it.wh = sz.h; it.warpKey = k; it.prev = null; it.qa = null;
  }
  return it;
}

function rotate(px, w, h, rot) {
  rot = ((rot % 4) + 4) % 4;
  for (var i = 0; i < rot; i++) { px = S.rotate90(px, w, h, true); var t = w; w = h; h = t; }
  return { px: px, w: w, h: h };
}

self.onmessage = function (ev) {
  var e = ev.data, res, tr = [];
  try {
    if (e.op === 'load') {
      store[e.key] = { rgba: new Uint8ClampedArray(e.buf), w: e.w, h: e.h };
      res = { ok: true };
    } else if (e.op === 'trim') {
      if (store[e.key]) { store[e.key].warp = null; store[e.key].prev = null; store[e.key].warpKey = null; store[e.key].qa = null; }
      res = { ok: true };
    } else if (e.op === 'drop') {
      delete store[e.key]; res = { ok: true };
    } else if (e.op === 'detect') {
      var it = store[e.key];
      res = S.detect(it.rgba, it.w, it.h);
    } else if (e.op === 'assess') {
      // kejelasan foto: dihitung terpisah dari pratinjau supaya pratinjau tidak tertahan
      var wa = getWarp(e);
      if (!wa.qa) wa.qa = S.assess(wa.warp, wa.ww, wa.wh);
      res = wa.qa;
    } else if (e.op === 'process') {
      var w = getWarp(e), px, pw, ph;
      if (e.preview) {
        if (!w.prev) w.prev = downsize(w.warp, w.ww, w.wh, 1300);
        px = w.prev.px; pw = w.prev.w; ph = w.prev.h;
      } else { px = w.warp; pw = w.ww; ph = w.wh; }
      var mode = e.mode === 'auto' ? S.suggestMode(px, pw, ph) : e.mode;
      var out = S.enhance(px, pw, ph, mode, { sharp: e.sharp, contrast: e.contrast });
      var r = rotate(out, pw, ph, e.rot || 0);
      res = { buf: r.px.buffer, w: r.w, h: r.h, mode: mode };
      tr = [r.px.buffer];
    }
    self.postMessage({ id: e.id, res: res }, tr);
  } catch (err) {
    self.postMessage({ id: e.id, err: String(err && err.stack || err) });
  }
};
