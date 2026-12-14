// The character field behind everything, drawn on the GPU in two passes.
//
// Pass 1 paints the scene (stars, a wireframe globe, faceted sparkles, a
// chrome smiley, the chrome "chassis" lettering) into a tiny texture with one
// texel per character cell. Pass 2 covers the screen and, for every cell, picks a glyph
// from a density ramp (or a line glyph along an edge) and stamps it from a
// glyph atlas. The result is ordinary ASCII art, at 60 frames a second.
//
// At a station the scene is flat. While the page travels between stations
// the stars are projected with perspective, so you fly through them. The
// page opens with a flight down a wire tunnel, with the site at its far end.

const FAMILY = '"Departure Mono", ui-monospace, Menlo, Consolas, monospace';
const RAMP_SOURCE = " .`',:;~\"^=+*!%#&@$"; // symbols only: letters read as text, not tone
const RAMP_LEVELS = 14;
const SPECIALS = "-|/\\.+*_\u00af"; // line glyphs, the star glyphs, then low and high strokes

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

const VERTEX = `#version 300 es
in vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }`;

const SCENE = `#version 300 es
precision highp float;

uniform vec2 uCell;      // one character cell, in screen heights
uniform float uAspect;
uniform float uTime;
uniform float uP;        // travel position: 0, 1, 2 are the stations
uniform float uVel;
uniform float uFlight;   // 0 flat, 1 in full flight
uniform float uIntro;    // the flight in: 0 at the tunnel's mouth, 1 once it is behind you
uniform float uDim;
uniform sampler2D uMark; // height map of the lettering
uniform vec2 uMarkHalf;  // its half-size on screen, in screen heights
uniform float uMarkK;    // turns height differences into slopes
uniform vec4 uQuiet;     // a rectangle the scene keeps clear, and how strongly
uniform float uQuietAmt;
uniform sampler2D uIcons; // the baked icons
uniform float uIconsOn;   // 0 until the sheet has loaded, then fades to 1
uniform float uPx;        // one CSS pixel, in screen heights
uniform float uStill;     // 1 when motion is reduced: things fade instead of flying
out vec4 o;

vec2 gCell; // one character cell in the scene's own units: uCell, times how far off the scene stands

const vec2 NB[5] = vec2[5](vec2(0.0), vec2(1.0, 0.0), vec2(-1.0, 0.0), vec2(0.0, 1.0), vec2(0.0, -1.0));

float hash21(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
             mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p) {
  float a = 0.5, s = 0.0;
  for (int i = 0; i < 5; i++) { s += a * vnoise(p); p = p * 2.03 + 17.1; a *= 0.5; }
  return s;
}
mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }

// ---- stars: six sheets at different depths
void starfield(vec2 q, out float core, out float hs, out float vs, out float glow, out float streak) {
  core = 0.0; hs = 0.0; vs = 0.0; glow = 0.0; streak = 0.0;
  for (int i = 0; i < 6; i++) {
    float fi = float(i);
    float zr = fract((fi + 0.5) / 6.0 - uP);
    float s = mix(1.0, 0.5 / (zr + 0.03), uFlight);
    float fade = mix(1.0, smoothstep(1.0, 0.82, zr) * smoothstep(0.0, 0.07, zr), uFlight);
    float size = 0.075 + 0.03 * hash21(vec2(fi, 7.0));
    vec2 off = vec2(uTime * (0.0015 + 0.003 * hash21(vec2(fi, 3.0))), 0.0) + fi * vec2(13.7, 9.2);
    vec2 lp = q / s + off;
    vec2 base = floor(lp / size);
    for (int n = 0; n < 5; n++) {
      vec2 id = base + NB[n];
      if (hash21(id * 1.31 + fi * 11.1) > 0.15) continue;
      vec2 rnd = hash22(id + fi * 31.7);
      vec2 sp = (id + 0.1 + 0.8 * rnd) * size;
      vec2 dq = (sp - lp) * s;
      vec2 dc = dq / gCell;
      float b = pow(hash21(id * 2.17 + fi * 5.3), 4.0);
      float tw = 0.76 + 0.24 * sin(uTime * (0.7 + 2.2 * rnd.x) + rnd.y * 40.0);
      float lum = (0.2 + 0.8 * b) * tw * fade;
      float ax = abs(dc.x), ay = abs(dc.y);
      if (ax < 0.5 && ay < 0.5) core = max(core, lum);
      if (b > 0.5) {
        float len = (5.5 * b - 1.6) * tw;
        if (ay < 0.5 && ax >= 0.5 && ax < len + 0.5) hs = max(hs, b * fade * (1.0 - (ax - 0.5) / len));
        if (ax < 0.5 && ay >= 0.5 && ay < len * 0.5 + 0.5) vs = max(vs, b * fade * (1.0 - (ay - 0.5) / (len * 0.5)));
        glow = max(glow, b * fade * exp(-(ax * ax * 0.22 + ay * ay * 0.7)));
      }
      if (uFlight > 0.35 && abs(uVel) > 0.2 && s > 1.1) {
        vec2 S = q + dq;
        float k = min(0.3, abs(uVel) * 0.07) * uFlight;
        float along = dot(q, S) / max(dot(S, S), 1e-5);
        if (along > 1.0 - k && along < 1.0 && length((q - S * along) / gCell) < 0.6) streak = max(streak, lum);
      }
    }
  }
}

// ---- a band of dust across the lower sky
float dust(vec2 q) {
  vec2 r = rot(-0.16) * (q - vec2(0.0, -0.3 - uP * 0.06));
  float w = exp(-r.y * r.y / 0.011);
  float n = fbm(r * vec2(2.2, 5.0) + vec2(uTime * 0.003, 0.0));
  float n2 = fbm(r * 11.0 + 5.0);
  return w * smoothstep(0.36, 0.74, n) * (0.35 + 0.9 * n2) * 0.2;
}

// ---- line art. A line is the zero set of a field f whose screen gradient is
// g; a cell is on the line when the line passes through it. The brightest
// line in a cell wins, and its direction picks the glyph.
float wL, wAng, wCross, wSub;
void wire(float f, vec2 g, vec2 cell, float lum) {
  float gl = length(g);
  if (gl < 1e-5 || lum <= 0.0) return;
  vec2 n = g / gl;
  // one cell per column on a shallow line, one per row on a steep one
  if (abs(f) / gl > 0.5 * max(abs(n.x) * cell.x, abs(n.y) * cell.y)) return;
  float a = atan(n.y, n.x) + 1.5708;
  if (wL > 0.0 && abs(sin(a - wAng)) > 0.5) wCross = 1.0;
  if (lum > wL) {
    wL = lum; wAng = a; wSub = 0.0;
    // a shallow line is drawn low, middle or high in its cell: _ - and the overline
    if (abs(n.x) * cell.x < 0.5 * abs(n.y) * cell.y) {
      float up = -f / g.y / cell.y;
      wSub = up > 0.17 ? 1.0 : (up < -0.17 ? -1.0 : 0.0);
    }
  }
}

// extra glints: a core cell with a thin cross through it
float xCore, xH, xV, xGlow;
void glint(vec2 dc, vec2 size, float lum) { // dc and size in cells
  float ax = abs(dc.x), ay = abs(dc.y);
  if (ax < 0.5 && ay < 0.5) xCore = max(xCore, lum);
  else if (ay < 0.5 && ax < size.x + 0.5) xH = max(xH, lum * (1.0 - 0.8 * (ax - 0.5) / size.x));
  else if (ax < 0.5 && ay < size.y + 0.5) xV = max(xV, lum * (1.0 - 0.8 * (ay - 0.5) / size.y));
  xGlow = max(xGlow, lum * exp(-(ax * ax * 0.2 + ay * ay * 0.6)));
}

float chromeTone(float t) {
  float sky = mix(1.0, 0.66, smoothstep(0.0, 1.7, t));
  float ground = mix(0.04, 0.5, smoothstep(0.0, -0.5, t));
  return mix(ground, sky, smoothstep(-0.03, 0.03, t));
}

// ---- icons. Each is one tile of a baked sheet that holds the distance to
// the icon's outline and the way that outline runs. Thick parts are filled
// like chrome; thin parts are drawn as lines.
float sL, sIn, sGlow; // filled cells
float eL, eAng;       // cells on the rim of a filled part

vec3 tileAt(float index, vec2 uv) {
  vec2 tile = vec2(mod(index, 5.0), 3.0 - floor(index / 5.0));
  return texture(uIcons, (tile + clamp(uv, 0.004, 0.996)) / vec2(5.0, 4.0)).rgb;
}

// c: centre. size: the whole tile on screen. turn: rotation.
// lum: how bright its lines are. fill: how bright its filled parts are.
void icon(float index, vec2 q, vec2 c, vec2 size, float turn, float lum, float fill) {
  lum *= uIconsOn; fill *= uIconsOn;
  if (max(lum, fill) <= 0.01 || size.x <= 0.0 || size.y <= 0.0) return;
  vec2 d = rot(turn) * (q - c);
  vec2 uv = d / size + 0.5;
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return;
  vec3 t = tileAt(index, uv);
  float sd = (t.r * 2.0 - 1.0) * 16.0; // tile pixels, positive inside
  if (sd < -15.0) return;
  sGlow = max(sGlow, max(lum, fill) * 0.3 * smoothstep(-9.0, 1.0, sd));

  // which way is in: the baked direction where it is sure of itself, the
  // slope of the distance where it is not
  vec2 e = vec2(1.5 / 256.0, 0.0);
  vec2 slope = vec2(tileAt(index, uv + e.xy).r - tileAt(index, uv - e.xy).r,
                    tileAt(index, uv + e.yx).r - tileAt(index, uv - e.yx).r);
  vec2 inward = length(slope) > 1e-4 ? normalize(slope) : vec2(0.0, 1.0);
  vec2 along = t.gb * 2.0 - 1.0;
  float sure = length(along);
  if (sure > 0.3) {
    float a = 0.5 * atan(along.y, along.x);
    vec2 across = vec2(-sin(a), cos(a));
    inward = dot(across, inward) < 0.0 ? -across : across;
  }
  // the outline is where -sd is zero; g is the slope of that on screen
  vec2 g = rot(-turn) * (-inward * 256.0 / size);
  float gl = length(g);
  vec2 n = g / gl;
  float reach = 0.5 * max(abs(n.x) * gCell.x, abs(n.y) * gCell.y);
  float deep = sd / gl; // how far inside the outline, on screen
  if (deep < -reach) return;

  bool solid = deep > reach;
  if (!solid) {
    // the outline passes through this cell. Is the part behind it thick
    // enough to fill? Look one cell further in.
    vec2 further = uv + (rot(turn) * (-n * 2.0 * reach)) / size;
    bool thick = (tileAt(index, further).r * 2.0 - 1.0) * 16.0 / gl > reach;
    if (!thick) {
      if (sure < 0.3 && sd > 0.0) { if (lum > wL) { wL = lum; wCross = 1.0; } }
      else wire(-sd, g, gCell, lum);
      return;
    }
    if (deep <= 0.0) return; // just outside a filled part, whose own rim draws the outline
  }

  // chrome: a bright sky above, a hard horizon across the middle, a floor
  // that lightens toward the bottom, and rims that lean out to catch both
  float flat_ = clamp(sd / 5.0, 0.0, 1.0);
  float tone = dot(n * (1.0 - flat_), vec2(-0.5, 0.87)) * 0.9 + (q.y - c.y) / size.y * 2.2 + 0.09;
  float L = mix(mix(0.5, 0.82, smoothstep(0.0, -0.9, tone)), mix(1.0, 0.8, smoothstep(0.0, 1.2, tone)), smoothstep(-0.04, 0.04, tone));
  float pass = fract(uTime / 6.0 + index * 0.37) * 2.6 - 0.8; // a gleam that crosses now and then
  L += 0.8 * exp(-pow((uv.x + uv.y * 0.35 - pass) / 0.05, 2.0));
  L = clamp(max(L, 0.16), 0.0, 1.0) * fill;
  if (solid) { sIn = 1.0; sL = max(sL, L); }
  else if (L > eL) { eL = max(L, 0.55 * fill); eAng = atan(n.y, n.x) + 1.5708; }
}

// Icons wait in a list and one loop draws them all. Written out as a dozen
// calls, icon() is copied a dozen times into main, and Windows' shader
// compiler then takes seconds over the page's first frame.
const int ICONS = 12;
vec4 iBox[ICONS];  // centre, size
vec4 iLook[ICONS]; // index, turn, lum, fill
void place(int slot, float index, vec2 c, vec2 size, float turn, float lum, float fill) {
  iBox[slot] = vec4(c, size);
  iLook[slot] = vec4(index, turn, lum, fill);
}

// ---- the lettering: a height map lit like polished chrome tube
float lettering(vec2 q, out float inside, out float glow) {
  inside = 0.0; glow = 0.0;
  float dz = 1.0 - uP * 2.4;
  if (dz <= 0.05) return 0.0;
  float s = 1.0 / dz;
  vec2 uv = (q / s) / (2.0 * uMarkHalf) + 0.5;
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return 0.0;
  float h = texture(uMark, uv).r;
  if (h < 0.03) return 0.0;

  vec2 e = 2.0 / vec2(textureSize(uMark, 0));
  float hx = texture(uMark, uv + vec2(e.x, 0.0)).r - texture(uMark, uv - vec2(e.x, 0.0)).r;
  float hy = texture(uMark, uv + vec2(0.0, e.y)).r - texture(uMark, uv - vec2(0.0, e.y)).r;
  vec3 n = normalize(vec3(-hx * uMarkK, -hy * uMarkK, 1.0));

  // chrome, lit from the upper left: white along the spine, a hard black
  // horizon just past it, then grey rising toward the far edge
  float t = dot(n.xy, vec2(-0.45, 0.89)) + 0.14;
  float sky = mix(1.0, 0.5, smoothstep(0.0, 0.95, t));
  float ground = mix(0.05, 0.5, smoothstep(0.0, -0.8, t));
  float chrome = mix(ground, sky, smoothstep(-0.04, 0.04, t));
  vec3 lamp = normalize(vec3(sin(uTime * 0.4) * 0.8, 0.6, 0.55));
  float spec = pow(max(dot(n, normalize(lamp + vec3(0.0, 0.0, 1.0))), 0.0), 26.0);
  float pass = fract(uTime / 8.0) * 2.4 - 0.7;     // a glint that crosses now and then
  float glint = exp(-pow((uv.x + uv.y * 0.3 - pass) / 0.05, 2.0));

  float L = max(chrome * 0.92 + spec * 0.9 + glint * 0.8, 0.16);
  float alpha = (1.0 - smoothstep(2.2, 6.0, s));
  inside = 1.0;
  glow = (spec + glint * 0.8 + chrome * 0.25) * alpha;
  return L * alpha;
}

// ---- the way in: a square tunnel of wire, flown from end to end. The site
// stands one half-width past its far end, so it is small in the opening at
// first and full size as the last ring passes the eye.
// Returns how far off the site stands (1 once the flight is over), and sets
// wall where this cell looks at the tunnel rather than out of its far end.
const float TUNNEL = 8.0; // its length, in half-widths

float tunnel(vec2 q, out bool wall) {
  wall = false;
  if (uIntro >= 1.0) return 1.0;
  // slow away from the mouth, fast down the middle, slow to arrive
  float e = uIntro < 0.5 ? 4.0 * uIntro * uIntro * uIntro : 1.0 - pow(2.0 - 2.0 * uIntro, 3.0) / 2.0;
  float flown = TUNNEL * e;
  float far = TUNNEL + 1.0 - flown;

  // the walls stand half a screen height from the axis, seen from distance 1
  vec2 a = abs(q) * 2.0;
  bool side = a.x > a.y;
  float d = 1.0 / max(max(a.x, a.y), 1e-4); // distance to the wall seen in this cell
  vec2 gd = -(side ? vec2(2.0 * sign(q.x), 0.0) : vec2(0.0, 2.0 * sign(q.y))) * d * d;
  float lum = mix(1.0, 0.34, smoothstep(0.4, TUNNEL * 0.8, d)); // far rings sink into the dark

  // rings, two to a half-width; the last is the rim of the far end
  float s = flown + d;
  if (s < TUNNEL + 0.2) wire(s * 2.0 - floor(s * 2.0 + 0.5), gd * 2.0, uCell, lum);
  if (s >= TUNNEL) return far;

  // ribs, eight to a wall, running the length of it
  wall = true;
  float across = (side ? q.y : q.x) * 2.0;
  float u = across * d * 4.0;
  vec2 gu = ((side ? vec2(0.0, 2.0) : vec2(2.0, 0.0)) * d + across * gd) * 4.0;
  wire(u - floor(u + 0.5), gu, uCell, lum);
  return far;
}

void main() {
  vec2 q = gl_FragCoord.xy * uCell - vec2(uAspect * 0.5, 0.5);

  wL = 0.0; wAng = 0.0; wCross = 0.0; wSub = 0.0;
  xCore = 0.0; xH = 0.0; xV = 0.0; xGlow = 0.0;
  sL = 0.0; sIn = 0.0; sGlow = 0.0; eL = 0.0; eAng = 0.0;
  for (int i = 0; i < ICONS; i++) iLook[i] = vec4(0.0);

  bool wall;
  float far = tunnel(q, wall);
  if (wall) {
    float kind = wL > 0.0 ? (wCross > 0.5 ? 8.0 : (wSub < -0.5 ? 9.0 : (wSub > 0.5 ? 10.0 : 7.0))) : 0.0;
    o = vec4(wL, kind / 255.0, wL * 0.45, fract(wAng / 3.14159265));
    return;
  }
  q *= far;
  gCell = uCell * far;

  vec2 out2 = max(max(uQuiet.xy - q, q - uQuiet.zw), 0.0);
  float quiet = 1.0 - uQuietAmt * (1.0 - smoothstep(0.0, 0.06, length(out2)));
  vec2 out3 = max(abs(q) - uMarkHalf * vec2(1.0, 0.8), 0.0);
  quiet *= 1.0 - (1.0 - smoothstep(0.01, 0.12, uP)) * (1.0 - smoothstep(0.0, 0.07, length(out3)));

  float wide = smoothstep(0.6, 1.3, uAspect);
  float small = clamp(uAspect / 1.3, 0.55, 1.0); // everything shrinks on a tall screen
  float z;

  // ---- around the wordmark; each flies past at its own depth
  float v0 = 1.0 - smoothstep(0.2, 0.7, uP);
  if (v0 > 0.0) {
    float k0 = v0 * quiet;

    // the wire globe, low on the left, whole and a little in from the edges
    z = 1.0 / max(1.0 - uP * 0.92, 0.08);
    float gw = min(0.5, 0.6 * uAspect);
    vec2 gc = vec2(-0.5 * uAspect + gw * 0.59, mix(-0.235, -0.3, wide) + 0.006 * sin(uTime * 0.5));
    place(0, 0.0, gc * z, vec2(gw / 0.62) * z, 0.0, k0 * (0.62 + 0.18 * sin(q.x * 9.0 - uTime * 0.8)), k0);

    // the big star, upper right and clear of the menu, with a gleam through
    // it: the small, dense weight that balances the globe across the page
    z = 1.0 / max(1.0 - uP * 1.25, 0.08);
    float s8 = 0.42 * small * (0.93 + 0.07 * sin(uTime * 1.15)) * z;
    vec2 c8 = vec2(0.33 * uAspect, 0.2) * z;
    place(1, 2.0, c8, vec2(s8), 0.05 * sin(uTime * 0.4), k0, k0);
    glint((q - c8) / gCell, vec2(s8 * 0.43 / gCell.x, s8 * 0.43 / gCell.y), 0.8 * v0);

    // its companion, the four-petal cross, turning slowly: the two read as one group
    z = 1.0 / max(1.0 - uP * 0.8, 0.08);
    // (a tall screen has no room beside the star, so there it is left out)
    vec2 c5 = vec2(min(0.33 * uAspect + 0.15 * small, 0.5 * uAspect - 0.1 * small), 0.2 - 0.14 * small);
    place(2, 5.0, c5 * z, vec2(0.16 * small) * z, uTime * 0.1, k0 * wide, k0 * wide);

    // rings around the word "scroll"
    z = 1.0 / max(1.0 - uP * 2.4, 0.08);
    float rt = 420.0 * uPx;
    vec2 rc = vec2(0.0, -0.5 + 50.0 * uPx + 0.0915 * rt);
    place(3, 4.0, rc * z, vec2(rt) * z, 0.0, v0 * (0.5 + 0.14 * sin(uTime * 1.3)), v0 * 0.5);

    // and now and then a shooting star crosses the top of the sky, under the menu
    float ph = fract(uTime / 11.0) / 0.17;
    if (ph < 1.0) {
      vec2 sc = vec2(mix(0.5 * uAspect + 0.16, -0.5 * uAspect - 0.16, ph), mix(0.36, 0.29, ph));
      float sv = v0 * sin(ph * 3.14159);
      place(4, 1.0, sc, vec2(0.26 * small), -0.13, sv, sv);
    }
  }

  // ---- around the handheld
  float off = uP - 1.0;
  float v1 = 1.0 - smoothstep(0.06, 0.5, abs(off));
  if (v1 > 0.0) {
    // two stacks of rings behind it, one for each half
    z = 1.0 / max(1.0 - off * 1.4, 0.2);
    float rh = min(0.86 / 0.477, 1.5 * uAspect / 0.637);
    float beat = 0.34 + 0.12 * sin(length(q) * 26.0 - uTime * 1.4);
    place(5, 3.0, (vec2(-0.0255, 0.039) * rh + vec2(0.0, 0.012)) * z, vec2(rh) * z, 0.0, v1 * beat, v1 * beat * 0.8);

    float low = mix(0.76, 1.0, wide); // the corners are tight on a tall screen

    // the atom, upper left, turning: large, but all thin line
    z = 1.0 / max(1.0 - off * 1.1, 0.2);
    place(6, 9.0, vec2(-0.5 * uAspect + 0.27 * small, mix(0.385, 0.17, wide)) * z, vec2(0.68 * small * low) * z, uTime * 0.06, v1, v1);

    // a pair of crossed orbits, lower right: line like the atom, and smaller
    z = 1.0 / max(1.0 - off * 0.8, 0.2);
    vec2 c12 = vec2(0.5 * uAspect - 0.25 * small, mix(-0.355, -0.25, wide) + 0.006 * sin(uTime * 0.45 + 1.0));
    place(7, 12.0, c12 * z, vec2(0.54 * small * low) * z, 0.0, v1, v1);

    // the ringed planet, its small neighbour, on the line from the atom to the orbits
    z = 1.0 / max(1.0 - off * 1.7, 0.2);
    vec2 c10 = c12 + mix(vec2(-0.3, 0.0), vec2(-0.13, 0.25), wide) * small;
    place(8, 10.0, c10 * z, vec2(0.36 * small * low) * z, 0.0, v1, v1);
  }

  // ---- the last station
  float v2 = smoothstep(1.2, 1.55, uP);
  if (v2 > 0.0) {
    float z2 = 1.0 / (1.0 + max(2.0 - uP, 0.0) * 3.0);

    // the plaque: its opening is fitted to the contact card
    vec2 open = uQuiet.zw - uQuiet.xy;
    if (open.x > 0.01 && open.y > 0.01) {
      // it flies in with the card: the same push back, drop and tilt
      float e = clamp((uP - 1.52) / 0.48, 0.0, 1.0);
      float k = pow(1.0 - e, 3.0) * (1.0 - uStill);
      float near = 1.0 / (1.0 + 2.0 * k), tilt = cos(1.117 * k);
      float vf = mix(clamp(e * 1.8, 0.0, 1.0), clamp((uP - 1.5) * 2.0, 0.0, 1.0), uStill);
      vec2 ts = open / vec2(0.5351, 0.1562);
      vec2 oc = 0.5 * (uQuiet.xy + uQuiet.zw) + vec2(0.002, 0.0) * ts;
      oc.y = (oc.y + 0.1) * tilt - 0.1 - 0.16 * k;
      place(9, 16.0, oc * near, ts * vec2(near, near * tilt), 0.0, vf, vf);
    }

    // in the corners, where a wide screen has room for them
    float k2 = v2 * quiet * smoothstep(0.8, 1.15, uAspect);
    place(10, 11.0, vec2(0.5 * uAspect - 0.24, 0.31 + 0.008 * sin(uTime * 0.6)) * z2, vec2(0.526) * z2, 0.0, k2, k2);
    place(11, 13.0, vec2(-0.5 * uAspect + 0.25, -0.33) * z2, vec2(0.465) * z2, 0.0, k2, k2);
  }

  for (int i = 0; i < ICONS; i++) icon(iLook[i].x, q, iBox[i].xy, iBox[i].zw, iLook[i].y, iLook[i].z, iLook[i].w);

  float mInside, mGlow;
  float m = lettering(q, mInside, mGlow);

  // soft things are stippled: the fainter the light, the fewer cells are lit
  float soft = dust(q) * uDim * quiet;
  if (hash21(gl_FragCoord.xy) > clamp(soft * 2.6, 0.0, 1.0)) soft = 0.0;

  float L = soft;
  float kind = 0.0;
  float angle = 0.0;
  float glow = (sGlow + wL * 0.2) * mix(0.3, 1.0, quiet);

  if (mInside > 0.0) {
    L = m; kind = 5.0; glow = mGlow;
  } else if (sIn > 0.5) {
    L = sL; kind = 5.0;
  } else if (eL > 0.0) {
    L = eL; kind = 11.0; angle = fract(eAng / 3.14159265);
  } else {
    float core, hs, vs, sGl, streak;
    starfield(q, core, hs, vs, sGl, streak);
    float k = quiet * uDim;
    core = max(core * k, xCore * quiet); hs = max(hs * k, xH * quiet); vs = max(vs * k, xV * quiet); streak *= k;
    glow += (sGl * k + xGlow * quiet) * 0.9;
    if (core > 0.0 && core > L * 0.7) { L = core; kind = 1.0; }
    else if (wL > 0.0) { L = wL; kind = wCross > 0.5 ? 8.0 : (wSub < -0.5 ? 9.0 : (wSub > 0.5 ? 10.0 : 7.0)); angle = fract(wAng / 3.14159265); }
    else if (streak > L) { L = streak; kind = 6.0; }
    else if (hs > max(L, 0.04) && hs >= vs) { L = hs; kind = 2.0; }
    else if (vs > max(L, 0.04)) { L = vs; kind = 3.0; }
  }

  o = vec4(clamp(L, 0.0, 1.0), kind / 255.0, clamp(glow, 0.0, 1.0), angle);
}`;

