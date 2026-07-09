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
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  return tex;
}

/* ------------------------------------------------------------ 3d source */
const canvas = document.getElementById("gl");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false });
renderer.setPixelRatio(1); // ascii quantizes anyway; native DPR is wasted work

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x000000);
const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 220);

const keyLight = new THREE.DirectionalLight(0xffe0b8, 3.4);
keyLight.position.set(4, 6, 5);
scene.add(keyLight);
const rimLight = new THREE.DirectionalLight(0xff5c8a, 1.9); // neon pink rim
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

/* ---------------------------------------------------------------- terrain */
const TERRAIN_SEG = 110;
const terrainGeo = new THREE.PlaneGeometry(70, 70, TERRAIN_SEG, TERRAIN_SEG);
terrainGeo.rotateX(-Math.PI / 2);
const terrain = new THREE.Mesh(terrainGeo, white);
terrain.position.set(0, -14, -30);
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
  terrainGeo.computeVertexNormals();
}

/* -------------------------------------------------------- netrecon scene
   A little network segment: gold hub, orange hosts, one pink finding.
   view.scanP (scrubbed 0→1 across the netrecon panel) drives the phases:
   discovery ring sweeps → hosts pop as it passes → probes walk the edges
   → the vulnerable host throbs pink. */
const NET_C = new THREE.Vector3(26, 1, -6);
const net = new THREE.Group();
net.position.copy(NET_C);
scene.add(net);

const hub = new THREE.Mesh(
  new THREE.IcosahedronGeometry(0.5, 1),
  new THREE.MeshStandardMaterial({
    color: 0x2a2013, emissive: 0xffc24b, emissiveIntensity: 0.9, flatShading: true,
  })
);
net.add(hub);

const ringMat = new THREE.MeshBasicMaterial({
  color: 0xff7a2f, transparent: true, opacity: 0, side: THREE.DoubleSide,
});
const ring = new THREE.Mesh(new THREE.TorusGeometry(1, 0.05, 6, 48), ringMat);
ring.rotation.x = Math.PI / 2;
ring.scale.setScalar(0.001);
net.add(ring);

const VULN = 7; // this host is the "finding"
const hosts = [];
const edges = [];
for (let i = 0; i < 11; i++) {
  const inner = i < 5;
  const r = inner ? 2.3 : 3.8;
  const a = (i / (inner ? 5 : 6)) * Math.PI * 2 + (inner ? 0.4 : 1.1);
  const p = new THREE.Vector3(
    Math.cos(a) * r,
    Math.sin(i * 2.7) * 0.9,
    Math.sin(a) * r * 0.8
  );

  const mat = new THREE.MeshStandardMaterial({
    color: 0x241a10,
    emissive: i === VULN ? 0xff5c8a : 0xff7a2f,
    emissiveIntensity: 0,
    flatShading: true,
  });
  const host = new THREE.Mesh(new THREE.IcosahedronGeometry(0.3, 1), mat);
  host.position.copy(p);
  host.scale.setScalar(0.001);
  host.userData.dist = p.length();
  net.add(host);
  hosts.push(host);

  // edge = thin cylinder from hub toward the host, grown by scaleY
  const len = p.length();
  const dir = p.clone().normalize();
  const edge = new THREE.Mesh(
    new THREE.CylinderGeometry(0.045, 0.045, 1, 5),
    new THREE.MeshStandardMaterial({
      color: 0x1a140c, emissive: 0xffc24b, emissiveIntensity: 0.5, flatShading: true,
    })
  );
  edge.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
  edge.userData.dir = dir;
  edge.userData.len = len;
  edge.scale.y = 0.001;
  net.add(edge);
  edges.push(edge);
}

function updateNet(p, t) {
  const ringR = THREE.MathUtils.smoothstep(Math.min(p / 0.35, 1), 0, 1) * 5.5;
  ring.scale.setScalar(Math.max(ringR, 0.001));
  ringMat.opacity = p <= 0 ? 0 : THREE.MathUtils.clamp(1 - Math.max(0, p - 0.28) * 4, 0, 1);

  for (let i = 0; i < hosts.length; i++) {
    const host = hosts[i];
    // pop in as the discovery ring crosses this host's radius
    const pop = THREE.MathUtils.smoothstep(ringR - host.userData.dist, 0, 0.8);
    host.scale.setScalar(Math.max(pop, 0.001));

    // probes walk the edges one by one through the middle of the scan
    const g = THREE.MathUtils.clamp(((p - 0.35) / 0.35) * hosts.length - i, 0, 1);
    const edge = edges[i];
    edge.scale.y = Math.max(g * edge.userData.len, 0.001);
    edge.position.copy(edge.userData.dir).multiplyScalar((g * edge.userData.len) / 2);

    // flash while being probed, then settle lit
    const flash = Math.max(0, 1 - Math.abs(g - 0.5) * 4);
    let glow = pop * (0.35 + g * 0.45 + flash * 1.6);
    if (i === VULN) {
      const v = THREE.MathUtils.clamp((p - 0.72) / 0.18, 0, 1);
      glow += v * (1.6 + Math.sin(t * 7) * 1.2);
    }
    host.material.emissiveIntensity = glow;
  }
}

