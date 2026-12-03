/* A tiny 3D renderer (no libraries): orbit camera, perspective, depth-sorted faces. */
(function () {
  'use strict';
  const P = window.PCP, V = P.V;
  const hexCache = {};
  function rgb(h) {
    if (hexCache[h]) return hexCache[h];
    const n = parseInt(h.slice(1), 16);
    return (hexCache[h] = [(n >> 16) & 255, (n >> 8) & 255, n & 255]);
  }
  function shade(h, k, a) {
    const c = rgb(h), r = Math.min(255, Math.round(c[0] * k)), g = Math.min(255, Math.round(c[1] * k)), b = Math.min(255, Math.round(c[2] * k));
    return a < 1 ? 'rgba(' + r + ',' + g + ',' + b + ',' + a + ')' : 'rgb(' + r + ',' + g + ',' + b + ')';
  }
  const LIGHT = V.norm([-0.35, 0.85, 0.4]);

  function inPoly(x, y, pts) {
    let ins = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const xi = pts[i][0], yi = pts[i][1], xj = pts[j][0], yj = pts[j][1];
      if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) ins = !ins;
    }
    return ins;
  }

  class Renderer {
    // mode: 'persp' (3D, orbits) or an orthographic 'top', 'front', 'side' view (flat, no perspective)
    constructor(canvas, mode) {
      this.cv = canvas; this.ctx = canvas.getContext('2d');
      this.mode = mode || 'persp'; this.ortho = this.mode !== 'persp';
      this.fov = 40 * Math.PI / 180;
      this.items = [];
      this.resetView();
      this.resize();
      if (this.ortho) this.fit(32, 20, 30);
    }
    resetView() {
      if (this.ortho) { this.cam = { c: [16, 8, 10], scale: 10 }; if (this.w) this.fit(P.CONFIG.base.length, P.CONFIG.base.width, 30); return; }
      const b = P.CONFIG.base;
      this.cam = { theta: Math.PI / 2 - 0.6, phi: 0.42, dist: Math.max(60, b.length * 2.5), target: [b.length / 2, 11, b.width / 2] };
    }
    topView() {
      const b = P.CONFIG.base;
      this.cam = { theta: Math.PI / 2, phi: 1.5, dist: Math.max(75, b.length * 2.8), target: [b.length / 2, 8, b.width / 2] };
    }
    // fit the whole base (and a design up to height H) into this flat view
    fit(L, W, H) {
      if (!this.ortho) return;
      const w = this.w, h = this.h;
      if (this.mode === 'top') { this.cam = { c: [L / 2, 0, W / 2], scale: Math.min((w - 30) / (L + 8), (h - 30) / (W + 8)) }; }
      else if (this.mode === 'front') { this.cam = { c: [L / 2, H / 2 - 1, W / 2], scale: Math.min((w - 90) / (L + 8), (h - 36) / (H + 3)) }; }
      else { this.cam = { c: [L / 2, H / 2 - 1, W / 2], scale: Math.min((w - 90) / (W + 8), (h - 36) / (H + 3)) }; }
      this.fitH = H;
    }
    resize() {
      const dpr = window.devicePixelRatio || 1, r = this.cv.getBoundingClientRect();
      this.w = Math.max(10, r.width); this.h = Math.max(10, r.height); this.dpr = dpr;
      this.cv.width = Math.round(this.w * dpr); this.cv.height = Math.round(this.h * dpr);
      this.focal = (this.h / 2) / Math.tan(this.fov / 2);
    }
    basis() {
      if (this.ortho) {
        const m = this.mode, c = this.cam.c;
        const f = m === 'top' ? [0, -1, 0] : (m === 'front' ? [0, 0, -1] : [-1, 0, 0]);
        const r = m === 'top' ? [1, 0, 0] : (m === 'front' ? [1, 0, 0] : [0, 0, -1]);
        const u = m === 'top' ? [0, 0, -1] : [0, 1, 0];
        return { eye: V.sub(c, V.scale(f, 500)), f, r, u };
      }
      const c = this.cam, cp = Math.cos(c.phi), sp = Math.sin(c.phi);
      const eye = [c.target[0] + c.dist * cp * Math.cos(c.theta), c.target[1] + c.dist * sp, c.target[2] + c.dist * cp * Math.sin(c.theta)];
      const f = V.norm(V.sub(c.target, eye)), r = V.norm(V.cross(f, [0, 1, 0])), u = V.cross(r, f);
      return { eye, f, r, u };
    }
    project(p) {
      const B = this.B, d = V.sub(p, B.eye), z = V.dot(d, B.f);
      if (this.ortho) {
        const o = V.sub(p, this.cam.c);
        return [this.w / 2 + V.dot(o, B.r) * this.cam.scale, this.h / 2 - V.dot(o, B.u) * this.cam.scale, z];
      }
      if (z < 0.5) return null;
      return [this.w / 2 + V.dot(d, B.r) / z * this.focal, this.h / 2 - V.dot(d, B.u) / z * this.focal, z];
    }
    ray(sx, sy) {
      const B = this.B;
      if (this.ortho) {
        const o = V.sub(V.add(V.add(this.cam.c, V.scale(B.r, (sx - this.w / 2) / this.cam.scale)), V.scale(B.u, -(sy - this.h / 2) / this.cam.scale)), V.scale(B.f, 500));
        return { o, d: B.f };
      }
      const d = V.norm(V.add(V.add(B.f, V.scale(B.r, (sx - this.w / 2) / this.focal)), V.scale(B.u, -(sy - this.h / 2) / this.focal)));
      return { o: B.eye, d };
    }
    // point where the mouse ray meets the horizontal plane at height y
    ground(sx, sy, y) {
      this.B = this.basis();
      const r = this.ray(sx, sy);
      if (Math.abs(r.d[1]) < 1e-6) return null;
      const t = (y - r.o[1]) / r.d[1];
      if (t < 0) return null;
      return [r.o[0] + r.d[0] * t, y, r.o[2] + r.d[2] * t];
    }
    orbit(dx, dy) {
      if (this.ortho) return;
      this.cam.theta -= dx * 0.006;
      this.cam.phi = Math.max(0.06, Math.min(1.5, this.cam.phi + dy * 0.006));
    }
    pan(dx, dy) {
      const B = this.basis();
      if (this.ortho) { const k = 1 / this.cam.scale; this.cam.c = V.add(this.cam.c, V.add(V.scale(B.r, -dx * k), V.scale(B.u, dy * k))); return; }
      const k = this.cam.dist / this.focal;
      this.cam.target = V.add(this.cam.target, V.add(V.scale(B.r, -dx * k), V.scale(B.u, dy * k)));
    }
    zoom(delta) {
      if (this.ortho) { this.cam.scale = Math.max(3, Math.min(90, this.cam.scale * Math.exp(-delta * 0.0015))); return; }
      this.cam.dist = Math.max(14, Math.min(220, this.cam.dist * Math.exp(delta * 0.0015)));
    }

    draw(faces, styler, before, after) {
      const ctx = this.ctx;
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      const g = ctx.createLinearGradient(0, 0, 0, this.h);
      g.addColorStop(0, '#f8f9fb'); g.addColorStop(1, '#e4e8ee');
      ctx.fillStyle = g; ctx.fillRect(0, 0, this.w, this.h);
      this.B = this.basis();
      if (before) before(ctx, this);

      const items = [];
      for (const f of faces) {
        if (f.sphere) {
          const q = this.project(f.v[0]);
          if (q) items.push({ f, pts: [q], d: q[2] - 0.8, rad: this.ortho ? f.r * this.cam.scale : f.r / q[2] * this.focal });
          continue;
        }
        const pts = []; let d = 0, ok = true;
        for (const v of f.v) { const q = this.project(v); if (!q) { ok = false; break; } pts.push(q); d += q[2]; }
        if (ok) items.push({ f, pts, d: d / pts.length });
      }
      items.sort((a, b) => b.d - a.d);
      ctx.lineJoin = 'round';
      for (const it of items) {
        if (it.f.sphere) {
          const x = it.pts[0][0], y = it.pts[0][1], R = Math.max(2.5, it.rad);
          const gr = ctx.createRadialGradient(x - R * 0.35, y - R * 0.4, R * 0.1, x, y, R);
          gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.45, '#aeb7c6'); gr.addColorStop(1, '#4b5563');
          ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2); ctx.fillStyle = gr; ctx.fill();
          ctx.strokeStyle = 'rgba(17,24,39,.8)'; ctx.lineWidth = 1; ctx.setLineDash([]); ctx.stroke();
          continue;
        }
        const f = it.f, st = styler(f) || {};
        const n = V.norm(V.cross(V.sub(f.v[1], f.v[0]), V.sub(f.v[2], f.v[0])));
        const k = 0.6 + 0.4 * Math.abs(V.dot(n, LIGHT));
        ctx.beginPath();
        ctx.moveTo(it.pts[0][0], it.pts[0][1]);
        for (let i = 1; i < it.pts.length; i++) ctx.lineTo(it.pts[i][0], it.pts[i][1]);
        ctx.closePath();
        ctx.fillStyle = shade(st.color || f.c, k, st.alpha != null ? st.alpha : (f.a != null ? f.a : 1));
        ctx.fill();
        ctx.strokeStyle = st.stroke || 'rgba(25,30,45,0.35)';
        ctx.lineWidth = st.lw || 0.8;
        if (st.dash) ctx.setLineDash(st.dash); else ctx.setLineDash([]);
        ctx.stroke();
      }
      ctx.setLineDash([]);
      this.items = items;
      if (after) after(ctx, this);
    }

    pick(x, y) {
      for (let i = this.items.length - 1; i >= 0; i--) {
        const it = this.items[i];
        if (it.f.pid && !it.f.ghost && inPoly(x, y, it.pts)) return it.f.pid;
      }
      return null;
    }
  }
  P.Renderer = Renderer;
})();
