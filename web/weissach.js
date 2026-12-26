/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Weissach: an animated wallpaper.
 *
 * Each scene is two layers of ink numbers: the car in front, the world behind.
 * A small shader paints them with the current theme, lets the world rush past
 * the car, and changes scenes with a dithered wipe. No libraries.
 */
(function () {
  "use strict";

  var SCENES = window.WEISSACH_SCENES, THEMES = window.WEISSACH_THEMES, QUOTES = window.WEISSACH_QUOTES;
  var CREDITS = window.WEISSACH_CREDITS || {};
  var W = 960, H = 600, SWAP = 4.2, FPS = 30;

  var config = {
    theme: "spektrum",      // a theme id, "spektrum" (drifts through all) or "zufall" (new one per scene)
    appearance: "auto",     // auto, light, dark
    scene: 40,              // seconds per scene
    quotes: "often",        // often, sometimes, never
    motion: "full",         // full, still
    credits: true,
    offset: 0               // second and third displays start on a different scene
  };

  // ---------------------------------------------------------------- colour

  function rgb(hex) {
    var n = parseInt(hex.slice(1), 16);
    return [n >> 16 & 255, n >> 8 & 255, n & 255].map(function (v) {
      v /= 255;
      return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    });
  }
  function toLab(c) {
    var l = Math.cbrt(0.4122214708 * c[0] + 0.5363325363 * c[1] + 0.0514459929 * c[2]);
    var m = Math.cbrt(0.2119034982 * c[0] + 0.6806995451 * c[1] + 0.1073969566 * c[2]);
    var s = Math.cbrt(0.0883024619 * c[0] + 0.2817188376 * c[1] + 0.6299787005 * c[2]);
    return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
            1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
            0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
  }
  function fromLab(o) {
    var l = Math.pow(o[0] + 0.3963377774 * o[1] + 0.2158037573 * o[2], 3);
    var m = Math.pow(o[0] - 0.1055613458 * o[1] - 0.0638541728 * o[2], 3);
    var s = Math.pow(o[0] - 0.0894841775 * o[1] - 1.291485548 * o[2], 3);
    return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
            -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
            -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s].map(function (v) {
      v = Math.min(1, Math.max(0, v));
      return v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
    });
  }
  var LABS = {};
  THEMES.forEach(function (t) {
    LABS[t.id] = { dark: t.dark.map(rgb).map(toLab), light: t.light.map(rgb).map(toLab) };
  });

  var darkQuery = matchMedia("(prefers-color-scheme: dark)");
  var calmQuery = matchMedia("(prefers-reduced-motion: reduce)");
  function mode() {
    return config.appearance === "auto" ? (darkQuery.matches ? "dark" : "light") : config.appearance;
  }
  function still() { return config.motion === "still" || calmQuery.matches; }

  var LEG = 300;   // seconds each colour holds in Spektrum
  function targetInks() {
    var m = mode(), t = config.theme;
    if (t === "spektrum") {
      var at = Date.now() / 1000 / LEG, i = Math.floor(at), f = Math.max(0, (at - i - 0.88) / 0.12);
      f = f * f * (3 - 2 * f);
      var a = LABS[THEMES[i % THEMES.length].id][m], b = LABS[THEMES[(i + 1) % THEMES.length].id][m];
      return a.map(function (c, k) { return c.map(function (v, j) { return v + (b[k][j] - v) * f; }); });
    }
    if (t === "zufall") return LABS[THEMES[(state.count * 5 + 2) % THEMES.length].id][m];
    return (LABS[t] || LABS[THEMES[0].id])[m];
  }

  // ---------------------------------------------------------------- shader

  var canvas = document.getElementById("stage");
  var gl = canvas.getContext("webgl", { alpha: false, antialias: false, powerPreference: "low-power", preserveDrawingBuffer: !!window.WEISSACH_TEST });

  var VERT = "attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}";
  var FRAG = [
    "precision highp float;",
    "uniform vec2 res; uniform float px; uniform vec3 ink[5]; uniform float swap; uniform float side;",
    "uniform sampler2D fa, ba, fb, bb;",
    "uniform vec4 va, vb;",   // front: centre x, y, zoom, -   (scene units)
    "uniform vec4 wa, wb;",   // world: shift x, y, zoom, -
    "const vec2 S = vec2(960., 600.);",
    "vec4 tint(float g){ int i = int(floor(g * 5. + .5));",
    "  if (i == 0) return vec4(ink[0], 1.); if (i == 1) return vec4(ink[1], 1.); if (i == 2) return vec4(ink[2], 1.);",
    "  if (i == 3) return vec4(ink[3], 1.); if (i == 4) return vec4(ink[4], 1.); return vec4(0.); }",
    "vec2 fold(vec2 c){ vec2 m = mod(c, 2. * S); return mix(m, 2. * S - m, step(S, m)); }",
    // Pixels stay square and crisp at any size; only their edges are smoothed.
    "vec4 pick(sampler2D t, vec2 q, float k, bool wrap){",
    "  q -= .5; vec2 i = floor(q), f = clamp((q - i - .5) * k + .5, 0., 1.);",
    "  vec4 c[4]; vec2 o;",
    "  for (int n = 0; n < 4; n++) { o = i + vec2(mod(float(n), 2.), floor(float(n) / 2.)) + .5;",
    "    o = wrap ? fold(o) : clamp(o, vec2(.5), S - .5); o = clamp(o, vec2(.5), S - .5);",
    "    vec4 v = tint(texture2D(t, o / S).r);",
    "    if (n == 0) c[0] = v; else if (n == 1) c[1] = v; else if (n == 2) c[2] = v; else c[3] = v; }",
    "  return mix(mix(c[0], c[1], f.x), mix(c[2], c[3], f.x), f.y); }",
    "vec3 shot(sampler2D f, sampler2D b, vec4 v, vec4 w, vec2 d){",
    "  vec2 q = d / (px * v.z) + v.xy;",
    "  vec4 a = pick(f, q, px * v.z, false);",
    "  if (a.a > .995) return a.rgb;",
    "  vec2 c = S * vec2(.5, .48); vec2 r = (d / (px * v.z) + S * .5 - c) / w.z + c + w.xy;",
    "  return a.rgb + (1. - a.a) * pick(b, r, px * v.z * w.z, true).rgb; }",
    "float bayer(vec2 c){ float v = 0., s = 32.; vec2 m = mod(c, 8.);",
    "  for (int i = 0; i < 3; i++) { vec2 b = mod(m, 2.); v += s * (b.x + b.y - 2. * b.x * b.y) + s * .5 * b.y; m = floor(m / 2.); s /= 4.; }",
    "  return (v + .5) / 64.; }",
    "void main(){",
    "  vec2 g = vec2(gl_FragCoord.x, res.y - gl_FragCoord.y), d = g - res * .5;",
    "  bool showB = false;",
    "  if (swap > 0.) { vec2 cell = floor(g / (px * 2.));",
    "    float x = side > 0. ? g.x / res.x : 1. - g.x / res.x;",
    "    showB = swap * 1.5 > x * .5 + bayer(cell); }",
    "  vec3 c = showB ? shot(fb, bb, vb, wb, d) : shot(fa, ba, va, wa, d);",
    "  gl_FragColor = vec4(c, 1.); }"
  ].join("\n");

  var U = {}, slots = {}, prog;
  function shader(type, src) {
    var s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  }
  function setup() {
    prog = gl.createProgram();
    gl.attachShader(prog, shader(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog); gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.bindAttribLocation(prog, 0, "p");
    gl.vertexAttribPointer(gl.getAttribLocation(prog, "p"), 2, gl.FLOAT, false, 0, 0);
    ["res", "px", "ink", "swap", "side", "fa", "ba", "fb", "bb", "va", "vb", "wa", "wb"].forEach(function (n) {
      U[n] = gl.getUniformLocation(prog, n);
    });
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  }
  function texture(img) {
    var t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE7);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, gl.LUMINANCE, gl.UNSIGNED_BYTE, img);
    [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST],
     [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]].forEach(function (p) {
      gl.texParameteri(gl.TEXTURE_2D, p[0], p[1]);
    });
    return t;
  }
  function picture(src) {
    return new Promise(function (done, fail) {
      var i = new Image(); i.onload = function () { done(i); }; i.onerror = fail; i.src = src;
    });
  }
  // Only the scenes on screen and the next one stay in memory.
  function load(i) {
    if (slots[i]) return slots[i].ready;
    var s = slots[i] = {};
    s.ready = Promise.all([picture(SCENES[i].front), picture(SCENES[i].back)]).then(function (p) {
      s.f = texture(p[0]); s.b = texture(p[1]); s.ok = true;
    });
    return s.ready;
  }
  function tidy(keep) {
    Object.keys(slots).forEach(function (k) {
      if (keep.indexOf(+k) < 0 && slots[k].ok) {
        gl.deleteTexture(slots[k].f); gl.deleteTexture(slots[k].b); delete slots[k];
      }
    });
  }

  // ---------------------------------------------------------------- scenes

  var state = { now: 0, at: 0, count: 0, index: 0, next: 1, swapping: false, swapAt: 0, inks: null, road: 0, roadB: 0 };

  function heading(i) {
    var t = SCENES[i].trail;
    return t === "zoom" ? null : [Math.cos(t * Math.PI / 180), Math.sin(t * Math.PI / 180)];
  }
  function ease(x) { x = Math.min(1, Math.max(0, x)); return x * x * x * (x * (6 * x - 15) + 10); }

  // Where the camera sits on a scene at `age` seconds; `slide` shunts the car during a change.
  function frontView(i, age, slide) {
    var d = heading(i), life = config.scene + SWAP, p = still() ? 0.5 : Math.min(1, age / life);
    var s = i % 2 ? 1 : -1, sway = still() ? 0 : 1;
    var x = W / 2 + s * (p - 0.5) * 22 + sway * Math.sin(state.now * 0.9 + i) * 0.7;
    var y = H / 2 - s * (p - 0.5) * 9 + sway * Math.sin(state.now * 2.3 + i) * 0.55;
    var z = 1.075 + 0.035 * p;
    if (d) { x += d[0] * slide * 46; y += d[1] * slide * 30; } else { z -= slide * 0.05; }
    return [x, y, Math.max(z, 1.02), 0];
  }
  function worldView(i, road) {
    var d = heading(i);
    if (d) return [-d[0] * road, -d[1] * road, 1, 0];
    return [0, 0, 1.02 + 0.30 * (0.5 - 0.5 * Math.cos(road / 210)), 0];
  }

  function begin() {
    if (state.swapping || !slots[state.next] || !slots[state.next].ok) return false;
    state.swapping = true; state.swapAt = state.now; state.roadB = 0;
    return true;
  }
  function finish() {
    state.index = state.next; state.next = (state.next + 1) % SCENES.length;
    state.at = state.swapAt; state.road = state.roadB; state.swapping = false; state.count++;
    tidy([state.index, state.next]); load(state.next); credit(); planTow();
  }

  function draw() {
    var a = slots[state.index], b = slots[state.next];
    if (!a || !a.ok) return;
    var k = state.swapping ? (state.now - state.swapAt) / SWAP : 0, calm = still();
    var out = calm ? 0 : ease(k), inn = calm ? 0 : 1 - ease(k);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(U.res, canvas.width, canvas.height);
    gl.uniform1f(U.px, Math.max(canvas.width / W, canvas.height / H));
    var flat = [];
    state.inks.forEach(function (c) { flat.push.apply(flat, fromLab(c)); });
    gl.uniform3fv(U.ink, flat);
    gl.uniform1f(U.swap, state.swapping ? Math.max(0.0001, ease(k)) : 0);
    var d = heading(state.swapping ? state.next : state.index);
    gl.uniform1f(U.side, d && d[0] < 0 ? 1 : -1);
    gl.uniform4fv(U.va, frontView(state.index, state.now - state.at, out));
    gl.uniform4fv(U.wa, worldView(state.index, state.road));
    var two = state.swapping && b && b.ok ? b : a;
    gl.uniform4fv(U.vb, frontView(state.next, state.now - state.swapAt, -inn));
    gl.uniform4fv(U.wb, worldView(state.next, state.roadB));
    [[a.f, "fa"], [a.b, "ba"], [two.f, "fb"], [two.b, "bb"]].forEach(function (t, n) {
      gl.activeTexture(gl.TEXTURE0 + n); gl.bindTexture(gl.TEXTURE_2D, t[0]); gl.uniform1i(U[t[1]], n);
    });
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  // ---------------------------------------------------------------- the tow

  var SPRITE = [
    "..........kkkkkkkk..................",
    "........kkwwwkwwwwkkk...............",
    ".......kwwwwwkwwwwwwwkkk............",
    "......kwwwwwwkwwwwwwwwaakkk.........",
    ".kkkkkaaaaaaaaaaaaaaaaaaaaakkkkkkk..",
    "kllaaaaaaaaaakaaaaaaakaaaaaaaaaaarrk",
    "kllaaaaaaaaaakaaaakkakaaaaaaaaaaarrk",
    "kaaaakkkkaaaakaaaaaakaaaaakkkkaaaaak",
    "kaaakkkkkkaaakaaaaaakaaaakkkkkkaaaak",
    ".kkkkk.kkkkkkkkkkkkkkkkkkkk.kkkkkkk.",
    "....kk.kk.................kk.kk.....",
    ".....kkk...................kkk......"
  ];
  var tow = document.getElementById("tow"), car = document.getElementById("car"), plate = document.getElementById("plate");
  var words = document.getElementById("words"), source = document.getElementById("source"), creditEl = document.getElementById("credit");
  var haul = { on: false, at: 0, line: null, width: 0, wheel: -1, key: "" }, queue = [], turn = 0;

  function paintCar(spin) {
    var root = getComputedStyle(document.documentElement), c = car.getContext("2d");
    var key = spin + root.getPropertyValue("--ground") + root.getPropertyValue("--accent");
    if (key === haul.key) return;
    haul.key = key;
    var map = { k: "--ground", a: "--accent", w: "--tone", l: "--paper", r: "--paper" };
    c.clearRect(0, 0, car.width, car.height);
    function dot(x, y, v) { c.fillStyle = root.getPropertyValue(v).trim(); c.fillRect(x + 1, y + 1, 1, 1); }
    SPRITE.forEach(function (row, y) {   // keyline, as on the photographs
      row.split("").forEach(function (ch, x) {
        if (ch !== ".") [[-1, 0], [1, 0], [0, -1], [0, 1]].forEach(function (o) { dot(x + o[0], y + o[1], "--paper"); });
      });
    });
    SPRITE.forEach(function (row, y) {
      row.split("").forEach(function (ch, x) { if (map[ch]) dot(x, y, map[ch]); });
    });
    [6, 28].forEach(function (x) {       // wheels: one bright spoke that goes round
      var o = [[0, -1], [1, 0], [0, 1], [-1, 0]][spin % 4];
      dot(x, 9, "--tone"); dot(x + o[0], 9 + o[1], "--paper");
    });
  }

  function planTow() {
    if (config.quotes === "never") return;
    if (config.quotes === "sometimes" && state.count % 3 !== 0) return;
    haul.due = state.at + SWAP + 3.5;
  }
  function startTow(line) {
    haul.line = line; haul.on = true; haul.at = state.now; haul.due = 0;
    words.textContent = line.text;
    source.textContent = line.by + "  /  " + line.where;
    // Fit the plate to the words: a wrapped line would otherwise leave slack on the right.
    plate.style.width = "";
    plate.style.width = Math.ceil(Math.max(measure(words), measure(source))) + "px";
    tow.style.visibility = "visible";
    haul.width = tow.getBoundingClientRect().width;
  }
  function measure(el) { var r = document.createRange(); r.selectNodeContents(el); return r.getBoundingClientRect().width; }
  function nextLine() {
    if (!turn++ && window.WEISSACH_DEDICATION) return window.WEISSACH_DEDICATION;
    if (!queue.length) {
      queue = QUOTES.slice();
      for (var i = queue.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), t = queue[i]; queue[i] = queue[j]; queue[j] = t; }
    }
    return queue.pop();
  }
  // Brakes hard into the middle, cruises while you read, then leaves flat out.
  function moveTow() {
    if (!haul.on) return;
    var t = state.now - haul.at, vw = innerWidth, w = haul.width, read = 5 + haul.line.text.length * 0.075;
    var IN = 2.6, OUT = 2.0, creep = vw * 0.012, mid = (vw - w) / 2 + creep * read / 2, x, o = 1;
    if (still()) {
      x = (vw - w) / 2; o = Math.min(1, t / 0.8, (read + 2 - t) / 0.8);
      if (t > read + 2) return endTow();
    } else if (t < IN) {
      var a = 1 - t / IN; x = mid + (vw - mid + 40) * a * a * a * a - creep * (t - IN);
      x = Math.max(x, mid);
    } else if (t < IN + read) {
      x = mid - creep * (t - IN);
    } else {
      var b = t - IN - read; x = mid - creep * read - creep * b - (mid + w + 60) * Math.pow(b / OUT, 3);
      if (x < -w - 20) return endTow();
    }
    var bump = still() ? 0 : (Math.floor(state.now * 9) % 7 === 0 ? 1 : 0);
    tow.style.opacity = Math.max(0, o);
    tow.style.transform = "translate3d(" + x.toFixed(2) + "px,0,0)";
    car.style.transform = "translateY(" + -bump + "px)";
    paintCar(still() ? 0 : Math.floor(state.now * (t < IN || t > IN + read ? 22 : 9)));
  }
  function endTow() { haul.on = false; tow.style.visibility = "hidden"; }

  function credit() {
    var c = CREDITS[SCENES[state.index].id];
    creditEl.textContent = c ? "Photo  " + c : "";
    creditEl.style.display = config.credits && c ? "block" : "none";
  }

  // ---------------------------------------------------------------- loop

  var lastVars = "";
  function paintVars() {
    var names = ["--ground", "--shade", "--tone", "--paper", "--accent"], css = state.inks.map(function (c) {
      return "rgb(" + fromLab(c).map(function (v) { return Math.round(v * 255); }).join(",") + ")";
    });
    var key = css.join() + mode();
    if (key === lastVars) return;
    lastVars = key;
    names.forEach(function (n, i) { document.documentElement.style.setProperty(n, css[i]); });
    document.documentElement.setAttribute("data-mode", mode());
  }
  function tick(dt) {
    state.now += dt;
    var want = targetInks(), k = 1 - Math.exp(-dt * 2.2);
    if (!state.inks) state.inks = want.map(function (c) { return c.slice(); });
    else state.inks.forEach(function (c, i) { c.forEach(function (v, j) { c[j] += (want[i][j] - v) * k; }); });
    var g = state.swapping ? (state.now - state.swapAt) / SWAP : 0;
    var pace = still() ? 0 : 15 * (1 + 5 * Math.sin(Math.PI * Math.min(1, g)));   // the world surges with each change
    state.road += pace * dt; state.roadB += pace * dt;
    if (state.swapping) { if (g >= 1) finish(); }
    else if (state.now - state.at > config.scene && !haul.on) begin();
    if (haul.due && state.now > haul.due && !haul.on && !state.swapping) startTow(nextLine());
    paintVars(); draw(); moveTow();
  }

  function size() {
    var r = Math.min(devicePixelRatio || 1, 2, 3840 / innerWidth);
    canvas.width = Math.round(innerWidth * r); canvas.height = Math.round(innerHeight * r);
    document.documentElement.style.setProperty("--px", Math.max(2, Math.round(Math.max(innerWidth / W, innerHeight / H) * 2)) + "px");
    if (haul.on) haul.width = tow.getBoundingClientRect().width;
    if (state.inks) draw();
  }

  var last = 0, paused = false, frame = 0;   // the host may pause before the first scene is ready
  function loop(t) {
    frame = 0;
    if (paused) return;
    frame = requestAnimationFrame(loop);
    if (t - last < 1000 / FPS - 3) return;
    var dt = Math.min(0.1, (t - last) / 1000); last = t;
    tick(dt);
  }

  window.Weissach = {
    themes: THEMES,
    config: config,
    configure: function (c) {
      Object.keys(c || {}).forEach(function (k) { if (k in config) config[k] = c[k]; });
      if (config.quotes === "never") { haul.due = 0; endTow(); }
      credit();
      if (paused && state.inks) { state.inks = null; tick(0); }   // show the change even at a standstill
    },
    next: function () {
      endTow();
      if (paused) { Weissach.goto(state.next).then(function () { tick(0); }); return true; }
      return begin();
    },
    quote: function () { startTow(nextLine()); },
    pause: function (on) {
      paused = !!on;
      if (!paused && !frame) { last = performance.now(); frame = requestAnimationFrame(loop); }
    },
    tick: tick, state: state, startTow: startTow,
    goto: function (i) {   // used by the tools that render stills
      return load(i).then(function () { return load((i + 1) % SCENES.length); }).then(function () {
        state.index = i; state.next = (i + 1) % SCENES.length; state.swapping = false; state.at = state.now; credit();
      });
    }
  };

  canvas.addEventListener("webglcontextlost", function (e) { e.preventDefault(); });
  canvas.addEventListener("webglcontextrestored", function () { location.reload(); });
  addEventListener("resize", size);

  window.Weissach.configure(window.WEISSACH_CONFIG);
  setup(); size();
  state.index = (Math.floor(Math.random() * SCENES.length) + config.offset * 7) % SCENES.length;
  if (window.WEISSACH_TEST) state.index = 0;
  state.next = (state.index + 1) % SCENES.length;
  var type = Promise.all([document.fonts.load('700 40px "D-DIN"'), document.fonts.load('400 12px "IBM Plex Mono"')]).catch(function () {});
  Weissach.ready = Promise.all([load(state.index), type]).then(function () {
    load(state.next); credit(); planTow(); haul.due = 4;
    if (config.quotes === "never") haul.due = 0;
    document.documentElement.classList.add("on");
    tick(0);
    if (!window.WEISSACH_TEST && !paused) Weissach.pause(false);
  });
})();
