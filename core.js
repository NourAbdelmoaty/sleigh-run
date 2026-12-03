/* Sleigh Run core: physics + levels. Shared by the page and the node test. */
(function (root) {
  'use strict';
  var W = 800, H = 450, G = 900, SUB = 8, DT = 1 / 60;
  var WR = 9, TR = 7, BASE = 30, TOPH = 16;
  var VMAX = 170, ACC = 700, SPRINGV = 700;

  function R(x, y, w, h) { return [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]; }

  var LEVELS = [
    { name: 'First Delivery', tip: 'Draw a road from the van to the tree, then hit GO.',
      engine: true, ink: 640, par: 520, start: { x: 95, y: 300 }, goal: { x: 700, y: 300 },
      solids: [R(40, 300, 110, 150), R(640, 300, 120, 150)],
      gifts: [[400, 284]] },
    { name: 'Under the Icicle', tip: 'The van can’t fly. Go under.',
      engine: true, ink: 720, par: 590, start: { x: 90, y: 260 }, goal: { x: 712, y: 260 },
      solids: [R(40, 260, 100, 190), R(660, 260, 100, 190), R(380, 0, 40, 305)],
      gifts: [[400, 334]] },
    { name: 'Rooftop Climb', tip: 'Too steep and the wheels spin. Keep it gentle.',
      engine: true, ink: 660, par: 540, start: { x: 90, y: 380 }, goal: { x: 690, y: 200 },
      solids: [R(40, 380, 100, 70), R(600, 200, 160, 250), R(300, 190, 60, 60)],
      gifts: [[480, 236]] },
    { name: 'Coal Run', tip: 'Hot coal ends the delivery. Thread between.',
      engine: true, ink: 780, par: 650, start: { x: 90, y: 160 }, goal: { x: 712, y: 360 },
      solids: [R(40, 160, 100, 290), R(660, 360, 100, 90)],
      hazards: [[300, 130, 60, 150], [460, 310, 60, 140]],
      gifts: [[335, 314], [490, 262]] },
    { name: 'Frozen Engine', tip: 'Engine’s frozen! Only gravity and momentum now.',
      engine: false, ink: 740, par: 610, start: { x: 92, y: 154, a: 0.266 }, goal: { x: 700, y: 300 },
      solids: [[[40, 140], [150, 170], [150, 450], [40, 450]], R(640, 300, 120, 150), R(400, 0, 40, 320)],
      gifts: [[420, 350]] },
    { name: 'Candy Cane Bounce', tip: 'No drawing in the blizzard. Candy canes are bouncy…',
      engine: true, ink: 420, par: 260, start: { x: 90, y: 200 }, goal: { x: 700, y: 250 },
      solids: [R(40, 200, 100, 250), R(620, 250, 140, 200)],
      nodraw: [[250, 0, 310, 450]],
      springs: [[300, 425, 470, 425]],
      gifts: [[400, 300]] },
    { name: 'Ski Jump', tip: 'Build speed, then jump the blizzard.',
      engine: true, ink: 640, par: 500, start: { x: 90, y: 140 }, goal: { x: 712, y: 380 },
      solids: [R(40, 140, 100, 310), R(660, 380, 100, 70)],
      nodraw: [[340, 0, 120, 450]],
      gifts: [[400, 285]] },
    { name: 'Coal Valley', tip: 'No engine. Dive deep enough to climb back out.',
      engine: false, ink: 760, par: 640, start: { x: 88, y: 134, a: 0.291 }, goal: { x: 712, y: 300 },
      solids: [[[40, 120], [140, 150], [140, 450], [40, 450]], R(660, 300, 100, 150)],
      hazards: [[330, 340, 140, 110], [330, 0, 140, 190]],
      gifts: [[255, 292], [400, 296]] },
    { name: 'Snow Shortage', tip: 'Barely any snow left. Only bridge what you must.',
      engine: true, ink: 385, par: 335, start: { x: 85, y: 330 }, goal: { x: 745, y: 240 },
      solids: [R(40, 330, 90, 120), R(210, 330, 90, 16), R(380, 300, 90, 16), R(550, 270, 90, 16), R(700, 240, 80, 210)],
      gifts: [[255, 314], [595, 254]] },
    { name: 'Christmas Eve Express', tip: 'Everything at once. Last parcel of the night!',
      engine: false, ink: 300, par: 150, start: { x: 85, y: 102.5, a: 0.271 }, goal: { x: 705, y: 300 },
      solids: [[[40, 90], [130, 115], [130, 450], [40, 450]], R(560, 300, 200, 150)],
      nodraw: [[250, 0, 230, 450]],
      hazards: [[480, 395, 40, 55]],
      springs: [[270, 425, 476, 425, 540]],
      gifts: [[370, 250], [545, 225]] }
  ];

  function pointInPoly(x, y, poly) {
    var inside = false;
    for (var i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      var xi = poly[i][0], yi = poly[i][1], xj = poly[j][0], yj = poly[j][1];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }
  function inRect(x, y, r, pad) {
    pad = pad || 0;
    return x > r[0] - pad && x < r[0] + r[2] + pad && y > r[1] - pad && y < r[1] + r[3] + pad;
  }

  function carParts(level) {
    var s = level.start, a = s.a || 0, c = Math.cos(a), sn = Math.sin(a);
    // s.x,s.y = ground point under car centre; normal points up-ish
    var nx = sn, ny = -c;
    var cx = s.x + nx * WR, cy = s.y + ny * WR;
    return [
      { x: cx - c * BASE / 2, y: cy - sn * BASE / 2, vx: 0, vy: 0, r: WR, wheel: true },
      { x: cx + c * BASE / 2, y: cy + sn * BASE / 2, vx: 0, vy: 0, r: WR, wheel: true },
      { x: cx + nx * TOPH, y: cy + ny * TOPH, vx: 0, vy: 0, r: TR, wheel: false }
    ];
  }

  /* Can the player put snow here? */
  function canDraw(level, x, y) {
    if (x < 2 || x > W - 2 || y < 2 || y > H - 2) return false;
    var i;
    var nd = level.nodraw || [], hz = level.hazards || [], sp = level.springs || [];
    for (i = 0; i < nd.length; i++) if (inRect(x, y, nd[i])) return false;
    for (i = 0; i < hz.length; i++) if (inRect(x, y, hz[i], 3)) return false;
    for (i = 0; i < sp.length; i++) if (x > sp[i][0] - 6 && x < sp[i][2] + 6 && Math.abs(y - sp[i][1]) < 10) return false;
    var p = carParts(level), ax = (p[0].x + p[1].x) / 2, ay = (p[0].y + p[1].y) / 2;
    var ux = p[1].x - p[0].x, uy = p[1].y - p[0].y, ul = Math.hypot(ux, uy); ux /= ul; uy /= ul;
    var lx = (x - ax) * ux + (y - ay) * uy, ly = -(x - ax) * uy + (y - ay) * ux;
    if (Math.abs(lx) < 24 && ly < 2 && ly > -40) return false;
    return true;
  }

  function makeSim(level, strokes) {
    var segs = [], i, j;
    function addSeg(x1, y1, x2, y2, spring) {
      if (x1 === x2 && y1 === y2) return;
      segs.push({ x1: x1, y1: y1, x2: x2, y2: y2, spring: spring || 0,
        minx: Math.min(x1, x2) - 12, maxx: Math.max(x1, x2) + 12, miny: Math.min(y1, y2) - 12, maxy: Math.max(y1, y2) + 12 });
    }
    for (i = 0; i < level.solids.length; i++) {
      var poly = level.solids[i];
      for (j = 0; j < poly.length; j++) { var a = poly[j], b = poly[(j + 1) % poly.length]; addSeg(a[0], a[1], b[0], b[1]); }
    }
    for (i = 0; i < strokes.length; i++) {
      var st = strokes[i];
      for (j = 0; j + 1 < st.length; j++) addSeg(st[j][0], st[j][1], st[j + 1][0], st[j + 1][1]);
    }
    var sp = level.springs || [];
    for (i = 0; i < sp.length; i++) addSeg(sp[i][0], sp[i][1], sp[i][2], sp[i][3], sp[i][4] || SPRINGV);

    var parts = carParts(level);
    var cons = [[0, 1], [0, 2], [1, 2]].map(function (c) {
      var p = parts[c[0]], q = parts[c[1]];
      return { a: c[0], b: c[1], len: Math.hypot(p.x - q.x, p.y - q.y) };
    });
    var gifts = (level.gifts || []).map(function (g) { return { x: g[0], y: g[1], got: false }; });
    var sim = { parts: parts, gifts: gifts, t: 0, state: 'run', reason: '', got: 0, events: [], springCd: 0, bounce: 0 };
    var lastX = 0, lastY = 0, lastT = 0;

    function project(iters) {
      var k, it, p, s;
      for (it = 0; it < iters; it++) {
        for (k = 0; k < 3; k++) {
          var c = cons[k], A = parts[c.a], B = parts[c.b];
          var dx = B.x - A.x, dy = B.y - A.y, d = Math.hypot(dx, dy) || 1e-6, diff = (d - c.len) / d / 2;
          A.x += dx * diff; A.y += dy * diff; B.x -= dx * diff; B.y -= dy * diff;
        }
        for (k = 0; k < 3; k++) {
          p = parts[k];
          for (var q = 0; q < segs.length; q++) {
            s = segs[q];
            if (p.x < s.minx || p.x > s.maxx || p.y < s.miny || p.y > s.maxy) continue;
            var ex = s.x2 - s.x1, ey = s.y2 - s.y1, l2 = ex * ex + ey * ey;
            var tt = ((p.x - s.x1) * ex + (p.y - s.y1) * ey) / l2; tt = tt < 0 ? 0 : tt > 1 ? 1 : tt;
            var qx = s.x1 + ex * tt, qy = s.y1 + ey * tt, ddx = p.x - qx, ddy = p.y - qy, dd = ddx * ddx + ddy * ddy;
            if (dd < p.r * p.r) {
              var dist = Math.sqrt(dd), nx, ny;
              if (dist > 1e-6) { nx = ddx / dist; ny = ddy / dist; }
              else { var el = Math.sqrt(l2); nx = ey / el; ny = -ex / el; }
              p.x = qx + nx * p.r; p.y = qy + ny * p.r; p.n = [nx, ny]; if (s.spring) p.sp = s.spring;
            }
          }
        }
      }
    }
    project(30);
    function sub(h) {
      var k, it, p, s;
      for (k = 0; k < 3; k++) {
        p = parts[k]; p.ox = p.x; p.oy = p.y; p.vy += G * h; p.x += p.vx * h; p.y += p.vy * h; p.n = null; p.sp = false;
      }
      project(4);
      var springN = null, springP = 0;
      for (k = 0; k < 3; k++) {
        p = parts[k]; p.vx = (p.x - p.ox) / h; p.vy = (p.y - p.oy) / h;
        if (p.n) {
          var n = p.n, vn = p.vx * n[0] + p.vy * n[1];
          if (vn < 0) { p.vx -= vn * n[0]; p.vy -= vn * n[1]; }
          var tx = -n[1], ty = n[0], vt = p.vx * tx + p.vy * ty, nv = vt;
          if (p.wheel) {
            if (level.engine) { if (vt < VMAX) nv = Math.min(VMAX, vt + ACC * h); }
            else nv = vt * (1 - 0.04 * h);
          } else nv = vt * (1 - 5 * h);
          p.vx += (nv - vt) * tx; p.vy += (nv - vt) * ty;
          if (p.sp) { springN = n; springP = p.sp; }
        }
      }
      if (springN && sim.springCd <= 0) {
        for (k = 0; k < 3; k++) {
          p = parts[k]; var v2 = p.vx * springN[0] + p.vy * springN[1];
          p.vx += (springP - v2) * springN[0]; p.vy += (springP - v2) * springN[1];
        }
        sim.springCd = 0.2; sim.bounce = 1; sim.events.push('boing');
      }
      sim.springCd -= h;
    }

    sim.step = function () {
      if (sim.state !== 'run') return;
      for (var k = 0; k < SUB; k++) sub(DT / SUB);
      sim.t += DT; sim.bounce *= 0.9;
      var cx = (parts[0].x + parts[1].x) / 2, cy = (parts[0].y + parts[1].y) / 2, i2, p, g;
      for (i2 = 0; i2 < gifts.length; i2++) {
        g = gifts[i2]; if (g.got) continue;
        for (var m = 0; m < 3; m++) { p = parts[m]; if (Math.hypot(p.x - g.x, p.y - g.y) < 20) { g.got = true; sim.got++; sim.events.push('gift'); break; } }
      }
      var hz = level.hazards || [];
      for (i2 = 0; i2 < hz.length; i2++) for (var m2 = 0; m2 < 3; m2++) {
        p = parts[m2]; if (inRect(p.x, p.y, hz[i2], p.r - 2)) { sim.state = 'fail'; sim.reason = 'coal'; return; }
      }
      var go = level.goal;
      if (Math.abs(cx - go.x) < 20 && cy > go.y - 48 && cy < go.y + 6) { sim.state = 'win'; return; }
      if (cy > H + 60 || cx < -60 || cx > W + 60 || cy < -400) { sim.state = 'fail'; sim.reason = 'fell'; return; }
      if (sim.t - lastT > 2.5) {
        if (Math.hypot(cx - lastX, cy - lastY) < 5) { sim.state = 'fail'; sim.reason = 'stuck'; return; }
        lastX = cx; lastY = cy; lastT = sim.t;
      }
      if (sim.t > 25) { sim.state = 'fail'; sim.reason = 'time'; }
    };
    return sim;
  }

  function strokesLength(strokes) {
    var L = 0;
    for (var i = 0; i < strokes.length; i++) L -= strokes[i].free || 0;
    for (var i = 0; i < strokes.length; i++) for (var j = 0; j + 1 < strokes[i].length; j++)
      L += Math.hypot(strokes[i][j + 1][0] - strokes[i][j][0], strokes[i][j + 1][1] - strokes[i][j][1]);
    return Math.max(0, L);
  }

  /* A line that starts (or ends) near the van is tied into the ground under its wheels,
     so pressing on or right beside the van always gives a road it can drive onto. */
  function anchor(level, pts) {
    if (!pts || pts.length < 2) return pts;
    var p = carParts(level), r = p[0], f = p[1];
    var ax = (r.x + f.x) / 2, ay = (r.y + f.y) / 2, ux = f.x - r.x, uy = f.y - r.y, ul = Math.hypot(ux, uy); ux /= ul; uy /= ul;
    var nx = -uy, ny = ux; // points down, away from the van's roof
    var rg = [r.x + nx * (WR + 1), r.y + ny * (WR + 1)], fg = [f.x + nx * (WR + 1), f.y + ny * (WR + 1)];
    function near(q) { var lx = (q[0] - ax) * ux + (q[1] - ay) * uy, ly = (q[0] - ax) * nx + (q[1] - ay) * ny; return lx > -45 && lx < 70 && ly > -45 && ly < 40; }
    var a = pts[0], z = pts[pts.length - 1];
    if (!near(a) && near(z)) { pts = pts.slice().reverse(); a = pts[0]; }
    if (!near(a)) return pts;
    // drop the user's points that sit beside/under the van; the road starts under the back wheel
    var k = 0;
    while (k < pts.length - 1 && ((pts[k][0] - ax) * ux + (pts[k][1] - ay) * uy) < 28) k++;
    var out = [rg, fg].concat(pts.slice(k));
    out.free = Math.hypot(fg[0] - rg[0], fg[1] - rg[1]) + Math.hypot(out[2][0] - fg[0], out[2][1] - fg[1]);
    return out;
  }

  /* Resample to ~6px spacing, then round off jitter and sharp kinks (ends stay put). */
  function smooth(pts) {
    var d = [pts[0]], i, acc = 0;
    for (i = 1; i < pts.length; i++) {
      var a = d[d.length - 1], b = pts[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      while (L >= 6) { a = [a[0] + (b[0] - a[0]) * 6 / L, a[1] + (b[1] - a[1]) * 6 / L]; d.push(a); L -= 6; }
    }
    var last = pts[pts.length - 1], e = d[d.length - 1];
    if (Math.hypot(last[0] - e[0], last[1] - e[1]) > 0.5) d.push(last);
    var n = d.length, out = [];
    for (i = 0; i < n; i++) {
      var k = Math.min(4, i, n - 1 - i), sx = 0, sy = 0;
      for (var j = i - k; j <= i + k; j++) { sx += d[j][0]; sy += d[j][1]; }
      out.push([sx / (2 * k + 1), sy / (2 * k + 1)]);
    }
    out.free = pts.free || 0;
    return out;
  }

  /* Score for a finished run. */
  function score(level, inkUsed, got, time) {
    var nG = (level.gifts || []).length;
    var inkBonus = Math.max(0, Math.round(400 * (1 - inkUsed / level.ink)));
    var timeBonus = Math.max(0, Math.round(200 - time * 12));
    var stars = 1 + (got === nG ? 1 : 0) + (inkUsed <= level.par ? 1 : 0);
    return { base: 500, gifts: got * 250, ink: inkBonus, time: timeBonus, stars: stars,
      total: 500 + got * 250 + inkBonus + timeBonus + (stars === 3 ? 300 : 0), perfect: stars === 3 ? 300 : 0 };
  }

  var api = { W: W, H: H, WR: WR, TR: TR, LEVELS: LEVELS, makeSim: makeSim, canDraw: canDraw, carParts: carParts,
    strokesLength: strokesLength, smooth: smooth, anchor: anchor, score: score, pointInPoly: pointInPoly, inRect: inRect };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Core = api;
})(typeof window !== 'undefined' ? window : this);
