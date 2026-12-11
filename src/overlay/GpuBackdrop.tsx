import { useEffect, useRef } from "react";

/**
 * The shell's backdrop — dimmed screen, drifting grid, scanline, the three
 * orbit rings, the comet and the selection beam — drawn by one WebGL fragment
 * shader on the graphics card, instead of thousands of DOM/SVG pixels the
 * browser has to rasterise and composite. Items, labels and the hub stay
 * ordinary DOM on top.
 *
 * The canvas lives for the whole session (the shader compiles once at start,
 * never on open), and only draws while the shell is open.
 */

export interface BackdropGeometry {
  /** Centre of the wheel, CSS px. */
  cx: number;
  cy: number;
  /** Distance from the centre to the items. */
  radius: number;
  /** Outer edge of the highlight slice. */
  outer: number;
  /** The hub: no slice inside it. */
  deadZone: number;
  /** Where the tether from the hub to the item ends. */
  tether: number;
  /** The bottom arc: dim only the bottom of the screen, leaving the desktop above in view. */
  arc?: boolean;
}

/** What the beam points at; written every render, read every frame. */
export interface BeamTarget {
  /** Radians clockwise from straight up; null hides the beam. */
  angle: number | null;
  /** Angular width of the selected slot. */
  width: number;
}

const VERTEX = `
attribute vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
`;

const FRAGMENT = `
precision highp float;
uniform vec2 uSize;      // CSS px
uniform float uDpr;
uniform float uTime;     // seconds, 0 when motion is reduced
uniform vec2 uCenter;
uniform float uRadius;
uniform float uOuter;
uniform float uDead;
uniform float uTether;
uniform vec3 uAccent;
uniform vec4 uScrim;     // straight colour + alpha
uniform float uAim;
uniform float uWidth;
uniform float uBeam;     // 0..1, fades the beam in and out
uniform float uArc;      // 1: the bottom arc, dimming only around it

const float TAU = 6.2831853;
const float PI = 3.14159265;

float angDist(float a, float b) { return abs(mod(a - b + PI, TAU) - PI); }
// 1 on a line of width w (px) at distance d, antialiased over one pixel.
float stroke(float d, float w) { return 1.0 - smoothstep(w * 0.5 - 0.5, w * 0.5 + 0.5, abs(d)); }

void main() {
  vec2 p = vec2(gl_FragCoord.x, uSize.y * uDpr - gl_FragCoord.y) / uDpr;
  vec2 d = p - uCenter;
  float r = length(d);
  float ang = mod(atan(d.x, -d.y) + TAU, TAU);
  float t = uTime;
  float glow = 0.0;
  // On the bottom arc the dimming (and grid and scanline) fade out above it, in
  // an ellipse around the centre on the bottom edge; the rings need no mask,
  // their lower half is off screen.
  float around = 1.0 - smoothstep(0.62, 1.0, length(d / (uSize * vec2(0.66, 0.92))));
  float dimMask = mix(1.0, around, uArc);

  // Grid, drifting down, faded out towards the edges.
  vec2 g = vec2(p.x, p.y - mod(t * 6.0, 48.0));
  vec2 cell = abs(fract(g / 48.0 + 0.5) - 0.5) * 48.0;
  float grid = max(stroke(cell.x, 1.0), stroke(cell.y, 1.0));
  float fade = 1.0 - smoothstep(0.0, 0.7 * length(uSize) * 0.5, r);
  glow += grid * fade * 0.036 * dimMask;

  // Scanline sweeping down every 6 s.
  float sy = mod(t / 6.0, 1.0) * (uSize.y + 160.0) - 80.0;
  glow += 0.05 * (1.0 - smoothstep(0.0, 80.0, abs(p.y - sy))) * dimMask;

  // Ring A: fine dashes, one turn every 40 s, with a bright marker.
  float ra = uRadius + 80.0;
  float onA = stroke(r - ra, 1.0);
  float runA = (ang - t * TAU / 40.0) * ra;
  glow += onA * step(mod(runA, 12.0), 2.0) * 0.22;
  float marker = 1.0 - smoothstep(2.0, 3.5, length(d - ra * vec2(sin(t * TAU / 40.0), -cos(t * TAU / 40.0))));
  glow += marker * 0.9;

  // Ring C: faint line with a comet chasing round every 6 s.
  float rc = uRadius + 40.0;
  glow += stroke(r - rc, 1.0) * 0.08;
  float head = mod(t * TAU / 6.0, TAU);
  float behind = mod(head - ang + TAU, TAU);
  glow += stroke(r - rc, 2.0) * (1.0 - smoothstep(0.0, 0.28, behind)) * 0.8;

  // Ring B: ticks, turning the other way every 24 s.
  float rb = max(uDead + 30.0, uRadius - 45.0);
  float runB = (ang + t * TAU / 24.0) * rb;
  glow += stroke(r - rb, 6.0) * step(mod(runB, 10.0), 1.0) * 0.28;

  // Selection: slice between hub and items, a beam fading out to the screen
  // edge, edge lines, and a dashed tether from the hub to the item.
  float halfW = uWidth * 0.5;
  float da = angDist(ang, uAim);
  float px = 1.0 / max(r, 1.0);
  float inside = 1.0 - smoothstep(halfW - px, halfW + px, da);
  float inSlice = step(uDead + 8.0, r) * step(r, uOuter);
  float beamFade = 1.0 - smoothstep(uOuter, uOuter + 0.6 * length(uSize), r);
  float edge = stroke((da - halfW) * r, 1.0) * step(uDead + 8.0, r);
  float sel = inside * (inSlice * 0.09 + step(uOuter, r) * beamFade * 0.13);
  sel += edge * (inSlice * 0.45 + step(uOuter, r) * beamFade * 0.12);
  sel += (stroke(r - uOuter, 1.0) + stroke(r - (uDead + 8.0), 1.0)) * inside * 0.45;
  float across = sin(da) * r;
  float onTether = stroke(across, 1.5) * step(da, 1.0) * step(uDead + 4.0, r) * step(r, uTether);
  sel += onTether * step(mod(r + t * 40.0, 8.0), 4.0) * 0.9;
  glow += sel * uBeam;

  // Premultiplied: the dimmed screen, plus accent light on top.
  float dim = uScrim.a * dimMask;
  float a = clamp(dim + glow, 0.0, 1.0);
  gl_FragColor = vec4(uScrim.rgb * dim + uAccent * glow, a);
}
`;

