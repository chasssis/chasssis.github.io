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
const camera = new THREE.PerspectiveCamera(22, 1, 0.1, 250);

const keyLight = new THREE.DirectionalLight(0xe8e6d8, 3.4);
keyLight.position.set(4, 6, 5);
scene.add(keyLight);
const rimLight = new THREE.DirectionalLight(0xd9a441, 1.6);
rimLight.position.set(-6, 2, -4);
scene.add(rimLight);
scene.add(new THREE.AmbientLight(0xffffff, 0.12));

const white = new THREE.MeshStandardMaterial({
  color: 0xdddddd,
  roughness: 0.55,
  flatShading: true,
});

/* ------------------------------------------------- 4d penrose triangle
   Three beams along x, y, z can't close a triangle in 3D — going around
   the loop accumulates a depth error of L·(1,1,1). The classic sculpture
   leaves a hidden gap and relies on the camera sitting on the (1,1,1)
   axis, where the gap projects to zero.

   Here the loop closes for real: the linear depth climb (total H = L·√3)
   is bent into a circle of radius R4 = H/2π in the (depth, w) plane, so
   the seam meets itself through the 4th dimension. Dropping w from the
   aligned view reproduces the drawing exactly; rotating w into the screen
   axes (beta) makes the hidden closure visible and the triangle untwists. */
const L = 7;
const S = 1.5;
const SQRT3 = Math.sqrt(3);
const TAU = Math.PI * 2;
const H = L * SQRT3;
const R4 = H / TAU;
const D = new THREE.Vector3(1, 1, 1).normalize(); // the magic view axis
const U1 = new THREE.Vector3(1, -1, 0).normalize(); // screen-space right
const U2 = new THREE.Vector3(1, 1, -2).normalize(); // screen-space up

// beam k runs along axis k; PRE[k] is the depth already climbed before it
const PRE = [0, L, 2 * L];

function beamGeo(axis) {
  // 2% cross-section step per beam keeps overlapping corner faces from
  // being coplanar (z-fighting at the seams)
  const s = S * (1 - 0.02 * axis);
  const size = [s, s, s];
  size[axis] = L + S * 0.98;
  const segs = [1, 1, 1];
  segs[axis] = 72; // lengthwise segments so the 4d bend renders smooth
  const g = new THREE.BoxGeometry(...size, ...segs);
  const c = [
    [L / 2, 0, 0],
    [L, L / 2, 0],
    [L, L, L / 2],
  ][axis];
  g.translate(c[0], c[1], c[2]);
  return g;
}

const beams = [0, 1, 2].map((axis) => {
  const geo = beamGeo(axis);
  const mesh = new THREE.Mesh(geo, white);
  mesh.userData.axis = axis;
  mesh.userData.base = geo.attributes.position.array.slice();
  mesh.frustumCulled = false; // positions are rewritten every frame
  scene.add(mesh);
  return mesh;
});

const center = new THREE.Vector3();
const _v = new THREE.Vector3();

function wrap4D(beta) {
  // 4d perspective is gated by sin(beta): zero at the aligned views (0, π)
  // so the illusion stays geometrically exact there
  const mixAmt = Math.sin(Math.max(0, Math.min(beta, Math.PI)));
  const cosB = Math.cos(beta);
  const sinB = Math.sin(beta);
  const cosB2 = Math.cos(beta * 0.55);
  const sinB2 = Math.sin(beta * 0.55);

  for (const mesh of beams) {
    const axis = mesh.userData.axis;
    const base = mesh.userData.base;
    const pos = mesh.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      _v.set(base[i * 3], base[i * 3 + 1], base[i * 3 + 2]);

      // depth of this vertex's CENTERLINE point — using the centerline
      // (not the vertex) keeps the square cross-section unsheared
      const h = (PRE[axis] + base[i * 3 + axis]) / SQRT3;
      const th = (TAU * h) / H;

      // swap the linear depth climb for the closing circle
      let w = R4 * Math.sin(th);
      _v.addScaledVector(D, R4 * Math.cos(th) - h);

      // rotate w into the screen plane: (U1,w) by beta, (U2,w) by 0.55·beta
      let a = _v.dot(U1);
      _v.addScaledVector(U1, a * cosB - w * sinB - a);
      w = a * sinB + w * cosB;
      a = _v.dot(U2);
      _v.addScaledVector(U2, a * cosB2 - w * sinB2 - a);
      w = a * sinB2 + w * cosB2;

      const k = 9 / (9 - w * mixAmt);
      pos.array[i * 3] = (_v.x - center.x) * k;
      pos.array[i * 3 + 1] = (_v.y - center.y) * k;
      pos.array[i * 3 + 2] = (_v.z - center.z) * k;
    }
    pos.needsUpdate = true;
  }
}

