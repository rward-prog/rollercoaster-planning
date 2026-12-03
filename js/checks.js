/* Checks: stability (red pieces), the design checklist, piece counts, height profile. */
(function () {
  'use strict';
  const P = window.PCP, C = P.CONFIG, V = P.V, S = C.sizes;

  function distPtSeg(p, a, b) {
    const ab = V.sub(b, a), ap = V.sub(p, a);
    const t = Math.max(0, Math.min(1, V.dot(ap, ab) / Math.max(1e-9, V.dot(ab, ab))));
    return V.len(V.sub(p, V.add(a, V.scale(ab, t))));
  }
  function distXZSeg(p, a, b) { return distPtSeg([p[0], 0, p[2]], [a[0], 0, a[2]], [b[0], 0, b[2]]); }
  P.distPtSeg = distPtSeg;

  P.analyze = function (state, R) {
    const pieces = state.pieces, L = C.base.length, W = C.base.width;
    const flagged = new Map();
    const flag = (id, msg) => {
      if (!flagged.has(id)) flagged.set(id, []);
      const arr = flagged.get(id);
      if (arr.indexOf(msg) < 0) arr.push(msg);
    };

    const cols = [], beams = [], shelves = [], diags = [], tracks = [];
    pieces.forEach(p => {
      if (P.isTrack(p.type)) { if (R[p.id]) tracks.push(p); return; }
      const g = P.frameGeom(p);
      if (p.type === 'column') cols.push(Object.assign({ id: p.id }, g));
      else if (p.type === 'beam') beams.push(Object.assign({ id: p.id }, g));
      else if (p.type === 'shelf') shelves.push(Object.assign({ id: p.id }, g));
      else if (p.type === 'diag') diags.push(Object.assign({ id: p.id }, g));
    });

    // a column near (x,y,z), forgiving: 1.5 in. sideways, 0.8 in. up or down
    const colAt = (x, y, z, tol, yTol) => cols.find(c => Math.hypot(x - c.x, z - c.z) <= (tol || 1.5) && y >= c.y0 - (yTol || 0.8) && y <= c.y1 + (yTol || 0.8));

    // ----- Columns -----
    const edge = S.columnFoot + S.columnSize / 2;     // center must stay this far from the edge so the foot fits
    cols.forEach(c => {
      if (c.onBase) {
        if (c.x < 0 || c.x > L || c.z < 0 || c.z > W) flag(c.id, 'Column is off the base.');
        else if (Math.min(c.x, L - c.x, c.z, W - c.z) < edge - 0.25) flag(c.id, 'Column is too close to the edge. Its foot needs about 1 in. on the base.');
      } else {
        const below = cols.find(o => o.id !== c.id && Math.hypot(o.x - c.x, o.z - c.z) < 0.7 && Math.abs(o.y1 - (c.y0 + S.columnOverlap)) < 0.6);
        if (!below) flag(c.id, 'Column is floating. Stack it on another column or stand it on the base.');
      }
    });
    // stack heights; tall stacks need beams (a beam about every 18 in. of height)
    const T = C.tallColumn;
    cols.filter(c => c.onBase).forEach(base => {
      const stack = [base]; let cur = base;
      for (let g = 0; g < 20; g++) {
        const up = cols.find(o => o.id !== cur.id && !stack.includes(o) && Math.hypot(o.x - cur.x, o.z - cur.z) < 0.7 && Math.abs(o.y0 - (cur.y1 - S.columnOverlap)) < 0.6);
        if (!up) break; stack.push(up); cur = up;
      }
      const top = stack[stack.length - 1], total = top.y1;
      base.stackTop = total;
      if (T.enabled && total > T.every + 0.01) {
        const need = Math.ceil(total / T.every) - 1, levels = new Set();
        beams.forEach(b => [b.a, b.b].forEach(e => {
          if (Math.hypot(e[0] - base.x, e[2] - base.z) <= 1.5 && e[1] >= 0 && e[1] <= total + 0.8) levels.add(Math.round(e[1] * 2));
        }));
        if (levels.size < need) flag(top.id, 'Tall stack needs a beam to brace it.');
      }
    });

    // ----- Beams -----
    beams.forEach(b => {
      if (!colAt(b.a[0], b.a[1], b.a[2]) || !colAt(b.b[0], b.b[1], b.b[2])) flag(b.id, 'Beam needs to connect two columns.');
      if (Math.hypot(b.b[0] - b.a[0], b.b[2] - b.a[2]) > S.beamLength + 0.2) flag(b.id, 'Beam is longer than the paper strip (' + S.beamLength + ' in.).');
    });

    // ----- Diagonal supports (forgiving): one end on a column, the other on a column, a beam, or the base -----
    const onBaseSpot = e => e[1] <= 0.8 && e[0] >= -1 && e[0] <= L + 1 && e[2] >= -1 && e[2] <= W + 1;
    diags.forEach(d => {
      const touch = e => {
        if (colAt(e[0], e[1], e[2], 1.6, 0.8)) return 'col';
        if (beams.some(b => distPtSeg(e, b.a, b.b) <= 1.5)) return 'beam';
        if (onBaseSpot(e)) return 'base';
        return null;
      };
      const ta = touch(d.a), tb = touch(d.b);
      if (!ta || !tb || (ta !== 'col' && tb !== 'col')) flag(d.id, 'Diagonal support should connect a column to a beam, another column, or the base.');
      if (V.len(V.sub(d.b, d.a)) > d.max + 0.3) flag(d.id, 'Diagonal is longer than its paper strip (' + d.max + ' in.).');
      [d.a, d.b].forEach(e => { if (e[1] <= 0.8 && (e[0] < -1 || e[0] > L + 1 || e[2] < -1 || e[2] > W + 1)) flag(d.id, 'The diagonal\'s base tab hangs off the base.'); });
    });

    // gentle tips (not red): a column standing on the base should have a diagonal down to the floor
    const tips = [];
    cols.filter(c => c.onBase).forEach(c => {
      const top = c.stackTop || c.y1;
      const ok = diags.some(d => [d.a, d.b].some((e, i) => {
        const o = i === 0 ? d.b : d.a;
        return Math.hypot(e[0] - c.x, e[2] - c.z) <= 1.6 && e[1] >= -0.2 && e[1] <= top + 0.8 && o[1] <= 0.8;
      }));
      if (!ok) tips.push({ id: c.id, msg: 'No diagonal from this column to the floor yet. Add one to brace it.' });
    });

    // ----- Shelves -----
    shelves.forEach(s => {
      if (!colAt(s.a[0], s.a[1], s.a[2])) flag(s.id, 'Shelf must be attached to a column.');
    });

    // ----- Track support -----
    const supported = q => {
      if (q[1] <= 0.7 && q[0] >= -1.5 && q[0] <= L + 1.5 && q[2] >= -1.5 && q[2] <= W + 1.5) return true;
      for (const c of cols) if (Math.hypot(q[0] - c.x, q[2] - c.z) <= 1.5 && Math.abs(q[1] - c.y1) <= 1.6) return true;
      for (const s of shelves) if (Math.abs(q[1] - s.y) <= 1.5 && distXZSeg(q, s.a, s.b) <= 1.3) return true;
      for (const b of beams) if (Math.abs(q[1] - b.y) <= 1.6 && distXZSeg(q, b.a, b.b) <= 1.2) return true;
      return false;
    };

    const byId = {}; pieces.forEach(p => { byId[p.id] = p; });
    const nextOf = {};
    tracks.forEach(p => { if (p.prev && byId[p.prev] && R[p.prev] && !nextOf[p.prev]) nextOf[p.prev] = p.id; });
    const heads = tracks.filter(p => !(p.prev && byId[p.prev] && R[p.prev] && nextOf[p.prev] === p.id));
    const chains = heads.map(h => {
      const ch = []; let cur = h, guard = 0;
      while (cur && guard++ < 500) { ch.push(cur); cur = nextOf[cur.id] ? byId[nextOf[cur.id]] : null; }
      return ch;
    });

    tracks.forEach(p => {
      const r = R[p.id], m = r.main, n = m.length;
      let held = false;
      if (r.rigid) held = supported(m[0].p) || supported(m[n - 1].p);
      else {                                              // any point about every inch
        for (let i = 0; i < n && !held; i++) {
          held = supported(m[i].p);
          if (!held && i > 0) {
            const a = m[i - 1], k = Math.max(1, Math.ceil((m[i].s - a.s) / 1));
            for (let j = 1; j < k && !held; j++) held = supported([0, 1, 2].map(q => a.p[q] + (m[i].p[q] - a.p[q]) * j / k));
          }
        }
      }
      if (!held) flag(p.id, 'Track is floating. Add a shelf or column under it.');
      if (m.some(s => s.p[0] < -4 || s.p[0] > L + 4 || s.p[2] < -4 || s.p[2] > W + 4)) flag(p.id, 'This piece hangs far off the base.');
    });

    // Long stretches of track with nothing under them
    const maxSpan = C.maxUnsupportedSpan;
    chains.forEach(ch => {
      const arr = []; let off = 0;
      ch.forEach((p, ci) => {
        const r = R[p.id];
        r.main.forEach((s, i) => {
          if (ci > 0 && i === 0) return;
          if (i > 0 && !r.rigid) {                       // check about every inch, not only at the drawn points
            const a = r.main[i - 1], k = Math.max(1, Math.ceil((s.s - a.s) / 1));
            for (let j = 1; j < k; j++) {
              const u = j / k, q = [0, 1, 2].map(n => a.p[n] + (s.p[n] - a.p[n]) * u);
              arr.push({ id: p.id, s: off + a.s + (s.s - a.s) * u, sup: supported(q) });
            }
          }
          arr.push({ id: p.id, s: off + s.s, sup: r.rigid || supported(s.p) });
        });
        off += r.length;
      });
      const closeRun = (a, b, bounded) => {
        const leftS = a > 0 ? arr[a - 1].s : null, rightS = bounded ? arr[b + 1].s : null;
        const msg = 'Needs another support. More than ' + maxSpan + ' in. of track has nothing holding it up.';
        if (leftS !== null && rightS !== null) {
          if (rightS - leftS > maxSpan) for (let k = a; k <= b; k++) if (Math.min(arr[k].s - leftS, rightS - arr[k].s) >= maxSpan / 2 - 0.01) flag(arr[k].id, msg);
        } else if (leftS !== null) {
          for (let k = a; k <= b; k++) if (arr[k].s - leftS > maxSpan) flag(arr[k].id, msg);
        } else if (rightS !== null) {
          for (let k = a; k <= b; k++) if (rightS - arr[k].s > maxSpan) flag(arr[k].id, msg);
        }
      };
      let rs = null;
      for (let k = 0; k < arr.length; k++) {
        if (!arr[k].sup) { if (rs === null) rs = k; }
        else if (rs !== null) { closeRun(rs, k - 1, true); rs = null; }
      }
      if (rs !== null) closeRun(rs, arr.length - 1, false);
    });

    // ----- Checklist -----
    let maxNode = -Infinity;
    tracks.forEach(p => { const r = R[p.id]; maxNode = Math.max(maxNode, r.start.y, r.end.y); });
    const has = t => tracks.some(p => p.type === t);

    let camel = false, startHigher = false;
    chains.forEach(ch => {
      const h = ch.map(p => R[p.id].start.y);
      h.push(R[ch[ch.length - 1].id].end.y);
      for (let j = 1; j < h.length - 1; j++) {
        if (h[j] >= h[j - 1] + 0.5 && h[j + 1] < h[j] - 0.01 && h[j] < h[0] - 0.01) camel = true;
      }
      if (h.some((v, i) => i > 0 && v > h[0] + 0.05)) startHigher = true;
    });

    const check = {
      height: tracks.length > 0 && maxNode >= C.significantHeight,
      loop: has('loop'), wide: has('wide'), camel, funnel: has('funnel'),
      stable: pieces.length > 0 && flagged.size === 0,
      connectedCount: chains.length, startHigher
    };

    // ----- Counts -----
    const counts = {};
    P.PIECES.forEach(m => { counts[m.id] = 0; });
    pieces.forEach(p => { counts[p.type] = (counts[p.type] || 0) + 1; });
    counts.diagS = pieces.filter(p => p.type === 'diag' && !p.long).length;
    counts.diagL = pieces.filter(p => p.type === 'diag' && p.long).length;

    // ----- Height profile (longest chain) -----
    let profile = null, best = -1;
    chains.forEach(ch => {
      let off = 0; const pts = [];
      ch.forEach((p, ci) => {
        const r = R[p.id];
        r.main.forEach((s, i) => { if (ci > 0 && i === 0) return; pts.push({ s: off + s.s, y: s.p[1] }); });
        off += r.length;
      });
      if (off > best) { best = off; profile = { pts, total: off, startY: pts[0].y, headId: ch[0].id }; }
    });

    const issues = [];
    flagged.forEach((msgs, id) => msgs.forEach(msg => issues.push({ id, msg })));

    return { flagged, issues, tips, chains, check, counts, profile, nextOf };
  };
})();
