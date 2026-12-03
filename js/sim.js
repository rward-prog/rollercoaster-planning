/* Marble test: a rolling marble on the track, energy conserved (no friction yet).
   Works out where the marble stops or leaves the track. Shows no energy or speed numbers. */
(function () {
  'use strict';
  const P = window.PCP, C = P.CONFIG, V = P.V, S = C.sizes;
  P.sim = P.sim || {};

  const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

  // Marble-center points for every piece in the chain, in order
  function rawPoints(chain, R) {
    const r = C.marble.diameter / 2, pts = [], first = [], offsets = [];
    let off = 0;
    chain.forEach((p, k) => {
      const res = R[p.id];
      offsets.push(off); first.push(pts.length);
      const kind = p.type === 'loop' ? 'loop' : (p.type === 'funnel' ? 'funnel' : 'flat');
      res.main.forEach(s => pts.push({ c: V.add(s.p, V.scale(s.u, r)), u: s.u, f: s.s / res.length, k, kind }));
      off += res.length;
    });
    return { pts, first, offsets };
  }

  function resample(pts, first, ds) {
    const n = pts.length, s = [0];
    for (let i = 1; i < n; i++) s[i] = s[i - 1] + V.len(V.sub(pts[i].c, pts[i - 1].c));
    const total = s[n - 1], m = Math.max(4, Math.round(total / ds)), out = [];
    let j = 0;
    for (let i = 0; i <= m; i++) {
      const target = total * i / m;
      while (j < n - 2 && s[j + 1] < target) j++;
      const seg = s[j + 1] - s[j], t = seg > 1e-9 ? (target - s[j]) / seg : 0, a = pts[j], b = pts[j + 1];
      const near = t < 0.5 ? a : b;
      out.push({
        c: lerp3(a.c, b.c, t), u: V.norm(lerp3(a.u, b.u, t)),
        f: a.k === b.k ? a.f + (b.f - a.f) * t : near.f, k: near.k, kind: near.kind
      });
    }
    return { out, step: total / m, junctions: first.slice(1).map(i => s[i]), total };
  }

  function boxSmooth(arr, m) {
    const n = arr.length, out = new Array(n);
    for (let i = 0; i < n; i++) {
      const lo = Math.max(0, i - m), hi = Math.min(n - 1, i + m);
      let x = 0, y = 0, z = 0;
      for (let k = lo; k <= hi; k++) { x += arr[k][0]; y += arr[k][1]; z += arr[k][2]; }
      const c = hi - lo + 1; out[i] = [x / c, y / c, z / c];
    }
    return out;
  }

  const ORD = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];
  function nameOf(chain, k) {
    const type = chain[k].type; let n = 0;
    for (let i = 0; i <= k; i++) if (chain[i].type === type) n++;
    let total = 0; chain.forEach(p => { if (p.type === type) total++; });
    const label = P.label(type).replace(' (optional)', '');
    return total > 1 ? 'the ' + (ORD[n - 1] || ('#' + n)) + ' ' + label : 'the ' + label;
  }

  // After a finished ride the marble keeps going: off the end of the track, across the base, off the table, down to the floor.
  function buildExit(frames, chain, R) {
    const M = C.marble, g = M.gravity, r = M.diameter / 2, L = C.base.length, W = C.base.width, T = C.base.thickness;
    const last = frames[frames.length - 1], prev = frames[Math.max(0, frames.length - 4)];
    const yaw = R[chain[chain.length - 1].id].end.yaw * Math.PI / 180, hx = Math.cos(yaw), hz = Math.sin(yaw);
    const dxz = Math.hypot(last.c[0] - prev.c[0], last.c[2] - prev.c[2]), sl = dxz > 1e-6 ? (last.c[1] - prev.c[1]) / dxz : 0;
    const sp = Math.max(30, Math.min(55, last.v * 0.5)), hs = sp / Math.sqrt(1 + sl * sl);   // leaves the track at a modest, funny speed
    let p = last.c.slice(), v = [hx * hs, sl * hs, hz * hs];
    const cx = L / 2, cz = W / 2, TW = P.TABLE.width, TD = P.TABLE.depth, tableTop = -T, floorY = -P.TABLE.height;
    const inRect = (x, z, x0, x1, z0, z1) => x >= x0 && x <= x1 && z >= z0 && z <= z1;
    const out = [{ c: p.slice() }], dt = 1 / 240, rec = 1 / 60;
    let t = 0, nextRec = rec, fellAt = null;
    while (t < 5) {
      v[1] -= g * dt; p = [p[0] + v[0] * dt, p[1] + v[1] * dt, p[2] + v[2] * dt];
      let surf, kind;
      if (inRect(p[0], p[2], 0, L, 0, W)) { surf = r; kind = 'base'; }
      else if (inRect(p[0], p[2], cx - TW / 2, cx + TW / 2, cz - TD / 2, cz + TD / 2)) { surf = tableTop + r; kind = 'table'; }
      else { surf = floorY + r; kind = 'floor'; }
      if (p[1] <= surf) {
        p[1] = surf;
        if (v[1] < -6) { v[1] = -v[1] * (kind === 'floor' ? 0.5 : 0.4); if (kind === 'floor') { v[0] *= 0.7; v[2] *= 0.7; } } else v[1] = 0;
        const hsp = Math.hypot(v[0], v[2]);
        if (hsp > 0) { const k = Math.max(0, hsp - (kind === 'floor' ? 380 : 4) * dt) / hsp; v[0] *= k; v[2] *= k; }
      }
      if (fellAt === null && p[1] < tableTop - 2) fellAt = t;
      t += dt;
      if (t >= nextRec) { out.push({ c: p.slice() }); nextRec += rec; }
      if (kind === 'floor' && p[1] <= surf + 1e-6 && Math.hypot(v[0], v[2]) < 2 && Math.abs(v[1]) < 2) break;
    }
    const list = P.LOST_MARBLE_MESSAGES || ['Uh oh! I rolled off the table. Go find me!'];
    return { frames: out, dt: rec, duration: (out.length - 1) * rec, bubbleAt: fellAt === null ? (out.length - 1) * rec : fellAt, msg: list[Math.floor(Math.random() * list.length)] };
  }

  // chain: array of track pieces in order. startSel: {pid, f} or null.
  P.sim.run = function (chain, R, startSel) {
    const M = C.marble, G = M.gravity, K = G * 2 / (1 + M.inertiaFactor);
    const raw = rawPoints(chain, R);
    const rs = resample(raw.pts, raw.first, M.step), ds = rs.step, a = rs.out, n = a.length;

    // piece ranges (samples that belong to the same piece)
    const lo = new Array(n), hi = new Array(n);
    for (let i = 0; i < n;) { let j = i; while (j + 1 < n && a[j + 1].k === a[i].k) j++; for (let q = i; q <= j; q++) { lo[q] = i; hi[q] = j; } i = j + 1; }

    // light smoothing inside each piece only (never across a junction)
    const c0 = a.map(q => q.c), c = new Array(n), mm = Math.max(1, Math.round(0.5 / ds));
    for (let i = 0; i < n; i++) {
      const l = Math.max(lo[i], i - mm), h2 = Math.min(hi[i], i + mm); let x = 0, y = 0, z = 0;
      for (let k = l; k <= h2; k++) { x += c0[k][0]; y += c0[k][1]; z += c0[k][2]; }
      const cnt = h2 - l + 1; c[i] = [x / cnt, y / cnt, z / cnt];
    }
    c[0] = c0[0]; c[n - 1] = c0[n - 1];

    // tangent, up-normal, curvature (all measured inside one piece)
    const cum = [0]; for (let i = 1; i < n; i++) cum[i] = cum[i - 1] + V.len(V.sub(c[i], c[i - 1]));
    const T = [], U = [];
    for (let i = 0; i < n; i++) {
      const i1 = Math.min(hi[i], i + 1), i0b = Math.max(lo[i], i - 1);
      const t = i1 > i0b ? V.norm(V.sub(c[i1], c[i0b])) : [1, 0, 0];
      T.push(t);
      let u;
      if (a[i].kind === 'flat') { u = V.sub([0, 1, 0], V.scale(t, t[1])); if (V.len(u) < 1e-4) u = [1, 0, 0]; }
      else u = V.sub(a[i].u, V.scale(t, V.dot(a[i].u, t)));
      U.push(V.norm(u));
    }
    const h = Math.max(1, Math.round(M.curvatureBaseline / ds));
    const kap = [];
    for (let i = 0; i < n; i++) {
      const j0 = Math.max(lo[i], i - h), j1 = Math.min(hi[i], i + h);
      if (j1 - j0 < 2) { kap.push([0, 0, 0]); continue; }
      kap.push(V.scale(V.sub(T[j1], T[j0]), 1 / Math.max(1e-6, cum[j1] - cum[j0])));
    }
    // where two pieces meet at different slopes, the paper bends over about bendLength inches
    for (let i = 1; i < n; i++) {
      if (a[i].k === a[i - 1].k) continue;
      const dT = V.sub(T[i], T[i - 1]), mag = V.len(dT);
      if (mag < 1e-6) continue;
      const ang = Math.acos(Math.max(-1, Math.min(1, V.dot(T[i], T[i - 1])))), dir = V.scale(dT, 1 / mag), sj = cum[i];
      for (let q = 0; q < n; q++) if (Math.abs(cum[q] - sj) < M.bendLength / 2) kap[q] = V.add(kap[q], V.scale(dir, ang / M.bendLength));
    }

    // where the marble starts
    let i0 = 0;
    if (startSel) {
      const k = chain.findIndex(p => p.id === startSel.pid);
      if (k >= 0) { let bd = 1e9; for (let i = 0; i < n; i++) if (a[i].k === k && Math.abs(a[i].f - startSel.f) < bd) { bd = Math.abs(a[i].f - startSel.f); i0 = i; } }
    }

    // energy, then first thing that goes wrong
    const yc0 = c[i0][1], v = new Array(n).fill(0);
    for (let i = 0; i < n; i++) v[i] = Math.sqrt(Math.max(0, K * (yc0 - c[i][1])));
    let end = n - 1, fail = null;
    for (let i = i0 + 1; i < n; i++) {
      if (yc0 - c[i][1] <= M.stallTolerance) { end = i - 1; fail = 'stall'; break; }
      if (a[i].kind !== 'funnel' && i > i0 + 2) {
        const N = v[i] * v[i] * V.dot(kap[i], U[i]) + G * U[i][1];
        if (N < 0) { end = i; fail = 'lift'; break; }
      }
    }

    // timeline
    const frames = []; let t = 0;
    for (let i = i0; i <= end; i++) {
      if (i > i0) {
        const vavg = (v[i - 1] + v[i]) / 2, dt = Math.min(1.5, V.len(V.sub(c[i], c[i - 1])) / Math.max(1e-3, vavg));
        t += dt;
      }
      const k = a[i].k, gs = raw.offsets[k] + a[i].f * R[chain[k].id].length;
      frames.push({ c: c[i], v: v[i], t, gs, k, f: a[i].f, i });
    }
    let vmax = 0; frames.forEach(f => { vmax = Math.max(vmax, f.v); });

    // message
    const last = frames[frames.length - 1], k = last.k, nm = nameOf(chain, k), idx = last.i;
    let outcome;
    if (!fail) outcome = { type: 'finish', ok: true, title: 'Made it to the end!', detail: 'The marble rolled the whole track.' };
    else if (fail === 'stall') {
      if (frames.length <= 3) outcome = { type: 'stall', ok: false, title: "The marble couldn't get started.", detail: 'The track at the start is flat or goes uphill. Give the first piece some downhill drop.' };
      else {
        const climbing = T[idx][1] > 0.02;
        if (a[idx].kind === 'loop') outcome = { type: 'stall', ok: false, title: 'Ran out of energy in ' + nm + '.', detail: "The marble couldn't climb all the way up the loop. It needs more height before the loop." };
        else if (a[idx].kind === 'funnel') outcome = { type: 'stall', ok: false, title: 'Ran out of energy in ' + nm + '.', detail: 'The marble stopped in the funnel. It needs more height at the start.' };
        else outcome = { type: 'stall', ok: false, title: 'Ran out of energy on ' + nm + '.', detail: climbing ? 'The marble stopped while climbing. The start needs to be higher than the top of this hill.' : 'The marble stopped here. It needs more height at the start.' };
      }
    } else {
      if (a[idx].kind === 'loop') outcome = { type: 'lift', ok: false, title: 'Fell out of the loop on ' + nm + '.', detail: 'The marble was too slow at the top. It needs more height before the loop.' };
      else if (U[idx][1] > 0.2 && V.dot(kap[idx], U[idx]) < 0) outcome = { type: 'lift', ok: false, title: 'Flew off the top of a hill on ' + nm + '.', detail: 'The marble was going too fast over the crest. Try a gentler or lower hill.' };
      else outcome = { type: 'lift', ok: false, title: 'Left the track on ' + nm + '.', detail: 'The marble could not follow the track here.' };
    }

    const result = { frames, total: t, vmax, outcome, headId: chain[0].id, startIndex: 0 };
    if (outcome.ok) result.exit = buildExit(frames, chain, R);
    return result;
  };

  // marble position at time t
  P.sim.at = function (res, t) {
    const f = res.frames;
    if (res.exit && t > res.total) {                 // rolling off the table
      const e = res.exit, te = Math.min(t - res.total, e.duration), k = te / e.dt, i = Math.min(e.frames.length - 1, Math.floor(k)), j = Math.min(e.frames.length - 1, i + 1), u = k - i;
      const a = e.frames[i].c, b = e.frames[j].c;
      return { c: lerp3(a, b, u), gs: f[f.length - 1].gs, i: f.length - 1, exit: true, te };
    }
    if (t <= 0) return { c: f[0].c, gs: f[0].gs, i: 0 };
    if (t >= res.total) { const L = f[f.length - 1]; return { c: L.c, gs: L.gs, i: f.length - 1 }; }
    let lo = 0, hi = f.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (f[mid].t <= t) lo = mid; else hi = mid; }
    const a = f[lo], b = f[hi], u = (t - a.t) / Math.max(1e-9, b.t - a.t);
    return { c: lerp3(a.c, b.c, u), gs: a.gs + (b.gs - a.gs) * u, i: lo };
  };
})();
