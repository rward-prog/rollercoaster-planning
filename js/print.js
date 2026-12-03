/* Print design sheet: three CAD-style views (top, front, side) at one scale,
   with dimensions, the order table, the checklist, and room to write and sketch. */
(function () {
  'use strict';
  const P = window.PCP, C = P.CONFIG, V = P.V;
  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const fmt = n => { const r = Math.round(n * 2) / 2; return (r % 1 === 0 ? String(r) : r.toFixed(1)); };

  function rgb(h) { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
  function mix(h, t) { const c = rgb(h); return c.map(v => Math.round(v + (255 - v) * t)); }
  const LIGHT = V.norm([-0.35, 0.85, 0.4]);

  function trackMarks(ana, R) {
    const pr = ana.profile; if (!pr) return [];
    const ch = ana.chains.find(c => c[0].id === pr.headId); if (!ch) return [];
    const pts = [];
    ch.forEach((p, ci) => R[p.id].main.forEach((s, i) => { if (ci > 0 && i === 0) return; pts.push(s.p); }));
    const cum = [0]; for (let i = 1; i < pts.length; i++) cum[i] = cum[i - 1] + V.len(V.sub(pts[i], pts[i - 1]));
    const total = cum[cum.length - 1]; if (total <= 0) return [];
    return [[0, 'Start'], [1 / 3, '1/3'], [2 / 3, '2/3'], [1, 'End']].map(([f, label]) => {
      const t = total * f; let i = 1; while (i < cum.length - 1 && cum[i] < t) i++;
      const u = (t - cum[i - 1]) / Math.max(1e-9, cum[i] - cum[i - 1]);
      return { label, p: V.add(pts[i - 1], V.scale(V.sub(pts[i], pts[i - 1]), Math.max(0, Math.min(1, u)))) };
    });
  }

  P.buildPrintSheet = function () {
    const A = P.app, faces = A.faces, ana = A.ana, R = A.R, state = A.state;
    const L = C.base.length, W = C.base.width, T = C.base.thickness;

    // extents
    let xMin = 0, xMax = L, zMin = 0, zMax = W, yTop = 0;
    faces.forEach(f => f.v.forEach(p => {
      xMin = Math.min(xMin, p[0]); xMax = Math.max(xMax, p[0]);
      zMin = Math.min(zMin, p[2]); zMax = Math.max(zMax, p[2]);
      yTop = Math.max(yTop, p[1]);
    }));
    const overall = faces.length ? yTop : 0;
    const yMax = Math.ceil(Math.max(overall, 8) + 0.6);
    const Xw = xMax - xMin, Zw = zMax - zMin, Yh = yMax + T;

    // layout in model inches
    const padL = 5.2, padR = 2, padT = 3, padB = 4.4, gap = 1.5;
    const wTop = padL + Xw + padR, wFront = padL + Xw + padR, wSide = padL + Zw + padR;
    const totalW = wTop + wFront + wSide + 2 * gap;
    const hPanel = Math.max(Zw, Yh) + padT + padB;
    const s = Math.min(10.2 / totalW, 4.05 / hPanel);          // inches on paper per model inch
    const sw = 0.9 / 96 / s, fs = 0.095 / s, fsT = 0.15 / s;    // stroke width, label size, title size (model units)
    const ox = [0, wTop + gap, wTop + wFront + 2 * gap];

    const toTop = (ox0, x, z) => [ox0 + padL + (x - xMin), padT + (z - zMin)];
    const toFront = (ox0, x, y) => [ox0 + padL + (x - xMin), padT + (yMax - y)];
    const toSide = (ox0, z, y) => [ox0 + padL + (zMax - z), padT + (yMax - y)];

    let svg = '<defs><marker id="pa" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#111"/></marker></defs>';
    const num = n => n.toFixed(3);
    const line = (a, b, st) => '<line x1="' + num(a[0]) + '" y1="' + num(a[1]) + '" x2="' + num(b[0]) + '" y2="' + num(b[1]) + '" ' + st + '/>';
    const text = (p, str, opts) => { opts = opts || {};
      return '<text x="' + num(p[0]) + '" y="' + num(p[1]) + '" font-size="' + num(opts.size || fs) + '" font-family="Arial, sans-serif" text-anchor="' + (opts.anchor || 'middle') + '" fill="' + (opts.fill || '#111') + '"' +
        (opts.bold ? ' font-weight="bold"' : '') + (opts.rot ? ' transform="rotate(-90 ' + num(p[0]) + ' ' + num(p[1]) + ')"' : '') +
        (opts.halo ? ' paint-order="stroke" stroke="#fff" stroke-width="' + num(sw * 3) + '"' : '') + '>' + esc(str) + '</text>'; };
    const dimStyle = 'stroke="#111" stroke-width="' + num(sw) + '"';
    const arrowStyle = dimStyle + ' marker-start="url(#pa)" marker-end="url(#pa)"';
    const thin = 'stroke="#555" stroke-width="' + num(sw * 0.7) + '"';

    const exIds = new Set(state.pieces.filter(q => q.ex).map(q => q.id));
    // faces for each view
    const polys = (proj, key) => {
      const out = [];
      faces.forEach(f => {
        if (f.sphere || f.ghost) return;
        const pts = f.v.map(proj);
        const n = V.norm(V.cross(V.sub(f.v[1], f.v[0]), V.sub(f.v[2], f.v[0])));
        const k = 0.8 + 0.2 * Math.abs(V.dot(n, LIGHT));
        const flagged = ana.flagged.has(f.pid);
        const base = flagged ? '#e03b3b' : (f.c || '#cccccc');
        const m = mix(base, flagged ? 0.35 : 0.45);
        const isEx = !flagged && exIds.has(f.pid);           // pieces from an example coaster print black
        const g = Math.round(40 * k);
        const fill = isEx ? 'rgb(' + g + ',' + g + ',' + g + ')' : 'rgb(' + m.map(v => Math.round(v * k)).join(',') + ')';
        const d = isEx ? [110, 110, 110] : mix(base, 0).map(v => Math.round(v * 0.55));
        let depth = 0; f.v.forEach(p => { depth += key(p); }); depth /= f.v.length;
        out.push({ depth, s: '<polygon points="' + pts.map(p => num(p[0]) + ',' + num(p[1])).join(' ') + '" fill="' + fill + '" stroke="rgb(' + d.join(',') + ')" stroke-width="' + num(sw * 0.45) + '" stroke-linejoin="round"/>' });
      });
      out.sort((a, b) => a.depth - b.depth);
      return out.map(o => o.s).join('');
    };

    const marks = trackMarks(ana, R);
    const markSvg = proj => marks.map(m => {
      const q = proj(m.p);
      return '<circle cx="' + num(q[0]) + '" cy="' + num(q[1]) + '" r="' + num(0.07 / s) + '" fill="#fff" stroke="#111" stroke-width="' + num(sw) + '"/>' +
        text([q[0] + 0.1 / s, q[1] - 0.1 / s], m.label, { anchor: 'start', size: fs * 0.95, halo: true });
    }).join('');

    // ---- TOP view ----
    const pt = (x, z) => toTop(ox[0], x, z);
    svg += text([ox[0] + padL, 1.7], 'TOP VIEW', { anchor: 'start', size: fsT, bold: true });
    const b0 = pt(0, 0), b1 = pt(L, W);
    svg += '<rect x="' + num(b0[0]) + '" y="' + num(b0[1]) + '" width="' + num(L) + '" height="' + num(W) + '" fill="#f3f4f7" stroke="#222" stroke-width="' + num(sw * 1.2) + '"/>';
    for (let i = 1; i < L; i++) svg += line(pt(i, 0), pt(i, W), 'stroke="' + (i % 5 === 0 ? '#aeb6c3' : '#dde1e8') + '" stroke-width="' + num(sw * 0.5) + '"');
    for (let j = 1; j < W; j++) svg += line(pt(0, j), pt(L, j), 'stroke="' + (j % 5 === 0 ? '#aeb6c3' : '#dde1e8') + '" stroke-width="' + num(sw * 0.5) + '"');
    { const G = C.base.guideInset, g0 = pt(G, G), g1 = pt(L - G, W - G);
      svg += '<rect x="' + num(g0[0]) + '" y="' + num(g0[1]) + '" width="' + num(L - 2 * G) + '" height="' + num(W - 2 * G) + '" fill="none" stroke="#2563eb" stroke-width="' + num(sw * 0.8) + '" stroke-dasharray="' + num(0.07 / s) + ' ' + num(0.05 / s) + '"/>'; void g1; }
    svg += polys(p => toTop(ox[0], p[0], p[2]), p => p[1]);
    svg += markSvg(p => toTop(ox[0], p[0], p[2]));
    // dimensions: base length (below) and base width (left)
    let yb = Math.max(b1[1], padT + (zMax - zMin)) + 1.8;
    svg += line(pt(0, W), [b0[0], yb + 0.4], thin) + line(pt(L, W), [b1[0], yb + 0.4], thin) + line([b0[0], yb], [b1[0], yb], arrowStyle);
    svg += text([(b0[0] + b1[0]) / 2, yb - 0.45], L + ' in.');
    const xl = b0[0] - 2.2;
    svg += line(pt(0, 0), [xl - 0.4, b0[1]], thin) + line(pt(0, W), [xl - 0.4, b1[1]], thin) + line([xl, b0[1]], [xl, b1[1]], arrowStyle);
    svg += text([xl - 0.5, (b0[1] + b1[1]) / 2], W + ' in.', { rot: true });

    // ---- FRONT view ----
    const pf = (x, y) => toFront(ox[1], x, y);
    svg += text([ox[1] + padL, 1.7], 'FRONT VIEW', { anchor: 'start', size: fsT, bold: true });
    const f0 = pf(0, 0), f1 = pf(L, -T);
    svg += '<rect x="' + num(f0[0]) + '" y="' + num(f0[1]) + '" width="' + num(L) + '" height="' + num(T) + '" fill="#d5dae2" stroke="#222" stroke-width="' + num(sw * 1.2) + '"/>';
    svg += line(pf(xMin, 0), pf(xMax, 0), 'stroke="#222" stroke-width="' + num(sw * 0.8) + '" stroke-dasharray="' + num(0.06 / s) + ' ' + num(0.04 / s) + '"');
    svg += polys(p => toFront(ox[1], p[0], p[1]), p => p[2]);
    svg += markSvg(p => toFront(ox[1], p[0], p[1]));
    // base length dim
    const yf = f1[1] + 1.8;
    svg += line(pf(0, -T), [f0[0], yf + 0.4], thin) + line(pf(L, -T), [f1[0], yf + 0.4], thin) + line([f0[0], yf], [f1[0], yf], arrowStyle);
    svg += text([(f0[0] + f1[0]) / 2, yf - 0.45], L + ' in.');
    // overall height
    if (faces.length) {
      const xo = pf(xMin, 0)[0] - 3.4, ya = pf(0, 0)[1], yz = pf(0, overall)[1];
      svg += line([pf(xMin, 0)[0], ya], [xo - 0.4, ya], thin) + line([pf(xMin, 0)[0], yz], [xo - 0.4, yz], thin) + line([xo, ya], [xo, yz], arrowStyle);
      svg += text([xo - 0.6, (ya + yz) / 2], fmt(overall) + ' in. tallest point', { rot: true });
    }
    // column heights (a stack of columns is measured as one)
    const stacks = [];
    state.pieces.forEach(p => {
      if (p.type !== 'column') return;
      const g = P.frameGeom(p);
      let st = stacks.find(q => Math.hypot(q.x - g.x, q.z - g.z) < 0.7);
      if (!st) { st = { x: g.x, z: g.z, y0: g.y0, y1: g.y1 }; stacks.push(st); }
      st.y0 = Math.min(st.y0, g.y0); st.y1 = Math.max(st.y1, g.y1);
    });
    stacks.sort((a, b) => a.x - b.x).forEach((c, i) => {
      const side = i % 2 === 0 ? -1 : 1, xd = c.x + side * 1.5;
      const ya = pf(0, c.y0)[1], yz = pf(0, c.y1)[1], xc = pf(c.x, 0)[0], xx = pf(xd, 0)[0];
      svg += line([xc + side * 0.5, ya], [xx + side * 0.3, ya], thin) + line([xc + side * 0.5, yz], [xx + side * 0.3, yz], thin) + line([xx, ya], [xx, yz], arrowStyle);
      svg += text([xx + side * 0.55, (ya + yz) / 2], fmt(c.y1 - c.y0) + ' in.', { rot: true, size: fs * 0.9, halo: true });
    });

    // ---- SIDE view ----
    const ps = (z, y) => toSide(ox[2], z, y);
    svg += text([ox[2] + padL, 1.7], 'SIDE VIEW (right)', { anchor: 'start', size: fsT, bold: true });
    const s0 = ps(W, 0), s1 = ps(0, -T);
    svg += '<rect x="' + num(s0[0]) + '" y="' + num(s0[1]) + '" width="' + num(W) + '" height="' + num(T) + '" fill="#d5dae2" stroke="#222" stroke-width="' + num(sw * 1.2) + '"/>';
    svg += line(ps(zMax, 0), ps(zMin, 0), 'stroke="#222" stroke-width="' + num(sw * 0.8) + '" stroke-dasharray="' + num(0.06 / s) + ' ' + num(0.04 / s) + '"');
    svg += polys(p => toSide(ox[2], p[2], p[1]), p => p[0]);
    const ys = s1[1] + 1.8;
    svg += line(ps(W, -T), [s0[0], ys + 0.4], thin) + line(ps(0, -T), [s1[0], ys + 0.4], thin) + line([s0[0], ys], [s1[0], ys], arrowStyle);
    svg += text([(s0[0] + s1[0]) / 2, ys - 0.45], W + ' in.');

    const svgHtml = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + num(totalW) + ' ' + num(hPanel) + '" width="' + (totalW * s).toFixed(3) + 'in" height="' + (hPanel * s).toFixed(3) + 'in">' + svg + '</svg>';

    // ---- bottom row ----
    const rowFor = (g) => P.PIECES.filter(m => m.group === g && m.id !== 'diagL' && m.id !== 'hill');
    const fr = rowFor('frame'), co = rowFor('coaster'), n = Math.max(fr.length, co.length);
    let table = '<table class="pt"><tr><th>Structural support / frame</th><th class="n"># needed</th><th>Roller coaster components</th><th class="n"># needed</th></tr>';
    for (let i = 0; i < n; i++) {
      const a = fr[i], b = co[i];
      table += '<tr><td>' + (a ? esc(a.order) + (a.id === 'diag' && ana.counts.diag ? ' <span style="font-weight:400;font-size:7.5pt">(' + ana.counts.diagS + ' short, ' + ana.counts.diagL + ' long)</span>' : '') : '') + '</td><td class="n">' + (a ? (ana.counts[a.id] || 0) : '') + '</td><td>' + (b ? esc(b.order) : '') + '</td><td class="n">' + (b ? (ana.counts[b.id] || 0) : '') + '</td></tr>';
    }
    table += '</table>';
    const c = ana.check, nFlag = new Set(ana.issues.map(i => i.id)).size;
    const box = ok => ok ? '☑' : '☐';
    const checklist = '<div class="ck"><b>Design checklist</b>' +
      '<div>' + box(c.height) + ' Significant height</div><div>' + box(c.loop) + ' Loop</div><div>' + box(c.wide) + ' Wide turn</div>' +
      '<div>' + box(c.camel) + ' Camel back hill</div><div>' + box(c.funnel) + ' Funnel</div>' +
      '<div class="st">' + (state.pieces.length ? (nFlag ? nFlag + (nFlag === 1 ? ' piece shown in red needs support' : ' pieces shown in red need support') : 'Nothing flagged red') : '') + '</div></div>';

    const sheet = $('printSheet');
    sheet.innerHTML =
      '<div class="ph"><div class="pt1">Paper Roller Coaster: Design Sheet</div>' +
      '<div class="pn">Coaster name: <span class="fill">' + esc(state.name || '') + '</span></div></div>' +
      '<div class="pg">Group members: <span class="blank"></span><span class="blank"></span><span class="blank"></span><span class="blank"></span></div>' +
      '<div class="pv">' + svgHtml + '</div>' +
      '<div class="pb"><div class="pb1">' + table + '</div><div class="pb2">' + checklist + '</div>' +
      '<div class="pb3"><b>Sketch your group\'s design</b></div></div>' +
      '<div class="pf">All sizes in inches. The three views use the same scale. The circles mark the Start, 1/3, 2/3 and End of the track, where you will measure.</div>';
  };

  window.addEventListener('beforeprint', () => { if (P.app) P.buildPrintSheet(); });
  document.addEventListener('DOMContentLoaded', () => {
    const b = $('btnPrint');
    if (b) b.addEventListener('click', () => { P.buildPrintSheet(); window.print(); });
  });
})();
