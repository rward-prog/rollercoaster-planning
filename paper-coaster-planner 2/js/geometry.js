/* Geometry: shapes of every piece, and 3D faces to draw them. */
(function () {
  'use strict';
  const P = window.PCP, C = P.CONFIG, S = C.sizes;

  const V = {
    add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
    sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
    scale: (a, k) => [a[0] * k, a[1] * k, a[2] * k],
    dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
    cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
    len: a => Math.hypot(a[0], a[1], a[2]),
    norm: a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
  };
  P.V = V;

  const TRACK = ['straight', 'sharp', 'wide', 'loop', 'funnel', 'merge', 'switch'];
  P.TRACK_TYPES = TRACK;
  P.isTrack = t => TRACK.indexOf(t) >= 0;
  P.label = id => { const m = P.PIECES.find(p => p.id === id); return m ? m.label : id; };

  // ---------- Track shapes in local coordinates (x forward, y up, z to the right) ----------
  function localShape(p) {
    const f = p.flip ? -1 : 1, drop = Number(p.drop) || 0;
    const out = { main: [], ribbons: null, end: null, rigid: false, cone: null };
    const add = (arr, x, y, z, u) => arr.push({ p: [x, y, z], u: u || null });
    const m = out.main;
    switch (p.type) {
      case 'straight': {
        const L = S.straightLength, n = 4;
        for (let i = 0; i <= n; i++) add(m, L * i / n, -drop * i / n, 0);
        out.end = { p: [L, -drop, 0], dyaw: 0 };
        break;
      }
      case 'sharp': case 'wide': {
        const R = p.type === 'sharp' ? S.sharpRadius : S.wideRadius, n = 12;
        for (let i = 0; i <= n; i++) {
          const a = Math.PI / 2 * i / n;
          add(m, R * Math.sin(a), -drop * i / n, f * R * (1 - Math.cos(a)));
        }
        out.end = { p: [R, -drop, f * R], dyaw: f * 90 };
        break;
      }
      case 'loop': {
        const r = S.loopRadius, lead = S.loopLead, off = S.loopOffset * f, n = 48;
        add(m, 0, 0, 0, [0, 1, 0]);
        add(m, lead / 2, 0, 0, [0, 1, 0]);
        for (let i = 0; i <= n; i++) {
          const th = 2 * Math.PI * i / n;
          add(m, lead + r * Math.sin(th), r * (1 - Math.cos(th)), off * i / n, [-Math.sin(th), Math.cos(th), 0]);
        }
        add(m, lead * 1.5, 0, off, [0, 1, 0]);
        add(m, lead * 2, 0, off, [0, 1, 0]);
        out.end = { p: [lead * 2, 0, off], dyaw: 0 };
        out.rigid = true;
        break;
      }
      case 'funnel': {
        const rt = S.funnelTopRadius, rb = S.funnelBottomRadius, d = S.funnelDepth, cx = rt, outL = S.funnelOut;
        out.cone = { cx, r0: rt, r1: rb, y0: 0, y1: -d };
        add(m, 0, 0, 0); add(m, cx, 0, 0); add(m, cx, -d, 0); add(m, outL, -d, 0);
        out.ribbons = [
          [{ p: [0, 0, 0], u: null }, { p: [0.6, 0, 0], u: null }],
          [{ p: [cx, -d, 0], u: null }, { p: [outL, -d, 0], u: null }]
        ];
        out.end = { p: [outL, -d, 0], dyaw: 0 };
        out.rigid = true;
        break;
      }
      case 'merge': case 'switch': {
        const L = p.type === 'merge' ? S.mergeLength : S.switchLength, n = 4;
        for (let i = 0; i <= n; i++) add(m, L * i / n, -drop * i / n, 0);
        const br = [];
        for (let i = 0; i <= 5; i++) {
          const t = i / 5;
          if (p.type === 'merge') br.push({ p: [3 * t, -drop * 0.5 * t, f * 2.8 * (1 - t)], u: null });
          else br.push({ p: [3 + 3 * t, -drop * (0.5 + 0.5 * t), f * 2.8 * t], u: null });
        }
        out.ribbons = [m, br];
        out.end = { p: [L, -drop, 0], dyaw: 0 };
        break;
      }
    }
    return out;
  }

  // Place a track piece in the world, starting from {x,y,z,yaw(deg)}
  P.solve = function (p, start) {
    const sh = localShape(p);
    const yaw = start.yaw * Math.PI / 180, c = Math.cos(yaw), s = Math.sin(yaw);
    const tp = l => [start.x + l[0] * c - l[2] * s, start.y + l[1], start.z + l[0] * s + l[2] * c];
    const td = l => [l[0] * c - l[2] * s, l[1], l[0] * s + l[2] * c];
    const finish = (list, withS) => {
      const w = list.map(q => ({ p: tp(q.p), u: q.u ? td(q.u) : null }));
      for (let i = 0; i < w.length; i++) {
        const a = w[Math.max(0, i - 1)].p, b = w[Math.min(w.length - 1, i + 1)].p;
        const t = V.norm(V.sub(b, a));
        w[i].t = t;
        if (!w[i].u) {
          const up = [0, 1, 0];
          let u = V.sub(up, V.scale(t, V.dot(up, t)));
          if (V.len(u) < 1e-4) u = [1, 0, 0];
          w[i].u = V.norm(u);
        } else w[i].u = V.norm(w[i].u);
      }
      if (withS) { let acc = 0; for (let i = 0; i < w.length; i++) { if (i > 0) acc += V.len(V.sub(w[i].p, w[i - 1].p)); w[i].s = acc; } }
      return w;
    };
    const main = finish(sh.main, true);
    const ribbons = (sh.ribbons || [sh.main]).map(l => l === sh.main ? main : finish(l, false));
    let cone = null;
    if (sh.cone) {
      const N = 18, top = [], bot = [], k = sh.cone;
      for (let i = 0; i < N; i++) {
        const a = 2 * Math.PI * i / N;
        top.push(tp([k.cx + k.r0 * Math.cos(a), k.y0, k.r0 * Math.sin(a)]));
        bot.push(tp([k.cx + k.r1 * Math.cos(a), k.y1, k.r1 * Math.sin(a)]));
      }
      cone = { top, bot };
    }
    const e = tp(sh.end.p);
    let eyaw = (start.yaw + sh.end.dyaw) % 360;
    return {
      start: { x: start.x, y: start.y, z: start.z, yaw: start.yaw },
      end: { x: e[0], y: e[1], z: e[2], yaw: eyaw },
      main, ribbons, cone, rigid: sh.rigid, length: main[main.length - 1].s
    };
  };

  // ---------- Frame piece geometry ----------
  P.dirOf = idx => { const a = (idx || 0) * Math.PI / 4; return [Math.cos(a), Math.sin(a)]; };
  P.frameGeom = function (p) {
    switch (p.type) {
      case 'column': return { x: p.x, z: p.z, y0: p.y || 0, y1: (p.y || 0) + p.h };
      case 'beam': return { a: [p.x1, p.y, p.z1], b: [p.x2, p.y, p.z2], y: p.y };
      case 'diag': { const d = P.dirOf(p.rot), r = p.run || S.diagRun;
        return { a: [p.x, p.y, p.z], b: [p.x + d[0] * r, p.y + r, p.z + d[1] * r] }; }
      case 'shelf': { const d = P.dirOf(p.rot), L = S.shelfLength;
        return { a: [p.x, p.y, p.z], b: [p.x + d[0] * L, p.y, p.z + d[1] * L],
                 cx: p.x + d[0] * L / 2, cz: p.z + d[1] * L / 2, y: p.y }; }
    }
    return null;
  };

  // ---------- Faces ----------
  function segBox(a, b, w, h, hint, pid, color, alpha) {
    const ax = V.sub(b, a), L = V.len(ax);
    if (L < 1e-6) return [];
    const d = V.scale(ax, 1 / L);
    let hh = hint;
    if (Math.abs(V.dot(d, hh)) > 0.95) hh = [1, 0, 0];
    const s = V.norm(V.cross(d, hh)), v = V.cross(s, d);
    const nseg = Math.max(1, Math.ceil(L / 3));
    const ring = k => {
      const c = V.add(a, V.scale(d, L * k / nseg)), sw = V.scale(s, w / 2), vh = V.scale(v, h / 2);
      return [V.add(V.add(c, sw), vh), V.add(V.sub(c, sw), vh), V.sub(V.sub(c, sw), vh), V.sub(V.add(c, sw), vh)];
    };
    const faces = [];
    for (let k = 0; k < nseg; k++) {
      const r0 = ring(k), r1 = ring(k + 1);
      for (let j = 0; j < 4; j++) faces.push({ v: [r0[j], r0[(j + 1) % 4], r1[(j + 1) % 4], r1[j]], c: color, a: alpha, pid });
    }
    faces.push({ v: ring(0), c: color, a: alpha, pid });
    faces.push({ v: ring(nseg), c: color, a: alpha, pid });
    return faces;
  }

  function ribbonFaces(list, pid, color, alpha) {
    const hw = C.trackWidth / 2, wh = C.wallHeight, faces = [];
    const e = list.map(s => {
      const lv = V.norm(V.cross(s.t, s.u));
      return { L: V.sub(s.p, V.scale(lv, hw)), R: V.add(s.p, V.scale(lv, hw)), u: V.scale(s.u, wh) };
    });
    for (let i = 0; i < e.length - 1; i++) {
      const a = e[i], b = e[i + 1];
      faces.push({ v: [a.L, a.R, b.R, b.L], c: color, a: alpha, pid });
      faces.push({ v: [a.L, V.add(a.L, a.u), V.add(b.L, b.u), b.L], c: color, a: alpha, pid });
      faces.push({ v: [a.R, V.add(a.R, a.u), V.add(b.R, b.u), b.R], c: color, a: alpha, pid });
    }
    return faces;
  }

  P.pieceFaces = function (p, res, opt) {
    opt = opt || {};
    const alpha = opt.alpha || 1, pid = opt.pid != null ? opt.pid : p.id, ghost = !!opt.ghost;
    let faces = [];
    if (P.isTrack(p.type)) {
      const color = C.colors[p.type];
      res.ribbons.forEach(r => { faces = faces.concat(ribbonFaces(r, pid, color, alpha)); });
      if (res.cone) {
        const N = res.cone.top.length;
        for (let i = 0; i < N; i++) {
          const j = (i + 1) % N;
          faces.push({ v: [res.cone.top[i], res.cone.top[j], res.cone.bot[j], res.cone.bot[i]], c: color, a: Math.min(alpha, 0.88), pid });
        }
      }
    } else {
      const g = P.frameGeom(p), color = C.colors.frame;
      if (p.type === 'column') {
        faces = segBox([g.x, g.y0, g.z], [g.x, g.y1, g.z], S.columnSize, S.columnSize, [1, 0, 0], pid, color, alpha);
      } else if (p.type === 'beam') {
        faces = segBox(g.a, g.b, S.beamSize, S.beamSize, [0, 1, 0], pid, color, alpha);
      } else if (p.type === 'diag') {
        faces = segBox(g.a, g.b, 0.7, 0.25, [0, 1, 0], pid, color, alpha);
      } else if (p.type === 'shelf') {
        faces = segBox([g.a[0], g.a[1] - 0.125, g.a[2]], [g.b[0], g.b[1] - 0.125, g.b[2]], S.shelfWidth, 0.25, [0, 1, 0], pid, color, alpha);
      }
    }
    if (ghost) faces.forEach(f => { f.ghost = true; });
    return faces;
  };
})();