const GLYPHS = `#version 300 es
precision highp float;
precision highp int;

uniform sampler2D uScene;
uniform sampler2D uAtlas;
uniform ivec2 uCellPx;
uniform ivec2 uGrid;
uniform vec2 uRes;
uniform int uN;          // ramp length; the special glyphs follow it in the atlas
uniform float uInvert;   // 1 for the light theme: ink on paper
uniform float uFringe;   // how far red and blue part: 0 at rest, 1 in full flight
out vec4 o;

const float PI = 3.14159265;
const float FRINGE = 2.2; // the widest the colours part, at the corners, in cells

int ramp(float L) {
  return clamp(int(pow(clamp(L, 0.0, 1.0), 0.8) * float(uN - 1) + 0.5), 0, uN - 1);
}
// the line glyph that runs along a direction (dash, slash, bar, backslash)
int line(float angle) {
  // measured in cells, which are taller than wide: under half a row per
  // column is flat, over two rows per column is upright
  float across = cos(angle) / float(uCellPx.x), up = sin(angle) / float(uCellPx.y);
  if (abs(up) < 0.5 * abs(across)) return uN;
  if (abs(up) > 2.0 * abs(across)) return uN + 1;
  return up * across > 0.0 ? uN + 2 : uN + 3;
}
vec2 solidAt(ivec2 c) {
  vec4 d = texelFetch(uScene, clamp(c, ivec2(0), uGrid - 1), 0);
  int k = int(d.g * 255.0 + 0.5);
  bool solid = k == 5 || k == 11;
  return vec2(solid ? d.r : 0.0, solid ? 1.0 : 0.0);
}

// how bright the pixel at px is
float shade(ivec2 px) {
  px = clamp(px, ivec2(0), ivec2(uRes) - 1);
  ivec2 cell = px / uCellPx;
  ivec2 local = px - cell * uCellPx;
  vec4 d = texelFetch(uScene, cell, 0);
  float L = d.r;
  int kind = int(d.g * 255.0 + 0.5);

  int glyph;
  float bright;
  if (kind == 1) {
    glyph = L < 0.34 ? uN + 4 : (L < 0.62 ? uN + 5 : uN + 6);
    bright = 0.42 + 0.58 * L;
  } else if (kind == 2) {
    glyph = uN; bright = 0.2 + 0.8 * L;
  } else if (kind == 3) {
    glyph = uN + 1; bright = 0.2 + 0.8 * L;
  } else if (kind == 7) {
    glyph = line(d.a * PI); bright = 0.22 + 0.78 * L;
  } else if (kind == 11) {
    glyph = line(d.a * PI); bright = 0.3 + 0.7 * L;
  } else if (kind == 8) {
    glyph = uN + 5; bright = 0.22 + 0.78 * L;
  } else if (kind == 9 || kind == 10) {
    glyph = kind == 9 ? uN + 7 : uN + 8; bright = 0.22 + 0.78 * L;
  } else if (kind == 6) {
    vec2 q = vec2(px) + 0.5 - 0.5 * uRes;
    glyph = line(atan(q.y, q.x)); bright = 0.3 + 0.7 * L;
  } else if (kind == 5) {
    vec2 l = solidAt(cell + ivec2(-1, 0)), r = solidAt(cell + ivec2(1, 0));
    vec2 u = solidAt(cell + ivec2(0, 1)), b = solidAt(cell + ivec2(0, -1));
    // a strip one cell thick has no inside to outline: it is drawn filled
    bool strip = (l.y + r.y < 0.5 && u.y + b.y > 0.5) || (u.y + b.y < 0.5 && l.y + r.y > 0.5);
    if (l.y * r.y * u.y * b.y < 0.5 && L > 0.07 && !strip) {
      // on the silhouette: draw the outline with a line glyph
      vec2 grad = vec2((r.x - l.x) / float(uCellPx.x), (u.x - b.x) / float(uCellPx.y));
      glyph = line(atan(grad.y, grad.x) + PI * 0.5);
      bright = max(L, min(0.6, L * 4.0));
    } else {
      glyph = ramp(L); bright = 0.32 + 0.68 * L;
    }
  } else {
    // a little dither so even tones do not settle into rows of one glyph
    float n = fract(sin(dot(vec2(cell), vec2(12.9898, 78.233))) * 43758.5453);
    glyph = L > 0.0 ? ramp(L + (n - 0.5) * 0.09) : 0;
    bright = 0.3 + 0.7 * L;
  }

  float ink = texelFetch(uAtlas, ivec2(glyph * uCellPx.x + local.x, local.y), 0).r;

  // bloom: the light channel, read smoothly and a little wider than a cell
  vec2 uv = (vec2(cell) + (vec2(local) + 0.5) / vec2(uCellPx)) / vec2(uGrid);
  vec2 t = 1.3 / vec2(uGrid);
  float halo = texture(uScene, uv).b * 0.4
    + (texture(uScene, uv + vec2(t.x, 0.0)).b + texture(uScene, uv - vec2(t.x, 0.0)).b
    + texture(uScene, uv + vec2(0.0, t.y)).b + texture(uScene, uv - vec2(0.0, t.y)).b) * 0.15;

  float haze = mix(halo * halo * 0.3 + halo * 0.06, halo * halo * 0.07, uInvert);
  return ink * bright * (1.0 + 0.5 * halo) + haze;
}

void main() {
  ivec2 px = ivec2(gl_FragCoord.xy);
  vec3 c = vec3(shade(px));
  if (uFringe > 0.0) {
    // the page's only colour: in motion, red and blue slide apart, outward
    // from the centre, like light through a lens. At rest it is all white.
    vec2 q = (gl_FragCoord.xy - 0.5 * uRes) / length(0.5 * uRes);
    ivec2 off = ivec2(round(q * uFringe * FRINGE * float(uCellPx.x)));
    c.r = shade(px + off);
    c.b = shade(px - off);
  }
  o = vec4(mix(c, 1.0 - c, uInvert), 1.0);
}`;

