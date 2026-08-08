import * as THREE from "three";

gsap.registerPlugin(ScrollTrigger);

const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

/* ---------------------------------------------------------------- lenis */
// Lenis owns the scroll; GSAP's ticker drives it so ScrollTrigger and the
// smooth scroll never disagree about scroll position.
const lenis = new Lenis({ autoRaf: false });
lenis.on("scroll", ScrollTrigger.update);
gsap.ticker.add((t) => lenis.raf(t * 1000));
gsap.ticker.lagSmoothing(0);

/* ------------------------------------------------------ section index */
const sectionLinks = [...document.querySelectorAll(".site-nav a[href^='#']")];
const sectionTargets = sectionLinks
  .map((link) => ({
    link,
    target: document.querySelector(link.getAttribute("href")),
  }))
  .filter(({ target }) => target);

function setCurrentSection(scrollPosition = scrollY) {
  const threshold = scrollPosition + innerHeight * 0.38;
  let current = null;
  for (const entry of sectionTargets) {
    if (entry.target.offsetTop <= threshold) current = entry;
  }
  for (const entry of sectionTargets) {
    if (entry === current) {
      entry.link.setAttribute("aria-current", "location");
    } else {
      entry.link.removeAttribute("aria-current");
    }
  }
}

for (const { link, target } of sectionTargets) {
  link.addEventListener("click", (event) => {
    event.preventDefault();
    lenis.scrollTo(target, {
      duration: reduced ? 0 : 1.1,
      onComplete: () => history.replaceState(null, "", link.hash),
    });
  });
}

document.querySelector(".site-mark").addEventListener("click", (event) => {
  event.preventDefault();
  lenis.scrollTo(0, {
    duration: reduced ? 0 : 1.1,
    onComplete: () => history.replaceState(null, "", "#top"),
  });
});

addEventListener("resize", () => setCurrentSection());
setCurrentSection();

/* ----------------------------------------------------------- glyph atlas
   One offscreen 2D canvas holding the character ramp, darkest to densest.
   The shader picks a column by luminance, so ramp ORDER is the whole
   brightness mapping — reorder it and the image inverts or bands. */
const RAMP = " .':~+=o*%#@";
const CELL_PX = 64;

function buildAtlas() {
  const c = document.createElement("canvas");
  c.width = CELL_PX * RAMP.length;
  c.height = CELL_PX;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.fillStyle = "#fff";
  ctx.font = `500 ${CELL_PX * 0.78}px "IBM Plex Mono", monospace`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (let i = 0; i < RAMP.length; i++) {
    ctx.fillText(RAMP[i], i * CELL_PX + CELL_PX / 2, CELL_PX * 0.54);
  }
  const tex = new THREE.CanvasTexture(c);
  // glyphs are drawn at 64px but sampled down to ~9px cells — without
  // mipmaps that 7x undersample aliases dense glyphs into grey smudges
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  return tex;
}

/* ------------------------------------------------------------ 3d source */
const canvas = document.getElementById("gl");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false });
renderer.setPixelRatio(1); // ascii quantizes anyway; native DPR is wasted work

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x000000);
// depth fog separates the near knot from the far terrain: the knot sits
// inside the fog-free zone, the hills dim with distance. during the flyover
// the roles flip on their own — close hills bright, horizon fading out.
scene.fog = new THREE.Fog(0x000000, 12, 55);
const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 250);

// subtle cyan/magenta duotone: whisper-cyan key, magenta rim. faces pick up
// a hue by orientation; the key stays near-white so the field reads
// monochrome until surfaces turn. text/UI stay monochrome.
const keyLight = new THREE.DirectionalLight(0xcfeaee, 3.2);
keyLight.position.set(4, 6, 5);
scene.add(keyLight);
const rimLight = new THREE.DirectionalLight(0xf06ad0, 1.55);
rimLight.position.set(-6, 2, -4);
scene.add(rimLight);
scene.add(new THREE.AmbientLight(0xffffff, 0.12));

const white = new THREE.MeshStandardMaterial({
  color: 0xdddddd,
  roughness: 0.55,
  flatShading: true,
});

const knot = new THREE.Mesh(new THREE.TorusKnotGeometry(1.7, 0.52, 200, 24), white);
knot.position.set(0, 0.4, 0);
scene.add(knot);

/* ---------------------------------------------------------------- terrain
   centered, wide enough that the side edges sit past the fog's reach, and
   extended toward the camera (z up to +25) so the NEAR edge stays behind
   every camera position — the mouse parallax pan can't reveal a boundary */