/* ------------------------------------------------------------------ birds
   One geometry holds every bird: two triangles each, wingtips re-written
   every frame. Single draw call, CPU cost is negligible. */
const BIRD_N = 24;
const birdGeo = new THREE.BufferGeometry();
birdGeo.setAttribute(
  "position",
  new THREE.BufferAttribute(new Float32Array(BIRD_N * 6 * 3), 3)
);
const birdMat = new THREE.MeshStandardMaterial({
  color: 0xcabfa8, flatShading: true, side: THREE.DoubleSide,
});
const birdMesh = new THREE.Mesh(birdGeo, birdMat);
birdMesh.frustumCulled = false;
scene.add(birdMesh);

const birdSeed = Array.from({ length: BIRD_N }, (_, i) => ({
  lane: -34 - (i % 6) * 4.2,
  alt: -5.5 + Math.sin(i * 3.1) * 1.6,
  speed: 3 + (i % 5) * 0.45,
  offset: i * 9.3,
  phase: i * 1.7,
  size: 1 + Math.sin(i * 1.3) * 0.25,
}));

function updateBirds(t) {
  const a = birdGeo.attributes.position.array;
  for (let i = 0; i < BIRD_N; i++) {
    const b = birdSeed[i];
    const x = (((b.offset + t * b.speed) % 90) + 90) % 90 - 45;
    const y = b.alt + Math.sin(t * 0.9 + b.phase) * 0.6;
    const z = b.lane;
    const flap = Math.sin(t * 9 + b.phase) * 0.85 * b.size;
    const s = b.size;
    const o = i * 18;
    // left wing
    a[o + 0] = x - 0.5 * s; a[o + 1] = y; a[o + 2] = z;
    a[o + 3] = x + 0.7 * s; a[o + 4] = y; a[o + 5] = z;
    a[o + 6] = x;           a[o + 7] = y + flap; a[o + 8] = z - 1.5 * s;
    // right wing
    a[o + 9]  = x - 0.5 * s; a[o + 10] = y; a[o + 11] = z;
    a[o + 12] = x + 0.7 * s; a[o + 13] = y; a[o + 14] = z;
    a[o + 15] = x;           a[o + 16] = y + flap; a[o + 17] = z + 1.5 * s;
  }
  birdGeo.attributes.position.needsUpdate = true;
}

/* ---------------------------------------------------------------- flowers
   Unlit neon blossoms riding the terrain waves — instanced, recomposed
   each frame so they bob with the hills they sit on. */
const FLOWER_N = 64;
const flowerMat = new THREE.MeshBasicMaterial();
const flowers = new THREE.InstancedMesh(
  new THREE.IcosahedronGeometry(0.42, 0),
  flowerMat,
  FLOWER_N
);
flowers.frustumCulled = false;
scene.add(flowers);

const FLOWER_COLORS = [0xff7a2f, 0xffc24b, 0xff5c8a];
const flowerSeed = Array.from({ length: FLOWER_N }, (_, i) => ({
  x: -28 + ((i * 8.7) % 56),
  zl: -26 + ((i * 5.3) % 24), // terrain-local z
  scale: 0.65 + (i % 5) * 0.13,
  phase: i * 0.9,
}));
const _dummy = new THREE.Object3D();
const _color = new THREE.Color();
for (let i = 0; i < FLOWER_N; i++) {
  flowers.setColorAt(i, _color.setHex(FLOWER_COLORS[i % 3]));
}
flowers.instanceColor.needsUpdate = true;