let support: boolean | undefined;

/** Whether this webview can run the GPU backdrop (checked once). */
export function gpuBackdropSupported(): boolean {
  if (support !== undefined) return support;
  // Test environments have no GPU; don't even ask.
  if (/jsdom/i.test(navigator.userAgent)) return (support = false);
  try {
    const c = document.createElement("canvas");
    // Software rendering would be slower than the DOM backdrop: count it as unsupported.
    const probe = c.getContext("webgl", { failIfMajorPerformanceCaveat: true });
    support = !!probe;
    probe?.getExtension("WEBGL_lose_context")?.loseContext();
  } catch {
    support = false;
  }
  return support;
}

/** A CSS colour as straight RGBA in 0–1, using the browser's own parser. */
function parseColor(css: string): [number, number, number, number] {
  const ctx = document.createElement("canvas").getContext("2d");
  if (!ctx) return [0, 0, 0, 1];
  ctx.fillStyle = "#000";
  ctx.fillStyle = css;
  const v = String(ctx.fillStyle);
  if (v.startsWith("#")) {
    const n = parseInt(v.slice(1), 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255, 1];
  }
  const m = v.match(/[\d.]+/g)?.map(Number) ?? [0, 0, 0, 1];
  return [m[0] / 255, m[1] / 255, m[2] / 255, m[3] ?? 1];
}

function compile(gl: WebGLRenderingContext, type: number, source: string): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    console.error("backdrop shader:", gl.getShaderInfoLog(shader));
    return null;
  }
  return shader;
}