const terrainGeo = new THREE.PlaneGeometry(140, 97, 170, 115);
terrainGeo.rotateX(-Math.PI / 2);
const terrain = new THREE.Mesh(terrainGeo, white);
terrain.position.set(0, -14, -23.5);
terrain.frustumCulled = false;
scene.add(terrain);

const basePos = terrainGeo.attributes.position.array.slice();

// layered sines stand in for noise: cheap, deterministic, and each octave
// is half the size of the last so it reads as hills instead of ripples
function hillHeight(x, z, t) {
  return (
    Math.sin(x * 0.14 + t * 0.35) * 2.6 +
    Math.sin(z * 0.19 - t * 0.22) * 2.1 +
    Math.sin((x + z) * 0.31 + t * 0.5) * 1.0 +
    Math.sin(x * 0.53 - z * 0.47) * 0.45
  );
}

function updateTerrain(t) {
  const pos = terrainGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = basePos[i * 3];
    const z = basePos[i * 3 + 2];
    pos.array[i * 3 + 1] = basePos[i * 3 + 1] + hillHeight(x, z, t);
  }
  pos.needsUpdate = true;
  // no computeVertexNormals: flatShading derives normals in-shader from
  // screen-space derivatives, so recomputing the attribute is wasted work
}

/* ------------------------------------------------------- netrecon cluster
   A little network segment off to the east of the knot: white hub, grey
   hosts on a golden-angle spiral with galaxy-style thickness, one magenta
   finding. view.scanP (scrubbed across the netrecon panel) drives the
   phases: discovery ring sweeps → hosts pop as it passes → probes walk the
   edges → the finding pulses with a radar ping. */
const NET_C = new THREE.Vector3(26, 1, -6);
const net = new THREE.Group();
net.position.copy(NET_C);
scene.add(net);

const hub = new THREE.Mesh(
  new THREE.IcosahedronGeometry(0.42, 1),
  new THREE.MeshStandardMaterial({
    color: 0x16181a, emissive: 0xeef1f2, emissiveIntensity: 0.9, flatShading: true,
  })
);
net.add(hub);

const ringMat = new THREE.MeshBasicMaterial({
  color: 0xcfeaee, transparent: true, opacity: 0, side: THREE.DoubleSide, fog: false,
});
const ring = new THREE.Mesh(new THREE.TorusGeometry(1, 0.025, 6, 64), ringMat);
ring.rotation.x = Math.PI / 2;
ring.scale.setScalar(0.001);
net.add(ring);

const VULN = 13; // this host is the "finding"
const HOST_N = 18;
const hosts = [];
const edges = [];
for (let i = 0; i < HOST_N; i++) {
  // golden-angle spiral over three shells; vertical spread tapers with
  // radius so the disc silhouette holds — thick core, flat rim
  const shell = i % 3;
  const r = 1.9 + shell * 1.15 + Math.sin(i * 1.7) * 0.22;
  const a = i * 2.39996;
  const p = new THREE.Vector3(
    Math.cos(a) * r,
    Math.sin(i * 2.1) * (2.2 - r * 0.28),
    Math.sin(a) * r * 0.85
  );

  const mat = new THREE.MeshStandardMaterial({
    color: 0x141618,
    emissive: i === VULN ? 0xf06ad0 : 0xd6dade, // finding = magenta accent
    emissiveIntensity: 0,
    flatShading: true,
  });
  const host = new THREE.Mesh(new THREE.IcosahedronGeometry(0.17, 1), mat);
  host.position.copy(p);
  host.scale.setScalar(0.001);
  host.userData.dist = p.length();
  net.add(host);
  hosts.push(host);

  // edge = thin cylinder from hub toward the host, grown by scaleY
  const len = p.length();
  const dir = p.clone().normalize();
  const edge = new THREE.Mesh(
    new THREE.CylinderGeometry(0.028, 0.028, 1, 5),
    new THREE.MeshStandardMaterial({
      color: 0x101214, emissive: 0xaeb6bc, emissiveIntensity: 0.15, flatShading: true,
    })
  );
  edge.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
  edge.userData.dir = dir;
  edge.userData.len = len;
  edge.scale.y = 0.001;
  net.add(edge);
  edges.push(edge);
}

// radar-ping halo that blooms around the finding once it's flagged
const haloMat = new THREE.MeshBasicMaterial({
  color: 0xf06ad0, transparent: true, opacity: 0, side: THREE.DoubleSide, fog: false,
});
const halo = new THREE.Mesh(new THREE.TorusGeometry(1, 0.02, 6, 40), haloMat);
halo.rotation.x = Math.PI / 2;
halo.position.copy(hosts[VULN].position);
halo.scale.setScalar(0.001);
net.add(halo);