// ---- the lettering's height map: round tube strokes, brightest along the spine
function drawMark() {
  const canvas = document.createElement("canvas");
  canvas.width = 1280;
  canvas.height = 320;
  const g = canvas.getContext("2d");
  g.fillStyle = "#000";
  g.fillRect(0, 0, canvas.width, canvas.height);

  const R = 18; // stroke radius, in design units
  const scale = (canvas.width - 40) / (812 + 2 * R);
  const baseline = canvas.height / 2 + ((168 + 2 * R) / 2 - R) * scale; // y of the baseline's centre line
  const X = (x) => 20 + (x + R) * scale;
  const Y = (y) => baseline - y * scale;
  const deg = (d) => (-d * Math.PI) / 180; // design angles are counter-clockwise, canvas y runs down

  function trace() {
    const arc = (cx, cy, rx, ry, from, to, ccw) => g.ellipse(X(cx), Y(cy), rx * scale, ry * scale, 0, deg(from), deg(to), ccw);
    const line = (x1, y1, x2, y2) => {
      g.moveTo(X(x1), Y(y1));
      g.lineTo(X(x2), Y(y2));
    };
    const s = (x) => {
      g.moveTo(X(x + 33 + 33 * Math.cos(Math.PI / 5)), Y(72 + 24 * Math.sin(Math.PI / 5)));
      arc(x + 33, 72, 33, 24, 36, 270, true);
      arc(x + 33, 24, 33, 24, 90, -144, false);
    };
    g.beginPath();
    // c
    g.moveTo(X(48 + 48 * Math.cos(Math.PI / 4.4)), Y(48 + 48 * Math.sin(Math.PI / 4.4)));
    arc(48, 48, 48, 48, 41, 319, true);
    // h
    line(144, 0, 144, 168);
    g.moveTo(X(144), Y(54));
    arc(186, 54, 42, 42, 180, 0, false);
    g.lineTo(X(228), Y(0));
    // a
    g.moveTo(X(382), Y(48));
    arc(334, 48, 48, 48, 0, 360, true);
    line(382, 96, 382, 0);
    // s s
    s(440);
    s(564);
    // i
    line(688, 0, 688, 96);
    line(688, 138, 688, 138.01);
    // s
    s(746);
  }

  g.lineCap = "round";
  g.lineJoin = "round";
  const steps = 48;
  for (let i = 1; i <= steps; i++) {
    const d = 1 - i / steps; // distance from the spine, in radii
    const height = Math.sqrt(1 - d * d);
    const v = Math.round(height * 255);
    g.strokeStyle = `rgb(${v},${v},${v})`;
    g.lineWidth = Math.max(2 * R * d * scale, 1);
    trace();
    g.stroke();
  }
  return { canvas, radiusPx: R * scale };
}

