/* Pindai core: deteksi tepi dokumen, luruskan perspektif, dan penajaman.
   Murni JavaScript, tanpa dependensi. Dipakai di Web Worker dan di Node untuk uji. */
(function (root) {
  'use strict';

  // ---------- util dasar ----------
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  // Perkecil RGBA dengan rata-rata area -> Float32 per kanal (0..255)
  function downscale(rgba, w, h, maxSide) {
    var s = Math.min(1, maxSide / Math.max(w, h));
    var nw = Math.max(1, Math.round(w * s)), nh = Math.max(1, Math.round(h * s));
    var r = new Float32Array(nw * nh), g = new Float32Array(nw * nh), b = new Float32Array(nw * nh);
    var cnt = new Float32Array(nw * nh);
    var fx = nw / w, fy = nh / h;
    var colMap = new Int32Array(w);
    for (var x = 0; x < w; x++) colMap[x] = Math.min(nw - 1, (x * fx) | 0);
    for (var y = 0; y < h; y++) {
      var ty = Math.min(nh - 1, (y * fy) | 0) * nw, row = y * w * 4;
      for (x = 0; x < w; x++) {
        var t = ty + colMap[x], i = row + x * 4;
        r[t] += rgba[i]; g[t] += rgba[i + 1]; b[t] += rgba[i + 2]; cnt[t]++;
      }
    }
    for (var k = 0; k < nw * nh; k++) { var c = cnt[k] || 1; r[k] /= c; g[k] /= c; b[k] /= c; }
    return { r: r, g: g, b: b, w: nw, h: nh, s: nw / w };
  }

  // Box blur terpisah (in-place pada salinan), radius rad
  function boxBlur(src, w, h, rad) {
    if (rad < 1) return src.slice();
    var tmp = new Float32Array(w * h), out = new Float32Array(w * h);
    var x, y, acc, d = 2 * rad + 1;
    for (y = 0; y < h; y++) {
      var o = y * w; acc = 0;
      for (x = -rad; x <= rad; x++) acc += src[o + clamp(x, 0, w - 1)];
      for (x = 0; x < w; x++) {
        tmp[o + x] = acc / d;
        acc += src[o + Math.min(w - 1, x + rad + 1)] - src[o + Math.max(0, x - rad)];
      }
    }
    for (x = 0; x < w; x++) {
      acc = 0;
      for (y = -rad; y <= rad; y++) acc += tmp[clamp(y, 0, h - 1) * w + x];
      for (y = 0; y < h; y++) {
        out[y * w + x] = acc / d;
        acc += tmp[Math.min(h - 1, y + rad + 1) * w + x] - tmp[Math.max(0, y - rad) * w + x];
      }
    }
    return out;
  }
  function gauss(src, w, h, sigma) {
    // 3x box blur ~ gaussian
    var rad = Math.max(1, Math.round(Math.sqrt((12 * sigma * sigma / 3) + 1) / 2 - 0.5));
    if (sigma <= 0.01) return src.slice();
    return boxBlur(boxBlur(boxBlur(src, w, h, rad), w, h, rad), w, h, rad);
  }

  // Filter maksimum terpisah (dilasi) pada Float32
  function maxFilter(src, w, h, rad) {
    var tmp = new Float32Array(w * h), out = new Float32Array(w * h), x, y, k, m;
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) {
      m = -1e9;
      for (k = Math.max(0, x - rad); k <= Math.min(w - 1, x + rad); k++) { var v = src[y * w + k]; if (v > m) m = v; }
      tmp[y * w + x] = m;
    }
    for (x = 0; x < w; x++) for (y = 0; y < h; y++) {
      m = -1e9;
      for (k = Math.max(0, y - rad); k <= Math.min(h - 1, y + rad); k++) { var v2 = tmp[k * w + x]; if (v2 > m) m = v2; }
      out[y * w + x] = m;
    }
    return out;
  }

  function otsu(vals, n) {
    var lo = Infinity, hi = -Infinity, i;
    for (i = 0; i < n; i++) { if (vals[i] < lo) lo = vals[i]; if (vals[i] > hi) hi = vals[i]; }
    if (hi - lo < 1e-6) return lo;
    var bins = 256, hist = new Float64Array(bins), sc = (bins - 1) / (hi - lo);
    for (i = 0; i < n; i++) hist[((vals[i] - lo) * sc) | 0]++;
    var sum = 0; for (i = 0; i < bins; i++) sum += i * hist[i];
    var sumB = 0, wB = 0, best = 0, th = 0;
    for (i = 0; i < bins; i++) {
      wB += hist[i]; if (!wB) continue;
      var wF = n - wB; if (!wF) break;
      sumB += i * hist[i];
      var mB = sumB / wB, mF = (sum - sumB) / wF, between = wB * wF * (mB - mF) * (mB - mF);
      if (between > best) { best = between; th = i; }
    }
    return lo + (th + 0.5) / sc;
  }

  // ---------- operasi biner ----------
  function morph(mask, w, h, rad, dilate) {
    // dilasi/erosi kotak terpisah
    var tmp = new Uint8Array(w * h), out = new Uint8Array(w * h), x, y, k, v;
    var want = dilate ? 1 : 0;
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) {
      v = 1 - want;
      for (k = Math.max(0, x - rad); k <= Math.min(w - 1, x + rad); k++) if (mask[y * w + k] === want) { v = want; break; }
      tmp[y * w + x] = v;
    }
    for (x = 0; x < w; x++) for (y = 0; y < h; y++) {
      v = 1 - want;
      for (k = Math.max(0, y - rad); k <= Math.min(h - 1, y + rad); k++) if (tmp[k * w + x] === want) { v = want; break; }
      out[y * w + x] = v;
    }
    return out;
  }

  // Komponen terhubung terbesar (4-tetangga), lalu isi lubangnya
  function largestComponent(mask, w, h) {
    var lab = new Int32Array(w * h), stack = new Int32Array(w * h), best = 0, bestId = 0, id = 0;
    for (var s = 0; s < w * h; s++) {
      if (!mask[s] || lab[s]) continue;
      id++; var sp = 0, cnt = 0; stack[sp++] = s; lab[s] = id;
      while (sp) {
        var p = stack[--sp]; cnt++;
        var x = p % w, y = (p / w) | 0;
        if (x > 0 && mask[p - 1] && !lab[p - 1]) { lab[p - 1] = id; stack[sp++] = p - 1; }
        if (x < w - 1 && mask[p + 1] && !lab[p + 1]) { lab[p + 1] = id; stack[sp++] = p + 1; }
        if (y > 0 && mask[p - w] && !lab[p - w]) { lab[p - w] = id; stack[sp++] = p - w; }
        if (y < h - 1 && mask[p + w] && !lab[p + w]) { lab[p + w] = id; stack[sp++] = p + w; }
      }
      if (cnt > best) { best = cnt; bestId = id; }
    }
    var out = new Uint8Array(w * h);
    if (!bestId) return { mask: out, area: 0 };
    for (var i = 0; i < w * h; i++) out[i] = lab[i] === bestId ? 1 : 0;
    // isi lubang: banjiri latar dari tepi
    var reach = new Uint8Array(w * h), sp2 = 0;
    function push(q) { if (!out[q] && !reach[q]) { reach[q] = 1; stack[sp2++] = q; } }
    for (var xx = 0; xx < w; xx++) { push(xx); push((h - 1) * w + xx); }
    for (var yy = 0; yy < h; yy++) { push(yy * w); push(yy * w + w - 1); }
    while (sp2) {
      var q = stack[--sp2], qx = q % w, qy = (q / w) | 0;
      if (qx > 0) push(q - 1); if (qx < w - 1) push(q + 1);
      if (qy > 0) push(q - w); if (qy < h - 1) push(q + w);
    }
    var area = 0;
    for (i = 0; i < w * h; i++) { if (!reach[i]) { out[i] = 1; area++; } }
    return { mask: out, area: area };
  }

  // ---------- geometri ----------
  function cross(o, a, b) { return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x); }
  function convexHull(pts) {
    pts.sort(function (a, b) { return a.x - b.x || a.y - b.y; });
    var lower = [], upper = [], i;
    for (i = 0; i < pts.length; i++) {
      while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], pts[i]) <= 0) lower.pop();
      lower.push(pts[i]);
    }
    for (i = pts.length - 1; i >= 0; i--) {
      while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], pts[i]) <= 0) upper.pop();
      upper.push(pts[i]);
    }
    upper.pop(); lower.pop();
    return lower.concat(upper);
  }
  function polyArea(p) {
    var a = 0;
    for (var i = 0; i < p.length; i++) { var j = (i + 1) % p.length; a += p[i].x * p[j].y - p[j].x * p[i].y; }
    return Math.abs(a) / 2;
  }
  // Segiempat luas maksimum yang titiknya di hull (perbaikan iteratif)
  function maxQuad(hull) {
    var n = hull.length;
    if (n < 4) return null;
    var dirs = [[1, 1], [-1, 1], [-1, -1], [1, -1]], idx = [];
    for (var d = 0; d < 4; d++) {
      var bi = 0, bv = -Infinity;
      for (var i = 0; i < n; i++) { var v = hull[i].x * dirs[d][0] + hull[i].y * dirs[d][1]; if (v > bv) { bv = v; bi = i; } }
      idx.push(bi);
    }
    idx.sort(function (a, b) { return a - b; });
    // pastikan unik
    for (var u = 1; u < 4; u++) if (idx[u] <= idx[u - 1]) idx[u] = idx[u - 1] + 1;
    if (idx[3] >= n) { idx = [0, (n / 4) | 0, (n / 2) | 0, ((3 * n) / 4) | 0]; }
    function area(ix) { return polyArea([hull[ix[0]], hull[ix[1]], hull[ix[2]], hull[ix[3]]]); }
    var best = area(idx), changed = true, it = 0;
    while (changed && it++ < 20) {
      changed = false;
      for (var c = 0; c < 4; c++) {
        var prev = idx[(c + 3) % 4], next = idx[(c + 1) % 4];
        var k = (prev + 1) % n;
        while (k !== next) {
          var t = idx.slice(); t[c] = k;
          var a = area(t);
          if (a > best + 1e-9) { best = a; idx = t; changed = true; }
          k = (k + 1) % n;
        }
      }
    }
    return idx.map(function (i) { return { x: hull[i].x, y: hull[i].y }; });
  }

  function orderCorners(pts) {
    var cx = 0, cy = 0;
    pts.forEach(function (p) { cx += p.x; cy += p.y; }); cx /= 4; cy /= 4;
    var s = pts.slice().sort(function (a, b) { return Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx); });
    // urut searah jarum jam (y ke bawah): mulai dari yang x+y terkecil
    var start = 0, mv = Infinity;
    for (var i = 0; i < 4; i++) { var v = s[i].x + s[i].y; if (v < mv) { mv = v; start = i; } }
    var o = [];
    for (i = 0; i < 4; i++) o.push(s[(start + i) % 4]);
    // pastikan urutan TL,TR,BR,BL (sudut naik = searah jarum jam di layar)
    return o;
  }

  function maskQuad(mask, w, h) {
    var pts = [];
    for (var y = 0; y < h; y++) {
      var l = -1, r = -1;
      for (var x = 0; x < w; x++) if (mask[y * w + x]) { if (l < 0) l = x; r = x; }
      if (l >= 0) { pts.push({ x: l, y: y }); pts.push({ x: r + 1, y: y }); pts.push({ x: l, y: y + 1 }); pts.push({ x: r + 1, y: y + 1 }); }
    }
    if (pts.length < 8) return null;
    var hull = convexHull(pts);
    var q = maxQuad(hull);
    if (!q) return null;
    return { quad: orderCorners(q), hullArea: polyArea(hull) };
  }

  // ---------- deteksi dokumen ----------
  function detect(rgba, w, h) {
    var sm = downscale(rgba, w, h, 384), W = sm.w, H = sm.h, N = W * H;
    var r = gauss(sm.r, W, H, 1.2), g = gauss(sm.g, W, H, 1.2), b = gauss(sm.b, W, H, 1.2);
    var L = new Float32Array(N), i;
    for (i = 0; i < N; i++) L[i] = 0.299 * r[i] + 0.587 * g[i] + 0.114 * b[i];

    // warna latar dari pinggir gambar (median)
    var br = [], bg = [], bb = [];
    function addB(k) { br.push(r[k]); bg.push(g[k]); bb.push(b[k]); }
    for (var x = 0; x < W; x++) { addB(x); addB(W + x); addB((H - 1) * W + x); addB((H - 2) * W + x); }
    for (var y = 0; y < H; y++) { addB(y * W); addB(y * W + 1); addB(y * W + W - 1); addB(y * W + W - 2); }
    function med(a) { a.sort(function (p, q) { return p - q; }); return a[a.length >> 1]; }
    var mr = med(br), mg = med(bg), mb = med(bb);
    var D = new Float32Array(N);
    for (i = 0; i < N; i++) { var dr = r[i] - mr, dg = g[i] - mg, db = b[i] - mb; D[i] = Math.sqrt(dr * dr + dg * dg + db * db); }

    // peta tepi (Sobel)
    var E = new Float32Array(N);
    for (y = 1; y < H - 1; y++) for (x = 1; x < W - 1; x++) {
      var k = y * W + x;
      var gx = (L[k - W + 1] + 2 * L[k + 1] + L[k + W + 1]) - (L[k - W - 1] + 2 * L[k - 1] + L[k + W - 1]);
      var gy = (L[k + W - 1] + 2 * L[k + W] + L[k + W + 1]) - (L[k - W - 1] + 2 * L[k - W] + L[k - W + 1]);
      E[k] = Math.sqrt(gx * gx + gy * gy);
    }

    var cands = [], eRef = percentile(E, 0.9, 3);
    // seberapa banyak sisi segiempat jatuh di garis tepi yang tegas
    function edgeSupport(q) {
      var hit = 0, tot = 0, sides = [];
      for (var e = 0; e < 4; e++) {
        var a = q[e], b = q[(e + 1) % 4], sh = 0, st = 0;
        for (var j = 1; j < 30; j++) {
          var px = a.x + (b.x - a.x) * j / 30, py = a.y + (b.y - a.y) * j / 30, m = 0;
          for (var oy = -2; oy <= 2; oy++) for (var ox = -2; ox <= 2; ox++) {
            var xx = Math.round(px + ox), yy = Math.round(py + oy);
            if (xx > 0 && yy > 0 && xx < W - 1 && yy < H - 1) { var ev = E[yy * W + xx]; if (ev > m) m = ev; }
          }
          // tepi bingkai foto dianggap netral
          var atBorder = px < 3 || py < 3 || px > W - 4 || py > H - 4;
          var hv = atBorder ? 0.25 : Math.min(1, m / (eRef * 0.3));
          tot++; hit += hv; st++; sh += hv;
        }
        sides.push(sh / st);
      }
      return { mean: hit / tot, sides: sides };
    }
    function tryMask(m, label, openR) {
      m = morph(morph(m, W, H, 2, true), W, H, 2, false); // tutup celah
      openR = openR || 2;
      m = morph(morph(m, W, H, openR, false), W, H, openR, true); // buang bintik dan garis tipis
      var comp = largestComponent(m, W, H);
      if (comp.area < N * 0.02) return; // 2%: KTP/struk yang difoto agak jauh tetap terdeteksi
      var mq = maskQuad(comp.mask, W, H);
      if (!mq) return;
      var qa = polyArea(mq.quad), frac = qa / N;
      if (frac > 0.985) return; // seluruh bingkai, tidak informatif
      var fill = comp.area / qa, hullFit = qa / mq.hullArea;
      var fillScore = Math.max(0, 1 - Math.abs(1 - fill) * 2.5);
      var es = edgeSupport(mq.quad), sup = es.mean;
      var score = fillScore * Math.pow(hullFit, 3) * Math.pow(frac, 0.35) * Math.pow(sup, 1.5);
      cands.push({ quad: mq.quad, score: score, label: label, frac: frac, fill: fill, hullFit: hullFit, sup: sup, sides: es.sides });
    }
    var mask = new Uint8Array(N), t;
    t = otsu(D, N); for (i = 0; i < N; i++) mask[i] = D[i] > t ? 1 : 0; tryMask(mask, 'warna');
    mask = new Uint8Array(N);
    t = otsu(L, N); for (i = 0; i < N; i++) mask[i] = L[i] > t ? 1 : 0; tryMask(mask, 'terang');
    // terang setelah cahaya diratakan (bayangan besar)
    var Lb = gauss(L, W, H, Math.max(W, H) * 0.05), F = new Float32Array(N);
    for (i = 0; i < N; i++) F[i] = L[i] / Math.max(Lb[i], 1);
    mask = new Uint8Array(N);
    t = otsu(F, N); for (i = 0; i < N; i++) mask[i] = F[i] > t ? 1 : 0; tryMask(mask, 'rata', 3);
    // tepi: area tertutup oleh garis tepi (beberapa ambang supaya tepi samar ikut)
    var eo = otsu(E, N), stack = new Int32Array(N);
    [0.8, 0.5, 0.3].forEach(function (fac) {
      var et = eo * fac, edge = new Uint8Array(N), j;
      for (j = 0; j < N; j++) edge[j] = E[j] > et ? 1 : 0;
      edge = morph(edge, W, H, 1, true);
      var sp = 0, reach = new Uint8Array(N);
      function push(q) { if (!edge[q] && !reach[q]) { reach[q] = 1; stack[sp++] = q; } }
      for (var xx = 0; xx < W; xx++) { push(xx); push((H - 1) * W + xx); }
      for (var yy = 0; yy < H; yy++) { push(yy * W); push(yy * W + W - 1); }
      while (sp) { var q = stack[--sp], qx = q % W, qy = (q / W) | 0; if (qx > 0) push(q - 1); if (qx < W - 1) push(q + 1); if (qy > 0) push(q - W); if (qy < H - 1) push(q + W); }
      var mk = new Uint8Array(N); for (j = 0; j < N; j++) mk[j] = reach[j] ? 0 : 1;
      tryMask(mk, 'tepi' + fac, Math.round(Math.max(W, H) * 0.024));
    });

    // konsensus: kandidat yang disetujui metode lain lebih dipercaya
    var tol = Math.hypot(W, H) * 0.03;
    function qd(a, b) { var m = 0; for (var u = 0; u < 4; u++) { var mn = Infinity; for (var v = 0; v < 4; v++) mn = Math.min(mn, Math.hypot(a[u].x - b[v].x, a[u].y - b[v].y)); m = Math.max(m, mn); } return m; }
    cands.forEach(function (c) { c.base = c.score; c.agree = 0; cands.forEach(function (o) { if (o !== c && qd(c.quad, o.quad) < tol) c.agree++; }); });
    cands.forEach(function (c) { c.score = c.base * (1 + 0.35 * Math.min(c.agree, 3)); });
    cands.sort(function (a, b) { return b.score - a.score; });
    var best = cands[0];
    var quad, conf;
    if (!best || best.base < 0.2) {
      var m = 0;
      quad = [{ x: W * m, y: H * m }, { x: W * (1 - m), y: H * m }, { x: W * (1 - m), y: H * (1 - m) }, { x: W * m, y: H * (1 - m) }];
      conf = 0;
    } else { quad = best.quad; conf = Math.min(1, best.score); }
    var full = quad.map(function (p) { return { x: p.x / sm.s, y: p.y / sm.s }; });
    if (conf > 0) full = refine(rgba, w, h, full);
    // sudut yang menempel tepi foto = kertas kemungkinan terpotong
    var mx = w * 0.012, my = h * 0.012, touches = full.map(function (p) { return conf > 0 && (p.x < mx || p.y < my || p.x > w - mx || p.y > h - my); });
    return { corners: full, confidence: conf, method: best ? best.label : 'none', sides: conf > 0 && best ? best.sides.map(function (v) { return +v.toFixed(2); }) : null, touches: touches, cands: cands.map(function (c) { return { l: c.label, s: +c.score.toFixed(3), f: +c.frac.toFixed(2), e: +c.sup.toFixed(2), a: c.agree, q: c.quad.map(function (p) { return [Math.round(p.x / sm.s), Math.round(p.y / sm.s)]; }) }; }) };
  }

  // Haluskan posisi tiap sisi dengan mencari gradien terkuat di sepanjang garis normal
  function refine(rgba, w, h, q) {
    var md = downscale(rgba, w, h, 1100), W = md.w, H = md.h, s = md.s;
    var L = new Float32Array(W * H);
    for (var i = 0; i < W * H; i++) L[i] = 0.299 * md.r[i] + 0.587 * md.g[i] + 0.114 * md.b[i];
    L = gauss(L, W, H, 1.0);
    function at(x, y) {
      if (x < 0 || y < 0 || x > W - 2 || y > H - 2) return NaN;
      var xi = x | 0, yi = y | 0, fx = x - xi, fy = y - yi, k = yi * W + xi;
      return L[k] * (1 - fx) * (1 - fy) + L[k + 1] * fx * (1 - fy) + L[k + W] * (1 - fx) * fy + L[k + W + 1] * fx * fy;
    }
    var P = q.map(function (p) { return { x: p.x * s, y: p.y * s }; });
    var cx = 0, cy = 0; P.forEach(function (p) { cx += p.x; cy += p.y; }); cx /= 4; cy /= 4;
    var lines = [], search = Math.max(6, Math.round(Math.max(W, H) * 0.02));
    for (var e = 0; e < 4; e++) {
      var a = P[e], b = P[(e + 1) % 4];
      var dx = b.x - a.x, dy = b.y - a.y, len = Math.sqrt(dx * dx + dy * dy);
      var ux = dx / len, uy = dy / len, nx = -uy, ny = ux;
      // normal mengarah keluar
      var mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      if ((mx - cx) * nx + (my - cy) * ny < 0) { nx = -nx; ny = -ny; }
      var samples = [], NS = 40;
      for (var j = 3; j < NS - 3; j++) {
        var t = j / NS, px = a.x + dx * t, py = a.y + dy * t, bestO = 0, bestG = 0;
        for (var o = -search; o <= search; o++) {
          var v1 = at(px + nx * (o - 1.5), py + ny * (o - 1.5)), v2 = at(px + nx * (o + 1.5), py + ny * (o + 1.5));
          if (isNaN(v1) || isNaN(v2)) continue;
          var gval = Math.abs(v1 - v2) - Math.abs(o) * 0.15;
          if (gval > bestG) { bestG = gval; bestO = o; }
        }
        if (bestG > 6) samples.push({ x: px + nx * bestO, y: py + ny * bestO, o: bestO });
      }
      if (samples.length < 8) { lines.push(null); continue; }
      // buang pencilan: ambil offset sekitar median
      var os = samples.map(function (p) { return p.o; }).sort(function (p, q2) { return p - q2; });
      var mo = os[os.length >> 1];
      var good = samples.filter(function (p) { return Math.abs(p.o - mo) <= 3; });
      if (good.length < 6) { lines.push(null); continue; }
      // garis kuadrat terkecil (total least squares)
      var gx = 0, gy = 0; good.forEach(function (p) { gx += p.x; gy += p.y; }); gx /= good.length; gy /= good.length;
      var sxx = 0, sxy = 0, syy = 0;
      good.forEach(function (p) { var ax = p.x - gx, ay = p.y - gy; sxx += ax * ax; sxy += ax * ay; syy += ay * ay; });
      var ang = 0.5 * Math.atan2(2 * sxy, sxx - syy);
      var lx = Math.cos(ang), ly = Math.sin(ang);
      // tolak jika arah berubah terlalu jauh
      if (Math.abs(lx * ux + ly * uy) < Math.cos(6 * Math.PI / 180)) { lines.push(null); continue; }
      lines.push({ px: gx, py: gy, dx: lx, dy: ly });
    }
    var out = [];
    for (var c = 0; c < 4; c++) {
      var l1 = lines[(c + 3) % 4], l2 = lines[c];
      var orig = P[c];
      if (!l1 || !l2) { out.push(orig); continue; }
      var den = l1.dx * l2.dy - l1.dy * l2.dx;
      if (Math.abs(den) < 1e-6) { out.push(orig); continue; }
      var tt = ((l2.px - l1.px) * l2.dy - (l2.py - l1.py) * l2.dx) / den;
      var ix = l1.px + l1.dx * tt, iy = l1.py + l1.dy * tt;
      if (Math.hypot(ix - orig.x, iy - orig.y) > search * 2.5) { out.push(orig); continue; }
      out.push({ x: ix, y: iy });
    }
    return out.map(function (p) { return { x: clamp(p.x / s, 0, w), y: clamp(p.y / s, 0, h) }; });
  }

  // ---------- perspektif ----------
  function solve(A, bv) {
    var n = bv.length, M = A.map(function (row, i) { return row.concat([bv[i]]); });
    for (var c = 0; c < n; c++) {
      var p = c; for (var r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
      var tmp = M[c]; M[c] = M[p]; M[p] = tmp;
      for (r = 0; r < n; r++) if (r !== c) { var f = M[r][c] / M[c][c]; for (var k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
    }
    return M.map(function (row, i) { return row[n] / row[i]; });
  }
  // homografi dari titik src -> dst (4 pasang)
  function homography(src, dst) {
    var A = [], B = [];
    for (var i = 0; i < 4; i++) {
      var x = src[i].x, y = src[i].y, u = dst[i].x, v = dst[i].y;
      A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); B.push(u);
      A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); B.push(v);
    }
    var hh = solve(A, B); hh.push(1); return hh;
  }

  // Rasio lebar/tinggi asli (Zhang & He, whiteboard scanning)
  function aspectRatio(c, w, h) {
    var u0 = w / 2, v0 = h / 2;
    function m(p) { return [p.x - u0, p.y - v0, 1]; }
    var m1 = m(c[0]), m2 = m(c[1]), m3 = m(c[3]), m4 = m(c[2]); // TL, TR, BL, BR
    function cr(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
    function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
    var k2 = dot(cr(m1, m4), m3) / dot(cr(m2, m4), m3);
    var k3 = dot(cr(m1, m4), m2) / dot(cr(m3, m4), m2);
    var n2 = [k2 * m2[0] - m1[0], k2 * m2[1] - m1[1], k2 * m2[2] - m1[2]];
    var n3 = [k3 * m3[0] - m1[0], k3 * m3[1] - m1[1], k3 * m3[2] - m1[2]];
    var f2 = -(n2[0] * n3[0] + n2[1] * n3[1]) / (n2[2] * n3[2]);
    var simple = function () {
      var wt = Math.hypot(c[1].x - c[0].x, c[1].y - c[0].y), wb = Math.hypot(c[2].x - c[3].x, c[2].y - c[3].y);
      var hl = Math.hypot(c[3].x - c[0].x, c[3].y - c[0].y), hr = Math.hypot(c[2].x - c[1].x, c[2].y - c[1].y);
      return (wt + wb) / (hl + hr);
    };
    // pakai estimasi fokus hanya jika masuk akal (perspektif cukup kuat)
    var diag = Math.hypot(w, h);
    if (isFinite(f2) && f2 > 0) {
      var f = Math.sqrt(f2);
      if (f > diag * 0.4 && f < diag * 4) {
        var r = Math.sqrt((n2[0] * n2[0] / f2 + n2[1] * n2[1] / f2 + n2[2] * n2[2]) / (n3[0] * n3[0] / f2 + n3[1] * n3[1] / f2 + n3[2] * n3[2]));
        if (isFinite(r) && r > 0.2 && r < 5) return r;
      }
    }
    return simple();
  }

  function outputSize(c, w, h, ratioOverride, maxSide) {
    var wt = Math.hypot(c[1].x - c[0].x, c[1].y - c[0].y), wb = Math.hypot(c[2].x - c[3].x, c[2].y - c[3].y);
    var hl = Math.hypot(c[3].x - c[0].x, c[3].y - c[0].y), hr = Math.hypot(c[2].x - c[1].x, c[2].y - c[1].y);
    var ratio = ratioOverride || aspectRatio(c, w, h);
    if (ratioOverride) { // sesuaikan orientasi preset dengan bentuk yang terlihat
      var seen = (wt + wb) / (hl + hr);
      if ((seen > 1) !== (ratio > 1)) ratio = 1 / ratio;
    }
    var big = Math.max(wt, wb, hl, hr) * 1.05;
    var ow, oh;
    if (ratio >= 1) { ow = big; oh = big / ratio; } else { oh = big; ow = big * ratio; }
    var sc = Math.min(1, (maxSide || 3000) / Math.max(ow, oh));
    // jangan terlalu kecil: minimal 1400 sisi panjang bila sumber cukup
    return { w: Math.max(16, Math.round(ow * sc)), h: Math.max(16, Math.round(oh * sc)) };
  }

  function warp(rgba, w, h, c, ow, oh) {
    // sedikit ke dalam supaya sisa latar di tepi tidak ikut
    var ex = ow * 0.004 + 1, ey = oh * 0.004 + 1;
    var dst = [{ x: -ex, y: -ey }, { x: ow + ex, y: -ey }, { x: ow + ex, y: oh + ey }, { x: -ex, y: oh + ey }];
    var H = homography(dst, c);
    var out = new Uint8ClampedArray(ow * oh * 4);
    // jika sumber lebih besar dari keluaran (perkecil), sampel 2x2 supaya halus
    var scaleX = Math.hypot(c[1].x - c[0].x, c[1].y - c[0].y) / ow;
    var ss = scaleX > 1.6 ? 2 : 1, inv = 1 / ss;
    for (var v = 0; v < oh; v++) {
      for (var u = 0; u < ow; u++) {
        var R = 0, G = 0, B = 0;
        for (var sy = 0; sy < ss; sy++) for (var sx = 0; sx < ss; sx++) {
          var uu = u + (sx + 0.5) * inv, vv = v + (sy + 0.5) * inv;
          var z = H[6] * uu + H[7] * vv + 1;
          var x = (H[0] * uu + H[1] * vv + H[2]) / z - 0.5, y = (H[3] * uu + H[4] * vv + H[5]) / z - 0.5;
          x = clamp(x, 0, w - 1.001); y = clamp(y, 0, h - 1.001);
          var xi = x | 0, yi = y | 0, fx = x - xi, fy = y - yi;
          var k = (yi * w + xi) * 4, k2 = k + w * 4;
          var a = (1 - fx) * (1 - fy), b = fx * (1 - fy), cc = (1 - fx) * fy, d = fx * fy;
          R += rgba[k] * a + rgba[k + 4] * b + rgba[k2] * cc + rgba[k2 + 4] * d;
          G += rgba[k + 1] * a + rgba[k + 5] * b + rgba[k2 + 1] * cc + rgba[k2 + 5] * d;
          B += rgba[k + 2] * a + rgba[k + 6] * b + rgba[k2 + 2] * cc + rgba[k2 + 6] * d;
        }
        var n = ss * ss, o = (v * ow + u) * 4;
        out[o] = R / n; out[o + 1] = G / n; out[o + 2] = B / n; out[o + 3] = 255;
      }
    }
    return out;
  }

  // ---------- peningkatan (penajaman, hapus bayangan, putihkan latar) ----------
  // Perkiraan cahaya latar: perkecil, filter maksimum (buang teks), haluskan, perbesar.
  // Perkiraan cahaya latar dengan "closing" (maks lalu min): teks gelap hilang,
  // tapi batas bayangan yang tegas tetap di tempatnya (tidak ada pita abu-abu).
  function background(ch, w, h, radFrac) {
    var s = Math.min(1, 400 / Math.max(w, h));
    var sw = Math.max(4, Math.round(w * s)), sh = Math.max(4, Math.round(h * s));
    var small = new Float32Array(sw * sh), cnt = new Float32Array(sw * sh), x, y;
    for (y = 0; y < h; y++) {
      var ty = Math.min(sh - 1, (y * sh / h) | 0) * sw;
      for (x = 0; x < w; x++) {
        var t = ty + Math.min(sw - 1, (x * sw / w) | 0);
        small[t] += ch[y * w + x]; cnt[t]++;
      }
    }
    for (var i = 0; i < sw * sh; i++) small[i] /= cnt[i] || 1;
    var rad = Math.max(2, Math.round(Math.max(sw, sh) * (radFrac || 0.08)));
    var m = maxFilter(small, sw, sh, rad);
    for (i = 0; i < m.length; i++) m[i] = -m[i];
    m = maxFilter(m, sw, sh, rad);
    for (i = 0; i < m.length; i++) m[i] = -m[i];
    m = gauss(m, sw, sh, Math.max(1, rad * 0.35));
    var out = new Float32Array(w * h);
    for (y = 0; y < h; y++) {
      var fy = clamp((y + 0.5) * sh / h - 0.5, 0, sh - 1.001), yi = fy | 0, ay = fy - yi;
      for (x = 0; x < w; x++) {
        var fx = clamp((x + 0.5) * sw / w - 0.5, 0, sw - 1.001), xi = fx | 0, ax = fx - xi, k = yi * sw + xi;
        out[y * w + x] = m[k] * (1 - ax) * (1 - ay) + m[k + 1] * ax * (1 - ay) + m[k + sw] * (1 - ax) * ay + m[k + sw + 1] * ax * ay;
      }
    }
    return out;
  }

  function percentile(arr, p, step) {
    var vals = [];
    for (var i = 0; i < arr.length; i += step || 7) vals.push(arr[i]);
    vals.sort(function (a, b) { return a - b; });
    return vals[Math.min(vals.length - 1, Math.max(0, Math.round(p * (vals.length - 1))))];
  }

  /* mode: 'magic' (warna tajam), 'gray', 'bw', 'original'
     opt.sharp 0..2 (default 1), opt.contrast -1..1 (default 0) */
  function enhance(rgba, w, h, mode, opt) {
    opt = opt || {};
    var sharp = opt.sharp == null ? 1 : opt.sharp, con = opt.contrast || 0;
    var N = w * h, i, out = new Uint8ClampedArray(N * 4);
    var R = new Float32Array(N), G = new Float32Array(N), B = new Float32Array(N), L = new Float32Array(N);
    for (i = 0; i < N; i++) {
      R[i] = rgba[i * 4]; G[i] = rgba[i * 4 + 1]; B[i] = rgba[i * 4 + 2];
      L[i] = 0.299 * R[i] + 0.587 * G[i] + 0.114 * B[i];
    }
    var sigma = Math.max(0.8, Math.max(w, h) / 2400);

    if (mode === 'original') {
      if (sharp > 0) {
        var bl = gauss(L, w, h, sigma);
        for (i = 0; i < N; i++) {
          var dd = (L[i] - bl[i]) * 0.6 * sharp;
          out[i * 4] = R[i] + dd; out[i * 4 + 1] = G[i] + dd; out[i * 4 + 2] = B[i] + dd; out[i * 4 + 3] = 255;
        }
      } else for (i = 0; i < N * 4; i++) out[i] = rgba[i];
      return out;
    }

    if (mode === 'color') return enhanceColor(R, G, B, L, w, h, sharp, con, sigma);

    // 1) normalisasi cahaya: bagi dengan latar -> kertas jadi putih, bayangan hilang
    var bgL = background(L, w, h);
    var white = percentile(bgL, 0.9);
    var floor = white * 0.18;
    var nL = new Float32Array(N);
    for (i = 0; i < N; i++) nL[i] = L[i] / Math.max(bgL[i], floor);

    // 2) penajaman (unsharp mask dua skala) pada luminans ternormalisasi
    if (sharp > 0) {
      var b1 = gauss(nL, w, h, sigma), b2 = gauss(nL, w, h, sigma * 3.5);
      for (i = 0; i < N; i++) nL[i] = nL[i] + (nL[i] - b1[i]) * 1.1 * sharp + (nL[i] - b2[i]) * 0.35 * sharp;
    }

    // 3) titik hitam/putih
    var black = percentile(nL, 0.005, 5);
    black = clamp(black, 0, 0.55);
    var wp = 0.90 - con * 0.06;           // di atas ini = putih bersih
    var bp = black + (0.06 + con * 0.08) * (wp - black);
    var gamma = 1.25 + con * 0.35;        // >1 = teks lebih tebal/gelap

    if (mode === 'bw') {
      var th = 0.70 + con * 0.10, kk = 22;
      for (i = 0; i < N; i++) {
        var v = (nL[i] - bp) / (wp - bp);
        var o = 1 / (1 + Math.exp(-(v - th) * kk));
        o = o < 0.04 ? 0 : o > 0.96 ? 1 : (o - 0.04) / 0.92;
        var c8 = o * 255;
        out[i * 4] = out[i * 4 + 1] = out[i * 4 + 2] = c8; out[i * 4 + 3] = 255;
      }
      return out;
    }
    function tone(v) {
      v = (v - bp) / (wp - bp);
      if (v <= 0) return 0; if (v >= 1) return 1;
      return Math.pow(v, gamma);
    }
    if (mode === 'gray') {
      for (i = 0; i < N; i++) {
        var gv = tone(nL[i]) * 255;
        out[i * 4] = out[i * 4 + 1] = out[i * 4 + 2] = gv; out[i * 4 + 3] = 255;
      }
      return out;
    }
    // magic: warna dipertahankan, kertas putih, tinta tegas, saturasi sedikit naik
    var sat = 1.25;
    for (i = 0; i < N; i++) {
      var lum = L[i] || 1;
      var tl = tone(nL[i]);            // luminans baru 0..1
      // kroma relatif dari warna asli
      var cr = (R[i] - lum) / Math.max(lum, 30), cg = (G[i] - lum) / Math.max(lum, 30), cb = (B[i] - lum) / Math.max(lum, 30);
      // kurangi warna pada area yang jadi putih (hilangkan rona kertas)
      var keep = clamp((1 - tl) * 3, 0, 1) * sat;
      var base = tl * 255;
      var scale = Math.max(base, 40);
      out[i * 4] = base + cr * keep * scale;
      out[i * 4 + 1] = base + cg * keep * scale;
      out[i * 4 + 2] = base + cb * keep * scale;
      out[i * 4 + 3] = 255;
    }
    return out;
  }

  // Mode warna (KTP, foto, sertifikat berwarna): ratakan cahaya skala besar saja,
  // jadi foto dan latar berwarna tetap, hanya bayangan/redup yang dikoreksi.
  function enhanceColor(R, G, B, L, w, h, sharp, con, sigma) {
    var N = w * h, i, out = new Uint8ClampedArray(N * 4);
    var bgL = background(L, w, h, 0.12);
    var white = percentile(bgL, 0.95);
    var gain = new Float32Array(N), V = new Float32Array(N), nL = new Float32Array(N);
    for (i = 0; i < N; i++) {
      gain[i] = white / Math.max(bgL[i], white * 0.25);
      var mx = R[i] > G[i] ? (R[i] > B[i] ? R[i] : B[i]) : (G[i] > B[i] ? G[i] : B[i]);
      V[i] = mx * gain[i]; nL[i] = L[i] * gain[i];
    }
    // keseimbangan putih hanya untuk rona ringan (lampu kuning), bukan kartu yang memang berwarna
    var sr = 0, sg = 0, sb = 0, sc = 0, vtop = percentile(V, 0.95, 5);
    for (i = 0; i < N; i += 3) if (V[i] > vtop * 0.92) { sr += R[i]; sg += G[i]; sb += B[i]; sc++; }
    var wr = 1, wg = 1, wb = 1;
    if (sc > 50) {
      var m = (sr + sg + sb) / 3, tint = (Math.max(sr, sg, sb) - Math.min(sr, sg, sb)) / m;
      if (tint < 0.28) { wr = clamp(m / sr, 0.85, 1.2); wg = clamp(m / sg, 0.85, 1.2); wb = clamp(m / sb, 0.85, 1.2); }
    }
    for (i = 0; i < N; i++) { var r0 = R[i] * wr, g0 = G[i] * wg, b0 = B[i] * wb; V[i] = Math.max(r0, g0, b0) * gain[i]; }
    var wp = Math.max(percentile(V, 0.985, 5), 60), bp = Math.min(percentile(nL, 0.01, 5), wp * 0.5);
    var lo = bp + (wp - bp) * (0.03 + con * 0.05), hi = wp * (0.97 - con * 0.04);
    var bl1 = sharp > 0 ? gauss(V, w, h, sigma) : null, bl2 = sharp > 0 ? gauss(V, w, h, sigma * 3.5) : null;
    for (i = 0; i < N; i++) {
      var y0 = V[i], y1 = y0;
      if (bl1) y1 = y0 + (y0 - bl1[i]) * 0.9 * sharp + (y0 - bl2[i]) * 0.3 * sharp;
      var t = clamp((y1 - lo) / (hi - lo), 0, 1);
      t = t * t * (3 - 2 * t) * 0.35 + t * 0.65; // kurva S lembut
      var k = (t * 255) / Math.max(y0, 1) * gain[i];
      var r = R[i] * wr * k, g = G[i] * wg * k, b = B[i] * wb * k, yy = 0.299 * r + 0.587 * g + 0.114 * b;
      out[i * 4] = yy + (r - yy) * 1.12; out[i * 4 + 1] = yy + (g - yy) * 1.12; out[i * 4 + 2] = yy + (b - yy) * 1.12; out[i * 4 + 3] = 255;
    }
    return out;
  }

  // Tebak mode terbaik: dokumen berwarna/kartu -> 'color', selain itu 'magic'
  function suggestMode(rgba, w, h) {
    var step = Math.max(1, Math.floor(w * h / 40000)), col = 0, n = 0;
    for (var i = 0; i < w * h; i += step) {
      var r = rgba[i * 4], g = rgba[i * 4 + 1], b = rgba[i * 4 + 2];
      var mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      if (mx > 40 && (mx - mn) / mx > 0.28) col++; n++;
    }
    var ratio = w / h, card = (ratio > 1.45 && ratio < 1.75) || (ratio > 0.57 && ratio < 0.69 && false);
    return (col / n > 0.3 || card) ? 'color' : 'magic';
  }

  function rotate90(rgba, w, h, cw) {
    var out = new Uint8ClampedArray(w * h * 4);
    for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) {
      var nx = cw ? h - 1 - y : y, ny = cw ? x : w - 1 - x;
      var s = (y * w + x) * 4, d = (ny * h + nx) * 4;
      out[d] = rgba[s]; out[d + 1] = rgba[s + 1]; out[d + 2] = rgba[s + 2]; out[d + 3] = rgba[s + 3];
    }
    return out;
  }

  // ---------- penilaian kualitas foto & orientasi ----------
  function lumOf(rgba, n) {
    var L = new Float32Array(n);
    for (var i = 0; i < n; i++) L[i] = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2];
    return L;
  }
  function medianOf(a, n) {
    var b = Array.prototype.slice.call(a, 0, n).sort(function (x, y) { return x - y; });
    return b[b.length >> 1];
  }

  // Lebar tepi tulisan (sigma Gaussian, dalam piksel). Tepi tajam ~0.6-1, buram > 2.
  // Perkiraan: untuk tepi yang diburamkan, gradien puncak = kontras / (sigma * 2.507).
  function edgeBlur(L, w, h, cMin, gMin) {
    var sig = new Float32Array(60000), n = 0, k, x, y, i, step = Math.max(1, Math.round(Math.sqrt(w * h / 1.5e6)));
    for (y = 11; y < h - 11 && n < 60000; y += step) {
      for (x = 11; x < w - 11 && n < 60000; x += step) {
        k = y * w + x;
        var gx = (L[k + 1] - L[k - 1]) * 0.5, gy = (L[k + w] - L[k - w]) * 0.5, ax = Math.abs(gx), ay = Math.abs(gy), g, st, ok;
        if (ax >= ay) { g = ax; st = 1; ok = g >= Math.abs((L[k] - L[k - 2]) * 0.5) && g >= Math.abs((L[k + 2] - L[k]) * 0.5); }
        else { g = ay; st = w; ok = g >= Math.abs((L[k] - L[k - 2 * w]) * 0.5) && g >= Math.abs((L[k + 2 * w] - L[k]) * 0.5); }
        if (!ok || g < gMin) continue;
        var lo = 1e9, hi = -1e9;
        for (i = -10; i <= 10; i += 2) { var v = L[k + i * st]; if (v < lo) lo = v; if (v > hi) hi = v; }
        var C = hi - lo;
        if (C < cMin) continue;
        sig[n++] = C / (g * 2.507);
      }
    }
    if (n < 250) return { sigma: null, n: n };
    return { sigma: medianOf(sig, n), n: n };
  }

  // Teks menyamping (90°/270°): garis teks membuat profil tinta periodik pada satu sumbu.
  // Tegak -> profil baris jauh lebih "bergigi" daripada profil kolom; menyamping -> sebaliknya.
  // Arah putar (kiri/kanan) dan 180° sengaja TIDAK ditebak: tanpa OCR tebakan itu tidak andal
  // (diuji: salah pada font sans lebar dan teks huruf kapital).
  function orientation(rgba, w, h) {
    var sm = downscale(rgba, w, h, 1000), W = sm.w, H = sm.h, N = W * H, i;
    var L = new Float32Array(N);
    for (i = 0; i < N; i++) L[i] = 0.299 * sm.r[i] + 0.587 * sm.g[i] + 0.114 * sm.b[i];
    var bg = background(L, W, H), m = new Uint8Array(N), ink = 0;
    for (i = 0; i < N; i++) { m[i] = L[i] / Math.max(bg[i], 20) < 0.62 ? 1 : 0; ink += m[i]; }
    if (ink < N * 0.004) return { sideways: false, ratio: null };
    function peaky(byRow) {
      var len = byRow ? H : W, other = byRow ? W : H, prof = new Float32Array(len), a, b;
      for (a = 0; a < len; a++) { var c = 0; for (b = 0; b < other; b++) c += byRow ? m[a * W + b] : m[b * W + a]; prof[a] = c; }
      var mean = 0, v = 0; for (a = 0; a < len; a++) mean += prof[a]; mean /= len;
      for (a = 0; a < len; a++) v += (prof[a] - mean) * (prof[a] - mean);
      return (v / len) / (mean * mean + 1e-6);
    }
    var ratio = peaky(true) / (peaky(false) + 1e-6);   // baris / kolom
    return { sideways: ratio < 0.5, ratio: +ratio.toFixed(2) };
  }

  // Kualitas hasil luruskan: buram, silau (pantulan), gelap. Dipanggil pada foto kamera.
  function assess(rgba, w, h) {
    var N = w * h, L = lumOf(rgba, N), i;
    // lintasan 1: tepi tegas. Lintasan 2 (kontras rendah) menangkap teks yang sudah sangat buram
    var blur = edgeBlur(L, w, h, 60, 5);
    if (blur.sigma == null) blur = edgeBlur(L, w, h, 24, 1.6);
    // Normalkan ke ukuran fisik (px per mm), bukan ke sisi panjang: kartu (KTP, 85,6 mm) yang
    // kecil di piksel tetap harus dinilai adil terhadap halaman A4 (297 mm). Skala 8,4 px/mm = A4 di 2500 px.
    // Teks kartu lebih kecil dari teks surat, jadi toleransinya lebih ketat (x0,7).
    var rr = Math.max(w, h) / Math.min(w, h), card = rr > 1.45 && rr < 1.75;
    var pxPerMm = Math.max(w, h) / (card ? 85.6 : 297);
    var sigmaN = blur.sigma == null ? null : (blur.sigma / pxPerMm) * 8.4 / (card ? 0.7 : 1);
    var clipped = 0, step = Math.max(1, Math.floor(N / 400000)), cnt = 0;
    for (i = 0; i < N; i += step) {
      if (rgba[i * 4] > 250 && rgba[i * 4 + 1] > 250 && rgba[i * 4 + 2] > 250) clipped++;
      cnt++;
    }
    var clipFrac = clipped / cnt, p10 = percentile(L, 0.1, 7), p90 = percentile(L, 0.9, 7);
    var out = {
      sigma: sigmaN == null ? null : +sigmaN.toFixed(2),
      blur: sigmaN == null ? 'unknown' : sigmaN > 3.2 ? 'bad' : sigmaN > 2.0 ? 'soft' : 'ok',
      glare: clipFrac > 0.03 && clipFrac < 0.6 && p10 < 235,
      clip: +clipFrac.toFixed(3),
      dark: p90 < 105
    };
    out.orient = orientation(rgba, w, h);
    return out;
  }

  var API = { suggestMode: suggestMode, detect: detect, warp: warp, outputSize: outputSize, aspectRatio: aspectRatio, enhance: enhance, rotate90: rotate90, homography: homography, assess: assess, orientation: orientation, edgeBlur: edgeBlur };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else root.ScanCore = API;
})(typeof self !== 'undefined' ? self : this);