function updateNet(p, t) {
  net.rotation.y = t * 0.04; // slow orbital drift keeps the system alive

  // discovery ring: quick to appear, quiet while it travels, gone by mid-scan
  const ringR = THREE.MathUtils.smoothstep(Math.min(p / 0.32, 1), 0, 1) * 6;
  ring.scale.setScalar(Math.max(ringR, 0.001));
  const fadeIn = THREE.MathUtils.clamp(p * 10, 0, 1);
  const fadeOut = 1 - THREE.MathUtils.smoothstep(p, 0.2, 0.34);
  ringMat.opacity = 0.45 * fadeIn * fadeOut;

  for (let i = 0; i < hosts.length; i++) {
    const host = hosts[i];
    // pop in as the ring crosses this host's radius, with a soft overshoot
    const pop = THREE.MathUtils.smoothstep(ringR - host.userData.dist, 0, 0.9);
    const overshoot = 1 + Math.sin(pop * Math.PI) * 0.4;
    host.scale.setScalar(Math.max(pop * overshoot, 0.001));

    // a probe pulse walks the edges one by one through the middle of the scan
    const g = THREE.MathUtils.clamp(((p - 0.32) / 0.4) * hosts.length - i, 0, 1);
    const edge = edges[i];
    edge.scale.y = Math.max(g * edge.userData.len, 0.001);
    edge.position.copy(edge.userData.dir).multiplyScalar((g * edge.userData.len) / 2);

    // bloom while being probed, settle lit with a faint asynchronous breathe
    const flash = Math.pow(Math.max(0, 1 - Math.abs(g - 0.6) * 2.5), 2);
    edge.material.emissiveIntensity = 0.15 + g * 0.4 + flash * 1.1;
    let glow = pop * (0.3 + g * 0.5 + flash * 2.2);
    glow *= 1 + Math.sin(t * 2 + i * 1.9) * 0.08;
    if (i === VULN) {
      const v = THREE.MathUtils.clamp((p - 0.72) / 0.18, 0, 1);
      glow += v * (1.8 + Math.sin(t * 5) * 0.9);
    }
    host.material.emissiveIntensity = glow;
  }

  // radar ping expanding off the flagged finding
  const v = THREE.MathUtils.clamp((p - 0.72) / 0.18, 0, 1);
  const ping = (((t * 0.7) % 1) + 1) % 1;
  halo.scale.setScalar(Math.max(0.25 + ping * 1.3, 0.001));
  haloMat.opacity = v * (1 - ping) * 0.7;
}

/* ----------------------------------------------------------- homelab rack
   A monolith on the hills: dark frame, stacked server slots whose lights
   breathe asynchronously — one magenta, the rest bone-white. It rides the
   terrain waves at its anchor point like everything else in the valley. */
const RACK_X = -6;
const RACK_Z = -38;
const rack = new THREE.Group();
rack.rotation.y = 0.55; // quarter-turned toward the incoming camera
scene.add(rack);

rack.add(
  new THREE.Mesh(
    new THREE.BoxGeometry(3, 6, 2),
    new THREE.MeshStandardMaterial({ color: 0x585f66, roughness: 0.55, flatShading: true })
  )
);

const slotMats = [];
for (let i = 0; i < 7; i++) {
  const mat = new THREE.MeshStandardMaterial({
    color: 0x101214,
    emissive: i === 2 ? 0xf06ad0 : 0xd6dade,
    emissiveIntensity: 0.2,
    flatShading: true,
  });
  const slot = new THREE.Mesh(new THREE.BoxGeometry(2.55, 0.46, 1.9), mat);
  slot.position.set(0, -2.4 + i * 0.76, 0.14); // proud of the frame face
  rack.add(slot);
  slotMats.push(mat);
}

function updateRack(t) {
  // terrain-local z = world z + 23.5 (the plane's centre offset)
  const groundY = -14 + hillHeight(RACK_X, RACK_Z + 23.5, t);
  rack.position.set(RACK_X, groundY + 2.6, RACK_Z);
  for (let i = 0; i < slotMats.length; i++) {
    const tw = 0.5 + 0.5 * Math.sin(t * (1.1 + i * 0.41) + i * 2.3);
    slotMats[i].emissiveIntensity = 0.3 + tw * tw * 1.05;
  }
}

/* ------------------------------------------------------------------ stars
   A shell of twinkling points surrounding every camera position. Each star
   carries its own phase; the vertex shader breathes its size and the
   fragment shader its brightness, so the field sparkles asynchronously.
   sizeAttenuation is skipped on purpose — stars stay pixel-small and land
   on single ascii cells as faint glyphs. */
