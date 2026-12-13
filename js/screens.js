// What the handheld's two screens show. Both are text-mode: a fixed grid of
// characters drawn to a canvas, which the 3D model uses as a texture.
//
// Top screen: the highlighted repo. Bottom screen: the list, or the action
// menu for one repo. All input arrives through press() and tap().

import { SORTS, sortRepos } from "./repos.js";

const FAMILY = '"Departure Mono", ui-monospace, Menlo, Consolas, monospace';
const WIDTH = 896;
const HEIGHT = 672;
// the screens' palette; setTheme swaps it
const DARK = { ink: "#d6d6d6", dim: "#808080", accent: "#ffffff", paper: "#050505" };
const LIGHT = { ink: "#1c1c1c", dim: "#7a7a7a", accent: "#000000", paper: "#e6e6e6" };
let { ink: INK, dim: DIM, accent: ACCENT, paper: PAPER } = DARK;
const OFF = "#000000";

const SHORT = {
  Python: "py", JavaScript: "js", TypeScript: "ts", Java: "java", Ruby: "rb", Shell: "sh",
  HTML: "html", CSS: "css", "C++": "c++", "C#": "c#", Go: "go", Rust: "rs", Astro: "astro",
};

function ago(iso) {
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
  if (!Number.isFinite(days)) return "";
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 30) return days + " days ago";
  if (days < 365) return Math.floor(days / 30) + " mo ago";
  return Math.floor(days / 365) + " yr ago";
}

function wrap(text, width) {
  const lines = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (!line) line = word;
    else if ((line + " " + word).length <= width) line += " " + word;
    else {
      lines.push(line);
      line = word;
    }
    while (line.length > width) {
      lines.push(line.slice(0, width));
      line = line.slice(width);
    }
  }
  if (line) lines.push(line);
  return lines;
}

const fit = (s, n) => (s.length <= n ? s : s.slice(0, Math.max(0, n - 2)) + "..");

class Grid {
  constructor(fontPx) {
    this.canvas = document.createElement("canvas");
    this.canvas.width = WIDTH;
    this.canvas.height = HEIGHT;
    this.ctx = this.canvas.getContext("2d");
    this.fontPx = fontPx;
    this.measure();
  }
  measure() {
    const c = this.ctx;
    c.font = `${this.fontPx}px ${FAMILY}`;
    this.adv = c.measureText("M").width;
    this.line = Math.round(this.fontPx * 1.27);
    this.cols = Math.floor((WIDTH - 44) / this.adv);
    this.rows = Math.floor((HEIGHT - 36) / this.line);
    this.x0 = (WIDTH - this.cols * this.adv) / 2;
    this.y0 = (HEIGHT - this.rows * this.line) / 2;
  }
  clear(color) {
    const c = this.ctx;
    c.fillStyle = color;
    c.fillRect(0, 0, WIDTH, HEIGHT);
    c.font = `${this.fontPx}px ${FAMILY}`;
    c.textBaseline = "middle";
    c.textAlign = "left";
  }
  text(col, row, str, color = INK) {
    const c = this.ctx;
    c.fillStyle = color;
    // one call per glyph keeps every character on its cell whatever the font
    for (let i = 0; i < str.length; i++) {
      if (str[i] !== " ") c.fillText(str[i], this.x0 + (col + i) * this.adv, this.y0 + (row + 0.5) * this.line);
    }
  }
  right(row, str, color) {
    this.text(this.cols - str.length, row, str, color);
  }
  center(row, str, color) {
    this.text(Math.floor((this.cols - str.length) / 2), row, str, color);
  }
  bar(row, color) {
    const c = this.ctx;
    c.fillStyle = color;
    c.fillRect(this.x0 - 12, this.y0 + row * this.line, this.cols * this.adv + 24, this.line);
  }
  rowAt(v) {
    return Math.floor((v * HEIGHT - this.y0) / this.line);
  }
}

// compact: fewer, larger characters, for small viewports.
const fontFor = (compact) => (compact ? 66 : 44);

