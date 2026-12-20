/* GPU-accelerated reactive backdrop.
   Tries WebGPU (WGSL) -> WebGL2 (GLSL) -> Canvas 2D. Fully offline, classic script. */
(function () {
  "use strict";

  var canvas = null;
  var state = {
    mx: 0.5, my: 0.5,          // smoothed pointer (0..1 of viewport)
    tmx: 0.5, tmy: 0.5,        // target pointer
    camX: 0, camY: 0, scale: 1,
    motion: true,
    highContrast: false,
    renderer: "none"
  };
  var impl = null;
  var running = false;
  var lastFrame = 0;
  var startTime = performance.now();
  var dpr = 1;

  // Shared parameter layout (floats):
  // 0,1 resolution px | 2,3 pointer px | 4,5 camera offset px | 6 scale | 7 time s | 8 motion(0/1) | 9 contrast(0/1)
  function params(w, h) {
    var t = (performance.now() - startTime) / 1000;
    return [
      w, h,
      state.mx * w, state.my * h,
      state.camX, state.camY,
      state.scale, t,
      state.motion ? 1 : 0,
      state.highContrast ? 1 : 0
    ];
  }

  /* ---------------- WGSL (WebGPU) ---------------- */
  var WGSL = [
    "struct P { res: vec2f, mouse: vec2f, cam: vec2f, scale: f32, time: f32, motion: f32, contrast: f32, _p0: f32, _p1: f32 };",
    "@group(0) @binding(0) var<uniform> p: P;",
    "@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {",
    "  var pos = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));",
    "  return vec4f(pos[i], 0.0, 1.0);",
    "}",
    "fn hash(q: vec2f) -> f32 { return fract(sin(dot(q, vec2f(127.1, 311.7))) * 43758.5453); }",
    "fn gridLine(c: vec2f, cell: f32, width: f32) -> f32 {",
    "  let g = abs(fract(c / cell + 0.5) - 0.5) * cell;",
    "  let d = min(g.x, g.y);",
    "  return 1.0 - smoothstep(0.0, width, d);",
    "}",
    "@fragment fn fs(@builtin(position) frag: vec4f) -> @location(0) vec4f {",
    "  let px = frag.xy;",
    "  let world = (px - p.cam) / max(p.scale, 0.0001);",
    "  // true-black base with a barely-there cool lift in the centre",
    "  let uv = px / p.res;",
    "  let centre = 1.0 - smoothstep(0.0, 0.95, length(uv - vec2f(0.5)));",
    "  var col = vec3f(0.012, 0.013, 0.02) * centre * 0.55;",
    "  // tactical micro-grid in world space (moves with pan/zoom)",
    "  let minor = gridLine(world, 40.0, 1.0 / max(p.scale, 0.0001));",
    "  let major = gridLine(world, 200.0, 1.4 / max(p.scale, 0.0001));",
    "  let gridFade = smoothstep(0.12, 0.45, p.scale);",
    "  col += vec3f(0.055, 0.06, 0.085) * minor * gridFade * 0.55;",
    "  col += vec3f(0.09, 0.095, 0.13) * major * 0.6;",
    "  // soft cool cursor glow",
    "  let dm = length(px - p.mouse);",
    "  let spot = exp(-dm * dm / (2.0 * 380.0 * 380.0));",
    "  col += vec3f(0.16, 0.30, 0.55) * spot * 0.14;",
    "  // slow cool breathing glow, very subtle",
    "  let breathe = 0.5 + 0.5 * sin(p.time * 0.25 * p.motion);",
    "  let amb = exp(-dot(uv - vec2f(0.5, 0.45), uv - vec2f(0.5, 0.45)) * 3.0);",
    "  col += vec3f(0.08, 0.14, 0.28) * amb * (0.035 + 0.02 * breathe);",
    "  // vignette to pure black at edges",
    "  let vig = smoothstep(1.25, 0.35, length((uv - 0.5) * vec2f(1.2, 1.0)) * 1.6);",
    "  col *= mix(0.25, 1.0, vig);",
    "  // fine grain to avoid banding",
    "  col += (hash(px + floor(p.time * 12.0 * p.motion)) - 0.5) * 0.008;",
    "  col *= mix(1.0, 0.4, p.contrast);",
    "  return vec4f(max(col, vec3f(0.0)), 1.0);",
    "}"
  ].join("\n");

  async function tryWebGPU() {
    if (!navigator.gpu) return null;
    var adapter = await navigator.gpu.requestAdapter();
    if (!adapter) return null;
    var device = await adapter.requestDevice();
    var ctx = canvas.getContext("webgpu");
    if (ctx) canvas.dataset.gpuClaimed = "1";
    if (!ctx) return null;
    var format = navigator.gpu.getPreferredCanvasFormat();
    ctx.configure({ device: device, format: format, alphaMode: "opaque" });
    var module = device.createShaderModule({ code: WGSL });
    var pipeline = await device.createRenderPipelineAsync({
      layout: "auto",
      vertex: { module: module, entryPoint: "vs" },
      fragment: { module: module, entryPoint: "fs", targets: [{ format: format }] },
      primitive: { topology: "triangle-list" }
    });
    var ubuf = device.createBuffer({ size: 48, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    var bind = device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: ubuf } }] });
    var lost = false;
    device.lost.then(function () { lost = true; fallbackFromGPU(); });
    return {
      name: "WebGPU",
      draw: function (w, h) {
        if (lost) return;
        device.queue.writeBuffer(ubuf, 0, new Float32Array(params(w, h)));
        var enc = device.createCommandEncoder();
        var pass = enc.beginRenderPass({ colorAttachments: [{ view: ctx.getCurrentTexture().createView(), clearValue: { r: 0, g: 0, b: 0, a: 1 }, loadOp: "clear", storeOp: "store" }] });
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, bind);
        pass.draw(3);
        pass.end();
        device.queue.submit([enc.finish()]);
      }
    };
  }

  /* ---------------- GLSL (WebGL2) ---------------- */
  var VS = "#version 300 es\nvoid main(){vec2 p=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2));gl_Position=vec4(p*2.0-1.0,0.0,1.0);}";
  var FS = [
    "#version 300 es",
    "precision highp float;",
    "uniform vec2 uRes; uniform vec2 uMouse; uniform vec2 uCam; uniform float uScale; uniform float uTime; uniform float uMotion; uniform float uContrast;",
    "out vec4 o;",
    "float hash(vec2 q){return fract(sin(dot(q, vec2(127.1,311.7)))*43758.5453);}",
    "float gridLine(vec2 c, float cell, float width){ vec2 g = abs(fract(c/cell+0.5)-0.5)*cell; float d=min(g.x,g.y); return 1.0-smoothstep(0.0,width,d); }",
    "void main(){",
    "  vec2 px = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);",
    "  vec2 world = (px - uCam) / max(uScale, 0.0001);",
    "  vec2 uv = px / uRes;",
    "  float centre = 1.0 - smoothstep(0.0, 0.95, length(uv - vec2(0.5)));",
    "  vec3 col = vec3(0.012, 0.013, 0.02) * centre * 0.55;",
    "  float minor = gridLine(world, 40.0, 1.0 / max(uScale, 0.0001));",
    "  float major = gridLine(world, 200.0, 1.4 / max(uScale, 0.0001));",
    "  float gridFade = smoothstep(0.12, 0.45, uScale);",
    "  col += vec3(0.055, 0.06, 0.085) * minor * gridFade * 0.55;",
    "  col += vec3(0.09, 0.095, 0.13) * major * 0.6;",
    "  float dm = length(px - uMouse);",
    "  float spot = exp(-dm*dm/(2.0*380.0*380.0));",
    "  col += vec3(0.16, 0.30, 0.55) * spot * 0.14;",
    "  float breathe = 0.5 + 0.5 * sin(uTime * 0.25 * uMotion);",
    "  vec2 a = uv - vec2(0.5, 0.45);",
    "  float amb = exp(-dot(a, a) * 3.0);",
    "  col += vec3(0.08, 0.14, 0.28) * amb * (0.035 + 0.02 * breathe);",
    "  float vig = smoothstep(1.25, 0.35, length((uv - 0.5) * vec2(1.2, 1.0)) * 1.6);",
    "  col *= mix(0.25, 1.0, vig);",
    "  col += (hash(px + floor(uTime * 12.0 * uMotion)) - 0.5) * 0.008;",
    "  col *= mix(1.0, 0.4, uContrast);",
    "  o = vec4(max(col, vec3(0.0)), 1.0);",
    "}"
  ].join("\n");

  function tryWebGL2() {
    var gl = canvas.getContext("webgl2", { alpha: false, antialias: false, powerPreference: "high-performance" });
    if (!gl) return null;
    function sh(type, src) {
      var s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { console.warn("backdrop shader:", gl.getShaderInfoLog(s)); return null; }
      return s;
    }
    var v = sh(gl.VERTEX_SHADER, VS), f = sh(gl.FRAGMENT_SHADER, FS);
    if (!v || !f) return null;
    var prog = gl.createProgram(); gl.attachShader(prog, v); gl.attachShader(prog, f); gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { console.warn("backdrop link:", gl.getProgramInfoLog(prog)); return null; }
    var u = {};
    ["uRes", "uMouse", "uCam", "uScale", "uTime", "uMotion", "uContrast"].forEach(function (n) { u[n] = gl.getUniformLocation(prog, n); });
    var vao = gl.createVertexArray();
    canvas.addEventListener("webglcontextlost", function (e) { e.preventDefault(); fallbackTo2D(); });
    return {
      name: "WebGL2",
      draw: function (w, h) {
        var p = params(w, h);
        gl.viewport(0, 0, w, h);
        gl.useProgram(prog);
        gl.bindVertexArray(vao);
        gl.uniform2f(u.uRes, p[0], p[1]);
        gl.uniform2f(u.uMouse, p[2], p[3]);
        gl.uniform2f(u.uCam, p[4], p[5]);
        gl.uniform1f(u.uScale, p[6]);
        gl.uniform1f(u.uTime, p[7]);
        gl.uniform1f(u.uMotion, p[8]);
        gl.uniform1f(u.uContrast, p[9]);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
    };
  }

  /* ---------------- Canvas 2D fallback ---------------- */
  function try2D() {
    var c2 = canvas.getContext("2d", { alpha: false });
    if (!c2) return null;
    return {
      name: "2D",
      draw: function (w, h) {
        c2.setTransform(1, 0, 0, 1, 0, 0);
        c2.fillStyle = "#000";
        c2.fillRect(0, 0, w, h);
        // major grid in screen space following camera
        var cell = 200 * state.scale;
        if (cell > 14) {
          c2.strokeStyle = "rgba(120,130,170,0.07)";
          c2.lineWidth = 1;
          c2.beginPath();
          var ox = ((state.camX % cell) + cell) % cell, oy = ((state.camY % cell) + cell) % cell;
          for (var x = ox; x < w; x += cell) { c2.moveTo(Math.round(x) + .5, 0); c2.lineTo(Math.round(x) + .5, h); }
          for (var y = oy; y < h; y += cell) { c2.moveTo(0, Math.round(y) + .5); c2.lineTo(w, Math.round(y) + .5); }
          c2.stroke();
        }
        var mx = state.mx * w, my = state.my * h;
        var g = c2.createRadialGradient(mx, my, 0, mx, my, 520 * dpr);
        g.addColorStop(0, "rgba(60,110,200,0.09)");
        g.addColorStop(1, "rgba(0,0,0,0)");
        c2.fillStyle = g; c2.fillRect(0, 0, w, h);
        var v = c2.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.max(w, h) * 0.75);
        v.addColorStop(0, "rgba(0,0,0,0)"); v.addColorStop(1, "rgba(0,0,0,0.75)");
        c2.fillStyle = v; c2.fillRect(0, 0, w, h);
      }
    };
  }

  /* ---------------- lifecycle ---------------- */
  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    var w = Math.max(1, Math.floor(window.innerWidth * dpr));
    var h = Math.max(1, Math.floor(window.innerHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  }

  function frame(now) {
    if (!running) return;
    requestAnimationFrame(frame);
    // ease pointer
    var k = state.motion ? 0.08 : 1;
    state.mx += (state.tmx - state.mx) * k;
    state.my += (state.tmy - state.my) * k;
    // with motion off, redraw at most ~10fps unless something changed — still fine to draw; keep simple, throttle to 30fps when idle motion off
    if (!state.motion && now - lastFrame < 100) return;
    lastFrame = now;
    resize();
    if (impl) impl.draw(canvas.width, canvas.height);
  }

  function setBadge() {
    var b = document.getElementById("renderer-badge");
    if (b) { b.textContent = "Renderer: " + state.renderer; b.dataset.renderer = state.renderer; }
  }

  function fallbackTo2D() {
    // canvas contexts can't be swapped on the same element; replace the canvas
    freshCanvas();
    impl = try2D();
    state.renderer = impl ? "2D" : "none";
    setBadge();
  }

  function fallbackFromGPU() {
    freshCanvas();
    impl = tryWebGL2() || try2D();
    state.renderer = impl ? impl.name : "none";
    setBadge();
  }

  function freshCanvas() {
    var fresh = canvas.cloneNode(false);
    canvas.parentNode.replaceChild(fresh, canvas);
    canvas = fresh;
  }

  function withTimeout(promise, ms) {
    return new Promise(function (resolve, reject) {
      var done = false;
      var t = setTimeout(function () { if (!done) { done = true; reject(new Error("WebGPU init timed out")); } }, ms);
      promise.then(function (v) { if (!done) { done = true; clearTimeout(t); resolve(v); } },
                   function (e) { if (!done) { done = true; clearTimeout(t); reject(e); } });
    });
  }

  async function init() {
    canvas = document.getElementById("backdrop");
    if (!canvas) return;
    try { impl = await withTimeout(tryWebGPU(), 2500); } catch (e) { console.info("WebGPU unavailable:", e && e.message); impl = null; }
    // A canvas can only ever hold one context type; if WebGPU claimed it but failed, start from a fresh canvas.
    if (!impl && canvas.dataset.gpuClaimed) freshCanvas();
    if (!impl) { try { impl = tryWebGL2(); } catch (e) { impl = null; } }
    if (!impl) { try { impl = try2D(); } catch (e) { impl = null; } }
    state.renderer = impl ? impl.name : "none";
    setBadge();
    running = true;
    requestAnimationFrame(frame);
  }

  window.BoardBackdrop = {
    setPointer: function (x, y) { state.tmx = x / window.innerWidth; state.tmy = y / window.innerHeight; },
    setView: function (x, y, scale) { state.camX = x * dpr; state.camY = y * dpr; state.scale = scale * dpr; },
    setMotion: function (on) { state.motion = !!on; },
    setHighContrast: function (on) { state.highContrast = !!on; },
    getRenderer: function () { return state.renderer; }
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