const STAR_N = 700;
const starPos = new Float32Array(STAR_N * 3);
const starPhase = new Float32Array(STAR_N);
const starSize = new Float32Array(STAR_N);
for (let i = 0; i < STAR_N; i++) {
  // uniform direction on a sphere, radius band that clears all camera moves
  const u = Math.random() * 2 - 1;
  const a = Math.random() * Math.PI * 2;
  const s = Math.sqrt(1 - u * u);
  const r = 40 + Math.random() * 60;
  starPos[i * 3] = s * Math.cos(a) * r;
  starPos[i * 3 + 1] = u * r - 2;
  starPos[i * 3 + 2] = s * Math.sin(a) * r - 10;
  starPhase[i] = Math.random() * Math.PI * 2;
  starSize[i] = 2 + Math.random() * 2.5;
}
const starGeo = new THREE.BufferGeometry();
starGeo.setAttribute("position", new THREE.BufferAttribute(starPos, 3));
starGeo.setAttribute("aPhase", new THREE.BufferAttribute(starPhase, 1));
starGeo.setAttribute("aSize", new THREE.BufferAttribute(starSize, 1));

const STAR_AVOID_MAX = 8;
const starAvoidRects = Array.from(
  { length: STAR_AVOID_MAX },
  () => new THREE.Vector4(-2, -2, -2, -2)
);
const starMat = new THREE.ShaderMaterial({
  uniforms: {
    uTime: { value: 0 },
    uAvoidRects: { value: starAvoidRects },
    uAvoidCount: { value: 0 },
  },
  vertexShader: /* glsl */ `
    attribute float aPhase;
    attribute float aSize;
    uniform float uTime;
    varying float vGlow;
    varying vec2 vScreenUv;
    void main() {
      vGlow = 0.5 + 0.5 * sin(uTime * 1.6 + aPhase);
      gl_PointSize = aSize * (0.7 + 0.5 * vGlow);
      vec4 clip = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      vScreenUv = clip.xy / clip.w * 0.5 + 0.5;
      gl_Position = clip;
    }
  `,
  fragmentShader: /* glsl */ `
    varying float vGlow;
    varying vec2 vScreenUv;
    uniform vec4 uAvoidRects[${STAR_AVOID_MAX}];
    uniform float uAvoidCount;
    void main() {
      for (int i = 0; i < ${STAR_AVOID_MAX}; i++) {
        if (float(i) >= uAvoidCount) continue;
        vec4 rect = uAvoidRects[i];
        if (
          vScreenUv.x >= rect.x && vScreenUv.x <= rect.z &&
          vScreenUv.y >= rect.y && vScreenUv.y <= rect.w
        ) discard;
      }
      gl_FragColor = vec4(vec3(mix(0.22, 0.95, vGlow)), 1.0);
    }
  `,
});
const stars = new THREE.Points(starGeo, starMat);
stars.frustumCulled = false;
scene.add(stars);

/* --------------------------------------------------------- shooting stars
   Three meteors on staggered timers. Each one is a thin quad whose vertex
   colors fade from a bright head to a dark tail; every cycle it respawns
   somewhere new on the sky shell (hash of the cycle index — deterministic,
   no state to manage) and streaks for about a second. */
const METEOR_N = 3;
const METEOR_DUR = 1.1;
const meteors = [];
{
  const geo = new THREE.PlaneGeometry(11, 0.14, 1, 1);
  // +x half of the quad is the head: bright; tail falls off to near-black
  geo.setAttribute(
    "color",
    new THREE.BufferAttribute(
      new Float32Array([0.05, 0.05, 0.05, 1, 1, 1, 0.05, 0.05, 0.05, 1, 1, 1]),
      3
    )
  );
  for (let i = 0; i < METEOR_N; i++) {
    const mat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
      fog: false, // meteors live at the sky shell — fog would erase them
    });
    const m = new THREE.Mesh(geo, mat);
    m.frustumCulled = false;
    scene.add(m);
    meteors.push(m);
  }
}

function hash01(n) {
  return (((Math.sin(n) * 43758.5453) % 1) + 1) % 1;
}

const _spawn = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _xAxis = new THREE.Vector3(1, 0, 0);