// ---- the glyph atlas: a density ramp picked by measured ink, then the specials
function drawAtlas(cw) {
  const ch = Math.round((cw * 13) / 7);
  const font = `${(cw * 11) / 7}px ${FAMILY}`;
  const k = cw / 7;
  const probe = document.createElement("canvas");
  probe.width = cw;
  probe.height = ch;
  const pg = probe.getContext("2d", { willReadFrequently: true });
  const ink = (char) => {
    pg.clearRect(0, 0, cw, ch);
    pg.font = font;
    pg.fillStyle = "#fff";
    pg.fillText(char, 0, Math.round(10 * k));
    const data = pg.getImageData(0, 0, cw, ch).data;
    let sum = 0;
    for (let i = 3; i < data.length; i += 4) sum += data[i];
    return sum;
  };
  const measured = [...new Set(RAMP_SOURCE)].map((char) => ({ char, ink: ink(char) })).sort((a, b) => a.ink - b.ink);
  const top = measured[measured.length - 1].ink || 1;
  const ramp = [];
  for (let i = 0; i < RAMP_LEVELS; i++) {
    const want = (i / (RAMP_LEVELS - 1)) * top;
    let best = measured[0];
    for (const m of measured) if (Math.abs(m.ink - want) < Math.abs(best.ink - want)) best = m;
    if (!ramp.includes(best.char)) ramp.push(best.char);
  }
  const glyphs = [...ramp, ...SPECIALS];
  const canvas = document.createElement("canvas");
  canvas.width = glyphs.length * cw;
  canvas.height = ch;
  const g = canvas.getContext("2d");
  g.fillStyle = "#000";
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.font = font;
  g.fillStyle = "#fff";
  glyphs.forEach((char, i) => g.fillText(char, i * cw, Math.round(10 * k)));
  return { canvas, cw, ch, levels: ramp.length };
}

