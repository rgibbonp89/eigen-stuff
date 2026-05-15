import React, { useState, useEffect, useRef, useMemo } from 'react';
import { LineChart, Line, XAxis, YAxis, ResponsiveContainer, Tooltip, CartesianGrid, Legend, ReferenceLine } from 'recharts';
import { Play, Pause, RotateCcw, Sparkles } from 'lucide-react';

// ─────────────────────────────────────────────────────────────────────────────
// Typography & color tokens (matched to prior widget)
// ─────────────────────────────────────────────────────────────────────────────
const FONT_IMPORT = `
@import url('https://fonts.googleapis.com/css2?family=Crimson+Pro:ital,wght@0,400;0,500;0,600;0,700;1,400&family=JetBrains+Mono:wght@400;500;600&display=swap');
.serif { font-family: 'Crimson Pro', Georgia, serif; }
.mono  { font-family: 'JetBrains Mono', monospace; }
`;

const C = {
  bg:       '#f5f0e6',
  bgAlt:    '#ebe4d4',
  ink:      '#1a1814',
  inkSoft:  '#4a463d',
  inkFaint: '#8a8475',
  rule:     '#c9c0a8',
  v1:       '#7a2424',   // burgundy = first eigendirection
  v2:       '#2d5a5a',   // teal = second eigendirection
  v:        '#1a1814',   // ink = generic test vector
  Mv:       '#b87333',   // copper = transformed vector
  grid:     '#dcd4bd',
};

// ─────────────────────────────────────────────────────────────────────────────
// 2x2 utilities
// ─────────────────────────────────────────────────────────────────────────────
const rot = (t) => [Math.cos(t), -Math.sin(t), Math.sin(t), Math.cos(t)];
const tT  = (M) => [M[0], M[2], M[1], M[3]];
const mm  = (A, B) => [
  A[0]*B[0]+A[1]*B[2], A[0]*B[1]+A[1]*B[3],
  A[2]*B[0]+A[3]*B[2], A[2]*B[1]+A[3]*B[3],
];
const mv = (M, v) => [M[0]*v[0]+M[1]*v[1], M[2]*v[0]+M[3]*v[1]];
const dg = (a, b) => [a, 0, 0, b];
const angDeg = (a, b) => {
  const ca = Math.atan2(a[1], a[0]);
  const cb = Math.atan2(b[1], b[0]);
  let d = (cb - ca) * 180 / Math.PI;
  while (d > 180) d -= 360;
  while (d < -180) d += 360;
  return d;
};
const norm = (v) => Math.hypot(v[0], v[1]);

const buildM = (l1, l2, th) => mm(mm(rot(th), dg(l1, l2)), tT(rot(th)));
const expMinus = (t, l1, l2, th) => mm(mm(rot(th), dg(Math.exp(-t*l1), Math.exp(-t*l2))), tT(rot(th)));

// ─────────────────────────────────────────────────────────────────────────────
// Shared SVG helpers
// ─────────────────────────────────────────────────────────────────────────────
function useDrag(svgRef, fromScreen) {
  const [dragging, setDragging] = useState(null); // 'v' | 'r' | null
  const onDown = (key) => (e) => { e.preventDefault(); setDragging(key); };
  const onUp = () => setDragging(null);
  const makeMove = (handler) => (e) => {
    if (!dragging) return;
    const svg = svgRef.current;
    if (!svg) return;
    const pt = svg.createSVGPoint();
    const evt = e.touches ? e.touches[0] : e;
    pt.x = evt.clientX; pt.y = evt.clientY;
    const m = svg.getScreenCTM();
    if (!m) return;
    const lp = pt.matrixTransform(m.inverse());
    handler(dragging, fromScreen(lp.x, lp.y));
  };
  return { dragging, onDown, onUp, makeMove };
}

function GridAxes({ W, H, cx, cy, S, faint = false }) {
  const lines = [];
  for (let k = -3; k <= 3; k++) {
    lines.push(
      <line key={`v${k}`} x1={cx + k*S} y1={0} x2={cx + k*S} y2={H} stroke={C.grid}
            strokeWidth="0.5" opacity={k === 0 ? (faint ? 0.4 : 0.7) : (faint ? 0.15 : 0.3)} />,
      <line key={`h${k}`} x1={0} y1={cy + k*S} x2={W} y2={cy + k*S} stroke={C.grid}
            strokeWidth="0.5" opacity={k === 0 ? (faint ? 0.4 : 0.7) : (faint ? 0.15 : 0.3)} />
    );
  }
  return <>{lines}</>;
}