function updateMeteors(t) {
  for (let i = 0; i < METEOR_N; i++) {
    const m = meteors[i];
    const period = 9 + i * 3.7; // mutually offset so streaks feel random
    const local = (t + i * 5.3) % period;
    if (local > METEOR_DUR) {
      m.material.opacity = 0;
      continue;
    }
    const cyc = Math.floor((t + i * 5.3) / period);
    const h1 = hash01(cyc * 127.1 + i * 311.7);
    const h2 = hash01(cyc * 269.5 + i * 183.3);

    // spawn on a ring high in the star shell, travel mostly sideways-down
    const az = h1 * Math.PI * 2;
    _spawn.set(Math.cos(az) * 55, 12 + h2 * 24, Math.sin(az) * 55 - 10);
    _dir.set(Math.sin(az + 2.1), -0.3 - h2 * 0.35, Math.cos(az + 2.1)).normalize();

    const pr = local / METEOR_DUR;
    m.position.copy(_spawn).addScaledVector(_dir, pr * 30);
    m.quaternion.setFromUnitVectors(_xAxis, _dir);
    m.material.opacity = Math.sin(pr * Math.PI) * 0.9; // ease in, ease out
  }
}

/* ------------------------------------------------------------ ascii pass
   The scene renders into a texture, then a fullscreen triangle samples it
   once per character cell and replaces the cell with an atlas glyph. */
const rt = new THREE.WebGLRenderTarget(1, 1);

const asciiShader = new THREE.ShaderMaterial({
  uniforms: {
    uScene: { value: rt.texture },
    uAtlas: { value: buildAtlas() },
    uGlyphs: { value: RAMP.length },
    uCell: { value: 9 },
    uResolution: { value: new THREE.Vector2(1, 1) },
    uGamma: { value: 0.72 },
    uBg: { value: new THREE.Color(0x0a0a0a) },
    // quiet zone under the contact copy — amount is scrubbed by the outro's
    // decode trigger, zero everywhere else
    uQuietCenter: { value: new THREE.Vector2(0.5, 0.5) },
    uQuietRadii: { value: new THREE.Vector2(0.36, 0.44) },
    uQuietAmt: { value: 0 },
  },
  vertexShader: /* glsl */ `
    void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }
  `,
  fragmentShader: /* glsl */ `
    // highp: the dither hash and cell math lose precision on mobile mediump
    precision highp float;
    uniform sampler2D uScene;
    uniform sampler2D uAtlas;
    uniform float uGlyphs;
    uniform float uCell;
    uniform vec2 uResolution;
    uniform float uGamma;
    uniform vec3 uBg;
    uniform vec2 uQuietCenter;
    uniform vec2 uQuietRadii;
    uniform float uQuietAmt;

    void main() {
      vec2 cell = floor(gl_FragCoord.xy / uCell);
      // sample once at the cell centre so the whole cell agrees on one glyph
      vec2 sceneUv = (cell + 0.5) * uCell / uResolution;
      vec3 src = texture2D(uScene, sceneUv).rgb;

      float lum = dot(src, vec3(0.2126, 0.7152, 0.0722));
      lum = pow(clamp(lum, 0.0, 1.0), uGamma);

      // quiet zone: suppress luminance BEFORE glyph-index quantization so
      // cells under the contact copy step down the ramp to sparse glyphs —
      // the falloff lives in index space, so it never reads as a gradient
      float qd = length((sceneUv - uQuietCenter) / uQuietRadii);
      lum *= 1.0 - uQuietAmt * (1.0 - smoothstep(0.55, 1.0, qd));

      // sub-glyph dither: a static per-cell jitter breaks the banded bars
      // that smooth gradients otherwise quantize into
      float jitter = fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453);
      lum += (jitter - 0.5) * 0.7 / (uGlyphs - 1.0);

      float idx = floor(clamp(lum, 0.0, 1.0) * (uGlyphs - 1.0) + 0.5);
      vec2 inCell = fract(gl_FragCoord.xy / uCell);
      float glyph = texture2D(uAtlas, vec2((idx + inCell.x) / uGlyphs, inCell.y)).r;

      // glyphs inherit the scene's own brightness, lifted so midtones survive
      vec3 inkColor = src * (1.8 + lum);
      gl_FragColor = vec4(mix(uBg, inkColor, glyph), 1.0);
    }
  `,
});

const postScene = new THREE.Scene();
const postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
postScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), asciiShader));

function resize() {
  const w = innerWidth;
  const h = innerHeight;
  renderer.setSize(w, h, false);
  rt.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  asciiShader.uniforms.uResolution.value.set(w, h);
}
addEventListener("resize", resize);
resize();

/* -------------------------------------------------- scroll choreography */
// one state object, one scrubbed timeline; the render loop just reads it
const view = {
  camX: 0, camY: 0.4, camZ: 7.5,
  lookX: 0, lookY: 0.4, lookZ: 0,
  knotSpin: 0,
  scanP: 0,
  cell: 9,
};

