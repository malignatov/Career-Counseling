/**
 * The braid — desktop client-mode redesign (Stacked Journey handoff).
 * Journey home: fifteen threads weaving into a central braid; material states
 * instead of chips. Session: the step's thread runs through the transcript.
 *
 * Loaded as a classic script before app.js; everything it needs arrives via
 * the ctx object at call time. `localStorage.braid = "0"` is the escape hatch
 * back to the card journey.
 *
 * All geometry constants are verbatim from the design reference
 * (design_handoff_braid_journey/Stacked Journey.dc.html, turns 4 & 5).
 */
(() => {
  "use strict";

  /* ══ shared math ══════════════════════════════════════════ */

  const rnd = (n) => { const v = Math.sin(n * 127.1) * 43758.5453; return v - Math.floor(v); };
  const smoothstep = (t) => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };

  /* Icosahedron subdivision, cached per level: 1 → 42 verts, 2 → 162. */
  const geoCache = {};
  function geoSphere(level) {
    if (geoCache[level]) return geoCache[level];
    const nrm = (v) => { const l = Math.hypot(v[0], v[1], v[2]); return [v[0] / l, v[1] / l, v[2] / l]; };
    const t = (1 + Math.sqrt(5)) / 2;
    const verts = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map(nrm);
    let faces = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
    for (let s = 0; s < level; s++) {
      const cache = {}, nf = [];
      const mid = (a, b) => {
        const k = a < b ? a + "_" + b : b + "_" + a;
        if (cache[k] === undefined) {
          verts.push(nrm([(verts[a][0] + verts[b][0]) / 2, (verts[a][1] + verts[b][1]) / 2, (verts[a][2] + verts[b][2]) / 2]));
          cache[k] = verts.length - 1;
        }
        return cache[k];
      };
      faces.forEach(([a, b, c]) => {
        const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
        nf.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]);
      });
      faces = nf;
    }
    const es = new Set();
    faces.forEach((f) => { for (let i = 0; i < 3; i++) { const a = f[i], b = f[(i + 1) % 3]; es.add(a < b ? a + "_" + b : b + "_" + a); } });
    return (geoCache[level] = { verts, edges: [...es].map((s) => s.split("_").map(Number)) });
  }

  /* Wireframe sphere as SVG inner markup. rotY(ry) then rotX(rx); mild
   * perspective s = R / (1 − z·0.16); edges split front/back by mean z;
   * vertex dots are zero-length round-cap segments on the front hemisphere. */
  const DPR = Math.min(2, window.devicePixelRatio || 1);
  const REDUCED = matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* Canvas twin of sphereSVG — the idle spin must not touch the DOM (per-frame
   * innerHTML/style writes feed the macOS cursor race; see .br-live in css). */
  function sphereDraw(g, R, ry, rx, colors, unit) {
    const { verts, edges } = geoSphere(2);
    const cy = Math.cos(ry), sy = Math.sin(ry), cx = Math.cos(rx), sx = Math.sin(rx);
    const P = verts.map(([x, y, z]) => {
      const X = x * cy + z * sy, Z0 = z * cy - x * sy;
      const Y = y * cx - Z0 * sx, Z = y * sx + Z0 * cx;
      const s = R / (1 - Z * 0.16);
      return [X * s, Y * s, Z];
    });
    const seg = (pass) => {
      g.beginPath();
      edges.forEach(([a, b]) => {
        if ((P[a][2] + P[b][2] > 0) === pass) { g.moveTo(P[a][0], P[a][1]); g.lineTo(P[b][0], P[b][1]); }
      });
      g.stroke();
    };
    g.lineCap = "round";
    g.lineWidth = 0.4 / unit; g.strokeStyle = pcss(colors.back); seg(false);
    g.lineWidth = 0.6 / unit; g.strokeStyle = pcss(colors.front); seg(true);
    g.lineWidth = 1.6 / unit; g.strokeStyle = pcss(colors.dot);
    g.beginPath();
    P.forEach((q) => { if (q[2] > 0.22) { g.moveTo(q[0], q[1]); g.lineTo(q[0] + 0.01, q[1]); } });
    g.stroke();
  }

  /* Paint token {r,g,b,a} → css string, alpha scaled by mul. */
  const pcss = (p, mul = 1) => p
    ? `rgba(${p.r},${p.g},${p.b},${Math.max(0, Math.min(1, p.a * mul)).toFixed(3)})`
    : `rgba(153,153,153,${mul})`;

  /* Resolve any CSS color (vars, color-mix, color(srgb …)) to {r,g,b,a} via
   * a 1×1 canvas — computed styles return syntaxes no regex should parse. */
  function livePaintColor(expr) {
    let cv = J.__pcv;
    if (!cv) {
      cv = J.__pcv = document.createElement("canvas");
      cv.width = cv.height = 1;
      cv.__g = cv.getContext("2d", { willReadFrequently: true });
    }
    const g = cv.__g;
    g.clearRect(0, 0, 1, 1);
    g.fillStyle = liveColor(expr);
    g.fillRect(0, 0, 1, 1);
    const d = g.getImageData(0, 0, 1, 1).data;
    return { r: d[0], g: d[1], b: d[2], a: d[3] / 255 };
  }

  /* Blend two paint tokens — the name's colour travels with its motion. */
  const plerp = (A, B, t) => (!A || !B ? (A || B) : {
    r: A.r + (B.r - A.r) * t, g: A.g + (B.g - A.g) * t,
    b: A.b + (B.b - A.b) * t, a: A.a + (B.a - A.a) * t,
  });

  /* Resolve a CSS color expression (vars, color-mix) against the live strip. */
  function liveColor(expr) {
    let s = J.__cspan;
    if (!s || !s.isConnected) {
      s = J.__cspan = document.createElement("span");
      s.style.display = "none";
      (J.strip || document.body).appendChild(s);
    }
    s.style.color = expr;
    return getComputedStyle(s).color;
  }

  function sphereSVG(R, ry, rx, mode) {
    const { verts, edges } = geoSphere(mode === "wireLo" ? 1 : 2);
    const cy = Math.cos(ry), sy = Math.sin(ry), cx = Math.cos(rx), sx = Math.sin(rx);
    const P = verts.map(([x, y, z]) => {
      const X = x * cy + z * sy, Z0 = z * cy - x * sy;
      const Y = y * cx - Z0 * sx, Z = y * sx + Z0 * cx;
      const s = R / (1 - Z * 0.16);
      return [X * s, Y * s, Z];
    });
    const swB = mode === "wire" ? ".4" : ".28", swF = mode === "wire" ? ".6" : ".45";
    let back = "", front = "", dots = "";
    edges.forEach(([a, b]) => {
      const seg = "M" + P[a][0].toFixed(1) + " " + P[a][1].toFixed(1) + "L" + P[b][0].toFixed(1) + " " + P[b][1].toFixed(1);
      if (P[a][2] + P[b][2] > 0) front += seg; else back += seg;
    });
    P.forEach((q) => { if (q[2] > 0.22) dots += "M" + q[0].toFixed(1) + " " + q[1].toFixed(1) + "l.01 0"; });
    return '<path d="' + back + '" style="fill:none;stroke:var(--t4wireB);stroke-width:' + swB + ';vector-effect:non-scaling-stroke"></path>'
      + '<path d="' + front + '" style="fill:none;stroke:color-mix(in srgb, var(--vacc, var(--acc)) 80%, var(--t4wireF));stroke-width:' + swF + ';stroke-linecap:round;vector-effect:non-scaling-stroke"></path>'
      + '<path d="' + dots + '" style="fill:none;stroke:var(--vacc, var(--acc));stroke-width:' + (mode === "wire" ? 1.6 : 1.1) + ';stroke-linecap:round;vector-effect:non-scaling-stroke"></path>';
  }


  /* Quadratic midpoint smoothing. */
  function quadPath(pts) {
    let d = `M ${pts[0][0].toFixed(1)} ${pts[0][1]}`;
    for (let i = 1; i < pts.length - 1; i++) {
      const mx = ((pts[i][0] + pts[i + 1][0]) / 2).toFixed(1);
      const my = ((pts[i][1] + pts[i + 1][1]) / 2).toFixed(1);
      d += ` Q ${pts[i][0].toFixed(1)} ${pts[i][1]} ${mx} ${my}`;
    }
    return d;
  }

  /* ══ journey field geometry ═══════════════════════════════ */

  const NY = (j) => 140 + j * 88;

  const J = { ovKind: "alpha",
    ctx: null, frame: null, stage: null, strip: null,
    nodes: [], status: [], focus: 0, vp: 0,
    merge: null, pendingNext: null, slowUntil: 0,
    timers: { phase: 0, advance: 0, flash: 0, reload: 0 },
    raf: 0, lastTs: undefined, mx: undefined, my: undefined,
    spin: 0.6, hovOn: false, hovK: 1, nameP: 0, prevNext: null, wakeT: 0, pulseT: 0, glowT: 0,
    flashOn: false, resetTimer: 0,
    sess: false, sx: 0, // inline session: camera X shift while the field recedes
  };

  /* Neighbours of the focused step stand aside to make room for it — but a
   * WOVEN bead does not: it is part of the braid now, and its place is fixed.
   * Shoving it aside as the focus moved on made a just-woven bead slide back
   * down the curve, reversing the travel it had only just finished. */
  const nodeYf = (j) => {
    const d = j - J.focus;
    return NY(j) + (Math.abs(d) === 1 && J.status[j] !== "done" ? 44 * Math.sign(d) : 0);
  };

  const spineX = (y) => 430 + 55 * Math.sin(y * 0.0026 + 0.8) + 25 * Math.sin(y * 0.0011);

  function strayX(j, y) {
    const cx = 110 + rnd(j * 3 + 1) * 680;
    const amp = 60 + rnd(j * 3 + 2) * 170;
    const freq = 0.0026 + rnd(j * 3 + 3) * 0.004;
    const ph = rnd(j * 3 + 4) * 6.283;
    const lean = (rnd(j * 3 + 5) - 0.5) * 0.18;
    return cx + amp * Math.sin(y * freq + ph) + lean * (y - NY(j));
  }

  const braidX = (j, y) =>
    spineX(y) + (6 + rnd(j * 7 + 6) * 10) * Math.sin(y * 0.012 + rnd(j * 7 + 7) * 6.283);

  function baseX(j, y) {
    const st = J.status[j], ny = NY(j);
    const a = st === "done"
      ? (y >= ny ? 1 : smoothstep((y - (ny - 240)) / 240))
      : st === "next"
        ? 0.62 * Math.exp(-Math.pow((y - ny) / 240, 2))
        : 0;
    const sx = strayX(j, y);
    const x = sx + (braidX(j, y) - sx) * a;
    // Gather into the Ω… then release: past its center the strings return to
    // their own wander — loose thread ends after the knot, not a straight tail.
    const c = smoothstep((y - 1430) / 260);
    const r = smoothstep((y - 1790) / 300);
    return x + (450 - x) * c * (1 - r);
  }

  /* Caption anchor: 176px to the caption side of the focused node. */
  function anchorFor(focus) {
    const nx = baseX(focus, NY(focus));
    const right = nx < 450;
    return { nx, right, px: right ? nx + 176 : nx - 176, py: NY(focus) };
  }

  function withGrav(x, y, anchor) {
    const dx = x - anchor.px, dy = (y - anchor.py) * 0.85;
    const d2 = dx * dx + dy * dy, dist = Math.sqrt(d2) || 1;
    return x + (dx / dist) * 100 * Math.exp(-d2 / (190 * 190));
  }

  /* Sample ys every 120px over -320..2860; the pin pair ny∓16 makes the
   * curve pass exactly through the node. */
  function sampleYs(ny) {
    const ys = [];
    for (let y = -320; y <= 2860; y += 120) { if (Math.abs(y - ny) >= 70) ys.push(y); }
    ys.push(ny - 16, ny + 16);
    ys.sort((a, b) => a - b);
    return ys;
  }

  function threadD(j, anchor) {
    const pts = sampleYs(nodeYf(j)).map((y) => [withGrav(baseX(j, y), y, anchor), y]);
    return quadPath(pts);
  }

  // Top clamp 90 (was 180): only the first node ever hits it, and 180 left a
  // dead band between the header and the goal sphere.
  const stripY = () => Math.max(-900, Math.min(90, 320 - NY(J.focus)));

  function threadStyle(status, focused) {
    if (status === "done") return { stroke: "var(--acc)", width: "1.4", opacity: (0.2 + 0.24 * J.vp).toFixed(2) };
    if (status === "next") return { stroke: "var(--vacc, var(--acc))", width: "1.8", opacity: ".42" };
    // A focused-but-dormant (locked) thread lights up — highlighted yet inactive.
    if (focused) return { stroke: "var(--t4bone)", width: "1.3", opacity: ".4" };
    return { stroke: "var(--t4bone)", width: "0.9", opacity: ".1" };
  }

  function setD(p, d) {
    if ("d" in p.style) p.style.d = `path("${d}")`;
    else p.setAttribute("d", d);
  }

  /* ══ node cores (material states) ═════════════════════════ */

  function renderCore(el, st, j) {
    if (st === "next") { renderLiveCore(el); return; }
    if (st === "done") {
      const m = J.merge;
      if (m && m.j === j && m.phase === "travel") renderTravelCore(el);
      else renderDoneCore(el, j, !!(m && m.j === j));
    } else renderPlanCore(el, j);
  }

  function renderPlanCore(el, j) {
    el.style.cssText = "position:absolute;left:-9px;top:-9px;width:18px;height:18px";
    if (el.__c !== "wlo") {
      el.__c = "wlo";
      el.innerHTML = '<svg width="100%" height="100%" viewBox="-9.5 -9.5 19 19" style="position:absolute;inset:0;overflow:visible">' + sphereSVG(8, 0.4 + j * 1.1, 0.3, "wireLo") + "</svg>";
    }
  }

  /* The idle waking sphere has NO DOM material: sway, spin, glow, ping and
   * the wake growth are all painted on the strip canvas by the tick. The DOM
   * keeps only the static [data-pad] hit surface (cursor-war rule). */
  function renderLiveCore(el) {
    el.style.cssText = "position:absolute;left:-25px;top:-25px;width:50px;height:50px";
    if (el.__c !== "live") {
      el.__c = "live";
      el.innerHTML = "";
    }
  }

  /* Ceremony-only DOM twin of the waking sphere: the travel leg rides nd's
   * transform transition, which canvas cannot follow. Transient by nature. */
  function renderTravelCore(el) {
    el.style.cssText = "position:absolute;left:-25px;top:-25px;width:50px;height:50px;"
      + "transition:left .8s cubic-bezier(.3,.7,.2,1), top .8s cubic-bezier(.3,.7,.2,1), width .8s cubic-bezier(.3,.7,.2,1), height .8s cubic-bezier(.3,.7,.2,1)";
    if (el.__c !== "wire2") {
      el.__c = "wire2";
      el.innerHTML =
        '<div style="position:absolute;inset:11%;border-radius:99px;pointer-events:none;background:radial-gradient(circle, color-mix(in srgb, var(--acc) 60%, transparent) 0%, color-mix(in srgb, var(--acc) 24%, transparent) 44%, transparent 70%)"></div>' +
        '<svg width="100%" height="100%" viewBox="-25 -25 50 50" style="position:absolute;inset:0;overflow:visible;pointer-events:none">' + sphereSVG(22, J.spin, 0.35, "wire") + "</svg>";
    }
  }

  function renderDoneCore(el, j, big) {
    const D = big ? 25 : 13, sz = big ? 50 : 26;
    el.style.cssText = "position:absolute;left:-" + D + "px;top:-" + D + "px;width:" + sz + "px;height:" + sz + "px;"
      + "filter:drop-shadow(0 " + (big ? "9px 14px" : "7px 9px") + " var(--t4ds)) drop-shadow(0 0 " + (big ? 18 : 12) + "px color-mix(in srgb, var(--pig, var(--acc)) 30%, transparent));"
      + "transition:left .8s cubic-bezier(.3,.7,.2,1), top .8s cubic-bezier(.3,.7,.2,1), width .8s cubic-bezier(.3,.7,.2,1), height .8s cubic-bezier(.3,.7,.2,1)";
    if (el.__c !== "solid3") {
      const pop = el.__c === "wire2";
      el.__c = "solid3";
      el.innerHTML =
        '<div style="position:absolute;inset:8%;border-radius:99px;opacity:var(--t4fop,.62);background:radial-gradient(circle, var(--pig, var(--acc)) 0%, color-mix(in srgb, var(--pig, var(--acc)) 76%, #14120c) 58%, color-mix(in srgb, var(--pig, var(--acc)) 30%, transparent) 86%, transparent 100%);' + (pop ? "animation:t4fill 1.4s cubic-bezier(.3,.7,.2,1) both;" : "") + '"></div>' +
        '<svg width="100%" height="100%" viewBox="-13 -13 26 26" style="position:absolute;inset:0;overflow:visible">' + sphereSVG(11, 0.9 + j * 1.7, 0.42, "wire") + "</svg>" +
        '<div style="position:absolute;inset:7%;border-radius:99px;background:radial-gradient(circle at 32% 24%, rgba(255,255,255,.42), rgba(255,255,255,0) 38%), radial-gradient(circle at 70% 84%, rgba(0,0,0,.32), transparent 46%)"></div>';
      if (pop) el.style.animation = "t4solidify 1.5s cubic-bezier(.25,.75,.2,1)";
    }
  }

  /* ══ journey view ═════════════════════════════════════════ */

  /* Demo statuses done/next/plan mapped from the app model: authorized|stale
   * are woven; the single current actionable step is the waking sphere. */
  function mapStatuses() {
    const cur = J.ctx.currentNodeId();
    return J.nodes.map((n) =>
      J.ctx.isSettled(n.status) ? "done"
        : n.id === cur && (n.status === "available" || n.status === "in_progress") ? "next"
          : "plan");
  }

  const openable = (j) => J.nodes[j] && J.nodes[j].status !== "planned";

  function defaultFocus() {
    const next = J.status.indexOf("next");
    if (next >= 0) return next;
    const lastDone = J.status.lastIndexOf("done");
    return lastDone >= 0 ? lastDone : 0;
  }

  function build(root) {
    const n = J.nodes.length;
    stopTick();
    if (L.open) inlineAbort(); // a rebuild strands any live inline session
    const paths = [];
    for (let j = 0; j < n; j++) {
      paths.push(`<path data-s="${j}" d="" fill="none" stroke-linecap="round"></path>`);
    }
    const nodes = [];
    for (let j = 0; j < n; j++) {
      nodes.push(`<div class="br-node" data-i="${j}"><div data-pad hidden></div><div class="br-sway"><div data-core></div></div></div>`);
      nodes.push(`<div class="br-label" data-i="${j}"><span data-lab></span></div>`);
    }
    root.innerHTML = `
      <div class="br-frame">
        <div class="br-fade"></div>
        <div class="br-head">
          <div>
            <div class="br-title"></div>
            <div class="br-sub"></div>
          </div>
          <div class="br-head-right">
            <div class="br-count"></div>
            <div class="br-tools"></div>
          </div>
        </div>
        <div class="br-stage">
          <div class="br-strip">
            <svg width="900" height="1760" viewBox="0 0 900 1760" aria-hidden="true">
              <defs>
                <!-- The released strands dissolve inside the Ω: nothing may
                     cross the reading text below it (fade 1860 → 1968). -->
                <linearGradient id="brTailFade" x1="0" y1="1860" x2="0" y2="1968" gradientUnits="userSpaceOnUse">
                  <stop offset="0" stop-color="#fff"></stop>
                  <stop offset="1" stop-color="#fff" stop-opacity="0"></stop>
                </linearGradient>
                <mask id="brTailMask" maskUnits="userSpaceOnUse" x="-600" y="-600" width="2100" height="3600">
                  <rect x="-600" y="-600" width="2100" height="2460" fill="#fff"></rect>
                  <rect x="-600" y="1860" width="2100" height="108" fill="url(#brTailFade)"></rect>
                </mask>
              </defs>
              <g mask="url(#brTailMask)">${paths.join("")}</g></svg>
            <canvas class="br-live" width="${900 * DPR}" height="${1760 * DPR}" style="width:900px;height:1760px"></canvas>
            <div class="br-omega"><div class="br-omega-glow"></div><canvas data-omw width="${420 * DPR}" height="${420 * DPR}" style="width:420px;height:420px"></canvas></div>
            <div class="br-alpha" hidden>
              <div class="br-ao-lead" data-ao="lead"></div>
              <div class="br-ao-body" data-ao="what"></div>
              <div class="br-ao-body" data-ao="seven"></div>
              <div class="br-ao-begin" data-ao="begin"></div>
              <div class="br-ao-pause" data-ao="pause"></div>
            </div>
            <div class="br-omread" hidden>
              <div class="br-om-whisper"></div>
              <div class="br-om-note"></div>
              <div class="br-om-reading"></div>
              <div class="br-om-actions"><span class="br-om-export"></span></div>
              <div class="br-om-rest"></div>
            </div>
            ${nodes.join("")}
            <div class="br-nimbus">
              <div class="br-sway">
                <div class="br-nimbus-glow"></div>
                <div class="br-ping" data-ping></div>
              </div>
            </div>
            <div class="br-plaque">
              <div class="br-sway">
                <div class="br-plaque-title"></div>
                <div class="br-plaque-time"></div>
                <div class="br-plaque-line"></div>
              </div>
            </div>
          </div>
          <div class="br7-canvas">
            <div class="br7-chat"><div class="br7-msgs"></div></div>
            <div class="br7-comp">
              <button class="br7-skip" hidden></button>
              <textarea class="br7-input" rows="1" data-own-mic="1" disabled></textarea>
              <button class="br7-mic" hidden>
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="9" y="3" width="6" height="11" rx="3"></rect><path d="M5 11a7 7 0 0 0 14 0"></path><path d="M12 18v3"></path></svg>
              </button>
            </div>
            <div class="t5-tpanel br7-tpanel" hidden style="pointer-events:auto">
              <div class="t5-tpanel-head">
                <span class="t5-tpanel-kicker"></span>
                <button class="t5-tclose">✕</button>
              </div>
              <div class="t5-tlabel" data-l1></div>
              <div class="t5-twhat"></div>
              <div class="t5-tlabel" data-l2></div>
              <div class="t5-tmono"></div>
              <!-- Reachable in every state a step can be in, including one
                   stranded half-way through its conversation. -->
              <div class="br7-tacts"></div>
            </div>
          </div>
        </div>
        <button class="br7-exit"><span class="br7-exit-arrow">←</span> <span class="br7-exit-label"></span></button>
        <!-- Drawn, not typed: the ◎ glyph's metrics differ per platform font
             (visibly off-centre on Windows' symbol fallback). -->
        <button class="br7-info" title="Transparency" aria-label="Transparency">
          <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <circle cx="8" cy="8" r="6.4" stroke="currentColor" stroke-width="1.2"></circle>
            <circle cx="8" cy="8" r="2.5" fill="currentColor"></circle>
          </svg>
        </button>
      </div>`;
    J.frame = root.firstElementChild;
    J.stage = J.frame.querySelector(".br-stage");
    J.strip = J.frame.querySelector(".br-strip");

    const onPick = (e) => {
      if (J.merge) return; // the weave ceremony owns the field until it settles
      const j = Number(e.currentTarget.dataset.i);
      if (J.sess) {
        // The field is inert during a session; the node itself stays the
        // transparency button (the app's invariant).
        if (j === L.idx) toggleInlineTransparency();
        return;
      }
      if (j === J.focus) {
        // Press the focused node: open it if it's ready, else nudge to explain
        // it's locked. Every openable bead — woven or actionable — talks inline
        // beside its node; woven ones open straight to the authored passage.
        if (openable(j)) { if (!J.merge) inlineOpen(j); }
        else lockFeedback();
      } else setFocus(j); // press any other node → bring its thread to center
    };
    // The waking sphere oscillates every frame, so a real `click` (press+release
    // on the same element) gets dropped when it slides out from under the cursor.
    // Activate on `pointerdown` (one instantaneous hit-test) and swallow the
    // trailing synthetic click for 700ms.
    J.strip.querySelectorAll(".br-node,.br-label").forEach((el) => {
      el.addEventListener("pointerdown", (e) => { J.__pd = Date.now(); onPick(e); });
      el.addEventListener("click", (e) => { if (Date.now() - (J.__pd || 0) < 700) return; onPick(e); });
    });
    J.strip.querySelector('.br-alpha [data-ao="begin"]')?.addEventListener("click", aoBegin);

    let acc = 0;
    J.stage.addEventListener("wheel", (e) => {
      if (J.sess) {
        // Navigation freezes, but the transcript and the transparency panel
        // must stay scrollable (their scrollbars are hidden, not their scroll).
        if (!e.target.closest(".br7-chat,.br7-tpanel")) e.preventDefault();
        return;
      }
      e.preventDefault();
      if (J.omega) {
        // Terminal state: the reading can run taller than the window (long
        // statements, small laptops), so scrolling DOWN pans the camera to
        // the end of it first. Only from the top does up return to the field.
        if (J.omega !== "rest") return;
        const rd = J.strip.querySelector(".br-omread");
        // Bound the pan in LAYOUT coordinates (offsetTop/Height ignore the
        // strip's transform). Measuring the live rect instead lets a burst of
        // wheel events clamp against a position the transition hasn't reached
        // yet — the pan then runs away by thousands of pixels.
        const maxPan = rd
          ? Math.max(0, rd.offsetTop + rd.offsetHeight + 28 - 1330 - J.stage.clientHeight)
          : 0;
        if (e.deltaY > 0) {
          acc = 0;
          if ((J.omPan || 0) < maxPan) {
            J.omPan = Math.min(maxPan, (J.omPan || 0) + e.deltaY);
            omegaLayout(true);
          }
          return;
        }
        if ((J.omPan || 0) > 0) { acc = 0; J.omPan = Math.max(0, J.omPan + e.deltaY); omegaLayout(true); return; }
        acc += e.deltaY;
        if (acc < -34) { acc = 0; omegaExit(); }
        return;
      }
      if (J.merge) return; // no scrolling away mid-weave
      acc += e.deltaY;
      if (acc > 34) {
        acc = 0;
        // One more notch below the last woven bead re-enters the Ω rest.
        if (J.focus === J.nodes.length - 1 && J.omDone && J.status[J.focus] === "done") omegaEnter();
        else setFocus(J.focus + 1);
      } else if (acc < -34) { acc = 0; setFocus(J.focus - 1); }
    }, { passive: false });

    // Clicking the field is NOT an exit any more. It was the top cause of
    // accidental leave-and-reopen churn — a hand resting wrong ended an
    // interview. Two exits remain, both deliberate: Esc and ← Journey.
    // A field click keeps exactly one job: folding an open transparency
    // panel away (clicks on the panel or its button stay the panel's own).
    J.stage.addEventListener("click", (e) => {
      if (!J.sess || L.closing) return;
      if (!e.target || !e.target.isConnected) return;
      // The trailing click of a node press: the pointerdown just TOGGLED the
      // panel, and this click arrives ~instantly after — folding here makes
      // one press on the sphere read as two. Same window the node handlers
      // use, plus the node itself: the sphere sways, so the trailing click
      // can land beside the pad it pressed.
      if (Date.now() - (J.__pd || 0) < 700) return;
      if (e.target.closest(".br7-tpanel,.br7-info,.br-node")) return;
      const tp = q7(".br7-tpanel");
      if (tp && !tp.hidden) tp.hidden = true;
    });

    J.stage.addEventListener("mousemove", (e) => {
      const r = J.stage.getBoundingClientRect();
      J.mx = e.clientX - r.left;
      J.my = e.clientY - r.top;
      orbHover();
    });
    J.stage.addEventListener("mouseleave", () => { J.mx = undefined; orbHover(); });
    // The reading's stepper: tap a circling dot to bring its card back.
    // On the recollections' base orbit, a tapped dot reopens that story's
    // own chat page (the segments are spatially insulated).
    J.stage.addEventListener("click", () => {
      const rd = L.orb?.read;
      if (rd && rd.hover >= 0) return orbReadReopen(rd.hover);
      const o = L.orb;
      if (o && !o.rev && !o.read && o.hover && L.node?.id === "early_recollections" && L.segs?.[o.hover]) {
        erSegView(o.hover);
      }
    });

    // Inline session shell wiring.
    const inp = q7(".br7-input");
    inp.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); inlineSend(); }
    });
    inp.addEventListener("input", () => {
      autosize(inp);
      L.draft = inp.value; // persist the in-progress draft across re-renders
      saveDraft(inp.value); // …and across leaving the session entirely
    });
    // Fonts change metrics: re-run sizing once the faces are truly loaded,
    // so a dictated draft is never measured against the fallback font.
    document.fonts?.ready?.then?.(() => autosize());
    q7(".br7-mic").addEventListener("click", () => {
      if (!L.open) return;
      const v = L.ctx.voice;
      if (!v?.enabled?.()) return;
      if (v.active()) v.stop();
      else v.start(inp);
    });
    q7(".br7-skip").addEventListener("click", () => {
      // The affordance sends the literal /skip command; the engine decides
      // whether the whole step closes gracefully or just this topic ends.
      if (!L.open || L.closing) return;
      if (!L.ctx.wsSend({ type: "answer", text: "/skip" })) return inlineConnLost();
      inlineCompose(false);
      inlineMsg("user", L.ctx.t("braid_skip_step"));
    });
    q7(".t5-tclose").addEventListener("click", () => { q7(".br7-tpanel").hidden = true; });
    J.frame.querySelector(".br7-info").addEventListener("click", toggleInlineTransparency);
    J.frame.querySelector(".br7-exit").addEventListener("click", () => {
      if (!L.open || L.closing) return;
      L.ctx.closeWs();
      inlineClose();
      L.ctx.reload();
    });
  }

  function updateHeader() {
    const { t, journey, mode, profile, profiles, profileName, exportPdf, actions } = J.ctx;
    J.frame.querySelector(".br-title").textContent = t("journey_title");
    J.frame.querySelector(".br-sub").textContent = t("braid_journey_sub");
    const done = J.status.filter((s) => s === "done").length;
    const count = J.frame.querySelector(".br-count");
    count.innerHTML = "";
    // The stage you're in leads — "Interview · 2 of 5" answers how much of
    // THIS is left, so fifteen nodes never read as fifteen interviews. The
    // overall count stays underneath, muted, and never lies.
    const nextIdx = J.status.indexOf("next");
    const curSector = nextIdx >= 0 ? J.nodes[nextIdx].sector : J.nodes[J.nodes.length - 1].sector;
    const inSector = J.nodes.map((n, j) => [n, j]).filter(([n]) => n.sector === curSector);
    const doneIn = inSector.filter(([, j]) => J.status[j] === "done").length;
    const sec = journey.sectors.find((s) => s.n === curSector);
    const phaseName = (J.ctx.phaseLabel(sec) || sec.label).split("·").pop().trim();
    const phase = document.createElement("div");
    phase.className = "br-count-phase";
    phase.textContent = t("braid_stage_of", phaseName, doneIn, inSector.length);
    const total = document.createElement("div");
    total.className = "br-count-total";
    total.textContent = t("braid_woven_of", done, J.nodes.length);
    count.append(phase, total);

    const tools = J.frame.querySelector(".br-tools");
    tools.innerHTML = "";
    const pill = (label, cls, fn) => {
      const b = document.createElement("button");
      b.className = `br-pill${cls ? " " + cls : ""}`;
      b.textContent = label;
      b.addEventListener("click", fn);
      tools.appendChild(b);
      return b;
    };
    if (journey.authorized > 0) {
      const b = pill(t("btn_export"), "", exportPdf);
      b.title = t("btn_export_title");
    }
    if (profile !== "default") {
      const chip = document.createElement("span");
      chip.className = "br-chip";
      chip.textContent = profileName(profiles.find((p) => p.id === profile) ?? { id: profile });
      tools.appendChild(chip);
    }
    pill(mode === "client" ? t("mode_practitioner") : t("mode_client"), "", actions.toggleMode);
    pill(J.ctx.theme === "light" ? t("theme_dark") : t("theme_light"), "", actions.toggleTheme);
    pill(J.ctx.lang === "en" ? "RU" : "EN", "", actions.toggleLang);
    const hasProgress = J.nodes.some((x) => J.ctx.isSettled(x.status) || x.status === "in_progress");
    if (hasProgress) {
      const rb = pill(t("btn_reset"), "quiet", async () => {
        if (!rb.classList.contains("armed")) {
          rb.classList.add("armed");
          const who = profileName(profiles.find((p) => p.id === profile) ?? { id: profile });
          rb.textContent = t("reset_confirm", who);
          clearTimeout(J.resetTimer);
          J.resetTimer = setTimeout(() => {
            if (rb.isConnected) { rb.classList.remove("armed"); rb.textContent = t("btn_reset"); }
          }, 5000);
          return;
        }
        rb.disabled = true;
        await J.ctx.reset();
      });
    }
  }

  function updateTexts() {
    const { t, esc } = J.ctx;
    // α copy in the current language (the layer lives across re-renders).
    const alpha = J.strip.querySelector(".br-alpha");
    if (alpha) {
      alpha.querySelectorAll("[data-ao]").forEach((el) => {
        el.textContent = t(`braid_${J.ovKind}_${el.dataset.ao}`);
        el.hidden = !el.textContent; // α has no pause line; Σ does
      });
    }
    J.strip.querySelectorAll(".br-label").forEach((el) => {
      const j = Number(el.dataset.i);
      const node = J.nodes[j];
      const nm = J.ctx.nodeTitle(node);
      // Only DERIVED steps explain themselves while they wait — they compose
      // from what's already woven, so the wait is the point. The interview
      // steps say nothing: they hang on the goal alone, never on each other,
      // and naming the step above them claimed an order that doesn't exist.
      const span = el.firstElementChild;
      if (node.status === "planned" && node.kind === "derived") {
        span.innerHTML = `<div>${esc(nm)}</div><div class="br-label-sub">${esc(t("derived_sub"))}</div>`;
      } else if (span.textContent !== nm || span.querySelector(".br-label-sub")) {
        span.textContent = nm;
      }
    });
    const inp = q7(".br7-input");
    if (inp && !L.open) inp.placeholder = t("placeholder");
    const info = J.frame.querySelector(".br7-info");
    if (info) info.title = t("transparency");
    const exitLabel = J.frame.querySelector(".br7-exit-label");
    if (exitLabel) exitLabel.textContent = `${t("exit").replace(/^[←\s]+/, "")} ${t("exit_saved")}`;
    const tp = q7(".br7-tpanel");
    if (tp) {
      tp.querySelector(".t5-tpanel-kicker").textContent = `◎ ${t("transparency")}`;
      tp.querySelector("[data-l1]").textContent = t("t_what");
      tp.querySelector("[data-l2]").textContent = t("t_compiled");
    }
  }

  const timing = () => Date.now() < J.slowUntil
    ? { dur: "1.7s", ease: "cubic-bezier(.3,.7,.15,1)", op: "1.3s" }
    : { dur: "1.05s", ease: "cubic-bezier(.32,.72,.16,1)", op: ".7s" };

  /* The two stations a node's name can occupy, both measured from the node's
   * own centre. Active: risen and full size, clear of the sphere. Inactive:
   * small and tucked against its side. Scaling happens about the node-facing
   * edge, so the two states are one continuous physical move — the name is
   * drawn out of the node, or pulled back into it. */
  function nameStation(active, right, r = 13) {
    const scale = active ? 1.92 : 1;      // 13.5px → ~26px
    const clear = (active ? r * 1.6 : r) + (active ? 18 : 11); // past the sphere
    return {
      scale,
      origin: right ? "0% 50%" : "100% 50%",
      align: right ? "left" : "right",
      dx: right ? clear : -(300 + clear),
      dy: active ? -52 : -8,
    };
  }

  /* The DRAWN radius of a node's sphere, which is what its name must clear.
   * A weave flips the status to done at the very start, but the bead keeps its
   * waking material for the whole travel and only shrinks at the solidify —
   * so reading the status alone pulled the name in against a sphere that was
   * still large, a second and a half early. */
  const nodeR = (j) => {
    const m = J.merge;
    if (m && m.j === j && m.phase === "travel") return 25;
    return J.status[j] === "next" ? 25 : J.status[j] === "done" ? 13 : 9;
  };

  function labelPlace(j, anchor) {
    const ny = nodeYf(j);
    const nx = withGrav(baseX(j, ny), ny, anchor);
    // ~14px gap from node center; flip to the in-frame side; clamp inside the
    // 900-wide field so no name leaves the frame.
    const LW = 180, FW = 900;
    // The name prefers the LEFT of its sphere, reading right-aligned into it
    // (the field's original hand). It only takes the right shoulder when the
    // frame's edge would cut it off — half the field was too eager a rule,
    // and pushed near-centre nodes like the goal onto their crowded side.
    let right = nx < 366;
    let lx = right ? nx + 14 : nx - 194;
    if (!right && lx < 12) { right = true; lx = nx + 14; }
    else if (right && lx + LW > FW - 12) { right = false; lx = nx - 194; }
    lx = Math.max(12, Math.min(FW - 12 - LW, lx));
    let squeezed = false;
    // A neighbour whose name would crowd the focused step's title steps aside
    // and fades. A WOVEN neighbour is exempt: it keeps its place on the braid
    // now, so it sits at its natural spacing, and its short quiet name has
    // nothing to duck — ducking it only made a just-woven step look erased.
    if (Math.abs(j - J.focus) === 1 && J.status[j] !== "done" &&
      ((ny + 8 > anchor.py - 88 && ny - 10 < anchor.py - 50) ||
        (ny + 8 > anchor.py + 52 && ny - 10 < anchor.py + 120))) {
      right = nx >= anchor.nx;
      lx = right ? Math.max(nx + 26, anchor.nx + 230) : Math.min(nx - 206, anchor.nx - 410);
      lx = Math.max(8, Math.min(712, lx));
      squeezed = lx + 180 > anchor.nx - 235 && lx < anchor.nx + 235;
    }
    return { x: lx, y: ny - 10, right, opacity: j === J.focus ? "0" : squeezed ? ".15" : "1" };
  }

  function layout(instant = false) {
    if (!J.stage || !J.stage.isConnected) return;
    // The Ω owns the camera and thread styling while it lives; resyncs and
    // stray layout calls must not pull the field back up mid-ceremony.
    if (J.omega) { omegaLayout(); return; }
    const tm = instant ? { dur: "0s", ease: "linear", op: "0s" } : timing();
    const anchor = anchorFor(J.focus);
    const n = J.nodes.length;
    // The phase the journey is in right now; everything in LATER phases
    // recedes further into the paper (extra dim on nodes and labels).
    const nextIdx = J.status.indexOf("next");
    const curSector = nextIdx >= 0 ? J.nodes[nextIdx].sector : Infinity;

    J.vp = Math.min(1, J.status.filter((s) => s === "done").length / 13);
    J.stage.style.setProperty("--vacc", `color-mix(in srgb, var(--acc) ${Math.round(8 + 92 * J.vp)}%, var(--t4mut))`);

    // Canvas paint kit, resolved once per layout (theme/pigment changes all
    // funnel through here) — the tick must never query styles per frame.
    J.paint = {
      back: livePaintColor("var(--t4wireB)"),
      front: livePaintColor("color-mix(in srgb, var(--vacc, var(--acc)) 80%, var(--t4wireF))"),
      dot: livePaintColor("var(--vacc, var(--acc))"),
      acc: livePaintColor("var(--acc)"),
      cnt: livePaintColor("var(--t4cnt)"),
      note: livePaintColor("var(--t4note)"),
      lab2: livePaintColor("var(--t4lab2)"),
      ts3: livePaintColor("var(--t4ts3)"),
      ink2: livePaintColor("var(--t4ink2)"),
      lab3: livePaintColor("var(--t4lab3)"),
      body: livePaintColor("var(--t4body)"),
      ts1: livePaintColor("var(--t4ts1)"),
      ts2: livePaintColor("var(--t4ts2)"),
    };
    if (nextIdx >= 0) {
      const st = threadStyle("next", nextIdx === J.focus);
      J.paint.thread = { c: livePaintColor(st.stroke), width: st.width, opacity: st.opacity };
    }

    J.strip.style.transition = `transform ${tm.dur} ${tm.ease}`;
    J.strip.style.transform = `translate(${(J.sess ? J.sx : 0).toFixed(0)}px, ${stripY().toFixed(0)}px)`;

    let focusPos = null;
    for (let j = 0; j < n; j++) {
      const p = J.strip.querySelector(`[data-s="${j}"]`);
      if (p) {
        p.style.transition = `d ${tm.dur} ${tm.ease}, opacity ${tm.op} ease`;
        setD(p, threadD(j, anchor));
        const st = threadStyle(J.status[j], j === J.focus);
        p.setAttribute("stroke", st.stroke);
        p.setAttribute("stroke-width", st.width);
        // α: planned threads lift to .16 while the overture lives — the
        // field shows all fifteen strays instead of near-invisible ones.
        // Woven threads keep their own weight: under Σ the braid is what the
        // copy is congratulating, so it must not dim to make room.
        // The waking thread is the live canvas's alone — its svg twin hides.
        p.style.opacity = J.status[j] === "next" ? "0"
          : J.ov && J.status[j] !== "done" ? ".16" : st.opacity;
      }
      const nd = J.strip.querySelector(`.br-node[data-i="${j}"]`);
      if (nd) {
        const ny = nodeYf(j);
        const nx = withGrav(baseX(j, ny), ny, anchor);
        nd.style.transition = `transform ${tm.dur} ${tm.ease}, opacity .45s ease`;
        nd.style.transform = `translate(${nx.toFixed(1)}px, ${ny.toFixed(1)}px)${j === J.focus ? " scale(1.6)" : ""}`;
        nd.classList.toggle("br-future", J.nodes[j].sector > curSector);
        renderCore(nd.querySelector("[data-core]"), J.status[j], j);
        const pad = nd.querySelector("[data-pad]");
        if (pad) pad.hidden = j !== nextIdx;
        if (j === J.focus) focusPos = { x: nx, y: ny };
      }
      const l = J.strip.querySelector(`.br-label[data-i="${j}"]`);
      if (l) {
        const lp = labelPlace(j, anchor);
        const span = l.firstElementChild;
        const st = J.status[j];
        const active = j === J.focus;
        // The frame the canvas hands this name back to the DOM, it must be
        // there ALREADY — fading in over a third of a second is what made the
        // name vanish and reappear at the far end of a weave.
        // Ownership of this name changes in BOTH directions: the canvas takes
        // it when the step wakes, and gives it back when the step is woven.
        // Whichever way it goes, the outgoing copy must leave in the same
        // frame the incoming one arrives — a fade means both are on screen
        // at once, in two different places, and the name reads as doubled.
        const handoff = (J.wasWake === j) !== (st === "next");
        // The box rides the node; the name moves only relative to it.
        const lny = nodeYf(j);
        // The box always rides its own node, on the node's own clock — that is
        // what keeps a name attached while a ceremony carries the bead.
        const lx = withGrav(baseX(j, lny), lny, anchor);
        l.style.transition = instant ? "none" : `transform ${tm.dur} ${tm.ease}`;
        l.style.transform = `translate(${lx.toFixed(1)}px, ${lny.toFixed(1)}px)`;
        // In session the chat owns the right of the field, so the name
        // takes the other side of its sphere rather than colliding with it.
        const ns = nameStation(active, J.sess ? false : lp.right, nodeR(j));
        const station = `translate(${ns.dx}px, ${ns.dy}px) scale(${ns.scale})`;
        // Future phases recede: their labels dim further — the field's stage
        // structure is carried by depth, not by signposts. During the overture
        // every label steps back so the copy can speak. A waking step shows
        // nothing here at all: the canvas is holding its name.
        const op = st === "next" ? "0" : ((active ? 1 : lp.opacity)
          * (J.nodes[j].sector > curSector ? 0.45 : 1)
          * (J.ov && !J.ovWake ? 0.3 : 1)).toFixed(2);
        span.style.transformOrigin = ns.origin;
        span.style.textAlign = ns.align;
        span.style.color = active ? "var(--t4ink2)"
          : st === "done" ? "var(--t4lab1)" : st === "next" ? "var(--t4lab2)" : "var(--t4lab3)";
        if (handoff) {
          // Ownership changes in ONE frame: no fade beside the copy that has
          // already arrived, and the name is taken back exactly where the
          // canvas was holding it — the sway offset rides the SPAN, so
          // absorbing it never fights the node's own travel underneath.
          span.style.transition = "none";
          // Start from the station the CANVAS was holding, not the new one:
          // a woken bead is drawn at radius 25 and a woven one at 13, so the
          // name's clearance drops ~19px at the weave. Pre-positioning at the
          // new station spent that gap in a single frame — the name appeared
          // to snap toward the node. Start where it was, and let it close.
          const held = st !== "next" ? nameStation(active, J.sess ? false : lp.right, 25) : ns;
          span.style.transform = st !== "next"
            ? `translate(${(held.dx + (J.lastAmp || 0)).toFixed(1)}px, ${held.dy}px) scale(${held.scale})`
            : station;
          span.style.opacity = op;
          void span.offsetWidth;
        }
        span.style.transition = instant ? "none" : "";
        span.style.transform = station;
        span.style.opacity = op;
        if (handoff) { void span.offsetWidth; span.style.transition = ""; } // commit, then let motion resume
      }
    }

    const focused = J.nodes[J.focus];
    const fst = J.status[J.focus];
    const plaque = J.strip.querySelector(".br-plaque");
    const nimbus = J.strip.querySelector(".br-nimbus");
    const titleEl = plaque.querySelector(".br-plaque-title");
    titleEl.textContent = J.ctx.nodeTitle(focused);
    // The name belongs to its node now — the label rises into place for a DOM
    // node, the canvas paints it for the waking one. This third copy lived on
    // the plaque, which travels between nodes: it was the ghost that appeared
    // to carry a name from one sphere to another. It never shows again.
    titleEl.style.display = "none";
    // Far-left locked nodes (strings splay left) would run the title off-frame:
    // flip it to the node's right. Caption stays right in both cases.
    const flip = !J.sess && anchor.nx < 372;
    titleEl.style.right = "auto";
    titleEl.style.left = flip ? "20px" : "-356px";
    titleEl.style.textAlign = flip ? "left" : "right";
    // The time sits on the sphere's upper shoulder, opposite the caption —
    // and swaps shoulders with the title when the title flips.
    const timeEl = plaque.querySelector(".br-plaque-time");
    timeEl.style.left = flip ? "-234px" : "34px";
    timeEl.style.textAlign = flip ? "right" : "left";
    plaque.querySelector(".br-plaque-time").textContent =
      !J.merge && fst !== "done" && focused.minutes
        ? J.ctx.t("braid_minutes", focused.minutes) : "";
    plaque.querySelector(".br-plaque-line").textContent =
      J.merge && J.merge.j === J.focus && J.merge.phase === "solid"
        ? J.ctx.t("braid_woven_in")
        // "Locked" must reflect SERVER truth: a step that is available but
        // simply not the current one still opens — never call it locked.
        // And only a DERIVED step is ever described as waiting: an interview
        // step keeps its own invitation, whatever order it is met in.
        : (focused.status === "planned" && focused.kind === "derived" && J.focus > 0)
          ? J.ctx.t("locked_unlocks_after", J.ctx.nodeTitle(J.nodes[J.focus - 1]))
          : J.ctx.nodeDesc(focused);
    // Plaque and nimbus ride the camera via inline transform. A WAKING focus
    // hands the whole plaque (name, time, caption) to the canvas, which rides
    // the sway with the old soft-follow — the DOM twin sleeps meanwhile.
    // Nothing crosses the field: the caption and the glow belong to whichever
    // node holds the focus, so they cut to it and fade there. Transitioning
    // the transform made them fly between spheres — the same ghost the title
    // was making, one element down.
    // Same hand-off rule for the caption: when the canvas takes the focused
    // node's words (or hands them back), the plaque must not linger through a
    // fade beside the copy that has already arrived.
    const capCanvas = fst === "next";
    const capHandoff = J.wasCapCanvas !== capCanvas;
    J.wasCapCanvas = capCanvas;
    // Travelling BETWEEN nodes was the ghost; travelling WITH its own node is
    // what keeps the caption attached while a weave carries the node across.
    const focusMoved = J.prevFocus !== J.focus;
    J.prevFocus = J.focus;
    const ride = focusMoved ? "" : `transform ${tm.dur} ${tm.ease}, `;
    if (capHandoff && focusPos) {
      // Land on the node where it stands RIGHT NOW, not where it is headed:
      // jumping to the destination left the caption waiting there while the
      // weave was still carrying the bead across.
      const fnd = J.strip.querySelector(`.br-node[data-i="${J.focus}"]`);
      const cm = fnd && new DOMMatrixReadOnly(getComputedStyle(fnd).transform);
      if (cm) {
        const here = `translate(${cm.m41.toFixed(1)}px, ${cm.m42.toFixed(1)}px)`;
        plaque.style.transition = "none";
        nimbus.style.transition = "none";
        plaque.style.transform = here;
        nimbus.style.transform = here;
        void plaque.offsetWidth;
      }
    }
    // opacity 0s at a hand-off (no fade beside the copy that already arrived),
    // but the transform still rides the node it belongs to.
    plaque.style.transition = `${ride}opacity ${capHandoff ? "0s" : ".5s ease"}`;
    nimbus.style.transition = `${ride}opacity ${capHandoff ? "0s" : ".5s ease"}`;
    // The caption belongs to its node, so it hangs off the node's REAL
    // position — anchor.nx is the raw pre-gravity value and sits ~40px away,
    // which is exactly how far the caption jumped when the canvas (which
    // draws node-relative) handed it back at a weave.
    const tx = `translate(${(focusPos ? focusPos.x : anchor.nx).toFixed(1)}px, ${(focusPos ? focusPos.y : anchor.py).toFixed(1)}px)`;
    plaque.style.transform = tx;
    nimbus.style.transform = tx;
    // The waking node's words are canvas-painted in BOTH states (it sways, and
    // no transition may run beside a cursor) — so the state is kept whether or
    // not it holds the focus, and the painter interpolates between the two.
    J.wasWake = nextIdx;
    if (nextIdx >= 0) {
      const wn = J.nodes[nextIdx];
      const wake = nextIdx === J.focus;
      J.wake = {
        j: nextIdx,
        title: J.ctx.nodeTitle(wn),
        time: wake && !J.sess ? timeEl.textContent : "",
        line: wake && !J.sess ? plaque.querySelector(".br-plaque-line").textContent : "",
        flip: J.sess ? false : labelPlace(nextIdx, anchor).right,
      };
    } else J.wake = null;
    // A waking focus draws its whole aura (glow, ping, sway) on the canvas —
    // the DOM nimbus serves only the settled (done) state, where it is still.
    nimbus.style.opacity = fst === "next" ? "0" : fst === "done" ? ".4" : "0";
    // A node that just became the waking one grows out of its planned ghost
    // on the canvas (0.36 → 1 over .8s), mirroring the old DOM box transition.
    if (J.prevNext !== nextIdx) {
      J.prevNext = nextIdx;
      J.wakeT = performance.now();
    }
    // α: the plaque and the canvas aura (glow/ping) are withheld while the
    // overture speaks; the wake blooms them in on the 1.9s canvas ramp
    // (J.glowT). The dip-and-return must not run in either state — it would
    // clobber the withhold and cut the bloom short.
    if (fst === "next") {
      // Canvas-ridden plaque: the DOM twin sleeps whenever the focus wakes;
      // the α gates apply inside the draw, but ovPend must still arm them.
      plaque.style.opacity = "0";
      if (J.ovPend) { J.ovPend = false; J.glowT = performance.now(); }
    } else if (ovHold()) {
      plaque.style.opacity = "0";
    } else if (J.ovPend) {
      J.ovPend = false;
      J.glowT = performance.now();
      plaque.style.transition = "opacity 1.9s cubic-bezier(.3,.7,.15,1)";
      plaque.style.opacity = "1";
    } else if (!instant) {
      // Caption dip-and-return on every relayout. The callback re-checks the
      // world at fire time: a ceremony's advance can re-layout (waking focus,
      // canvas-ridden plaque) between the dip and this frame — restoring "1"
      // blindly painted the DOM plaque on top of its canvas twin.
      plaque.style.opacity = "0";
      requestAnimationFrame(() => {
        if (!ovHold() && J.status[J.focus] !== "next") plaque.style.opacity = "1";
      });
    } else plaque.style.opacity = "1";
  }

  /* All focus changes route through here: cancels a running ceremony dwell
   * and promotes the pending step immediately. */
  function setFocus(i) {
    clearTimeout(J.timers.phase);
    clearTimeout(J.timers.advance);
    // Cutting a ceremony short (wheel, click) still owes the server sync the
    // advance timer would have scheduled.
    const ceremonial = J.merge !== null || J.pendingNext != null;
    J.merge = null;
    const p = J.pendingNext;
    if (p != null) {
      J.pendingNext = null;
      if (p < J.nodes.length && J.status[p] === "plan") J.status[p] = "next";
    }
    J.focus = Math.max(0, Math.min(J.nodes.length - 1, i));
    layout();
    if (ceremonial) {
      clearTimeout(J.timers.reload);
      J.timers.reload = setTimeout(() => J.ctx.reload(), 1300);
    }
  }

  /* A press on a focused-but-locked node explains itself: the caption flickers
   * and the sphere gives a small shake, instead of a silent no-op. */
  function lockFeedback() {
    const line = J.strip?.querySelector(".br-plaque-line");
    line?.animate?.([{ opacity: 1 }, { opacity: .35 }, { opacity: 1 }], { duration: 460, easing: "ease" });
    const core = J.strip?.querySelector(`.br-node[data-i="${J.focus}"] [data-core]`);
    core?.animate?.([
      { transform: "translateX(0)" }, { transform: "translateX(-4px)" },
      { transform: "translateX(4px)" }, { transform: "translateX(-2px)" }, { transform: "translateX(0)" },
    ], { duration: 380, easing: "ease" });
  }

  /* ── rAF loop: oscillation, spin, hover, nimbus/ping ────── */

  function startTick() {
    if (J.raf) return;
    const loop = (ts) => {
      J.loop = loop;
      J.raf = requestAnimationFrame(loop);
      const stage = J.stage, strip = J.strip;
      if (!stage || !stage.isConnected) { stopTick(); return; }
      if (S.open) return; // the page-style review overlay owns the screen
      // IDLE FRAMES ARE PAINT-ONLY. Any per-frame style/DOM write — and any
      // CSS animation moving near the pointer — feeds the macOS
      // AppKit↔Chromium cursor race: a stationary pointer flips to the arrow
      // whenever hover is re-evaluated under it. All idle motion (sway, spin,
      // glow, ping) is canvas paint; this loop must never touch the DOM.
      const ow = strip.querySelector("[data-omw]");
      if (ow && ow.getContext) {
        // Spin the Ω only while it can be seen — below the fold it holds.
        // Its sway is drawn here too: the rest-state export link sits beside
        // it, and CSS animations near a parked cursor re-arm the race.
        const or = ow.getBoundingClientRect();
        if (or.bottom > 0 && or.top < innerHeight) {
          J.omSpin = (J.omSpin || 0.6) + 0.002;
          const swx = -9 * Math.cos(ts * 2 * Math.PI / 6500);
          const g = ow.__g || (ow.__g = ow.getContext("2d"));
          g.setTransform(1, 0, 0, 1, 0, 0);
          g.clearRect(0, 0, ow.width, ow.height);
          g.setTransform(2 * DPR, 0, 0, 2 * DPR, ow.width / 2 + swx * DPR, ow.height / 2);
          sphereDraw(g, 100, J.omSpin, 0.35, J.paint || {}, 2);
        }
      }
      const j = J.status.indexOf("next");
      const anchor = anchorFor(J.focus);
      const live = strip.querySelector(".br-live");
      const lg = live && (live.__g || (live.__g = live.getContext("2d")));
      const orbOn = J.sess && L.open && !!L.orb;
      if (lg) {
        lg.setTransform(DPR, 0, 0, DPR, 0, 0);
        if (live.__drawn || j >= 0 || J.sat || orbOn) lg.clearRect(0, 0, 900, 1760);
        live.__drawn = j >= 0 || !!J.sat || orbOn;
      }
      // A session on a node that is NOT the waking one still orbits: the
      // satellite system draws around its static center (the DOM sphere
      // beneath, no sway — the block's follow eases home to zero).
      if (orbOn && L.idx !== j && lg) {
        const ony = nodeYf(L.idx);
        const onx = withGrav(baseX(L.idx, ony), ony, anchor);
        orbStep(ts, 0);
        orbDrawBack(lg, ts, onx, ony);
        orbDrawFront(lg, ts, onx, ony);
      }
      if (j < 0) {
        drawWait(lg, ts, anchor.nx, anchor.py);
        return;
      }
      const ny = nodeYf(j);
      const nx0 = withGrav(baseX(j, ny), ny, anchor);
      const dir = Math.sign(braidX(j, ny) - nx0) || 1;
      // The sway eases in from nothing as a step wakes: the DOM held this
      // name at rest, and the canvas picking it up mid-swing threw it
      // sideways by up to the full amplitude in a single frame.
      const swayIn = Math.min(1, Math.max(0, (ts - (J.wakeT || 0)) / 700));
      const amp = 26 * (0.5 - 0.5 * Math.cos(ts * 2 * Math.PI / 6500)) * dir * swayIn;
      J.lastAmp = amp; // the DOM settles from here when it takes the name back
      const pts = sampleYs(ny).map((y) => {
        const bell = Math.exp(-Math.pow((y - ny) / 170, 2));
        return [withGrav(baseX(j, y), y, anchor) + amp * bell, y];
      });
      // [data-sess] recession twin, per draw: the session's OWN thread and
      // sphere stay full (its node is the [data-cur] peer); only a background
      // waking ensemble recedes with the rest of the field.
      const isCur = J.sess && L.open && L.idx === j;
      const dim = J.sess && !isCur ? 0.055 : 1;
      if (lg) {
        const th = (J.paint && J.paint.thread) || { c: null, width: 1.4, opacity: 1 };
        lg.globalAlpha = (+th.opacity || 1) * dim;
        lg.lineWidth = +th.width || 1.4;
        lg.lineCap = "round";
        lg.strokeStyle = pcss(th.c);
        lg.stroke(new Path2D(quadPath(pts)));
        lg.globalAlpha = 1;
      }
      const dt = Math.min(64, J.lastTs ? ts - J.lastTs : 16);
      J.lastTs = ts;
      // Mouse is stage-space; threads are strip-space (900 wide, centered).
      const offX = (stage.clientWidth - 900) / 2;
      const sy = stripY();
      const hov = J.mx !== undefined
        && Math.abs(J.mx - offX - (J.sess ? J.sx : 0) - (nx0 + amp)) < 140
        && (J.my - (ny + sy)) > -105 && (J.my - (ny + sy)) < 140;
      J.hovOn = hov; // canvas state only — hover writes nothing to the DOM
      J.hovK += ((hov ? 1.09 : 1) - J.hovK) * 0.15;
      J.spin += dt * (hov ? 0.0016 : 0.00042) * (J.sess && L.orb ? L.orb.spinMul : 1);
      if (lg && !(J.merge && J.merge.j === j)) {
        // The waking ensemble — growth, pulse, glow, ping, wire — painted at
        // the live position. The DOM carries none of it (cursor-war rule).
        const paint = J.paint || {};
        const clamp01 = (v) => Math.max(0, Math.min(1, v));
        const ge = 1 - Math.pow(1 - clamp01((ts - (J.wakeT || 0)) / 800), 3);
        const pk = J.pulseT ? 1 + 0.18 * Math.sin(Math.PI * clamp01((ts - J.pulseT) / 700)) : 1;
        const sc = (j === J.focus ? 1.6 : 1) * J.hovK * pk * (0.36 + 0.64 * ge);
        const cx0 = nx0 + amp;
        const light = document.documentElement.dataset.theme === "light";
        lg.filter = hov ? (light ? "brightness(.68) saturate(1.25)" : "brightness(1.4)") : "none";
        lg.globalAlpha = dim;
        if (!ovHold()) { // α/Σ withhold: the bare sphere, no aura
          const bloom = (J.glowT ? clamp01((ts - J.glowT) / 1900) : 1)
            * (0.6 + 0.4 * (0.5 - 0.5 * Math.cos(ts * 2 * Math.PI / 6500))); // breatheGlow twin
          const aura = lg.createRadialGradient(cx0, ny, 0, cx0, ny, 100);
          aura.addColorStop(0, pcss(paint.dot, 0.4 * bloom));
          aura.addColorStop(0.42, pcss(paint.dot, 0.15 * bloom));
          aura.addColorStop(0.78, pcss(paint.dot, 0));
          lg.fillStyle = aura;
          lg.beginPath(); lg.arc(cx0, ny, 100, 0, 7); lg.fill();
          const halo = lg.createRadialGradient(cx0, ny, 0, cx0, ny, 19.5 * sc);
          halo.addColorStop(0, pcss(paint.acc, 0.6 * bloom));
          halo.addColorStop(0.44, pcss(paint.acc, 0.24 * bloom));
          halo.addColorStop(0.7, pcss(paint.acc, 0));
          lg.fillStyle = halo;
          lg.beginPath(); lg.arc(cx0, ny, 19.5 * sc, 0, 7); lg.fill();
          // Sonar ping phase-locked to the sway peak (+half period).
          // The ping sits out sessions entirely ([data-sess] [data-ping] twin).
          const ph = ((ts % 6500) / 6500 + 0.5) % 1;
          const op = (ph < 0.09 ? (ph / 0.09) * 0.75 : Math.max(0, 0.75 * (1 - (ph - 0.09) / 0.6))) * bloom;
          if (!J.sess && op > 0.01) {
            lg.globalAlpha = op * 0.8 * dim;
            lg.strokeStyle = pcss(paint.dot);
            lg.lineWidth = 1;
            lg.beginPath(); lg.arc(cx0, ny, 46 * (0.42 + 0.95 * ph), 0, 7); lg.stroke();
            lg.globalAlpha = dim;
          }
        }
        // satellites ride between the aura and the sphere: state advances
        // here (once per frame), the back arc draws under the wireframe.
        if (isCur && L.orb) { orbStep(ts, amp); orbDrawBack(lg, ts, cx0, ny); }
        // the node steps back while the review cards are out — full ink
        // returns as they fold to dots (handoff 5)
        if (isCur && L.orb?.rev) lg.globalAlpha = dim * orbRevSphereA();
        lg.save();
        lg.translate(cx0, ny);
        lg.scale(sc, sc);
        sphereDraw(lg, 22, J.spin, 0.35, paint, sc);
        lg.restore();
        lg.filter = "none";
        lg.globalAlpha = 1;
      }
      // The waking node's name rides its oscillation (the DOM box beneath is
      // the click target, held invisible by layout). It stays a step quieter
      // than the focused node's title, and ducks when the two would collide.
      // One name, two stations: eased here because canvas has no transitions.
      J.nameP += ((j === J.focus ? 1 : 0) - J.nameP) * 0.12;
      // Rings wrap the WAITING node: when the waking sphere is the focus they
      // ride its live swayed center; otherwise they hold on the focused node's
      // RENDERED position (withGrav — anchorFor's raw base misses by the
      // gravity offset, which is where off-center rings came from).
      // The waking node's words ride its sway in either state.
      drawWake(lg, ts, nx0 + amp, ny, dim * (isCur ? orbRevNameA() : 1));
      if (j === J.focus) {
        drawWait(lg, ts, nx0 + amp, ny);
      } else {
        const fny = nodeYf(J.focus);
        drawWait(lg, ts, withGrav(baseX(J.focus, fny), fny, anchor), fny);
      }
      // satellite front arc, names, leader, condense dot — over the rings
      if (isCur && L.orb && lg) orbDrawFront(lg, ts, nx0 + amp, ny);
    };
    J.loop = loop;
    J.raf = requestAnimationFrame(loop);
  }

  function stopTick() {
    if (J.raf) cancelAnimationFrame(J.raf);
    J.raf = 0;
    J.lastTs = undefined;
  }

  /* ── authorize ceremony: travel → solidify+shake+flash → advance ── */

  function startWeave(i) {
    if (i < 0 || i >= J.nodes.length) return;
    clearThink(); // no loader may outlive its wait into the ceremony
    if (J.ov && !J.ovDone) aoDismiss(); // the first weave ends the overture
    J.status = J.status.slice();
    J.status[i] = "done";
    // The step that wakes: mirror currentNodeId()'s ordering over the
    // pre-authorize node statuses (server truth arrives with the reload).
    J.pendingNext = null;
    for (const pref of ["in_progress", "available"]) {
      const k = J.nodes.findIndex((n, j) => j !== i && n.status === pref);
      if (k >= 0) { J.pendingNext = k; break; }
    }
    J.focus = i;
    J.merge = { j: i, phase: "travel" };
    J.slowUntil = Date.now() + 1900;
    clearTimeout(J.timers.phase);
    clearTimeout(J.timers.advance);
    clearTimeout(J.timers.reload);
    layout();
    J.timers.phase = setTimeout(() => {
      J.merge = { j: i, phase: "solid" };
      const core = J.strip && J.strip.querySelector(`.br-node[data-i="${i}"] [data-core]`);
      if (core) renderCore(core, "done", i);
      layout(); // the bead shrinks here, so its name closes in with it
      if (J.focus === i) {
        const line = J.strip.querySelector(".br-plaque-line");
        if (line) line.textContent = J.ctx.t("braid_woven_in");
      }
      shakeBraid(i);
      const stage = J.stage;
      if (stage) {
        stage.style.transition = "filter .55s ease";
        J.flashOn = true;
        stage.style.filter = `saturate(${(1.45 + 0.45 * J.vp).toFixed(2)}) contrast(1.06) brightness(1.13)`;
        clearTimeout(J.timers.flash);
        J.timers.flash = setTimeout(() => {
          stage.style.transition = "filter 2.4s ease";
          J.flashOn = false;
          stage.style.filter = "none";
        }, 750);
      }
    }, 1750);
    J.timers.advance = setTimeout(() => {
      J.merge = null;
      // The braid is whole: the Ω ceremony takes the advance's place, and
      // the resync waits until the rest state so it can't fight the descent.
      if (i === J.nodes.length - 1 && J.status.every((s) => s === "done")) {
        omegaCeremony();
        clearTimeout(J.timers.reload);
        J.timers.reload = setTimeout(() => J.ctx.reload(), 6100);
        return;
      }
      // The advance target wakes NOW, not after the resync: funneling it
      // through pendingNext lets setFocus promote a still-planned bead to
      // its waking material before the camera arrives — it appears
      // activated small and enlarges on focus (per the ceremony spec). The
      // linear map makes the optimism safe; the resync confirms it.
      J.pendingNext = J.pendingNext ?? Math.min(J.nodes.length - 1, i + 1);
      setFocus(J.pendingNext);
      // Σ fires HERE, the moment the weave completes the telling — and the
      // boot rule re-raises it on any later open until the first composed
      // bead is woven.
      if (!J.ov) {
        const d = firstDerived();
        if (d > 0 && i < d && J.status.slice(0, d).every((st) => st === "done") && J.status[d] !== "done") {
          overtureOpen("sigma");
        }
      }
      // ALWAYS resync after a weave: the authorize changed server state even
      // when no already-known step wakes — the step this one just unlocked
      // only exists server-side. (Sequential unlocks otherwise paint stale
      // "Locked" until a manual reload.)
      clearTimeout(J.timers.reload);
      J.timers.reload = setTimeout(() => J.ctx.reload(), 1300);
    }, 3600);
  }

  /* Damped shake of every woven thread, bell-centered on the join. The
   * beads ride their strings (joining bead full amplitude, braid ×.45),
   * then hand back to the .7s settle transition. */
  function shakeBraid(j, originY) {
    const strip = J.strip;
    if (!strip) return;
    const anchor = anchorFor(J.focus);
    const ny = originY ?? NY(j), t0 = performance.now(), dur = 950;
    const ks = [];
    for (let k = 0; k < J.nodes.length; k++) if (J.status[k] === "done") ks.push(k);
    const paths = ks.map((k) => [k, strip.querySelector(`[data-s="${k}"]`)]).filter((e) => e[1]);
    paths.forEach(([, p]) => { p.style.transition = "opacity .7s ease"; });
    const nodes = ks.map((k) => {
      const n = strip.querySelector(`.br-node[data-i="${k}"]`);
      if (!n) return null;
      const nyk = nodeYf(k);
      const nxk = withGrav(baseX(k, nyk), nyk, anchor);
      const bl = Math.exp(-Math.pow((nyk - ny) / 200, 2));
      const sc = k === J.focus ? 1.6 : 1;
      n.style.transition = "none";
      return { k, n, nyk, nxk, bl, sc };
    }).filter(Boolean);
    const setAll = (amp) => {
      paths.forEach(([k, p]) => {
        const a2 = k === j ? amp : amp * 0.45;
        const pts = sampleYs(nodeYf(k)).map((y) => {
          const bell = Math.exp(-Math.pow((y - ny) / 200, 2));
          return [withGrav(baseX(k, y), y, anchor) + a2 * bell, y];
        });
        setD(p, quadPath(pts));
      });
      nodes.forEach((o) => {
        const a2 = o.k === j ? amp : amp * 0.45;
        o.n.style.transform = `translate(${(o.nxk + a2 * o.bl).toFixed(1)}px, ${o.nyk.toFixed(1)}px)${o.sc === 1.6 ? " scale(1.6)" : ""}`;
      });
    };
    const step = (now) => {
      if (!J.merge || J.merge.j !== j) return;
      const t = (now - t0) / dur;
      if (t >= 1) {
        setAll(0);
        paths.forEach(([, p]) => { p.style.transition = "d .7s cubic-bezier(.2,.8,.3,1), opacity .7s ease"; });
        nodes.forEach((o) => { o.n.style.transition = "transform .7s cubic-bezier(.2,.8,.3,1), opacity .45s ease"; });
        return;
      }
      setAll(10 * Math.exp(-4.2 * t) * Math.sin(t * 26.4));
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  /* ══ α / Ω — the overture and the closing ceremony ════════ */

  /**
   * While the copy arrives, the bead keeps only its material — no plaque, no
   * caption, no name. Both moments release on wake, five seconds in: the
   * copy stands left of the field, the name rises at the bead, and there is
   * room for both. A session drops the hold outright — the layer is
   * CSS-hidden there, and the bead the client is talking to needs its name.
   */
  const ovHold = () => J.ov && !J.sess && !J.ovWake;

  /** The first step that composes itself instead of being told. */
  const firstDerived = () => J.nodes.findIndex((n) => n.kind === "derived");

  /**
   * Σ stands whenever the telling is finished and the first composed bead is
   * not yet woven — on the live weave that completes the six, and on every
   * later open of the page until "How you see it" is authorized. Weaving
   * anything dismisses the layer for the ceremony; this rule brings it back
   * as long as it still holds.
   */
  function sigmaDue() {
    const d = firstDerived();
    if (d <= 0 || J.omega) return false;
    return J.nodes.slice(0, d).every((n) => J.ctx.isSettled(n.status))
      && !J.ctx.isSettled(J.nodes[d].status) && J.status[d] !== "done";
  }

  /**
   * The copy takes the field. α opens on a virgin braid, Σ when the telling
   * is done — one layer, one withhold, two moments. The kind picks the copy,
   * the bead the invitation leads to, and the flag that retires it.
   */
  function overtureOpen(kind) {
    J.ovKind = kind;
    J.ov = true;
    J.ovWake = false;
    J.ovDone = false;
    const a = J.strip && J.strip.querySelector(".br-alpha");
    if (!a) return;
    // The layer sits in strip coordinates, so it has to follow the bead the
    // moment belongs to — the goal for α, the first composed step for Σ.
    // α opens at the top of the strip and reads below the goal; Σ opens
    // mid-field, where the camera holds its bead centred — so its copy starts
    // above the bead's line and the last word still lands inside the frame.
    const at = Math.max(0, kind === "sigma" ? firstDerived() : 0);
    a.style.top = (NY(at) + (kind === "sigma" ? -120 : 140)) + "px";
    a.hidden = false;
    a.style.opacity = "1";
    // Σ stands mid-field, among names it would otherwise be read through.
    // Marking the stage is the lever that works here: the labels carry a
    // transition, so a per-frame inline opacity never reaches the screen.
    if (J.stage) { if (kind === "sigma") J.stage.dataset.sig = "1"; else delete J.stage.dataset.sig; }
    updateTexts();
    const dl = { lead: 0.3, what: 1.3, seven: 2.3, begin: 3.4, pause: 4.2 };
    a.querySelectorAll("[data-ao]").forEach((el) => {
      el.style.animation = "none";
      void el.offsetWidth;
      el.style.animation = `floatIn 1.1s ${dl[el.dataset.ao] || 0.3}s both`;
    });
    clearTimeout(J.timers.aoWake);
    J.timers.aoWake = setTimeout(aoWake, 5200);
    layout();
  }

  function aoWake() {
    if (!J.ov || J.ovDone || J.ovWake || J.sess) return;
    J.ovWake = true;
    J.ovPend = true; // next layout blooms the plaque/nimbus in on 1.9s
    J.slowUntil = Date.now() + 1900;
    layout();
  }

  function aoBegin(e) {
    if (e) e.stopPropagation();
    if (J.sess || J.ovDone) return;
    const first = !J.ovWake;
    J.ovWake = true;
    if (first) J.ovPend = true;
    J.slowUntil = Date.now() + 1900;
    const at = Math.max(0, J.ovKind === "sigma" ? firstDerived() : 0);
    if (J.focus !== at) setFocus(at);
    else layout();
    // The acknowledging pulse lives on the canvas with the rest of the
    // waking sphere's material (one-shot; the draw eases it over 700ms).
    J.pulseT = performance.now();
  }

  /* Either moment leaves on the next authorize and never returns. */
  function aoDismiss() {
    if (J.ovDone) return;
    J.ovDone = true;
    J.ov = false;
    if (J.stage) delete J.stage.dataset.sig;
    clearTimeout(J.timers.aoWake);
    const a = J.strip && J.strip.querySelector(".br-alpha");
    if (a) {
      a.style.opacity = "0";
      setTimeout(() => { a.hidden = true; }, 1500);
    }
    if (J.ovKind !== "sigma") J.ctx?.setFlag?.("overture_done");
  }

  /* Terminal camera + the pour styling — idempotent, called by layout()
   * whenever J.omega is set so resyncs can't fight the ceremony. */
  function omegaLayout(panning) {
    const strip = J.strip;
    if (!strip) return;
    strip.style.transition = panning
      ? "transform .18s ease-out" // hand-on-the-wheel, not a ceremony
      : J.omega === "descend"
        ? "transform 2.6s cubic-bezier(.3,.7,.15,1)"
        : "transform 1.05s cubic-bezier(.32,.72,.16,1)";
    strip.style.transform = `translate(0px, ${(-1330 - (J.omPan || 0)).toFixed(0)}px)`;
    strip.querySelectorAll("path[data-s]").forEach((p) => {
      p.style.transition = "opacity 2.2s ease";
      p.style.opacity = ".5";
      p.setAttribute("stroke-width", "1.5");
    });
  }

  /* The reading: the identity statement, verbatim, then Export. */
  function omegaReading() {
    const rd = J.strip && J.strip.querySelector(".br-omread");
    if (!rd) return;
    const t = J.ctx.t;
    const idn = J.nodes.find((n) => n.id === "identity_statement");
    const lp = J.nodes.find((n) => n.id === "life_portrait");
    const text = idn?.distilled?.[0]?.text || lp?.distilled?.[0]?.text || "";
    rd.querySelector(".br-om-whisper").textContent = t("braid_omega_whisper");
    rd.querySelector(".br-om-note").textContent = t("braid_omega_note");
    rd.querySelector(".br-om-reading").textContent = text ? `«${text}»` : "";
    rd.querySelector(".br-om-rest").textContent = t("braid_omega_rest");
    const ex = rd.querySelector(".br-om-export");
    ex.textContent = t("braid_omega_export");
    if (!ex.__bound) {
      ex.__bound = true;
      ex.addEventListener("click", async (e) => {
        e.stopPropagation();
        if (ex.__busy) return;
        ex.__busy = 1;
        ex.textContent = J.ctx.t("braid_omega_exporting");
        try { await J.ctx.exportPdf(); } catch { /* canceled */ }
        ex.textContent = J.ctx.t("braid_omega_export");
        ex.__busy = 0;
      });
    }
    rd.hidden = false; // re-display restarts the staggered floatIns
  }

  /* Fifteenth authorization: descent → pour → reading → rest. */
  function omegaCeremony() {
    const last = J.nodes.length - 1;
    J.omega = "descend";
    J.omPan = 0;
    J.focus = last;
    if (J.stage) J.stage.dataset.omg = "1";
    omegaLayout();
    clearTimeout(J.timers.omT1);
    clearTimeout(J.timers.omT2);
    clearTimeout(J.timers.omT3);
    J.timers.omT1 = setTimeout(() => {
      J.omega = "pour";
      J.merge = { j: last, phase: "omega" }; // lets the rope shake run
      shakeBraid(last, 1650);
      const stage = J.stage;
      if (stage) {
        stage.style.transition = "filter .6s ease";
        J.flashOn = true;
        stage.style.filter = "saturate(1.9) contrast(1.08) brightness(1.16)";
        clearTimeout(J.timers.flash);
        J.timers.flash = setTimeout(() => {
          stage.style.transition = "filter 2.6s ease";
          J.flashOn = false;
          stage.style.filter = "none";
        }, 950);
      }
    }, 2750);
    J.timers.omT2 = setTimeout(() => {
      J.merge = null;
      omegaReading();
    }, 4400);
    J.timers.omT3 = setTimeout(() => {
      J.omega = "rest";
      J.omDone = true;
      J.ctx?.setFlag?.("omega_done");
    }, 5700);
  }

  /* The terminal state is permanent and re-enterable — from the last bead,
   * one more scroll down descends again; up (or Esc) returns to the field. */
  function omegaEnter() {
    if (J.omega || !J.omDone) return;
    J.omega = "rest";
    J.omPan = 0;
    if (J.stage) J.stage.dataset.omg = "1";
    omegaReading();
    omegaLayout();
  }

  function omegaExit() {
    if (!J.omega) return;
    J.omega = null;
    J.omPan = 0;
    if (J.stage) delete J.stage.dataset.omg;
    const rd = J.strip && J.strip.querySelector(".br-omread");
    if (rd) rd.hidden = true;
    layout();
  }

  /* ── entry: render (or refresh) the journey home ────────── */

  function renderJourney(root, ctx) {
    J.ctx = ctx;
    J.nodes = ctx.journey.nodes;
    const rebuild = !J.frame || !J.frame.isConnected || J.frame.parentElement !== root
      || J.strip.querySelectorAll(".br-node").length !== J.nodes.length;
    if (!J.merge && !J.sess) {
      const fresh = mapStatuses();
      const changed = fresh.join() !== J.status.join();
      J.status = fresh;
      J._syncs = (J._syncs || 0) + 1;
      if (rebuild || changed) J.focus = Math.max(0, Math.min(J.nodes.length - 1, defaultFocus()));
    } else J._syncSkips = (J._syncSkips || 0) + 1;
    if (rebuild) {
      build(root);
      updateTexts();
      layout(true);
      requestAnimationFrame(() => layout());
    } else {
      updateTexts();
      layout();
    }
    updateHeader();
    startTick();
    // α/Ω boot: a virgin journey opens on the overture (once, ever); a
    // completed one remembers the ceremony already played.
    // The moments are PER JOURNEY, but this state lives in the module: a
    // profile switch must not carry one journey's "already played" into the
    // next — that is how a fresh profile booted with no overture at all.
    if (J.ovProfile !== ctx.profile) {
      J.ovProfile = ctx.profile;
      J.ov = false; J.ovDone = false; J.ovKind = "alpha";
      clearTimeout(J.timers.aoWake);
      if (J.stage) delete J.stage.dataset.sig;
      const oa = J.strip && J.strip.querySelector(".br-alpha");
      if (oa) { oa.hidden = true; oa.style.opacity = "0"; }
    }
    const flags = ctx.journey.flags ?? {};
    J.omDone = Boolean(flags.omega_done);
    // No !J.ovDone here: with the flag unset and nothing woven the journey IS
    // virgin — a full reset in the same page-life replays the overture.
    if (!flags.overture_done && ctx.journey.authorized === 0 && !J.ov) overtureOpen("alpha");
    else if (J.ov && J.ovKind === "alpha" && ctx.journey.authorized > 0) aoDismiss(); // authorized elsewhere
    else if (J.ov && J.ovKind === "sigma" && !sigmaDue()) aoDismiss(); // woven meanwhile
    else if (!J.ov && sigmaDue()) overtureOpen("sigma");
    if (rebuild && J.omega) omegaLayout(); // a rebuild mid-rest re-applies the terminal camera
  }

  /* ══ inline session: the talk happens beside the node ═════ */

  const L = {
    open: false, closing: false, gen: 0, ctx: null, node: null, idx: -1,
    review: null, editing: false,
    composerMode: "answer", chatless: false, timers: [],
    placeholder: "", tWhat: "", tCompiled: "",
    reviewing: false, firstReview: false,
  };

  const q7 = (cls) => (J.stage ? J.stage.querySelector(cls) : null);

  /* Scrolling to the bottom ONCE lands short: the bubble arrives mid
   * fade-in (translated down), and a web font landing late reflows it taller.
   * Pin again across those settling frames — a message the client can read
   * without touching the wheel is the whole point. */
  function pinBottom(box) {
    box.scrollTop = box.scrollHeight;
    requestAnimationFrame(() => { box.scrollTop = box.scrollHeight; });
    for (const ms of [120, 320, 620]) setTimeout(() => { box.scrollTop = box.scrollHeight; }, ms);
    document.fonts?.ready?.then(() => { box.scrollTop = box.scrollHeight; }).catch(() => {});
  }

  window.addEventListener("resize", () => { orbBlockPlace(); orbRevSizeCv(); orbReadSizeCv(); });

  /* ── satellites (handoff 4): named-node capture as orbit. Each kept answer
   * gathers as FRAMELESS text beside the node (paper-halo, breathing with the
   * sway), then collapses to a dot — center of mass at 38% height, pure
   * scale, the dot condensing late — and flies to the freest of three 120°
   * slots. The orbit line is earned (fades in only once a dot circles);
   * names ride the lower arc; hover inspects; thinking speeds the spin ×2.6;
   * authorization arms only when every dot is on orbit, then the whole
   * system falls inward and the node absorbs it. Pigment only then. */
  // One grammar: every slots-captured node lives on the orbit — the models,
  // the favorites, the recollections (clipping-faced), the motto.
  const ORB_NODES = new Set(["role_models", "favorite_media", "early_recollections", "motto"]);
  const ORB_SLOTS = [0, 2.094, 4.189];
  /** Orbit labels stay short — a full headline is the card's job. */
  function orbName(s) {
    const x = String(s ?? "").trim();
    return x.length > 28 ? x.slice(0, 27).trimEnd() + "…" : x;
  }
  const ORB_R = 138; // shrunk from the mock's 158 so lower-arc names clear the chat
  function orbEnsure() {
    if (!L.orb) {
      L.orb = { sats: {}, recs: {}, rects: {}, base: 0, orbK: 1, orbA: 0,
        orbMul: 1, spinMul: 1, dim: 1, hover: 0, collapse: null, auth: false,
        authT: 0, nameUp: false, nameP: 0, block: null, blockEl: null,
        blockF: 0, blockStage: null, nodeStage: null, dockC: null, dockT: 0 };
      orbBlockPlace();
    }
    return L.orb;
  }
  function orbOffX() { return (J.stage.clientWidth - 900) / 2 + (J.sess ? J.sx : 0); }
  function orbBlockPlace(fresh) {
    const o = L.orb;
    if (!o || !J.stage) return;
    const ny = nodeYf(L.idx);
    const nx = withGrav(baseX(L.idx, ny), ny, anchorFor(J.focus));
    o.nodeStage = { x: nx + orbOffX(), y: ny + stripY() };
    orbBlockPos(fresh);
  }
  /* The growing card hugs the node: a bare name sits really close, and each
   * landed detail widens the block and eases it left — the growing mass
   * keeps its distance while the near edge makes room (Michael's spacing
   * ruling). Content-fit width, right-edge anchored. */
  function orbBlockPos(fresh) {
    const o = L.orb;
    if (!o || !o.blockEl || !o.nodeStage) return;
    const hasDetails = Boolean(o.blockEl.querySelector(".br7-sat-line, .br7-sat-foot"));
    const w = o.blockEl.offsetWidth || 300;
    o.blockW = w;
    const gap = hasDetails ? 150 : 96;
    // The card sits BELOW the node's equator, in the space the message dots
    // vacated — clear of the risen name and the orbit's upper arc. The left
    // clamp keeps a sway margin: the ±26 follow must never carry the block
    // past the window edge (Michael's clipped MODEL 3/3).
    o.blockStage = { x: Math.max(34, o.nodeStage.x - gap - w), y: Math.max(90, o.nodeStage.y + 28) };
    if (fresh) o.blockEl.style.transition = "none";
    o.blockEl.style.left = o.blockStage.x + "px";
    o.blockEl.style.top = o.blockStage.y + "px";
    if (fresh) { void o.blockEl.offsetWidth; o.blockEl.style.transition = ""; }
  }
  /* One block for whichever entity is live (or hovered): eyebrow, name in
   * the display face, one italic line per stored answer — no card perimeter;
   * the record is words. */
  function orbBlockRender(n, stage) {
    const o = orbEnsure();
    const t = L.ctx.t;
    const esc = L.ctx.esc;
    const rec = o.recs[n];
    if (!rec) return;
    let created = false;
    if (!o.blockEl || !o.blockEl.isConnected) {
      o.blockEl = document.createElement("div");
      o.blockEl.className = "br7-satcap";
      J.stage.appendChild(o.blockEl);
      created = true;
      // The pencil: the user fixes captured words themselves — a click enters
      // edit, Save sends mechanical slot_edit messages, nothing conversational.
      o.blockEl.addEventListener("click", (e) => {
        const b = e.target.closest("button");
        if (!b) return;
        const o2 = L.orb;
        if (!o2?.block) return;
        const n2 = o2.block.n;
        if (b.dataset.satEdit != null) { o2.blockPrev = o2.block.stage; orbBlockRender(n2, "edit"); o2.blockEl.querySelector("textarea")?.focus(); }
        else if (b.dataset.satCancel != null) orbBlockRender(n2, o2.blockPrev === "hover" ? "hover" : "fill");
        else if (b.dataset.satSave != null) orbBlockSave(n2);
      });
      o.blockEl.addEventListener("mouseenter", () => { if (L.orb) L.orb.blockOver = true; });
      o.blockEl.addEventListener("mouseleave", () => {
        const o2 = L.orb;
        if (!o2) return;
        o2.blockOver = false;
        if (o2.block && o2.block.stage === "hover" && !o2.hover) orbBlockClear();
      });
    }
    const editing = stage === "edit";
    const nodeId = L.node?.id;
    const LBL = { same: "rm_similarities", different: "rm_differences" };
    const entries = Object.entries(rec.values).filter(([, v]) => String(v ?? "").trim());
    const named = nodeId === "role_models" || nodeId === "favorite_media";
    const lines = editing
      ? (named && rec.title
        ? `<div class="br7-sat-line"><textarea class="br7-sat-ta br7-sat-nameta" data-slot="title" rows="1">${esc(rec.title)}</textarea></div>` : "")
        + entries.map(([k, v]) => `<div class="br7-sat-line">${LBL[k] ? `<b>${esc(t(LBL[k]))}</b>` : ""}`
        + `<textarea class="br7-sat-ta" data-slot="${esc(k)}" rows="2">${esc(String(v))}</textarea></div>`).join("")
      : nodeId === "early_recollections"
        // The clipping face, borderless: headline up top, the feeling as the
        // dateline, the story as body copy — the newspaper lives on the field.
        ? (rec.values.feeling ? `<div class="br7-sat-date">— ${esc(String(rec.values.feeling))}</div>` : "")
          + `<div class="br7-sat-news">${String(rec.values.body ?? "").split(/\n{2,}|\n/)
            .map((x) => x.trim()).filter(Boolean).map((pp) => `<p>${esc(pp)}</p>`).join("")}</div>`
        : entries.filter(([k]) => !(nodeId === "motto" && k === "saying")) // the saying IS the name line
          .map(([k, v]) => LBL[k]
            ? `<div class="br7-sat-line"><b>${esc(t(LBL[k]))}</b>${esc(String(v))}</div>`
            : `<div class="br7-sat-line">— ${esc(String(v))}</div>`).join("");
    const circ = stage === "hover" ? ` · ${esc(t("sat_circling"))}` : "";
    const pencil = (stage === "fill" || stage === "hover") && entries.length
      ? `<button type="button" class="br7-sat-pencil" data-sat-edit title="${esc(t("pencil_title"))}">✎</button>` : "";
    const editActs = editing
      ? `<div class="br7-sat-editacts"><button type="button" class="br7-rev-ghost" data-sat-cancel>${esc(t("pencil_cancel"))}</button>`
        + `<button type="button" class="br7-read-pill" data-sat-save>${esc(t("pencil_save"))}</button></div>` : "";
    const foot = stage === "kept" || stage === "hover"
      ? `<div class="br7-sat-foot">✓ ${esc(t("models_heading_soft"))}</div>` : "";
    // The name line: entity title, the recollection's headline, the motto's
    // saying. Slot-derived names hide while editing — the textarea holds them.
    const slotTitled = nodeId === "early_recollections" || nodeId === "motto";
    const nameLine = editing && slotTitled ? "" : rec.title
      || (nodeId === "early_recollections" ? String(rec.values.headline ?? "") : "")
      || (nodeId === "motto" ? String(rec.values.saying ?? "") : "");
    o.blockEl.innerHTML = `<div class="br7-satcap-in">`
      + `<div class="br7-sat-eyebrow">${esc(rec.heading)}${circ}${pencil}</div>`
      + (nameLine ? `<div class="br7-sat-name">${esc(nameLine)}</div>` : "")
      + lines + editActs + foot + `</div>`;
    o.blockEl.dataset.stage = stage;
    o.blockEl.style.transition = "";
    o.blockEl.style.transform = `translate(${o.blockF.toFixed(1)}px,0)`;
    o.blockEl.style.transformOrigin = "";
    o.block = { n, stage };
    if (created) orbBlockPlace(true);
    else orbBlockPos();
  }
  function orbBlockSave(n) {
    const o = L.orb;
    if (!o?.blockEl) return;
    const rec = o.recs[n];
    let changed = false;
    for (const ta of o.blockEl.querySelectorAll("textarea[data-slot]")) {
      const slot = ta.dataset.slot;
      const v = ta.value.trim();
      const cur = slot === "title" ? String(rec.title ?? "") : String(rec.values[slot] ?? "");
      if (!slot || !v || v === cur) continue;
      if (!L.ctx.wsSend({ type: "slot_edit", n, slot, value: v })) return inlineConnLost();
      if (slot === "title") { rec.title = v; if (o.sats[n]) o.sats[n].name = orbName(v); }
      else rec.values[slot] = v; // optimistic — the engine's re-push confirms
      changed = true;
    }
    orbBlockRender(n, o.blockPrev === "hover" ? "hover" : "fill");
    if (changed) o.blockEl?.animate?.([{ opacity: 1 }, { opacity: 0.35 }, { opacity: 1 }], { duration: 420, easing: "ease-in-out" });
  }
  function orbBlockClear() {
    const o = L.orb;
    if (!o) return;
    o.block = null;
    if (o.blockEl) { o.blockEl.remove(); o.blockEl = null; }
  }
  function orbCardState(state) {
    const o = orbEnsure();
    const started = Boolean((state.title ?? "").trim()
      || Object.values(state.values || {}).some((v) => String(v ?? "").trim()));
    if (!started) return; // no dot, no frame — nothing until words are kept
    // Unnamed nodes take their identity from a slot: the recollection's
    // headline, the motto's saying.
    const slotTitle = { early_recollections: "headline", motto: "saying" }[L.node?.id];
    const title = state.title || (slotTitle ? String(state.values?.[slotTitle] ?? "") : "");
    o.recs[state.n] = { title, values: { ...state.values }, heading: state.heading };
    // Mid-edit the textarea is the truth on screen — recs updated, render deferred.
    if (o.block && o.block.n === state.n && o.block.stage === "edit") return;
    if (state.complete) {
      if (o.sats[state.n]) {
        // frozen means frozen once — but a recalled block re-inks its edit,
        // and a corrected name re-labels the circling dot
        o.sats[state.n].name = orbName(title) || o.sats[state.n].name;
        if (o.block && o.block.n === state.n && o.block.stage === "hover") orbBlockRender(state.n, "hover");
        return;
      }
      if (o.block && o.block.n === state.n && o.block.stage !== "hover" && o.blockEl) {
        orbBlockRender(state.n, "kept");
        L.timers.push(setTimeout(() => orbDock(state.n), 950));
        // Spatial insulation (Michael): each story opens a fresh chat — the
        // finished story's exchange slides away with its dot, so nothing on
        // screen invites cross-story references. Snapshot NOW: the next baked
        // question lands after this push and must survive the sweep.
        if (L.node?.id === "early_recollections") {
          const box = q7(".br7-msgs");
          const els = box ? [...box.children].filter((el) => !el.dataset.seg) : [];
          L.timers.push(setTimeout(() => erSegClose(state.n, els), 1350));
        }
      } else {
        orbLaunch(state.n, true); // resume: straight to orbit, no ceremony
      }
      return;
    }
    // The node name steps aside for the entity's. When the session node is
    // not the waking one its name is a DOM label — the glide is a one-shot
    // CSS transition instead of the canvas blend.
    orbNameAside();
    orbBlockRender(state.n, "fill");
  }
  /* ── per-story chat pages (Michael's insulation): a finished story's
   * exchange slides away with its dot; the next baked question lands on a
   * clean page. Past pages reopen read-only — the pencil on the card is the
   * editing surface, never a chat message about "the previous one". Resume
   * replays arrive unsegmented (history reads as history). */
  function erSegClose(n, els) {
    if (!els?.length) return;
    L.segs ??= {};
    for (const el of els) { el.dataset.seg = String(n); el.classList.add("br7-segout"); }
    L.segs[n] = els;
    L.timers.push(setTimeout(() => { for (const el of els) el.classList.add("br7-seghid"); }, 700));
    erSegNav();
  }
  function erSegNav() {
    const box = q7(".br7-msgs");
    if (!box) return;
    let nav = q7(".br7-segnav");
    if (!nav) {
      nav = document.createElement("div");
      nav.className = "br7-segnav";
      box.parentElement?.insertBefore(nav, box);
      nav.addEventListener("click", (e) => {
        const b = e.target.closest("button");
        if (!b) return;
        if (b.dataset.segNow != null) erSegView(0);
        else if (b.dataset.segN) erSegView(Number(b.dataset.segN));
      });
    }
    const t = L.ctx.t, esc = L.ctx.esc;
    const viewing = L.segView || 0;
    nav.innerHTML = Object.keys(L.segs ?? {}).sort((a, b) => a - b)
      .map((n) => `<button type="button" class="br7-segbtn${Number(n) === viewing ? " is-on" : ""}" data-seg-n="${n}">‹ ${esc(orbName(L.orb?.recs?.[n]?.title) || t("rev_er_eyebrow", n))}</button>`)
      .join("")
      + (viewing ? `<button type="button" class="br7-segbtn is-now" data-seg-now>${esc(t("seg_now"))}</button>` : "");
  }
  function erSegView(n) {
    const box = q7(".br7-msgs");
    if (!box) return;
    L.segView = n;
    for (const el of box.children) {
      const seg = Number(el.dataset.seg || 0);
      const show = n ? seg === n : seg === 0;
      el.classList.toggle("br7-seghid", !show);
      if (show) el.classList.remove("br7-segout");
      else if (el.dataset.seg) el.classList.add("br7-segout");
    }
    // Viewing the past is read-only — the composer belongs to now.
    const comp = q7(".br7-comp");
    if (comp) comp.style.visibility = n ? "hidden" : "";
    erSegNav();
    if (!n) pinBottom(box);
    else box.scrollTop = 0;
  }
  function orbNameHome() {
    if (J.stage) delete J.stage.dataset.orbup;
  }
  function orbDock(n) {
    const o = L.orb;
    if (!o) return;
    if (!o.blockEl || !o.block || o.block.n !== n) return orbLaunch(n, true);
    const h = o.blockEl.offsetHeight || 150;
    const w = o.blockW || o.blockEl.offsetWidth || 300;
    // center of mass sits above the geometric middle — the serif name is heavy
    o.dockC = [o.blockStage.x + w / 2 + o.blockF - orbOffX(), o.blockStage.y + h * 0.38 - stripY()];
    o.dockT = performance.now();
    o.block.stage = "dock";
    o.blockEl.style.transformOrigin = `${(w / 2).toFixed(1)}px ${(h * 0.38).toFixed(1)}px`;
    o.blockEl.style.transition = "transform .42s cubic-bezier(.55,0,.8,.35)";
    o.blockEl.style.transform = `translate(${o.blockF.toFixed(1)}px,0) scale(.012)`;
    L.timers.push(setTimeout(() => orbLaunch(n, false), 420));
  }
  function orbLaunch(n, silent) {
    const o = orbEnsure();
    if (o.sats[n]) return;
    const claimed = Object.values(o.sats).map((s) => s.slot);
    const open = ORB_SLOTS.filter((s) => !claimed.includes(s));
    let slot = open[0] ?? 0, bd = 1e9;
    for (const s of open) { // the freest slot: nearest to π from the node's far side
      const a = ((o.base + s) % 6.283 + 6.283) % 6.283;
      const d = Math.min(Math.abs(a - Math.PI), 6.283 - Math.abs(a - Math.PI));
      if (d < bd) { bd = d; slot = s; }
    }
    const fly = !silent && !REDUCED && o.dockC;
    o.sats[n] = { n, name: orbName(o.recs[n]?.title), slot, angle: o.base + slot,
      phase: fly ? "docking" : "orbit", t0: performance.now(), from: fly ? o.dockC : null,
      whisper: !silent };
    if (o.block && o.block.stage !== "hover") orbBlockClear();
    if (!fly && !silent) orbWhisper(n);
  }
  function orbWhisper(n) {
    const o = L.orb;
    const s = o && o.sats[n];
    if (!s || !s.whisper) return;
    s.whisper = false;
    inlineMsg("note", L.ctx.t("sat_whisper", s.name));
  }
  /* Hover, event-driven (the tick never touches the DOM): a circling dot
   * eases to a stop under the pointer and its record reopens as a frameless
   * block — never while a live capture stands, never during absorption. */
  function orbHover() {
    const o = L.orb;
    if (!o || !L.open) return;
    let hit = 0;
    if (o.read) { orbReadHover(); return; } // the reading's dots are the stepper
    if (o.rev) { // hover retires while the cards are out
      if (o.hover) { o.hover = 0; J.stage.style.cursor = ""; }
      return;
    }
    if (o.block && o.block.stage === "edit") return; // the pencil pins the block
    if (J.mx !== undefined && !o.collapse && (!o.block || o.block.stage === "hover")) {
      const sxm = J.mx - orbOffX();
      const sym = J.my - stripY();
      for (const [n, b] of Object.entries(o.rects)) {
        if (b && sxm >= b[0] && sxm <= b[2] && sym >= b[1] && sym <= b[3]) { hit = Number(n); break; }
      }
    }
    if (hit === o.hover) return;
    o.hover = hit;
    J.stage.style.cursor = hit ? "pointer" : "";
    if (hit) orbBlockRender(hit, "hover");
    else if (o.block && o.block.stage === "hover" && !o.blockOver) orbBlockClear();
  }

  /* Authorization: never absorb a dot mid-flight — the collapse arms only
   * when the full constellation is circling. */
  function orbAuthorize() {
    const o = L.orb;
    if (!o || o.collapse || o.auth) return;
    const arm = () => {
      if (L.orb !== o || o.collapse || o.auth) return;
      const all = Object.values(o.sats);
      if (!all.length) { o.auth = true; o.authT = performance.now(); o.nameUp = false; return; }
      if (!all.every((s) => s.phase === "orbit")) { L.timers.push(setTimeout(arm, 200)); return; }
      if (REDUCED) {
        o.sats = {}; o.rects = {}; o.auth = true; o.authT = performance.now(); o.nameUp = false;
        orbNameHome();
      } else {
        o.collapse = { t0: performance.now() };
        L.timers.push(setTimeout(orbNameHome, 1600)); // the name comes home
      }
    };
    arm();
  }
  /* Review as orbit: the constellation keeps circling through the review
   * exactly as before authorization. A reopened review seeds it from the
   * draft (silently); an amended re-draft runs each CHANGED entity through
   * the standard flow — its record displays, collapses to the dot, returns
   * to orbit. Unchanged dots never break stride. */
  function orbDraftRecs(draft) {
    const t = L.ctx.t;
    const recs = {};
    const texts = (a) => (a ?? []).map((x) => (typeof x === "string" ? x : x?.text ?? "")).filter(Boolean);
    const join = (a) => texts(a).join(" · ");
    // Paths address the RAW artifact arrays (pre-sort) — the pencil's edits
    // must land where the value actually lives.
    const pathOf = (arr, base) => (x, j) =>
      ({ text: typeof x === "string" ? x : x?.text ?? "",
        path: typeof x === "string" ? `${base}.${j}` : `${base}.${j}.text` });
    if (L.node?.id === "favorite_media") {
      const raw = draft.media ?? [];
      const list = [...raw].sort((a, b) => (a.named_order ?? 0) - (b.named_order ?? 0));
      list.forEach((m, i) => {
        const ri = raw.indexOf(m);
        recs[i + 1] = { title: m.title ?? "", heading: t("media_foot", i + 1, list.length),
          namePath: `media.${ri}.title`,
          values: { attractions: join(m.attractions) },
          lines: (m.attractions ?? []).map(pathOf(m.attractions, `media.${ri}.attractions`))
            .filter((ln) => ln.text) };
      });
    } else {
      const raw = draft.models ?? [];
      const list = [...raw].sort((a, b) => (a.named_order ?? 0) - (b.named_order ?? 0));
      list.forEach((m, i) => {
        const ri = raw.indexOf(m);
        recs[i + 1] = { title: m.name ?? "", heading: t("entity_model", i + 1),
          namePath: `models.${ri}.name`,
          values: { admire: join(m.descriptors), same: join(m.similarities), different: join(m.differences) },
          lines: [
            ...(m.descriptors ?? []).map(pathOf(m.descriptors, `models.${ri}.descriptors`)),
            ...(m.similarities ?? []).map(pathOf(m.similarities, `models.${ri}.similarities`)).map((ln) => ({ ...ln, label: t("rm_similarities") })),
            ...(m.differences ?? []).map(pathOf(m.differences, `models.${ri}.differences`)).map((ln) => ({ ...ln, label: t("rm_differences") })),
          ].filter((ln) => ln.text) };
      });
    }
    return recs;
  }
  function orbNameAside() {
    const o = L.orb;
    if (!o) return;
    o.nameUp = true;
    if (J.stage && J.status.indexOf("next") !== L.idx) J.stage.dataset.orbup = "1";
  }
  function orbReview(draft) {
    const o = orbEnsure();
    const recs = orbDraftRecs(draft);
    const prev = o.reviewRecs;
    o.reviewRecs = recs;
    for (const n of Object.keys(o.sats)) if (!recs[n]) { delete o.sats[n]; delete o.rects[n]; }
    const ns = Object.keys(recs).map(Number);
    orbNameAside();
    if (!prev) {
      for (const n of ns) { o.recs[n] = recs[n]; if (!o.sats[n]) orbLaunch(n, true); }
      return;
    }
    const changed = ns.filter((n) => !prev[n] || prev[n].title !== recs[n].title
      || JSON.stringify(prev[n].values) !== JSON.stringify(recs[n].values));
    for (const n of ns) { o.recs[n] = recs[n]; if (!o.sats[n] && !changed.includes(n)) orbLaunch(n, true); }
    orbReplay(changed);
  }
  function orbReplay(queue) {
    const o = L.orb;
    if (!o || !queue.length) return;
    const n = queue.shift();
    delete o.sats[n]; // the record comes down off the string to be re-set
    delete o.rects[n];
    orbBlockRender(n, "fill");
    L.timers.push(setTimeout(() => {
      if (!L.orb) return;
      orbBlockRender(n, "kept");
      L.timers.push(setTimeout(() => {
        if (!L.orb) return;
        orbDock(n);
        L.timers.push(setTimeout(() => orbReplay(queue), 2400));
      }, 950));
    }, 1600));
  }
  function orbPos(o, ang, cx, cy) {
    const R = ORB_R * o.orbK;
    const tilt = -14 * Math.PI / 180, squish = Math.cos(76 * Math.PI / 180);
    const ex = Math.cos(ang) * R, ey = Math.sin(ang) * R * squish;
    return [cx + ex * Math.cos(tilt) - ey * Math.sin(tilt), cy + ex * Math.sin(tilt) + ey * Math.cos(tilt), Math.sin(ang)];
  }
  /* State advance, once per frame (called from the back pass). The block's
   * sway-follow is the one sanctioned DOM write: a single translate on one
   * pointer-inert element (handoff engineering note). */
  function orbStep(ts, amp) {
    const o = L.orb;
    if (!o) return;
    const dt = Math.min(50, ts - (o._ts || ts));
    o._ts = ts;
    const ringsOn = J.sat && !J.sat.offT;
    const boost = 2.6;
    o.spinMul += ((ringsOn ? boost : 1) - o.spinMul) * 0.06;
    o.orbMul += ((ringsOn ? boost : o.auth || o.collapse ? 0.55 : 1) - o.orbMul) * 0.05;
    o.nameP += ((o.nameUp ? 1 : 0) - o.nameP) * 0.016;
    if (o.collapse) {
      const t = Math.max(0, Math.min(1, (ts - o.collapse.t0) / 1500));
      o.orbK = 1 - t * t * 0.855; // ease-in radius; angular speed rises as it tightens
      if (t >= 1) {
        o.collapse = null; o.orbK = 1; o.orbA = 0;
        o.auth = true; o.authT = ts; o.nameUp = false;
        o.sats = {}; o.rects = {}; o.hover = 0;
        if (J.stage) J.stage.style.cursor = "";
        if (o.rev) {
          o.rev.plaqueDot = null;
          o.rev.dotP = {};
          o.rev.absorbed = true;
          if (o.rev.sealDone) orbRevFinish();
        }
      }
    }
    // The induction orbit turns a touch slower — each circling part dwells
    // at the lectern long enough to be read as it passes.
    if (!REDUCED) o.base += dt * (6.283 / 14000) * o.orbMul * (o.read ? 0.4 : 1) * (o.collapse ? 1 + 2.4 * (1 - o.orbK) : 1);
    if (o.read) { orbReadStep(ts, dt, amp); return; } // the reading owns the field
    if (o.rev) { orbRevStep(ts, dt, amp); return; } // the review field owns angles and DOM
    for (const s of Object.values(o.sats)) {
      if (s.phase !== "orbit" && s.phase !== "docking") continue;
      // The flight lands here, in state — paint never mutates. Time-based,
      // so a tab hidden mid-flight settles on its first visible frame.
      if (s.phase === "docking" && ts - s.t0 >= 1500) { s.phase = "orbit"; orbWhisper(s.n); }
      const target = o.base + s.slot;
      if (o.hover === s.n && s.phase === "orbit") continue; // held under the pointer
      s.angle += (target - s.angle) * (REDUCED ? 1 : 0.08);
    }
    // an open capture block outranks the orbit: when the ellipse would cross
    // it (narrow viewports), path and dots recede to a whisper until kept
    const capOpen = o.block && o.block.stage !== "hover" && o.block.stage !== "dock";
    const overlap = o.blockStage && o.nodeStage
      && o.blockStage.x + (o.blockW || 300) > o.nodeStage.x - (ORB_R + 20);
    o.dim += ((capOpen && overlap ? 0.15 : 1) - o.dim) * 0.07;
    if (o.blockEl && o.block && o.block.stage !== "dock") {
      o.blockF += (amp - o.blockF) * 0.12;
      o.blockEl.style.transform = `translate(${o.blockF.toFixed(2)}px,0)`;
    }
  }
  function orbDot(lg, ts, o, s, front, cx, cy, ink) {
    let x, y, depth = 1, r = 3;
    if (s.phase === "docking") {
      const t = Math.max(0, Math.min(1, (ts - s.t0) / 1500));
      const e = t < 0.5 ? 8 * t * t * t * t : 1 - Math.pow(-2 * t + 2, 4) / 2;
      const [ox, oy] = orbPos(o, s.angle, cx, cy);
      x = s.from[0] + (ox - s.from[0]) * e;
      y = s.from[1] + (oy - s.from[1]) * e;
      r = 5 - 2 * e;
      if (!front) { o.rects[s.n] = null; return; }
    } else {
      const [ox, oy, sz] = orbPos(o, s.angle, cx, cy);
      x = ox; y = oy; depth = sz;
      o.rects[s.n] = [x - 12, y - 12, x + 12, y + 12];
      if ((depth < -0.12) === front) return;
    }
    const hovered = o.hover === s.n && s.phase === "orbit";
    if (hovered) r = 4.2;
    const a = (s.phase === "docking" ? 1 : depth < -0.12 ? 0.3 : 1) * (s.phase === "orbit" ? o.dim : 1);
    lg.save();
    lg.globalAlpha = a;
    lg.beginPath(); lg.arc(x, y, r, 0, 7);
    lg.fillStyle = ink;
    lg.fill();
    // The name rides its dot through the lower arc, right of the dot as the
    // mock had it. On the entry (chat) side it waits ~44° past the horizontal
    // before fading in — an offset, not a flip — so it never meets the
    // column; the exit side keeps the original early ramp.
    const t0 = x > cx ? 0.7 : 0.15;
    // While a dot is held under the pointer, only ITS name speaks — a
    // neighbor's label fading in beside the hovered one just piles up.
    const labA = (hovered ? 1 : o.hover ? 0 : s.phase === "orbit" ? Math.max(0, Math.min(1, (depth - t0) / 0.25)) * o.dim : 0)
      * Math.max(0, Math.min(1, (o.orbK - 0.3) / 0.7));
    if (labA > 0.02 && s.name) {
      lg.globalAlpha = labA;
      lg.font = "italic 600 13px Lora, serif";
      lg.textAlign = "left";
      lg.textBaseline = "middle";
      lg.shadowColor = pcss((J.paint || {}).ts1, 1);
      lg.shadowBlur = 8;
      lg.fillStyle = ink;
      lg.fillText(s.name, x + 12, y);
      lg.shadowBlur = 0;
    }
    lg.restore();
    if (s.phase !== "orbit") o.rects[s.n] = null;
  }
  function orbDrawBack(lg, ts, cx, cy) {
    const o = L.orb;
    if (!o || !lg) return;
    if (o.rev || o.read) return; // the field surfaces draw on their own canvas
    const p = J.paint || {};
    // the orbit line is earned: only once a dot is actually circling
    const anyOrb = Object.values(o.sats).some((s) => s.phase === "orbit");
    o.orbA += ((anyOrb ? 1 : 0) - o.orbA) * 0.045;
    if (o.orbA > 0.02) {
      const tilt = -14 * Math.PI / 180, squish = Math.cos(76 * Math.PI / 180);
      lg.save();
      lg.translate(cx, cy);
      lg.rotate(tilt);
      lg.strokeStyle = pcss(p.ink2, 0.12 * o.dim * o.orbA);
      lg.lineWidth = 1;
      lg.beginPath(); lg.ellipse(0, 0, ORB_R * o.orbK, ORB_R * o.orbK * squish, 0, 0, 7); lg.stroke();
      lg.restore();
    }
    const ink = pcss(p.ink2, 1);
    for (const s of Object.values(o.sats)) orbDot(lg, ts, o, s, false, cx, cy, ink);
  }
  function orbDrawFront(lg, ts, cx, cy) {
    const o = L.orb;
    if (!o || !lg) return;
    const p = J.paint || {};
    if (o.read) return; // the reading draws its own dots and ping
    const pigTok = livePaintColor("var(--pig)");
    const ink = o.auth ? pcss(pigTok, 1) : pcss(p.ink2, 1);
    if (!o.rev) for (const s of Object.values(o.sats)) orbDot(lg, ts, o, s, true, cx, cy, ink);
    // absorption: pigment takes the core, a two-ring ping carries it out
    if (o.authT) {
      const el = ts - o.authT;
      if (el < 1900) {
        const grd = lg.createRadialGradient(cx, cy, 1, cx, cy, 15);
        grd.addColorStop(0, pcss(pigTok, 0.62));
        grd.addColorStop(1, pcss(pigTok, 0));
        lg.fillStyle = grd;
        lg.beginPath(); lg.arc(cx, cy, 15, 0, 7); lg.fill();
        for (let k = 0; k < 2; k++) {
          const pr = Math.max(0, Math.min(1, (el - k * 300) / 1600));
          if (pr <= 0 || pr >= 1) continue;
          lg.beginPath(); lg.arc(cx, cy, 26 + pr * 130, 0, 7);
          lg.strokeStyle = pcss(pigTok, (1 - pr) * 0.4);
          lg.lineWidth = 1.4;
          lg.stroke();
        }
      } else o.authT = 0;
    }
    // the dot condenses at the block's center of mass as the ink reaches it
    if (o.block && o.block.stage === "dock" && o.dockC) {
      const pr = Math.min(1, (ts - o.dockT) / 420);
      const e = pr * pr * pr;
      lg.beginPath(); lg.arc(o.dockC[0], o.dockC[1], 5 * e, 0, 7);
      lg.fillStyle = pcss(p.ink2, 1);
      lg.fill();
    }
  }

  /* ── the review as expanded constellation (handoff 5): the draft leaves
   * the chat column and becomes the field. Dots burn prograde, leave the
   * orbit at the departure window, expand into the client's cards across
   * the freed width; the pattern gathers beneath them; the client signs
   * from orbit — cards fold to dots, board the wide ring, the ring comes
   * home, and the existing infall/absorption takes it all. Ring mode only:
   * a stage without room falls back to the in-column review. All rev
   * geometry lives in STAGE coordinates on its own full-stage canvas (the
   * strip canvas is 900px wide and would clip the reading ring). */
  const REV_SQ = Math.cos(76 * Math.PI / 180);
  const REV_TILT = -14 * Math.PI / 180;
  // Every interview node whose structured draft the field can hold: the
  // entity nodes, the recollections as borderless clippings, the authored
  // objects sliced into groups — and the goal, an object with one property
  // whose wording picker replaces it in place. identity_statement rides the
  // same picker grammar (candidates, like the goal).
  const REV_NODES = new Set(["role_models", "favorite_media", "early_recollections", "favorite_story", "motto", "counseling_goal", "identity_statement"]);
  // The induction readings (handoff 6): derived nodes read ONE big card at a
  // time at the lectern, each confirmed into orbit.
  const READ_NODES = new Set(["life_portrait", "script", "perspective", "character_sketch", "preferred_settings", "action_recipe", "advice_to_self"]);
  const READ_NUM = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX"];
  function orbRevGate() {
    if (REDUCED || !J.stage) return false;
    const o = orbEnsure();
    orbBlockPlace();
    const W = J.stage.clientWidth, H = J.stage.clientHeight;
    const nx = o.nodeStage?.x ?? 0;
    return nx - 126 >= 220 && H >= 640 && W - 64 - nx - 16 - 240 >= 90;
  }
  function orbRevPresent(payload) {
    const o = orbEnsure();
    orbBlockClear();
    orbBlockPlace();
    orbNameAside();
    // Entity nodes keep their live recs/dots in sync; the diff names what an
    // amend actually changed. Sliced nodes (story, motto, ER) diff by card.
    let changedEntities = [];
    if (ORB_NODES.has(L.node?.id)) {
      const recs = orbDraftRecs(payload.draft);
      const ns = Object.keys(recs).map(Number).sort((a, b) => a - b);
      for (const n of Object.keys(o.sats)) if (!recs[n]) { delete o.sats[n]; delete o.rects[n]; }
      const prev = o.reviewRecs;
      changedEntities = prev ? ns.filter((n) => !prev[n] || prev[n].title !== recs[n].title
        || JSON.stringify(prev[n].values) !== JSON.stringify(recs[n].values)) : [];
      o.reviewRecs = recs;
      for (const n of ns) {
        o.recs[n] = recs[n];
        if (!o.sats[n]) orbLaunch(n, true);
        else o.sats[n].name = orbName(recs[n].title) || o.sats[n].name; // a corrected name re-labels the dot
      }
    }
    if (o.rev) return orbRevUpdate(payload, changedEntities);
    o.rev = { K: 0, phase: "reading", payload, ns: [], plaqueOn: false, plaqueK: 0, plaqueAnim: null,
      footOn: false, launchMul: 1, depT0: 0, boardT0: 0, orbitCatch: null, shrinkT0: 0, shrinkK0: 1,
      rePulseT: 0, rePulseN: 0, editKey: null, noteOpen: false, curB: {}, dotP: {}, els: { cards: {}, plaque: null, foot: null },
      cv: null, lastG: null, chatHidden: false, plaqueDot: null, swayF: 0,
      sealDone: false, absorbed: false, footPos: null, cardHtml: null, content: null };
    orbRevBuildDom();
    orbRevSeedDots();
    // the takeover breathes in after the counselor's line lands
    L.timers.push(setTimeout(() => {
      const r = L.orb?.rev;
      if (!r) return;
      r.chatHidden = true;
      J.frame?.classList.add("br7-revout");
      J.stage?.classList.add("br7-revfield");
    }, 600));
  }
  /* Every card gets a dot on the capture orbit to depart from. Entity nodes
   * already circle theirs; sliced nodes seed one silent dot per card. */
  function orbRevSeedDots() {
    const o = L.orb, r = o.rev;
    r.ns.forEach((key, i) => {
      if (!o.sats[key]) {
        const slot = i * (6.283 / r.ns.length);
        o.sats[key] = { n: key, name: "", slot, angle: o.base + slot, phase: "orbit" };
      }
      const s = o.sats[key];
      s.k = s.k ?? 0; s.anim = s.anim ?? null; s.animT = s.animT ?? 0;
      s.launch = s.launch ?? null; s.gone = false; s.boardFrom = null;
      if (!s.name) s.name = orbName(r.content?.cards[i]?.title);
      if (!o.recs[key]) o.recs[key] = { title: s.name };
    });
  }
  /* An amended re-draft: the changed card re-sets in place — ink refresh,
   * knot ring-pulse, a 5% scale dip. Nothing makes the round trip. */
  function orbRevUpdate(payload, changedEntities) {
    const o = L.orb, r = o.rev;
    r.payload = payload;
    const changedHtml = orbRevBuildDom(); // refresh + per-card diff; updates r.ns
    orbRevSeedDots();
    for (const key of r.ns) {
      const s = o.sats[key];
      // a card new since the last draft expands in place at its knot
      if ((s.k ?? 0) < 1 && !s.anim && !s.launch) s.anim = { t0: performance.now(), dir: 1 };
    }
    const changed = [...new Set([...changedEntities, ...changedHtml])];
    if (changed.length) { r.rePulseT = performance.now(); r.rePulseN = changed[0]; }
    r.phase = "reading";
    L.composerMode = "answer";
    inlineCompose(false);
    L.timers.push(setTimeout(() => {
      const r2 = L.orb?.rev;
      if (!r2 || r2.phase !== "reading") return;
      r2.chatHidden = true;
      J.frame?.classList.add("br7-revout");
    }, 2200));
  }
  /* Per-node card content: every interview node's structured draft becomes
   * the constellation — the entities (roles, favorites), the recollections
   * as borderless clippings, or the authored object sliced into groups
   * (story, motto). No pattern material → no plaque and no fourth dot; the
   * verification line joins the foot instead. */
  function orbRevContent(payload) {
    const ctx = L.ctx, t = ctx.t, esc = ctx.esc;
    const quotes = payload.verified_quotes ?? [];
    const mark = (s) => ctx.markVerbatim ? ctx.markVerbatim(String(s ?? ""), quotes) : esc(String(s ?? ""));
    const d = payload.draft ?? {};
    const id = L.node?.id;
    const cards = [];
    const plq = [];
    const line = (txt, label) => `<div class="br7-rev-line">`
      + (label ? `<b>${esc(label)}</b>` : "") + mark(txt) + `</div>`;
    const head = (eyebrow, title) => `<div class="br7-rev-eyebrow">${esc(eyebrow)}</div>`
      + (title ? `<div class="br7-rev-name">${esc(title)}</div>` : "");
    if (id === "early_recollections") {
      const raw = d.recollections ?? [];
      const list = [...raw].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
      list.forEach((rc, i) => {
        const ri = raw.indexOf(rc);
        const story = typeof rc.story === "string" && rc.story.trim() ? rc.story.trim() : "";
        const phrases = (rc.scene_phrases ?? []).map((x) => String(x).trim()).filter(Boolean);
        // The mechanical draft carries no scene_phrases — the story itself is
        // the body then, whatever its length.
        const paras = (story && (story.length <= 380 || !phrases.length) ? story.split(/\n{2,}|\n/) : phrases)
          .map((x) => String(x).trim()).filter(Boolean);
        cards.push({ key: i + 1, title: rc.headline || t("rev_er_eyebrow", i + 1),
          edits: [
            ...(rc.headline ? [{ label: "", path: `recollections.${ri}.headline`, value: rc.headline }] : []),
            ...(rc.feeling ? [{ label: "", path: `recollections.${ri}.feeling`, value: rc.feeling }] : []),
            ...(story ? [{ label: "", path: `recollections.${ri}.story`, value: story, rows: 5 }] : []),
          ],
          html: `<div class="br7-rev-eyebrow">${esc(t("rev_er_eyebrow", i + 1))}</div>`
            + (rc.headline ? `<h3 class="br7-rev-hl">${esc(rc.headline)}</h3>` : "")
            + (rc.feeling ? `<div class="br7-rev-date">— ${esc(rc.feeling)}</div>` : "")
            + `<div class="br7-rev-body">${paras.map((x) => `<p>${esc(x)}</p>`).join("")}</div>` });
      });
      if (d.first_verb_of_first_story) plq.push(`<div class="br7-rev-primacy">«${mark(d.first_verb_of_first_story)}» — ${esc(t("rev_er_verb_note"))}</div>`);
      if (d.sequence_reading) plq.push(`<div class="br7-rev-echo">${esc(d.sequence_reading)}</div>`);
    } else if (id === "favorite_story") {
      cards.push({ key: 1, title: d.title || "",
        edits: d.title ? [{ label: "", path: "title", value: d.title }] : [],
        html: head(t("rev_st_story"), d.title)
          + (d.medium ? `<div class="br7-rev-line"><b>${esc(String(d.medium))}</b></div>` : "") });
      cards.push({ key: 2, title: d.protagonist || "",
        edits: [
          ...(d.protagonist ? [{ label: "", path: "protagonist", value: d.protagonist }] : []),
          ...(d.predicament ? [{ label: "", path: "predicament", value: d.predicament, rows: 3 }] : []),
        ],
        html: head(t("rev_st_hero"), d.protagonist) + (d.predicament ? line(d.predicament) : "") });
      cards.push({ key: 3, title: t("rev_st_words"),
        edits: (d.key_phrases ?? []).map((x, j) => ({ label: "", path: `key_phrases.${j}`, value: String(x) })),
        html: head(t("rev_st_words")) + (d.key_phrases ?? []).map((x) => line(x)).join("") });
      if (d.similarity_to_self) plq.push(`<div class="br7-rev-primacy">«${mark(d.similarity_to_self)}» — ${esc(t("rev_st_bridge_note"))}</div>`);
    } else if (id === "motto") {
      cards.push({ key: 1, title: d.motto || "",
        edits: d.motto ? [{ label: "", path: "motto", value: d.motto }] : [],
        html: `<div class="br7-rev-eyebrow">${esc(t("rev_mo_motto"))}</div>`
          + `<h3 class="br7-rev-hl">${mark(d.motto ?? "")}</h3>` });
      if (d.origin) cards.push({ key: 2, title: t("rev_mo_origin"),
        edits: [{ label: "", path: "origin", value: d.origin, rows: 3 }],
        html: head(t("rev_mo_origin")) + line(d.origin) });
      if (d.when_it_surfaces) cards.push({ key: cards.length + 1, title: t("rev_mo_when"),
        edits: [{ label: "", path: "when_it_surfaces", value: d.when_it_surfaces, rows: 3 }],
        html: head(t("rev_mo_when")) + line(d.when_it_surfaces) });
    } else if (payload.mode === "candidates") {
      // A candidates node as an object (the goal, the identity statement):
      // one property — the chosen wording. Picking replaces it in place.
      const eyebrow = t(id === "identity_statement" ? "rev_id_eyebrow" : "rev_goal_eyebrow");
      const cur = L.review?.currentText ?? payload.candidates?.[0] ?? "";
      cards.push({ key: 1, title: eyebrow,
        html: `<div class="br7-rev-eyebrow">${esc(eyebrow)}</div>`
          + `<h3 class="br7-rev-hl">${L.review?.edited ? esc(cur) : mark(cur)}</h3>` });
    } else {
      // entity nodes: roles / favorites, from the synced recs
      const o = L.orb;
      const ns = Object.keys(o.reviewRecs ?? {}).map(Number).sort((a, b) => a - b);
      for (const n of ns) {
        const rec = o.reviewRecs[n];
        cards.push({ key: n, title: rec.title,
          edits: [
            ...(rec.namePath && rec.title ? [{ label: "", path: rec.namePath, value: rec.title }] : []),
            ...(rec.lines ?? []).filter((ln) => ln.path)
              .map((ln) => ({ label: ln.label ?? "", path: ln.path, value: ln.text })),
          ],
          html: head(rec.heading, rec.title)
            + (rec.lines ?? []).map((ln) => line(ln.text, ln.label)).join("") });
      }
      if (d.primacy_trait) plq.push(`<div class="br7-rev-primacy">«${mark(d.primacy_trait)}» — ${esc(t("rev_primacy_note"))}</div>`);
      // Older drafts carry a model deviation: repeated_traits spread as
      // numeric keys. Read them back as the list they were meant to be.
      const repeated = Array.isArray(d.repeated_traits) && d.repeated_traits.length ? d.repeated_traits
        : Object.keys(d).filter((k) => /^\d+$/.test(k)).map((k) => d[k])
          .filter((x) => x && typeof x === "object" && "trait" in x);
      for (const rt of repeated) {
        const cnt = Math.min(cards.length, Math.max(2, (rt.echoes ?? []).length));
        plq.push(`<div class="br7-rev-echo">«${mark(rt.trait ?? "")}» <b>${esc(t("rev_echo", cnt, cards.length))}</b></div>`);
      }
      if (d.shared_by_all) plq.push(`<div class="br7-rev-shared">«${mark(d.shared_by_all)}»</div>`);
      for (const g of d.guides ?? []) if (g?.name) plq.push(`<div class="br7-rev-guide">${esc(t("rev_guide", g.name))}</div>`);
    }
    const verify = `<div class="br7-rev-verify">✓ ${L.review?.edited
      ? esc(t("edited_by_you"))
      : `${esc(t("verified", quotes.length))} · ${esc(t("braid_verbatim_note"))}`}</div>`;
    const plaqueHtml = plq.length
      ? `<div class="br7-rev-eyebrow">${esc(t("rev_pattern_eyebrow"))}</div>` + plq.join("") + verify
      : null;
    return { cards, plaqueHtml, verify };
  }
  /** Build/refresh the field DOM from the content; returns the keys whose
   * card ink actually changed (the amend pulse). */
  function orbRevBuildDom() {
    const o = L.orb, r = o.rev;
    const ctx = L.ctx, t = ctx.t, esc = ctx.esc;
    const payload = r.payload;
    const content = orbRevContent(payload);
    r.content = content;
    const keys = content.cards.map((c) => c.key);
    for (const key of r.ns.filter((k) => !keys.includes(k))) {
      r.els.cards[key]?.remove();
      delete r.els.cards[key];
      delete r.curB[key];
      delete r.dotP[key];
      delete o.sats[key];
    }
    r.ns = keys;
    if (!r.cv || !r.cv.isConnected) {
      r.cv = document.createElement("canvas");
      r.cv.className = "br7-revcv";
      // under the strip: the sphere and thread draw over the wide ring
      J.strip?.parentElement?.insertBefore(r.cv, J.strip);
      orbRevSizeCv();
    }
    const pencil = `<button type="button" class="br7-rev-pencil" data-rev-edit title="${esc(t("pencil_title"))}">✎</button>`;
    const changed = [];
    for (const c of content.cards) {
      let el = r.els.cards[c.key];
      if (!el || !el.isConnected) {
        el = document.createElement("div");
        el.className = "br7-revcard";
        el.style.transform = "scale(0)";
        el.dataset.key = c.key;
        J.stage.appendChild(el);
        r.els.cards[c.key] = el;
        el.addEventListener("click", (e) => {
          const b = e.target.closest("button");
          if (!b) return;
          const key = Number(el.dataset.key);
          if (b.dataset.revEdit != null) orbRevEditOpen(key);
          else if (b.dataset.revEcancel != null) orbRevEditClose(key, false);
          else if (b.dataset.revEsave != null) orbRevEditClose(key, true);
        });
      }
      el.dataset.key = c.key;
      if (r.editKey === c.key) continue; // the textareas on screen are the truth
      if (!r.cardHtml || r.cardHtml[c.key] !== c.html) {
        el.innerHTML = c.html + (c.edits?.length ? pencil : "");
        if (r.cardHtml && r.cardHtml[c.key] !== undefined) changed.push(c.key);
      }
    }
    r.cardHtml = Object.fromEntries(content.cards.map((c) => [c.key, c.html]));
    // the pattern plaque — only when there is pattern material to hold
    if (content.plaqueHtml) {
      if (!r.els.plaque || !r.els.plaque.isConnected) {
        const pl = document.createElement("div");
        pl.className = "br7-revplaque";
        pl.style.opacity = "0";
        J.stage.appendChild(pl);
        r.els.plaque = pl;
      }
      r.els.plaque.innerHTML = content.plaqueHtml;
    } else if (r.els.plaque) {
      r.els.plaque.remove();
      r.els.plaque = null;
    }
    // the foot: authorize language + the only two interactive elements —
    // and the verification line, when no plaque carries it
    if (!r.els.foot || !r.els.foot.isConnected) {
      const ft = document.createElement("div");
      ft.className = "br7-revfoot";
      ft.style.opacity = "0";
      J.stage.appendChild(ft);
      r.els.foot = ft;
      ft.addEventListener("click", (e) => {
        const b = e.target.closest("button");
        if (!b) return;
        if (b.dataset.revAmend != null) orbRevAmend();
        else if (b.dataset.revAuth != null) orbRevAuthorize();
        else if (b.dataset.revContinue != null) {
          L.ctx.closeWs();
          inlineClose();
          const cur = L.ctx.currentNodeId();
          const k = J.nodes.findIndex((nd) => nd.id === cur);
          if (k >= 0) setFocus(k);
        } else if (b.dataset.revNote != null) {
          const r2 = L.orb?.rev;
          if (!r2) return;
          r2.noteOpen = !r2.noteOpen;
          orbRevBuildDom();
          r2.els.foot?.querySelector("textarea")?.focus();
        } else if (b.dataset.revNotesend != null) orbRevNoteSend();
      });
      ft.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !e.shiftKey && e.target.tagName === "TEXTAREA") { e.preventDefault(); orbRevNoteSend(); }
      });
    }
    // Candidates nodes (the goal, the identity): the picker IS the amend —
    // no chat conversation; "re-draft with a note" is the one-shot fenced
    // route when none of the wordings fit. A woven record swaps the sign for
    // record actions (amend / start over / continue).
    const cand = payload.mode === "candidates";
    const record = Boolean(payload.existing) && !r.recordDirty;
    r.els.foot.innerHTML = (content.plaqueHtml ? "" : content.verify)
      + (!record && payload.authorize_language
        ? `<div class="br7-rev-authlang">${esc(payload.authorize_language)}</div>` : "")
      + (record ? `<div class="br7-rev-authlang">${esc(t("braid_authored_whisper"))}</div>` : "")
      + (cand && r.noteOpen
        ? `<div class="br7-rev-noterow"><textarea class="br7-sat-ta" data-rev-notetext rows="2" placeholder="${esc(t("redraft_ph"))}"></textarea>`
          + `<button type="button" class="br7-read-up" data-rev-notesend>↑</button></div>` : "")
      + `<div class="br7-rev-acts"><button type="button" class="br7-rev-ghost" ${cand ? "data-rev-note" : "data-rev-amend"}>${esc(t(cand ? "redraft_note" : "braid_amend"))}</button>`
      + (record
        ? resetButton(L.ctx, " br7-rev-ghost") + `<button type="button" class="br7-rev-sign" data-rev-continue>${esc(t("braid_continue"))}</button>`
        : `<button type="button" class="br7-rev-sign" data-rev-auth>${esc(t("braid_authorize"))}</button>`)
      + `</div>`;
    if (record) wireReset(r.els.foot, L.node?.id);
    orbRevBuildPicker();
    return changed;
  }
  /* The wording picker (candidates mode — the goal): the other phrasings as
   * quiet tappable lines beneath the card, plus the hand edit. A pick just
   * replaces the object's property — the card refreshes with the re-set
   * pulse, nothing else moves. */
  function orbRevBuildPicker() {
    const o = L.orb, r = o.rev;
    const ctx = L.ctx, t = ctx.t, esc = ctx.esc;
    const payload = r.payload;
    if (payload.mode !== "candidates" || !Array.isArray(payload.candidates)) {
      if (r.els.picker) { r.els.picker.remove(); r.els.picker = null; }
      return;
    }
    if (!r.els.picker || !r.els.picker.isConnected) {
      const pk = document.createElement("div");
      pk.className = "br7-revpicker";
      pk.style.opacity = "0";
      J.stage.appendChild(pk);
      r.els.picker = pk;
      pk.addEventListener("click", (e) => {
        const b = e.target.closest("button");
        if (!b) return;
        const r2 = L.orb?.rev;
        if (!r2 || (r2.phase !== "reading" && r2.phase !== "amending")) return;
        if (b.dataset.revAlt != null) {
          L.review.currentText = r2.payload.candidates[Number(b.dataset.revAlt)] ?? L.review.currentText;
          L.review.edited = false;
          r2.editingWording = false;
        } else if (b.dataset.revEdit != null) {
          r2.editingWording = !r2.editingWording;
        } else if (b.dataset.revSave != null) {
          const ta = r2.els.picker.querySelector("textarea");
          const v = ta && ta.value.trim();
          if (v) { L.review.currentText = v; L.review.edited = true; }
          r2.editingWording = false;
        } else return;
        // A record whose wording changed is a record no longer — the foot
        // flips back to the sign so the new words can actually land.
        r2.recordDirty = L.review.edited
          || L.review.currentText !== (r2.payload.candidates?.[0] ?? "");
        const ch = orbRevBuildDom();
        if (ch.length) { r2.rePulseT = performance.now(); r2.rePulseN = ch[0]; }
      });
    }
    const cur = L.review?.currentText ?? "";
    if (r.editingWording) {
      r.els.picker.innerHTML = `<textarea class="br7-revpicker-ta">${esc(cur)}</textarea>`
        + `<div class="br7-rev-acts"><button type="button" class="br7-rev-ghost" data-rev-edit>${esc(t("cancel_edit"))}</button>`
        + `<button type="button" class="br7-rev-ghost" data-rev-save>${esc(t("save_wording"))}</button></div>`;
    } else {
      const others = payload.candidates
        .map((c, i) => ({ c, i }))
        .filter(({ c }) => c !== cur);
      r.els.picker.innerHTML = (others.length
        ? `<div class="br7-rev-eyebrow">${esc(t("alt_label"))}</div>`
          + others.map(({ c, i }) => `<button type="button" class="br7-revpicker-alt" data-rev-alt="${i}">${esc(c)}</button>`).join("")
        : "")
        + `<div class="br7-rev-acts"><button type="button" class="br7-rev-ghost" data-rev-edit>${esc(t("edit_wording"))}</button></div>`;
    }
  }
  function orbRevSizeCv() {
    const r = L.orb?.rev;
    if (!r || !r.cv || !J.stage) return;
    const W = J.stage.clientWidth, H = J.stage.clientHeight;
    r.cv.width = Math.round(W * DPR);
    r.cv.height = Math.round(H * DPR);
    r.cv.style.width = W + "px";
    r.cv.style.height = H + "px";
  }
  /* The collision-aware ring layout (mock, generalized to N entities): the
   * roles spread evenly across the freed width as the top row, outer cards
   * dropped half a card so the row bows with the arc; the pattern holds the
   * center beneath, pushed past any card it would strike; the foot anchors
   * to the bottom and yields for the plaque. */
  function orbRevLayout() {
    const o = L.orb, r = o?.rev;
    if (!r || !J.stage) return null;
    const W = J.stage.clientWidth, H = J.stage.clientHeight;
    const nx = o.nodeStage.x, ny = o.nodeStage.y;
    const N = r.ns.length;
    const hs = r.ns.map((n) => r.els.cards[n]?.offsetHeight || 180);
    const ph = r.els.plaque?.offsetHeight || 190;
    const fh = r.els.foot?.offsetHeight || 100;
    const E = W - 40 - 24;
    const cw = 260;
    const reach = Math.max(60, E - 16 - cw - nx);
    const RS = 0.8;
    let pgap = Math.max(60, Math.min(170, nx - 56 - cw) * RS);
    if (pgap + 40 > reach) pgap = Math.max(60, reach - 40);
    const cPlusR = Math.min(Math.max(reach, pgap + 40), 560) * Math.min(1, RS + 0.08);
    const rxR = (pgap + cPlusR) / 2, c = cPlusR - rxR;
    let ryR = Math.sqrt(Math.max(rxR * rxR - c * c, 130 * 130));
    // At full review the ring has no tilt, so the apex sits exactly ryR above
    // the node — ceiling it below the back-link's blur zone (the bottom arc
    // may run off: it reads as horizon, not as a crop).
    ryR = Math.min(ryR, Math.max(120, ny - 96));
    const out = { boxes: {}, knots: {}, plq: null, foot: null, G: { rxR, ryR, c }, ph };
    const bandW = E - 24;
    if (!r.els.plaque) {
      // No pattern → no plaque: the cards take the WHOLE ring, evenly spaced
      // around the node's own gap (Michael: even across the free space) —
      // each knot sits on the ring, its card growing outward from it.
      const rcx0 = nx + c;
      r.ns.forEach((n, i) => {
        const a = Math.PI + ((i + 1) * 6.283) / (N + 1);
        const px = rcx0 + Math.cos(a) * rxR, py = ny + Math.sin(a) * ryR;
        const h = hs[i];
        let bx, by;
        if (Math.cos(a) > 0.3) { bx = px + 18; by = py - h * 0.38; }
        else if (Math.cos(a) < -0.3) { bx = px - cw - 18; by = py - h * 0.38; }
        else { bx = px - cw / 2; by = Math.sin(a) < 0 ? py - h - 18 : py + 18; }
        bx = Math.max(24, Math.min(bx, W - 24 - cw));
        by = Math.max(84, Math.min(by, H - fh - 40 - h));
        out.boxes[n] = { x: bx, y: by, w: cw, h };
        out.knots[n] = { x: px, y: py };
      });
      out.foot = { x: Math.max(264, Math.min(rcx0, W - 264)), y: H - 14 - fh };
      r.lastG = out.G;
      return out;
    }
    // The row hugs the ring rather than the screen edges (Michael: "bring
    // the role a bit closer") — its span caps at the ring's width and
    // centers on the ring's own center.
    const rcx = nx + c;
    const span = Math.min(bandW, 2 * rxR + cw + 40);
    const left0 = Math.max(24, Math.min(rcx - span / 2, W - 40 - span));
    const gap = Math.max(18, (span - N * cw) / (N + 1));
    r.ns.forEach((n, i) => {
      const bx = left0 + gap + i * (cw + gap);
      const drop = N >= 3 && i !== Math.floor(N / 2) ? hs[i] * 0.5 : 0;
      // floor 84: the top card's eyebrow must clear the back-link line
      const by = Math.min(H - 40 - hs[i], 84 + drop);
      out.boxes[n] = { x: bx, y: by, w: cw, h: hs[i] };
      out.knots[n] = { x: bx + cw / 2, y: by - 16 };
    });
    const footX = Math.max(264, Math.min(nx + c, W - 264));
    if (r.els.plaque) {
      const mid = (24 + E) / 2;
      const pw = Math.min(348, E - 48);
      const px = Math.max(24, mid - pw / 2);
      let py = Math.max(ny + 36, Math.min(ny + 52, H - 124 - ph - 14));
      for (const n of r.ns) {
        const b = out.boxes[n];
        if (b && px < b.x + b.w && b.x < px + pw && py < b.y + b.h + 14) py = Math.max(py, b.y + b.h + 14);
      }
      out.plq = { x: px, y: py, w: pw };
      out.foot = { x: footX, y: Math.min(Math.max(H - 14 - fh, py + ph + 14), H - 8 - fh) };
    } else {
      out.foot = { x: footX, y: H - 14 - fh };
    }
    r.lastG = out.G;
    return out;
  }
  function orbRevMix(ang, K, rK, pull) {
    const o = L.orb, r = o.rev, G = r.lastG || { rxR: 138, ryR: 138 * REV_SQ, c: 0 };
    const rx = (138 + (G.rxR - 138) * K) * rK;
    const ry = (138 * REV_SQ + (G.ryR - 138 * REV_SQ) * K) * rK;
    const tl = REV_TILT * (1 - K);
    const cxE = o.nodeStage.x + r.swayF + G.c * K * (1 - (pull ?? 0));
    const ex = Math.cos(ang) * rx, ey = Math.sin(ang) * ry;
    return [cxE + ex * Math.cos(tl) - ey * Math.sin(tl), o.nodeStage.y + ex * Math.sin(tl) + ey * Math.cos(tl), Math.sin(ang)];
  }
  function orbRevTangent(ang, K) {
    const G = L.orb.rev.lastG || { rxR: 138, ryR: 138 * REV_SQ };
    const rx = 138 + (G.rxR - 138) * K;
    const ry = 138 * REV_SQ + (G.ryR - 138 * REV_SQ) * K;
    const tl = REV_TILT * (1 - K);
    const dex = -Math.sin(ang) * rx, dey = Math.cos(ang) * ry;
    const vx = dex * Math.cos(tl) - dey * Math.sin(tl), vy = dex * Math.sin(tl) + dey * Math.cos(tl);
    const l = Math.hypot(vx, vy) || 1;
    return [vx / l, vy / l];
  }
  function orbRevSphereA() {
    const o = L.orb;
    if (o?.read) return o.read.phase === "read" && o.read.k > 0.98 ? 0.55 : 1;
    const r = o?.rev;
    if (!r) return 1;
    const cardsOut = Math.max(0, ...r.ns.map((n) => o.sats[n]?.k ?? 0));
    return 1 - 0.85 * r.K * cardsOut;
  }

  /* ── the induction readings (handoff 6): a derived node's draft arrives
   * ONE big card at a time at the lectern — reading typography, the client's
   * quotes set apart — confirmed ("Noted", feather-light) or amended in a
   * FENCE (this chunk only; the model cannot misattribute) and folded to a
   * dot that takes its orbit slot. The circling dots are the stepper; going
   * back is free and never un-confirms; all circling → sign → the infall.
   * Geometry in STAGE coordinates on a full-stage canvas. */
  function orbReadGate() {
    if (REDUCED || !J.stage) return false;
    const o = orbEnsure();
    orbBlockPlace();
    const W = J.stage.clientWidth, H = J.stage.clientHeight;
    const nx = o.nodeStage?.x ?? 0;
    return H >= 640 && W - nx - 210 - 48 >= 460;
  }
  function orbReadPresent(payload, record) {
    const o = orbEnsure();
    orbBlockClear();
    orbBlockPlace();
    orbNameAside();
    o.nameUp = true;
    const cards = orbReadCards(payload);
    if (!cards.length) return buildInlineReview();
    if (o.read) return orbReadUpdate(payload, cards);
    const M = cards.length;
    o.read = { payload, cards, idx: 0, phase: "emit", k: 0, kAnim: null,
      record: Boolean(record),
      emit: null, dockFly: null, launch: null, emitP: null, dockP: null, launchP: null,
      // Slots run WITH the rotation: part 1 crosses the lectern first, then 2 —
      // the orbit turns the pages in reading order.
      sats: cards.map((c, i) => ({ slot: ((M - i) % M) * (6.283 / M), docked: false, noted: false, angle: 0, gone: false })),
      amendOpen: false, amendPending: false, editOpen: false, footOn: false, reopen: false,
      prevEl: null, prevI: -1, prevT: 0, prevHold: false, unfolded: false, secEdit: -1,
      cv: null, el: null, footEl: null, hitR: [], hover: -1, orbA: 0, swayF: 0,
      sealDone: false, absorbed: false, infall: null };
    orbReadBuildDom();
    J.frame?.classList.add("br7-revout");
    J.stage?.classList.add("br7-revfield");
    if (record) {
      // The record IS the carousel: every part already circling, the orbit
      // presenting each as it passes the lectern — the same state as the
      // sign moment, wearing the record foot.
      const rd = o.read;
      rd.sats.forEach((s) => { s.docked = true; s.noted = true; });
      rd.phase = "idle";
      rd.footOn = true;
      return;
    }
    L.timers.push(setTimeout(() => orbReadEmit(0, false), 500));
  }
  /** A re-presented draft (a fenced amend landed): refresh contents in
   * place — the open card gets the ink refresh, docked dots stay docked. */
  function orbReadUpdate(payload, cards) {
    const o = L.orb, rd = o.read;
    const wasRecord = rd.record;
    rd.record = Boolean(payload.existing);
    rd.payload = payload;
    const prev = rd.cards;
    rd.cards = cards;
    satOff();
    rd.amendPending = false;
    rd.editOpen = false;
    rd.secEdit = -1;
    if (wasRecord !== rd.record) orbReadFootFill();
    orbReadFillCard();
    const cur = cards[rd.idx];
    if (rd.el && cur && prev[rd.idx] && prev[rd.idx].bodyHtml !== cur.bodyHtml) {
      rd.el.animate([{ opacity: 1 }, { opacity: 0.25 }, { opacity: 1 }], { duration: 620, easing: "ease-in-out" });
    }
  }
  function orbReadCards(payload) {
    const ctx = L.ctx, t = ctx.t, esc = ctx.esc;
    const quotes = payload.verified_quotes ?? [];
    const mark = (s) => ctx.markVerbatim ? ctx.markVerbatim(String(s ?? ""), quotes) : esc(String(s ?? ""));
    const d = payload.draft ?? {};
    const id = L.node?.id;
    const paras = (txt) => String(txt ?? "").split(/\n{2,}|\n/).map((x) => x.trim()).filter(Boolean)
      .map((x) => `<p>${mark(x)}</p>`).join("");
    const quoteBlock = (q) => `<div class="br7-read-quote"><span class="br7-read-qmark">“</span>`
      + `<span class="br7-read-qtext">${esc(q)}</span>`
      + `<span class="br7-read-qtag">${esc(t("read_yourwords"))}</span></div>`;
    const cards = [];
    if (id === "life_portrait" && typeof d.portrait_summary === "string" && d.portrait_summary.trim()
      && Array.isArray(d.movements) && d.movements.length) {
      // The portrait in miniature (Michael's ruling): its pieces were already
      // authorized node by node, so the reading leads with the arc — the six
      // movements unfold inline, each with its own pencil, and the whole
      // text goes to print regardless.
      const kq = (Array.isArray(d.key_quotes) ? d.key_quotes : [])
        .map((q) => typeof q === "string" ? q : q?.text ?? "").filter(Boolean);
      const used = new Set();
      const secs = d.movements.map((m, i) => {
        const txt = String(m?.text ?? "");
        const low = txt.toLowerCase();
        const mine = kq.filter((q) => !used.has(q) && low.includes(String(q).toLowerCase()));
        mine.forEach((q) => used.add(q));
        return { title: String(m?.title ?? ""), text: txt, quotes: mine, path: `movements.${i}`, i };
      });
      cards.push({ key: 1, path: "portrait_summary", title: t("read_pt_title"),
        unit: t("read_unit_part"), excerpt: d.portrait_summary.slice(0, 150),
        editPath: "portrait_summary", editValue: d.portrait_summary,
        portrait: { summary: d.portrait_summary, secs },
        bodyHtml: "" });
      return cards;
    }
    if (id === "life_portrait" && Array.isArray(d.movements) && d.movements.length) {
      const kq = (Array.isArray(d.key_quotes) ? d.key_quotes : [])
        .map((q) => typeof q === "string" ? q : q?.text ?? "").filter(Boolean);
      const used = new Set();
      d.movements.forEach((m, i) => {
        const txt = String(m?.text ?? "");
        const low = txt.toLowerCase();
        const mine = kq.filter((q) => !used.has(q) && low.includes(String(q).toLowerCase()));
        mine.forEach((q) => used.add(q));
        cards.push({ key: i + 1, path: `movements.${i}`, title: String(m?.title ?? ""),
          unit: t("read_unit_mv"), excerpt: txt.slice(0, 150),
          editPath: `movements.${i}.text`, editValue: txt,
          bodyHtml: `<div class="br7-read-body">${paras(txt)}</div>`
            + mine.map(quoteBlock).join("") });
      });
      return cards;
    }
    // A long field splits on its paragraph breaks into PART cards — the
    // lectern is a page, never a tower (Michael: split by paragraphs).
    const chunk = (txt) => {
      const ps = String(txt ?? "").split(/\n{2,}|\n/).map((x) => x.trim()).filter(Boolean)
        // A model that never breathes gets broken at sentence seams — the
        // lectern must not depend on its paragraph manners.
        .flatMap((p) => {
          if (p.length <= 620) return [p];
          const sents = p.split(/(?<=[.!?…»"])\s+/);
          const subs = [];
          let acc = "";
          for (const s of sents) {
            if (acc && acc.length + s.length > 540) { subs.push(acc); acc = s; }
            else acc = acc ? acc + " " + s : s;
          }
          if (acc) subs.push(acc);
          return subs;
        });
      const out = [];
      let cur = "";
      for (const p of ps) {
        if (cur && cur.length + p.length > 620) { out.push(cur); cur = p; }
        else cur = cur ? cur + "\n" + p : p;
      }
      if (cur) out.push(cur);
      return out;
    };
    const order = payload.field_order ?? Object.keys(d);
    for (const k of order) {
      if (k.startsWith("_")) continue;
      const v = d[k];
      if (v == null || (typeof v === "string" && !v.trim()) || (Array.isArray(v) && !v.length)) continue;
      let body = "";
      if (typeof v === "string") {
        const chunks = chunk(v);
        if (chunks.length > 1) {
          for (const ch of chunks) {
            cards.push({ key: cards.length + 1, path: k, title: t("read_field", k),
              unit: t("read_unit_part"), excerpt: ch.slice(0, 150),
              editPath: k, editValue: v,
              bodyHtml: `<div class="br7-read-body">${paras(ch)}</div>` });
          }
          continue;
        }
        body = paras(v);
      }
      else if (Array.isArray(v)) {
        body = v.map((x) => {
          if (typeof x === "string") return `<p>— ${mark(x)}</p>`;
          if (x && typeof x === "object") {
            const title = x.title ?? x.name ?? "";
            const rest = Object.entries(x).filter(([kk, vv]) => kk !== "title" && kk !== "name" && typeof vv === "string" && vv.trim())
              .map(([, vv]) => vv).join(" — ");
            return (title ? `<p class="br7-read-sub">${esc(String(title))}</p>` : "") + (rest ? `<p>${mark(rest)}</p>` : "");
          }
          return "";
        }).join("");
      } else if (typeof v === "object") {
        body = Object.values(v).filter((x) => typeof x === "string" && x.trim()).map((x) => `<p>${mark(x)}</p>`).join("");
      } else body = `<p>${esc(String(v))}</p>`;
      if (!body) continue;
      cards.push({ key: cards.length + 1, path: k, title: t("read_field", k),
        unit: t("read_unit_part"),
        ...(typeof v === "string" ? { editPath: k, editValue: v, excerpt: v.slice(0, 150) } : {}),
        bodyHtml: `<div class="br7-read-body">${body}</div>` });
    }
    return cards;
  }
  function orbReadBuildDom() {
    const o = L.orb, rd = o.read;
    const ctx = L.ctx, t = ctx.t, esc = ctx.esc;
    if (!rd.cv || !rd.cv.isConnected) {
      rd.cv = document.createElement("canvas");
      rd.cv.className = "br7-revcv";
      J.strip?.parentElement?.insertBefore(rd.cv, J.strip);
      orbReadSizeCv();
    }
    if (!rd.el || !rd.el.isConnected) {
      rd.el = document.createElement("div");
      rd.el.className = "br7-readcard";
      rd.el.style.transform = "scale(0)";
      J.stage.appendChild(rd.el);
      rd.el.addEventListener("click", (e) => {
        const b = e.target.closest("button");
        if (!b) return;
        if (b.dataset.readConfirm != null) orbReadConfirm();
        else if (b.dataset.readBack != null) orbReadReopen(L.orb.read.idx - 1);
        else if (b.dataset.readChange != null) { L.orb.read.amendOpen = true; orbReadFillCard(); rd.el.querySelector("textarea")?.focus(); }
        else if (b.dataset.readSend != null) orbReadAmendSend();
        else if (b.dataset.readEdit != null) { L.orb.read.editOpen = true; L.orb.read.amendOpen = false; orbReadFillCard(); rd.el.querySelector("textarea")?.focus(); }
        else if (b.dataset.readUnfold != null) { L.orb.read.unfolded = true; orbReadFillCard(); }
        else if (b.dataset.readFold != null) { L.orb.read.unfolded = false; L.orb.read.secEdit = -1; orbReadFillCard(); }
        else if (b.dataset.secEdit != null) { L.orb.read.secEdit = Number(b.dataset.secEdit); orbReadFillCard(); rd.el.querySelector("textarea[data-sec-ta]")?.focus(); }
        else if (b.dataset.secCancel != null) { L.orb.read.secEdit = -1; orbReadFillCard(); }
        else if (b.dataset.secSave != null) orbReadSecSave(Number(b.dataset.secSave));
        else if (b.dataset.readEcancel != null) { L.orb.read.editOpen = false; orbReadFillCard(); }
        else if (b.dataset.readEsave != null) orbReadEditSave();
      });
      rd.el.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !e.shiftKey && e.target.tagName === "TEXTAREA") { e.preventDefault(); orbReadAmendSend(); }
      });
    }
    if (!rd.prevEl || !rd.prevEl.isConnected) {
      // The rotating preview (Michael: "rotate them as a pattern card"): at
      // sign time the empty lectern quietly cycles the circling parts —
      // hover pauses it, a tap reopens that part.
      const pv = document.createElement("div");
      pv.className = "br7-readprev";
      pv.style.opacity = "0";
      J.stage.appendChild(pv);
      rd.prevEl = pv;
      pv.addEventListener("click", () => {
        const rd2 = L.orb?.read;
        if (rd2 && rd2.prevI >= 0) orbReadReopen(rd2.prevI);
      });
      pv.addEventListener("mouseenter", () => { const rd2 = L.orb?.read; if (rd2) rd2.prevHold = true; });
      pv.addEventListener("mouseleave", () => { const rd2 = L.orb?.read; if (rd2) rd2.prevHold = false; });
    }
    if (!rd.footEl || !rd.footEl.isConnected) {
      const ft = document.createElement("div");
      ft.className = "br7-readfoot";
      ft.style.opacity = "0";
      J.stage.appendChild(ft);
      rd.footEl = ft;
      ft.addEventListener("click", (e) => {
        if (e.target.closest("[data-read-auth]")) orbReadAuthorize();
        else if (e.target.closest("[data-read-continue]")) {
          L.ctx.closeWs();
          inlineClose();
          const cur = L.ctx.currentNodeId();
          const k = J.nodes.findIndex((nd) => nd.id === cur);
          if (k >= 0) setFocus(k);
        }
      });
      orbReadFootFill();
    }
    orbReadFillCard();
  }
  function orbReadFootFill() {
    const rd = L.orb?.read;
    if (!rd?.footEl) return;
    const esc = L.ctx.esc, t = L.ctx.t;
    rd.footEl.innerHTML = rd.record
      ? `<div class="br7-read-footline">${esc(t("braid_authored_whisper"))} · ${esc(t("read_foot_tap"))}</div>`
        + `<div class="br7-rev-acts">${resetButton(L.ctx, " br7-rev-ghost")}`
        + `<button type="button" class="br7-rev-sign" data-read-continue>${esc(t("braid_continue"))}</button></div>`
      : `<div class="br7-read-footline">${esc(t("read_foot"))}</div>`
        + `<div class="br7-rev-acts"><span class="br7-read-foottap">${esc(t("read_foot_tap"))}</span>`
        + `<button type="button" class="br7-rev-sign" data-read-auth>${esc(t("braid_authorize"))}</button></div>`;
    if (rd.record) wireReset(rd.footEl, L.node?.id);
  }
  function orbReadFillCard() {
    const o = L.orb, rd = o.read;
    const ctx = L.ctx, t = ctx.t, esc = ctx.esc;
    const c = rd.cards[rd.idx];
    if (!c || !rd.el) return;
    const eyebrow = c.portrait
      ? esc(L.node?.title ?? "")
      : `${esc(L.node?.title ?? "")} · ${esc(t("read_eyebrow", c.unit, rd.idx + 1, rd.cards.length))}`;
    const paras0 = (txt) => String(txt ?? "").split(/\n{2,}|\n/).map((x) => x.trim()).filter(Boolean)
      .map((x) => `<p>${esc(x)}</p>`).join("");
    const quote0 = (q) => `<div class="br7-read-quote"><span class="br7-read-qmark">“</span>`
      + `<span class="br7-read-qtext">${esc(q)}</span><span class="br7-read-qtag">${esc(t("read_yourwords"))}</span></div>`;
    const portraitBody = () => {
      let body = `<div class="br7-read-body">${paras0(c.portrait.summary)}</div>`;
      if (rd.unfolded) {
        body += c.portrait.secs.map((s) => {
          if (rd.secEdit === s.i) {
            return `<div class="br7-read-sec"><div class="br7-read-sectitle">${esc(s.title)}</div>`
              + `<textarea class="br7-sat-ta br7-read-eta" data-sec-ta="${s.i}" rows="6">${esc(s.text)}</textarea>`
              + `<div class="br7-sat-editacts"><button type="button" class="br7-rev-ghost" data-sec-cancel>${esc(t("pencil_cancel"))}</button>`
              + `<button type="button" class="br7-read-pill" data-sec-save="${s.i}">${esc(t("pencil_save"))}</button></div></div>`;
          }
          return `<div class="br7-read-sec"><div class="br7-read-sectitle">${esc(s.title)}`
            + ` <button type="button" class="br7-read-pencil" data-sec-edit="${s.i}" title="${esc(t("pencil_title"))}">✎</button></div>`
            + `<div class="br7-read-body">${paras0(s.text)}</div>` + s.quotes.map(quote0).join("") + `</div>`;
        }).join("")
          + `<div class="br7-read-foldrow"><button type="button" class="br7-rev-ghost" data-read-fold>${esc(t("read_fold"))}</button></div>`;
      } else {
        body += `<div class="br7-read-foldrow"><button type="button" class="br7-rev-ghost" data-read-unfold>${esc(t("read_unfold"))}</button></div>`;
      }
      return body;
    };
    if (rd.editOpen && c.editPath && !rd.amendPending) {
      // The pencil: the field's own words in a textarea — Save lands them
      // mechanically (edit_field), the re-presented card re-inks in place.
      rd.el.innerHTML = `<div class="br7-read-head"><div class="br7-rev-eyebrow">${eyebrow}</div></div>`
        + `<div class="br7-read-title">${esc(c.title)}</div>`
        + `<div class="br7-read-amend"><div class="br7-read-fence">${esc(t("pencil_title"))}</div>`
        + `<textarea class="br7-sat-ta br7-read-eta" data-epath="${esc(c.editPath)}" rows="9">${esc(c.editValue ?? "")}</textarea></div>`
        + `<div class="br7-read-acts"><button type="button" class="br7-rev-ghost" data-read-ecancel>${esc(t("pencil_cancel"))}</button>`
        + `<button type="button" class="br7-read-pill" data-read-esave>${esc(t("pencil_save"))}</button></div>`;
      return;
    }
    const canBack = rd.idx > 0 && rd.sats[rd.idx - 1]?.docked;
    rd.el.innerHTML = `<div class="br7-read-head">`
      + `<div class="br7-rev-eyebrow">${eyebrow}</div>`
      + `<span class="br7-read-headacts">`
      + (c.editPath && !rd.amendPending ? `<button type="button" class="br7-read-pencil" data-read-edit title="${esc(t("pencil_title"))}">✎</button>` : "")
      + (canBack ? `<button type="button" class="br7-rev-ghost" data-read-back>${esc(t("read_prev"))}</button>` : "")
      + `</span></div>`
      + `<div class="br7-read-title">${esc(c.title)}</div>`
      + (c.portrait ? portraitBody() : c.bodyHtml)
      + (rd.amendOpen
        ? `<div class="br7-read-amend"><div class="br7-read-fence">${esc(t("read_fence"))}</div>`
          + `<div class="br7-read-amendrow"><textarea class="br7-read-ta" rows="2" placeholder="${esc(t("read_amend_ph"))}"></textarea>`
          + `<button type="button" class="br7-read-up" data-read-send>↑</button></div></div>`
        : "")
      + `<div class="br7-read-acts">`
      + `<button type="button" class="br7-read-pill" data-read-confirm ${rd.amendPending ? "disabled" : ""}>${esc(t("read_noted"))}</button>`
      + (!rd.amendOpen ? `<button type="button" class="br7-rev-ghost" data-read-change ${rd.amendPending ? "disabled" : ""}>${esc(t("read_change"))}</button>` : "")
      + `</div>`;
  }
  function orbReadSizeCv() {
    const rd = L.orb?.read;
    if (!rd || !rd.cv || !J.stage) return;
    const W = J.stage.clientWidth, H = J.stage.clientHeight;
    rd.cv.width = Math.round(W * DPR);
    rd.cv.height = Math.round(H * DPR);
    rd.cv.style.width = W + "px";
    rd.cv.style.height = H + "px";
  }
  function orbReadCardW() {
    const o = L.orb;
    const W = J.stage.clientWidth;
    return Math.max(460, Math.min(620, W - (o.nodeStage?.x ?? 280) - 210 - 48));
  }
  function orbReadKnot() {
    const o = L.orb, rd = o.read;
    const W = J.stage.clientWidth, H = J.stage.clientHeight;
    const h = rd.el?.offsetHeight || 420;
    const cw = orbReadCardW();
    const cx = Math.min(o.nodeStage.x + 218, W - cw - 42);
    const cy = Math.max(88, Math.min(H - 140 - h, o.nodeStage.y - h * 0.42));
    return { cx, cy, kx: cx - 16, ky: cy + h * 0.38, h, cw };
  }
  function orbReadRing(a, rK) {
    const o = L.orb, rd = o.read;
    const rx = ORB_R * (rK ?? 1);
    const ex = Math.cos(a) * rx, ey = Math.sin(a) * rx * REV_SQ;
    return [o.nodeStage.x + rd.swayF + ex * Math.cos(REV_TILT) - ey * Math.sin(REV_TILT),
      o.nodeStage.y + ex * Math.sin(REV_TILT) + ey * Math.cos(REV_TILT), Math.sin(a)];
  }
  function orbReadTangent(a) {
    const dex = -Math.sin(a) * ORB_R, dey = Math.cos(a) * ORB_R * REV_SQ;
    const vx = dex * Math.cos(REV_TILT) - dey * Math.sin(REV_TILT), vy = dex * Math.sin(REV_TILT) + dey * Math.cos(REV_TILT);
    const l = Math.hypot(vx, vy) || 1;
    return [vx / l, vy / l];
  }
  function orbReadEmit(i, reopen) {
    const o = L.orb, rd = o?.read;
    if (!rd) return;
    rd.idx = i;
    rd.reopen = !!reopen;
    rd.amendOpen = false;
    rd.editOpen = false;
    orbReadFillCard();
    if (REDUCED) { rd.k = 1; rd.phase = "read"; return; }
    rd.phase = "emit";
    rd.emit = { t0: performance.now() };
  }
  function orbReadConfirm() {
    const o = L.orb, rd = o?.read;
    if (!rd || rd.phase !== "read" || rd.kAnim || rd.amendPending) return;
    rd.amendOpen = false;
    if (REDUCED) { rd.k = 0; orbReadDockNow(); return; }
    rd.kAnim = { t0: performance.now(), dir: -1 };
  }
  function orbReadDockNow() {
    const o = L.orb, rd = o.read;
    const sat = rd.sats[rd.idx];
    sat.docked = true;
    sat.noted = true;
    sat.angle = o.base + sat.slot;
    orbReadAfterDock(rd.idx);
  }
  function orbReadAfterDock(i) {
    const o = L.orb, rd = o.read;
    // Next is the first still-uncircling card after this one, wrapping — a
    // Previous detour leaves a later card waiting, and it must still arrive.
    let next = -1;
    for (let s = 1; s <= rd.cards.length; s++) {
      const j = (i + s) % rd.cards.length;
      if (!rd.sats[j].docked) { next = j; break; }
    }
    if (next < 0) {
      if (!rd.footOn) { rd.footOn = true; rd.phase = "foot"; }
      else rd.phase = "idle";
    } else {
      L.timers.push(setTimeout(() => orbReadEmit(next, false), REDUCED ? 0 : 350));
    }
  }
  function orbReadReopen(i) {
    const o = L.orb, rd = o?.read;
    if (!rd || i < 0 || i >= rd.cards.length) return;
    const sat = rd.sats[i];
    if (!sat.docked || rd.infall || o.auth) return;
    if (rd.kAnim || rd.emit || rd.dockFly || rd.launch) return;
    if (rd.phase === "read") {
      // Mid-read (← Previous, or a dot tapped past the open card): swap in
      // place — the lectern holds, only the ink changes. A card that has
      // already been noted returns to the orbit on its own (browsing never
      // empties the ring); only a first-pass unread card stays pending, and
      // the after-dock walk comes back for it.
      if (i === rd.idx) return;
      const cur = rd.sats[rd.idx];
      if (cur && !cur.docked && cur.noted) { cur.docked = true; cur.angle = o.base + cur.slot; }
      sat.docked = false;
      rd.footOn = false;
      rd.idx = i;
      rd.reopen = true;
      rd.amendOpen = false;
      rd.editOpen = false;
      orbReadFillCard();
      rd.el?.animate([{ opacity: 1 }, { opacity: 0.25 }, { opacity: 1 }], { duration: 480, easing: "ease-in-out" });
      return;
    }
    sat.docked = false;
    rd.footOn = false;
    rd.idx = i;
    rd.reopen = true;
    rd.amendOpen = false;
    rd.editOpen = false;
    orbReadFillCard();
    if (REDUCED) { rd.k = 1; rd.phase = "read"; return; }
    const p0 = orbReadRing(sat.angle);
    const tg = orbReadTangent(sat.angle);
    rd.launch = { t0: performance.now(), p0: [p0[0], p0[1]], c: [p0[0] + tg[0] * 90, p0[1] + tg[1] * 90] };
    rd.phase = "launch";
  }
  function orbReadSecSave(i) {
    const o = L.orb, rd = o?.read;
    const c = rd?.cards[rd.idx];
    if (!rd || !c?.portrait) return;
    const ta = rd.el?.querySelector(`textarea[data-sec-ta="${i}"]`);
    const v = ta && ta.value.trim();
    const sec = c.portrait.secs.find((s) => s.i === i);
    rd.secEdit = -1;
    if (!v || !sec || v === sec.text.trim()) return orbReadFillCard();
    if (!L.ctx.wsSend({ type: "review_action", action: "edit_field", path: `movements.${i}.text`, value: v })) return inlineConnLost();
    rd.amendPending = true; // released by the re-presented draft (summary refreshed too)
    satOn(); // the miniature re-derives — the rings carry the wait
    orbReadFillCard();
  }
  function orbReadEditSave() {
    const o = L.orb, rd = o?.read;
    const c = rd?.cards[rd.idx];
    if (!rd || !c?.editPath) return;
    const ta = rd.el?.querySelector("textarea[data-epath]");
    const v = ta && ta.value.trim();
    rd.editOpen = false;
    if (!v || v === String(c.editValue ?? "")) return orbReadFillCard();
    if (!L.ctx.wsSend({ type: "review_action", action: "edit_field", path: c.editPath, value: v })) return inlineConnLost();
    rd.amendPending = true; // released by the re-presented draft
    orbReadFillCard();
  }
  function orbReadAmendSend() {
    const o = L.orb, rd = o?.read;
    if (!rd || rd.amendPending) return;
    const ta = rd.el?.querySelector("textarea");
    const text = ta && ta.value.trim();
    if (!text) return;
    const c = rd.cards[rd.idx];
    if (!L.ctx.wsSend({ type: "review_action", action: "feedback", text, path: c.path })) return inlineConnLost();
    rd.amendOpen = false;
    rd.amendPending = true;
    satOn(); // the Saturn rings carry the fenced re-compose
    orbReadFillCard();
  }
  function orbReadAuthorize() {
    const o = L.orb, rd = o?.read;
    if (!rd || !rd.footOn) return;
    if (!L.ctx.wsSend({ type: "review_action", action: "authorize" })) return inlineConnLost();
    orbReadSealStart();
  }
  function orbReadSealStart() {
    const o = L.orb, rd = o?.read;
    if (!rd || rd.infall) return;
    rd.footOn = false;
    rd.phase = "sealing";
    if (rd.footEl) { rd.footEl.style.opacity = "0"; rd.footEl.style.pointerEvents = "none"; }
    if (REDUCED) {
      rd.sats.forEach((s) => { s.gone = true; });
      o.auth = true;
      o.authT = performance.now();
      rd.absorbed = true;
      if (rd.sealDone) orbReadFinish();
      return;
    }
    rd.infall = { t0: performance.now() };
  }
  function orbReadSealDone() {
    const rd = L.orb?.read;
    if (!rd) { orbAuthorize(); inlineSeal(); return; }
    rd.sealDone = true;
    orbReadSealStart(); // idempotent — covers an authorize from outside the field
    if (rd.absorbed) orbReadFinish();
  }
  function orbReadFinish() {
    orbReadTeardown();
    inlineSeal();
  }
  function orbReadTeardown() {
    const o = L.orb, rd = o?.read;
    if (!rd) return;
    rd.el?.remove();
    rd.footEl?.remove();
    rd.prevEl?.remove();
    rd.cv?.remove();
    o.read = null;
    J.frame?.classList.remove("br7-revout");
    J.stage?.classList.remove("br7-revfield");
  }
  /* Per-frame: state advance + the sanctioned card/foot writes + the canvas
   * pass (orbit line, dots with roman numerals, the flying dot, the count). */
  function orbReadStep(ts, dt, amp) {
    const o = L.orb, rd = o.read;
    if (!rd) return;
    rd.swayF += (amp - rd.swayF) * 0.12;
    const K = orbReadKnot();
    // card scale
    if (rd.kAnim) {
      const dur = rd.kAnim.dir > 0 ? 520 : 420;
      const t = Math.max(0, Math.min(1, (ts - rd.kAnim.t0) / dur));
      rd.k = rd.kAnim.dir > 0 ? 1 - Math.pow(1 - t, 3) : 1 - Math.pow(t, 2.2);
      if (t >= 1) {
        const dir = rd.kAnim.dir;
        rd.k = dir > 0 ? 1 : 0;
        rd.kAnim = null;
        if (dir > 0) rd.phase = "read";
        else {
          rd.dockFly = { t0: ts, i: rd.idx, p0: [K.kx + 8, K.ky], reopen: rd.reopen };
          rd.phase = "dock";
        }
      }
    }
    if (rd.emit) {
      const t = Math.max(0, Math.min(1, (ts - rd.emit.t0) / 560)), e = 1 - Math.pow(1 - t, 3);
      rd.emitP = [o.nodeStage.x + rd.swayF + (K.kx - o.nodeStage.x) * e, o.nodeStage.y + (K.ky - o.nodeStage.y) * e, t];
      if (t >= 1) { rd.emit = null; rd.emitP = null; rd.kAnim = { t0: ts, dir: 1 }; }
    }
    if (rd.launch) {
      const Lc = rd.launch, t = Math.max(0, Math.min(1, (ts - Lc.t0) / 750)), e = t * t * (3 - 2 * t), u = 1 - e;
      rd.launchP = [u * u * Lc.p0[0] + 2 * u * e * Lc.c[0] + e * e * K.kx, u * u * Lc.p0[1] + 2 * u * e * Lc.c[1] + e * e * K.ky];
      if (t >= 1) { rd.launch = null; rd.launchP = null; rd.kAnim = { t0: ts, dir: 1 }; }
    }
    if (rd.dockFly) {
      const D = rd.dockFly, t = Math.max(0, Math.min(1, (ts - D.t0) / 1100)), e = t * t * (3 - 2 * t), u = 1 - e;
      const sat = rd.sats[D.i];
      const tgt = orbReadRing(o.base + sat.slot);
      const tg = orbReadTangent(o.base + sat.slot);
      const cx2 = tgt[0] - tg[0] * 110, cy2 = tgt[1] - tg[1] * 110;
      rd.dockP = [u * u * D.p0[0] + 2 * u * e * cx2 + e * e * tgt[0], u * u * D.p0[1] + 2 * u * e * cy2 + e * e * tgt[1]];
      if (t >= 1) {
        sat.docked = true;
        sat.noted = true;
        sat.angle = o.base + sat.slot;
        rd.dockFly = null;
        rd.dockP = null;
        orbReadAfterDock(D.i);
      }
    }
    let rK = 1;
    if (rd.infall) {
      const t = Math.max(0, Math.min(1, (ts - rd.infall.t0) / 1500)), e = t * t;
      rK = 1 - e * 0.855;
      if (t >= 1) {
        rd.infall = null;
        rd.sats.forEach((s) => { s.gone = true; });
        o.auth = true;
        o.authT = ts;
        o.nameUp = false;
        rd.absorbed = true;
        if (rd.sealDone) { orbReadFinish(); return; }
      }
    }
    // ---- DOM writes (pointer-inert unless reading) ----
    if (rd.el) {
      if (rd.k <= 0) rd.el.style.transform = "scale(0)";
      // Sway fades out with scale: the forming card breathes with the node,
      // the page at reading scale sits still (long text must not sway).
      else rd.el.style.transform = `translate(${(K.cx + rd.swayF * (1 - rd.k)).toFixed(1)}px, ${K.cy.toFixed(1)}px) scale(${(0.012 + 0.988 * rd.k).toFixed(4)})`;
      rd.el.style.width = K.cw + "px";
      rd.el.style.pointerEvents = rd.phase === "read" ? "auto" : "none";
    }
    if (rd.prevEl) {
      const showPrev = rd.footOn && (rd.phase === "foot" || rd.phase === "idle") && !rd.infall;
      if (showPrev) {
        // The carousel (Michael): the orbit itself turns the pages — the
        // part passing the ring's right side reads full-size at the lectern,
        // exactly as it did while being confirmed, minus the buttons. Hover
        // pins the page; a tap reopens the part for real.
        let sel = -1, bx = -1e9;
        rd.sats.forEach((s, i) => {
          if (!s.docked || s.gone) return;
          const [x] = orbReadRing(s.angle);
          if (x > bx) { bx = x; sel = i; }
        });
        if (sel >= 0) {
          if (rd.prevHold && rd.prevI >= 0 && rd.sats[rd.prevI]?.docked) sel = rd.prevI;
          else if (rd.prevI >= 0 && sel !== rd.prevI && rd.sats[rd.prevI]?.docked) {
            const cx3 = orbReadRing(rd.sats[rd.prevI].angle)[0];
            if (bx < cx3 + 8) sel = rd.prevI; // hysteresis — no flutter at the crossing
          }
          if (sel !== rd.prevI) { rd.prevI = sel; rd.prevInk = true; }
          if (rd.prevInk) {
            rd.prevInk = false;
            const c = rd.cards[rd.prevI];
            const esc = L.ctx.esc, t = L.ctx.t;
            const paras2 = (txt) => String(txt ?? "").split(/\n{2,}|\n/).map((x) => x.trim()).filter(Boolean)
              .map((x) => `<p>${esc(x)}</p>`).join("");
            rd.prevEl.innerHTML = `<div class="br7-read-head"><div class="br7-rev-eyebrow">${esc(L.node?.title ?? "")}${c.portrait ? "" : ` · ${esc(t("read_eyebrow", c.unit, rd.prevI + 1, rd.cards.length))}`}</div></div>`
              + `<div class="br7-read-title">${esc(c.title)}</div>`
              + (c.portrait ? `<div class="br7-read-body">${paras2(c.portrait.summary)}</div>` : c.bodyHtml)
              + `<div class="br7-readprev-tap">${esc(t("read_foot_tap"))}</div>`;
            rd.prevEl.animate?.([{ opacity: 0.15 }, { opacity: 1 }], { duration: 450, easing: "ease-out" });
          }
          // the lectern's own place and width — the same card, already turning
          const W4 = J.stage.clientWidth, H4 = J.stage.clientHeight;
          const cw4 = orbReadCardW();
          const h4 = rd.prevEl.getBoundingClientRect().height || 320;
          rd.prevEl.style.width = cw4 + "px";
          rd.prevEl.style.left = Math.min(o.nodeStage.x + 218, W4 - cw4 - 42).toFixed(1) + "px";
          rd.prevEl.style.top = Math.max(88, Math.min(H4 - 160 - h4, o.nodeStage.y - h4 * 0.42)).toFixed(1) + "px";
          rd.prevEl.style.opacity = "1";
          rd.prevEl.style.pointerEvents = "auto";
        }
      } else {
        rd.prevEl.style.opacity = "0";
        rd.prevEl.style.pointerEvents = "none";
        rd.prevI = -1;
      }
    }
    if (rd.footEl) {
      // Same place as every other sign: bottom center (the rev foot's spot).
      const W3 = J.stage.clientWidth, H3 = J.stage.clientHeight;
      const fx = Math.max(264, Math.min(o.nodeStage.x, W3 - 264));
      const fh3 = rd.footEl.getBoundingClientRect().height || 100;
      rd.footEl.style.left = (fx - 240).toFixed(1) + "px";
      rd.footEl.style.top = (H3 - 18 - fh3).toFixed(1) + "px";
      rd.footEl.style.opacity = rd.footOn ? "1" : "0";
      rd.footEl.style.pointerEvents = rd.footOn ? "auto" : "none";
    }
    orbReadDraw(ts, dt, rK);
  }
  function orbReadDraw(ts, dt, rK) {
    const o = L.orb, rd = o.read;
    if (!rd.cv) return;
    if (rd.cv.width !== Math.round(J.stage.clientWidth * DPR)) orbReadSizeCv();
    const g = rd.cv.__g || (rd.cv.__g = rd.cv.getContext("2d"));
    const p = J.paint || {};
    const W = J.stage.clientWidth, H = J.stage.clientHeight;
    g.setTransform(DPR, 0, 0, DPR, 0, 0);
    g.clearRect(0, 0, W, H);
    const ink = pcss(p.ink2, 1);
    const cx0 = o.nodeStage.x + rd.swayF, cy0 = o.nodeStage.y;
    rd.orbA += ((rd.sats.some((s) => s.docked && !s.gone) || rd.dockFly ? 1 : 0) - rd.orbA) * 0.045;
    if (rd.orbA > 0.02) {
      g.save();
      g.translate(cx0, cy0);
      g.rotate(REV_TILT);
      g.strokeStyle = pcss(p.ink2, 0.11 * rd.orbA);
      g.lineWidth = 1;
      g.beginPath(); g.ellipse(0, 0, ORB_R * rK, ORB_R * rK * REV_SQ, 0, 0, 7); g.stroke();
      g.restore();
    }
    rd.hitR = [];
    rd.sats.forEach((sat, i) => {
      if (!sat.docked || sat.gone) return;
      if (rd.infall) sat.angle += dt * (6.283 / 9000) * 1.5 * Math.min(12, 1 / (rK * rK)); // energy-gaining infall — see the rev collapse note
      else sat.angle = o.base + sat.slot;
      const [x, y, sn] = orbReadRing(sat.angle, rK);
      const a = sn < -0.12 ? 0.3 : 1, hovered = rd.hover === i;
      g.save();
      g.globalAlpha = a;
      g.beginPath(); g.arc(x, y, hovered ? 4.2 : 3, 0, 7);
      g.fillStyle = ink;
      g.fill();
      const onEntry = x > cx0;
      const thr = onEntry ? 0.7 : 0.15, ramp = onEntry ? 0.25 : 0.3;
      let labA = Math.max(0, Math.min(1, (sn - thr) / ramp));
      if (rd.hover >= 0) labA = hovered ? 1 : 0;
      if (labA > 0.02 && !rd.infall) {
        g.globalAlpha = a * labA;
        g.font = "700 10px Karla, Manrope, sans-serif";
        g.textAlign = "left";
        g.textBaseline = "middle";
        g.shadowColor = pcss(p.ts1, 1);
        g.shadowBlur = 8;
        g.fillStyle = ink;
        g.fillText((READ_NUM[i] ?? String(i + 1)) + (hovered ? " · " + (rd.cards[i]?.title ?? "") : ""), x + 11, y);
        g.shadowBlur = 0;
      }
      g.restore();
      rd.hitR[i] = rd.infall || o.auth ? [] : [x - 13, y - 13, x + 13, y + 13];
    });
    const fly = rd.emitP || rd.dockP || rd.launchP;
    if (fly) {
      let r = 5;
      if (rd.emitP) r = 2 + 3.5 * Math.min(1, rd.emitP[2] * 1.6);
      g.beginPath(); g.arc(fly[0], fly[1], r, 0, 7);
      g.fillStyle = ink;
      g.fill();
    }
    if (o.authT) {
      const el = ts - o.authT;
      const pigTok = livePaintColor("var(--pig)");
      if (el < 1900) for (let k = 0; k < 2; k++) {
        const pr = Math.max(0, Math.min(1, (el - k * 300) / 1600));
        if (pr <= 0 || pr >= 1) continue;
        g.beginPath(); g.arc(cx0, cy0, 26 + pr * 130, 0, 7);
        g.strokeStyle = pcss(pigTok, (1 - pr) * 0.4);
        g.lineWidth = 1.4;
        g.stroke();
      }
    }
    const n = rd.sats.filter((s) => s.docked && !s.gone).length;
    if (n > 0 && !o.auth) {
      g.font = "700 9.5px Karla, Manrope, sans-serif";
      g.textAlign = "center";
      g.textBaseline = "alphabetic";
      g.fillStyle = pcss(p.ink2, 0.55);
      g.fillText(L.ctx.t("read_circling", n, rd.cards.length), cx0, cy0 + ORB_R * REV_SQ + 34);
    }
  }
  function orbReadHover() {
    const o = L.orb, rd = o?.read;
    if (!rd) return false;
    let hit = -1;
    if (J.mx !== undefined && !rd.infall && !o.auth) {
      for (let i = 0; i < rd.sats.length; i++) {
        const b = rd.hitR[i];
        if (b && b.length && J.mx >= b[0] && J.mx <= b[2] && J.my >= b[1] && J.my <= b[3]) { hit = i; break; }
      }
    }
    if (hit !== rd.hover) {
      rd.hover = hit;
      J.stage.style.cursor = hit >= 0 ? "pointer" : "";
    }
    return true;
  }
  function orbRevNameA() {
    const r = L.orb?.rev;
    return r ? Math.max(0, 1 - r.K * 1.6) : 1;
  }
  function orbRevNoteSend() {
    const r = L.orb?.rev;
    const ta = r?.els.foot?.querySelector("textarea[data-rev-notetext]");
    const text = ta && ta.value.trim();
    if (!r || !text) return;
    if (!L.ctx.wsSend({ type: "review_action", action: "feedback", text, path: "candidates" })) return inlineConnLost();
    r.noteOpen = false;
    orbRevBuildDom();
  }
  /* The pencil at review: the card's own words become textareas in place;
   * Save sends mechanical edit_field sets — the user's typed words land
   * exactly where they live, no model in the loop. */
  function orbRevEditOpen(key) {
    const o = L.orb, r = o?.rev;
    if (!r || r.phase !== "reading") return;
    const c = r.content?.cards.find((x) => x.key === key);
    const el = r.els.cards[key];
    if (!c || !c.edits?.length || !el) return;
    if (!L.ctx.wsLive()) return inlineConnLost();
    const esc = L.ctx.esc, t = L.ctx.t;
    r.editKey = key;
    el.innerHTML = `<div class="br7-rev-eyebrow">${esc(t("pencil_title"))}</div>`
      + c.edits.map((ed) => `<div class="br7-sat-line">${ed.label ? `<b>${esc(ed.label)}</b>` : ""}`
        + `<textarea class="br7-sat-ta" data-path="${esc(ed.path)}" rows="${ed.rows ?? 2}">${esc(ed.value)}</textarea></div>`).join("")
      + `<div class="br7-sat-editacts"><button type="button" class="br7-rev-ghost" data-rev-ecancel>${esc(t("pencil_cancel"))}</button>`
      + `<button type="button" class="br7-read-pill" data-rev-esave>${esc(t("pencil_save"))}</button></div>`;
    el.querySelector("textarea")?.focus();
  }
  function orbRevEditClose(key, save) {
    const o = L.orb, r = o?.rev;
    if (!r || r.editKey !== key) return;
    const c = r.content?.cards.find((x) => x.key === key);
    const el = r.els.cards[key];
    if (save && c && el) {
      const byPath = Object.fromEntries((c.edits ?? []).map((ed) => [ed.path, ed.value]));
      let sent = false;
      for (const ta of el.querySelectorAll("textarea[data-path]")) {
        const path = ta.dataset.path, v = ta.value.trim();
        if (!path || !v || v === String(byPath[path] ?? "")) continue;
        if (!L.ctx.wsSend({ type: "review_action", action: "edit_field", path, value: v })) return inlineConnLost();
        sent = true;
      }
      if (sent) { r.rePulseT = performance.now(); r.rePulseN = key; }
    }
    r.editKey = null;
    if (el && c) {
      el.innerHTML = c.html + (c.edits?.length
        ? `<button type="button" class="br7-rev-pencil" data-rev-edit title="${L.ctx.esc(L.ctx.t("pencil_title"))}">✎</button>` : "");
    }
  }
  function orbRevAmend() {
    const o = L.orb, r = o?.rev;
    if (!r || r.phase !== "reading") return;
    if (!L.ctx.wsLive()) return inlineConnLost();
    // One state at a time (Michael): amend rolls the field back to the chat
    // state — presentation torn down, dots back on the base orbit — and the
    // amended draft presents afresh when it arrives.
    for (const n of r.ns) {
      const s = o.sats[n];
      if (!s) continue;
      s.launch = null; s.anim = null; s.k = 0; s.boardFrom = null; s.boardT0 = 0;
      s.slot = s.angle - o.base;
    }
    orbRevTeardown();
    L.composerMode = "amend";
    inlineCompose(true, L.ctx.t("amend_placeholder"));
  }
  function orbRevAuthorize() {
    const o = L.orb, r = o?.rev;
    if (!r || (r.phase !== "reading" && r.phase !== "amending")) return;
    const m = { type: "review_action", action: "authorize" };
    if (r.payload?.mode === "candidates") m.value = L.review?.currentText ?? r.payload.candidates?.[0] ?? "";
    if (!L.ctx.wsSend(m)) return inlineConnLost();
    orbRevSealStart();
  }
  /* The four-beat seal: fold → board the wide ring (tangent-matched, ordered
   * insertion, pure prograde) → circle → the ring comes home → infall. */
  function orbRevSealStart() {
    const o = L.orb, r = o?.rev;
    if (!r || r.phase === "sealing") return;
    r.phase = "sealing";
    r.footOn = false;
    r.chatHidden = true;
    J.frame?.classList.add("br7-revout");
    if (r.els.foot) { r.els.foot.style.opacity = "0"; r.els.foot.style.pointerEvents = "none"; }
    const N = r.ns.length;
    const hasPlq = !!r.els.plaque;
    // Slots are assigned up front — ordered insertion, left→right along the
    // upper arc, even-family spacing in chronology order — and each dot banks
    // onto the wide ring the moment its OWN card has folded, so the
    // constellation never stands still while the orbit transforms.
    const M = N + (hasPlq ? 1 : 0);
    const a0 = Math.PI + 0.35;
    const step = 6.283 / Math.max(1, M);
    r.ns.forEach((n, i) => {
      const s = o.sats[n];
      if (s) { s.angle = a0 + i * step; s.slot = s.angle - o.base; s.boardT0 = 0; }
    });
    if (hasPlq) r.plaqueDot = { angle: a0 + N * step, slot: a0 + N * step - o.base, boardT0: 0 };
    r.ns.forEach((n, i) => {
      L.timers.push(setTimeout(() => {
        const s = L.orb?.sats[n];
        if (s) s.anim = { t0: performance.now(), dir: -1 };
      }, 400 + i * 140));
      L.timers.push(setTimeout(() => {
        const r2 = L.orb?.rev, s = L.orb?.sats[n];
        if (!r2 || !s) return;
        s.boardFrom = r2.dotP[n] ? [r2.dotP[n][0], r2.dotP[n][1]] : null;
        s.boardT0 = performance.now();
        r2.orbitCatch = "wide";
      }, 400 + i * 140 + 430));
    });
    if (hasPlq) {
      L.timers.push(setTimeout(() => { if (L.orb?.rev) L.orb.rev.plaqueAnim = { t0: performance.now() }; }, 400 + N * 140));
      L.timers.push(setTimeout(() => {
        const r2 = L.orb?.rev;
        if (!r2 || !r2.plaqueDot) return;
        const pb = r2.curB.p;
        if (pb) r2.dotP.p = [pb.x + (r2.lastPlqW || 320) / 2, pb.y + 70, 1];
        r2.plaqueDot.boardFrom = r2.dotP.p ? [r2.dotP.p[0], r2.dotP.p[1]] : null;
        r2.plaqueDot.boardT0 = performance.now();
        r2.orbitCatch = "wide";
      }, 400 + N * 140 + 430));
    }
    const lastBoard = 400 + (hasPlq ? N : Math.max(0, N - 1)) * 140 + 430;
    L.timers.push(setTimeout(() => {
      const r2 = L.orb?.rev;
      if (!r2) return;
      r2.shrinkT0 = performance.now();
      r2.shrinkK0 = r2.K;
      r2.orbitCatch = "shrink";
    }, lastBoard + 1100 + 1500));
    L.timers.push(setTimeout(() => {
      const o2 = L.orb;
      if (!o2?.rev) return;
      o2.collapse = { t0: performance.now() }; // the existing infall + absorb take it home
    }, lastBoard + 1100 + 1500 + 2000));
  }
  function orbRevSealDone() {
    const r = L.orb?.rev;
    if (!r) { orbAuthorize(); inlineSeal(); return; }
    r.sealDone = true;
    orbRevSealStart(); // idempotent — covers an authorize that came from outside the field
    if (r.absorbed) orbRevFinish();
  }
  function orbRevFinish() {
    orbRevTeardown();
    inlineSeal();
  }
  function orbRevTeardown() {
    const o = L.orb, r = o?.rev;
    if (!r) return;
    for (const el of Object.values(r.els.cards)) el?.remove();
    r.els.plaque?.remove();
    r.els.foot?.remove();
    r.els.picker?.remove();
    r.cv?.remove();
    o.rev = null;
    J.frame?.classList.remove("br7-revout");
    J.stage?.classList.remove("br7-revfield");
  }
  /* Per-frame rev machinery: state advance + the sanctioned pointer-inert
   * DOM writes + the full-stage canvas pass. Called from orbStep. */
  function orbRevStep(ts, dt, amp) {
    const o = L.orb, r = o.rev;
    if (!r) return;
    r.K += (1 - r.K) * 0.04;
    r.swayF += (amp - r.swayF) * 0.12;
    const LY = orbRevLayout();
    if (!LY) return;
    const rK = o.orbK;
    const pull = Math.max(0, Math.min(1, (1 - o.orbK) / 0.855));
    // prograde burn while any dot still waits for its departure window
    const launching = r.K > 0.02 && !o.collapse && !r.orbitCatch
      && r.ns.some((n) => { const s = o.sats[n]; return s && !s.launch && (s.k ?? 0) <= 0 && !s.anim; });
    r.launchMul += ((launching ? 3.6 : 1) - r.launchMul) * 0.05;
    if (r.orbitCatch === "shrink") {
      const t = Math.min(1, (ts - r.shrinkT0) / 1700), e = t * t * (3 - 2 * t);
      r.K = r.shrinkK0 * (1 - e);
    }
    const dots = [...r.ns.map((n) => ({ key: n, s: o.sats[n] })), ...(r.plaqueDot ? [{ key: "p", s: r.plaqueDot }] : [])];
    dots.forEach(({ key, s }, i) => {
      if (!s) return;
      if (s.anim) {
        const t = Math.max(0, Math.min(1, (ts - s.anim.t0) / (s.anim.dir > 0 ? 520 : 420)));
        s.k = s.anim.dir > 0 ? 1 - Math.pow(1 - t, 3) : 1 - Math.pow(t, 2.2);
        s.animT = t;
        if (t >= 1) {
          s.k = s.anim.dir > 0 ? 1 : 0;
          s.anim = null;
          // the pattern waits for the full row, the foot for the pattern
          if (s.k >= 1 && !r.plaqueOn && r.phase === "reading"
            && r.ns.every((n) => (o.sats[n]?.k ?? 0) >= 1)) {
            L.timers.push(setTimeout(() => { if (L.orb?.rev) L.orb.rev.plaqueOn = true; }, 300));
            L.timers.push(setTimeout(() => {
              const r2 = L.orb?.rev;
              if (r2 && (r2.phase === "reading" || r2.phase === "amending")) r2.footOn = true;
            }, 1100));
          }
        }
      }
      if (key === "p" && !s.boardT0 && !o.collapse) return; // the plaque has no dot until it boards
      if (r.K > 0.02 && !o.collapse && !r.orbitCatch) {
        // departure: burn prograde, leave at the window (the ring's left
        // point, where motion runs upward) — never reversing
        if (!r.depT0) r.depT0 = ts;
        const kn = LY.knots[key] || { x: o.nodeStage.x, y: o.nodeStage.y };
        if (!s.launch) {
          const aPrev = s.angle;
          if (!REDUCED) s.angle += dt * (6.283 / 14000) * o.orbMul * r.launchMul;
          const op = orbRevMix(s.angle, r.K, 1, 0);
          r.dotP[key] = op;
          const m = (x) => ((x % 6.283) + 6.283) % 6.283;
          if (REDUCED || (ts - r.depT0 > 200 && m(aPrev) < Math.PI && m(s.angle) >= Math.PI)) {
            const tg = orbRevTangent(s.angle, r.K);
            s.launch = { t0: ts, p0: [op[0], op[1]], c: [op[0] + tg[0] * 130, op[1] + tg[1] * 130] };
          }
        } else {
          const lt = Math.min(1, (ts - s.launch.t0) / (REDUCED ? 1 : 950));
          const e = lt * lt * (3 - 2 * lt), u = 1 - e;
          const tx3 = kn.x + r.swayF, ty3 = kn.y;
          r.dotP[key] = [
            u * u * s.launch.p0[0] + 2 * u * e * s.launch.c[0] + e * e * tx3,
            u * u * s.launch.p0[1] + 2 * u * e * s.launch.c[1] + e * e * ty3, 1];
          if (lt >= 1 && !s.anim && (s.k ?? 0) < 1 && (r.phase === "reading" || r.phase === "amending")) {
            s.anim = { t0: ts, dir: 1 };
          }
        }
      } else {
        r.depT0 = 0;
        if (r.orbitCatch && !o.collapse && !s.boardT0) {
          // its card is still folding — the dot holds its knot until it banks
          const kn = LY.knots[key] || { x: o.nodeStage.x, y: o.nodeStage.y };
          r.dotP[key] = [kn.x + r.swayF, kn.y, 1];
          return;
        }
        // Michael's infall physics: the dot GAINS kinetic energy falling
        // in — angular momentum conserved, so tangential speed rises ∝ 1/r
        // and angular speed ∝ 1/r², from a 1.5× kick at the plunge. The cap
        // only tames the final blur into the sphere.
        if (o.collapse) s.angle += dt * (6.283 / 9000) * 1.5 * Math.min(12, 1 / (rK * rK));
        else if (r.orbitCatch) s.angle += dt * (6.283 / 9000) * o.orbMul; // alive through the transform, seamless into the absorption — pure forward, never a backward sweep
        else s.angle += (o.base + s.slot - s.angle) * 0.08;
        const tp = orbRevMix(s.angle, r.K, rK, pull);
        let tx2 = tp[0], ty2 = tp[1];
        if (r.orbitCatch === "wide" && s.boardFrom) {
          // tangent-matched insertion: arrive moving WITH the ring
          const tb = Math.max(0, Math.min(1, (ts - (s.boardT0 || ts)) / 1100));
          const eb = tb * tb * (3 - 2 * tb), u = 1 - eb;
          const tg = orbRevTangent(s.angle, r.K);
          const cxp = tp[0] - tg[0] * 110, cyp = tp[1] - tg[1] * 110;
          tx2 = u * u * s.boardFrom[0] + 2 * u * eb * cxp + eb * eb * tp[0];
          ty2 = u * u * s.boardFrom[1] + 2 * u * eb * cyp + eb * eb * tp[1];
        }
        const cur = r.dotP[key];
        // A boarded dot RIDES the ring — exact position, no trailing lerp:
        // easing here made satellites lag behind the transforming orbit.
        const snap = (r.orbitCatch || o.collapse) && (!s.boardFrom || ts - (s.boardT0 || 0) >= 1100);
        r.dotP[key] = !cur || snap ? [tx2, ty2, tp[2]]
          : [cur[0] + (tx2 - cur[0]) * 0.12, cur[1] + (ty2 - cur[1]) * 0.12, tp[2]];
      }
    });
    // ---- sanctioned DOM writes: pointer-inert cards + plaque + foot ----
    const overlaying = !r.chatHidden && r.K > 0.5;
    r.ns.forEach((n) => {
      const el = r.els.cards[n];
      const s = o.sats[n];
      if (!el || !s) return;
      const B = LY.boxes[n];
      const k = s.k ?? 0;
      if (k <= 0 || !B) { el.style.transform = "scale(0)"; delete r.curB[n]; return; }
      let cb = r.curB[n];
      if (!cb || k < 0.02) cb = r.curB[n] = { x: B.x, y: B.y };
      else { cb.x += (B.x - cb.x) * 0.14; cb.y += (B.y - cb.y) * 0.14; }
      let sc = 0.012 + 0.988 * k;
      if (r.rePulseT && n === r.rePulseN && ts - r.rePulseT < 500) {
        sc *= 1 - 0.05 * Math.sin(Math.PI * (ts - r.rePulseT) / 500);
      }
      el.style.width = B.w + "px";
      // Sway fades out as the card reaches reading scale — text sits still.
      el.style.transform = `translate(${(cb.x + r.swayF * (1 - k)).toFixed(1)}px, ${cb.y.toFixed(1)}px) scale(${sc.toFixed(4)})`;
      el.style.opacity = overlaying ? "0.3" : "1";
      el.style.pointerEvents = r.phase === "reading" && k >= 0.99 && !overlaying ? "auto" : "none";
    });
    if (r.els.picker) {
      const k1 = o.sats[r.ns[0]]?.k ?? 0;
      const cb = r.curB[r.ns[0]], B = LY.boxes[r.ns[0]];
      const on = cb && B && k1 > 0.02 && r.phase !== "sealing";
      if (on) {
        r.els.picker.style.width = B.w + "px";
        r.els.picker.style.transform = `translate(${(cb.x + r.swayF * (1 - k1)).toFixed(1)}px, ${(cb.y + B.h + 14).toFixed(1)}px)`;
        r.els.picker.style.opacity = (k1 * (overlaying ? 0.3 : 1)).toFixed(3);
      } else r.els.picker.style.opacity = "0";
      r.els.picker.style.pointerEvents = on && !overlaying ? "auto" : "none";
    }
    if (r.els.plaque && LY.plq) {
      r.plaqueK += (((r.phase === "reading" || r.phase === "amending") && r.plaqueOn ? 1 : 0) - r.plaqueK) * 0.055;
      let pb = r.curB.p;
      if (!pb || r.plaqueK < 0.05) pb = r.curB.p = { x: LY.plq.x, y: LY.plq.y };
      else { pb.x += (LY.plq.x - pb.x) * 0.14; pb.y += (LY.plq.y - pb.y) * 0.14; }
      r.lastPlqW = LY.plq.w;
      let psc = 1, pop = r.plaqueK * (overlaying ? 0.3 : 1);
      if (r.plaqueAnim) {
        const t = Math.max(0, Math.min(1, (ts - r.plaqueAnim.t0) / 420));
        psc = 1 - Math.pow(t, 2.2) * 0.988;
        pop = Math.max(pop, 1 - t * 0.2);
        if (t >= 1) pop = 0;
      }
      r.els.plaque.style.width = LY.plq.w + "px";
      r.els.plaque.style.transform = `translate(${(pb.x + r.swayF * (1 - r.plaqueK)).toFixed(1)}px, ${(pb.y + (1 - r.plaqueK) * 12).toFixed(1)}px) scale(${psc.toFixed(4)})`;
      r.els.plaque.style.opacity = pop.toFixed(3);
    }
    if (r.els.foot && LY.foot) {
      const fp = r.footPos;
      if (!fp || Math.abs(fp.x - LY.foot.x) > 2 || Math.abs(fp.y - LY.foot.y) > 2 || fp.on !== r.footOn) {
        r.footPos = { x: LY.foot.x, y: LY.foot.y, on: r.footOn };
        const fw = 480;
        r.els.foot.style.width = fw + "px";
        r.els.foot.style.left = (LY.foot.x - fw / 2) + "px";
        r.els.foot.style.top = LY.foot.y + "px";
        r.els.foot.style.opacity = r.footOn ? "1" : "0";
        r.els.foot.style.pointerEvents = r.footOn ? "auto" : "none";
      }
    }
    orbRevDraw(ts, LY, rK, pull);
  }
  /* The full-stage canvas pass: wide ring, dots and their names, the amend
   * ring-pulse, and the sparks that feed the pattern. */
  function orbRevDraw(ts, LY, rK, pull) {
    const o = L.orb, r = o.rev;
    if (!r || !r.cv) return;
    if (r.cv.width !== Math.round(J.stage.clientWidth * DPR)) orbRevSizeCv();
    const g = r.cv.__g || (r.cv.__g = r.cv.getContext("2d"));
    const p = J.paint || {};
    const W = J.stage.clientWidth, H = J.stage.clientHeight;
    g.setTransform(DPR, 0, 0, DPR, 0, 0);
    g.clearRect(0, 0, W, H);
    const anyDot = r.ns.some((n) => o.sats[n] && !o.sats[n].gone) || r.plaqueDot;
    if (anyDot) {
      const G = r.lastG || { rxR: 138, ryR: 138 * REV_SQ, c: 0 };
      const rxE = (138 + (G.rxR - 138) * r.K) * rK;
      const ryE = (138 * REV_SQ + (G.ryR - 138 * REV_SQ) * r.K) * rK;
      const tl = REV_TILT * (1 - r.K);
      const cxE = o.nodeStage.x + r.swayF + G.c * r.K * (1 - pull);
      g.save();
      g.translate(cxE, o.nodeStage.y);
      g.rotate(tl);
      g.strokeStyle = pcss(p.ink2, 0.11);
      g.lineWidth = 1;
      g.beginPath(); g.ellipse(0, 0, rxE, ryE, 0, 0, 7); g.stroke();
      g.restore();
    }
    const ink = pcss(p.ink2, 1);
    const dots = [...r.ns.map((n) => ({ key: n, s: o.sats[n] })), ...(r.plaqueDot ? [{ key: "p", s: r.plaqueDot }] : [])];
    for (const { key, s } of dots) {
      if (!s || s.gone || !r.dotP[key]) continue;
      const [x, y, sn] = r.dotP[key];
      if (r.rePulseT && key === r.rePulseN && ts - r.rePulseT < 900) {
        const pr = (ts - r.rePulseT) / 900;
        g.beginPath(); g.arc(x, y, 8 + pr * 22, 0, 7);
        g.strokeStyle = pcss(p.ink2, (1 - pr) * 0.4);
        g.lineWidth = 1.2;
        g.stroke();
      }
      let rr = 3;
      if (s.anim) {
        const t = s.animT || 0;
        if (s.anim.dir > 0) rr = t < 0.3 ? 3 + 2.5 * (t / 0.3) : t < 0.55 ? 5.5 * (1 - (t - 0.3) / 0.25) : 0;
        else rr = t < 0.55 ? 0 : 5.5 * Math.min(1, (t - 0.55) / 0.3);
      } else if ((s.k ?? 0) >= 1) rr = 0;
      else if ((s.k ?? 0) <= 0 && r.K > 0.5) rr = 3.5;
      if (rr <= 0) continue;
      const depth = sn * (1 - r.K);
      g.save();
      g.globalAlpha = depth < -0.12 ? 0.3 : 1;
      g.beginPath(); g.arc(x, y, rr, 0, 7);
      g.fillStyle = ink;
      g.fill();
      const name = key === "p" ? "" : (o.recs[key]?.title ?? "");
      const onEntry = x > o.nodeStage.x + r.swayF;
      const thr = onEntry ? 0.7 : 0.15, ramp = onEntry ? 0.25 : 0.3;
      const labA = Math.max(0, Math.min(1, (sn - thr) / ramp)) * Math.max(0, 1 - r.K * 1.4);
      if (labA > 0.02 && name) {
        g.globalAlpha = labA;
        g.font = "italic 600 13px Lora, serif";
        g.textAlign = "left";
        g.textBaseline = "middle";
        g.shadowColor = pcss(p.ts1, 1);
        g.shadowBlur = 8;
        g.fillStyle = ink;
        g.fillText(name, x + 12, y);
        g.shadowBlur = 0;
      }
      g.restore();
    }
    // sparks — each role feeds the pattern down its own bowed curve
    if (r.phase === "reading" && !o.collapse && !r.orbitCatch && r.K > 0.6 && r.plaqueK > 0.6) {
      const pb = r.curB.p;
      if (pb && LY.plq) {
        g.fillStyle = ink;
        const N = r.ns.length;
        r.ns.forEach((n, i) => {
          const cb = r.curB[n], B = LY.boxes[n];
          const s = o.sats[n];
          if (!cb || !B || !s || (s.k ?? 0) < 0.99) return;
          const mid = (N - 1) / 2;
          const tx = pb.x + LY.plq.w * (0.5 + (i - mid) * 0.18) + r.swayF, ty = pb.y - 4;
          let sx, sy;
          if (i < mid) { sx = cb.x + B.w + 8 + r.swayF; sy = cb.y + B.h * 0.6; }
          else if (i > mid) { sx = cb.x - 8 + r.swayF; sy = cb.y + B.h * 0.6; }
          else { sx = cb.x + B.w / 2 + r.swayF; sy = cb.y + B.h + 6; }
          const center = i === mid;
          const c1x = center ? sx : sx + (tx - sx) * 0.55, c1y = center ? sy + 50 : sy;
          const c2x = tx, c2y = ty - Math.max(50, (ty - sy) * 0.4);
          for (let k2 = 0; k2 < 2; k2++) {
            const tp = ((ts / 2100) + i * 0.31 + k2 * 0.5) % 1, u = 1 - tp;
            const qx = u * u * u * sx + 3 * u * u * tp * c1x + 3 * u * tp * tp * c2x + tp * tp * tp * tx;
            const qy = u * u * u * sy + 3 * u * u * tp * c1y + 3 * u * tp * tp * c2y + tp * tp * tp * ty;
            g.globalAlpha = Math.sin(Math.PI * tp) * 0.4;
            g.beginPath(); g.arc(qx, qy, 1.6, 0, 7); g.fill();
          }
        });
        g.globalAlpha = 1;
      }
    }
  }

  /* A replayed capture wears the AUTHORIZED presentation: the same entity
   * card the review shows, built by the shared renderer from the captured
   * fields. Values are verbatim by construction, so they mark as the
   * client's exact words. Per-playbook fragment shapes; unknown playbooks
   * fall back to the role_models person card. */
  const CAPTURE_FRAGMENTS = {
    role_models(c) {
      const [admire, same, different] = c.fields.map((f) => f.value);
      return { models: [{
        name: c.title,
        named_order: c.n ?? 1,
        descriptors: admire ? [{ text: admire, spoken_order: 1 }] : [],
        similarities: same ? [same] : [],
        differences: different ? [different] : [],
      }] };
    },
    favorite_media(c) {
      return { media: [{
        title: c.title,
        named_order: c.n ?? 1,
        attractions: c.fields.map((f) => f.value).filter(Boolean),
      }] };
    },
  };
  function captureCardEl(c, ctx, playbookId) {
    if (playbookId === "early_recollections") return erClippingEl(c, ctx);
    const d = document.createElement("div");
    d.className = "br7-capture";
    const frag = (CAPTURE_FRAGMENTS[playbookId] ?? CAPTURE_FRAGMENTS.role_models)(c);
    const quotes = c.fields.map((f) => f.value).filter(Boolean);
    d.innerHTML = ctx.renderFields(frag, quotes, [], { playbook: playbookId ?? "role_models" });
    return d;
  }

  /* The ER clipping (design: br7-news-frozen). Card contract: title = the
   * client's headline, fields[0] = the story (paragraphs on newlines),
   * fields[1] = the feeling; n/count for the foot. Frozen form only — the
   * live filling states arrive with the slots engine. */
  function erClippingEl(c, ctx) {
    const esc = ctx.esc;
    const [story, feeling] = c.fields.map((f) => f.value);
    const paras = String(story ?? "").split(/\n{2,}|\n/).map((p) => p.trim()).filter(Boolean);
    const a = document.createElement("article");
    a.className = "br7-news-clip";
    // A short story can't fill two columns — the balancer defers the floated
    // drop cap to column 2 while the text stays in column 1. One column then.
    if (paras.join(" ").length < 90) a.classList.add("br7-news-short");
    a.dataset.frozen = "";
    if (ctx.lang) a.lang = ctx.lang;
    a.innerHTML =
      (feeling ? `<p class="br7-news-kicker">${esc(feeling)}</p>` : "")
      + `<h3 class="br7-news-hl">${esc(c.title ?? "")}</h3>`
      + (feeling ? `<p class="br7-news-date">— ${esc(feeling)}</p>` : "")
      + `<div class="br7-news-oxford"></div>`
      + `<div class="br7-news-body">${paras.map((p) => `<p>${esc(p)}</p>`).join("")}</div>`
      + `<div class="br7-news-foot"><span>${esc(ctx.t("er_clip_foot", c.n ?? 1, c.count ?? 3))}</span>`
      + `<span class="br7-news-auth">✓ ${esc(ctx.t("models_heading_soft"))}</span></div>`;
    return a;
  }

  function inlineMsg(kind, text, html) {
    const box = q7(".br7-msgs");
    if (!box) return null;
    const d = document.createElement("div");
    d.className = `br7-${kind}`;
    if (L.segView) d.classList.add("br7-seghid"); // belongs to "now", shown on return
    if (html !== undefined) d.innerHTML = html;
    else d.textContent = text;
    box.appendChild(d);
    pinBottom(box);
    return d;
  }

  /* One sizing rule for every way text can land in the field: typing,
   * dictation (which dispatches `input`), and draft restore. Grows to 40% of
   * the stage, then the field scrolls internally. */
  function autosize(inp) {
    inp = inp || q7(".br7-input");
    if (!inp) return;
    const cap = Math.round(((J.stage && J.stage.clientHeight) || 640) * 0.4);
    inp.style.height = "38px";
    const h = Math.min(cap, Math.max(38, inp.scrollHeight));
    inp.style.height = h + "px";
    // The transcript floor rides up with the growing field — the two must
    // never superimpose on the transparent stage.
    if (J.stage) J.stage.style.setProperty("--br7-grow", (h - 38) + "px");
    // The floor just moved: without this the newest words slide behind the
    // field the client is typing into, and look truncated mid-sentence.
    const box = q7(".br7-msgs");
    if (box) pinBottom(box);
  }

  /** Unsent words currently in the composer (empty string when none). */
  function composerText() {
    const inp = q7(".br7-input");
    return inp ? inp.value.trim() : "";
  }

  /* A half-written answer outlives the session it was typed in: leaving (by
   * any route, including a crash) must never cost the client their words. */
  const draftKey = (id) => `cc_draft_${id}`;
  function saveDraft(text) {
    if (!L.node) return;
    try {
      if (text) localStorage.setItem(draftKey(L.node.id), text);
      else localStorage.removeItem(draftKey(L.node.id));
    } catch { /* private mode — the in-memory draft still serves */ }
  }
  function loadDraft(id) {
    try { return localStorage.getItem(draftKey(id)) ?? ""; } catch { return ""; }
  }

  function inlineCompose(on, placeholder) {
    const inp = q7(".br7-input");
    if (!inp) return;
    inp.disabled = !on;
    inp.style.opacity = on ? "1" : ".35";
    if (placeholder) { inp.placeholder = placeholder; L.placeholder = placeholder; }
    // The quiet skip affordance lives with the composer — only on steps the
    // playbook declares declinable (the typed /skip works everywhere).
    const sk = q7(".br7-skip");
    if (sk && L.ctx) {
      sk.textContent = L.ctx.t("braid_skip_step");
      sk.hidden = !(on && L.composerMode !== "amend" && J.nodes[L.idx]?.skippable);
    }
    if (on) {
      if (!inp.value && L.draft) inp.value = L.draft; // restore a draft after re-render
      autosize(inp);
      // Auto-focus once the camera has settled, so the accent caret draws the eye.
      setTimeout(() => { if (L.open) inp.focus({ preventScroll: true }); }, 480);
    }
  }

  /* Message dots retired (Michael 2026-08-28): the thread no longer counts
   * turns. Only the big authorize knot lands here — card-bound knots (the
   * wall's, the review's) have their own paths. */
  /**
   * A lost connection is a pause, not an exit. The words are all saved and
   * the engine resumes exactly where it stood (a pending answer gets judged,
   * a pending draft is re-sent) — so the honest offer is a button, not an
   * instruction to leave and come back. One block, however many times the
   * socket flaps.
   */
  function inlineConnLost() {
    inlineCompose(false);
    clearThink();
    const box = q7(".br7-msgs");
    if (!box || box.querySelector("[data-retry]")) return;
    const t = L.ctx.t;
    const d = document.createElement("div");
    d.dataset.retry = "1";
    d.className = "br7-note br7-retry";
    d.innerHTML = `${L.ctx.esc(t("conn_closed"))} <button class="br7-act accent" data-retry-btn>${L.ctx.esc(t("conn_retry"))}</button>`;
    d.querySelector("[data-retry-btn]").addEventListener("click", () => {
      if (!L.open) return;
      d.remove();
      showThink();
      // resuming: the engine picks the session up where it stood — the
      // groundwork (verdict-first resume, the re-sent draft) is what makes
      // an in-place reconnect safe.
      L.ctx.connect(L.node.id, { resuming: true, review: L.reviewing, surface: inlineSurface });
    });
    box.appendChild(d);
    box.scrollTop = box.scrollHeight;
  }

  /* Engine process notes (inducing/revising) update one whisper in place
   * instead of stacking — the transcript keeps only the conversation. */
  function inlineStatus(text) {
    const box = q7(".br7-msgs");
    if (!box) return;
    const st = box.querySelector("[data-status]");
    if (st) {
      st.textContent = text;
      box.scrollTop = box.scrollHeight;
    } else {
      const d = inlineMsg("note", text);
      if (d) d.dataset.status = "1";
    }
  }

  function inlineSend() {
    const inp = q7(".br7-input");
    const text = inp && inp.value.trim();
    if (!text || !L.open || L.closing) return;
    const payload = L.composerMode === "amend"
      ? { type: "review_action", action: "feedback", text }
      : { type: "answer", text };
    if (!L.ctx.wsSend(payload)) return inlineConnLost();
    inp.value = "";
    L.ctx.voice?.sent?.(); // the dictation turn went with the message
    L.draft = "";
    saveDraft(""); // sent — the stored copy has served its purpose
    autosize(inp);
    inlineCompose(false);
    inlineMsg("user", text);
    // An amend note opens a conversation now — the counselor talks the change
    // through and asks for confirmation before anything is revised, so no
    // eager "revising…" whisper; the server sends it when it actually revises.
    if (L.composerMode === "amend") {
      L.composerMode = "answer";
      // The engine stops listening for review actions until the conversation
      // settles — freeze the card's buttons so an Authorize click can't be
      // silently swallowed. The next review payload rebuilds them fresh.
      q7(".br7-msgs")?.querySelector("[data-review]")
        ?.querySelectorAll("button").forEach((b) => { b.disabled = true; });
    }
    showThink(1); // the counselor is reading — cleared by whatever arrives next
  }

  /* The wait loader: three pulsing dots + a rotating phrase in the
   * counselor's spot, and Saturn rings around the current node. Any arriving
   * surface event clears both. `start` picks the opening phrase (1 right
   * after a user message, 0 otherwise). */
  /* The wait ensemble (dots · rotating phrase · Saturn rings) is CANVAS
   * state drawn by the tick: its old CSS animations (brdots, satSpin) and
   * 2s phrase swaps re-armed the macOS cursor race exactly when users park
   * the cursor — mid-wait (cursor-war rule). */
  function showThink(start = 0) {
    const box = q7(".br7-msgs");
    if (box && !box.querySelector("[data-think]")) {
      const d = document.createElement("div");
      d.className = "br7-think";
      d.dataset.think = "1";
      d.innerHTML = `<canvas data-thinkcv width="${340 * DPR}" height="${26 * DPR}" style="width:340px;height:26px"></canvas>`;
      box.appendChild(d);
      box.scrollTop = box.scrollHeight;
    }
    // Re-entry keeps the running clock — a work note must not reset rotation.
    if (!J.think) J.think = { t0: performance.now(), i: start };
    satOn();
  }
  function clearThink() {
    J.think = null;
    const el = q7(".br7-msgs")?.querySelector("[data-think]");
    if (el) el.remove();
    satOff();
  }

  /* Saturn rings — three tilted orbits around the waiting node, canvas-drawn
   * around the focused sphere (fade .7s in/out, spin phases as the old CSS). */
  function satOn() {
    if (!J.sat || J.sat.offT) J.sat = { onT: performance.now(), offT: 0 };
  }
  function satOff() {
    if (J.sat && !J.sat.offT) J.sat.offT = performance.now();
  }


  /* Canvas text measured before its webfont lands wraps against fallback
   * metrics — and a cached wrap would keep those wrong line breaks forever
   * (first run on a cold font cache, i.e. every new Windows install). Bump
   * the generation when fonts settle so every cache recomputes once. */
  let fontGen = 0;
  document.fonts?.ready?.then(() => { fontGen++; }).catch(() => {});

  /* Greedy word-wrap against the current ctx font; cached by the caller. */
  function wrapLines(g, text, maxW) {
    const words = String(text || "").split(/\s+/).filter(Boolean);
    const lines = [];
    let line = "";
    for (const w of words) {
      const probe = line ? line + " " + w : w;
      if (line && g.measureText(probe).width > maxW) { lines.push(line); line = w; }
      else line = probe;
    }
    if (line) lines.push(line);
    return lines;
  }

  /* Text with the plaque's double halo (canvas shadows take one pass each). */
  function haloText(g, text, x, y, fill, sh, blurA, blurB) {
    g.shadowColor = sh;
    g.fillStyle = fill;
    g.shadowBlur = blurA; g.shadowOffsetY = 0; g.fillText(text, x, y);
    g.shadowBlur = blurB; g.shadowOffsetY = 1; g.fillText(text, x, y);
    g.shadowBlur = 0; g.shadowOffsetY = 0;
  }

  /* The waking plaque — name, time, caption — painted riding the sway with
   * the old soft-follow (.14 lerp), honoring the α withhold and bloom. */
  /* The waking node's words, painted because that node oscillates and no DOM
   * transition may run beside a cursor. Same two stations as every other
   * node's name (nameStation), interpolated here by hand: the name grows out
   * of the sphere or is drawn back into it, and the caption simply arrives
   * with it. Nothing travels across the field. */
  function drawWake(lg, ts, cx, ny, dim) {
    const w = J.wake;
    if (!w || !lg) return;
    if (ovHold()) return; // α/Σ withhold — the copy owns the field
    const p = J.paint || {};
    const bloom = (J.glowT ? Math.max(0, Math.min(1, (ts - J.glowT) / 1900)) : 1) * dim;
    if (bloom <= 0.01) return;
    const q = J.nameP;                       // 0 = tucked aside, 1 = risen
    const r = 25; // the waking sphere
    lg.save();
    // The label pass names a side, but the canvas is the truth: it paints at
    // the node's real x, and the risen name must fit ON the canvas there. If
    // the preferred shoulder hasn't the room, the journey flips to the other
    // one; the session cannot — the chat owns the right of the sphere — so it
    // wraps the name into the room it has. Decided once per wake (±26 sway
    // margin), so the choice never flutters with the oscillation.
    lg.font = "600 13.5px Lora, serif";
    if (!w._deck || w._g !== fontGen) {
      const clear = nameStation(true, true, r).dx;   // painted px, symmetric
      const sc1 = nameStation(true, true, r).scale;
      const availL = Math.floor((cx - 26 - 6 - clear) / sc1); // base-font px
      const availR = Math.floor((894 - cx - 26 - clear) / sc1);
      // While an overture's copy owns the left of the field, the name takes
      // the right shoulder — the empty half — unless it truly has no room.
      let side = J.sess ? false : J.ov ? true : !!w.flip;
      let room = side ? availR : availL;
      const need = Math.min(300, Math.ceil(lg.measureText(w.title).width));
      if (room < need) {
        const other = side ? availL : availR;
        if (!J.sess && other >= need) { side = !side; room = other; }
        else if (J.sess && room < 56 && other > room) { side = !side; room = other; }
      }
      w._deck = { side, wrapW: Math.max(56, Math.min(300, room)) };
      w._t = wrapLines(lg, w.title, w._deck.wrapW);
      w._g = fontGen;
    }
    const right = w._deck.side;
    const s0 = nameStation(false, right, r), s1 = nameStation(true, right, r);
    const mix = (a, b) => a + (b - a) * q;
    const scale = mix(s0.scale, s1.scale);
    const dx = mix(s0.dx, s1.dx);
    const dy = mix(s0.dy, s1.dy);
    const size = 13.5 * scale, lineH = 1.18 * size;
    const centreY = ny + dy + (w._t.length * 1.18 * 13.5) / 2;
    const top = centreY - (w._t.length * lineH) / 2;
    lg.font = `600 ${size.toFixed(2)}px Lora, serif`;
    lg.textAlign = right ? "left" : "right";
    lg.textBaseline = "middle";
    const tX = right ? cx + dx : cx + dx + 300;
    const ink = pcss(plerp(p.lab2, p.ink2, q), mix(0.6, 1) * dim);
    const halo = pcss(plerp(p.ts3, p.ts1, q), bloom);
    // Satellite sessions: the name glides STRAIGHT UP from its shoulder —
    // above the orbit's reach, keeping its own x (Michael: "just up, not up
    // and center") — while capture needs the room, and comes home after the
    // absorption (handoff 4; slow on purpose, the thinking beat covers it).
    const so = J.sess && L.orb ? L.orb.nameP : 0;
    const sq = so * so * (3 - 2 * so);
    w._t.forEach((ln, i) => {
      let y2 = top + lineH * (i + 0.5);
      if (sq > 0.001) {
        const ty0 = ny - 108 - (w._t.length * lineH) / 2;
        y2 += (ty0 + lineH * (i + 0.5) - y2) * sq;
      }
      haloText(lg, ln, tX, y2, ink, halo, mix(3, 24), mix(2, 12));
    });
    // Time and caption belong to the risen state — they arrive with it.
    const a = bloom * q;
    if (a > 0.01 && w.time) {
      lg.font = "600 11px Karla, Manrope, sans-serif";
      lg.letterSpacing = "1px";
      lg.textAlign = right ? "right" : "left";
      lg.textBaseline = "alphabetic";
      lg.fillStyle = pcss(p.lab3, 0.9 * a);
      lg.fillText(w.time.toUpperCase(), right ? cx - 34 : cx + 34, ny - 38);
      lg.letterSpacing = "0px";
    }
    if (a > 0.01 && w.line) {
      lg.font = "400 13.5px Lora, serif";
      if (!w._l || w._lg !== fontGen) { w._l = wrapLines(lg, w.line, 260); w._lg = fontGen; }
      lg.textAlign = "left";
      lg.textBaseline = "alphabetic";
      w._l.forEach((ln, i) => {
        haloText(lg, ln, cx + 20, ny + 59 + i * 21.6, pcss(p.body, a), pcss(p.ts2, a), 18, 6);
      });
    }
    lg.restore();
  }

  /* Per-frame paint of the wait ensemble: rings on the strip canvas centered
   * on the LIVE sphere position, dots and the rotating phrase on the loader's
   * inline canvas in the chat. */
  function drawWait(lg, ts, px, py) {
    // Session-scoped by construction: nothing the wait state does can put a
    // ring on the field once the conversation is closed (the weave ceremony
    // included — it runs with J.sess already false).
    if (J.sat && lg && !REDUCED && J.sess) {
      let a = Math.min(1, ((J.sat.offT || ts) - J.sat.onT) / 700);
      if (J.sat.offT) a *= Math.max(0, 1 - (ts - J.sat.offT) / 700);
      if (J.sat.offT && a <= 0) J.sat = null;
      else {
        const p = J.paint || {}, sc = 1.6, tilt = -14 * Math.PI / 180, squish = Math.cos(76 * Math.PI / 180);
        lg.save();
        lg.translate(px, py);
        lg.rotate(tilt);
        lg.globalAlpha = a;
        const ring = (r, alpha, width, dash, phase) => {
          lg.strokeStyle = pcss(p.acc, alpha);
          lg.lineWidth = width;
          lg.setLineDash(dash);
          lg.lineDashOffset = phase;
          lg.beginPath(); lg.ellipse(0, 0, r * sc, r * sc * squish, 0, 0, 7); lg.stroke();
        };
        ring(33, 0.55, 1.3, [4, 4], (ts / 4200) * 33 * sc * 6.283);
        ring(44, 0.3, 1.3, [4, 4], -(ts / 7500) * 44 * sc * 6.283);
        ring(38, 0.15, 1, [], 0);
        lg.setLineDash([]);
        const mth = (ts / 2700) * 6.283;
        const mx = Math.cos(mth) * 38 * sc, my = Math.sin(mth) * 38 * sc * squish;
        lg.shadowBlur = 9; lg.shadowColor = pcss(p.acc, 1);
        lg.fillStyle = "#fff";
        lg.beginPath(); lg.arc(mx, my, 2, 0, 7); lg.fill();
        lg.shadowBlur = 0;
        lg.restore();
        lg.globalAlpha = 1;
      }
    } else if (J.sat && (J.sat.offT || !J.sess)) J.sat = null;
    const cv = J.frame && J.frame.querySelector("[data-thinkcv]");
    if (cv && J.think && cv.getContext) {
      const g = cv.__g || (cv.__g = cv.getContext("2d"));
      const p = J.paint || {};
      g.setTransform(DPR, 0, 0, DPR, 0, 0);
      g.clearRect(0, 0, 340, 26);
      for (let k = 0; k < 3; k++) {
        const ph = REDUCED ? 0.4 : (((ts / 1200) - k * 0.15) % 1 + 1) % 1;
        const lift = ph < 0.4 ? ph / 0.4 : ph < 0.8 ? 1 - (ph - 0.4) / 0.4 : 0;
        g.fillStyle = pcss(p.cnt, 0.25 + 0.75 * lift);
        g.beginPath(); g.arc(6 + k * 10, 15 - 3.5 * lift, 2.5, 0, 7); g.fill();
      }
      // Pool re-read every frame so a mid-wait language switch takes.
      const pool = J.ctx.t("braid_think_pool");
      const slot = (ts - J.think.t0) / 2000;
      const idx = ((J.think.i + Math.floor(Math.max(0, slot))) % pool.length + pool.length) % pool.length;
      const f = ((slot % 1) + 1) % 1;
      const fade = REDUCED ? 1 : f < 0.15 ? f / 0.15 : f > 0.85 ? (1 - f) / 0.15 : 1;
      g.font = "italic 500 13.5px Lora, serif";
      g.fillStyle = pcss(p.note, fade);
      g.fillText(pool[idx], 34, 19 - (REDUCED ? 0 : (1 - fade) * (f < 0.5 ? -2 : 2)));
    }
  }

  /**
   * Starting a step over erases the client's own words for it, so the button
   * asks twice: the first press arms it and says what will go, the second
   * does it. Five seconds of quiet disarms it again.
   */
  function armReset(btn, id, label) {
    const t = L.ctx.t;
    if (!btn.classList.contains("armed")) {
      btn.classList.add("armed");
      btn.textContent = t("braid_start_over_confirm");
      const back = setTimeout(() => {
        if (!btn.isConnected || !btn.classList.contains("armed")) return;
        btn.classList.remove("armed");
        btn.textContent = label;
      }, 5000);
      L.timers.push(back);
      return;
    }
    btn.disabled = true;
    const ctx = L.ctx;
    ctx.closeWs();
    inlineClose();
    // The node loses its material, so the whole field has to be told: the bead
    // goes back to unwoven and anything derived from it stops being settled.
    ctx.resetNode(id);
  }

  /** The reset control, wherever a node's own choices are offered. */
  function resetButton(ctx, extra = "") {
    return `<button class="br7-act br7-danger${extra}" data-reset>${ctx.esc(ctx.t("braid_start_over"))}</button>`;
  }

  function wireReset(root, id) {
    const btn = root.querySelector("[data-reset]");
    if (!btn) return;
    const label = btn.textContent;
    btn.addEventListener("click", () => armReset(btn, id, label));
  }

  function toggleInlineTransparency() {
    const tp = q7(".br7-tpanel");
    if (!tp) return;
    if (tp.hidden) {
      tp.querySelector(".t5-twhat").textContent = L.tWhat;
      tp.querySelector(".t5-tmono").innerHTML = L.tCompiled;
      const acts = tp.querySelector(".br7-tacts");
      if (acts && L.node) {
        acts.innerHTML = resetButton(L.ctx);
        wireReset(acts, L.node.id);
      }
    }
    tp.hidden = !tp.hidden;
  }

  /* The accent-left-ruled review passage — full parity with the modal
   * (alternates, edit wording, amend, reprocess), quiet plain-text actions. */
  function buildInlineReview() {
    const { payload, currentText, edited } = L.review;
    const ctx = L.ctx, t = ctx.t;
    const box = q7(".br7-msgs");
    if (!box) return;
    const old = box.querySelector("[data-review]");
    if (old) old.remove();
    const st = box.querySelector("[data-status]");
    if (st) st.remove(); // the arriving draft supersedes the process whisper

    const candidates = payload.mode === "candidates";
    const others = candidates ? payload.candidates.filter((c) => c !== currentText) : [];
    const verifiedN = candidates ? quotesIn(currentText, payload.verified_quotes) : payload.verified_quotes.length;

    const parts = [];
    if (L.editing) {
      parts.push(`<div class="br7-edit"><textarea data-edit>${ctx.esc(currentText)}</textarea></div>`);
    } else if (candidates) {
      parts.push(`<div class="br7-review-body">${edited ? ctx.esc(currentText) : ctx.markVerbatim(currentText, payload.verified_quotes)}</div>`);
    } else {
      parts.push(`<div class="br7-review-body">${ctx.renderFields(payload.draft, payload.verified_quotes, payload.warnings ?? [], { order: payload.field_order, playbook: L.node?.id })}</div>`);
    }
    if (payload.existing && L.node.status === "stale") parts.push(`<div class="br7-stale">${ctx.esc(t("stale_note"))}</div>`);
    if (edited) parts.push(`<div class="br7-verify"><span class="tick">✓</span> ${ctx.esc(t("edited_by_you"))}</div>`);
    else if (verifiedN > 0) parts.push(`<div class="br7-verify"><span class="tick">✓</span> ${ctx.esc(t("verified", verifiedN))} · ${ctx.esc(t("braid_verbatim_note"))}</div>`);
    if (!L.editing && candidates && !edited && others.length) {
      parts.push(`<div class="br7-alts"><div class="br7-alts-label">${ctx.esc(t("alt_label"))}</div>${others
        .map((c, i) => `<button class="br7-alt" data-alt="${i}">${ctx.markVerbatim(c, payload.verified_quotes)}</button>`)
        .join("")}</div>`);
    }
    const acts = [];
    if (candidates) acts.push(`<button class="br7-act" data-edit-btn>${ctx.esc(L.editing ? t("cancel_edit") : t("edit_wording"))}</button>`);
    if (L.editing) acts.push(`<button class="br7-act accent" data-save>${ctx.esc(t("save_wording"))}</button>`);
    else {
      acts.push(`<button class="br7-act" data-amend>${ctx.esc(t("braid_amend"))}</button>`);
      if (payload.existing) {
        acts.push(`<button class="br7-act" data-reprocess>${ctx.esc(L.node.kind === "derived" ? t("reprocess") : t("reprocess_conversation"))}</button>`);
      }
      acts.push(`<button class="br7-act accent" data-auth>${ctx.esc(t("braid_authorize"))}</button>`);
    }
    parts.push(`<div class="br7-acts">${acts.join("")}</div>`);
    if (payload.authorize_language) parts.push(`<div class="br7-authlang">${ctx.esc(payload.authorize_language)}</div>`);

    const wrap = document.createElement("div");
    wrap.className = "br7-say";
    wrap.dataset.review = "1";
    wrap.style.maxWidth = "400px";
    wrap.innerHTML = `<div class="br7-review">${parts.join("")}</div>`;
    box.appendChild(wrap);
    box.scrollTop = box.scrollHeight;

    wrap.querySelectorAll("[data-alt]").forEach((b) =>
      b.addEventListener("click", () => {
        L.review.currentText = others[Number(b.dataset.alt)];
        buildInlineReview();
      }));
    const editBtn = wrap.querySelector("[data-edit-btn]");
    if (editBtn) editBtn.addEventListener("click", () => {
      L.editing = !L.editing;
      buildInlineReview();
    });
    const save = wrap.querySelector("[data-save]");
    if (save) save.addEventListener("click", () => {
      const ta = wrap.querySelector("[data-edit]");
      const text = ta && ta.value.trim();
      if (text) {
        L.review.currentText = text;
        L.review.edited = true;
      }
      L.editing = false;
      buildInlineReview();
    });
    const amend = wrap.querySelector("[data-amend]");
    if (amend) amend.addEventListener("click", () => {
      const on = L.composerMode !== "amend";
      if (on && !ctx.wsLive()) return inlineConnLost();
      L.composerMode = on ? "amend" : "answer";
      amend.classList.toggle("active", on);
      inlineCompose(on, t("amend_placeholder"));
    });
    const reprocess = wrap.querySelector("[data-reprocess]");
    if (reprocess) reprocess.addEventListener("click", () => {
      if (!ctx.wsSend({ type: "review_action", action: "reprocess" })) return inlineConnLost();
      inlineMsg("note", t("status_revising"));
      wrap.querySelectorAll("button").forEach((b) => { b.disabled = true; });
    });
    const auth = wrap.querySelector("[data-auth]");
    if (auth) auth.addEventListener("click", () => {
      const m = { type: "review_action", action: "authorize" };
      if (candidates) m.value = L.review.currentText;
      if (!ctx.wsSend(m)) return inlineConnLost();
      wrap.querySelectorAll("button").forEach((b) => { b.disabled = true; });
    });
  }

  /* Review-in-place: the woven bead reads its authored story back — a quiet
   * "authored" whisper, the serif passage, its verbatim fragments returned to
   * the right, and plain-text Amend / Continue. No card, no composer. */
  /* The "Authored · woven in" whisper unfolds the recorded interview inline —
   * the same say/user bubbles as live chat, in a dash-bordered section above
   * the authored story — and folds it back on a second tap. */
  function toggleHist(e) {
    const note = e.currentTarget;
    const ctx = L.ctx;
    const label = ctx.esc(ctx.t("braid_authored_whisper"));
    const ex = note.parentElement?.querySelector("[data-hist]");
    if (ex) {
      ex.remove();
      note.innerHTML = `${label}  ▸`;
      return;
    }
    const w = document.createElement("div");
    w.dataset.hist = "1";
    w.className = "br7-hist";
    // The full session log, amends included — each amend conversation gets
    // its own caps-whisper divider. Captured cards read back AS cards: the
    // record shows exactly what the client saw, because both are the same
    // render of the same transcript.
    let inAmend = false;
    const turns = ctx.collapseCaptures?.(L.record ?? []) ?? L.record ?? [];
    for (const turn of turns) {
      if (turn.card) {
        const cd = captureCardEl(turn.card, ctx, L.node?.id);
        if (cd) { cd.style.animation = "none"; w.appendChild(cd); }
        inAmend = false;
        continue;
      }
      const isAmend = String(turn.phase ?? "").startsWith("amend");
      if (isAmend && !inAmend) {
        const n = document.createElement("div");
        n.className = "br7-note";
        n.style.animation = "none";
        n.textContent = ctx.t("braid_amend_divider");
        w.appendChild(n);
      }
      inAmend = isAmend;
      const d = document.createElement("div");
      d.className = turn.speaker === "user" ? "br7-user" : "br7-say";
      d.style.animation = "none";
      // The record reads like the conversation did: the counselor's emphasis
      // renders, the client's words stay exactly as they were typed.
      if (turn.speaker === "user") d.textContent = turn.text;
      else d.innerHTML = ctx.prose?.(turn.text) ?? ctx.esc(turn.text);
      w.appendChild(d);
    }
    note.after(w);
    note.innerHTML = `${label}  ▾`;
    const box = q7(".br7-msgs");
    if (box) box.scrollTop = note.offsetTop - 12;
  }

  function buildInlinePassage(payload) {
    const ctx = L.ctx, t = ctx.t;
    const box = q7(".br7-msgs");
    if (!box) return;
    const old = box.querySelector("[data-review]");
    if (old) old.remove();
    const status = box.querySelector("[data-status]");
    if (status) status.remove();

    // A display:contents wrapper keeps one removable [data-review] element
    // while its parts still lay out as siblings in the message column.
    const wrap = document.createElement("div");
    wrap.dataset.review = "1";
    wrap.style.display = "contents";

    const candidates = payload.mode === "candidates";
    const quotes = payload.verified_quotes ?? [];
    const story = candidates
      ? ctx.markVerbatim(payload.candidates[0] ?? "", quotes)
      : ctx.renderFields(payload.draft, quotes, payload.warnings ?? [], { order: payload.field_order, playbook: L.node?.id });
    const frags = quotes.length
      ? `<div class="br7-fragments">${quotes
        .map((qt) => `<div class="br7-fragment">«<span>${ctx.esc(qt)}</span>»</div>`)
        .join("")}</div>`
      : "";
    // With a recorded interview behind the artifact, the whisper becomes a
    // toggle that unfolds the original conversation above the story.
    const hasRecord = Boolean(L.record?.length);
    wrap.innerHTML =
      `<div class="br7-note${hasRecord ? " br7-hist-toggle" : ""}" data-whisper>${ctx.esc(t("braid_authored_whisper"))}${hasRecord ? "  ▸" : ""}</div>` +
      `<div class="br7-story">${story}</div>` +
      frags +
      `<div class="br7-acts"><button class="br7-act" data-amend>${ctx.esc(t("braid_amend"))}</button>` +
      resetButton(ctx) +
      `<button class="br7-act accent" data-continue>${ctx.esc(t("braid_continue"))}</button></div>`;
    box.appendChild(wrap);
    box.scrollTop = box.scrollHeight;
    if (hasRecord) {
      wrap.querySelector("[data-whisper]").addEventListener("click", toggleHist);
    }
    wireReset(wrap, L.node.id);

    wrap.querySelector("[data-amend]").addEventListener("click", () => {
      if (!ctx.wsLive()) return inlineConnLost();
      const comp = q7(".br7-comp");
      if (comp) comp.style.display = ""; // reveal the composer Amend reopens
      L.composerMode = "amend";
      wrap.querySelector("[data-amend]").classList.add("active");
      inlineCompose(true, t("amend_placeholder"));
    });
    wrap.querySelector("[data-continue]").addEventListener("click", () => {
      ctx.closeWs();
      inlineClose();
      // Statuses are unchanged, so no reload — just move focus to the step
      // that is actually next.
      const cur = ctx.currentNodeId();
      const k = J.nodes.findIndex((n) => n.id === cur);
      if (k >= 0) setFocus(k);
    });
  }

  /* Authorized: seal, whisper, end-knot, then the camera returns and the
   * journey's weaving ceremony takes over. */
  function inlineSeal() {
    L.closing = true;
    const ctx = L.ctx, idx = L.idx, wasWoven = L.reviewing;
    const wrap = q7(".br7-msgs")?.querySelector("[data-review]");
    const acts = wrap?.querySelector(".br7-acts");
    if (acts) acts.remove();
    inlineMsg("woven", ctx.t("braid_woven_in"));
    L.timers.push(setTimeout(() => {
      ctx.closeWs();
      inlineClose();
      // An amended re-authorization of an already-woven bead just closes; only
      // a first authorization runs the weaving ceremony (into a quiet field —
      // not a ceremony already running or a session reopened meanwhile).
      if (!wasWoven) setTimeout(() => {
        if (!J.merge && !J.sess && !L.open && J.stage && J.stage.isConnected) startWeave(idx);
      }, 350);
    }, 1400));
  }

  const inlineSurface = {
    say(text, anchor, kind) {
      clearThink();
      if (anchor) inlineMsg("note", L.ctx.t("anchor_label"));
      if (kind === "nudge") {
        // An editor's pencil note in the margin — never an error state.
        const d = inlineMsg("say", text);
        if (d) d.classList.add("br7-news-note");
        return;
      }
      if (kind === "suggestions") {
        // Typeset alternatives: tapping one sets the composer — still the
        // client's to edit and send; the composer IS the editable slot.
        const box = q7(".br7-msgs");
        if (box) {
          const parts = text.split(/^\S[^:]*:\s*/).pop().split(" · ");
          const d = document.createElement("div");
          d.className = "br7-news-sugs";
          for (const h of parts) {
            const b = document.createElement("button");
            b.type = "button";
            b.className = "br7-news-sug";
            b.textContent = h;
            b.addEventListener("click", () => {
              const inp = q7(".br7-input");
              if (!inp || inp.disabled) return;
              inp.value = h;
              autosize(inp);
              inp.focus({ preventScroll: true });
            });
            d.appendChild(b);
          }
          box.appendChild(d);
          pinBottom(box);
          return;
        }
      }
      inlineMsg("say", text, L.ctx.prose?.(text)); // renders emphasis, keeps the words
    },
    note(text) {
      const localized = L.ctx.localizeNote(text);
      // Process notes during induction or revision collapse onto one line;
      // conversation notes (topics) stay part of the transcript.
      if (L.review || L.chatless) inlineStatus(localized);
      else inlineMsg("note", localized);
      // Model-work notes (solidifying, inducing, revising) carry a wait
      // behind them — keep or start the loader, rings included, without
      // resetting a rotation already underway. Words (say/review) clear it.
      if (L.review || L.chatless || /^\((inducing|revising|the conversation is complete)/.test(text)) showThink();
    },
    error(text) { clearThink(); inlineMsg("error", text); },
    ask(prompt) {
      clearThink();
      L.composerMode = "answer";
      const t = L.ctx.t;
      const ph = prompt && prompt.includes("esume") ? t("placeholder_resume")
        : prompt && prompt !== "you" ? prompt : t("placeholder");
      inlineCompose(true, ph);
    },
    review(payload) {
      clearThink();
      // A woven bead's own authored record reads back as the passage —
      // including a re-present after a withdrawn amend (existing stays true
      // until a real revision). Only an actual re-draft (existing false)
      // falls through to the editable card for re-authorization.
      if (L.reviewing && payload.existing) {
        L.firstReview = false;
        // A woven field node re-presents as its field — the record IS the
        // constellation (interview nodes) or the carousel (readings): every
        // part circling, presented as it passes the lectern, wearing the
        // record foot. An edit re-drafts and the normal review flow takes
        // over. Narrow stages keep the in-column passage.
        if (payload.draft && payload.mode !== "candidates" && READ_NODES.has(L.node?.id)
          && (L.orb?.read || orbReadGate())) {
          L.review = { payload, currentText: "", edited: false };
          L.composerMode = "answer";
          inlineCompose(false);
          q7(".br7-msgs")?.querySelector("[data-review]")?.remove();
          orbReadPresent(payload, true);
          return;
        }
        if ((payload.draft || payload.mode === "candidates") && REV_NODES.has(L.node?.id)
          && (L.orb?.rev || orbRevGate())) {
          L.review = { payload, currentText: payload.candidates?.[0] ?? "", edited: false };
          L.composerMode = "answer";
          inlineCompose(false);
          orbRevPresent(payload);
          return;
        }
        buildInlinePassage(payload);
        return;
      }
      L.firstReview = false;
      // Derived nodes: the induction readings (handoff 6) — one card at a
      // time at the lectern, confirmed into orbit. Narrow/reduced falls back
      // to the in-column review.
      if (payload.draft && payload.mode !== "candidates" && READ_NODES.has(L.node?.id)
        && (L.orb?.read || orbReadGate())) {
        L.review = { payload, currentText: "", edited: false };
        L.editing = false;
        L.composerMode = "answer";
        inlineCompose(false);
        q7(".br7-msgs")?.querySelector("[data-review]")?.remove();
        orbReadPresent(payload);
        return;
      }
      // Interview nodes: with room, the draft presents as the expanded
      // constellation (handoff 5, unified across the interview — entities,
      // clippings, sliced objects). A narrow stage or reduced motion keeps
      // the in-column review (entity nodes sync their circling dots beside
      // it).
      if ((payload.draft || payload.mode === "candidates") && REV_NODES.has(L.node?.id)) {
        if (L.orb?.rev || orbRevGate()) {
          L.review = { payload, currentText: payload.candidates?.[0] ?? "", edited: false };
          L.editing = false;
          L.composerMode = "answer";
          inlineCompose(false);
          q7(".br7-msgs")?.querySelector("[data-review]")?.remove();
          orbRevPresent(payload);
          return;
        }
        if (ORB_NODES.has(L.node?.id) && payload.draft) orbReview(payload.draft);
      }
      L.review = { payload, currentText: payload.candidates[0] ?? "", edited: false };
      L.editing = false;
      L.composerMode = "answer";
      inlineCompose(false);
      buildInlineReview();
    },
    done(outcome) {
      if (outcome === "authorized") {
        // The field surfaces run their own seal ceremonies and call the
        // chat seal only after the absorption lands.
        if (L.orb?.read) orbReadSealDone();
        else if (L.orb?.rev) orbRevSealDone();
        else { orbAuthorize(); inlineSeal(); }
      } else inlineMsg("note", L.ctx.t("session_saved", outcome));
    },
    /* Slots-mode live card: every capture is a satellite — the orbit is
     * the one grammar (models, favorites, recollections, motto alike). */
    cardState(state) {
      orbCardState(state);
    },
    closed() {
      if (!L.open || L.closing) return;
      clearThink(); // a drop mid-LLM-turn must not leave the dots pulsing
      inlineConnLost();
    },
  };

  async function inlineOpen(j) {
    if (L.open || S.open || !J.stage) return;
    const ctx = J.ctx;
    const node = J.nodes[j];
    if (!node) return;
    // A woven bead opens to review-in-place, not the interview.
    const reviewing = ctx.isSettled(node.status) || J.status[j] === "done";
    const my = ++L.gen;
    L.open = true;
    L.closing = false;
    L.ctx = ctx;
    L.node = node;
    L.idx = j;
    if (L.orb) { orbReadTeardown(); orbRevTeardown(); orbBlockClear(); L.orb = null; }
    L.segs = null; L.segView = 0; q7(".br7-segnav")?.remove();
    if (J.stage) { J.stage.style.cursor = ""; delete J.stage.dataset.orbup; }
    L.review = null;
    L.editing = false;
    L.composerMode = "answer";
    L.chatless = node.kind === "derived";
    L.reviewing = reviewing;
    L.firstReview = reviewing;
    L.draft = loadDraft(node.id); // words typed before an earlier exit come back
    L.record = null;
    L.tWhat = "";
    L.tCompiled = "";

    // Camera + recession: [data-sess] drives the CSS fades; the focused
    // thread/node carry [data-cur] and stay lit.
    J.sess = true;
    J.focus = j;
    J.stage.dataset.sess = "1";
    J.frame.dataset.sess = "1";
    const pth = J.strip.querySelector(`[data-s="${j}"]`);
    if (pth) pth.dataset.cur = "1";
    const nd = J.strip.querySelector(`.br-node[data-i="${j}"]`);
    if (nd) nd.dataset.cur = "1";
    // The session's own node keeps its name (the rest of the field's names
    // recede) — it is the only thing left naming the step you are inside.
    const lb = J.strip.querySelector(`.br-label[data-i="${j}"]`);
    if (lb) lb.dataset.cur = "1";
    J.sx = Math.max(-420, Math.min(100, 250 - anchorFor(j).nx));
    layout();

    const chat = q7(".br7-chat"), comp = q7(".br7-comp");
    [chat, comp].forEach((el) => {
      if (el) { el.style.opacity = "1"; el.style.pointerEvents = "auto"; }
    });
    // Woven beads review without a composer until Amend reopens it.
    if (comp) comp.style.display = reviewing ? "none" : "";
    const box = q7(".br7-msgs");
    if (box) box.innerHTML = "";
    const mic = q7(".br7-mic");
    if (mic) mic.hidden = !ctx.voice?.enabled?.();
    inlineCompose(false, ctx.t("placeholder"));
    if (L.chatless && !reviewing) inlineStatus(ctx.localizeNote(ctx.t("status_preparing")));

    fetch(`/api/playbook/${node.id}?lang=${ctx.lang}`)
      .then((r) => r.json())
      .then((pb) => {
        if (!L.open || L.gen !== my) return;
        L.tWhat = (ctx.lang !== "en" ? `${ctx.t("playbook_lang_note")}\n\n` : "") + pb.purpose;
        L.tCompiled = ctx.compiledHtml(pb.compiled);
        const tp = q7(".br7-tpanel");
        if (tp && !tp.hidden) { // panel already open — fill it in place
          tp.querySelector(".t5-twhat").textContent = L.tWhat;
          tp.querySelector(".t5-tmono").innerHTML = L.tCompiled;
        }
      })
      .catch(() => {});

    let resuming = false;
    if (reviewing) {
      // Woven records seed knots only: the saved transcript stays folded and
      // the authored passage stands in for it. Derived nodes have no knots.
      if (node.kind === "conversation") {
        try {
          const res = await fetch(ctx.api(`/api/session/${node.id}`));
          if (!L.open || L.gen !== my) return;
          if (res.ok) {
            const saved = await res.json();
            if (!L.open || L.gen !== my) return;
            L.record = saved.exchange ?? []; // kept for the transcript toggle
            for (const e of L.record) {
            }
          }
        } catch { /* no recording — no knots */ }
      }
    } else if (node.kind === "conversation" && node.status === "in_progress") {
      try {
        const res = await fetch(ctx.api(`/api/session/${node.id}`));
        if (!L.open || L.gen !== my) return;
        if (res.ok) {
          const saved = await res.json();
          if (!L.open || L.gen !== my) return;
          // Captured cards replay as cards, not as their transcript plumbing.
          const replay = ctx.collapseCaptures?.(saved.exchange ?? []) ?? saved.exchange ?? [];
          for (const e of replay) {
            if (e.card) {
              const d = captureCardEl(e.card, ctx, node.id);
              const box = q7(".br7-msgs");
              if (box && d) { box.appendChild(d); pinBottom(box); }
              continue;
            }
            const d = inlineMsg(e.speaker === "user" ? "user" : "say", e.text);
            if (d) d.style.animation = "none";
          }
          inlineMsg("note", ctx.t("resumed_note"));
          resuming = true;
        }
      } catch { /* no recording — fresh start */ }
    }
    if (!L.open || L.gen !== my) return;

    ctx.connect(node.id, { resuming, review: reviewing, surface: inlineSurface });
  }

  /* Reverse of inlineOpen: restore the field, clear the shell. */
  function inlineClose() {
    if (!L.open) return;
    clearThink(); // stop the loader (and its interval) with the session
    L.gen++;
    L.timers.forEach(clearTimeout);
    L.timers = [];
    L.ctx?.stopDictation?.();
    L.open = false;
    L.closing = false;
    L.review = null;
    J.sess = false;
    J.sx = 0;
    if (J.stage) delete J.stage.dataset.sess;
    if (J.frame) delete J.frame.dataset.sess;
    if (J.strip) {
      J.strip.querySelectorAll("[data-cur]").forEach((el) => { delete el.dataset.cur; });
    }
    if (L.orb) { orbReadTeardown(); orbRevTeardown(); orbBlockClear(); L.orb = null; }
    L.segs = null; L.segView = 0; q7(".br7-segnav")?.remove();
    if (J.stage) { J.stage.style.cursor = ""; delete J.stage.dataset.orbup; }
    L.reviewing = false;
    L.firstReview = false;
    const chat = q7(".br7-chat"), comp = q7(".br7-comp"), tp = q7(".br7-tpanel");
    [chat, comp].forEach((el) => {
      if (el) { el.style.opacity = "0"; el.style.pointerEvents = "none"; }
    });
    if (comp) comp.style.display = ""; // restore the composer for the next session
    if (tp) tp.hidden = true;
    const box = q7(".br7-msgs");
    if (box) box.innerHTML = "";
    if (J.stage && J.stage.isConnected) layout();
  }

  /* A DOM rebuild strands the session without touching the old DOM. */
  function inlineAbort() {
    clearThink(); // the interval must not outlive the stranded session
    L.gen++;
    L.timers.forEach(clearTimeout);
    L.timers = [];
    L.ctx?.closeWs?.();
    L.ctx?.stopDictation?.();
    L.open = false;
    L.closing = false;
    L.review = null;
    L.reviewing = false;
    L.firstReview = false;
    if (L.orb) { orbReadTeardown(); orbRevTeardown(); orbBlockClear(); L.orb = null; }
    L.segs = null; L.segView = 0; q7(".br7-segnav")?.remove();
    if (J.stage) { J.stage.style.cursor = ""; delete J.stage.dataset.orbup; }
    J.sess = false;
    J.sx = 0;
  }

  // The braid mic mirrors the app's dictation state (app.js broadcasts it).
  document.addEventListener("cc-voice-state", (e) => {
    if (!L.open) return;
    const mic = q7(".br7-mic");
    if (!mic) return;
    const listening = e.detail === "connecting" || e.detail === "rec";
    mic.classList.toggle("listening", listening);
    mic.classList.toggle("err", e.detail === "error");
    const inp = q7(".br7-input");
    if (inp) inp.placeholder = listening ? L.ctx.t("braid_listening") : (L.placeholder || L.ctx.t("placeholder"));
  });

  // Escape stands in for the retired back buttons: first it dismisses the open
  // transparency panel, otherwise it leaves whichever session surface is live.
  // Inert when the braid is showing the card field (app.js owns Escape there).
  document.addEventListener("keydown", (e) => {
    // Page/Home/End belong to the braid, not the document underneath it.
    // (The css lock already stops the page from scrolling away; this gives
    // the keys something sensible to do instead of nothing.)
    if (["PageUp", "PageDown", "Home", "End"].includes(e.key)
      && J.frame && J.frame.isConnected && !/^(TEXTAREA|INPUT)$/.test(e.target.tagName)) {
      e.preventDefault();
      const box = q7(".br7-msgs");
      if (L.open && box) {
        const step = e.key === "PageUp" ? -box.clientHeight * 0.8
          : e.key === "PageDown" ? box.clientHeight * 0.8
            : e.key === "Home" ? -box.scrollHeight : box.scrollHeight;
        box.scrollTop += step;
      } else if (!J.omega && !J.merge) {
        if (e.key === "PageDown") setFocus(J.focus + 1);
        else if (e.key === "PageUp") setFocus(J.focus - 1);
        else setFocus(e.key === "Home" ? 0 : J.nodes.length - 1);
      }
      return;
    }
    if (e.key !== "Escape") return;
    if (J.omega === "rest") { omegaExit(); return; }
    const tp = q7(".br7-tpanel");
    if (tp && !tp.hidden) { tp.hidden = true; return; }
    if (L.open && !L.closing) {
      const ctx = L.ctx;
      ctx.closeWs();
      inlineClose();
      ctx.reload();
    } else if (S.open && !S.closing) {
      const ctx = S.ctx;
      ctx.closeWs();
      teardown();
      ctx.reload();
    }
  });

  /* ══ session view (t5) ════════════════════════════════════ */

  const S = {
    open: false, closing: false, ctx: null, node: null, idx: 0,
    root: null, els: {}, knots: 0, review: null, editing: false,
    composerMode: "answer", chatless: false, reviewMode: false,
    wasSettled: false, timers: [], gen: 0,
  };

  const el = (cls) => (S.root ? S.root.querySelector(cls) : null);

  function sessionBuild(ctx, node) {
    const t = ctx.t;
    const div = document.createElement("div");
    div.id = "braidSession";
    div.innerHTML = `
      <div class="t5-col">
        <div class="t5-top">
          <button class="t5-back">${ctx.esc(t("exit"))} <span>· ${ctx.esc(t("exit_saved"))}</span></button>
          <span class="t5-step">${ctx.esc(t("braid_step", S.idx + 1, ctx.journey.total))}</span>
        </div>
        <div class="t5-topfade"></div>
        <div class="t5-hero">
          <div class="t5-orb" title="${ctx.esc(t("transparency"))}"></div>
          <div>
            <div class="t5-title">${ctx.esc(ctx.nodeTitle(node))}</div>
            <div class="t5-sub"></div>
          </div>
        </div>
        <div class="t5-tpanel" hidden>
          <div class="t5-tpanel-head">
            <span class="t5-tpanel-kicker">◎ ${ctx.esc(t("transparency"))}</span>
            <button class="t5-tclose">✕</button>
          </div>
          <div class="t5-tlabel">${ctx.esc(t("t_what"))}</div>
          <div class="t5-twhat"></div>
          <div class="t5-tlabel">${ctx.esc(t("t_compiled"))}</div>
          <div class="t5-tmono"></div>
        </div>
        <div class="t5-scroll">
          <div class="t5-flow">
            <svg width="900" height="700" viewBox="0 0 900 700" aria-hidden="true">
              <path data-thread d="" fill="none" stroke="var(--acc)" stroke-width="1.6" stroke-linecap="round" style="opacity:.5"></path>
              <g data-knots></g>
            </svg>
            <div class="t5-msgs"></div>
          </div>
        </div>
        <div class="t5-botfade"></div>
        <div class="t5-composer">
          <input class="t5-input" type="text" autocomplete="off" placeholder="${ctx.esc(t("placeholder"))}" disabled>
          <button class="t5-send" disabled>→</button>
        </div>
      </div>`;
    document.body.appendChild(div);
    S.root = div;

    el(".t5-back").addEventListener("click", () => {
      if (S.closing) return;
      ctx.closeWs();
      teardown();
      ctx.reload();
    });
    el(".t5-orb").addEventListener("click", toggleTransparency);
    el(".t5-tclose").addEventListener("click", toggleTransparency);
    el(".t5-send").addEventListener("click", sendComposer);
    el(".t5-input").addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); sendComposer(); }
    });
    orbInit();
  }

  function teardown() {
    S.timers.forEach(clearTimeout);
    S.timers = [];
    S.ctx?.stopDictation?.(); // a live recording must not outlive its input
    if (S.root) S.root.remove();
    S.root = null;
    S.open = false;
    S.closing = false;
    S.review = null;
  }

  function orbInit() {
    el(".t5-orb").innerHTML =
      '<div data-pig style="position:absolute;inset:11%;border-radius:99px;opacity:0;transition:opacity 1.1s ease;background:radial-gradient(circle, var(--pig, var(--acc)) 0%, color-mix(in srgb, var(--pig, var(--acc)) 76%, #14120c) 58%, color-mix(in srgb, var(--pig, var(--acc)) 30%, transparent) 86%, transparent 100%)"></div>'
      + '<svg width="100%" height="100%" viewBox="-19 -19 38 38" style="position:absolute;inset:0;overflow:visible">' + sphereSVG(16, 0.7, 0.32, "wire") + "</svg>";
  }

  function orbSet(p) {
    const pig = S.root && S.root.querySelector("[data-pig]");
    if (!pig) return;
    const fop = parseFloat(getComputedStyle(pig).getPropertyValue("--t4fop")) || 0.62;
    pig.style.opacity = (Math.max(0, Math.min(1, p)) * fop).toFixed(2);
  }

  /* Interviews have no fixed exchange count — the pigment approaches full
   * asymptotically per tied knot; the arriving draft completes it. */
  const orbProgress = () => 1 - Math.pow(0.82, S.knots);

  function toggleTransparency() {
    const p = el(".t5-tpanel");
    p.hidden = !p.hidden;
    el(".t5-orb").style.filter = p.hidden ? "" : "drop-shadow(0 0 14px color-mix(in srgb, var(--acc) 60%, transparent))";
  }

  function setSub(text) {
    const sub = el(".t5-sub");
    if (sub) sub.textContent = text ?? "";
  }

  function composeEnable(on, placeholder) {
    const inp = el(".t5-input"), btn = el(".t5-send");
    if (!inp) return;
    inp.disabled = !on;
    btn.disabled = !on;
    inp.style.opacity = on ? "1" : ".35";
    btn.style.opacity = on ? "1" : ".25";
    if (on) {
      if (placeholder) inp.placeholder = placeholder;
      inp.focus();
    }
  }

  function msg(kind, text) {
    const box = el(".t5-msgs");
    if (!box) return null;
    const d = document.createElement("div");
    d.className = `t5-${kind}`;
    d.dataset.k = kind;
    d.textContent = text;
    box.appendChild(d);
    layoutThread();
    return d;
  }

  /* The step's thread curves down the left of the transcript; every sent
   * answer ties a knot at its card's center. Recomputed on each append. */
  function layoutThread() {
    const flow = el(".t5-flow"), svg = flow && flow.querySelector("svg"), scroll = el(".t5-scroll");
    if (!flow || !svg) return;
    const H = Math.max(flow.scrollHeight, 700);
    svg.setAttribute("height", String(H));
    svg.setAttribute("viewBox", "0 0 900 " + H);
    const tx = (y) => 196 + 20 * Math.sin(y * 0.0045 + 1.2);
    const pts = [];
    for (let y = 0; y <= H; y += 70) pts.push([tx(y), y]);
    setDAttr(svg.querySelector("[data-thread]"), quadPath(pts));
    const msgs = flow.querySelector(".t5-msgs");
    let knots = "";
    msgs.querySelectorAll('[data-k="user"]').forEach((m) => {
      const y = m.offsetTop + msgs.offsetTop + m.offsetHeight / 2;
      knots += `<circle cx="${tx(y).toFixed(1)}" cy="${y}" r="3.6" fill="var(--acc)"></circle><circle cx="${tx(y).toFixed(1)}" cy="${y}" r="8" fill="none" stroke="var(--acc)" stroke-opacity=".3"></circle>`;
    });
    const wov = msgs.querySelector('[data-k="woven"]');
    if (wov) {
      const y = wov.offsetTop + msgs.offsetTop + wov.offsetHeight / 2;
      knots += `<circle cx="${tx(y).toFixed(1)}" cy="${y}" r="6" fill="var(--acc)"></circle><circle cx="${tx(y).toFixed(1)}" cy="${y}" r="12" fill="none" stroke="var(--acc)" stroke-opacity=".4"></circle>`;
    }
    svg.querySelector("[data-knots]").innerHTML = knots;
    if (scroll) scroll.scrollTop = scroll.scrollHeight;
  }

  function setDAttr(p, d) { p.setAttribute("d", d); }

  /** The socket died under an interactive control: say so, don't pretend. */
  function connLost() {
    composeEnable(false);
    if (S.chatless) setSub(S.ctx.t("conn_closed"));
    else msg("note", S.ctx.t("conn_closed"));
  }

  function sendComposer() {
    const inp = el(".t5-input");
    const text = inp && inp.value.trim();
    if (!text) return;
    const payload = S.composerMode === "amend"
      ? { type: "review_action", action: "feedback", text }
      : { type: "answer", text };
    if (!S.ctx.wsSend(payload)) return connLost();
    inp.value = "";
    S.ctx.voice?.sent?.();
    composeEnable(false);
    msg("user", text);
    if (S.composerMode === "amend") {
      S.composerMode = "answer";
      setSub(S.ctx.t("status_revising"));
    } else {
      S.knots++;
      orbSet(orbProgress());
    }
  }

  /* ── inline review card ─────────────────────────────────── */

  function quotesIn(text, quotes) {
    return quotes.filter((q) => text.includes(q)).length;
  }

  function buildReviewCard() {
    const { payload, currentText, edited } = S.review;
    const ctx = S.ctx, t = ctx.t;
    const box = el(".t5-msgs");
    if (!box) return;
    const old = box.querySelector('[data-k="draft"]');
    if (old) old.remove();

    const card = document.createElement("div");
    card.className = "t5-draft";
    card.dataset.k = "draft";

    const stale = payload.existing && S.node.status === "stale";
    const candidates = payload.mode === "candidates";
    const others = candidates ? payload.candidates.filter((c) => c !== currentText) : [];
    const verifiedN = candidates ? quotesIn(currentText, payload.verified_quotes) : payload.verified_quotes.length;

    const parts = [];
    parts.push(`<div class="t5-draft-kicker">${ctx.esc(payload.existing ? t("chip_authorized") : t("braid_draft_kicker"))}</div>`);
    if (S.editing) {
      parts.push(`<div class="t5-edit-area"><textarea data-edit>${ctx.esc(currentText)}</textarea></div>`);
    } else if (candidates) {
      parts.push(`<div class="t5-draft-body">${edited ? ctx.esc(currentText) : ctx.markVerbatim(currentText, payload.verified_quotes)}</div>`);
    } else {
      parts.push(`<div class="t5-draft-body">${ctx.renderFields(payload.draft, payload.verified_quotes, payload.warnings ?? [], { order: payload.field_order, playbook: S.node?.id })}</div>`);
    }
    if (stale) parts.push(`<div class="t5-stale">${ctx.esc(t("stale_note"))}</div>`);
    if (edited) parts.push(`<div class="t5-verify"><span class="tick">✓</span> ${ctx.esc(t("edited_by_you"))}</div>`);
    else if (verifiedN > 0) parts.push(`<div class="t5-verify"><span class="tick">✓</span> ${ctx.esc(t("verified", verifiedN))} · ${ctx.esc(t("braid_verbatim_note"))}</div>`);
    if (!S.editing && candidates && !edited && others.length) {
      parts.push(`<div class="t5-alts"><div class="t5-alts-label">${ctx.esc(t("alt_label"))}</div>${others
        .map((c, i) => `<button class="t5-alt" data-alt="${i}">${ctx.markVerbatim(c, payload.verified_quotes)}</button>`)
        .join("")}</div>`);
    }
    const acts = [];
    if (candidates) acts.push(`<button class="t5-ghost" data-edit-btn>${ctx.esc(S.editing ? t("cancel_edit") : t("edit_wording"))}</button>`);
    if (S.editing) acts.push(`<button class="t5-auth" data-save>${ctx.esc(t("save_wording"))}</button>`);
    else {
      acts.push(`<button class="t5-ghost" data-amend>${ctx.esc(t("braid_amend"))}</button>`);
      if (S.reviewMode || payload.existing) {
        acts.push(`<button class="t5-ghost" data-reprocess>${ctx.esc(S.node.kind === "derived" ? t("reprocess") : t("reprocess_conversation"))}</button>`);
      }
      if (S.reviewMode && S.node.kind === "conversation") {
        acts.push(`<button class="t5-ghost" data-restart>${ctx.esc(t("restart_interview"))}</button>`);
      }
      acts.push(`<button class="t5-auth" data-auth>${ctx.esc(t("braid_authorize"))}</button>`);
    }
    parts.push(`<div class="t5-acts">${acts.join("")}</div>`);
    if (payload.authorize_language) parts.push(`<div class="t5-authlang">${ctx.esc(payload.authorize_language)}</div>`);
    card.innerHTML = parts.join("");
    box.appendChild(card);

    card.querySelectorAll("[data-alt]").forEach((b) =>
      b.addEventListener("click", () => {
        S.review.currentText = others[Number(b.dataset.alt)];
        buildReviewCard();
      }));
    const editBtn = card.querySelector("[data-edit-btn]");
    if (editBtn) editBtn.addEventListener("click", () => {
      S.editing = !S.editing;
      buildReviewCard();
    });
    const save = card.querySelector("[data-save]");
    if (save) save.addEventListener("click", () => {
      const ta = card.querySelector("[data-edit]");
      const text = ta && ta.value.trim();
      if (text) {
        S.review.currentText = text;
        S.review.edited = true;
      }
      S.editing = false;
      buildReviewCard();
    });
    const amend = card.querySelector("[data-amend]");
    if (amend) amend.addEventListener("click", () => {
      const on = S.composerMode !== "amend";
      if (on && !ctx.wsLive()) return connLost();
      S.composerMode = on ? "amend" : "answer";
      amend.classList.toggle("active", on);
      composeEnable(on, t("amend_placeholder"));
    });
    const reprocess = card.querySelector("[data-reprocess]");
    if (reprocess) reprocess.addEventListener("click", () => {
      if (!ctx.wsSend({ type: "review_action", action: "reprocess" })) return connLost();
      setSub(t("status_revising"));
      card.querySelectorAll("button").forEach((b) => { b.disabled = true; });
    });
    const restart = card.querySelector("[data-restart]");
    if (restart) restart.addEventListener("click", () => {
      ctx.closeWs();
      el(".t5-msgs").innerHTML = "";
      S.review = null;
      S.reviewMode = false;
      S.chatless = S.node.kind === "derived";
      S.knots = 0;
      orbSet(0);
      setSub(ctx.nodeDesc(S.node));
      layoutThread();
      ctx.connect(S.node.id, { resuming: false, review: false, surface: braidSurface });
    });
    const auth = card.querySelector("[data-auth]");
    if (auth) auth.addEventListener("click", () => {
      const m = { type: "review_action", action: "authorize" };
      if (candidates) m.value = S.review.currentText;
      if (!ctx.wsSend(m)) return connLost();
      card.querySelectorAll("button").forEach((b) => { b.disabled = true; });
    });
    layoutThread();
  }

  /* ── authorize → close ceremony → journey weave ─────────── */

  function sealAndClose() {
    const ctx = S.ctx, t = ctx.t;
    S.closing = true;
    const card = S.root && S.root.querySelector('[data-k="draft"]');
    if (card) {
      card.classList.add("sealed");
      const acts = card.querySelector(".t5-acts");
      if (acts) acts.remove();
    }
    orbSet(1);
    msg("woven", t("braid_woven_in"));
    setSub(t("braid_authored_sub"));
    const orb = el(".t5-orb");
    if (orb) {
      orb.style.animation = "none";
      requestAnimationFrame(() => { orb.style.animation = "t4solidify 1.5s cubic-bezier(.25,.75,.2,1)"; });
    }
    // The step that wakes next, in journey order, for the parting sub-line.
    const after = S.idx + 1 < J.nodes.length && !S.wasSettled ? J.nodes[S.idx + 1] : null;
    S.timers.push(setTimeout(() => {
      const scroll = el(".t5-scroll"), comp = el(".t5-composer"), fade = el(".t5-botfade");
      [scroll, comp, fade].forEach((e) => {
        if (e) { e.style.transition = "opacity .7s ease"; e.style.opacity = "0"; e.style.pointerEvents = "none"; }
      });
      const hero = el(".t5-hero");
      if (hero) {
        hero.style.transition = "top 1.15s cubic-bezier(.3,.7,.2,1)";
        hero.style.top = "42dvh";
      }
      if (orb) {
        orb.style.transition = "filter .35s ease, width 1.15s cubic-bezier(.3,.7,.2,1), height 1.15s cubic-bezier(.3,.7,.2,1)";
        orb.style.width = "96px";
        orb.style.height = "96px";
        orb.style.animation = "none";
        S.timers.push(setTimeout(() => { orb.style.animation = "t4solidify 1.5s cubic-bezier(.25,.75,.2,1)"; }, 1100));
      }
      setSub(after ? t("braid_next_wakes", ctx.nodeTitle(after)) : S.wasSettled ? t("braid_authored_sub") : t("braid_journey_done"));
      S.timers.push(setTimeout(() => {
        ctx.closeWs();
        const idx = S.idx, wasSettled = S.wasSettled;
        teardown();
        if (!wasSettled && J.frame && J.frame.isConnected) {
          startTick();
          startWeave(idx);
        } else {
          ctx.reload();
        }
      }, 2700));
    }, 1600));
  }

  /* ── the WS surface: braid session rendering of the message flow ── */

  const braidSurface = {
    say(text, anchor) {
      if (S.chatless) return setSub(text);
      if (anchor) msg("note", S.ctx.t("anchor_label"));
      msg("say", text);
    },
    note(text) {
      const localized = S.ctx.localizeNote(text);
      if (S.chatless || S.review) setSub(localized);
      else msg("note", localized);
    },
    error(text) {
      if (S.chatless) setSub(text);
      else msg("error", text);
    },
    ask(prompt) {
      S.composerMode = "answer";
      const t = S.ctx.t;
      const ph = prompt && prompt.includes("esume") ? t("placeholder_resume")
        : prompt && prompt !== "you" ? prompt : t("placeholder");
      composeEnable(true, ph);
    },
    review(payload) {
      S.review = { payload, currentText: payload.candidates[0] ?? "", edited: false };
      S.editing = false;
      S.composerMode = "answer";
      composeEnable(false);
      orbSet(1);
      setSub(payload.existing ? S.ctx.nodeDesc(S.node) : S.ctx.t("braid_draft_ready"));
      buildReviewCard();
    },
    done(outcome) {
      if (outcome === "authorized") sealAndClose();
      else if (!S.chatless) msg("note", S.ctx.t("session_saved", outcome));
    },
    closed() {
      if (!S.open || S.closing) return;
      composeEnable(false);
      if (S.chatless) setSub(S.ctx.t("conn_closed"));
      else msg("note", S.ctx.t("conn_closed"));
    },
  };

  /* ── entry: open a step's session ───────────────────────── */

  async function openSession(id, ctx) {
    if (S.open) return;
    const node = ctx.journey.nodes.find((n) => n.id === id);
    if (!node || node.status === "planned") return;

    S.open = true;
    S.closing = false;
    const my = ++S.gen; // stale continuations must not touch a later session
    S.ctx = ctx;
    S.node = node;
    S.idx = ctx.journey.nodes.findIndex((n) => n.id === id);
    S.knots = 0;
    S.review = null;
    S.editing = false;
    S.composerMode = "answer";
    // The braid may know the step is woven before the server model reloads
    // (the ~5s ceremony window) — never reopen a woven step as an interview.
    S.reviewMode = ctx.isSettled(node.status) || J.status[S.idx] === "done";
    S.chatless = S.reviewMode || node.kind === "derived";
    S.wasSettled = S.reviewMode;

    sessionBuild(ctx, node);
    setSub(S.chatless && !S.reviewMode ? ctx.t("status_preparing") : ctx.nodeDesc(node));
    layoutThread();

    // Transparency panel content — same sources as the modal.
    fetch(`/api/playbook/${id}?lang=${ctx.lang}`)
      .then((r) => r.json())
      .then((pb) => {
        if (!S.open || S.gen !== my) return;
        el(".t5-twhat").textContent = (ctx.lang !== "en" ? `${ctx.t("playbook_lang_note")}\n\n` : "") + pb.purpose;
        el(".t5-tmono").innerHTML = ctx.compiledHtml(pb.compiled);
      })
      .catch(() => {});

    // The recorded conversation flows through the same transcript: resumed
    // sessions continue it, settled ones show it above the review card.
    let resuming = false;
    if (node.kind === "conversation" && (node.status === "in_progress" || S.reviewMode)) {
      try {
        const res = await fetch(ctx.api(`/api/session/${id}`));
        if (!S.open || S.gen !== my) return;
        if (res.ok) {
          const saved = await res.json();
          if (!S.open || S.gen !== my) return;
          const replay = ctx.collapseCaptures?.(saved.exchange ?? []) ?? saved.exchange ?? [];
          for (const e of replay) {
            if (e.card) {
              const cd = captureCardEl(e.card, ctx, node.id);
              const cbox = el(".t5-msgs");
              if (cbox && cd) cbox.appendChild(cd);
              continue;
            }
            const d = msg(e.speaker === "user" ? "user" : "say", e.text);
            if (d) d.style.animation = "none";
          }
          S.knots = (saved.exchange ?? []).filter((e) => e.speaker === "user").length;
          orbSet(S.reviewMode ? 1 : orbProgress());
          if (node.status === "in_progress") {
            msg("note", ctx.t("resumed_note"));
            resuming = true;
          }
        }
      } catch { /* no recording — fresh start */ }
    }
    if (!S.open || S.gen !== my) return; // closed or reopened while fetching

    ctx.connect(id, { resuming, review: S.reviewMode, surface: braidSurface });
  }

  /* Route an open request the same way a field click does: every openable
   * step talks inline beside its node (woven ones review in place). Only when
   * there is no field on screen do we fall back to the page view. */
  function openAny(id, ctx) {
    const node = ctx.journey.nodes.find((n) => n.id === id);
    if (!node) return;
    const j = J.nodes.findIndex((n) => n.id === id);
    if (j >= 0 && J.stage && J.stage.isConnected) return inlineOpen(j);
    return openSession(id, ctx); // no field on screen — fall back to the page view
  }

  /* ══ public seam ══════════════════════════════════════════ */

  const wide = matchMedia("(min-width: 900px)");
  wide.addEventListener?.("change", () => {
    if (L.open) inlineAbort(); // leaving braid mode must not strand the interview
    if (J.ctx) J.ctx.reload();
  });

  window.Braid = {
    ready: true,

    active() {
      if (!this.ready) return false;
      if (window.Capacitor?.isNativePlatform?.()) return false;
      if (localStorage.getItem("braid") === "0") return false;
      return wide.matches;
    },

    renderJourney,
    openSession: openAny,
    /** Close any live inline session (ws included) — called by the app when
     * the braid stops being the active journey surface. */
    abortSession() { if (L.open) inlineAbort(); },
    _debug: () => ({ orb: L.orb ? { nameP: +L.orb.nameP.toFixed(3), nameUp: L.orb.nameUp, base: +L.orb.base.toFixed(3), sats: Object.keys(L.orb.sats), phases: Object.values(L.orb.sats).map((s2) => s2.phase), rev: L.orb.rev ? { K: +L.orb.rev.K.toFixed(3), phase: L.orb.rev.phase, launchMul: +L.orb.rev.launchMul.toFixed(2), catch: L.orb.rev.orbitCatch, launched: L.orb.rev.ns.map((n2) => Boolean(L.orb.sats[n2]?.launch)), ks: L.orb.rev.ns.map((n2) => +(L.orb.sats[n2]?.k ?? -1).toFixed(2)), angles: L.orb.rev.ns.map((n2) => +(L.orb.sats[n2]?.angle ?? 0).toFixed(2)) } : null } : null, raf: J.raf, sOpen: S.open, lOpen: L.open, sess: J.sess, sx: J.sx, focus: J.focus, status: J.status.join(","), syncs: J._syncs || 0, syncSkips: J._syncSkips || 0, merge: Boolean(J.merge), pendingNext: J.pendingNext, hov: J.hovOn, hovK: J.hovK, nameP: J.nameP, ov: J.ov, ovWake: J.ovWake, ovKind: J.ovKind, ovHold: ovHold(), wake: !!J.wake, think: !!J.think, sat: J.sat ? (J.sat.offT ? "fading" : "on") : null, thinkIdx: J.think && J.ctx ? (J.think.i + Math.floor(Math.max(0, (performance.now() - J.think.t0) / 2000))) % J.ctx.t("braid_think_pool").length : null }),
    _frame: (ts) => { if (J.loop) J.loop(ts); },
  };
})();
