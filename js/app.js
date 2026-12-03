/* App: tools, snapping, mouse/keyboard, panels, saving, marble test. */
(function () {
  'use strict';
  const P = window.PCP, C = P.CONFIG, V = P.V, S = C.sizes;
  const LS_KEY = 'paperCoasterPlanner.v1';
  const $ = id => document.getElementById(id);

  const state = { name: '', pieces: [], nextId: 1 };
  const ui = { tool: 'select', flip: false, yawIdx: 0, turn: S.turnDefault, placeH: 24, selected: null, hover: null, pend: null,
               mouse: null, drag: null, simStart: null, simArm: false, snapHint: null, exInfo: null };
  let R = {}, ana = null, faceCache = [], ghost = null, history = [], dirty = true, toastTimer = null, exIds = new Set();
  const EX_COLOR = '#262626';
  const SPEEDS = [0.25, 0.5, 1];
  const sim = { res: null, playing: false, done: false, t: 0, speed: 1, follow: true, last: 0, raf: 0 };

  const canvas = $('view');
  const renderer = new P.Renderer(canvas);

  // ---------- helpers ----------
  const meta = id => P.PIECES.find(m => m.id === id);
  const byId = id => state.pieces.find(p => p.id === id);
  const snap = v => Math.round(v / C.grid) * C.grid;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const num = (v, d) => { v = Number(v); return isFinite(v) ? v : d; };
  const colorOf = t => C.colors[P.isTrack(t) ? t : 'frame'];
  const toolType = t => (t === 'diagL' ? 'diag' : t);
  const colEdge = S.columnFoot + S.columnSize / 2;       // column centers stay this far from the base edge

  function toast(msg) {
    const t = $('toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 2600);
  }

  // ---------- solving & faces ----------
  function solveList(pieces) {
    const out = {};
    const ids = {}; pieces.forEach(p => { ids[p.id] = p; });
    const visiting = {};
    function go(p) {
      if (out[p.id]) return out[p.id];
      if (visiting[p.id]) return null;
      visiting[p.id] = 1;
      let start = null;
      const prev = p.prev && ids[p.prev];
      if (prev && P.isTrack(prev.type)) {
        const rp = go(prev);
        if (rp) start = { x: rp.end.x, y: rp.end.y, z: rp.end.z, yaw: rp.end.yaw };
      }
      if (!start) start = { x: p.x, y: p.y, z: p.z, yaw: p.yaw };
      out[p.id] = P.solve(p, start);
      visiting[p.id] = 0;
      return out[p.id];
    }
    pieces.forEach(p => { if (P.isTrack(p.type)) go(p); });
    return out;
  }
  function solveAll() { R = solveList(state.pieces); }

  function rebuild() {
    solveAll();
    ana = P.analyze(state, R);
    exIds = new Set(state.pieces.filter(p => p.ex).map(p => p.id));
    faceCache = [];
    state.pieces.forEach(p => { faceCache = faceCache.concat(P.pieceFaces(p, R[p.id])); });
    dirty = true;
  }

  function commit() {
    rebuild();
    if (ui.simStart && !byId(ui.simStart.pid)) ui.simStart = null;
    simReset();
    save();
    computeGhost();
    updatePanels();
    requestRender();
  }

  // ---------- history & saving ----------
  function pushHistory() {
    history.push(JSON.stringify(state));
    if (history.length > 100) history.shift();
  }
  function undo() {
    const s = history.pop();
    if (!s) return;
    const d = JSON.parse(s);
    state.name = d.name; state.pieces = d.pieces; state.nextId = d.nextId;
    $('name').value = state.name;
    if (ui.selected && !byId(ui.selected)) ui.selected = null;
    ui.pend = null;
    commit();
  }
  function save() {
    try { localStorage.setItem(LS_KEY, JSON.stringify(state)); } catch (e) { /* storage may be blocked */ }
  }

  // Reads saved designs, including older ones (custom-height columns, old diagonals) and converts them
  function sanitize(d) {
    if (!d || !Array.isArray(d.pieces)) throw new Error('bad file');
    const out = { name: String(d.name || '').slice(0, 40), pieces: [], nextId: 1 };
    const used = {}; let gen = 0;
    const uid = want => {
      let id = want && !used[want] ? want : null;
      while (!id) { gen++; const c = 'p' + (5000 + gen); if (!used[c]) id = c; }
      used[id] = 1; return id;
    };
    d.pieces.forEach((q, i) => {
      if (!q) return;
      const t = q.type === 'diagL' ? 'diag' : q.type;
      if (!meta(t)) return;
      const id = uid(q.id ? String(q.id) : 'p' + (i + 1));
      const n0 = out.pieces.length;
      if (t === 'column') {
        const x = num(q.x, 0), z = num(q.z, 0);
        if (q.len != null) out.pieces.push({ id, type: 'column', x, z, y: num(q.y, 0), len: clamp(num(q.len, S.columnLength), S.columnMin, S.columnLength) });
        else {
          const h = clamp(num(q.h, 10), 2, 120), y0 = num(q.y, 0);
          if (y0 > 0.3 || h <= 10.5) out.pieces.push({ id, type: 'column', x, z, y: y0, len: clamp(y0 > 0.3 ? h : h + S.columnFoot, S.columnMin, S.columnLength) });
          else {
            const n = Math.max(2, Math.round(h / 10));
            for (let k = 0; k < n; k++) {
              const y = k === 0 ? 0 : 10 * k - S.columnOverlap;
              const len = k === n - 1 && k > 0 ? clamp(h - y, S.columnMin, S.columnLength) : S.columnLength;
              out.pieces.push({ id: k === 0 ? id : uid(null), type: 'column', x, z, y, len });
            }
          }
        }
      } else if (t === 'beam') {
        out.pieces.push({ id, type: 'beam', x1: num(q.x1, 0), z1: num(q.z1, 0), x2: num(q.x2, 4), z2: num(q.z2, 0), y: num(q.y, 12) });
      } else if (t === 'diag') {
        if (q.x1 != null) out.pieces.push({ id, type: 'diag', long: !!q.long, x1: num(q.x1, 0), y1: num(q.y1, 0), z1: num(q.z1, 0), x2: num(q.x2, 3), y2: num(q.y2, 3), z2: num(q.z2, 0) });
        else {
          const dir = P.dirOf(Math.round(num(q.rot, 0))), run = clamp(num(q.run, 3), 1, 10), x = num(q.x, 0), y = num(q.y, 0), z = num(q.z, 0);
          out.pieces.push({ id, type: 'diag', long: run * Math.SQRT2 > 5.3, x1: x, y1: y, z1: z, x2: x + dir[0] * run, y2: y + run, z2: z + dir[1] * run });
        }
      } else if (t === 'shelf') {
        out.pieces.push({ id, type: 'shelf', x: num(q.x, 0), z: num(q.z, 0), y: num(q.y, 12), rot: ((Math.round(num(q.rot, 0)) % 8) + 8) % 8, len: clamp(num(q.len, S.shelfDefault), 1, S.shelfMax) });
      } else {
        out.pieces.push({ id, type: t, prev: q.prev ? String(q.prev) : null, x: num(q.x, 0), z: num(q.z, 0), y: num(q.y, 12), yaw: num(q.yaw, 0), flip: !!q.flip,
                          drop: clamp(num(q.drop, 0), C.dropMin, C.dropMax), turn: clamp(num(q.turn, S.turnDefault), S.turnMin, S.turnMax) });
      }
      if (q.ex) for (let k = n0; k < out.pieces.length; k++) out.pieces[k].ex = true;
    });
    out.pieces.forEach(p => { if (p.prev && !used[p.prev]) p.prev = null; });
    let maxN = 0; out.pieces.forEach(p => { const m = /^p(\d+)$/.exec(p.id); if (m) maxN = Math.max(maxN, Number(m[1])); });
    out.nextId = Math.max(num(d.nextId, 1), out.pieces.length + 1, maxN + 1);
    return out;
  }
  function loadLocal() {
    try {
      const s = localStorage.getItem(LS_KEY);
      if (s) { const d = sanitize(JSON.parse(s)); state.name = d.name; state.pieces = d.pieces; state.nextId = d.nextId; }
    } catch (e) { /* ignore */ }
  }
  function saveFile() {
    const base = (state.name || 'my-coaster').replace(/[^a-z0-9 _-]/gi, '').trim().replace(/\s+/g, '-') || 'my-coaster';
    const blob = new Blob([JSON.stringify(state, null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = base + '.coaster.json';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  function loadFile(file) {
    const fr = new FileReader();
    fr.onload = () => {
      try {
        const d = sanitize(JSON.parse(fr.result));
        pushHistory();
        state.name = d.name; state.pieces = d.pieces; state.nextId = d.nextId;
        $('name').value = state.name; ui.selected = null; ui.pend = null;
        commit(); toast('Loaded.');
      } catch (e) { toast('That file could not be opened.'); }
    };
    fr.readAsText(file);
  }

  // ---------- tools ----------
  function setTool(t) {
    ui.tool = t; ui.pend = null; ghost = null;
    document.querySelectorAll('.tool').forEach(b => b.classList.toggle('active', b.dataset.tool === t));
    const m = meta(t);
    $('toolHint').textContent = m ? m.hint : 'Click a piece to select it. Drag a piece to move it. Drag empty space to rotate the view.';
    canvas.style.cursor = t === 'select' ? 'default' : 'crosshair';
    computeGhost(); requestRender();
  }

  function buildPalette() {
    const pal = $('palette');
    [['frame', 'Frame (white cardstock)'], ['coaster', 'Coaster pieces (colored cardstock)']].forEach(([g, title]) => {
      const h = document.createElement('div'); h.className = 'grouptitle'; h.textContent = title; pal.appendChild(h);
      P.PIECES.filter(m => m.group === g).forEach(m => {
        const b = document.createElement('button');
        b.className = 'tool'; b.dataset.tool = m.id; b.title = m.hint;
        b.innerHTML = '<span class="swatch" style="background:' + colorOf(m.id) + '"></span><span></span>';
        b.lastChild.textContent = m.label;
        b.addEventListener('click', () => setTool(m.id));
        pal.appendChild(b);
      });
    });
    const sel = $('toolSelect'); sel.dataset.tool = 'select';
    sel.addEventListener('click', () => setTool('select'));
  }

  // ---------- snapping ----------
  function ground(sx, sy, y) { return renderer.ground(sx, sy, y); }

  function openEnds(exclude) {
    const hasNext = {};
    state.pieces.forEach(p => { if (p.prev) hasNext[p.prev] = true; });
    const out = [];
    state.pieces.forEach(p => {
      if (!P.isTrack(p.type) || hasNext[p.id] || !R[p.id]) return;
      if (exclude && exclude.has(p.id)) return;
      const e = R[p.id].end;
      out.push({ id: p.id, pos: [e.x, e.y, e.z], yaw: e.yaw });
    });
    return out;
  }
  function heads(exclude) {
    const out = [];
    state.pieces.forEach(p => {
      if (!P.isTrack(p.type) || !R[p.id] || (p.prev && byId(p.prev))) return;
      if (exclude && exclude.has(p.id)) return;
      const s = R[p.id].start;
      out.push({ id: p.id, pos: [s.x, s.y, s.z], yaw: s.yaw });
    });
    return out;
  }
  const angDiff = (a, b) => Math.abs((((a - b) % 360) + 540) % 360 - 180);
  function chainFrom(p) {
    const list = [p]; let cur = p;
    for (let g = 0; g < 500; g++) {
      const nxt = state.pieces.find(q => q.prev === cur.id);
      if (!nxt) break; list.push(nxt); cur = nxt;
    }
    return list;
  }
  function runEnd0(list) {
    let st = { x: 0, y: 0, z: 0, yaw: 0 };
    list.forEach(q => { const r = P.solve(q, st); st = { x: r.end.x, y: r.end.y, z: r.end.z, yaw: r.end.yaw }; });
    return st;
  }
  function backFromEnd(e, target) {
    const yaw = target.yaw - e.yaw, ar = yaw * Math.PI / 180, c = Math.cos(ar), s = Math.sin(ar);
    return { x: target.x - (e.x * c - e.z * s), y: target.y - e.y, z: target.z - (e.x * s + e.z * c), yaw };
  }

  // columns with nothing stacked on top
  function columnTops() {
    const out = [];
    state.pieces.forEach(p => {
      if (p.type !== 'column') return;
      const g = P.frameGeom(p);
      const covered = state.pieces.some(o => {
        if (o.type !== 'column' || o.id === p.id) return false;
        const h = P.frameGeom(o);
        return Math.hypot(h.x - g.x, h.z - g.z) < 0.7 && Math.abs(h.y0 - (g.y1 - S.columnOverlap)) < 0.6;
      });
      if (!covered) out.push({ id: p.id, g });
    });
    return out;
  }

  // nearest spot on a column (or beam) to the cursor, in screen space
  function snapFrame(sx, sy, o) {
    o = o || {}; let best = null;
    const consider = (pos, id, kind) => {
      const q = renderer.project(pos); if (!q) return;
      const d = Math.hypot(q[0] - sx, q[1] - sy);
      if (d < C.snapRadius && (!best || d < best.d)) best = { d, pos, id, kind };
    };
    state.pieces.forEach(p => {
      if (p.type === 'column') {
        const g = P.frameGeom(p);
        if (o.y != null) { if (o.y >= g.y0 - 0.3 && o.y <= g.y1 + 0.3) consider([g.x, clamp(o.y, g.y0, g.y1), g.z], p.id, 'col'); return; }
        const ys = new Set([Math.round(g.y0 * 2) / 2, Math.round(g.y1 * 2) / 2]);
        for (let y = Math.ceil(g.y0); y <= Math.floor(g.y1); y++) ys.add(y);
        ys.forEach(y => { if (o.minY == null || y >= o.minY) consider([g.x, y, g.z], p.id, 'col'); });
      } else if (p.type === 'beam' && o.beams) {
        const g = P.frameGeom(p);
        if (o.y != null && Math.abs(g.y - o.y) > 0.3) return;
        const len = Math.hypot(g.b[0] - g.a[0], g.b[2] - g.a[2]), n = Math.max(1, Math.round(len));
        for (let i = 0; i <= n; i++) { const t = i / n; consider([g.a[0] + (g.b[0] - g.a[0]) * t, g.y, g.a[2] + (g.b[2] - g.a[2]) * t], p.id, 'beam'); }
      }
    });
    if (o.base && !(best && best.d <= 28)) {   // not right on a column or beam: the floor itself
      const g = ground(sx, sy, 0);
      if (g && g[0] >= 0 && g[0] <= C.base.length && g[2] >= 0 && g[2] <= C.base.width) best = { d: C.snapRadius, pos: [snap(g[0]), 0, snap(g[2])], id: null, kind: 'base' };
    }
    return best;
  }

  // spots where a track piece can start and sit (top of a shelf, column, or beam)
  function supportSnap(sx, sy) {
    let best = null;
    const consider = pos => {
      const q = renderer.project(pos); if (!q) return;
      const d = Math.hypot(q[0] - sx, q[1] - sy);
      if (d < C.snapRadius && (!best || d < best.d)) best = { d, pos };
    };
    state.pieces.forEach(p => {
      if (p.type === 'shelf') { const g = P.frameGeom(p); [0.55, 0.8, 1].forEach(t => consider([g.a[0] + (g.b[0] - g.a[0]) * t, g.y, g.a[2] + (g.b[2] - g.a[2]) * t])); }
      else if (p.type === 'column') { const g = P.frameGeom(p); consider([g.x, g.y1, g.z]); }
      else if (p.type === 'beam') {
        const g = P.frameGeom(p), len = Math.hypot(g.b[0] - g.a[0], g.b[2] - g.a[2]), n = Math.max(1, Math.round(len / 2));
        for (let i = 0; i <= n; i++) { const t = i / n; consider([g.a[0] + (g.b[0] - g.a[0]) * t, g.y + S.beamSize / 2, g.a[2] + (g.b[2] - g.a[2]) * t]); }
      }
    });
    return best;
  }

  // ---------- ghost (preview) ----------
  function computeGhost() {
    ghost = null;
    if (ui.tool === 'select' || !ui.mouse) return;
    renderer.B = renderer.basis();
    const sx = ui.mouse.x, sy = ui.mouse.y, t = ui.tool, H = ui.placeH, Lb = C.base.length, Wb = C.base.width;

    if (t === 'column') {
      let best = null;
      columnTops().forEach(c => {
        const q = renderer.project([c.g.x, c.g.y1, c.g.z]); if (!q) return;
        const d = Math.hypot(q[0] - sx, q[1] - sy);
        if (d < C.snapRadius && (!best || d < best.d)) best = { d, c };
      });
      if (best) {
        const g = best.c.g;
        ghost = { piece: { id: 'ghost', type: 'column', x: g.x, z: g.z, y: g.y1 - S.columnOverlap, len: S.columnLength }, hint: { pos: [g.x, g.y1, g.z], aligned: true } };
      } else {
        const g = ground(sx, sy, 0); if (!g) return;
        ghost = { piece: { id: 'ghost', type: 'column', x: clamp(snap(g[0]), colEdge, Lb - colEdge), z: clamp(snap(g[2]), colEdge, Wb - colEdge), y: 0, len: S.columnLength } };
      }
    } else if (t === 'beam') {
      const s = snapFrame(sx, sy, { y: ui.pend ? ui.pend.pos[1] : null });
      if (!s) { ghost = { piece: null }; return; }
      const piece = ui.pend ? { id: 'ghost', type: 'beam', x1: ui.pend.pos[0], z1: ui.pend.pos[2], x2: s.pos[0], z2: s.pos[2], y: ui.pend.pos[1] } : null;
      ghost = { piece, snap: s, hint: { pos: s.pos, aligned: true } };
    } else if (t === 'diag' || t === 'diagL') {
      const s = snapFrame(sx, sy, { beams: true, base: true, minY: 1 });
      if (!s) { ghost = { piece: null }; return; }
      const piece = ui.pend ? { id: 'ghost', type: 'diag', long: t === 'diagL', x1: ui.pend.pos[0], y1: ui.pend.pos[1], z1: ui.pend.pos[2], x2: s.pos[0], y2: s.pos[1], z2: s.pos[2] } : null;
      ghost = { piece, snap: s, hint: { pos: s.pos, aligned: true } };
    } else if (t === 'shelf') {
      const s = snapFrame(sx, sy, {});
      if (!s) { ghost = { piece: null }; return; }
      ghost = { piece: { id: 'ghost', type: 'shelf', x: s.pos[0], z: s.pos[2], y: s.pos[1], rot: ui.yawIdx, len: S.shelfDefault }, snap: s, hint: { pos: s.pos, aligned: true } };
    } else if (P.isTrack(t)) {
      const m = meta(t), RAD = C.snapRadius;
      const mk = extra => Object.assign({ id: 'ghost', type: t, prev: null, flip: ui.flip, drop: m.drop, turn: ui.turn }, extra);
      const g = ground(sx, sy, H);
      const freePiece = g ? mk({ x: snap(g[0]), z: snap(g[2]), y: H, yaw: ui.yawIdx * 45 }) : null;
      const freeRes = freePiece ? P.solve(freePiece, { x: freePiece.x, y: freePiece.y, z: freePiece.z, yaw: freePiece.yaw }) : null;
      let best = null, mis = null;
      const consider = c => { if (c.aligned) { if (!best || c.d < best.d) best = c; } else if (!mis || c.d < mis.d) mis = c; };
      openEnds().forEach(e => {
        const q = renderer.project(e.pos); if (!q) return;
        const d = Math.hypot(q[0] - sx, q[1] - sy);
        if (d < RAD) consider({ kind: 'start', d, e, aligned: angDiff(ui.yawIdx * 45, e.yaw) <= 50, pos: e.pos });
      });
      if (freeRes) {
        const qe = renderer.project([freeRes.end.x, freeRes.end.y, freeRes.end.z]);
        if (qe) heads().forEach(h => {
          const q = renderer.project(h.pos); if (!q) return;
          const d = Math.hypot(q[0] - qe[0], q[1] - qe[1]);
          if (d < RAD) consider({ kind: 'end', d, h, aligned: angDiff(freeRes.end.yaw, h.yaw) <= 50, pos: h.pos });
        });
      }
      let piece = null, start = null, snapEnd = null, joinHead = null, hint = null;
      if (best && best.kind === 'start') {
        piece = mk({ prev: best.e.id }); const e = R[best.e.id].end;
        start = { x: e.x, y: e.y, z: e.z, yaw: e.yaw }; snapEnd = best.e;
      } else if (best && best.kind === 'end') {
        const pose = backFromEnd(runEnd0([mk({})]), R[best.h.id].start);
        piece = mk({ x: pose.x, y: pose.y, z: pose.z, yaw: pose.yaw }); start = pose; joinHead = best.h;
      } else {
        const sup = supportSnap(sx, sy);
        if (sup) {
          piece = mk({ x: sup.pos[0], z: sup.pos[2], y: sup.pos[1], yaw: ui.yawIdx * 45 });
          start = { x: piece.x, y: piece.y, z: piece.z, yaw: piece.yaw }; hint = { pos: sup.pos, aligned: true };
        } else if (freePiece) {
          piece = freePiece; start = { x: freePiece.x, y: freePiece.y, z: freePiece.z, yaw: freePiece.yaw };
        } else return;
      }
      if (!hint) hint = best ? { pos: best.pos, aligned: true } : (mis ? { pos: mis.pos, aligned: false } : null);
      ghost = { piece, res: P.solve(piece, start), snapEnd, joinHead, hint };
    }
  }

  // ---------- adding / removing ----------
  function addPiece(p) { p.id = 'p' + (state.nextId++); state.pieces.push(p); return p; }

  function removePiece(id) {
    const p = byId(id); if (!p) return;
    state.pieces.forEach(c => {
      if (c.prev === id && R[c.id]) {
        const s = R[c.id].start; c.prev = null; c.x = s.x; c.y = s.y; c.z = s.z; c.yaw = s.yaw;
      }
    });
    state.pieces = state.pieces.filter(q => q.id !== id);
    if (ui.selected === id) ui.selected = null;
  }

  function finishAdd(p) { ui.selected = p.id; ui.pend = null; commit(); }

  function commitPlace() {
    if (!ghost) return;
    const t = ui.tool;
    if (t === 'beam') {
      if (!ghost.snap) { toast('Click a spot on a column.'); return; }
      if (!ui.pend) { ui.pend = { pos: ghost.snap.pos }; computeGhost(); requestRender(); return; }
      const a = ui.pend.pos, b = ghost.snap.pos, len = Math.hypot(b[0] - a[0], b[2] - a[2]);
      if (len < 1.5) { toast('Pick a second column a little farther away.'); return; }
      if (len > S.beamLength + 0.05) { toast('Too long. A beam strip is ' + S.beamLength + ' in.'); return; }
      pushHistory();
      finishAdd(addPiece({ type: 'beam', x1: a[0], z1: a[2], x2: b[0], z2: b[2], y: a[1] }));
      return;
    }
    if (t === 'diag' || t === 'diagL') {
      if (!ghost.snap) { toast('Click a spot on a column, a beam, or the base.'); return; }
      if (!ui.pend) { ui.pend = { pos: ghost.snap.pos }; computeGhost(); requestRender(); return; }
      const a = ui.pend.pos, b = ghost.snap.pos, len = V.len(V.sub(b, a)), max = t === 'diagL' ? S.diagLong : S.diagShort;
      if (len < 1.2) { toast('Pick a spot farther away.'); return; }
      if (len > max + 0.3) { toast('Too long for this diagonal (' + max + ' in.). Try the long one or pick a closer spot.'); return; }
      pushHistory();
      finishAdd(addPiece({ type: 'diag', long: t === 'diagL', x1: a[0], y1: a[1], z1: a[2], x2: b[0], y2: b[1], z2: b[2] }));
      return;
    }
    if ((t === 'shelf') && !ghost.snap) { toast('Click a spot on a column.'); return; }
    if (!ghost.piece) return;
    pushHistory();
    const src = Object.assign({}, ghost.piece); delete src.id;
    const p = addPiece(src);
    if (ghost.joinHead) { const h = byId(ghost.joinHead.id); if (h) h.prev = p.id; }
    ui.selected = p.id; ui.pend = null;
    commit();
    if (P.isTrack(p.type) && R[p.id]) {            // keep the next piece facing the way this one ends
      ui.yawIdx = ((Math.round(R[p.id].end.yaw / 45) % 8) + 8) % 8;
      computeGhost(); requestRender();
    }
  }

  function selectPiece(id) { ui.selected = id; updatePanels(); requestRender(); }

  // ---------- mouse ----------
  const localPos = e => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };

  function downstream(id) {
    const set = new Set([id]); let grew = true;
    while (grew) { grew = false; state.pieces.forEach(p => { if (p.prev && set.has(p.prev) && !set.has(p.id)) { set.add(p.id); grew = true; } }); }
    return set;
  }

  function moveInit(d) {
    const p = byId(d.pid); if (!p) return false;
    simReset();
    pushHistory();
    if (P.isTrack(p.type) && p.prev && R[p.id]) {
      const s = R[p.id].start; p.prev = null; p.x = s.x; p.y = s.y; p.z = s.z; p.yaw = s.yaw;
    }
    d.orig = JSON.parse(JSON.stringify(p));
    d.planeY = p.type === 'diag' ? p.y1 : (p.y || 0);
    d.startHit = ground(d.startX, d.startY, d.planeY);
    d.exclude = P.isTrack(p.type) ? downstream(p.id) : null;
    return !!d.startHit;
  }
  function moveUpdate(d, pos) {
    const p = byId(d.pid), o = d.orig;
    const hit = ground(pos.x, pos.y, d.planeY); if (!hit) return;
    const dx = snap(hit[0] - d.startHit[0]), dz = snap(hit[2] - d.startHit[2]);
    if (p.type === 'beam' || p.type === 'diag') { p.x1 = o.x1 + dx; p.x2 = o.x2 + dx; p.z1 = o.z1 + dz; p.z2 = o.z2 + dz; }
    else if (p.type === 'column' && P.columnOnBase(p)) { p.x = clamp(o.x + dx, colEdge, C.base.length - colEdge); p.z = clamp(o.z + dz, colEdge, C.base.width - colEdge); }
    else { p.x = o.x + dx; p.z = o.z + dz; }
    if (P.isTrack(p.type)) {
      if (d.joined) { const hh = byId(d.joined); if (hh) hh.prev = null; d.joined = null; }
      p.prev = null; p.y = o.y; p.yaw = o.yaw;
      rebuild();
      const RAD = C.snapRadius, run = chainFrom(p), tail = run[run.length - 1], ex = d.exclude;
      let best = null, mis = null;
      const consider = c => { if (c.aligned) { if (!best || c.d < best.d) best = c; } else if (!mis || c.d < mis.d) mis = c; };
      const q0 = renderer.project([p.x, p.y, p.z]);
      if (q0) openEnds(ex).forEach(e => {
        const s = renderer.project(e.pos); if (!s) return;
        const dd = Math.hypot(s[0] - q0[0], s[1] - q0[1]);
        if (dd < RAD) consider({ kind: 'start', d: dd, e, aligned: angDiff(o.yaw, e.yaw) <= 50, pos: e.pos });
      });
      const te = R[tail.id].end, qt = renderer.project([te.x, te.y, te.z]);
      if (qt) heads(ex).forEach(h => {
        const s = renderer.project(h.pos); if (!s) return;
        const dd = Math.hypot(s[0] - qt[0], s[1] - qt[1]);
        if (dd < RAD) consider({ kind: 'end', d: dd, h, aligned: angDiff(te.yaw, h.yaw) <= 50, pos: h.pos });
      });
      if (best && best.kind === 'start') p.prev = best.e.id;
      else if (best && best.kind === 'end') {
        const pose = backFromEnd(runEnd0(run), R[best.h.id].start);
        p.x = pose.x; p.y = pose.y; p.z = pose.z; p.yaw = pose.yaw;
        const hh = byId(best.h.id); if (hh) { hh.prev = tail.id; d.joined = hh.id; }
      }
      ui.snapHint = best ? { pos: best.pos, aligned: true } : (mis ? { pos: mis.pos, aligned: false } : null);
    }
    rebuild(); updatePanels(); requestRender();
  }

  canvas.addEventListener('contextmenu', e => e.preventDefault());
  canvas.addEventListener('pointerdown', e => {
    canvas.setPointerCapture(e.pointerId);
    const pos = localPos(e);
    renderer.B = renderer.basis();
    const d = { startX: pos.x, startY: pos.y, lastX: pos.x, lastY: pos.y, button: e.button, pan: e.shiftKey || e.altKey || e.button === 1 || e.button === 2, moved: false, mode: null, pid: null };
    ui.drag = d;
    if (d.button === 0 && !d.pan && ui.tool === 'select') {
      const pid = renderer.pick(pos.x, pos.y);
      if (pid) { d.pid = pid; selectPiece(pid); }
    }
  });
  canvas.addEventListener('pointermove', e => {
    const pos = localPos(e); ui.mouse = pos;
    const d = ui.drag;
    if (d) {
      if (!d.moved && Math.hypot(pos.x - d.startX, pos.y - d.startY) > 4) {
        d.moved = true;
        d.mode = d.pan ? 'pan' : (d.pid ? 'move' : 'orbit');
        if (d.mode === 'move' && !moveInit(d)) d.mode = 'orbit';
      }
      if (d.moved) {
        const dx = pos.x - d.lastX, dy = pos.y - d.lastY;
        if (d.mode === 'orbit') { renderer.orbit(dx, dy); }
        else if (d.mode === 'pan') { renderer.pan(dx, dy); }
        else if (d.mode === 'move') { moveUpdate(d, pos); }
        d.lastX = pos.x; d.lastY = pos.y;
        requestRender();
      }
      return;
    }
    if (ui.tool === 'select') {
      renderer.B = renderer.basis();
      const h = renderer.pick(pos.x, pos.y);
      if (h !== ui.hover) { ui.hover = h; canvas.style.cursor = h ? 'pointer' : 'default'; requestRender(); }
    } else { computeGhost(); requestRender(); }
  });
  canvas.addEventListener('pointerup', e => {
    const d = ui.drag; ui.drag = null; ui.snapHint = null;
    if (!d) return;
    if (!d.moved && d.button === 0 && !d.pan && ui.simArm) {
      const pos = localPos(e);
      renderer.B = renderer.basis();
      const pid = renderer.pick(pos.x, pos.y), pc = pid && byId(pid);
      if (pc && P.isTrack(pc.type) && R[pid]) {
        let best = null, bd = 1e9;
        R[pid].main.forEach(s => { const q = renderer.project(s.p); if (q) { const dd = Math.hypot(q[0] - pos.x, q[1] - pos.y); if (dd < bd) { bd = dd; best = s; } } });
        ui.simStart = { pid, f: best.s / R[pid].length };
        ui.simArm = false; simReset(); requestRender();
      } else toast('Click on a piece of track.');
      return;
    }
    if (!d.moved && d.button === 0 && !d.pan) {
      if (ui.tool !== 'select') { computeGhost(); commitPlace(); }
      else if (!d.pid) selectPiece(null);
    }
    if (d.moved && d.mode === 'move') commit();
  });
  canvas.addEventListener('pointerleave', () => { if (!ui.drag) { ui.mouse = null; ghost = null; ui.hover = null; requestRender(); } });
  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    renderer.zoom(e.ctrlKey ? e.deltaY * 4 : e.deltaY);
    requestRender();
  }, { passive: false });

  // ---------- keyboard ----------
  document.addEventListener('keydown', e => {
    const tag = (e.target.tagName || '').toLowerCase();
    if (tag === 'input' && e.target.type !== 'range') return;
    const k = e.key;
    if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'z') { e.preventDefault(); undo(); return; }
    if (k === 'Escape' && !$('exModal').hidden) { closeExamples(); return; }
    if (k === 'Escape') { if (ui.pend) { ui.pend = null; computeGhost(); requestRender(); } else { setTool('select'); selectPiece(null); } return; }
    if (k === 'Delete' || k === 'Backspace') {
      if (ui.selected) { e.preventDefault(); pushHistory(); removePiece(ui.selected); commit(); }
      return;
    }
    if (k === 'r' || k === 'R') { rotateCurrent(); return; }
    if (k === 'f' || k === 'F') { flipCurrent(); return; }
    if (k === '+' || k === '=') { adjustTurn(1); return; }
    if (k === '-' || k === '_') { adjustTurn(-1); return; }
    if (k === 'ArrowUp') { e.preventDefault(); setPlaceH(ui.placeH + 1); return; }
    if (k === 'ArrowDown') { e.preventDefault(); setPlaceH(ui.placeH - 1); return; }
  });

  function rotateCurrent() {
    const p = ui.selected && byId(ui.selected);
    if (ui.tool !== 'select') { ui.yawIdx = (ui.yawIdx + 1) % 8; computeGhost(); requestRender(); return; }
    if (!p) return;
    if (p.type === 'shelf') { pushHistory(); p.rot = ((p.rot || 0) + 1) % 8; commit(); }
    else if (P.isTrack(p.type) && !p.prev) { pushHistory(); p.yaw = (p.yaw + 45) % 360; commit(); }
  }
  function flipCurrent() {
    const p = ui.selected && byId(ui.selected);
    if (ui.tool !== 'select') { ui.flip = !ui.flip; computeGhost(); requestRender(); toast(ui.flip ? 'Flipped' : 'Normal'); return; }
    if (p && P.isTrack(p.type)) { pushHistory(); p.flip = !p.flip; commit(); }
  }
  function adjustTurn(dir) {
    if (ui.tool === 'sharp' || ui.tool === 'wide') {
      ui.turn = clamp(ui.turn + dir * S.turnStep, S.turnMin, S.turnMax);
      toast('Turn: ' + ui.turn + ' degrees'); computeGhost(); requestRender(); return;
    }
    const p = ui.selected && byId(ui.selected);
    if (p && (p.type === 'sharp' || p.type === 'wide')) { pushHistory(); p.turn = clamp((p.turn || S.turnDefault) + dir * S.turnStep, S.turnMin, S.turnMax); commit(); }
  }
  function setPlaceH(v) {
    ui.placeH = clamp(Math.round(v), 0, C.maxPlacingHeight);
    $('hNum').value = ui.placeH; $('hRange').value = ui.placeH;
    computeGhost(); requestRender();
  }

  // ---------- rendering ----------
  function requestRender() {
    if (dirty === 'pending') return;
    dirty = 'pending';
    requestAnimationFrame(() => { dirty = false; render(); });
  }

  function styler(f) {
    const st = {};
    if (f.ghost) { st.alpha = 0.55; st.stroke = '#2563eb'; st.dash = [4, 3]; st.lw = 1; return st; }
    if (ana && ana.flagged.has(f.pid)) st.color = C.colors.flagged;
    else if (exIds.has(f.pid)) { st.color = EX_COLOR; st.stroke = 'rgba(255,255,255,.3)'; }
    if (f.pid === ui.selected) { st.stroke = '#1d4ed8'; st.lw = 2; }
    else if (f.pid === ui.hover) { st.stroke = '#f97316'; st.lw = 1.6; }
    return st;
  }

  function drawBase(ctx, r, opts) {
    const labels = !opts || opts.labels !== false;
    const L = C.base.length, W = C.base.width, T = C.base.thickness, G = C.base.guideInset;
    const poly = (pts, fill, stroke) => {
      const q = pts.map(p => r.project(p)); if (q.some(x => !x)) return;
      ctx.beginPath(); ctx.moveTo(q[0][0], q[0][1]); for (let i = 1; i < q.length; i++) ctx.lineTo(q[i][0], q[i][1]); ctx.closePath();
      ctx.fillStyle = fill; ctx.fill(); if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1; ctx.stroke(); }
    };
    poly([[0, 0, 0], [L, 0, 0], [L, -T, 0], [0, -T, 0]], '#c9d0db', '#9aa4b2');
    poly([[0, 0, W], [L, 0, W], [L, -T, W], [0, -T, W]], '#c9d0db', '#9aa4b2');
    poly([[0, 0, 0], [0, 0, W], [0, -T, W], [0, -T, 0]], '#bcc4d0', '#9aa4b2');
    poly([[L, 0, 0], [L, 0, W], [L, -T, W], [L, -T, 0]], '#bcc4d0', '#9aa4b2');
    poly([[0, 0, 0], [L, 0, 0], [L, 0, W], [0, 0, W]], '#e9ecf1', '#8f99a8');
    ctx.lineWidth = 1;
    for (let i = 1; i < L; i++) {
      const a = r.project([i, 0, 0]), b = r.project([i, 0, W]); if (!a || !b) continue;
      ctx.strokeStyle = i % 5 === 0 ? 'rgba(120,130,150,.55)' : 'rgba(150,160,175,.25)';
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
    }
    for (let j = 1; j < W; j++) {
      const a = r.project([0, 0, j]), b = r.project([L, 0, j]); if (!a || !b) continue;
      ctx.strokeStyle = j % 5 === 0 ? 'rgba(120,130,150,.55)' : 'rgba(150,160,175,.25)';
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
    }
    // 1-inch guide line: columns stand on or inside it so their feet reach the edge
    const g = [[G, G], [L - G, G], [L - G, W - G], [G, W - G]].map(p => r.project([p[0], 0.02, p[1]]));
    if (g.every(x => x)) {
      ctx.save(); ctx.setLineDash([7, 5]); ctx.strokeStyle = 'rgba(37,99,235,.75)'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(g[0][0], g[0][1]); for (let i = 1; i < 4; i++) ctx.lineTo(g[i][0], g[i][1]); ctx.closePath(); ctx.stroke(); ctx.restore();
    }
    if (!labels) return;
    ctx.fillStyle = '#6b7280'; ctx.font = '12px Arial, sans-serif'; ctx.textAlign = 'center';
    const l1 = r.project([L / 2, 0, W + 1.8]); if (l1) ctx.fillText(L + ' in. base', l1[0], l1[1]);
    const l2 = r.project([L + 2.2, 0, W / 2]); if (l2) ctx.fillText(W + ' in.', l2[0], l2[1]);
    const l3 = r.project([L * 0.2, 0, W - G + 0.9]); if (l3) { ctx.fillStyle = 'rgba(37,99,235,.85)'; ctx.fillText('1 in. guide', l3[0], l3[1]); }
  }

  function drawRings(ctx, r) {
    const dragging = ui.drag && ui.drag.mode === 'move' && ui.selected && byId(ui.selected) && P.isTrack(byId(ui.selected).type);
    const frameTool = ['column', 'beam', 'diag', 'diagL', 'shelf'].indexOf(ui.tool) >= 0;
    if (!P.isTrack(ui.tool) && !dragging && !frameTool) return;
    if (!frameTool) {
      const ex = dragging ? ui.drag.exclude : null;
      openEnds(ex).map(e => e.pos).concat(heads(ex).map(h => h.pos)).forEach(pos => {
        const s = r.project(pos); if (!s) return;
        ctx.beginPath(); ctx.arc(s[0], s[1], 7, 0, 7);
        ctx.fillStyle = 'rgba(22,163,74,.18)'; ctx.fill();
        ctx.strokeStyle = 'rgba(22,163,74,.75)'; ctx.lineWidth = 2; ctx.stroke();
      });
    }
    if (ui.pend) {
      const s = r.project(ui.pend.pos);
      if (s) { ctx.beginPath(); ctx.arc(s[0], s[1], 6, 0, 7); ctx.fillStyle = '#2563eb'; ctx.fill(); }
    }
    const hint = dragging ? ui.snapHint : (ghost && ghost.hint);
    if (hint) {
      const s = r.project(hint.pos); if (!s) return;
      const col = hint.aligned ? '22,163,74' : '217,119,6';
      ctx.beginPath(); ctx.arc(s[0], s[1], 12, 0, 7);
      ctx.fillStyle = 'rgba(' + col + ',.35)'; ctx.fill();
      ctx.strokeStyle = 'rgb(' + col + ')'; ctx.lineWidth = 3; ctx.stroke();
      if (!hint.aligned) { ctx.fillStyle = 'rgb(' + col + ')'; ctx.font = '12px Arial, sans-serif'; ctx.textAlign = 'left'; ctx.fillText('turn it (R) to line up', s[0] + 16, s[1] + 4); }
    }
  }

  function drawOverlay(ctx, r) {
    if (ui.tool !== 'select') {
      // placing-height frame (used for loose track)
      if (P.isTrack(ui.tool)) {
        const L = C.base.length, W = C.base.width, H = ui.placeH;
        const q = [[0, H, 0], [L, H, 0], [L, H, W], [0, H, W]].map(p => r.project(p));
        if (q.every(x => x)) {
          ctx.save(); ctx.setLineDash([6, 5]); ctx.strokeStyle = 'rgba(37,99,235,.55)'; ctx.lineWidth = 1.2;
          ctx.beginPath(); ctx.moveTo(q[0][0], q[0][1]); for (let i = 1; i < 4; i++) ctx.lineTo(q[i][0], q[i][1]); ctx.closePath(); ctx.stroke();
          ctx.fillStyle = 'rgba(37,99,235,.9)'; ctx.font = '12px Arial, sans-serif'; ctx.textAlign = 'left';
          ctx.fillText('placing height', q[3][0] + 4, q[3][1] - 4);
          ctx.restore();
        }
        if (ghost && ghost.res && ghost.res.start.y > 0.05) {
          const st = ghost.res.start, a = r.project([st.x, st.y, st.z]), b = r.project([st.x, 0, st.z]);
          if (a && b) { ctx.save(); ctx.setLineDash([3, 4]); ctx.strokeStyle = 'rgba(37,99,235,.6)'; ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); ctx.restore(); }
        }
      }
    }
    drawRings(ctx, r);
    drawSimOverlay(ctx, r);
  }

  function drawSimOverlay(ctx, r) {
    if (ui.simStart && R[ui.simStart.pid]) {
      const m = R[ui.simStart.pid].main; let best = m[0], bd = 1e9;
      m.forEach(s => { const d = Math.abs(s.s / R[ui.simStart.pid].length - ui.simStart.f); if (d < bd) { bd = d; best = s; } });
      const q = r.project(best.p);
      if (q) { ctx.beginPath(); ctx.arc(q[0], q[1], 8, 0, 7); ctx.strokeStyle = '#d4a017'; ctx.lineWidth = 2.5; ctx.stroke();
        ctx.fillStyle = '#b8860b'; ctx.font = '12px Arial, sans-serif'; ctx.textAlign = 'left'; ctx.fillText('start', q[0] + 11, q[1] + 4); }
    }
    if (!sim.res) return;
    const m = P.sim.at(sim.res, sim.t), f = sim.res.frames, vmax = Math.max(1e-6, sim.res.vmax);
    ctx.lineCap = 'round'; ctx.lineWidth = 3.2;
    let prev = null;
    for (let i = 0; i <= m.i; i += 2) {
      const q = r.project(f[i].c); if (!q) { prev = null; continue; }
      if (prev) {
        const t = Math.min(1, f[i].v / vmax);
        ctx.strokeStyle = 'hsla(' + Math.round(215 - 205 * t) + ',85%,50%,.85)';
        ctx.beginPath(); ctx.moveTo(prev[0], prev[1]); ctx.lineTo(q[0], q[1]); ctx.stroke();
      }
      prev = q;
    }
    const mq = r.project(m.c);
    if (prev && mq) { ctx.strokeStyle = 'rgba(80,80,80,.5)'; ctx.beginPath(); ctx.moveTo(prev[0], prev[1]); ctx.lineTo(mq[0], mq[1]); ctx.stroke(); }
    if (sim.done && !sim.res.outcome.ok) {
      const q = r.project(f[f.length - 1].c);
      if (q) {
        const pulse = 15 + 4 * Math.sin(performance.now() / 180);
        ctx.beginPath(); ctx.arc(q[0], q[1], pulse + 6, 0, 7); ctx.strokeStyle = 'rgba(224,59,59,.3)'; ctx.lineWidth = 4; ctx.stroke();
        ctx.beginPath(); ctx.arc(q[0], q[1], pulse, 0, 7); ctx.strokeStyle = '#e03b3b'; ctx.lineWidth = 3; ctx.stroke();
      }
    }
  }

  function render() {
    let faces = ghost && ghost.piece ? faceCache.concat(P.pieceFaces(ghost.piece, ghost.res, { ghost: true, pid: 'ghost', alpha: 0.6 })) : faceCache;
    if (sim.res) {
      const m = P.sim.at(sim.res, sim.t);
      faces = faces.concat([{ v: [m.c], sphere: true, r: C.marble.diameter / 2 * C.marble.visualScale, pid: null }]);
    }
    renderer.draw(faces, styler, drawBase, drawOverlay);
    if (sim.res) drawProfile();
  }

  // ---------- marble test ----------
  function simReset() {
    cancelAnimationFrame(sim.raf);
    sim.res = null; sim.playing = false; sim.done = false; sim.t = 0;
    updateSimUI();
  }
  function pickChain() {
    if (ui.simStart) { const ch = ana.chains.find(c => c.some(p => p.id === ui.simStart.pid)); if (ch) return ch; }
    let best = null, bl = -1;
    ana.chains.forEach(ch => { const L = ch.reduce((s, p) => s + R[p.id].length, 0); if (L > bl) { bl = L; best = ch; } });
    return best;
  }
  function dropMarble() {
    if (!ana.chains.length) { toast('Place some track first.'); return; }
    cancelAnimationFrame(sim.raf);
    const chain = pickChain();
    sim.res = P.sim.run(chain, R, ui.simStart);
    sim.t = 0; sim.playing = true; sim.done = false; sim.last = performance.now();
    updateSimUI();
    sim.raf = requestAnimationFrame(tick);
  }
  function tick(now) {
    if (!sim.res) return;
    const dt = Math.min(0.1, (now - sim.last) / 1000); sim.last = now;
    if (sim.playing) {
      sim.t += dt * SPEEDS[sim.speed];
      if (sim.t >= sim.res.total) { sim.t = sim.res.total; sim.playing = false; sim.done = true; updateSimUI(); }
      if (sim.follow) {
        const m = P.sim.at(sim.res, sim.t), tg = renderer.cam.target;
        renderer.cam.target = [tg[0] + (m.c[0] - tg[0]) * 0.12, tg[1] + (m.c[1] - tg[1]) * 0.12, tg[2] + (m.c[2] - tg[2]) * 0.12];
      }
    }
    render();
    if (sim.playing || (sim.done && !sim.res.outcome.ok)) sim.raf = requestAnimationFrame(tick);
  }
  function togglePause() {
    if (!sim.res || sim.done) return;
    sim.playing = !sim.playing;
    if (sim.playing) { sim.last = performance.now(); sim.raf = requestAnimationFrame(tick); }
    updateSimUI(); requestRender();
  }
  function updateSimUI() {
    const box = $('simResult'); if (!box) return;
    $('btnPause').disabled = !sim.res || sim.done;
    $('btnPause').textContent = sim.res && !sim.playing && !sim.done ? '▶ Resume' : '⏸ Pause';
    $('btnStart').textContent = ui.simArm ? 'Click the track…' : (ui.simStart ? '✕ Clear start' : 'Set start');
    $('btnStart').classList.toggle('armed', ui.simArm);
    box.innerHTML = '';
    const line = (cls, html) => { const d = document.createElement('div'); d.className = cls; d.innerHTML = html; box.appendChild(d); return d; };
    if (!sim.res) {
      line('', 'Press <b>▶ Drop marble</b> to test your coaster.');
      if (ui.simStart) line('small', 'The marble will start where you set it.');
      return;
    }
    if (!sim.done) { line('', sim.playing ? 'Rolling…' : 'Paused.'); return; }
    const o = sim.res.outcome;
    const big = line('big ' + (o.ok ? 'ok' : 'bad'), '<span>' + (o.ok ? '✓' : '✖') + '</span><span></span>');
    big.lastChild.textContent = o.title;
    const p = document.createElement('p'); p.textContent = o.detail; box.appendChild(p);
    if (!o.ok) line('small', 'The red ring shows where.');
    if (o.ok) line('small', 'Real paper has friction, so test the real coaster too.');
    if (ana.flagged.size) line('small', 'Some pieces are red, so a real coaster might wobble.');
    if (ana.chains.length > 1) line('small', 'There are separate tracks, so I ran just one of them.');
  }

  // ---------- panels ----------
  function updatePanels() { renderExTip(); renderChecklist(); renderStability(); renderInspector(); renderOrder(); drawProfile(); updateSimUI(); $('btnUndo').disabled = history.length === 0; }

  function renderChecklist() {
    const c = ana.check, ul = $('checklist');
    const items = [
      [c.height, 'Significant height', 'A tall start (' + C.significantHeight + ' in. or more)'],
      [c.loop, 'Loop', ''],
      [c.wide, 'Wide turn', 'Use a Wide Curve'],
      [c.camel, 'Camel back hill', 'A hill after the first drop, lower than the start'],
      [c.funnel, 'Funnel', '']
    ];
    ul.innerHTML = '';
    const add = ([ok, t, sub]) => {
      const li = document.createElement('li'); li.className = ok ? 'ok' : '';
      li.innerHTML = '<span class="dot">' + (ok ? '✓' : '') + '</span><span><span></span><small></small></span>';
      li.querySelector('span:nth-child(2) > span').textContent = t;
      li.querySelector('small').textContent = sub;
      ul.appendChild(li);
    };
    items.forEach(add);
    ul.appendChild(document.createElement('hr'));
    [
      [c.stable, 'Stable (nothing red)', state.pieces.length ? '' : 'Place some pieces first'],
      [c.connectedCount === 1, 'One connected ride', c.connectedCount > 1 ? c.connectedCount + ' separate tracks. Snap the ends together.' : (c.connectedCount === 0 ? 'No track yet' : '')]
    ].forEach(add);
  }

  function renderStability() {
    const box = $('stability'); box.innerHTML = '';
    const n = new Set(ana.issues.map(i => i.id)).size;
    const b = document.createElement('span');
    if (!state.pieces.length) { b.className = 'badge idle'; b.textContent = 'Nothing placed yet'; }
    else if (n === 0) { b.className = 'badge good'; b.textContent = '✓ Stable'; }
    else { b.className = 'badge bad'; b.textContent = n + (n === 1 ? ' piece needs support' : ' pieces need support'); }
    box.appendChild(b);
    if (n) {
      const ul = document.createElement('ul'); ul.className = 'issues';
      ana.issues.forEach(i => {
        const p = byId(i.id); if (!p) return;
        const li = document.createElement('li');
        li.innerHTML = '<b></b> <span></span>';
        li.querySelector('b').textContent = P.pieceLabel(p) + ':';
        li.querySelector('span').textContent = i.msg;
        li.addEventListener('click', () => { setTool('select'); selectPiece(i.id); });
        ul.appendChild(li);
      });
      box.appendChild(ul);
    }
    if (ana.tips && ana.tips.length) {
      const ul = document.createElement('ul'); ul.className = 'tips';
      ana.tips.forEach(t => {
        const li = document.createElement('li');
        li.textContent = 'Tip: ' + t.msg;
        li.addEventListener('click', () => { setTool('select'); selectPiece(t.id); });
        ul.appendChild(li);
      });
      box.appendChild(ul);
    }
    if (ana.check.startHigher) {
      const w = document.createElement('div'); w.className = 'warnline';
      w.textContent = 'Part of the track is higher than where the marble starts. The marble needs a higher start than any later hill.';
      box.appendChild(w);
    }
  }

  function renderOrder() {
    const t = $('order'); t.innerHTML = '';
    [['frame', 'Structural support / frame'], ['coaster', 'Roller coaster components']].forEach(([g, title]) => {
      const h = document.createElement('tr'); h.className = 'sub'; h.innerHTML = '<td colspan="2"></td>'; h.firstChild.textContent = title; t.appendChild(h);
      P.PIECES.filter(m => m.group === g && m.id !== 'diagL').forEach(m => {
        const tr = document.createElement('tr'); tr.innerHTML = '<td></td><td class="n"></td>';
        tr.children[0].textContent = m.order;
        tr.children[1].textContent = m.id === 'diag' ? (ana.counts.diag || 0) : (ana.counts[m.id] || 0);
        if (m.id === 'diag' && ana.counts.diag) {
          const sm = document.createElement('div'); sm.className = 'muted'; sm.style.fontSize = '11px'; sm.style.fontWeight = '400';
          sm.textContent = ana.counts.diagS + ' short, ' + ana.counts.diagL + ' long'; tr.children[0].appendChild(sm);
        }
        t.appendChild(tr);
      });
    });
  }

  function field(label, val, min, max, step, onSet) {
    const row = document.createElement('div'); row.className = 'row';
    const lab = document.createElement('label'); lab.textContent = label;
    const minus = document.createElement('button'); minus.className = 'mini'; minus.textContent = '−';
    const plus = document.createElement('button'); plus.className = 'mini'; plus.textContent = '+';
    const inp = document.createElement('input'); inp.type = 'number'; inp.min = min; inp.max = max; inp.step = step; inp.value = Math.round(val * 100) / 100;
    const apply = v => { v = clamp(num(v, val), min, max); pushHistory(); onSet(v); commit(); };
    minus.addEventListener('click', () => apply(num(inp.value, val) - step));
    plus.addEventListener('click', () => apply(num(inp.value, val) + step));
    inp.addEventListener('change', () => apply(inp.value));
    row.append(lab, minus, inp, plus);
    return row;
  }
  function button(text, fn, cls) {
    const b = document.createElement('button'); b.textContent = text; if (cls) b.className = cls; b.addEventListener('click', fn); return b;
  }

  function renderInspector() {
    const box = $('inspector'); box.innerHTML = '';
    const p = ui.selected && byId(ui.selected);
    if (!p) { box.innerHTML = '<span class="muted">Nothing selected. Use ➤ Select / Move and click a piece.</span>'; return; }
    const title = document.createElement('div'); title.className = 'insttitle';
    title.innerHTML = '<span class="swatch" style="background:' + colorOf(p.type) + '"></span><span></span>';
    title.lastChild.textContent = P.pieceLabel(p); box.appendChild(title);
    const btns = document.createElement('div'); btns.className = 'btnrow';
    const track = P.isTrack(p.type);

    if (p.type === 'column') {
      box.appendChild(field('Length (in.)', p.len, S.columnMin, S.columnLength, 1, v => { p.len = v; }));
      const n = document.createElement('div'); n.className = 'muted';
      n.textContent = P.columnOnBase(p) ? 'Stands on the base with its foot splayed. Trim it shorter if you need to.' : 'Stacked on another column.';
      box.appendChild(n);
    } else if (p.type === 'beam') {
      box.appendChild(field('Height (in.)', p.y, 0, 120, 1, v => { p.y = v; }));
    } else if (p.type === 'diag') {
      const n = document.createElement('div'); n.className = 'muted';
      n.textContent = 'Paper strip up to ' + (p.long ? S.diagLong : S.diagShort) + ' in. long.'; box.appendChild(n);
    } else if (p.type === 'shelf') {
      box.appendChild(field('Length (in.)', p.len || S.shelfDefault, 1, S.shelfMax, 0.25, v => { p.len = v; }));
      btns.appendChild(button('Turn (R)', rotateCurrent));
    } else if (track) {
      if (p.type !== 'funnel') box.appendChild(field('Drop (in.)', p.drop, C.dropMin, C.dropMax, 1, v => { p.drop = v; }));
      if (p.type === 'sharp' || p.type === 'wide') box.appendChild(field('Turn (degrees)', p.turn || S.turnDefault, S.turnMin, S.turnMax, S.turnStep, v => { p.turn = v; }));
      if (!p.prev) {
        box.appendChild(field('Height (in.)', p.y, 0, 120, 1, v => { p.y = v; }));
        btns.appendChild(button('Turn (R)', rotateCurrent));
      } else {
        const n = document.createElement('div'); n.className = 'muted';
        n.textContent = 'Attached to the piece before it, so its height and direction follow that piece.';
        box.appendChild(n);
        btns.appendChild(button('Detach', () => {
          pushHistory(); const s = R[p.id].start; p.prev = null; p.x = s.x; p.y = s.y; p.z = s.z; p.yaw = s.yaw; commit();
        }));
      }
      if (p.type !== 'straight') btns.appendChild(button('Flip (F)', flipCurrent));
      if (p.type !== 'funnel') {
        const note = document.createElement('div'); note.className = 'muted'; note.style.marginTop = '4px';
        note.textContent = 'Drop = how many inches the track goes down across this piece. Negative goes up a hill.';
        box.appendChild(note);
      }
    }
    btns.appendChild(button('Delete', () => { pushHistory(); removePiece(p.id); commit(); }, 'danger'));
    box.appendChild(btns);
  }

  function drawProfile() {
    const cv = $('profile'), ctx = cv.getContext('2d');
    const dpr = window.devicePixelRatio || 1, w = cv.clientWidth, h = cv.clientHeight;
    if (!w) return;
    const pw0 = Math.round(w * dpr), ph0 = Math.round(h * dpr);
    if (cv.width !== pw0 || cv.height !== ph0) { cv.width = pw0; cv.height = ph0; }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
    const m = { l: 26, r: 8, t: 10, b: 34 }, pw = w - m.l - m.r, ph = h - m.t - m.b;
    ctx.strokeStyle = '#6b7280'; ctx.fillStyle = '#6b7280'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(m.l, m.t); ctx.lineTo(m.l, m.t + ph); ctx.lineTo(m.l + pw, m.t + ph); ctx.stroke();
    ctx.font = '11px Arial, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('Distance along the ride →', m.l + pw / 2, h - 4);
    ctx.save(); ctx.translate(11, m.t + ph / 2); ctx.rotate(-Math.PI / 2); ctx.fillText('Height →', 0, 0); ctx.restore();
    const pr = ana.profile;
    if (!pr || pr.total <= 0 || pr.pts.length < 2) {
      ctx.fillStyle = '#9ca3af'; ctx.fillText('Place connected track to see its shape', m.l + pw / 2, m.t + ph / 2);
      return;
    }
    let ymax = 6; pr.pts.forEach(p => { ymax = Math.max(ymax, p.y); });
    ymax *= 1.1;
    const X = s => m.l + s / pr.total * pw, Y = y => m.t + ph - (Math.max(0, y) / ymax) * ph;
    ctx.save(); ctx.setLineDash([3, 4]); ctx.strokeStyle = '#a8b0bd';
    [[1 / 3, '⅓'], [2 / 3, '⅔']].forEach(([f, t]) => {
      const x = X(pr.total * f); ctx.beginPath(); ctx.moveTo(x, m.t); ctx.lineTo(x, m.t + ph); ctx.stroke();
      ctx.fillStyle = '#6b7280'; ctx.fillText(t, x, m.t + ph + 12);
    });
    ctx.strokeStyle = '#d4a017'; ctx.beginPath(); ctx.moveTo(m.l, Y(pr.startY)); ctx.lineTo(m.l + pw, Y(pr.startY)); ctx.stroke();
    ctx.restore();
    ctx.beginPath(); ctx.moveTo(X(pr.pts[0].s), Y(0));
    pr.pts.forEach(p => ctx.lineTo(X(p.s), Y(p.y)));
    ctx.lineTo(X(pr.pts[pr.pts.length - 1].s), Y(0)); ctx.closePath();
    ctx.fillStyle = 'rgba(59,130,246,.15)'; ctx.fill();
    ctx.beginPath(); pr.pts.forEach((p, i) => { if (i) ctx.lineTo(X(p.s), Y(p.y)); else ctx.moveTo(X(p.s), Y(p.y)); });
    ctx.strokeStyle = '#2563eb'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#b8860b'; ctx.textAlign = 'left'; ctx.fillText('start level', m.l + 4, Y(pr.startY) - 3);
    if (sim.res && sim.res.headId === pr.headId) {
      const g = Math.max(0, Math.min(pr.total, P.sim.at(sim.res, sim.t).gs));
      let y = pr.pts[0].y;
      for (let i = 1; i < pr.pts.length; i++) {
        if (pr.pts[i].s >= g) { const a0 = pr.pts[i - 1], b0 = pr.pts[i], u = (g - a0.s) / Math.max(1e-9, b0.s - a0.s); y = a0.y + (b0.y - a0.y) * u; break; }
        y = pr.pts[i].y;
      }
      const bad = sim.done && !sim.res.outcome.ok;
      ctx.beginPath(); ctx.arc(X(g), Y(y), bad ? 6 : 5, 0, 7); ctx.fillStyle = bad ? '#e03b3b' : '#111827'; ctx.fill();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.stroke();
    }
  }

  // ---------- examples ----------
  function drawThumb(cv, ex) {
    const rr = new P.Renderer(cv);
    rr.cam = { theta: Math.PI / 2 - 0.55, phi: 0.5, dist: 52, target: [C.base.length / 2, 7, C.base.width / 2] };
    const pcs = sanitize({ pieces: ex.pieces, nextId: 1 }).pieces, rs = solveList(pcs);
    let faces = []; pcs.forEach(p => { faces = faces.concat(P.pieceFaces(p, rs[p.id])); });
    rr.draw(faces, () => ({ color: EX_COLOR, stroke: 'rgba(255,255,255,.35)' }), (ctx, r) => drawBase(ctx, r, { labels: false }), null);
  }
  function buildExamples() {
    const list = $('exList'); list.innerHTML = '';
    P.EXAMPLES.forEach(ex => {
      const card = document.createElement('div'); card.className = 'excard';
      const cv = document.createElement('canvas'); card.appendChild(cv);
      const h = document.createElement('h3'); h.textContent = ex.name; card.appendChild(h);
      const mk = (cls, label, text) => { const p = document.createElement('p'); if (label) { const b = document.createElement('span'); b.className = cls; b.textContent = label + ' '; p.appendChild(b); } p.appendChild(document.createTextNode(text)); card.appendChild(p); };
      mk('', '', ex.blurb); mk('tag', 'What to notice:', ex.notice); mk('tag', 'Try this:', ex.try);
      const b = document.createElement('button'); b.className = 'primary'; b.textContent = 'Open this example';
      b.addEventListener('click', () => loadExample(ex)); card.appendChild(b);
      list.appendChild(card);
    });
    P.EXAMPLES.forEach((ex, i) => drawThumb(list.children[i].querySelector('canvas'), ex));
  }
  function openExamples() { $('exModal').hidden = false; buildExamples(); }
  function closeExamples() { $('exModal').hidden = true; }
  function loadExample(ex) {
    if (state.pieces.length && !window.confirm('Loading this example will delete your current design.\n\nDo you want to continue?')) return;
    const d = sanitize({ name: 'EXAMPLE: ' + ex.name, pieces: ex.pieces.map(p => Object.assign({}, p, { ex: true })), nextId: 1 });
    pushHistory();
    state.name = d.name; state.pieces = d.pieces; state.nextId = d.nextId;
    ui.selected = null; ui.pend = null; ui.exInfo = ex;
    $('name').value = state.name;
    closeExamples(); setTool('select'); commit(); renderer.resetView(); requestRender();
    toast('Opened "' + ex.name + '". The example pieces are black. Change anything you like!');
  }
  function renderExTip() {
    const box = $('exTip'); if (!box) return;
    const show = ui.exInfo && state.pieces.some(p => p.ex);
    box.hidden = !show;
    if (!show) return;
    $('exTipBody').innerHTML = '';
    const mk = (label, text) => { const p = document.createElement('p'); p.style.margin = '4px 0'; const b = document.createElement('b'); b.textContent = label + ' '; p.appendChild(b); p.appendChild(document.createTextNode(text)); $('exTipBody').appendChild(p); };
    mk('What to notice:', ui.exInfo.notice); mk('Try this:', ui.exInfo.try);
    $('exTipTitle').textContent = ui.exInfo.name;
  }

  // ---------- top bar & HUD wiring ----------
  $('btnExamples').addEventListener('click', openExamples);
  $('exClose').addEventListener('click', closeExamples);
  $('exModal').addEventListener('click', e => { if (e.target === $('exModal')) closeExamples(); });
  $('name').addEventListener('input', e => { state.name = e.target.value; save(); });
  $('btnUndo').addEventListener('click', undo);
  $('btnNew').addEventListener('click', () => {
    if (!state.pieces.length && !state.name) return;
    pushHistory(); state.pieces = []; state.name = ''; state.nextId = 1; ui.selected = null; ui.pend = null; ui.exInfo = null;
    $('name').value = ''; commit(); toast('Cleared. Undo brings it back.');
  });
  $('btnSave').addEventListener('click', saveFile);
  $('btnLoad').addEventListener('click', () => $('fileInput').click());
  $('fileInput').addEventListener('change', e => { if (e.target.files[0]) loadFile(e.target.files[0]); e.target.value = ''; });
  $('hMinus').addEventListener('click', () => setPlaceH(ui.placeH - 1));
  $('hPlus').addEventListener('click', () => setPlaceH(ui.placeH + 1));
  $('hNum').addEventListener('change', e => setPlaceH(num(e.target.value, ui.placeH)));
  $('hRange').addEventListener('input', e => setPlaceH(num(e.target.value, ui.placeH)));
  $('viewReset').addEventListener('click', () => { renderer.resetView(); requestRender(); });
  $('viewTop').addEventListener('click', () => { renderer.topView(); requestRender(); });
  $('btnDrop').addEventListener('click', dropMarble);
  $('btnPause').addEventListener('click', togglePause);
  $('chkFollow').addEventListener('change', e => { sim.follow = e.target.checked; });
  $('speedSeg').querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
    sim.speed = Number(b.dataset.s);
    $('speedSeg').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
  }));
  $('btnStart').addEventListener('click', () => {
    if (ui.simStart) { ui.simStart = null; ui.simArm = false; simReset(); requestRender(); return; }
    ui.simArm = !ui.simArm; updateSimUI();
    canvas.style.cursor = ui.simArm ? 'crosshair' : (ui.tool === 'select' ? 'default' : 'crosshair');
    if (ui.simArm) toast('Click the track where the marble should start.');
  });
  window.addEventListener('resize', () => { renderer.resize(); updatePanels(); requestRender(); });
  if (window.ResizeObserver) new ResizeObserver(() => { renderer.resize(); requestRender(); }).observe(canvas);

  // ---------- start ----------
  buildPalette();
  loadLocal();
  $('name').value = state.name;
  setPlaceH(24);
  setTool('select');
  commit();

  P.app = { state, ui, renderer, sim, get faces() { return faceCache; }, dropMarble, commit, setTool, setPlaceH, sanitize,
            get R() { return R; }, get ana() { return ana; }, undo, removePiece, byId };
})();