// the scrub timeline always runs — it maps 1:1 to scroll input, so it isn't
// the autonomous motion that prefers-reduced-motion asks us to remove
// (idle spin, twinkle, and meteors are gated instead, via t = 0)
//
// two choreographies: the wide framing offsets every subject sideways to
// clear the text columns; a portrait phone has ~1/3 the horizontal FOV, so
// those offsets shove the subjects off-frame. the narrow variant looks
// straight at each subject and stands further back so it fits the frame.
// matchMedia rebuilds the timeline (and its ScrollTrigger) on breakpoint flips.
const mm = gsap.matchMedia();
mm.add({ narrow: "(max-width: 640px)", wide: "(min-width: 641px)" }, (ctx) => {
  const { narrow } = ctx.conditions;
  // rebuilt tweens capture their start values from `view` — reset the pose
  // so a mid-scroll breakpoint flip doesn't bake a stale camera in
  Object.assign(view, {
    camX: 0, camY: 0.4, camZ: narrow ? 10 : 7.5,
    lookX: 0, lookY: 0.4, lookZ: 0,
    knotSpin: 0, scanP: 0, cell: 9,
  });

  const tl = gsap.timeline({
    scrollTrigger: {
      trigger: ".page",
      start: "top top",
      end: "bottom bottom",
      scrub: 1,
    },
    defaults: { ease: "none" },
  });

  if (narrow) {
    tl
      // № 002 bio — same half-orbit, but the look target stays pinned to the
      // knot: it holds screen-centre while the camera swings around it
      .to(view, { camX: 4.5, camY: 0.6, camZ: 9.5, lookX: 0, lookY: 0.3, knotSpin: Math.PI * 0.7, duration: 1.0 })
      .to(view, {
        camX: -4.5, camY: 1.2, camZ: 9.5,
        lookX: 0, lookY: 0.4,
        knotSpin: Math.PI * 1.3,
        duration: 1.0,
        ease: "power1.inOut",
      })
      .to(view, {
        camX: 2.5, camY: 2.4, camZ: 10,
        lookX: 0, lookY: 0.5,
        knotSpin: Math.PI * 1.7,
        duration: 1.0,
        ease: "power1.inOut",
      })
      // № 003 netrecon: dead-on at the cluster centre, backed off so the
      // whole system fits inside the narrow frame
      .to(view, {
        camX: 26, camY: 1.5, camZ: 10,
        lookX: 26, lookY: 0.5, lookZ: -6,
        knotSpin: Math.PI * 2.2,
        duration: 0.9,
        ease: "power1.inOut",
      })
      .to(view, { cell: 13, duration: 0.45 }, "<")
      .to(view, { cell: 9, duration: 0.45 }, "<0.45")
      .to(view, { scanP: 1, duration: 0.75 })
      // № 004 homelab: crane straight down the rack's own x — no sideways
      // offset for a text column that isn't beside it on a phone
      .to(view, {
        camX: RACK_X, camY: -4, camZ: -20,
        lookX: RACK_X, lookY: -9.5, lookZ: RACK_Z,
        duration: 1.0,
        ease: "power1.inOut",
      })
      .to(view, {
        camX: 0, camY: -1, camZ: -22,
        lookX: 0, lookY: -10, lookZ: -70,
        duration: 0.75,
      });
    return;
  }

  tl
    // № 002 bio, three beats — a slow half-orbit that re-seats the knot
    // opposite each text chunk. look-target swings stay small (±2.5) so the
    // knot never leaves frame; it slides across the screen, not off it
    .to(view, { camX: 5.5, camZ: 5.8, lookX: -2.5, lookY: 0.2, knotSpin: Math.PI * 0.7, duration: 1.0 })
    .to(view, {
      camX: -5.5, camY: 1.2, camZ: 5.8,
      lookX: 2.5, lookY: 0.4,
      knotSpin: Math.PI * 1.3,
      duration: 1.0,
      ease: "power1.inOut",
    })
    .to(view, {
      camX: 3.5, camY: 2.6, camZ: 6.2,
      lookX: -1.8, lookY: 0.55,
      knotSpin: Math.PI * 1.7,
      duration: 1.0,
      ease: "power1.inOut",
    })
    // № 003 netrecon: sweep east to the cluster — the knot, still turning,
    // exits the left of frame on the way. the look target overshoots the
    // cluster's x so the whole system settles frame-left, clear of the
    // right-aligned col
    .to(view, {
      camX: 21.5, camY: 1.8, camZ: 4.5,
      lookX: 29.5, lookY: 1, lookZ: -6,
      knotSpin: Math.PI * 2.2,
      duration: 0.9,
      ease: "power1.inOut",
    })
    // gentle swell only — the grid never goes blocky, just briefly softens
    .to(view, { cell: 13, duration: 0.45 }, "<")
    .to(view, { cell: 9, duration: 0.45 }, "<0.45")
    // dwell on the cluster while the scan runs its phases
    .to(view, { scanP: 1, duration: 0.75 })
    // № 004 homelab: crane down into the valley and settle on the rack
    .to(view, {
      camX: 2, camY: -4.5, camZ: -16,
      lookX: RACK_X, lookY: -9.5, lookZ: RACK_Z,
      duration: 1.0,
      ease: "power1.inOut",
    })
    // № 005 contact: release the rack and lift to the horizon
    .to(view, {
      camX: 0, camY: -1, camZ: -22,
      lookX: 0, lookY: -10, lookZ: -70,
      duration: 0.75,
    });
});

