// The film: a laptop in a dark room, a floor of dots that moves to the song, and a lens that goes into the screen
// for each part of the app. Everything is a function of the time, so seek(t) can draw any frame on its own; the
// times are counted in the song's beats. The app on the laptop's screen is live footage (takes/, filmed by rig/).
(() => {
  const T = THREE, V3 = (x, y, z) => new T.Vector3(x, y, z);
  const BEAT = 0.68212, BEATS = 70, DURATION = BEATS * BEAT;
  window.DURATION = DURATION;
  const Wd = 1920, Hd = 1080;
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  const lerp = (a, b, p) => a + (b - a) * p;
  const span = (x, a, b) => clamp((x - a) / (b - a));
  const ease = (p) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);
  const out = (p) => 1 - Math.pow(1 - p, 3);
  const inn = (p) => p * p * p;
  const soft = (p) => p * p * (3 - 2 * p);
  const rad = (d) => (d * Math.PI) / 180;
  const TAKES = window.TAKES || {};

  // ---- the renderer and its targets -------------------------------------------------------------------------
  const canvas = document.getElementById("gl");
  const renderer = new T.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(1); renderer.setSize(Wd, Hd, false);
  renderer.outputColorSpace = T.LinearSRGBColorSpace; renderer.toneMapping = T.NoToneMapping;
  T.RectAreaLightUniformsLib.init();
  const scene = new T.Scene(); scene.background = new T.Color(0x000000); scene.fog = new T.FogExp2(0x000000, 0.058);
  scene.environment = new T.PMREMGenerator(renderer).fromScene(new T.RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.1;
  const camera = new T.PerspectiveCamera(30, Wd / Hd, 0.15, 220);
  const rtScene = new T.WebGLRenderTarget(Wd, Hd, { type: T.HalfFloatType, samples: 4, depthTexture: new T.DepthTexture(Wd, Hd) });
  const rtA = new T.WebGLRenderTarget(Wd, Hd, { type: T.HalfFloatType });

  // ---- the laptop -------------------------------------------------------------------------------------------
  const LW = 3.12, LD = 2.16, BH = 0.115, LT = 0.045, LH = 2.02, SW = 2.96, SH = 1.85, HZ = -1.04;
  const alu = new T.MeshStandardMaterial({ color: 0x24262b, metalness: 0.92, roughness: 0.36 });
  const SCR_W = 2560, SCR_H = 1600;
  const scr = document.createElement("canvas"); scr.width = SCR_W; scr.height = SCR_H;
  const sg = scr.getContext("2d");
  const scrTex = new T.CanvasTexture(scr); scrTex.colorSpace = T.SRGBColorSpace; scrTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  scrTex.minFilter = T.LinearMipmapLinearFilter; scrTex.generateMipmaps = true;
  const scrMat = new T.MeshBasicMaterial({ map: scrTex, toneMapped: false });
  // The keys' letters, drawn once and lit from below like a real keyboard at night.
  const ROWS = [
    [["esc", 1.5], ..."F1 F2 F3 F4 F5 F6 F7 F8 F9 F10 F11 F12".split(" ").map((k) => [k, 1]), ["", 1]],
    [..."`1234567890-=".split("").map((k) => [k, 1]), ["delete", 1.5]],
    [["tab", 1.5], ..."QWERTYUIOP[]\\".split("").map((k) => [k, 1])],
    [["caps", 1.8], ..."ASDFGHJKL;'".split("").map((k) => [k, 1]), ["return", 1.82]],
    [["shift", 2.34], ..."ZXCVBNM,./".split("").map((k) => [k, 1]), ["shift", 2.34]],
    [["fn", 1], ["ctrl", 1], ["opt", 1], ["cmd", 1.25], ["", 5.3], ["cmd", 1.25], ["opt", 1], ["", 1], ["", 1], ["", 1]],
  ];
  const KW = 2.78, KZ0 = -0.86, KP = 0.19, KG = 0.024;
  function laptop() {
    const g = new T.Group();
    const base = new T.Mesh(new T.RoundedBoxGeometry(LW, BH, LD, 6, 0.05), alu); base.position.y = BH / 2; g.add(base);
    // The well the keys sit in, and the glow that leaks between them.
    const wellD = 0.1 + 5 * KP + 0.03, wellZ = KZ0 + wellD / 2 - 0.02;
    const well = new T.Mesh(new T.PlaneGeometry(KW + 0.05, wellD), new T.MeshStandardMaterial({ color: 0x050506, roughness: 0.9, emissive: 0xcfd8ff, emissiveIntensity: 0 }));
    well.rotation.x = -Math.PI / 2; well.position.set(0, BH + 0.0015, wellZ); g.add(well);
    const keyMat = new T.MeshStandardMaterial({ color: 0x0b0b0d, roughness: 0.55, metalness: 0.05 });
    const boxes = []; let z = KZ0;
    const lc = document.createElement("canvas"); lc.width = 2048; lc.height = Math.round((2048 * wellD) / (KW + 0.05));
    const lg = lc.getContext("2d"), pxu = 2048 / (KW + 0.05);
    lg.fillStyle = "#fff"; lg.textAlign = "center"; lg.textBaseline = "middle";
    ROWS.forEach((row, r) => {
      const d = r === 0 ? 0.1 : KP, total = row.reduce((s, k) => s + k[1], 0), unit = (KW - KG * (row.length - 1)) / total;
      let x = -KW / 2;
      for (const [label, wu] of row) {
        const w = unit * wu;
        boxes.push([x + w / 2, z + d / 2, w, d - KG]);
        if (label) {
          lg.font = `${label.length > 1 ? 500 : 560} ${Math.round((label.length > 1 ? 0.036 : 0.062) * pxu * (r === 0 ? 0.8 : 1))}px Inter, sans-serif`;
          lg.fillText(label, (x + w / 2 + (KW + 0.05) / 2) * pxu, (z + d / 2 - (wellZ - wellD / 2)) * pxu);
        }
        x += w + KG;
      }
      z += d;
    });
    const keys = new T.InstancedMesh(new T.RoundedBoxGeometry(1, 0.03, 1, 3, 0.012), keyMat, boxes.length), m = new T.Matrix4();
    boxes.forEach(([x, zz, w, d], i) => { m.makeScale(w, 1, d); m.setPosition(x, BH + 0.016, zz); keys.setMatrixAt(i, m); });
    g.add(keys);
    const legTex = new T.CanvasTexture(lc); legTex.anisotropy = 8; legTex.colorSpace = T.SRGBColorSpace;
    const legMat = new T.MeshBasicMaterial({ map: legTex, transparent: true, depthWrite: false, toneMapped: false, color: 0x000000 });
    const legends = new T.Mesh(new T.PlaneGeometry(KW + 0.05, wellD), legMat);
    legends.rotation.x = -Math.PI / 2; legends.position.set(0, BH + 0.0325, wellZ); g.add(legends);
    const pad = new T.Mesh(new T.PlaneGeometry(1.36, 0.82), new T.MeshStandardMaterial({ color: 0x1c1d21, metalness: 0.85, roughness: 0.3 }));
    pad.rotation.x = -Math.PI / 2; pad.position.set(0, BH + 0.0012, 0.62); g.add(pad);
    // The lid turns about the hinge; at 0 it lies shut on the keys.
    const lid = new T.Group(); lid.position.set(0, BH + 0.012, HZ); g.add(lid);
    const shell = new T.Mesh(new T.RoundedBoxGeometry(LW, LH, LT, 6, 0.02), alu); shell.position.y = LH / 2; lid.add(shell);
    const glass = new T.Mesh(new T.PlaneGeometry(LW - 0.02, LH - 0.02), new T.MeshStandardMaterial({ color: 0x010102, roughness: 0.12, metalness: 0.0 }));
    glass.position.set(0, LH / 2, LT / 2 + 0.0008); lid.add(glass);
    const screen = new T.Mesh(new T.PlaneGeometry(SW, SH), scrMat); screen.position.set(0, LH / 2 + 0.02, LT / 2 + 0.0016); lid.add(screen);
    const glow = new T.RectAreaLight(0xa9bcff, 0, SW, SH); glow.position.set(0, LH / 2 + 0.02, LT / 2 + 0.01); glow.rotation.y = Math.PI; lid.add(glow);
    return { g, lid, well, legMat, glow, screen };
  }
  const mac = laptop(); scene.add(mac.g);
  const setLid = (deg) => { mac.lid.rotation.x = -rad(deg - 90); mac.lid.updateMatrixWorld(true); };
  setLid(108);
  /** A point on the open screen, from its top left (0, 0) to its bottom right (1, 1), in the room. */
  const S = (u, v) => mac.screen.localToWorld(V3((u - 0.5) * SW, (0.5 - v) * SH, 0));
  const SN = V3(0, Math.sin(rad(18)), Math.cos(rad(18)));
  /** The lens d away from a point of the screen, turned yaw to the side and pitch up from straight on. */
  const facing = (u, v, d, yaw, pitch = 0) => {
    const n = SN.clone().applyAxisAngle(V3(1, 0, 0), -rad(pitch)).applyAxisAngle(V3(0, 1, 0), rad(yaw));
    return S(u, v).add(n.multiplyScalar(d));
  };

  // ---- the desk: black glass that mirrors the room, a little light caught on top ----------------------------
  const mirror = new T.Reflector(new T.PlaneGeometry(400, 400), { textureWidth: Wd, textureHeight: Hd, color: 0x55555b, multisample: 4 });
  mirror.rotation.x = -Math.PI / 2; scene.add(mirror);
  const sheen = new T.Mesh(new T.PlaneGeometry(400, 400), new T.MeshStandardMaterial({ color: 0x060607, roughness: 0.62, metalness: 0.0, envMapIntensity: 0, transparent: true, opacity: 0.8, depthWrite: false }));
  sheen.rotation.x = -Math.PI / 2; sheen.position.y = 0.002; sheen.renderOrder = 1; scene.add(sheen);
  const top = new T.SpotLight(0xc9d4ff, 0, 60, rad(20), 1, 1.2); top.position.set(-1.5, 13, 3); top.target.position.set(0, 0, 0); scene.add(top, top.target);
  const rim = new T.DirectionalLight(0x6f8cff, 0); rim.position.set(6, 5, -9); scene.add(rim);

  // ---- dots: one way of drawing them for the bot's computer, the floor and the dust ---------------
  const DOT_V = `
    attribute float u; attribute float part; attribute vec3 nrm;
    uniform float beat, cell, px, gain, snap, lift; uniform vec2 res; uniform float bands[48]; uniform float kick, time; uniform vec3 home;
    varying float vL;
    void main() {
      vec3 p = position; float l = 1.0;
      #ifdef FLOOR
        // The floor is the song: the bass moves the dots by the laptop, the top the ones far out, and a kick runs out as a ring.
        float d = length(p.xz - home.xz);
        float b = clamp(d / 26.0, 0.0, 0.999) * 47.0; int i = int(b);
        float v = mix(bands[i], bands[i + 1 > 47 ? 47 : i + 1], fract(b));
        float ring = kick * exp(-pow((d - 3.0 - (1.0 - kick) * 9.0) / 1.6, 2.0));
        p.y += lift * (0.34 * v * v + 0.22 * ring);
        l = (0.16 + 1.5 * v * v + 1.3 * ring) * smoothstep(34.0, 9.0, d) * smoothstep(1.9, 3.1, max(abs(p.x - home.x) / 1.0, abs(p.z - home.z) / 0.72));
      #endif
      #ifdef DUST
        p += vec3(sin(time * 0.11 + u * 40.0), sin(time * 0.07 + u * 71.0), cos(time * 0.09 + u * 55.0)) * 0.5;
        l = 0.35 + 0.65 * fract(u * 7.31);
      #endif
      #ifdef CUBE
        // Awake, the cube's dots flicker in turn, as a machine at work would.
        l = part < 0.5 ? 1.0 : 0.34 + 0.3 * sin(time * 5.0 + u * 23.0);
      #endif
      #ifdef LINK
        // Pulses run from the bot's computer (u = 0) to the laptop (u = 1).
        float s = fract(time * 0.42 - u), s2 = fract(time * 0.42 - u + 0.5);
        l = 0.18 + 1.6 * (exp(-s * 9.0) + exp(-s2 * 9.0));
      #endif
      vL = l * gain;
      vec4 mv = modelViewMatrix * vec4(p, 1.0);
      vec4 c = projectionMatrix * mv;
      // The dots sit on a lattice of the picture, as they do behind Home.
      vec2 q = (c.xy / c.w * 0.5 + 0.5) * res; q = mix(q, (floor(q / cell) + 0.5) * cell, snap); c.xy = (q / res * 2.0 - 1.0) * c.w;
      gl_Position = c;
      gl_PointSize = clamp(px / -mv.z, 1.5, snap > 0.5 ? cell - 1.5 : 40.0);
    }`;
  const DOT_F = `
    uniform vec3 ink; uniform float alpha; varying float vL;
    void main() { gl_FragColor = vec4(ink * vL, alpha); }`;
  const spec = { bands: { value: new Float32Array(48) }, kick: { value: 0 }, time: { value: 0 }, res: { value: new T.Vector2(Wd, Hd) } };
  function dots(geo, def, o = {}) {
    const uni = { beat: { value: 0 }, cell: { value: o.cell ?? 6 }, px: { value: o.px ?? 30 }, gain: { value: 1 }, snap: { value: o.snap ?? 1 }, lift: { value: 1 }, home: { value: V3(0, 0, 0) },
      ink: { value: new T.Color(o.ink ?? 0x9db4ff) }, alpha: { value: o.alpha ?? 0.5 }, ...spec };
    const mat = new T.ShaderMaterial({ vertexShader: DOT_V, fragmentShader: DOT_F, uniforms: uni, defines: { [def]: 1 }, transparent: true, depthWrite: false, blending: T.AdditiveBlending });
    const pts = new T.Points(geo, mat); pts.frustumCulled = false; pts.renderOrder = 5;
    // The same dots once more, only into the depth, so the lens knows how far away they are.
    const deep = new T.Points(geo, new T.ShaderMaterial({ vertexShader: DOT_V, fragmentShader: "void main(){ gl_FragColor = vec4(0.0); }", uniforms: uni, defines: { [def]: 1 }, transparent: true, colorWrite: false, depthWrite: true }));
    deep.frustumCulled = false; deep.renderOrder = 6;
    const g = new T.Group(); g.add(pts); if (o.deep) g.add(deep);
    return { g, uni, pts };
  }
  const attr = (arr, n) => new T.BufferAttribute(arr, n);
  // The floor.
  { const n = 150, sp = 0.42; }
  const fgeo = new T.BufferGeometry();
  { const n = 170, sp = 0.4, a = new Float32Array(n * n * 3); let k = 0;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { a[k++] = (i - n / 2 + 0.5) * sp; a[k++] = 0.012; a[k++] = (j - n / 2 + 0.5) * sp; }
    fgeo.setAttribute("position", attr(a, 3)); fgeo.setAttribute("u", attr(new Float32Array(n * n), 1)); fgeo.setAttribute("part", attr(new Float32Array(n * n), 1)); fgeo.setAttribute("nrm", attr(new Float32Array(n * n * 3), 3)); }
  const floor = dots(fgeo, "FLOOR", { px: 26, snap: 0, alpha: 0.9, ink: 0x7f9dff }); scene.add(floor.g);
  // Dust in the air.
  const rnd = (() => { let s = 12345; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); })();
  const dgeo = new T.BufferGeometry();
  { const n = 900, a = new Float32Array(n * 3), uu = new Float32Array(n);
    for (let i = 0; i < n; i++) { a[i * 3] = (rnd() - 0.5) * 44; a[i * 3 + 1] = 0.3 + rnd() * 7; a[i * 3 + 2] = (rnd() - 0.5) * 44; uu[i] = rnd(); }
    dgeo.setAttribute("position", attr(a, 3)); dgeo.setAttribute("u", attr(uu, 1)); dgeo.setAttribute("part", attr(new Float32Array(n), 1)); dgeo.setAttribute("nrm", attr(new Float32Array(n * 3), 3)); }
  const dust = dots(dgeo, "DUST", { px: 16, snap: 0, alpha: 0.5, ink: 0x8ea4e6 }); scene.add(dust.g);
  // The bot's own computer: not a thing on this desk, so it is drawn as a block of dots.
  const CUBE = V3(-5.5, 1.55, 4.0);
  const cgeo = new T.BufferGeometry();
  { const a = [], uu = [], pp = [], h = 0.75, add = (x, y, z, k) => { a.push(x, y, z); uu.push(rnd()); pp.push(k); };
    // Its twelve edges closely dotted, so it reads as a box; its faces thinly, so the room shows through.
    for (let e = 0; e < 12; e++) for (let i = 0; i <= 34; i++) {
      const q = (i / 34 - 0.5) * 2 * h, s1 = e & 1 ? h : -h, s2 = e & 2 ? h : -h, ax = e >> 2;
      if (ax === 0) add(q, s1, s2, 0.2); else if (ax === 1) add(s1, q, s2, 0.2); else add(s1, s2, q, 0.2);
    }
    for (let f = 0; f < 6; f++) for (let i = 1; i < 7; i++) for (let j = 1; j < 7; j++) {
      const u1 = (i / 7 - 0.5) * 2 * h, v1 = (j / 7 - 0.5) * 2 * h, w = f & 1 ? h : -h, ax = f >> 1;
      if (ax === 0) add(w, u1, v1, 1); else if (ax === 1) add(u1, w, v1, 1); else add(u1, v1, w, 1);
    }
    cgeo.setAttribute("position", attr(new Float32Array(a), 3)); cgeo.setAttribute("u", attr(new Float32Array(uu), 1)); cgeo.setAttribute("part", attr(new Float32Array(pp), 1)); cgeo.setAttribute("nrm", attr(new Float32Array(a.length), 3)); }
  const cube = dots(cgeo, "CUBE", { px: 46, alpha: 0.6, deep: true, snap: 0, ink: 0x9db4ff }); cube.g.position.copy(CUBE); scene.add(cube.g);
  const cubeLight = new T.PointLight(0x7f9dff, 0, 14, 1.6); cubeLight.position.copy(CUBE); scene.add(cubeLight);
  // The line between the two computers, along the desk.
  const lgeo = new T.BufferGeometry();
  { const n = 150, a = new Float32Array(n * 3), uu = new Float32Array(n), A = V3(CUBE.x, 0.03, CUBE.z), B = V3(-1.62, 0.03, 0.9), M = V3(-3.4, 0.03, 4.2);
    for (let i = 0; i < n; i++) { const p = i / (n - 1), q = 1 - p; a[i * 3] = q * q * A.x + 2 * q * p * M.x + p * p * B.x; a[i * 3 + 1] = 0.03; a[i * 3 + 2] = q * q * A.z + 2 * q * p * M.z + p * p * B.z; uu[i] = p; }
    lgeo.setAttribute("position", attr(a, 3)); lgeo.setAttribute("u", attr(uu, 1)); lgeo.setAttribute("part", attr(new Float32Array(n), 1)); lgeo.setAttribute("nrm", attr(new Float32Array(n * 3), 3)); }
  const link = dots(lgeo, "LINK", { px: 40, snap: 0, alpha: 0.9, ink: 0x8fb0ff }); scene.add(link.g);

  // ---- the lens: depth of field, bloom, then the grade -------------------------------------------------------
  const quadCam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1), quadGeo = new T.PlaneGeometry(2, 2), quadScene = new T.Scene(), quad = new T.Mesh(quadGeo, null);
  quad.frustumCulled = false; quadScene.add(quad);
  const pass = (mat, target) => { quad.material = mat; renderer.setRenderTarget(target); renderer.render(quadScene, quadCam); };
  const QV = "varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }";
  const dof = new T.ShaderMaterial({ vertexShader: QV, depthTest: false, depthWrite: false,
    uniforms: { tColor: { value: rtScene.texture }, tDepth: { value: rtScene.depthTexture }, near: { value: camera.near }, far: { value: camera.far }, focus: { value: 5 }, aperture: { value: 1 }, maxBlur: { value: 22 }, res: { value: new T.Vector2(Wd, Hd) } },
    fragmentShader: `#include <packing>
      varying vec2 vUv; uniform sampler2D tColor, tDepth; uniform float near, far, focus, aperture, maxBlur; uniform vec2 res;
      float dist(vec2 uv) { return -perspectiveDepthToViewZ(texture2D(tDepth, uv).x, near, far); }
      float coc(float z) { return clamp(aperture * 46.0 * abs(z - focus) / max(z, 0.01) * (1.0 / max(focus, 0.3)) * 2.2, 0.0, maxBlur); }
      void main() {
        float zc = dist(vUv), cc = coc(zc);
        vec3 acc = texture2D(tColor, vUv).rgb; float n = 1.0, r = 0.7;
        for (float a = 0.0; r < maxBlur; a += 2.39996323) {
          vec2 uv = vUv + vec2(cos(a), sin(a)) * r / res;
          float zs = dist(uv), cs = coc(zs);
          if (zs > zc) cs = clamp(cs, 0.0, cc * 2.0);
          acc += mix(acc / n, texture2D(tColor, uv).rgb, smoothstep(r - 0.5, r + 0.5, cs));
          n += 1.0; r += 0.85 / r;
        }
        gl_FragColor = vec4(acc / n, 1.0);
      }` });
  const bloom = new T.UnrealBloomPass(new T.Vector2(Wd, Hd), 0.42, 0.7, 0.9);
  const grade = new T.ShaderMaterial({ vertexShader: QV, depthTest: false, depthWrite: false,
    uniforms: { tColor: { value: rtA.texture }, exposure: { value: 1 }, seed: { value: 0 }, res: { value: new T.Vector2(Wd, Hd) }, fade: { value: 1 } },
    fragmentShader: `varying vec2 vUv; uniform sampler2D tColor; uniform float exposure, seed, fade; uniform vec2 res;
      float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
      vec3 shoulder(vec3 c) { vec3 k = max(c - 0.82, 0.0); return min(c, 0.82) + 0.18 * (1.0 - exp(-k / 0.18)); }
      vec3 srgb(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
      void main() {
        vec2 d = vUv - 0.5; float r2 = dot(d * vec2(1.25, 1.0), d * vec2(1.25, 1.0));
        // A touch of colour fringe towards the corners, as a fast lens has.
        vec3 c = vec3(texture2D(tColor, vUv - d * r2 * 0.0045).r, texture2D(tColor, vUv).g, texture2D(tColor, vUv + d * r2 * 0.0045).b) * exposure;
        c *= mix(1.0, 0.32, smoothstep(0.1, 0.62, r2));
        c = srgb(shoulder(max(c, 0.0))) * fade;
        c += (hash(vUv * res + seed) - 0.5) * 0.028;
        gl_FragColor = vec4(c, 1.0);
      }` });

  // ---- the song, frame by frame -----------------------------------------------------------------------------
  const SP = window.SPEC, spBytes = SP ? Uint8Array.from(atob(SP.data), (c) => c.charCodeAt(0)) : null;
  function song(t) {
    const b = spec.bands.value;
    if (!spBytes) { b.fill(0.25); spec.kick.value = Math.pow(1 - ((t / BEAT) % 1), 3) * (t / BEAT >= 16 ? 1 : 0); return; }
    const f = clamp(Math.round(t * SP.fps), 0, SP.frames - 1) * (SP.bands + 1);
    for (let i = 0; i < 48; i++) b[i] = spBytes[f + i] / 255;
    spec.kick.value = spBytes[f + 48] / 255;
  }

  // ---- what the laptop shows --------------------------------------------------------------------------------
  // Each line: from which beat to which, which take, and pairs of [beat, second of the take or a named moment of it].
  // SCREEN is filled in by cut.js once the takes are filmed; without takes a drawn stand-in shows instead.
  const SCREEN = window.SCREEN || [];
  const images = new Map();
  const frame = (take, sec) => {
    const m = TAKES[take]; if (!m) return null;
    const i = clamp(Math.round((sec - m.t0) * m.fps), 0, m.n - 1);
    return `takes/${take}/${String(i).padStart(4, "0")}.jpg`;
  };
  const moment = (take, s) => {
    if (typeof s === "number") return s;
    const [, name, sign, off] = s.match(/^([a-z0-9_-]+)(?:([+-])([\d.]+))?$/i), m = TAKES[take];
    return ((m && m.marks[name]) ?? 0) + (off ? (sign === "-" ? -1 : 1) * +off : 0);
  };
  const load = (src) => {
    if (images.has(src)) return images.get(src);
    (window.__used ??= new Set()).add(src);
    const p = new Promise((res) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = src; });
    images.set(src, p); if (images.size > 24) images.delete(images.keys().next().value);
    return p;
  };
  const markPath = [new Path2D("M17.6 12H22.9A2.6 2.6 0 0 1 25.5 14.6V40A1.5 1.5 0 0 0 27 41.5H46.4A2.6 2.6 0 0 1 49 44.1V49.4A2.6 2.6 0 0 1 46.4 52H18A3 3 0 0 1 15 49V14.6A2.6 2.6 0 0 1 17.6 12Z")];
  function drawMark(bt, a) {
    // The app's mark, breathing as it does while the engine starts.
    sg.fillStyle = "#070708"; sg.fillRect(0, 0, SCR_W, SCR_H);
    const k = 5.2 * (1 + 0.035 * Math.sin(bt * Math.PI)), al = a * (0.72 + 0.28 * Math.sin(bt * Math.PI));
    sg.save(); sg.translate(SCR_W / 2, SCR_H / 2); sg.scale(k, k); sg.transform(1, 0, Math.tan(rad(-22)), 1, 0, 0); sg.translate(-32, -32);
    sg.globalAlpha = al; sg.fillStyle = "#f2f2f3"; sg.fill(markPath[0]);
    sg.fillStyle = "rgba(46,119,255,0.86)"; sg.beginPath(); sg.roundRect(30.5, 12, 10.5, 40, 2.6); sg.fill();
    sg.restore();
  }
  function standIn(name) {
    sg.fillStyle = "#0d0d0f"; sg.fillRect(0, 0, SCR_W, SCR_H);
    sg.fillStyle = "#141417"; sg.fillRect(0, 0, 520, SCR_H);
    sg.fillStyle = "#2a2a30"; for (let i = 0; i < 9; i++) sg.fillRect(48, 180 + i * 96, 300 + ((i * 53) % 120), 22);
    sg.fillStyle = "#1b1b20"; sg.beginPath(); sg.roundRect(760, 1180, 1560, 260, 36); sg.fill();
    sg.fillStyle = "#e8e8ea"; sg.font = "600 120px Inter"; sg.fillText(name, 760, 500);
    sg.fillStyle = "#6a6a72"; for (let i = 0; i < 5; i++) sg.fillRect(760, 600 + i * 70, 1200 - i * 130, 26);
  }
  let shown = "";
  async function screenAt(bt) {
    const e = SCREEN.find((s) => bt >= s.from && bt < s.to);
    let lit = 1;
    if (!e) { if (bt < 6.4) { if (shown !== "off") { sg.fillStyle = "#000"; sg.fillRect(0, 0, SCR_W, SCR_H); scrTex.needsUpdate = true; shown = "off"; } return 0; } drawMark(bt, span(bt, 6.4, 8)); scrTex.needsUpdate = true; shown = "mark"; return 0.5; }
    if (e.mark) { drawMark(bt, 1); scrTex.needsUpdate = true; shown = "mark"; return 0.6; }
    const pts = e.pts.map(([b, s]) => [b, moment(e.take, s)]);
    let sec = pts[0][1];
    for (let i = 0; i < pts.length - 1; i++) if (bt >= pts[i][0]) sec = lerp(pts[i][1], pts[i + 1][1], span(bt, pts[i][0], pts[i + 1][0]));
    if (bt >= pts[pts.length - 1][0]) sec = pts[pts.length - 1][1];
    const src = frame(e.take, sec), key = src || "stand:" + e.take;
    if (key === shown) return lit;
    const im = src ? await load(src) : null;
    if (im) sg.drawImage(im, 0, 0, SCR_W, SCR_H); else standIn(e.take);
    // The Mac's three window buttons, which a browser's picture of the app does not have (a take of a real window, `own`, has its own).
    const L = window.LIGHTS || { x: 26, y: 30, gap: 20, r: 6 };
    if (L && !e.own) { const k = SCR_W / 1280; [["#ff5f57"], ["#febc2e"], ["#28c840"]].forEach(([c], i) => { sg.fillStyle = c; sg.beginPath(); sg.arc((L.x + i * L.gap) * k, L.y * k, L.r * k, 0, 7); sg.fill(); }); }
    scrTex.needsUpdate = true; shown = key;
    return lit;
  }

  // ---- the shots --------------------------------------------------------------------------------------------
  const mix3 = (a, b, p) => V3(lerp(a[0], b[0], p), lerp(a[1], b[1], p), lerp(a[2], b[2], p));
  const SHOTS = [
    { from: 0, to: 8, cam: (p) => ({ pos: mix3([4.3, 1.0, 6.0], [3.2, 1.25, 4.9], soft(p)), look: V3(-0.2, 1.05, 0), fov: 30, ap: 0.9 }) },
    { from: 8, to: 12, cam: (p) => ({ pos: mix3([-4.9, 1.95, 5.0], [-3.7, 1.7, 4.4], soft(p)), look: V3(0, 0.8, -0.4), fov: 30, ap: 0.9 }) },
    { from: 12, to: 16, cam: (p) => ({ pos: mix3([0.55, 1.6, 7.0], [0.12, 1.3, 3.5], inn(p) * 0.75 + p * 0.25), look: S(0.5, 0.74), fov: 30, ap: 1.0 }) },
    { from: 16, to: 20, cam: (p) => ({ pos: mix3([0.9, 1.25, 3.6], [2.5, 1.7, 5.3], out(p)), look: V3(0, 1.0, -0.6), fov: 30, ap: 0.8 }) },
    { from: 20, to: 24, cam: (p) => ({ pos: facing(0.58, 0.44, lerp(3.0, 2.8, p), lerp(-13, -7, p), 3), look: S(0.58, 0.44), fov: 28, ap: 0.6 }) },
    { from: 24, to: 28, cam: (p) => ({ pos: facing(0.6, 0.47, lerp(2.8, 3.0, p), lerp(14, 8, p), 2), look: S(0.6, 0.47), fov: 28, ap: 0.6 }) },
    { from: 28, to: 32, cam: (p) => ({ pos: facing(0.55, 0.46, lerp(3.3, 3.05, p), lerp(8, 3, p), 1), look: S(0.55, 0.46), fov: 28, ap: 0.6 }) },
    { from: 32, to: 36, cam: (p) => ({ pos: facing(0.62, 0.47, lerp(2.9, 2.65, p), lerp(-16, -9, p), 2), look: S(0.62, 0.47), fov: 28, ap: 0.6 }) },
    { from: 36, to: 40, cam: (p) => ({ pos: facing(0.5, 0.5, lerp(3.45, 3.25, p), lerp(-8, -4, p), 1), look: S(0.5, 0.5), fov: 28, ap: 0.6 }) },
    { from: 40, to: 44, cam: (p) => ({ pos: facing(0.66, 0.5, lerp(2.85, 2.65, p), lerp(14, 8, p), 2), look: S(0.66, 0.5), fov: 28, ap: 0.6 }) },
    { from: 44, to: 48, cam: (p) => ({ pos: mix3([2.4, 1.7, 5.4], [5.6, 3.3, 9.6], soft(p)), look: mix3([0, 0.9, -0.4], [-3.2, 0.9, 0.8], soft(p)), fov: 32, ap: 0.5 }) },
    { from: 48, to: 52, cam: (p) => ({ pos: mix3([-8.2, 2.1, 12.0], [-7.4, 2.0, 11.3], soft(p)), look: mix3([-3.6, 0.95, 2.6], [-2.5, 0.8, 1.4], soft(p)), fov: 32, ap: 0.8, focus: lerp(8.0, 13.6, soft(span(p, 0.35, 0.85))) }) },
    { from: 52, to: 54, cam: (p) => ({ pos: facing(0.37, 0.99, lerp(2.95, 2.8, p), lerp(7, 4, p), 1), look: S(0.37, 0.99), fov: 28, ap: 0.6 }) },
    { from: 54, to: 56, cam: (p) => ({ pos: facing(0.44, 0.2, lerp(2.5, 2.35, p), lerp(-9, -6, p), 1), look: S(0.44, 0.2), fov: 28, ap: 0.6 }) },
    { from: 56, to: 60, cam: (p) => { const v = lerp(0.24, 0.43, soft(span(p, 0.2, 0.6))); return { pos: facing(0.46, v, lerp(2.5, 2.3, p), lerp(10, 6, p), 2), look: S(0.46, v), fov: 28, ap: 0.5 }; } },
    { from: 60, to: 64, cam: (p) => { const a = rad(lerp(6, 24, p)); return { pos: V3(Math.sin(a) * 5.6, lerp(1.55, 1.8, p), Math.cos(a) * 5.6 - 0.4), look: V3(0, 1.2, -0.6), fov: 30, ap: 0.7 }; } },
    { from: 64, to: 70.5, cam: (p) => { const a = rad(lerp(24, 46, out(p))); return { pos: V3(Math.sin(a) * lerp(5.6, 9.5, out(p)), lerp(1.8, 3.1, p), Math.cos(a) * lerp(5.6, 9.5, out(p)) - 0.4), look: V3(0, 1.2, -0.6), fov: 30, ap: 0.7, focus: lerp(6.0, 2.6, soft(span(p, 0.1, 0.5))) }; } },
  ];
  // The feature words: from which beat to which, the word, its line.
  const WORDS = window.WORDS || [
    [20, 27.7, "Code.", "Every coding agent you already have,<br>in pairs and in teams."],
    [28, 35.7, "Design.", "A canvas your agents draw on."],
    [36, 43.7, "Secure.", "They hunt the bugs.<br>A second model double-checks."],
    [48, 59.7, "Anywhere.", "Your Grok Bot's own computer does the work.<br>You watch and answer from your Mac."],
  ];
  const el = (id) => document.getElementById(id);
  const tags = {};
  const tag = (id, html, cls = "") => { const d = document.createElement("div"); d.className = "tag " + cls; d.innerHTML = html; el("tags").appendChild(d); tags[id] = d; return d; };
  tag("mac", "<i></i>this Mac"); tag("bot", "<i></i>Grok Bot's computer<br><b id='botstate'>asleep</b>");
  function pin(d, world, dx, dy, a) {
    const p = world.clone().project(camera);
    if (a <= 0.001 || p.z > 1 || p.z < -1) { d.style.opacity = 0; return; }
    d.style.opacity = a; d.style.transform = `translate(${Math.round((p.x * 0.5 + 0.5) * Wd + dx)}px, ${Math.round((-p.y * 0.5 + 0.5) * Hd + dy)}px)`;
  }

  // ---- one frame --------------------------------------------------------------------------------------------
  async function draw(t) {
    const bt = t / BEAT;
    song(t); spec.time.value = t;
    const lidP = ease(span(bt, 3.4, 6.8)); setLid(lerp(0.6, 108, lidP));
    const lit = await screenAt(bt);
    const on = bt >= 16 ? 1 : 0, flash = bt >= 16 ? Math.exp(-(bt - 16) * 1.5) : 0;
    scrMat.color.setScalar(bt < 16 ? 0.8 : 0.9 + flash * 0.5);
    mac.glow.intensity = (lit * 2.4 + on * 1.4 + flash * 5) * lidP;
    mac.legMat.color.setScalar(lidP * (0.5 + on * 0.55 + flash * 0.4)); mac.well.material.emissiveIntensity = lidP * (0.05 + on * 0.05);
    top.intensity = lerp(0, 95, soft(span(bt, 0, 1.6))) * (1 - 0.5 * on);
    rim.intensity = 0.7 * soft(span(bt, 0, 3));
    floor.uni.gain.value = soft(span(bt, 0, 3)) * (0.6 + 0.4 * on) * (1 - 0.6 * span(bt, 64.5, 68)); floor.uni.lift.value = 0.35 + 0.65 * on;
    dust.uni.gain.value = 0.5 * soft(span(bt, 0, 4));
    // The bot's computer sleeps until the lens turns to it.
    const wake = soft(span(bt, 45.6, 47.2)), there = span(bt, 44, 45) * (1 - span(bt, 66, 69));
    cube.g.visible = there > 0; cube.g.rotation.set(0.3, t * 0.25, 0.12); cube.g.position.y = CUBE.y + 0.08 * Math.sin(t * 1.1);
    cube.uni.gain.value = there * (0.16 + 0.9 * wake + 0.35 * spec.kick.value * wake); cubeLight.intensity = there * wake * 9;
    link.g.visible = wake > 0; link.uni.gain.value = wake * (1 - span(bt, 66, 69));
    el("botstate").textContent = wake > 0.5 ? "awake · 1 session" : "asleep"; tags.bot.className = "tag" + (wake > 0.5 ? "" : " sleep");
    // The lens.
    const sh = SHOTS.find((s) => bt >= s.from && bt < s.to) ?? SHOTS[SHOTS.length - 1], c = sh.cam(span(bt, sh.from, sh.to), bt);
    // A hand's worth of drift, so no shot is dead still.
    const dr = V3(Math.sin(t * 0.63) + 0.5 * Math.sin(t * 1.41 + 1), Math.sin(t * 0.52 + 2) + 0.5 * Math.sin(t * 1.17), Math.sin(t * 0.47 + 4)).multiplyScalar(0.012);
    camera.position.copy(c.pos).add(dr); camera.fov = c.fov; camera.updateProjectionMatrix(); camera.lookAt(c.look); camera.updateMatrixWorld(true);
    const endP = span(bt, 64.2, 66.2);
    dof.uniforms.focus.value = c.focus ?? camera.position.distanceTo(c.look); dof.uniforms.aperture.value = c.ap * (1 + 1.2 * endP);
    bloom.strength = 0.42 + flash * 0.8;
    grade.uniforms.exposure.value = (1 + flash * 0.35) * (1 - 0.72 * soft(endP)); grade.uniforms.seed.value = (t * 60) % 977;
    grade.uniforms.fade.value = soft(span(bt, 0, 0.9)) * (1 - soft(span(bt, 68.2, 70)));
    // Words.
    const wd = WORDS.find((w) => bt >= w[0] - 0.02 && bt < w[1] + 0.6);
    if (wd) {
      const a = out(span(bt, wd[0], wd[0] + 0.7)) * (1 - span(bt, wd[1], wd[1] + 0.5)), a2 = out(span(bt, wd[0] + 0.45, wd[0] + 1.3)) * (1 - span(bt, wd[1], wd[1] + 0.5));
      if (el("w").dataset.k !== wd[2]) { el("w").dataset.k = wd[2]; el("w").textContent = wd[2]; el("l").innerHTML = wd[3]; }
      el("w").style.cssText = `opacity:${a};filter:blur(${(1 - a) * 14}px);transform:translateY(${(1 - a) * 18}px)`;
      el("l").style.cssText = `opacity:${a2};filter:blur(${(1 - a2) * 10}px);transform:translateY(${(1 - a2) * 14}px)`;
      el("shade").style.opacity = a * (bt >= 48 && bt < 52 ? 0.35 : 1);
    } else { el("w").style.opacity = 0; el("l").style.opacity = 0; el("shade").style.opacity = 0; }
    const hook = window.HOOK || [[2.2, 7.5, "You already have the agents."], [8.3, 14.6, "Give them somewhere to work."], [16.3, 19.7, "This is Liner Code."]];
    const hk = hook.find((h) => bt >= h[0] && bt < h[1] + 0.5);
    if (hk) { const a = out(span(bt, hk[0], hk[0] + 0.9)) * (1 - span(bt, hk[1], hk[1] + 0.45)); el("hook").textContent = hk[2]; el("hook").style.cssText = `opacity:${a};filter:blur(${(1 - a) * 12}px)` + (hk[0] > 16 ? ";font-size:76px;font-weight:620;letter-spacing:-0.04em;bottom:64px" : ""); } else el("hook").style.opacity = 0;
    pin(tags.bot, V3(CUBE.x, CUBE.y + 1.35, CUBE.z), 26, -30, there * span(bt, 44.6, 45.6) * (bt < 52 || bt >= 60 ? 1 : 0) * (1 - span(bt, 63.6, 64)));
    pin(tags.mac, V3(-0.2, 2.5, -1.5), -40, -40, span(bt, 46.4, 47.2) * (bt < 52 ? 1 : 0));
    const e1 = out(span(bt, 65, 66.6));
    el("end").style.opacity = e1 * (1 - soft(span(bt, 69, 70))); el("end").style.filter = `blur(${(1 - e1) * 16}px)`;
    // The picture.
    renderer.setRenderTarget(rtScene); renderer.render(scene, camera);
    pass(dof, rtA);
    bloom.render(renderer, null, rtA, 0, false);
    pass(grade, null);
  }

  // ---- playing and filming ----------------------------------------------------------------------------------
  let busy = Promise.resolve();
  window.seek = (t) => (busy = busy.then(() => draw(clamp(t, 0, DURATION))));
  const q = new URLSearchParams(location.search), capture = q.has("capture");
  window.ready = document.fonts.ready.then(() => Promise.all([document.fonts.load("600 100px Inter"), document.fonts.load("400 20px 'Geist Mono'")])).then(() => window.seek(q.has("b") ? +q.get("b") * BEAT : +(q.get("t") ?? 0)));
  if (!capture) {
    const fit = () => { const k = Math.min(innerWidth / Wd, innerHeight / Hd); el("stage").style.transform = `translate(${(innerWidth - Wd * k) / 2}px, ${(innerHeight - Hd * k) / 2}px) scale(${k})`; };
    fit(); addEventListener("resize", fit);
    // Click to play it against the song.
    let audio = null, playing = false;
    addEventListener("click", () => {
      if (!audio) { audio = new Audio("song.m4a"); }
      if (playing) { audio.pause(); playing = false; return; }
      audio.play(); playing = true;
      const tick = () => { if (!playing) return; window.seek(audio.currentTime).then(() => requestAnimationFrame(tick)); };
      tick();
    });
  }
})();
