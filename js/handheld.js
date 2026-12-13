// The dual-screen handheld. It is built from primitives here, in
// millimetres, rather than loaded from a file, so every button is its own
// object. To swap in a downloaded model later, replace build() and keep the
// names used in `controls`.
//
// Model space: the hinge runs along X through the origin. Opened flat, the
// lower half lies toward -Y and the upper half toward +Y, both facing +Z.

import * as THREE from "three";

const FAMILY = '"Departure Mono", ui-monospace, Menlo, Consolas, monospace';
const PRINT = "#9c9c9c"; // lettering on the black deck
const ENGRAVE = "#2b2b2b"; // lettering on chrome

const HALF_W = 133;
const HALF_D = 70;
const HINGE_GAP = 5.6; // from the hinge axis to the near edge of each half
const INNER = -0.6; // z of both inner faces, just under the hinge axis
const BASE_Y = -(HINGE_GAP + HALF_D / 2);
const LID_Y = -BASE_Y;
const SCREEN_W = 61;
const SCREEN_H = 45.75;
const PAD = { x: -49.5, y: -36 };
const FACE = { x: 49.5, y: -36, step: 8.8 };

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeIn = (t) => t * t * t;

function roundedRect(w, h, r) {
  const x = -w / 2;
  const y = -h / 2;
  const s = new THREE.Shape();
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.absarc(x + w - r, y + r, r, -Math.PI / 2, 0, false);
  s.lineTo(x + w, y + h - r);
  s.absarc(x + w - r, y + h - r, r, 0, Math.PI / 2, false);
  s.lineTo(x + r, y + h);
  s.absarc(x + r, y + h - r, r, Math.PI / 2, Math.PI, false);
  s.lineTo(x, y + r);
  s.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5, false);
  return s;
}

function plus(arm, length) {
  const a = arm / 2;
  const l = length / 2;
  const s = new THREE.Shape();
  [[-a, -l], [a, -l], [a, -a], [l, -a], [l, a], [a, a], [a, l], [-a, l], [-a, a], [-l, a], [-l, -a], [-a, -a]].forEach(([x, y], i) =>
    i ? s.lineTo(x, y) : s.moveTo(x, y)
  );
  s.closePath();
  return s;
}

// An extruded, bevelled plate whose top face sits at z = 0.
function plate(shape, thickness, bevel, curveSegments = 10) {
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness - 2 * bevel,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 4,
    curveSegments,
  });
  geo.translate(0, 0, -(thickness - bevel));
  return geo;
}

// A round button with a softened rim, top face at z = 0.
function buttonGeometry(radius, height) {
  const profile = [
    new THREE.Vector2(radius, 0),
    new THREE.Vector2(radius, height - 0.6),
    new THREE.Vector2(radius - 0.2, height - 0.18),
    new THREE.Vector2(radius - 0.7, height),
    new THREE.Vector2(0, height),
  ];
  const geo = new THREE.LatheGeometry(profile, 32);
  geo.rotateX(Math.PI / 2);
  geo.translate(0, 0, -height);
  return geo;
}

function decal(material, factor) {
  material.polygonOffset = true;
  material.polygonOffsetFactor = -factor;
  material.polygonOffsetUnits = -factor;
  return material;
}

function textPlane(lines, heightMm, color) {
  const px = 66;
  const canvas = document.createElement("canvas");
  const g = canvas.getContext("2d");
  g.font = `${px}px ${FAMILY}`;
  const width = Math.max(...lines.map((l) => g.measureText(l).width));
  canvas.width = Math.ceil(width) + 12;
  canvas.height = lines.length * px + 12;
  g.font = `${px}px ${FAMILY}`;
  g.fillStyle = color;
  g.textBaseline = "middle";
  lines.forEach((line, i) => g.fillText(line, 6, 6 + (i + 0.5) * px));
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const material = decal(new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, toneMapped: false }), 4);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry((heightMm * canvas.width) / canvas.height, heightMm), material);
  mesh.userData.width = (heightMm * canvas.width) / canvas.height;
  return mesh;
}