/* ---------------------------------------------------------- render loop */
const clock = new THREE.Clock();
const starAvoidElements = [
  document.querySelector(".site-mark"),
  document.querySelector(".site-nav"),
  document.getElementById("scroll-readout"),
  document.querySelector(".intro-cue"),
  ...document.querySelectorAll(".col"),
  document.querySelector(".load-box"),
].filter(Boolean);

function updateStarAvoidance() {
  const width = innerWidth;
  const height = innerHeight;
  let count = 0;
  for (const element of starAvoidElements) {
    if (count >= STAR_AVOID_MAX) break;
    const rect = element.getBoundingClientRect();
    if (
      rect.bottom <= 0 || rect.top >= height ||
      rect.right <= 0 || rect.left >= width
    ) continue;
    const padding = element.matches(".site-nav") ? 10 : 16;
    starAvoidRects[count++].set(
      Math.max(0, rect.left - padding) / width,
      1 - Math.min(height, rect.bottom + padding) / height,
      Math.min(width, rect.right + padding) / width,
      1 - Math.max(0, rect.top - padding) / height
    );
  }
  starMat.uniforms.uAvoidCount.value = count;
}

gsap.ticker.add(() => {
  const t = reduced ? 0 : clock.getElapsedTime();

  knot.rotation.y = t * 0.25 + view.knotSpin;
  knot.rotation.x = Math.sin(t * 0.2) * 0.3 + view.knotSpin * 0.4;

  updateTerrain(t);
  updateNet(view.scanP, t);
  updateRack(t);
  updateMeteors(t);
  starMat.uniforms.uTime.value = t;
  stars.rotation.y = t * 0.004; // imperceptible drift keeps the sky alive

  camera.position.set(view.camX, view.camY, view.camZ);
  camera.lookAt(view.lookX, view.lookY, view.lookZ);

  updateStarAvoidance();
  asciiShader.uniforms.uCell.value = view.cell;

  renderer.setRenderTarget(rt);
  renderer.render(scene, camera);
  renderer.setRenderTarget(null);
  renderer.render(postScene, postCam);
});

/* ---------------------------------------------- text: camera-locked zoom
   Part A — every block except the outro behaves like a pane of glass the
   camera dollies through: it scales up and sharpens into place on approach,
   drifts a hair slower than the scroll while in view, then keeps growing
   past 1.0 and dissolves as the camera flies through it. All of it is
   scrubbed, so the whole move runs backwards when the scrollbar does. */

// wrap each word in an overflow-hidden shell so letters rise out of a mask;
// <em> spans get re-issued per word first so splitting can't tear the tags
function splitWords(el, wrapWord) {
  el.innerHTML = el.innerHTML
    .split(/<br\s*\/?>/i)
    .map((line) =>
      line
        .trim()
        .replace(/<em>(.*?)<\/em>/g, (_, inner) =>
          inner.split(" ").filter(Boolean).map((w) => `<em>${w}</em>`).join(" ")
        )
        .split(" ")
        .filter(Boolean)
        .map(wrapWord)
        .join(" ")
    )
    .join("<br>");
}

document
  .querySelectorAll(".panel:not(.outro) [data-reveal-chars]")
  .forEach((el) => splitWords(el, (w) => `<span class="word"><span>${w}</span></span>`));