export function createScreens({ compact = false } = {}) {
  const top = new Grid(fontFor(compact));
  const bottom = new Grid(fontFor(compact));

  const state = {
    all: [],
    repos: [],
    sort: 0,
    sel: 0,
    scroll: 0,
    mode: "list", // "list" | "repo"
    action: 0,
    power: "off", // "off" | "boot" | "on"
    bootAt: 0,
    toast: "",
    toastUntil: 0,
    minute: -1,
    dirty: true,
  };

  const current = () => state.repos[state.sel];

  function actions(repo) {
    const list = [{ label: "open on github", open: repo.url }];
    if (repo.homepage) list.push({ label: "open live site", open: repo.homepage });
    list.push({ label: "copy clone url", copy: repo.clone });
    list.push({ label: "back to list", back: true });
    return list;
  }

  function resort(keepName) {
    state.repos = sortRepos(state.all, SORTS[state.sort]);
    const i = state.repos.findIndex((r) => r.name === keepName);
    state.sel = i === -1 ? 0 : i;
    follow();
  }

  function listRows() {
    return bottom.rows - 2;
  }

  function follow() {
    const visible = listRows();
    if (state.sel < state.scroll) state.scroll = state.sel;
    if (state.sel >= state.scroll + visible) state.scroll = state.sel - visible + 1;
    state.scroll = Math.max(0, Math.min(state.scroll, Math.max(0, state.repos.length - visible)));
  }

  function say(message) {
    state.toast = message;
    state.toastUntil = performance.now() + 1600;
    state.dirty = true;
  }

  function move(delta) {
    if (state.mode === "list") {
      const n = state.repos.length;
      if (!n) return;
      state.sel = (state.sel + delta + n) % n;
      follow();
    } else {
      const n = actions(current()).length;
      state.action = (state.action + delta + n) % n;
    }
  }

  function run(action) {
    if (action.back) {
      state.mode = "list";
      return null;
    }
    if (action.copy) {
      if (navigator.clipboard) {
        navigator.clipboard.writeText(action.copy).then(() => say("clone url copied"), () => say("copy was blocked"));
      } else say("copy is unavailable here");
      return null;
    }
    say("opening in a new tab");
    return { open: action.open };
  }

  // Returns { open: url } when the press should open a link, else null.
  function press(name) {
    if (state.power !== "on") return null;
    const repo = current();
    let result = null;
    switch (name) {
      case "up": move(-1); break;
      case "down": move(1); break;
      case "left":
      case "l":
        if (state.repos.length) { state.sel = (state.sel - 1 + state.repos.length) % state.repos.length; follow(); state.action = 0; }
        break;
      case "right":
      case "r":
        if (state.repos.length) { state.sel = (state.sel + 1) % state.repos.length; follow(); state.action = 0; }
        break;
      case "a":
      case "start":
        if (!repo) break;
        if (state.mode === "list") { state.mode = "repo"; state.action = 0; }
        else result = run(actions(repo)[state.action]);
        break;
      case "b":
        state.mode = "list";
        break;
      case "x":
        if (repo) result = run({ open: repo.url });
        break;
      case "y":
      case "select":
        state.sort = (state.sort + 1) % SORTS.length;
        resort(repo && repo.name);
        say("sorted by " + SORTS[state.sort]);
        break;
      default:
        return null;
    }
    state.dirty = true;
    return result;
  }

  // A tap on the lower screen; u and v run 0..1 from its top-left corner.
  function tap(u, v) {
    if (state.power !== "on") return null;
    const row = bottom.rowAt(v);
    let result = null;
    if (state.mode === "list") {
      const i = state.scroll + row - 1;
      if (row >= 1 && row <= listRows() && i < state.repos.length) {
        if (i === state.sel) { state.mode = "repo"; state.action = 0; }
        else state.sel = i;
      }
    } else {
      const list = actions(current());
      const i = row - 2;
      if (i >= 0 && i < list.length) {
        state.action = i;
        result = run(list[i]);
      }
    }
    state.dirty = true;
    return result;
  }

  function setRepos(list) {
    const keep = current() && current().name;
    state.all = list;
    resort(keep);
    state.dirty = true;
  }

  function setPower(on) {
    if (on && state.power === "off") {
      state.power = "boot";
      state.bootAt = performance.now();
      state.dirty = true;
    } else if (!on && state.power !== "off") {
      state.power = "off";
      state.mode = "list";
      state.dirty = true;
    }
  }

  // ---- drawing

  function drawOff() {
    top.clear(OFF);
    bottom.clear(OFF);
  }

  function drawBoot(k) {
    top.clear(PAPER);
    bottom.clear(PAPER);
    const mid = Math.floor(top.rows / 2);
    top.center(mid - 1, "chassis", INK);
    top.center(mid, "repos", DIM);
    const width = Math.min(bottom.cols - 4, 16);
    const filled = Math.round(width * k);
    bottom.center(Math.floor(bottom.rows / 2), "[" + "#".repeat(filled) + ".".repeat(width - filled) + "]", ACCENT);
  }

  function drawTop() {
    const g = top;
    const repo = current();
    g.clear(PAPER);
    const now = new Date();
    const clock = String(now.getHours()).padStart(2, "0") + ":" + String(now.getMinutes()).padStart(2, "0");
    g.text(0, 0, state.repos.length ? `repo ${state.sel + 1} of ${state.repos.length}` : "repos", DIM);
    g.right(0, clock, DIM);
    if (!repo) {
      g.text(0, 2, "No public repos to show.", INK);
      return;
    }
    const roomy = g.rows >= 10;
    let row = roomy ? 2 : 1;
    g.text(0, row, fit(repo.name, g.cols), ACCENT);
    row += roomy ? 2 : 1;
    const footer = roomy ? 3 : 2; // rows kept for the facts at the bottom
    const space = g.rows - row - footer;
    const lines = wrap(repo.description || "No description yet.", g.cols);
    lines.slice(0, space).forEach((line, i) => {
      const last = i === space - 1 && lines.length > space;
      g.text(0, row + i, last ? fit(line + "...", g.cols) : line, repo.description ? INK : DIM);
    });
    const lang = (repo.language || "unknown").toLowerCase();
    const stars = repo.stars + (repo.stars === 1 ? " star" : " stars");
    g.text(0, g.rows - 2, fit(lang, g.cols - stars.length - 1), INK);
    g.right(g.rows - 2, stars, INK);
    g.text(0, g.rows - 1, fit("updated " + ago(repo.pushed), g.cols), DIM);
  }

  function drawBottom(nowMs) {
    const g = bottom;
    g.clear(PAPER);
    const toast = nowMs < state.toastUntil ? state.toast : "";
    if (state.mode === "list") {
      g.text(0, 0, "repos", DIM);
      g.right(0, "by " + SORTS[state.sort], DIM);
      const visible = listRows();
      for (let i = 0; i < visible; i++) {
        const repo = state.repos[state.scroll + i];
        if (!repo) break;
        const here = state.scroll + i === state.sel;
        const lang = SHORT[repo.language] || (repo.language || "").toLowerCase().slice(0, 5);
        if (here) g.bar(1 + i, ACCENT);
        g.text(0, 1 + i, here ? ">" : " ", PAPER);
        g.text(2, 1 + i, fit(repo.name, g.cols - 3 - lang.length), here ? PAPER : INK);
        g.right(1 + i, lang, here ? PAPER : DIM);
      }
      if (!state.repos.length) g.text(0, 2, "Loading repos...", DIM);
      g.text(0, g.rows - 1, fit(toast || "a open   y sort", g.cols), toast ? ACCENT : DIM);
    } else {
      const repo = current();
      g.text(0, 0, fit(repo.name, g.cols), ACCENT);
      actions(repo).forEach((action, i) => {
        const here = i === state.action;
        if (here) g.bar(2 + i, ACCENT);
        g.text(0, 2 + i, here ? ">" : " ", PAPER);
        g.text(2, 2 + i, fit(action.label, g.cols - 2), here ? PAPER : INK);
      });
      g.text(0, g.rows - 1, fit(toast || "a choose   b back", g.cols), toast ? ACCENT : DIM);
    }
  }

  // Call every frame. Returns true when the canvases were redrawn.
  function update(nowMs) {
    if (state.power === "boot") {
      // the frame clock can sit a hair behind the moment power came on
      const k = Math.max(0, (nowMs - state.bootAt) / 750);
      if (k >= 1) {
        state.power = "on";
        state.dirty = true;
      } else {
        drawBoot(k);
        return true;
      }
    }
    if (state.power === "on") {
      const minute = new Date().getMinutes();
      if (minute !== state.minute) {
        state.minute = minute;
        state.dirty = true;
      }
      if (state.toast && nowMs >= state.toastUntil) {
        state.toast = "";
        state.dirty = true;
      }
    }
    if (!state.dirty) return false;
    state.dirty = false;
    if (state.power === "off") drawOff();
    else if (state.power === "on") {
      drawTop();
      drawBottom(nowMs);
    }
    return true;
  }

  function remeasure(compactNow) {
    top.fontPx = bottom.fontPx = fontFor(compactNow);
    top.measure();
    bottom.measure();
    follow();
    state.dirty = true;
  }

  function setTheme(light) {
    ({ ink: INK, dim: DIM, accent: ACCENT, paper: PAPER } = light ? LIGHT : DARK);
    state.dirty = true;
  }

  return { top: top.canvas, bottom: bottom.canvas, press, tap, setRepos, setPower, update, remeasure, setTheme };
}