// The room the chrome reflects: black, with a few bright panels. Reflections
// of these sliding over the shell are what make it read as polished metal.
function studio() {
  const room = new THREE.Scene();
  const panel = (w, h, x, y, z, power) => {
    const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
    material.color.setScalar(power);
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), material);
    mesh.position.set(x, y, z);
    mesh.lookAt(0, 0, 0);
    room.add(mesh);
  };
  panel(9, 3, 0, 6, 2.5, 7); // overhead softbox
  panel(1.1, 9, -6, 1, 2.5, 10); // left strip
  panel(1.1, 9, 6, -0.5, 3, 6); // right strip
  panel(10, 1, 0, -5.5, 3, 2); // low fill
  // behind the camera: what the flat faces reflect. A wall that is lighter
  // toward the top, and one slanted strip that shows as a streak of glare.
  panel(8, 2.2, 0, 2.6, 9, 1.1);
  panel(8, 2.2, 0, 0.4, 9, 0.42);
  panel(8, 2.6, 0, -2, 9, 0.1);
  const glare = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 7), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  glare.material.color.setScalar(7);
  glare.position.set(0.75, 0.55, 8.8);
  glare.lookAt(0, 0, 0);
  glare.rotateZ(-0.6);
  room.add(glare);
  const shell = new THREE.Mesh(new THREE.SphereGeometry(30, 16, 8), new THREE.MeshBasicMaterial({ color: 0x050505, side: THREE.BackSide }));
  room.add(shell);
  return room;
}