gsap.utils.toArray(".panel:not(.outro)").forEach((section) => {
  // the hero has no .col — its loose children get the same treatment
  const col = section.querySelector(".col");
  const block = col ? [col] : gsap.utils.toArray(section.children);
  const words = section.querySelectorAll(".word > span");

  // entrance — the power2.out ease reshapes the linear scrub into a slow
  // settle (fast approach, gentle landing) while staying fully reversible
  const enter = gsap.timeline({
    scrollTrigger: { trigger: section, start: "top bottom", end: "top 25%", scrub: 0.8 },
    defaults: { ease: "power2.out" },
  });
  enter.fromTo(
    block,
    { scale: 0.86, opacity: 0, y: "3rem" },
    { scale: 1, opacity: 1, y: 0, duration: 1 },
    0
  );
  if (words.length) {
    enter.fromTo(words, { yPercent: 115 }, { yPercent: 0, duration: 0.75, stagger: 0.06 }, 0.05);
  }

  // in view — faint counter-parallax: the pane tracks ~4% behind the scroll
  // (yPercent so it never collides with the entrance's y tween)
  gsap.fromTo(block, { yPercent: -2 }, {
    yPercent: 2,
    ease: "none",
    scrollTrigger: { trigger: section, start: "top bottom", end: "bottom top", scrub: true },
  });

  // exit — mirror scrub on the section itself, a separate target so the two
  // scrubs never fight over the same transform
  gsap.fromTo(section, { scale: 1, opacity: 1 }, {
    scale: 1.14,
    opacity: 0,
    ease: "power2.in",
    immediateRender: false,
    scrollTrigger: { trigger: section, start: "bottom 75%", end: "bottom top", scrub: 0.8 },
  });
});

/* ------------------------------------------------------ text: signal load
   Part B — the outro is one pane that flies in on the scrub: a speck
   rising from below the viewport, growing to ~45% of the screen, landing
   centred at the bottom of the page. Every character is present and
   cycling the whole way; once the pane is mostly arrived, a load
   wavefront walks the text in DOM order — line by line, character by
   character — locking each one after a fraction of a second. */

const outro = document.querySelector(".outro");
const loadBox = outro.querySelector(".load-box");
// mid-weight glyphs only — nothing that towers, dangles, or nearly vanishes
const CYCLE_SET = "acemnorsuvwxz0123456789=+*~%&?";
const CHAR_DT = 0.045; // seconds between character locks

const loadChars = [];
loadBox.querySelectorAll("p, h2").forEach((el) => {
  (function walk(node) {
    [...node.childNodes].forEach((child) => {
      if (child.nodeType === 3) {
        const frag = document.createDocumentFragment();
        for (const ch of child.textContent) {
          if (!ch.trim()) { frag.append(ch); continue; }
          const s = document.createElement("span");
          s.className = "char";
          s.textContent = ch;
          s.dataset.ch = ch;
          frag.append(s);
          loadChars.push(s);
        }
        child.replaceWith(frag);
      } else if (child.nodeType === 1) walk(child);
    });
  })(el);
});

let loadStart = -1; // ticker time when the wavefront began; -1 = not yet
let resolvedTo = 0; // characters locked so far (index into loadChars)
let cycleAt = 0;

// arrival flight — scrubbed, reversible. the quiet zone breathes in with it
gsap.fromTo(
  loadBox,
  { y: "60vh", scale: 0.03 },
  {
    y: 0,
    scale: 1,
    ease: "power2.out",
    scrollTrigger: {
      trigger: outro,
      start: "top 92%",
      end: "top 12%",
      scrub: 0.8,
      onUpdate(self) {
        asciiShader.uniforms.uQuietAmt.value = self.progress * 0.85;
        // the load begins once the pane is big enough to read, and replays
        // from scratch if the visitor scrolls all the way back out
        if (self.progress > 0.45 && loadStart < 0) loadStart = gsap.ticker.time;
        if (self.progress === 0 && loadStart >= 0) {
          loadStart = -1;
          resolvedTo = 0;
        }
      },
    },
  }
);

gsap.ticker.add((time) => {
  if (reduced) {
    // static build: the text simply arrives resolved
    if (resolvedTo < loadChars.length) {
      for (const s of loadChars) s.textContent = s.dataset.ch;
      resolvedTo = loadChars.length;
    }
    return;
  }
  if (!ScrollTrigger.isInViewport(outro)) return;

  // lock characters up to the wavefront, in DOM order = line by line
  if (loadStart >= 0) {
    const target = Math.min(loadChars.length, Math.floor((time - loadStart) / CHAR_DT));
    while (resolvedTo < target) {
      const s = loadChars[resolvedTo++];
      s.textContent = s.dataset.ch;
    }
  } else {
    resolvedTo = 0;
  }

  // everything past the wavefront cycles at ~20Hz
  if (resolvedTo < loadChars.length && time - cycleAt >= 1 / 20) {
    cycleAt = time;
    for (let i = resolvedTo; i < loadChars.length; i++) {
      loadChars[i].textContent = CYCLE_SET[(Math.random() * CYCLE_SET.length) | 0];
    }
  }
});

/* ------------------------------------------------------------- readout */
const readout = document.getElementById("scroll-readout");
lenis.on("scroll", ({ progress }) => {
  readout.textContent = String(Math.round(progress * 100)).padStart(3, "0") + "%";
  setCurrentSection();
});
