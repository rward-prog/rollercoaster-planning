/* Checks: stability (red pieces), the design checklist, piece counts, height profile. */
(function () {
  'use strict';
  const P = window.PCP, C = P.CONFIG, V = P.V;

  function distPtSeg(p, a, b) {
    const ab = V.sub(b, a), ap = V.sub(p, a);
    const t = Math.max(0, Math.min(1, V.dot(ap, ab) / Math.max(1e-9, V.dot(ab, ab))));
    return V.len(V.sub(p, V.add(a, V.scale(ab, t))));
  }
  function distXZSeg(p, a, b) {
    return distPtSeg([p[0], 0, p[2]], [a[0], 0, a[2]], [b[0], 0, b[2]]);
  }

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
      if (p.type === 'column') cols.push(Object.assign({ id: p.id, h: p.h }, g));
      else if (p.type === 'beam') beams.push(Object.assign({ id: p.id }, g));
      else if (p.type === 'shelf') shelves.push(Object.assign({ id: p.id }, g));
      else if (p.type === 'diag') diags.push(Object.assign({ id: p.id }, g));
    });

    const colAt = (x, y, z, tol) => cols.find(c => Math.hypot(x - c.x, z - c.z) <= tol && y >= c.y0 - 0.4 && y <= c.y1 + 0.4);

    // ----- Columns -----
    cols.forEach(c => {
      if (c.y0 <= 0.3) {
        if (c.x < -0.6 || c.x > L + 0.6 || c.z < -0.6 || c.z > W + 0.6) flag(c.id, 'Column is off the base.');
      } else {
        const below = cols.find(o => o !== c && Math.hypot(o.x - c.x, o.z - c.z) < 0.7 && Math.abs(o.y1 - c.y0) < 0.4);
        if (!below) flag(c.id, 'Column is floating. Stand it on the base or on another column.');
      }
      const T = C.tallColumn;
      if (T.enabled && c.h > T.every + 0.01) {
        const need = Math.ceil(c.h / T.every) - 1, levels = new Set();
        beams.forEach(b => {
          [b.a, b.b].forEach(e => {
            if (Math.hypot(e[0] - c.x, e[2] - c.z) <= 1.0 && e[1] >= c.y0 && e[1] <= c.y1 + 0.4) levels.add(Math.round(e[1] * 2));
          });
        });
        if (levels.size < need) flag(c.id, 'Tall column needs a beam to brace it.');
      }
    });

    // ----- Beams -----
    beams.forEach(b => {
      if (!colAt(b.a[0], b.a[1], b.a[2], 1.0) || !colAt(b.b[0], b.b[1], b.b[2], 1.0))
        flag(b.id, 'Beam needs to connect two columns.');
    });

    // ----- Diagonal supports -----
    diags.forEach(d => {
      const touch = e => {
        if (colAt(e[0], e[1], e[2], 1.1)) return 'col';
        if (beams.some(b => distPtSeg(e, b.a, b.b) <= 0.8)) return 'beam';
        return null;
      };
      const ta = touch(d.a), tb = touch(d.b);
      if (!ta || !tb || (ta !== 'col' && tb !== 'col')) flag(d.id, 'Diagonal support should connect a column to a beam.');
    });

    // ----- Shelves -----
    shelves.forEach(s => {
      if (!colAt(s.a[0], s.a[1], s.a[2], 1.0)) flag(s.id, 'Shelf must be attached to a column.');
    });

    // ----- Track support -----
    const supported = q => {
      if (q[1] <= 0.7 && q[0] >= -1.5 && q[0] <= L + 1.5 && q[2] >= -1.5 && q[2] <= W + 1.5) return true;
      for (const c of cols) if (Math.hypot(q[0] - c.x, q[2] - c.z) <= 1.5 && Math.abs(q[1] - c.y1) <= 1.6) return true;
      for (const s of shelves) if (Math.hypot(q[0] - s.cx, q[2] - s.cz) <= 1.9 && Math.abs(q[1] - s.y) <= 1.5) return true;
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
      const idxs = r.rigid ? [0, n - 1] : [0, Math.round((n - 1) / 3), Math.round(2 * (n - 1) / 3), n - 1];
      if (!idxs.some(i => supported(m[i].p))) flag(p.id, 'Track is floating. Add a shelf or column under it.');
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
      loop: has('loop'),
      wide: has('wide'),
      camel,
      funnel: has('funnel'),
      stable: pieces.length > 0 && flagged.size === 0,
      connectedCount: chains.length,
      startHigher
    };

    // ----- Counts -----
    const counts = {};
    P.PIECES.forEach(m => { counts[m.id] = 0; });
    pieces.forEach(p => { counts[p.type] = (counts[p.type] || 0) + 1; });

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

    return { flagged, issues, chains, check, counts, profile, nextOf };
  };
})();
