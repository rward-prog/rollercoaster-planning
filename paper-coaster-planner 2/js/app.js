/* App: tools, mouse/keyboard, panels, saving. */
(function () {
  'use strict';
  const P = window.PCP, C = P.CONFIG, V = P.V;
  const LS_KEY = 'paperCoasterPlanner.v1';
  const $ = id => document.getElementById(id);

  const state = { name: '', pieces: [], nextId: 1 };
  const ui = { tool: 'select', flip: false, yawIdx: 0, placeH: 24, selected: null, hover: null, beamStart: null, mouse: null, drag: null, simStart: null, simArm: false };
  let R = {}, ana = null, faceCache = [], ghost = null, history = [], dirty = true, toastTimer = null;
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

  function toast(msg) {
    const t = $('toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 2600);
  }

  // ---------- solving & faces ----------
  function solveAll() {
    R = {};
    const ids = {}; state.pieces.forEach(p => { ids[p.id] = p; });
    const visiting = {};
    function go(p) {
      if (R[p.id]) return R[p.id];
      if (visiting[p.id]) return null;
      visiting[p.id] = 1;
      let start = null;
      const prev = p.prev && ids[p.prev];
      if (prev && P.isTrack(prev.type)) {
        const rp = go(prev);
        if (rp) start = { x: rp.end.x, y: rp.end.y, z: rp.end.z, yaw: rp.end.yaw };
      }
      if (!start) start = { x: p.x, y: p.y, z: p.z, yaw: p.yaw };
      R[p.id] = P.solve(p, start);
      visiting[p.id] = 0;
      return R[p.id];
    }
    state.pieces.forEach(p => { if (P.isTrack(p.type)) go(p); });
  }

  function rebuild() {
    solveAll();
    ana = P.analyze(state, R);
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
    ui.beamStart = null;
    commit();
  }
  function save() {
    try { localStorage.setItem(LS_KEY, JSON.stringify(state)); } catch (e) { /* storage may be blocked */ }
  }
  function sanitize(d) {
    if (!d || !Array.isArray(d.pieces)) throw new Error('bad file');
    const out = { name: String(d.name || '').slice(0, 40), pieces: [], nextId: 1 };
    const used = {};
    d.pieces.forEach((q, i) => {
      if (!q || !meta(q.type)) return;
      const t = q.type;
      let id = String(q.id || ('p' + (i + 1)));
      if (used[id]) id = 'p' + (1000 + i);
      used[id] = 1;
      const p = { id, type: t };
      if (t === 'column') Object.assign(p, { x: num(q.x, 0), z: num(q.z, 0), y: num(q.y, 0), h: clamp(num(q.h, 12), 2, 120) });
      else if (t === 'beam') Object.assign(p, { x1: num(q.x1, 0), z1: num(q.z1, 0), x2: num(q.x2, 4), z2: num(q.z2, 0), y: num(q.y, 12) });
      else if (t === 'diag' || t === 'shelf') Object.assign(p, { x: num(q.x, 0), z: num(q.z, 0), y: num(q.y, 12), rot: ((Math.round(num(q.rot, 0)) % 8) + 8) % 8, run: clamp(num(q.run, C.sizes.diagRun), 2, 10) });
      else Object.assign(p, { prev: q.prev ? String(q.prev) : null, x: num(q.x, 0), z: num(q.z, 0), y: num(q.y, 12), yaw: num(q.yaw, 0), flip: !!q.flip, drop: clamp(num(q.drop, 0), C.dropMin, C.dropMax) });
      out.pieces.push(p);
    });
    out.pieces.forEach(p => { if (p.prev && !used[p.prev]) p.prev = null; });
    out.nextId = Math.max(num(d.nextId, 1), out.pieces.length + 1);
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
        $('name').value = state.name; ui.selected = null; ui.beamStart = null;
        commit(); toast('Loaded.');
      } catch (e) { toast('That file could not be opened.'); }
    };
    fr.readAsText(file);
  }

  // ---------- tools ----------
  function setTool(t) {
    ui.tool = t; ui.beamStart = null; ghost = null;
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

  // ---------- ghost (preview) ----------
  function ground(sx, sy, y) { return renderer.ground(sx, sy, y); }

  function snapCol(x, z, y) {
    let best = null, bd = 1.6;
    state.pieces.forEach(p => {
      if (p.type !== 'column') return;
      const g = P.frameGeom(p);
      if (y < g.y0 - 0.4 || y > g.y1 + 0.4) return;
      const d = Math.hypot(x - g.x, z - g.z);
      if (d < bd) { bd = d; best = [g.x, g.z]; }
    });
    return best;
  }

  function openEnds(exclude) {
    const hasNext = {};
    state.pieces.forEach(p => { if (p.prev) hasNext[p.prev] = true; });
    const out = [];
    state.pieces.forEach(p => {
      if (!P.isTrack(p.type) || hasNext[p.id] || !R[p.id]) return;
      if (exclude && exclude.has(p.id)) return;
      const e = R[p.id].end;
      out.push({ id: p.id, pos: [e.x, e.y, e.z] });
    });
    return out;
  }
  function nearestEnd(sx, sy, ends, maxPx) {
    let best = null, bd = maxPx;
    ends.forEach(e => {
      const q = renderer.project(e.pos);
      if (!q) return;
      const d = Math.hypot(q[0] - sx, q[1] - sy);
      if (d < bd) { bd = d; best = e; }
    });
    return best;
  }

  function computeGhost() {
    ghost = null;
    if (ui.tool === 'select' || !ui.mouse) return;
    renderer.B = renderer.basis();
    const sx = ui.mouse.x, sy = ui.mouse.y, t = ui.tool, H = ui.placeH;
    if (t === 'column') {
      const g = ground(sx, sy, 0); if (!g) return;
      ghost = { piece: { id: 'ghost', type: 'column', x: snap(g[0]), z: snap(g[2]), y: 0, h: Math.max(2, H) } };
    } else if (t === 'beam') {
      const g = ground(sx, sy, H); if (!g) return;
      const q = snapCol(g[0], g[2], H) || [snap(g[0]), snap(g[2])];
      ghost = { beamPt: q, piece: ui.beamStart ? { id: 'ghost', type: 'beam', x1: ui.beamStart[0], z1: ui.beamStart[1], x2: q[0], z2: q[1], y: H } : null };
    } else if (t === 'diag' || t === 'shelf') {
      const g = ground(sx, sy, H); if (!g) return;
      const q = snapCol(g[0], g[2], H) || [snap(g[0]), snap(g[2])];
      ghost = { piece: { id: 'ghost', type: t, x: q[0], z: q[1], y: H, rot: ui.yawIdx, run: C.sizes.diagRun } };
    } else if (P.isTrack(t)) {
      const m = meta(t), end = nearestEnd(sx, sy, openEnds(), 50);
      let piece, start;
      if (end) {
        piece = { id: 'ghost', type: t, prev: end.id, flip: ui.flip, drop: m.drop };
        const e = R[end.id].end; start = { x: e.x, y: e.y, z: e.z, yaw: e.yaw };
      } else {
        const g = ground(sx, sy, H); if (!g) return;
        piece = { id: 'ghost', type: t, prev: null, x: snap(g[0]), z: snap(g[2]), y: H, yaw: ui.yawIdx * 45, flip: ui.flip, drop: m.drop };
        start = { x: piece.x, y: piece.y, z: piece.z, yaw: piece.yaw };
      }
      ghost = { piece, res: P.solve(piece, start), snapEnd: end };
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

  function commitPlace() {
    if (!ghost) return;
    const t = ui.tool;
    if (t === 'beam') {
      if (!ui.beamStart) { ui.beamStart = ghost.beamPt; computeGhost(); requestRender(); return; }
      const q = ghost.beamPt;
      if (Math.hypot(q[0] - ui.beamStart[0], q[1] - ui.beamStart[1]) < 0.9) return;
      if (Math.hypot(q[0] - ui.beamStart[0], q[1] - ui.beamStart[1]) > C.sizes.beamMaxLength + 0.01) { toast('That beam is too long. The longest is ' + C.sizes.beamMaxLength + ' in.'); return; }
      pushHistory();
      const p = addPiece({ type: 'beam', x1: ui.beamStart[0], z1: ui.beamStart[1], x2: q[0], z2: q[1], y: ui.placeH });
      ui.beamStart = null; ui.selected = p.id;
      commit(); return;
    }
    pushHistory();
    const src = Object.assign({}, ghost.piece); delete src.id;
    const p = addPiece(src);
    ui.selected = p.id;
    commit();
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
    d.planeY = p.type === 'column' ? p.y : (p.type === 'beam' ? p.y : p.y);
    d.startHit = ground(d.startX, d.startY, d.planeY);
    d.exclude = P.isTrack(p.type) ? downstream(p.id) : null;
    return !!d.startHit;
  }
  function moveUpdate(d, pos) {
    const p = byId(d.pid), o = d.orig;
    const hit = ground(pos.x, pos.y, d.planeY); if (!hit) return;
    const dx = snap(hit[0] - d.startHit[0]), dz = snap(hit[2] - d.startHit[2]);
    if (p.type === 'beam') { p.x1 = o.x1 + dx; p.x2 = o.x2 + dx; p.z1 = o.z1 + dz; p.z2 = o.z2 + dz; }
    else { p.x = o.x + dx; p.z = o.z + dz; }
    if (P.isTrack(p.type)) {
      p.prev = null;
      rebuild();                               // position with free coordinates first
      const ends = openEnds(d.exclude);
      const q = renderer.project([p.x, p.y, p.z]);
      let best = null, bd = 42;
      if (q) ends.forEach(e => { const s = renderer.project(e.pos); if (s) { const dd = Math.hypot(s[0] - q[0], s[1] - q[1]); if (dd < bd) { bd = dd; best = e; } } });
      if (best) p.prev = best.id;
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
    const d = ui.drag; ui.drag = null;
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
    if (k === 'Escape') { if (ui.beamStart) { ui.beamStart = null; computeGhost(); requestRender(); } else { setTool('select'); selectPiece(null); } return; }
    if (k === 'Delete' || k === 'Backspace') {
      if (ui.selected) { e.preventDefault(); pushHistory(); removePiece(ui.selected); commit(); }
      return;
    }
    if (k === 'r' || k === 'R') { rotateCurrent(); return; }
    if (k === 'f' || k === 'F') { flipCurrent(); return; }
    if (k === 'ArrowUp') { e.preventDefault(); setPlaceH(ui.placeH + 1); return; }
    if (k === 'ArrowDown') { e.preventDefault(); setPlaceH(ui.placeH - 1); return; }
  });

  function rotateCurrent() {
    const p = ui.selected && byId(ui.selected);
    if (ui.tool !== 'select') { ui.yawIdx = (ui.yawIdx + 1) % 8; computeGhost(); requestRender(); return; }
    if (!p) return;
    if (p.type === 'diag' || p.type === 'shelf') { pushHistory(); p.rot = ((p.rot || 0) + 1) % 8; commit(); }
    else if (P.isTrack(p.type) && !p.prev) { pushHistory(); p.yaw = (p.yaw + 45) % 360; commit(); }
  }
  function flipCurrent() {
    const p = ui.selected && byId(ui.selected);
    if (ui.tool !== 'select') { ui.flip = !ui.flip; computeGhost(); requestRender(); toast(ui.flip ? 'Flipped' : 'Normal'); return; }
    if (p && P.isTrack(p.type)) { pushHistory(); p.flip = !p.flip; commit(); }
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
    if (f.pid === ui.selected) { st.stroke = '#1d4ed8'; st.lw = 2; }
    else if (f.pid === ui.hover) { st.stroke = '#f97316'; st.lw = 1.6; }
    return st;
  }

  function drawBase(ctx, r) {
    const L = C.base.length, W = C.base.width, T = C.base.thickness;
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
    ctx.fillStyle = '#6b7280'; ctx.font = '12px Arial, sans-serif'; ctx.textAlign = 'center';
    const l1 = r.project([L / 2, 0, W + 1.8]); if (l1) ctx.fillText(L + ' in. base', l1[0], l1[1]);
    const l2 = r.project([L + 2.2, 0, W / 2]); if (l2) ctx.fillText(W + ' in.', l2[0], l2[1]);
  }

  function drawOverlay(ctx, r) {
    // placing-height frame
    if (ui.tool !== 'select') {
      const L = C.base.length, W = C.base.width, H = ui.placeH;
      const q = [[0, H, 0], [L, H, 0], [L, H, W], [0, H, W]].map(p => r.project(p));
      if (q.every(x => x)) {
        ctx.save(); ctx.setLineDash([6, 5]); ctx.strokeStyle = 'rgba(37,99,235,.55)'; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.moveTo(q[0][0], q[0][1]); for (let i = 1; i < 4; i++) ctx.lineTo(q[i][0], q[i][1]); ctx.closePath(); ctx.stroke();
        ctx.fillStyle = 'rgba(37,99,235,.9)'; ctx.font = '12px Arial, sans-serif'; ctx.textAlign = 'left';
        ctx.fillText('placing height', q[3][0] + 4, q[3][1] - 4);
        ctx.restore();
      }
      // open ends
      if (P.isTrack(ui.tool)) {
        openEnds().forEach(e => {
          const s = r.project(e.pos); if (!s) return;
          const on = ghost && ghost.snapEnd && ghost.snapEnd.id === e.id;
          ctx.beginPath(); ctx.arc(s[0], s[1], on ? 9 : 7, 0, 7);
          ctx.fillStyle = on ? 'rgba(22,163,74,.45)' : 'rgba(22,163,74,.2)'; ctx.fill();
          ctx.strokeStyle = '#16a34a'; ctx.lineWidth = 2; ctx.stroke();
        });
      }
      // drop line from the ghost down to the base
      if (ghost && ghost.piece && ghost.piece.type !== 'column') {
        const p = ghost.piece;
        let pt = null;
        if (P.isTrack(p.type) && ghost.res) pt = [ghost.res.start.x, ghost.res.start.y, ghost.res.start.z];
        else if (p.type === 'beam') pt = [p.x2, p.y, p.z2];
        else if (p.x != null) pt = [p.x, p.y, p.z];
        if (pt && pt[1] > 0.05) {
          const a = r.project(pt), b = r.project([pt[0], 0, pt[2]]);
          if (a && b) { ctx.save(); ctx.setLineDash([3, 4]); ctx.strokeStyle = 'rgba(37,99,235,.6)'; ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); ctx.restore(); }
        }
      }
      if (ui.tool === 'beam' && ghost && ghost.beamPt) {
        const s = r.project([ghost.beamPt[0], ui.placeH, ghost.beamPt[1]]);
        if (s) { ctx.beginPath(); ctx.arc(s[0], s[1], 5, 0, 7); ctx.fillStyle = '#2563eb'; ctx.fill(); }
      }
    }
    drawSimOverlay(ctx, r);
  }

  function drawSimOverlay(ctx, r) {
    // custom start marker
    if (ui.simStart && R[ui.simStart.pid]) {
      const m = R[ui.simStart.pid].main; let best = m[0], bd = 1e9;
      m.forEach(s => { const d = Math.abs(s.s / R[ui.simStart.pid].length - ui.simStart.f); if (d < bd) { bd = d; best = s; } });
      const q = r.project(best.p);
      if (q) { ctx.beginPath(); ctx.arc(q[0], q[1], 8, 0, 7); ctx.strokeStyle = '#d4a017'; ctx.lineWidth = 2.5; ctx.stroke();
        ctx.fillStyle = '#b8860b'; ctx.font = '12px Arial, sans-serif'; ctx.textAlign = 'left'; ctx.fillText('start', q[0] + 11, q[1] + 4); }
    }
    if (!sim.res) return;
    // speed-colored trail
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
    // failure marker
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
  function updatePanels() { renderChecklist(); renderStability(); renderInspector(); renderOrder(); drawProfile(); updateSimUI(); $('btnUndo').disabled = history.length === 0; }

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
    items.forEach(([ok, t, sub]) => {
      const li = document.createElement('li'); li.className = ok ? 'ok' : '';
      li.innerHTML = '<span class="dot">' + (ok ? '✓' : '') + '</span><span><span></span><small></small></span>';
      li.querySelector('span:nth-child(2) > span').textContent = t;
      li.querySelector('small').textContent = sub;
      ul.appendChild(li);
    });
    const hr = document.createElement('hr'); ul.appendChild(hr);
    const extra = [
      [c.stable, 'Stable (nothing red)', state.pieces.length ? '' : 'Place some pieces first'],
      [c.connectedCount === 1, 'One connected ride', c.connectedCount > 1 ? c.connectedCount + ' separate tracks. Snap the ends together.' : (c.connectedCount === 0 ? 'No track yet' : '')]
    ];
    extra.forEach(([ok, t, sub]) => {
      const li = document.createElement('li'); li.className = ok ? 'ok' : '';
      li.innerHTML = '<span class="dot">' + (ok ? '✓' : '') + '</span><span><span></span><small></small></span>';
      li.querySelector('span:nth-child(2) > span').textContent = t;
      li.querySelector('small').textContent = sub;
      ul.appendChild(li);
    });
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
        li.querySelector('b').textContent = P.label(p.type) + ':';
        li.querySelector('span').textContent = i.msg;
        li.addEventListener('click', () => { setTool('select'); selectPiece(i.id); });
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
      P.PIECES.filter(m => m.group === g).forEach(m => {
        const tr = document.createElement('tr'); tr.innerHTML = '<td></td><td class="n"></td>';
        tr.children[0].textContent = m.order; tr.children[1].textContent = ana.counts[m.id] || 0;
        t.appendChild(tr);
      });
    });
  }

  // inspector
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
    title.lastChild.textContent = P.label(p.type); box.appendChild(title);
    const btns = document.createElement('div'); btns.className = 'btnrow';
    const track = P.isTrack(p.type);

    if (p.type === 'column') {
      box.appendChild(field('Height (in.)', p.h, 2, 120, 1, v => { p.h = v; }));
      box.appendChild(field('Bottom (in.)', p.y || 0, 0, 100, 1, v => { p.y = v; }));
    } else if (p.type === 'beam') {
      box.appendChild(field('Height (in.)', p.y, 0, 120, 1, v => { p.y = v; }));
    } else if (p.type === 'diag') {
      box.appendChild(field('Height (in.)', p.y, 0, 120, 1, v => { p.y = v; }));
      box.appendChild(field('Size (in.)', p.run || C.sizes.diagRun, 2, 10, 1, v => { p.run = v; }));
      btns.appendChild(button('Turn (R)', rotateCurrent));
    } else if (p.type === 'shelf') {
      box.appendChild(field('Height (in.)', p.y, 0, 120, 1, v => { p.y = v; }));
      btns.appendChild(button('Turn (R)', rotateCurrent));
    } else if (track) {
      if (p.type !== 'funnel') box.appendChild(field('Drop (in.)', p.drop, C.dropMin, C.dropMax, 1, v => { p.drop = v; }));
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
      if (p.type !== 'straight' && p.type !== 'funnel') btns.appendChild(button('Flip (F)', flipCurrent));
      const note = document.createElement('div'); note.className = 'muted'; note.style.marginTop = '4px';
      note.textContent = p.type === 'funnel' ? '' : 'Drop = how many inches the track goes down across this piece. Negative goes up a hill.';
      if (note.textContent) box.appendChild(note);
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
    // axes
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
    // 1/3 and 2/3 marks
    ctx.save(); ctx.setLineDash([3, 4]); ctx.strokeStyle = '#a8b0bd';
    [[1 / 3, '⅓'], [2 / 3, '⅔']].forEach(([f, t]) => {
      const x = X(pr.total * f); ctx.beginPath(); ctx.moveTo(x, m.t); ctx.lineTo(x, m.t + ph); ctx.stroke();
      ctx.fillStyle = '#6b7280'; ctx.fillText(t, x, m.t + ph + 12);
    });
    // start level
    ctx.strokeStyle = '#d4a017'; ctx.beginPath(); ctx.moveTo(m.l, Y(pr.startY)); ctx.lineTo(m.l + pw, Y(pr.startY)); ctx.stroke();
    ctx.restore();
    // area + line
    ctx.beginPath(); ctx.moveTo(X(pr.pts[0].s), Y(0));
    pr.pts.forEach(p => ctx.lineTo(X(p.s), Y(p.y)));
    ctx.lineTo(X(pr.pts[pr.pts.length - 1].s), Y(0)); ctx.closePath();
    ctx.fillStyle = 'rgba(59,130,246,.15)'; ctx.fill();
    ctx.beginPath(); pr.pts.forEach((p, i) => { if (i) ctx.lineTo(X(p.s), Y(p.y)); else ctx.moveTo(X(p.s), Y(p.y)); });
    ctx.strokeStyle = '#2563eb'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#b8860b'; ctx.textAlign = 'left'; ctx.fillText('start level', m.l + 4, Y(pr.startY) - 3);
    // marble dot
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

  // ---------- top bar & HUD wiring ----------
  $('name').addEventListener('input', e => { state.name = e.target.value; save(); });
  $('btnUndo').addEventListener('click', undo);
  $('btnNew').addEventListener('click', () => {
    if (!state.pieces.length && !state.name) return;
    pushHistory(); state.pieces = []; state.name = ''; state.nextId = 1; ui.selected = null; ui.beamStart = null;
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

  P.app = { state, ui, renderer, sim, dropMarble, commit, setTool, setPlaceH, get R() { return R; }, get ana() { return ana; }, undo, removePiece, byId };
})();