function program(gl, fragment) {
  const make = (type, source) => {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
    return shader;
  };
  const prog = gl.createProgram();
  gl.attachShader(prog, make(gl.VERTEX_SHADER, VERTEX));
  gl.attachShader(prog, make(gl.FRAGMENT_SHADER, fragment));
  gl.bindAttribLocation(prog, 0, "aPos");
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
  const uniforms = {};
  const count = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < count; i++) {
    const name = gl.getActiveUniform(prog, i).name;
    uniforms[name] = gl.getUniformLocation(prog, name);
  }
  return { prog, uniforms };
}

function texture(gl, source, filter) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  if (source) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return tex;
}

// Throws when WebGL 2 is unavailable; the caller falls back to plain text.
export function createField(canvas, { reduced = false } = {}) {
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, powerPreference: "high-performance" });
  if (!gl) throw new Error("WebGL 2 is not available");

  const scene = program(gl, SCENE);
  const glyphs = program(gl, GLYPHS);

  const quad = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  const mark = drawMark();
  const markTex = texture(gl, mark.canvas, gl.LINEAR);
  const sceneTex = texture(gl, null, gl.LINEAR);
  const target = gl.createFramebuffer();
  let atlasTex = null;
  let atlas = null;
  let cols = 1;
  let rows = 1;
  let W = 1;
  let H = 1;
  let markHalf = [0.3, 0.075];
  let quiet = { x: 0, y: 0, w: 0, h: 0, amount: 0 };
  let introAt = null;
  let light = false;

  // the icon sheet arrives a moment after the page; the icons fade in when it does
  let iconsTex = null;
  let iconsAt = null;
  const sheet = new Image();
  sheet.onload = () => {
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    iconsTex = texture(gl, sheet, gl.LINEAR);
  };
  sheet.src = new URL("../assets/icons/y2k.png", import.meta.url).href;

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    W = window.innerWidth;
    H = window.innerHeight;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);

    // a cell is about 4 CSS pixels wide (a little finer on small screens, so
    // the lettering keeps its shape) and never under 5 device pixels, the
    // smallest at which the glyphs still read as characters
    const cellW = Math.max(5, Math.round(7 * dpr * (W < 760 ? 0.5 : 0.57)));
    if (!atlas || atlas.cw !== cellW) {
      atlas = drawAtlas(cellW);
      if (atlasTex) gl.deleteTexture(atlasTex);
      atlasTex = texture(gl, atlas.canvas, gl.NEAREST);
    }
    cols = Math.ceil(canvas.width / atlas.cw);
    rows = Math.ceil(canvas.height / atlas.ch);
    gl.bindTexture(gl.TEXTURE_2D, sceneTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, cols, rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, sceneTex, 0);

    const markW = W < 760 ? W * 0.86 : clamp(W * 0.58, 480, 1000);
    markHalf = [markW / H / 2, markW / 4 / H / 2];
  }

  // t: seconds. p: travel position. vel: stations per second.
  // Returns how far the flight in has got, 0 to 1.
  function draw(t, p, vel = 0) {
    if (introAt === null) introAt = t;
    const away = Math.abs(p - Math.round(p));
    const flight = reduced ? 0 : smooth(0.015, 0.33, away);
    const intro = reduced ? 1 : clamp((t - introAt) / 3.2, 0, 1);
    const aspect = canvas.width / canvas.height;

    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    gl.viewport(0, 0, cols, rows);
    gl.useProgram(scene.prog);
    let u = scene.uniforms;
    gl.uniform2f(u.uCell, atlas.cw / canvas.height, atlas.ch / canvas.height);
    gl.uniform1f(u.uAspect, aspect);
    gl.uniform1f(u.uTime, reduced ? 40 : t);
    gl.uniform1f(u.uP, p);
    gl.uniform1f(u.uVel, vel);
    gl.uniform1f(u.uFlight, flight);
    gl.uniform1f(u.uIntro, intro);
    gl.uniform1f(u.uDim, 1 - 0.3 * clamp(p, 0, 1));
    gl.uniform2f(u.uMarkHalf, markHalf[0], markHalf[1]);
    gl.uniform1f(u.uMarkK, mark.radiusPx / 4);
    gl.uniform4f(
      u.uQuiet,
      quiet.x / H - aspect / 2,
      0.5 - (quiet.y + quiet.h) / H,
      (quiet.x + quiet.w) / H - aspect / 2,
      0.5 - quiet.y / H
    );
    gl.uniform1f(u.uQuietAmt, quiet.amount);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, markTex);
    gl.uniform1i(u.uMark, 0);
    if (iconsTex && iconsAt === null) iconsAt = t;
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, iconsTex || markTex);
    gl.uniform1i(u.uIcons, 1);
    gl.uniform1f(u.uIconsOn, iconsTex ? (reduced ? 1 : clamp((t - iconsAt) / 1.4, 0, 1)) : 0);
    gl.uniform1f(u.uPx, 1 / H);
    gl.uniform1f(u.uStill, reduced ? 1 : 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(glyphs.prog);
    u = glyphs.uniforms;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, sceneTex);
    gl.uniform1i(u.uScene, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, atlasTex);
    gl.uniform1i(u.uAtlas, 1);
    gl.uniform2i(u.uCellPx, atlas.cw, atlas.ch);
    gl.uniform2i(u.uGrid, cols, rows);
    gl.uniform2f(u.uRes, canvas.width, canvas.height);
    gl.uniform1i(u.uN, atlas.levels);
    gl.uniform1f(u.uInvert, light ? 1 : 0);
    // colour fringes come with the tunnel flight and with travel between pages
    gl.uniform1f(u.uFringe, Math.max(flight, 4 * intro * (1 - intro)));
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    return intro;
  }

  resize();
  return {
    resize,
    draw,
    // list: [{ x, y, w, h, amount }] in CSS pixels; the first one is used
    setQuiet(list) {
      quiet = list[0] || quiet;
    },
    setTheme(isLight) {
      light = isLight;
    },
  };
}