function updateFlowers(t) {
  for (let i = 0; i < FLOWER_N; i++) {
    const f = flowerSeed[i];
    const y = -14 + hillHeight(f.x, f.zl, t) + 0.55 + Math.sin(t * 1.3 + f.phase) * 0.18;
    _dummy.position.set(f.x, y, f.zl - 30);
    _dummy.scale.setScalar(f.scale);
    _dummy.updateMatrix();
    flowers.setMatrixAt(i, _dummy.matrix);
  }
  flowers.instanceMatrix.needsUpdate = true;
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
    uCell: { value: 11 },
    uResolution: { value: new THREE.Vector2(1, 1) },
    uGamma: { value: 0.72 },
    uBg: { value: new THREE.Color(0x0b0d09) },
  },
  vertexShader: /* glsl */ `
    void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }
  `,
  fragmentShader: /* glsl */ `
    precision mediump float;
    uniform sampler2D uScene;
    uniform sampler2D uAtlas;
    uniform float uGlyphs;
    uniform float uCell;
    uniform vec2 uResolution;
    uniform float uGamma;
    uniform vec3 uBg;

    void main() {
      vec2 cell = floor(gl_FragCoord.xy / uCell);
      // sample once at the cell centre so the whole cell agrees on one glyph
      vec2 sceneUv = (cell + 0.5) * uCell / uResolution;
      vec3 src = texture2D(uScene, sceneUv).rgb;

      float lum = dot(src, vec3(0.2126, 0.7152, 0.0722));
      lum = pow(clamp(lum, 0.0, 1.0), uGamma);

      float idx = floor(lum * (uGlyphs - 1.0) + 0.5);
      vec2 inCell = fract(gl_FragCoord.xy / uCell);
      float glyph = texture2D(uAtlas, vec2((idx + inCell.x) / uGlyphs, inCell.y)).r;

      // glyphs inherit the scene's own colour, lifted so midtones survive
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
  cell: 11,
};

const mouse = { x: 0, y: 0 };
addEventListener("pointermove", (e) => {
  mouse.x = (e.clientX / innerWidth) * 2 - 1;
  mouse.y = (e.clientY / innerHeight) * 2 - 1;
});

if (!reduced) {
  const tl = gsap.timeline({
    scrollTrigger: {
      trigger: ".page",
      start: "top top",
      end: "bottom bottom",
      scrub: 1,
    },
    defaults: { ease: "none" },
  });

  tl
    // № 002: orbit the knot
    .to(view, { camX: 4.5, camZ: 5.5, knotSpin: Math.PI * 0.9, duration: 1.2 })
    // № 003: push in tight while the glyph grid coarsens, then re-sharpens
    .to(view, { camX: 1.5, camY: 0.8, camZ: 3.4, knotSpin: Math.PI * 1.8, duration: 1.2 })
    .to(view, { cell: 26, duration: 0.6 }, "<")
    .to(view, { cell: 9, duration: 0.6 }, "<0.6")
    // № 004: pan across to the netrecon segment and run the scan
    .to(view, {
      camX: 21.5, camY: 1.8, camZ: 4.5,
      lookX: 26, lookY: 1, lookZ: -6,
      duration: 1.2,
    })
    .to(view, { scanP: 1, duration: 1 })
    // № 005: leave the segment, fall to the terrain flyover
    .to(view, {
      camX: 0, camY: -6, camZ: -12,
      lookX: 0, lookY: -14, lookZ: -40,
      duration: 1.3,
    })
    // № 006: lift to the horizon — flowers and birds hold the frame
    .to(view, { camY: -2, camZ: -20, lookY: -8, lookZ: -70, duration: 0.9 });
} else {
  view.scanP = 1; // static build: show the finished scan
}

/* ---------------------------------------------------------- render loop */
const clock = new THREE.Clock();

gsap.ticker.add(() => {
  const t = reduced ? 0 : clock.getElapsedTime();

  knot.rotation.y = t * 0.25 + view.knotSpin;
  knot.rotation.x = Math.sin(t * 0.2) * 0.3 + view.knotSpin * 0.4;

  updateTerrain(t);
  updateNet(view.scanP, t);
  updateBirds(t);
  updateFlowers(t);

  camera.position.set(
    view.camX + mouse.x * 0.6,
    view.camY - mouse.y * 0.4,
    view.camZ
  );
  camera.lookAt(view.lookX, view.lookY, view.lookZ);

  asciiShader.uniforms.uCell.value = view.cell;

  renderer.setRenderTarget(rt);
  renderer.render(scene, camera);
  renderer.setRenderTarget(null);
  renderer.render(postScene, postCam);
});

/* ------------------------------------------------------------------- nav */
document.querySelectorAll(".site-head a[href^='#']").forEach((a) => {
  a.addEventListener("click", (e) => {
    e.preventDefault();
    const target = a.getAttribute("href");
    lenis.scrollTo(target === "#" ? 0 : target, { duration: 1.6 });
  });
});

document.querySelectorAll(".panel[id]").forEach((sec) => {
  const link = document.querySelector(`.site-head nav a[href="#${sec.id}"]`);
  if (!link) return;
  ScrollTrigger.create({
    trigger: sec,
    start: "top 50%",
    end: "bottom 50%",
    onToggle: (self) => link.classList.toggle("is-active", self.isActive),
  });
});

/* ------------------------------------------------------------- reveals */
document.querySelectorAll("[data-reveal-chars]").forEach((el) => {
  // wrap each word in an overflow-hidden shell so letters rise out of a mask;
  // <em> spans get re-issued per word first so splitting can't tear the tags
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
        .map((w) => `<span class="word"><span>${w}</span></span>`)
        .join(" ")
    )
    .join("<br>");
});

if (!reduced) {
  document.querySelectorAll("[data-reveal-chars]").forEach((el) => {
    gsap.to(el.querySelectorAll(".word > span"), {
      y: 0,
      duration: 1.1,
      ease: "power4.out",
      stagger: 0.06,
      scrollTrigger: { trigger: el, start: "top 82%" },
    });
  });

  document.querySelectorAll("[data-reveal]").forEach((el) => {
    gsap.to(el, {
      opacity: 1,
      y: 0,
      duration: 1,
      ease: "power3.out",
      scrollTrigger: { trigger: el, start: "top 88%" },
    });
  });
}

/* ------------------------------------------------------------- readout */
const readout = document.getElementById("scroll-readout");
lenis.on("scroll", ({ progress }) => {
  readout.textContent = String(Math.round(progress * 100)).padStart(3, "0") + "%";
});