export function createHandheld(canvas, ui, { reduced = false } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.0;

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(studio(), 0.02).texture;
  scene.environmentIntensity = 1.0;
  pmrem.dispose();

  const camera = new THREE.PerspectiveCamera(20, 1, 40, 14000);
  let distance = 560;

  const key = new THREE.DirectionalLight(0xffffff, 1.6);
  key.position.set(-220, 380, 420);
  const rim = new THREE.DirectionalLight(0xffffff, 0.8);
  rim.position.set(-260, -140, 160);
  scene.add(key, rim);

  const rig = new THREE.Group(); // flight path
  const turn = new THREE.Group(); // the visitor's own turning
  const model = new THREE.Group();
  scene.add(rig);
  rig.add(turn);
  turn.add(model);

  const controls = {}; // name -> { group, rest }
  const pickables = [];
  let controlPlane;
  let lid;
  let topMap;
  let bottomMap;

  function build() {
    // polished chrome shell, black glass decks, chrome controls
    const shell = new THREE.MeshPhysicalMaterial({ color: 0xf2f2f2, metalness: 1, roughness: 0.13, clearcoat: 1, clearcoatRoughness: 0.04 });
    const deckMat = new THREE.MeshPhysicalMaterial({ color: 0x060606, roughness: 0.09, clearcoat: 1, clearcoatRoughness: 0.03 });
    const buttonMat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 1, roughness: 0.07, clearcoat: 1 });
    const seat = () => decal(new THREE.MeshStandardMaterial({ color: 0x000000, roughness: 0.9 }), 1);
    const glass = () => decal(new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 1, roughness: 0.2 }), 1); // a chrome hairline around each screen
    const hole = () => decal(new THREE.MeshBasicMaterial({ color: 0x4a4a4a }), 2);

    const screenMap = (source) => {
      const map = new THREE.CanvasTexture(source);
      map.colorSpace = THREE.SRGBColorSpace;
      map.anisotropy = renderer.capabilities.getMaxAnisotropy();
      return map;
    };
    topMap = screenMap(ui.top);
    bottomMap = screenMap(ui.bottom);
    const screen = (map) =>
      new THREE.Mesh(new THREE.PlaneGeometry(SCREEN_W, SCREEN_H), decal(new THREE.MeshBasicMaterial({ map, toneMapped: false }), 2));

    // ---- lower half
    const base = new THREE.Group();
    model.add(base);

    const baseBody = new THREE.Mesh(plate(roundedRect(HALF_W - 2.8, HALF_D - 2.8, 7.6), 11.5, 1.4), shell);
    baseBody.position.set(0, BASE_Y, INNER);
    base.add(baseBody);
    pickables.push(baseBody);

    const deckGeo = plate(roundedRect(HALF_W - 6.4, HALF_D - 6.4, 6), 0.4, 0.1);
    const baseDeck = new THREE.Mesh(deckGeo, deckMat);
    baseDeck.position.set(0, BASE_Y, INNER + 0.12);
    base.add(baseDeck);

    for (const side of [-1, 1]) {
      const knuckle = new THREE.Mesh(new THREE.CylinderGeometry(4.6, 4.6, 16.4, 32), shell);
      knuckle.rotation.z = Math.PI / 2;
      knuckle.position.x = side * 55.4;
      base.add(knuckle);
      pickables.push(knuckle);
    }

    const bottomBezel = new THREE.Mesh(new THREE.PlaneGeometry(SCREEN_W + 1.5, SCREEN_H + 1.5), glass());
    bottomBezel.position.set(0, BASE_Y, INNER + 0.2);
    const bottomScreen = screen(bottomMap);
    bottomScreen.position.set(0, BASE_Y, INNER + 0.26);
    base.add(bottomBezel, bottomScreen);

    // d-pad
    const well = new THREE.Mesh(new THREE.CircleGeometry(11.4, 48), decal(new THREE.MeshStandardMaterial({ color: 0x000000, roughness: 0.9 }), 1));
    well.position.set(PAD.x, PAD.y, INNER + 0.16);
    base.add(well);
    const pad = new THREE.Group();
    pad.position.set(PAD.x, PAD.y, INNER + 1.1);
    pad.add(new THREE.Mesh(plate(plus(5.6, 18.2), 2.4, 0.45, 4), buttonMat));
    base.add(pad);
    controls.pad = { group: pad, rest: pad.position.z };

    // face buttons
    const face = [
      ["x", 0, 1],
      ["b", 0, -1],
      ["y", -1, 0],
      ["a", 1, 0],
    ];
    const faceGeo = buttonGeometry(3.9, 2.2);
    for (const [name, dx, dy] of face) {
      const group = new THREE.Group();
      group.position.set(FACE.x + dx * FACE.step, FACE.y + dy * FACE.step, INNER + 0.95);
      group.add(new THREE.Mesh(faceGeo, buttonMat));
      const ring = new THREE.Mesh(new THREE.CircleGeometry(4.5, 32), seat());
      ring.position.set(group.position.x, group.position.y, INNER + 0.16);
      base.add(ring);
      const letter = textPlane([name], 3.6, ENGRAVE);
      letter.position.z = 0.03;
      group.add(letter);
      base.add(group);
      controls[name] = { group, rest: group.position.z, x: group.position.x, y: group.position.y };
    }

    // start / select
    const smallGeo = buttonGeometry(1.9, 1.5);
    [
      ["start", -56.4],
      ["select", -63.6],
    ].forEach(([name, y]) => {
      const group = new THREE.Group();
      group.position.set(42.5, y, INNER + 0.7);
      group.add(new THREE.Mesh(smallGeo, buttonMat));
      const ring = new THREE.Mesh(new THREE.CircleGeometry(2.4, 24), seat());
      ring.position.set(42.5, y, INNER + 0.16);
      base.add(ring, group);
      controls[name] = { group, rest: group.position.z, x: 42.5, y };
      const word = textPlane([name], 2.5, PRINT);
      word.position.set(46 + word.userData.width / 2, y, INNER + 0.18);
      base.add(word);
    });

    // shoulder buttons tuck under the hinge knuckles, facing backwards
    [
      ["l", -1],
      ["r", 1],
    ].forEach(([name, side]) => {
      const group = new THREE.Group();
      group.position.set(side * 55.4, -1.4, INNER - 8.4);
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(16.4, 9, 5.6), shell);
      mesh.userData.control = name;
      group.add(mesh);
      base.add(group);
      pickables.push(mesh);
      controls[name] = { group, rest: group.position.z, shoulder: true };
    });

    // power light and microphone
    const light = new THREE.Mesh(new THREE.CircleGeometry(0.8, 16), decal(new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), 2));
    light.position.set(60, -62.5, INNER + 0.18);
    const mic = new THREE.Mesh(new THREE.CircleGeometry(0.6, 12), hole());
    mic.position.set(0, -9.6, INNER + 0.18);
    base.add(light, mic);

    // one invisible sheet over the lower half resolves every press
    controlPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(HALF_W, HALF_D),
      new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false })
    );
    controlPlane.position.set(0, BASE_Y, INNER + 1.4);
    base.add(controlPlane);
    pickables.unshift(controlPlane);

    // ---- upper half, pivoting on the hinge
    lid = new THREE.Group();
    model.add(lid);

    const lidBody = new THREE.Mesh(plate(roundedRect(HALF_W - 2.8, HALF_D - 2.8, 7.6), 8.5, 1.4), shell);
    lidBody.position.set(0, LID_Y, INNER);
    lid.add(lidBody);
    pickables.push(lidBody);

    const lidDeck = new THREE.Mesh(deckGeo, deckMat);
    lidDeck.position.set(0, LID_Y, INNER + 0.12);
    lid.add(lidDeck);

    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(4.5, 4.5, 93.6, 32), shell);
    barrel.rotation.z = Math.PI / 2;
    lid.add(barrel);
    pickables.push(barrel);

    const topBezel = new THREE.Mesh(new THREE.PlaneGeometry(SCREEN_W + 1.5, SCREEN_H + 1.5), glass());
    topBezel.position.set(0, LID_Y, INNER + 0.2);
    const topScreen = screen(topMap);
    topScreen.position.set(0, LID_Y, INNER + 0.26);
    lid.add(topBezel, topScreen);

    const holeGeo = new THREE.CircleGeometry(0.8, 12);
    for (const side of [-1, 1]) {
      for (let c = 0; c < 2; c++) {
        for (let r = 0; r < 3; r++) {
          const dot = new THREE.Mesh(holeGeo, hole());
          dot.position.set(side * 49.5 + (c - 0.5) * 3.6, LID_Y + (r - 1) * 3.6, INNER + 0.18);
          lid.add(dot);
        }
      }
    }

    // a small star engraved on the outside of the lid
    const print = textPlane(["  |  ", "--*--", "  |  "], 15, ENGRAVE);
    print.position.set(0, LID_Y, INNER - 8.5 - 0.04);
    print.rotation.x = Math.PI;
    lid.add(print);
  }

  build();

  // ---- input
  const coarse = matchMedia("(pointer: coarse)").matches;
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const pressed = new Set();
  let active = false;
  let drag = null;
  let tapStart = null;
  let pendingOpen = null;
  let repeat = null;
  let yaw = 0;
  let pitch = 0;
  let hoverX = 0;
  let hoverY = 0;

  function resolve(x, y) {
    let best = null;
    for (const name of ["a", "b", "x", "y", "start", "select"]) {
      const c = controls[name];
      const reach = (name.length > 1 ? 2.7 : 4.3) + (coarse ? 1 : 0);
      const d = Math.hypot(x - c.x, y - c.y);
      if (d <= reach && (!best || d < best.d)) best = { d, name };
    }
    if (best) return { kind: "control", name: best.name };

    const dx = x - PAD.x;
    const dy = y - PAD.y;
    const far = Math.max(Math.abs(dx), Math.abs(dy));
    if (far <= 10.6 && far >= 1.6 && Math.min(Math.abs(dx), Math.abs(dy)) <= 4.6) {
      return { kind: "control", name: Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "right" : "left") : dy > 0 ? "up" : "down" };
    }

    if (Math.abs(x) <= SCREEN_W / 2 && Math.abs(y - BASE_Y) <= SCREEN_H / 2) {
      return { kind: "touch", u: (x + SCREEN_W / 2) / SCREEN_W, v: (BASE_Y + SCREEN_H / 2 - y) / SCREEN_H };
    }
    return null;
  }

  function pick(event) {
    const rect = canvas.getBoundingClientRect();
    ndc.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    const hit = raycaster.intersectObjects(pickables, false)[0];
    if (!hit) return null;
    if (hit.object === controlPlane) {
      const local = model.worldToLocal(hit.point.clone());
      return resolve(local.x, local.y) || { kind: "body" };
    }
    if (hit.object.userData.control) return { kind: "control", name: hit.object.userData.control };
    return { kind: "body" };
  }

  function open(url) {
    window.open(url, "_blank", "noopener");
  }

  function stopRepeat() {
    clearTimeout(repeat);
    clearInterval(repeat);
    repeat = null;
  }

  function releaseAll() {
    pressed.clear();
    stopRepeat();
    drag = null;
    tapStart = null;
    pendingOpen = null;
  }

  canvas.addEventListener("pointerdown", (event) => {
    if (!active || (event.pointerType === "mouse" && event.button !== 0)) return;
    const hit = pick(event);
    if (!hit) return;
    try {
      canvas.setPointerCapture(event.pointerId);
    } catch {
      // not a live pointer: carry on without capture
    }
    if (hit.kind === "control") {
      pressed.add(hit.name);
      // links open on release, which every pointer type counts as a gesture
      pendingOpen = ui.press(hit.name);
      if (hit.name === "up" || hit.name === "down") {
        repeat = setTimeout(() => {
          repeat = setInterval(() => ui.press(hit.name), 130);
        }, 380);
      }
    } else if (hit.kind === "touch") {
      tapStart = { u: hit.u, v: hit.v, x: event.clientX, y: event.clientY };
    } else {
      drag = { x: event.clientX, y: event.clientY, yaw, pitch };
      canvas.style.cursor = "grabbing";
    }
  });

  canvas.addEventListener("pointermove", (event) => {
    if (!active) return;
    if (drag) {
      yaw = clamp(drag.yaw + (event.clientX - drag.x) * 0.008, -2.6, 2.6);
      pitch = clamp(drag.pitch + (event.clientY - drag.y) * 0.008, -1.3, 1.3);
      return;
    }
    hoverX = (event.clientX / window.innerWidth) * 2 - 1;
    hoverY = (event.clientY / window.innerHeight) * 2 - 1;
    if (pressed.size || tapStart || event.pointerType !== "mouse") return;
    const hit = pick(event);
    canvas.style.cursor = !hit ? "" : hit.kind === "body" ? "grab" : "pointer"; // "" is the page's own pointer
  });

  canvas.addEventListener("pointerup", (event) => {
    if (tapStart && Math.hypot(event.clientX - tapStart.x, event.clientY - tapStart.y) < 10) {
      const result = ui.tap(tapStart.u, tapStart.v);
      if (result && result.open) open(result.open);
    }
    if (pendingOpen && pendingOpen.open) open(pendingOpen.open);
    releaseAll();
    canvas.style.cursor = "";
  });
  canvas.addEventListener("pointercancel", releaseAll);
  canvas.addEventListener("pointerleave", () => {
    hoverX = 0;
    hoverY = 0;
  });

  const KEYS = {
    ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right",
    a: "a", Enter: "a", b: "b", Backspace: "b", Escape: "b", x: "x", y: "y", l: "l", q: "l", r: "r", e: "r",
  };
  const keyName = (event) => KEYS[event.key.length === 1 ? event.key.toLowerCase() : event.key];

  window.addEventListener("keydown", (event) => {
    if (!active || event.ctrlKey || event.metaKey || event.altKey) return;
    const focus = document.activeElement;
    if (focus && focus !== document.body && focus !== canvas) return;
    const name = keyName(event);
    if (!name) return;
    if (event.repeat && !name.match(/^(up|down|left|right)$/)) return;
    event.preventDefault();
    pressed.add(name);
    const result = ui.press(name);
    if (result && result.open) open(result.open);
  });
  window.addEventListener("keyup", (event) => {
    const name = keyName(event);
    if (name) pressed.delete(name);
  });

  function setActive(on) {
    if (on === active) return;
    active = on;
    canvas.style.pointerEvents = on ? "auto" : "none";
    if (!on) {
      releaseAll();
      hoverX = 0;
      hoverY = 0;
      canvas.style.cursor = "";
    }
  }

  function resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    const span = Math.max(152 / 0.76, 133 / (0.86 * camera.aspect));
    distance = span / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
    camera.position.set(0, 0, distance);
  }

  let shown = false;

  // p is the travel position; the handheld's station is p = 1.
  function update(nowMs, p, dt) {
    const inView = p > 0.03 && p < 1.9;
    if (!inView) {
      if (shown) {
        renderer.clear();
        shown = false;
        ui.setPower(false);
      }
      return;
    }
    shown = true;

    let hinge;
    if (reduced) {
      rig.position.set(0, 0, 0);
      rig.rotation.set(0, 0, 0);
      hinge = 0;
      canvas.style.opacity = String(clamp(1 - Math.abs(p - 1) * 2.4, 0, 1));
      ui.setPower(Math.abs(p - 1) < 0.35);
    } else if (p <= 1) {
      const far = Math.pow(1 - p, 3);
      const spin = Math.pow(far, 0.6);
      rig.position.set(far * 260, -far * 60, -far * 9000);
      rig.rotation.set(-spin * 1.1, spin * 2.6, spin * 0.45);
      hinge = Math.PI * (1 - easeInOut(clamp((p - 0.5) / 0.46, 0, 1)));
    } else {
      const t = p - 1;
      const g = easeIn(clamp((t - 0.18) / 0.4, 0, 1));
      rig.position.set(-g * 170, -g * 150, g * distance * 1.1);
      rig.rotation.set(-g * 1.3, g * 1.0, g * 0.3);
      hinge = Math.PI * easeInOut(clamp((t - 0.02) / 0.26, 0, 1));
      rig.visible = g < 0.93;
    }
    if (p <= 1) rig.visible = p > 0.1; // not while it would be a speck in front of the lettering
    lid.rotation.x = hinge;
    if (!reduced) ui.setPower(hinge < 0.5);

    // the visitor's turning springs back to flat when they let go
    const settle = 1 - Math.exp(-dt * 7);
    if (!drag) {
      const fine = !coarse && active ? 1 : 0;
      yaw += (hoverX * 0.1 * fine - yaw) * settle;
      pitch += (hoverY * 0.07 * fine - pitch) * settle;
    }
    // a slow sway keeps reflections moving across the chrome
    const sway = reduced || drag ? 0 : 1;
    turn.rotation.set(pitch + Math.cos(nowMs * 0.00045) * 0.028 * sway, yaw + Math.sin(nowMs * 0.0006) * 0.05 * sway, 0);

    // buttons
    const push = 1 - Math.exp(-dt * 40);
    for (const name of ["a", "b", "x", "y", "start", "select"]) {
      const c = controls[name];
      const target = c.rest - (pressed.has(name) ? 0.6 : 0);
      c.group.position.z += (target - c.group.position.z) * push;
    }
    for (const name of ["l", "r"]) {
      const c = controls[name];
      const target = pressed.has(name) ? 1.2 : 0;
      c.group.position.y += (-1.4 - target - c.group.position.y) * push;
    }
    const pad = controls.pad.group;
    const tiltX = pressed.has("up") ? -0.09 : pressed.has("down") ? 0.09 : 0;
    const tiltY = pressed.has("right") ? 0.09 : pressed.has("left") ? -0.09 : 0;
    pad.rotation.x += (tiltX - pad.rotation.x) * push;
    pad.rotation.y += (tiltY - pad.rotation.y) * push;

    if (ui.update(nowMs)) {
      topMap.needsUpdate = true;
      bottomMap.needsUpdate = true;
    }
    renderer.render(scene, camera);
  }

  resize();
  setActive(false);
  canvas.style.pointerEvents = "none";
  return { update, resize, setActive };
}