function Arrow({ from, to, color, width = 2, label, dashed = false, opacity = 1 }) {
  const id = `arrh-${color.replace('#', '')}`;
  return (
    <>
      <defs>
        <marker id={id} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
          <path d="M 0 0 L 10 5 L 0 10 z" fill={color} />
        </marker>
      </defs>
      <line x1={from.x} y1={from.y} x2={to.x} y2={to.y} stroke={color} strokeWidth={width}
            markerEnd={`url(#${id})`} strokeDasharray={dashed ? '4 4' : undefined} opacity={opacity} />
      {label && (
        <text x={to.x + 8} y={to.y - 6} fontSize="13" fill={color} className="serif" fontStyle="italic">{label}</text>
      )}
    </>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// PANEL 1 — "What makes an eigenvector special?"
// Drag a vector v around. See Mv. Most directions Mv rotates away from v;
// at the eigenvectors it lines up perfectly with v.
// ─────────────────────────────────────────────────────────────────────────────
function Panel1({ lam1, lam2, theta }) {
  const W = 360, H = 320, S = 70;
  const cx = W/2, cy = H/2;
  const toScreen = (v) => ({ x: cx + v[0]*S, y: cy - v[1]*S });
  const fromScreen = (px, py) => [(px - cx)/S, -(py - cy)/S];

  const [v, setV] = useState([1.3, 0.6]);
  const svgRef = useRef(null);
  const { onDown, onUp, makeMove } = useDrag(svgRef, fromScreen);
  const onMove = makeMove((_, val) => {
    const clamped = [Math.max(-2.4, Math.min(2.4, val[0])), Math.max(-2.4, Math.min(2.4, val[1]))];
    setV(clamped);
  });

  const M = buildM(lam1, lam2, theta);
  const Mv = mv(M, v);

  // angle between v and Mv (in degrees)
  const ang = Math.abs(angDeg(v, Mv));
  const angDisplay = Math.min(ang, 180 - ang); // unsigned, ∈ [0, 90]
  const aligned = angDisplay < 3; // close to eigenvector

  // scaling factor (only meaningful if aligned)
  const scale = norm(Mv) / norm(v);

  // eigenvector lines
  const e1a = toScreen([Math.cos(theta)*2.2, Math.sin(theta)*2.2]);
  const e1b = toScreen([-Math.cos(theta)*2.2, -Math.sin(theta)*2.2]);
  const e2a = toScreen([-Math.sin(theta)*2.2, Math.cos(theta)*2.2]);
  const e2b = toScreen([Math.sin(theta)*2.2, -Math.cos(theta)*2.2]);

  const vS = toScreen(v);
  const MvS = toScreen(Mv);
  const origin = { x: cx, y: cy };

  return (
    <div>
      <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} className="w-full h-auto select-none touch-none"
           style={{ maxHeight: 360 }}
           onMouseMove={onMove} onMouseUp={onUp} onMouseLeave={onUp}
           onTouchMove={onMove} onTouchEnd={onUp}>
        <rect x="0" y="0" width={W} height={H} fill={C.bg} />
        <GridAxes W={W} H={H} cx={cx} cy={cy} S={S} faint />

        {/* eigenvector lines (faint, only shown if aligned reveals them) */}
        <line x1={e1a.x} y1={e1a.y} x2={e1b.x} y2={e1b.y} stroke={C.v1}
              strokeWidth="1" strokeDasharray="3 4" opacity={aligned ? 0.7 : 0.18} />
        <line x1={e2a.x} y1={e2a.y} x2={e2b.x} y2={e2b.y} stroke={C.v2}
              strokeWidth="1" strokeDasharray="3 4" opacity={aligned ? 0.7 : 0.18} />

        {/* Mv (transformed) */}
        <Arrow from={origin} to={MvS} color={C.Mv} width={2.4} label="Mv" />
        {/* v (input) */}
        <Arrow from={origin} to={vS} color={C.v} width={2.4} label="v" />

        {/* drag handle */}
        <g onMouseDown={onDown('v')} onTouchStart={onDown('v')} style={{ cursor: 'grab' }}>
          <circle cx={vS.x} cy={vS.y} r="14" fill="transparent" />
          <circle cx={vS.x} cy={vS.y} r="5" fill={C.v} />
        </g>

        {/* readout */}
        <g transform={`translate(10, 18)`}>
          {aligned ? (
            <>
              <rect x="-4" y="-12" width="220" height="36" fill={C.v1} opacity="0.12" stroke={C.v1} strokeWidth="0.7" />
              <text x="2" y="3" className="mono" fontSize="11" fill={C.v1} fontWeight="600">EIGENVECTOR FOUND</text>
              <text x="2" y="18" className="mono" fontSize="10" fill={C.ink}>Mv = {scale.toFixed(2)} · v  (λ = {scale.toFixed(2)})</text>
            </>
          ) : (
            <>
              <rect x="-4" y="-12" width="220" height="36" fill={C.bgAlt} opacity="0.85" stroke={C.rule} strokeWidth="0.5" />
              <text x="2" y="3" className="mono" fontSize="11" fill={C.inkSoft}>v rotated by {angDisplay.toFixed(1)}°</text>
              <text x="2" y="18" className="mono" fontSize="10" fill={C.inkFaint}>‖Mv‖ / ‖v‖ = {scale.toFixed(2)}</text>
            </>
          )}
        </g>
      </svg>
      <p className="serif text-sm italic mt-2" style={{ color: C.inkSoft }}>
        Drag the black dot to rotate <em>v</em>. For most directions, the orange <em>Mv</em> points somewhere
        different from <em>v</em>. Find the two angles where they line up perfectly — those are the
        eigenvectors, and the scaling factor at that moment is the eigenvalue.
      </p>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// PANEL 2 — "The eigenbasis decoupling"
// Drag r. See its decomposition r = r̃₁ v₁ + r̃₂ v₂. Apply M and watch
// each component scale independently by its eigenvalue.
// ─────────────────────────────────────────────────────────────────────────────
function Panel2({ lam1, lam2, theta }) {
  const W = 360, H = 320, S = 60;
  const cx = W/2, cy = H/2;
  const toScreen = (v) => ({ x: cx + v[0]*S, y: cy - v[1]*S });
  const fromScreen = (px, py) => [(px - cx)/S, -(py - cy)/S];

  const [r, setR] = useState([1.5, 1.2]);
  const [showAfter, setShowAfter] = useState(false); // false: show r; true: show Mr
  const svgRef = useRef(null);
  const { onDown, onUp, makeMove } = useDrag(svgRef, fromScreen);
  const onMove = makeMove((_, val) => {
    const clamped = [Math.max(-2.6, Math.min(2.6, val[0])), Math.max(-2.6, Math.min(2.6, val[1]))];
    setR(clamped);
  });

  // r in eigenbasis: r̃ = V^T r,   V = R(theta)
  const V = rot(theta);
  const Vt = tT(V);
  const rTilde = mv(Vt, r);  // [r̃₁, r̃₂]

  // components in standard coords
  const v1 = [Math.cos(theta), Math.sin(theta)];
  const v2 = [-Math.sin(theta), Math.cos(theta)];
  const comp1 = [v1[0]*rTilde[0], v1[1]*rTilde[0]];   // r̃₁ · v₁ in standard coords
  const comp2 = [v2[0]*rTilde[1], v2[1]*rTilde[1]];   // r̃₂ · v₂

  // after applying M: components scale to lam1 * r̃₁ and lam2 * r̃₂
  const rTildeAfter = [lam1 * rTilde[0], lam2 * rTilde[1]];
  const comp1A = [v1[0]*rTildeAfter[0], v1[1]*rTildeAfter[0]];
  const comp2A = [v2[0]*rTildeAfter[1], v2[1]*rTildeAfter[1]];
  const Mr = [comp1A[0] + comp2A[0], comp1A[1] + comp2A[1]];

  // what to draw
  const display = showAfter ? {
    target: Mr,
    c1: comp1A,
    c2: comp2A,
    tilde: rTildeAfter,
    label: 'Mr',
  } : {
    target: r,
    c1: comp1,
    c2: comp2,
    tilde: rTilde,
    label: 'r',
  };

  const origin = { x: cx, y: cy };
  const tS = toScreen(display.target);
  const cornerS = toScreen(display.c1); // end of v₁ component starting from origin

  // eigenvector axes (longer, prominent)
  const e1a = toScreen([v1[0]*2.6, v1[1]*2.6]);
  const e1b = toScreen([-v1[0]*2.6, -v1[1]*2.6]);
  const e2a = toScreen([v2[0]*2.6, v2[1]*2.6]);
  const e2b = toScreen([-v2[0]*2.6, -v2[1]*2.6]);

  // parallelogram completion: origin → c1 → c1+c2 (=target). Show c2 leg starting from c1.
  const c2Start = toScreen(display.c1);
  const c2End = toScreen([display.c1[0]+display.c2[0], display.c1[1]+display.c2[1]]);

  return (
    <div>
      <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} className="w-full h-auto select-none touch-none"
           style={{ maxHeight: 360 }}
           onMouseMove={onMove} onMouseUp={onUp} onMouseLeave={onUp}
           onTouchMove={onMove} onTouchEnd={onUp}>
        <rect x="0" y="0" width={W} height={H} fill={C.bg} />
        <GridAxes W={W} H={H} cx={cx} cy={cy} S={S} faint />

        {/* eigenbasis axes */}
        <line x1={e1a.x} y1={e1a.y} x2={e1b.x} y2={e1b.y} stroke={C.v1}
              strokeWidth="1.2" strokeDasharray="2 4" opacity="0.7" />
        <line x1={e2a.x} y1={e2a.y} x2={e2b.x} y2={e2b.y} stroke={C.v2}
              strokeWidth="1.2" strokeDasharray="2 4" opacity="0.7" />
        <text x={e1a.x + 6} y={e1a.y - 4} fontSize="11" className="mono" fill={C.v1}>v₁</text>
        <text x={e2a.x + 6} y={e2a.y - 4} fontSize="11" className="mono" fill={C.v2}>v₂</text>

        {/* the two components, drawn head-to-tail as a parallelogram */}
        <Arrow from={origin} to={cornerS} color={C.v1} width={2.6} />
        <Arrow from={c2Start} to={c2End} color={C.v2} width={2.6} />

        {/* dashed completion lines */}
        <line x1={cornerS.x} y1={cornerS.y} x2={tS.x} y2={tS.y}
              stroke={C.v2} strokeWidth="0.8" strokeDasharray="2 3" opacity="0.4" />
        <line x1={c2End.x} y1={c2End.y} x2={tS.x} y2={tS.y}
              stroke={C.v1} strokeWidth="0.8" strokeDasharray="2 3" opacity="0.4" />

        {/* the resultant vector r (or Mr) */}
        <Arrow from={origin} to={tS} color={C.ink} width={1.6} dashed
               label={display.label} opacity={0.85} />

        {/* drag handle (always on r position, even when showing Mr) */}
        {!showAfter && (
          <g onMouseDown={onDown('r')} onTouchStart={onDown('r')} style={{ cursor: 'grab' }}>
            <circle cx={tS.x} cy={tS.y} r="14" fill="transparent" />
            <circle cx={tS.x} cy={tS.y} r="5" fill={C.ink} />
          </g>
        )}

        {/* readout box */}
        <g transform={`translate(10, 18)`}>
          <rect x="-4" y="-12" width="200" height="56" fill={C.bgAlt} opacity="0.92" stroke={C.rule} strokeWidth="0.5" />
          <text x="2" y="3" className="mono" fontSize="10" fill={C.inkSoft}>
            {display.label} = (<tspan fill={C.v1} fontWeight="600">{display.tilde[0].toFixed(2)}</tspan>) v₁ + (<tspan fill={C.v2} fontWeight="600">{display.tilde[1].toFixed(2)}</tspan>) v₂
          </text>
          {showAfter ? (
            <>
              <text x="2" y="20" className="mono" fontSize="10" fill={C.inkSoft}>
                = (λ₁·<tspan fill={C.v1}>{rTilde[0].toFixed(2)}</tspan>) v₁ + (λ₂·<tspan fill={C.v2}>{rTilde[1].toFixed(2)}</tspan>) v₂
              </text>
              <text x="2" y="36" className="mono" fontSize="10" fill={C.ink}>
                each component scaled independently
              </text>
            </>
          ) : (
            <text x="2" y="20" className="mono" fontSize="10" fill={C.inkFaint}>
              eigenbasis coordinates of r
            </text>
          )}
        </g>
      </svg>

      <div className="mt-3 flex items-center gap-3">
        <button onClick={() => setShowAfter(s => !s)}
                className="px-3 py-1.5 mono text-xs uppercase tracking-wider rounded"
                style={{ background: showAfter ? C.bg : C.ink, color: showAfter ? C.ink : C.bg,
                         border: `1px solid ${C.ink}` }}>
          {showAfter ? '← back to r' : 'apply M →'}
        </button>
        <span className="serif italic text-sm" style={{ color: C.inkSoft }}>
          {showAfter ? 'each colored arrow scaled by its eigenvalue' : 'r decomposed along the eigenbasis'}
        </span>
      </div>
      <p className="serif text-sm italic mt-3" style={{ color: C.inkSoft }}>
        Drag <em>r</em> anywhere. The burgundy and teal arrows are its components along the two
        eigenvectors. Hit <em>apply M</em>: in the standard basis it's a mess, but in the eigenbasis
        each component just gets multiplied by its own eigenvalue. <em>That's</em> the decoupling.
      </p>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// PANEL 3 — "Eigenvalues are decay rates"
// Show r(t) = e^{-tM} r(0). Time slider. See trajectory bend along
// fast/slow eigendirections. Side plot shows each component's exponential.
// ─────────────────────────────────────────────────────────────────────────────
function Panel3({ lam1, lam2, theta }) {
  const W = 320, H = 280, S = 50;
  const cx = W/2, cy = H/2;
  const toScreen = (v) => ({ x: cx + v[0]*S, y: cy - v[1]*S });
  const fromScreen = (px, py) => [(px - cx)/S, -(py - cy)/S];

  const [r0, setR0] = useState([2.0, 1.5]);
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const lastTs = useRef(null);
  const tMax = 5;

  const svgRef = useRef(null);
  const { onDown, onUp, makeMove } = useDrag(svgRef, fromScreen);
  const onMove = makeMove((_, val) => {
    const clamped = [Math.max(-2.6, Math.min(2.6, val[0])), Math.max(-2.6, Math.min(2.6, val[1]))];
    setR0(clamped);
  });

  useEffect(() => {
    if (!playing) { lastTs.current = null; return; }
    let raf;
    const step = (ts) => {
      if (lastTs.current == null) lastTs.current = ts;
      const dt = (ts - lastTs.current) / 1000;
      lastTs.current = ts;
      setT((cur) => {
        const nxt = cur + dt * 0.6;
        if (nxt >= tMax) { setPlaying(false); return tMax; }
        return nxt;
      });
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [playing]);

  const reset = () => { setT(0); setPlaying(false); };

  const rt = mv(expMinus(t, lam1, lam2, theta), r0);

  // trajectory
  const traj = [];
  for (let i = 0; i <= 80; i++) {
    const tt = (i/80) * tMax;
    traj.push(mv(expMinus(tt, lam1, lam2, theta), r0));
  }

  // eigenbasis axes
  const v1 = [Math.cos(theta), Math.sin(theta)];
  const v2 = [-Math.sin(theta), Math.cos(theta)];
  const e1a = toScreen([v1[0]*2.6, v1[1]*2.6]);
  const e1b = toScreen([-v1[0]*2.6, -v1[1]*2.6]);
  const e2a = toScreen([v2[0]*2.6, v2[1]*2.6]);
  const e2b = toScreen([-v2[0]*2.6, -v2[1]*2.6]);

  // decay data for plot
  const data = useMemo(() => {
    const r0t = mv(tT(rot(theta)), r0);
    const N = 100;
    const arr = [];
    for (let i = 0; i <= N; i++) {
      const tt = (i/N) * tMax;
      arr.push({
        t: tt,
        c1: Math.abs(r0t[0]) * Math.exp(-lam1 * tt),
        c2: Math.abs(r0t[1]) * Math.exp(-lam2 * tt),
      });
    }
    return arr;
  }, [r0, lam1, lam2, theta]);

  const tickStyle = { fill: C.inkSoft, fontSize: 10, fontFamily: 'JetBrains Mono, monospace' };
  const r0S = toScreen(r0);
  const rtS = toScreen(rt);
  const origin = { x: cx, y: cy };

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      <div>
        <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} className="w-full h-auto select-none touch-none"
             style={{ maxHeight: 320 }}
             onMouseMove={onMove} onMouseUp={onUp} onMouseLeave={onUp}
             onTouchMove={onMove} onTouchEnd={onUp}>
          <rect x="0" y="0" width={W} height={H} fill={C.bg} />
          <GridAxes W={W} H={H} cx={cx} cy={cy} S={S} faint />

          {/* eigenbasis axes */}
          <line x1={e1a.x} y1={e1a.y} x2={e1b.x} y2={e1b.y} stroke={C.v1}
                strokeWidth="1" strokeDasharray="3 4" opacity="0.6" />
          <line x1={e2a.x} y1={e2a.y} x2={e2b.x} y2={e2b.y} stroke={C.v2}
                strokeWidth="1" strokeDasharray="3 4" opacity="0.6" />

          {/* trajectory */}
          <polyline
            points={traj.map(p => { const s = toScreen(p); return `${s.x},${s.y}`; }).join(' ')}
            stroke={C.inkFaint} strokeWidth="1" fill="none" strokeDasharray="2 3" />

          {/* r(0) */}
          <g onMouseDown={onDown('r')} onTouchStart={onDown('r')} style={{ cursor: 'grab' }}>
            <circle cx={r0S.x} cy={r0S.y} r="14" fill="transparent" />
            <circle cx={r0S.x} cy={r0S.y} r="4" fill="none" stroke={C.inkSoft} strokeWidth="1.5" />
            <text x={r0S.x + 8} y={r0S.y - 6} fontSize="10" className="serif" fontStyle="italic" fill={C.inkSoft}>r(0)</text>
          </g>

          {/* r(t) — current */}
          <Arrow from={origin} to={rtS} color={C.ink} width={1.8} />
          <circle cx={rtS.x} cy={rtS.y} r="5" fill={C.ink} />
          <text x={rtS.x + 8} y={rtS.y - 8} fontSize="12" className="serif" fontStyle="italic" fill={C.ink}>r(t)</text>
        </svg>

        {/* controls */}
        <div className="mt-2 flex items-center gap-2">
          <button onClick={() => setPlaying(p => !p)}
                  className="p-1.5 rounded" style={{ background: C.ink, color: C.bg }}>
            {playing ? <Pause size={14} /> : <Play size={14} />}
          </button>
          <button onClick={reset}
                  className="p-1.5 rounded" style={{ background: C.bg, color: C.ink, border: `1px solid ${C.rule}` }}>
            <RotateCcw size={14} />
          </button>
          <input type="range" min={0} max={tMax} step={0.01} value={t}
                 onChange={(e) => { setT(parseFloat(e.target.value)); setPlaying(false); }}
                 className="flex-1" style={{ accentColor: C.ink }} />
          <span className="mono text-xs" style={{ color: C.inkSoft, minWidth: 50 }}>t = {t.toFixed(2)}</span>
        </div>
      </div>

      <div>
        <div className="mono text-xs uppercase tracking-widest mb-1" style={{ color: C.inkFaint }}>
          Eigencomponents of r(t)
        </div>
        <div style={{ width: '100%', height: 200 }}>
          <ResponsiveContainer>
            <LineChart data={data} margin={{ top: 4, right: 8, left: 0, bottom: 4 }}>
              <CartesianGrid stroke={C.rule} strokeDasharray="2 4" />
              <XAxis dataKey="t" type="number" domain={[0, tMax]} tick={tickStyle} stroke={C.rule}
                     tickFormatter={(v) => v.toFixed(1)} />
              <YAxis tick={tickStyle} stroke={C.rule} tickFormatter={(v) => v.toFixed(2)} />
              <ReferenceLine x={t} stroke={C.ink} strokeDasharray="3 3" strokeWidth={1} />
              <Tooltip contentStyle={{ background: C.bg, border: `1px solid ${C.rule}`,
                                      fontFamily: 'JetBrains Mono, monospace', fontSize: 11 }}
                       labelFormatter={(v) => `t = ${Number(v).toFixed(2)}`}
                       formatter={(v) => Number(v).toFixed(4)} />
              <Legend wrapperStyle={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 10 }} />
              <Line type="monotone" dataKey="c1" name={`|r̃₁| · e^(−${lam1.toFixed(2)} t)`}
                    stroke={C.v1} strokeWidth={1.8} dot={false} isAnimationActive={false} />
              <Line type="monotone" dataKey="c2" name={`|r̃₂| · e^(−${lam2.toFixed(2)} t)`}
                    stroke={C.v2} strokeWidth={1.8} dot={false} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
        <p className="serif text-sm italic mt-2" style={{ color: C.inkSoft }}>
          Two independent exponentials, one per eigendirection, each decaying at its own eigenvalue.
          That's <em>why</em> eigenvalues are the rates of training: the vector equation splits into scalar
          ones along the eigenbasis.
        </p>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Matrix display
// ─────────────────────────────────────────────────────────────────────────────
function MatrixDisplay({ M, label, asDiag }) {
  return (
    <div className="inline-flex items-center gap-2">
      <span className="mono text-sm" style={{ color: C.ink }}>{label} =</span>
      <div className="relative" style={{ padding: '4px 8px' }}>
        <span style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 6,
                       borderLeft: `1.5px solid ${C.ink}`, borderTop: `1.5px solid ${C.ink}`,
                       borderBottom: `1.5px solid ${C.ink}` }} />
        <span style={{ position: 'absolute', right: 0, top: 0, bottom: 0, width: 6,
                       borderRight: `1.5px solid ${C.ink}`, borderTop: `1.5px solid ${C.ink}`,
                       borderBottom: `1.5px solid ${C.ink}` }} />
        <div className="mono text-sm grid grid-cols-2 gap-x-3 gap-y-0.5" style={{ color: C.ink }}>
          <span style={{ color: asDiag ? C.v1 : C.ink, textAlign: 'right' }}>{M[0].toFixed(2)}</span>
          <span style={{ color: asDiag && M[1] === 0 ? C.inkFaint : C.ink, textAlign: 'right' }}>{M[1].toFixed(2)}</span>
          <span style={{ color: asDiag && M[2] === 0 ? C.inkFaint : C.ink, textAlign: 'right' }}>{M[2].toFixed(2)}</span>
          <span style={{ color: asDiag ? C.v2 : C.ink, textAlign: 'right' }}>{M[3].toFixed(2)}</span>
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Slider
// ─────────────────────────────────────────────────────────────────────────────
function Slider({ label, value, setValue, min, max, step, accent, fmt }) {
  const f = fmt || ((v) => v.toFixed(2));
  return (
    <div className="mb-2">
      <div className="flex justify-between items-baseline">
        <span className="mono text-xs" style={{ color: C.inkSoft }}>{label}</span>
        <span className="mono text-xs" style={{ color: accent || C.ink }}>{f(value)}</span>
      </div>
      <input type="range" min={min} max={max} step={step} value={value}
             onChange={(e) => setValue(parseFloat(e.target.value))}
             className="w-full" style={{ accentColor: accent || C.ink }} />
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Main
// ─────────────────────────────────────────────────────────────────────────────
export default function App() {
  const [lam1, setLam1] = useState(1.8);
  const [lam2, setLam2] = useState(0.4);
  const [theta, setTheta] = useState(0.5);

  const M = buildM(lam1, lam2, theta);
  const Mdiag = dg(lam1, lam2);

  return (
    <div className="min-h-screen w-full" style={{ background: C.bg, color: C.ink }}>
      <style>{FONT_IMPORT}</style>

      {/* Header */}
      <div className="max-w-5xl mx-auto px-5 pt-6 pb-3">
        <div className="mono text-xs uppercase tracking-widest" style={{ color: C.inkFaint }}>
          Linear algebra · supplementary widget
        </div>
        <h1 className="serif text-3xl md:text-4xl mt-1 mb-1" style={{ color: C.ink, fontWeight: 600 }}>
          Eigenvectors, the <em>eigenbasis</em>, and why <em>decay rates</em> care
        </h1>
        <p className="serif text-base md:text-lg italic" style={{ color: C.inkSoft, lineHeight: 1.4 }}>
          Three panels: find an eigenvector, see how it decouples a vector into independent
          coordinates, then watch each coordinate die at its own eigenvalue.
        </p>
        <div className="mt-3" style={{ height: 1, background: C.rule }} />
      </div>

      {/* Global matrix controls */}
      <div className="max-w-5xl mx-auto px-5 mb-4">
        <div className="rounded p-4 grid grid-cols-1 md:grid-cols-2 gap-4"
             style={{ background: C.bgAlt, border: `1px solid ${C.rule}` }}>
          <div>
            <div className="serif italic text-sm mb-2" style={{ color: C.ink }}>
              The matrix M&nbsp;
              <span className="mono not-italic text-xs" style={{ color: C.inkFaint }}>
                = V diag(λ₁, λ₂) Vᵀ, &nbsp; V = R(θ)
              </span>
            </div>
            <Slider label="λ₁  (first eigenvalue)"  value={lam1} setValue={setLam1} min={0.05} max={2.5} step={0.01} accent={C.v1} />
            <Slider label="λ₂  (second eigenvalue)" value={lam2} setValue={setLam2} min={0.05} max={2.5} step={0.01} accent={C.v2} />
            <Slider label="θ   (eigenbasis rotation)" value={theta} setValue={setTheta} min={-Math.PI/2} max={Math.PI/2} step={0.01} accent={C.ink}
                    fmt={(v) => `${(v*180/Math.PI).toFixed(0)}°`} />
          </div>
          <div className="flex flex-col justify-center items-start gap-3">
            <MatrixDisplay M={M} label="M (standard basis)" asDiag={false} />
            <MatrixDisplay M={Mdiag} label="M (eigenbasis)" asDiag={true} />
            <p className="serif text-xs italic" style={{ color: C.inkFaint }}>
              same matrix, two coordinate systems. The eigenbasis form is diagonal — every off-axis
              entry is zero, so M can't mix the two coordinates.
            </p>
          </div>
        </div>
      </div>

      <div className="max-w-5xl mx-auto px-5 pb-12 space-y-6">

        {/* Panel 1 */}
        <section>
          <div className="serif text-xs uppercase tracking-widest mb-2" style={{ color: C.inkFaint }}>
            I.  What makes an eigenvector special
          </div>
          <h2 className="serif text-xl mb-3" style={{ color: C.ink, fontWeight: 600 }}>
            For most <em>v</em>, the matrix rotates it. For eigenvectors, it doesn't.
          </h2>
          <div className="rounded p-3" style={{ background: C.bgAlt, border: `1px solid ${C.rule}` }}>
            <Panel1 lam1={lam1} lam2={lam2} theta={theta} />
          </div>
        </section>

        {/* Panel 2 */}
        <section>
          <div className="serif text-xs uppercase tracking-widest mb-2" style={{ color: C.inkFaint }}>
            II.  The eigenbasis decoupling
          </div>
          <h2 className="serif text-xl mb-3" style={{ color: C.ink, fontWeight: 600 }}>
            Any vector splits into independent pieces along the eigenvectors
          </h2>
          <div className="rounded p-3" style={{ background: C.bgAlt, border: `1px solid ${C.rule}` }}>
            <Panel2 lam1={lam1} lam2={lam2} theta={theta} />
          </div>
        </section>

        {/* Panel 3 */}
        <section>
          <div className="serif text-xs uppercase tracking-widest mb-2" style={{ color: C.inkFaint }}>
            III.  Eigenvalues as decay rates
          </div>
          <h2 className="serif text-xl mb-3" style={{ color: C.ink, fontWeight: 600 }}>
            Under <em>ṙ = −M r</em>, each eigencomponent decays independently at rate <em>λᵢ</em>
          </h2>
          <div className="rounded p-3" style={{ background: C.bgAlt, border: `1px solid ${C.rule}` }}>
            <Panel3 lam1={lam1} lam2={lam2} theta={theta} />
          </div>
        </section>

        {/* Closing */}
        <div style={{ height: 1, background: C.rule }} className="my-5" />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5 serif text-base leading-snug"
             style={{ color: C.inkSoft }}>
          <div>
            <div className="mono text-xs uppercase tracking-widest mb-1 flex items-center gap-1"
                 style={{ color: C.v1 }}>
              <Sparkles size={12} /> eigenvectors
            </div>
            Special directions that <em>M</em> stretches without rotating. For a 2×2 symmetric matrix there are
            two, perpendicular to each other.
          </div>
          <div>
            <div className="mono text-xs uppercase tracking-widest mb-1 flex items-center gap-1"
                 style={{ color: C.v2 }}>
              <Sparkles size={12} /> eigenbasis
            </div>
            The coordinate system built from those special directions. Any vector can be written in it.
            In the eigenbasis <em>M</em> looks diagonal — its action is just per-coordinate scaling.
          </div>
          <div>
            <div className="mono text-xs uppercase tracking-widest mb-1 flex items-center gap-1"
                 style={{ color: C.Mv }}>
              <Sparkles size={12} /> decay rates
            </div>
            Because the eigenbasis decouples the ODE into scalar pieces, each piece decays as a pure
            exponential <em>e^(−λᵢ t)</em>. The same idea controls how training error fits each NTK eigendirection.
          </div>
        </div>
      </div>
    </div>
  );
}