// first pass finds the wrapped shape's center so it can sit at the origin
wrap4D(0);
const bbox = new THREE.Box3();
for (const mesh of beams) {
  mesh.geometry.computeBoundingBox();
  bbox.union(mesh.geometry.boundingBox);
}
bbox.getCenter(center);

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
// one state object, one scrubbed timeline; the render loop just reads it.
// hero camera sits ON the (1,1,1) axis — that's the whole illusion
const AX = 55 / SQRT3;
const view = {
  camX: AX, camY: AX, camZ: AX,
  lookX: 0, lookY: 0, lookZ: 0,
  fov: 22,
  beta: 0,
  spin: 0,
  par: 0.25, // mouse parallax weight; tiny while aligned, full over terrain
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
    // № 002: first tease — w starts leaking into view, camera drifts off-axis
    .to(view, { beta: 0.85, spin: 0.5, duration: 1 })
    .to(view, { camX: AX * 1.25, camY: AX * 0.7, duration: 1 }, "<")
    // № 003: full untwist at beta = π/2 while the glyph grid coarsens
    .to(view, { beta: Math.PI / 2, duration: 1 })
    .to(view, { cell: 24, duration: 0.5 }, "<")
    .to(view, { cell: 9, duration: 0.5 }, "<0.5")
    .to(view, { camX: AX, camY: AX, duration: 1 }, "<")
    // № 004: re-seal — beta = π is the mirrored impossible triangle
    .to(view, { beta: Math.PI, spin: -0.4, duration: 1 })
    // № 005: leave the triangle, fall to the terrain flyover
    .to(view, {
      camX: 0, camY: -6, camZ: -12,
      lookY: -14, lookZ: -40,
      fov: 50, par: 1,
      duration: 1.4,
    })
    .to(view, { camY: -2, camZ: -20, lookY: -8, lookZ: -70, duration: 1 });
}

/* ---------------------------------------------------------- render loop */
const clock = new THREE.Clock();
const spinQ = new THREE.Quaternion();

gsap.ticker.add(() => {
  const t = reduced ? 0 : clock.getElapsedTime();

  // breathing on beta keeps the seam alive even when scroll is parked
  wrap4D(view.beta + (reduced ? 0 : Math.sin(t * 0.4) * 0.015));

  // spinning around the view axis is the one rotation the illusion survives
  spinQ.setFromAxisAngle(D, t * 0.05 + view.spin);
  for (const b of beams) b.quaternion.copy(spinQ);

  updateTerrain(t);

  camera.position.set(
    view.camX + mouse.x * 0.8 * view.par,
    view.camY - mouse.y * 0.6 * view.par,
    view.camZ
  );
  camera.fov = view.fov;
  camera.updateProjectionMatrix();
  camera.lookAt(view.lookX, view.lookY, view.lookZ);

  asciiShader.uniforms.uCell.value = view.cell;

  renderer.setRenderTarget(rt);
  renderer.render(scene, camera);
  renderer.setRenderTarget(null);
  renderer.render(postScene, postCam);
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