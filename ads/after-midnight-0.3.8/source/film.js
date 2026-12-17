// The film's engine: the app's filmed window laid flat in the dark as a sheet of light, seen low and close through a
// lens with a shallow focus. Parts of the window (the sidebar, the chat, a panel, a pop-up) are cut from the same
// frame and lifted off the sheet, so they part in depth as the lens drifts. Everything is a function of the time,
// so seek(t) can draw any frame on its own. The shots themselves are in cut.js; the plates are in frames/ (rig/).
//
// Lengths are the app's own points: the window is 1280 by 800 of them, x to the right, y down, and z up off the sheet.
(() => {
  const T = THREE;
  const q = new URLSearchParams(location.search);
  const Wd = 1920, Hd = 1080, SS = +(q.get("ss") ?? 1.5), TAPS = +(q.get("taps") ?? 128);
  const RW = Math.round(Wd * SS), RH = Math.round(Hd * SS);
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  const lerp = (a, b, p) => a + (b - a) * p;
  const span = (x, a, b) => clamp((x - a) / (b - a));
  const ease = (p) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);
  const out = (p) => 1 - Math.pow(1 - p, 3);
  const soft = (p) => p * p * (3 - 2 * p);
  const rad = (d) => (d * Math.PI) / 180;
  
  window.U = { clamp, lerp, span, ease, out, soft };

  const canvas = document.getElementById("gl");
  const renderer = new T.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(1); renderer.setSize(Wd, Hd, false);
  renderer.outputColorSpace = T.LinearSRGBColorSpace; renderer.toneMapping = T.NoToneMapping; renderer.autoClear = true;
  const ANISO = renderer.capabilities.getMaxAnisotropy();
  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(30, Wd / Hd, 20, 9000);
  const rtScene = new T.WebGLRenderTarget(RW, RH, { type: T.HalfFloatType, samples: 4, depthTexture: new T.DepthTexture(RW, RH), minFilter: T.LinearMipmapLinearFilter, magFilter: T.LinearFilter, generateMipmaps: true });
  rtScene.depthTexture.minFilter = rtScene.depthTexture.magFilter = T.NearestFilter;
  const rtDof = new T.WebGLRenderTarget(RW, RH, { type: T.HalfFloatType, minFilter: T.LinearFilter, magFilter: T.LinearFilter });

  // ---- a piece of the window ---------------------------------------------------------------------------------
  const BLANK = new T.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); BLANK.needsUpdate = true;
  const sheetVert = `
    varying vec2 vUv; varying vec3 vWorld;
    void main() { vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
  const sdf = `
    float sdRound(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }`;
  const sheetFrag = `
    precision highp float;
    uniform sampler2D uMap, uPlate; uniform int uUse; uniform vec3 uColor;
    uniform vec4 uUV; uniform vec2 uSize; uniform float uRadius, uOpacity, uRim, uAmb, uGain, uBody;
    uniform vec3 uLight; uniform vec4 uHole[4]; uniform int uHoles; uniform vec3 uHoleFill; uniform int uHoleMode; uniform vec2 uWin; uniform vec4 uRect;
    varying vec2 vUv; varying vec3 vWorld;
    ${sdf}
    void main() {
      vec2 p = (vUv - 0.5) * uSize;
      float d = sdRound(p, uSize * 0.5, uRadius);
      float aa = max(fwidth(d), 1e-4);
      float alpha = 1.0 - smoothstep(-aa, aa, d);
      if (alpha * uOpacity < 0.003) discard;
      vec3 col = uColor;
      if (uUse > 0) {
        vec2 uv = vec2(mix(uUV.x, uUV.z, vUv.x), mix(uUV.y, uUV.w, vUv.y));
        // The point of the window this is, to know whether a lifted piece stood here: there the sheet shows the plate.
        vec2 at = vec2(uRect.x + vUv.x * uRect.z, uRect.y + (1.0 - vUv.y) * uRect.w);
        float hole = 0.0;
        for (int i = 0; i < 4; i++) { if (i >= uHoles) break; vec4 h = uHole[i]; if (at.x > h.x && at.x < h.x + h.z && at.y > h.y && at.y < h.y + h.w) hole = 1.0; }
        // Where a piece was lifted off, the sheet shows what was there before it came (the plate), or the sheet's own colour.
        col = uUse == 2 ? texture2D(uPlate, uv).rgb : hole > 0.5 ? (uHoleMode == 1 ? uHoleFill : texture2D(uPlate, uv).rgb) : texture2D(uMap, uv).rgb;
      }
      float ld = distance(vWorld.xy, uLight.xy);
      float lit = uAmb + (1.0 - uAmb) * exp(-(ld * ld) / (uLight.z * uLight.z));
      // A sheet is a slab with a little light of its own, so it reads against the dark even where the app is black.
      col = (col + uBody) * lit * uGain;
      // The edge of a lifted piece catches the light, most along its far side.
      float rw = max(0.9, 1.3 * aa);
      float rim = smoothstep(-rw, -rw * 0.2, d) * uRim * (0.25 + 0.75 * lit);
      col += rim * mix(0.3, 1.0, clamp(p.y / uSize.y + 0.5, 0.0, 1.0));
      gl_FragColor = vec4(col, alpha * uOpacity);
    }`;
  const shadeFrag = `
    precision highp float;
    uniform vec2 uSize, uInner; uniform float uRadius, uBlur, uOpacity;
    varying vec2 vUv;
    ${sdf}
    void main() {
      vec2 p = (vUv - 0.5) * uSize;
      float d = sdRound(p, uInner * 0.5, uRadius);
      float a = 1.0 - smoothstep(-uBlur, uBlur, d);
      gl_FragColor = vec4(0.0, 0.0, 0.0, a * a * uOpacity);
    }`;
  const geo = new T.PlaneGeometry(1, 1);
  const pool = [], shades = [];
  const piece = (i) => pool[i] ??= (() => {
    const m = new T.Mesh(geo, new T.ShaderMaterial({ vertexShader: sheetVert, fragmentShader: sheetFrag, transparent: true, depthTest: true, depthFunc: T.AlwaysDepth, depthWrite: true,
      uniforms: { uMap: { value: BLANK }, uPlate: { value: BLANK }, uUse: { value: 1 }, uColor: { value: new T.Color() }, uUV: { value: new T.Vector4() }, uSize: { value: new T.Vector2() }, uRadius: { value: 0 }, uOpacity: { value: 1 }, uRim: { value: 0 }, uAmb: { value: 0.1 }, uGain: { value: 1 }, uBody: { value: 0 },
        uLight: { value: new T.Vector3() }, uHole: { value: [0, 1, 2, 3].map(() => new T.Vector4()) }, uHoles: { value: 0 }, uHoleFill: { value: new T.Color() }, uHoleMode: { value: 0 }, uWin: { value: new T.Vector2() }, uRect: { value: new T.Vector4() } } }));
    m.frustumCulled = false; scene.add(m); return m;
  })();
  const shade = (i) => shades[i] ??= (() => {
    const m = new T.Mesh(geo, new T.ShaderMaterial({ vertexShader: sheetVert, fragmentShader: shadeFrag, transparent: true, depthTest: false, depthWrite: false,
      uniforms: { uSize: { value: new T.Vector2() }, uInner: { value: new T.Vector2() }, uRadius: { value: 0 }, uBlur: { value: 10 }, uOpacity: { value: 0.5 } } }));
    m.frustumCulled = false; scene.add(m); return m;
  })();

  // ---- the lens -----------------------------------------------------------------------------------------------
  const quad = new T.Mesh(new T.PlaneGeometry(2, 2), null); quad.frustumCulled = false;
  const post = new T.Scene(); post.add(quad); const ortho = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const postVert = `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
  const dofMat = new T.ShaderMaterial({ vertexShader: postVert, depthTest: false, depthWrite: false,
    uniforms: { tColor: { value: rtScene.texture }, tDepth: { value: rtScene.depthTexture }, uPx: { value: new T.Vector2(1 / RW, 1 / RH) }, uNear: { value: 1 }, uFar: { value: 2 }, uFocus: { value: 1 }, uAp: { value: 0 }, uMaxC: { value: 40 * SS } },
    fragmentShader: `
      precision highp float;
      uniform sampler2D tColor, tDepth; uniform vec2 uPx; uniform float uNear, uFar, uFocus, uAp, uMaxC;
      varying vec2 vUv;
      // The blur's width in pixels for what stands at this depth; -1 where there is nothing but the dark.
      float coc(vec2 uv) {
        float d = texture2D(tDepth, uv).x;
        if (d >= 0.999999) return -1.0;
        float z = (uNear * uFar) / (uFar - (uFar - uNear) * d);
        return min(uMaxC, uAp * abs(z - uFocus) / z);
      }
      void main() {
        float c = coc(vUv);
        float R = c < 0.0 ? uMaxC : max(0.,c-.8);
        vec3 mid = texture2D(tColor, vUv).rgb;
        if (R < 0.5 || uAp <= 0.0) { gl_FragColor = vec4(mid, 1.0); return; }
        float lod = max(0.0, log2(R * ${(Math.sqrt(Math.PI / TAPS) * 1.15).toFixed(4)}));
        vec3 sum = vec3(0.0); float wsum = 0.0;
        for (int i = 0; i < ${TAPS}; i++) {
          float f = (float(i) + 0.5) / ${TAPS}.0;
          float r = sqrt(f) * R, a = float(i) * 2.39996323;
          vec2 uv = vUv + vec2(cos(a), sin(a)) * r * uPx;
          float cs = coc(uv);
          // A neighbour reaches this pixel only if its own blur is that wide; the dark behind reaches wherever this pixel's blur does.
          float w = cs < 0.0 ? (c < 0.0 ? 1.0 : 1.0) : smoothstep(r - 1.5, r + 0.5, cs + 0.75);
          sum += texture2DLodEXT(tColor, uv, lod).rgb * w; wsum += w;
        }
        gl_FragColor = vec4(wsum > 0.0 ? sum / wsum : mid, 1.0);
      }`.replace("texture2DLodEXT", "textureLod") });
  const endMat = new T.ShaderMaterial({ vertexShader: postVert, depthTest: false, depthWrite: false,
    uniforms: { tColor: { value: rtDof.texture }, uFade: { value: 1 }, uVig: { value: 0.5 }, uSeed: { value: 0 }, uExp: { value: 1 } },
    fragmentShader: `
      precision highp float;
      uniform sampler2D tColor; uniform float uFade, uVig, uSeed, uExp;
      varying vec2 vUv;
      float hash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
      void main() {
        vec3 c = texture2D(tColor, vUv).rgb * uExp;
        vec2 v = (vUv - 0.5) * vec2(1.0, 0.72);
        c *= mix(1.0, smoothstep(0.78, 0.18, length(v)), uVig);
        // Gentle cool lift in the blacks, a shoulder for bright glyphs, and a soft rolloff on highlights.
        c *= uFade;
        c *= mix(vec3(.85,.90,1.17), vec3(.98,.99,1.02), smoothstep(.005,.20,max(c.r,max(c.g,c.b))));
        c = c/(1.0+.32*c);

        c = mix(c * 12.92, 1.055 * pow(max(c, 0.0), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
        // A grain of one step keeps the dark's slow slopes from banding once the film is compressed.
        c += (hash(gl_FragCoord.xy + uSeed) - 0.5) * (1.05 / 255.0);
        gl_FragColor = vec4(c, 1.0);
      }` });
  // ---- the footage --------------------------------------------------------------------------------------------
  const cache = new Map(); // url -> { tex, used }
  let tick = 0;
  const KEEP = 4;
  function load(url) {
    const hit = cache.get(url);
    if (hit) { hit.used = ++tick; return hit.ready; }
    const e = { used: ++tick, tex: null };
    e.ready = new Promise((res, rej) => {
      const img = new Image();
      img.onload = () => {
        const tex = new T.Texture(url.endsWith("intro") ? intro(img) : img); tex.colorSpace = T.SRGBColorSpace; tex.generateMipmaps = true; tex.minFilter = T.LinearMipmapLinearFilter; tex.magFilter = T.LinearFilter; tex.anisotropy = ANISO; tex.needsUpdate = true;
        e.tex = tex; res(tex);
      };
      img.onerror = () => rej(new Error("no picture at " + url));
      img.src = url.split("#")[0];
    });
    cache.set(url, e);
    if (cache.size > KEEP) { const old = [...cache.entries()].sort((a, b) => a[1].used - b[1].used)[0]; if (old[1].tex) old[1].tex.dispose(); cache.delete(old[0]); }
    return e.ready;
  }

  // A title sequence made of the ribbon mark and the project's own 4x icons.
  const intro=img=>{
    const c=document.createElement('canvas');c.width=5120;c.height=3200;
    const g=c.getContext('2d');g.scale(4,4);g.fillStyle='#09090b';g.fillRect(0,0,1280,800);
    g.fillStyle='#1e1e22';g.beginPath();g.roundRect(9,10,30,30,8);g.fill();
    g.save(); g.translate(24,25);g.scale(.49,.49);g.transform(1,0,-.404,1,0,0);g.translate(-32,-32);
    g.fillStyle='white';g.fill(new Path2D(document.querySelector('#mark path').getAttribute('d')));
    g.fillStyle='#949aa9';g.beginPath();g.roundRect(30.5,12,10.5,40,2.6);g.fill();g.restore();
    const icons=[[23,70],[23,100],[23,130],[178,768],[122,30],[234,768]];
    for(const [i,[x,y]] of icons.entries())g.drawImage(img,(x-12)*4,(y-12)*4,96,96,10,50+i*33,28,28);
    return c;
  }
  // ---- one frame ----------------------------------------------------------------------------------------------
  const v3 = new T.Vector3();
  const FILM = window.FILM;
  window.DURATION = FILM.duration;
  const endEl = document.getElementById("end");
  async function seek(t) {
    t = clamp(t, 0, FILM.duration);
    const shot = FILM.shots.find((s) => t >= s.at && t < s.at + s.dur - 0.000001) ?? null;
    if (endEl) FILM.end(t, endEl);
    if (!shot) { renderer.setRenderTarget(null); renderer.setClearColor(0x000000, 1); renderer.clear(); return; }
    const s=t-shot.at, VW=1280, VH=800;
    const d=shot.draw(s,s/shot.dur), cam=d.cam;
    const maps={};
    await Promise.all([...new Set(d.layers.map(l=>l.src||d.src))].filter(Boolean).map(async name=>{
      maps[name]=await load('frames/'+name+'.png'+(d.intro?'#intro':''))
    }));
    const cur=maps[d.src], plate=BLANK;
    // The pieces, drawn from the sheet up.
    const list = d.layers.filter((l) => (l.op ?? 1) > 0.003).map((l, i) => ({ ...l, i })).sort((a, b) => (a.z ?? 0) - (b.z ?? 0) || a.i - b.i);
    let n = 0, ns = 0, order = 0;
    for (const m of pool) m.visible = false; for (const m of shades) m.visible = false;
    const light = cam.light ?? cam.focus;
    for (const l of list) {
      const [x, y, w, h] = l.rect, z = l.z ?? 0, dx = l.dx ?? 0, dy = l.dy ?? 0, sc = l.scale ?? 1;
      const cx = x + w / 2 + dx - VW / 2, cy = VH / 2 - (y + h / 2 + dy);
      if (l.shadow && z > 0.01) {
        const sh = shade(ns++), blur = l.blur ?? 10 + z * 0.9, pad = blur * 2.2, on = l.over ?? 0;
        sh.visible = true; sh.renderOrder = order++;
        sh.position.set(cx + (l.sx ?? z * 0.18), cy - (l.sy ?? z * 0.5), on + 0.02); sh.scale.set(w * sc + pad * 2, h * sc + pad * 2, 1);
        const u = sh.material.uniforms; u.uSize.value.set(w * sc + pad * 2, h * sc + pad * 2); u.uInner.value.set(w * sc, h * sc); u.uRadius.value = (l.r ?? 0) + blur * 0.3; u.uBlur.value = blur; u.uOpacity.value = l.shadow * (l.op ?? 1);
      }
      const m = piece(n++); m.visible = true; m.renderOrder = order++;
      m.position.set(cx, cy, z); m.scale.set(w * sc, h * sc, 1);
      const u = m.material.uniforms;
      u.uMap.value = maps[l.src] ?? cur ?? BLANK; u.uPlate.value = plate; u.uUse.value = l.color != null ? 0 : l.src === "plate" ? 2 : 1;
      if (l.color != null) u.uColor.value.set(l.color);
      const sx = l.from ? l.from : l.rect; // a piece can show another part of the window than where it stands
      u.uUV.value.set(sx[0] / VW, 1 - (sx[1] + sx[3]) / VH, (sx[0] + sx[2]) / VW, 1 - sx[1] / VH);
      u.uRect.value.set(sx[0], sx[1], sx[2], sx[3]);
      u.uSize.value.set(w, h); u.uRadius.value = l.r ?? 0; u.uOpacity.value = l.op ?? 1; u.uRim.value = l.rim ?? 0; u.uAmb.value = l.amb ?? cam.amb ?? 0.06; u.uGain.value = (l.gain ?? 1) * (cam.gain ?? 1); u.uBody.value = l.body ?? cam.body ?? 0.0035;
      u.uLight.value.set(light[0] - VW / 2, VH / 2 - light[1], cam.lr ?? 520);
      u.uHoleMode.value = l.fill != null ? 1 : 0; if (l.fill != null) u.uHoleFill.value.set(l.fill);
      const holes = l.holes ?? []; u.uHoles.value = Math.min(4, holes.length); holes.slice(0, 4).forEach((r, j) => u.uHole.value[j].set(r[0], r[1], r[2], r[3]));
    }
    // The lens: it looks at a point of the sheet from low on the near side, turned a little about the sheet's own axis.
    const tilt = rad(cam.tilt), spin = rad(cam.spin ?? 0);
    const ax = cam.at[0] - VW / 2, ay = VH / 2 - cam.at[1], az = cam.at[2] ?? 0;
    const dir = v3.set(0, -Math.sin(tilt), Math.cos(tilt)).applyAxisAngle(new T.Vector3(0, 0, 1), spin);
    camera.position.set(ax + dir.x * cam.dist, ay + dir.y * cam.dist, az + dir.z * cam.dist);
    camera.up.set(0, 1, 0).applyAxisAngle(new T.Vector3(0, 0, 1), spin + rad(cam.roll ?? 0));
    camera.fov = cam.fov ?? 26; camera.near = Math.max(10, cam.dist * 0.05); camera.far = cam.dist * 6 + 4000; camera.updateProjectionMatrix();
    camera.lookAt(ax, ay, az); camera.updateMatrixWorld();
    const f = v3.set(cam.focus[0] - VW / 2, VH / 2 - cam.focus[1], cam.focus[2] ?? 0).applyMatrix4(camera.matrixWorldInverse);
    renderer.setRenderTarget(rtScene); renderer.setClearColor(0x000000, 1); renderer.clear(); renderer.render(scene, camera);
    dofMat.uniforms.uNear.value = camera.near; dofMat.uniforms.uFar.value = camera.far; dofMat.uniforms.uFocus.value = -f.z; dofMat.uniforms.uAp.value = (cam.ap ?? 0) * SS;
    quad.material = dofMat; renderer.setRenderTarget(rtDof); renderer.render(post, ortho);
    endMat.uniforms.uFade.value = shot.fade ? shot.fade(s) : 1; endMat.uniforms.uVig.value = cam.vig ?? 0.55; endMat.uniforms.uSeed.value = Math.floor(t * 60) * 7.13; endMat.uniforms.uExp.value = cam.exp ?? 1;
    quad.material = endMat; renderer.setRenderTarget(null); renderer.render(post, ortho);
  }
  window.seek = seek;
  window.ready = (async () => { await document.fonts.ready; await seek(0); })();

  // Opened by hand (no ?capture): it plays with the sound, and the arrow keys step through it.
  if (!q.has("capture")) {
    const audio = new Audio("song.wav"); let on = false, t0 = 0, busy = false;
    const at = q.get("t"); if (at) window.ready.then(() => seek(+at));
    const loop = async () => { if (!on) return; if (!busy) { busy = true; await seek(audio.currentTime || (performance.now() - t0) / 1000); busy = false; } requestAnimationFrame(loop); };
    addEventListener("keydown", (e) => {
      if (e.key === " ") { on = !on; if (on) { t0 = performance.now() - audio.currentTime * 1000; audio.play().catch(() => {}); loop(); } else audio.pause(); }
      if (e.key === "ArrowRight" || e.key === "ArrowLeft") { audio.currentTime = clamp(audio.currentTime + (e.key === "ArrowRight" ? 1 : -1), 0, FILM.duration); seek(audio.currentTime); }
    });
  }
})();