export function GpuBackdrop({
  active,
  geometry,
  beam,
  colorsKey,
  onFail,
}: {
  /** Draw (the shell is open). When false the canvas fades out and stops drawing. */
  active: boolean;
  geometry: BackdropGeometry;
  beam: React.RefObject<BeamTarget>;
  /** Changes whenever the theme colours may have changed, so they are read again. */
  colorsKey: string;
  /** WebGL failed after all (e.g. the context was lost): fall back to the DOM backdrop. */
  onFail: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const gl = useRef<{ ctx: WebGLRenderingContext; loc: Record<string, WebGLUniformLocation | null> } | null>(null);
  const geo = useRef(geometry);
  geo.current = geometry;
  const colors = useRef({ accent: [0.36, 0.95, 1] as number[], scrim: [0, 0, 0, 0.85] as number[] });

  // Set up once: context, shaders, a full-screen triangle.
  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext("webgl", { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: "high-performance" });
    if (!el || !ctx) return onFail();
    const vs = compile(ctx, ctx.VERTEX_SHADER, VERTEX);
    const fs = compile(ctx, ctx.FRAGMENT_SHADER, FRAGMENT);
    const program = ctx.createProgram();
    if (!vs || !fs || !program) return onFail();
    ctx.attachShader(program, vs);
    ctx.attachShader(program, fs);
    ctx.linkProgram(program);
    if (!ctx.getProgramParameter(program, ctx.LINK_STATUS)) return onFail();
    ctx.useProgram(program);
    const buf = ctx.createBuffer();
    ctx.bindBuffer(ctx.ARRAY_BUFFER, buf);
    ctx.bufferData(ctx.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), ctx.STATIC_DRAW);
    const pos = ctx.getAttribLocation(program, "aPos");
    ctx.enableVertexAttribArray(pos);
    ctx.vertexAttribPointer(pos, 2, ctx.FLOAT, false, 0, 0);
    const names = ["uSize", "uDpr", "uTime", "uCenter", "uRadius", "uOuter", "uDead", "uTether", "uAccent", "uScrim", "uAim", "uWidth", "uBeam", "uArc"];
    gl.current = { ctx, loc: Object.fromEntries(names.map((n) => [n, ctx.getUniformLocation(program, n)])) };
    const lost = (e: Event) => {
      e.preventDefault();
      onFail();
    };
    el.addEventListener("webglcontextlost", lost);
    return () => el.removeEventListener("webglcontextlost", lost);
    // onFail is stable enough; the context must only be made once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Theme colours, read from the CSS variables the theme sets: when they change,
  // and again on every open (the theme effect may run after this one).
  const readColors = () => {
    const css = getComputedStyle(document.documentElement);
    colors.current = {
      accent: parseColor(css.getPropertyValue("--accent").trim() || "#5cf2ff").slice(0, 3),
      scrim: parseColor(css.getPropertyValue("--scrim").trim() || "rgb(0 0 0 / 0.85)"),
    };
  };
  useEffect(readColors, [colorsKey]);

  // Draw every frame while open.
  useEffect(() => {
    const g = gl.current;
    const el = canvas.current;
    if (!active || !g || !el) return;
    readColors();
    const { ctx, loc } = g;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const start = performance.now();
    let last = start;
    // The beam follows its target on a spring, taking the short way round.
    let angle = beam.current?.angle ?? 0;
    let velocity = 0;
    let shown = 0;
    let raf = 0;
    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const target = beam.current;
      if (target && target.angle !== null) {
        const goal = angle + ((((target.angle - angle) % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI)) - Math.PI;
        if (shown < 0.01) angle = goal; // appear in place, don't swing in
        velocity += (600 * (goal - angle) - 40 * velocity) * dt;
        angle += velocity * dt;
      }
      const wantShown = target && target.angle !== null ? 1 : 0;
      shown += (wantShown - shown) * Math.min(1, dt / 0.06);

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) {
        el.width = Math.round(w * dpr);
        el.height = Math.round(h * dpr);
      }
      ctx.viewport(0, 0, el.width, el.height);
      const G = geo.current;
      const c = colors.current;
      ctx.uniform2f(loc.uSize, w, h);
      ctx.uniform1f(loc.uDpr, dpr);
      ctx.uniform1f(loc.uTime, reduced ? 0 : (now - start) / 1000);
      ctx.uniform2f(loc.uCenter, G.cx, G.cy);
      ctx.uniform1f(loc.uRadius, G.radius);
      ctx.uniform1f(loc.uOuter, G.outer);
      ctx.uniform1f(loc.uDead, G.deadZone);
      ctx.uniform1f(loc.uTether, G.tether);
      ctx.uniform3f(loc.uAccent, c.accent[0], c.accent[1], c.accent[2]);
      ctx.uniform4f(loc.uScrim, c.scrim[0], c.scrim[1], c.scrim[2], c.scrim[3]);
      ctx.uniform1f(loc.uAim, angle);
      ctx.uniform1f(loc.uWidth, target?.width ?? 0.5);
      ctx.uniform1f(loc.uBeam, shown);
      ctx.uniform1f(loc.uArc, G.arc ? 1 : 0);
      ctx.drawArrays(ctx.TRIANGLES, 0, 3);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [active, beam]);

  return <canvas ref={canvas} className={`gpu-backdrop${active ? " shown" : ""}`} aria-hidden="true" />;
}
