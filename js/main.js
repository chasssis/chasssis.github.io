// Ties the page together: turns scroll position into a travel position
// across the three stations, settles on the nearest station when scrolling
// stops, and drives the field, the handheld and the contact page from it.

import { createField } from "./field.js";
import { createScreens } from "./screens.js";
import { countVisit, createOdometer } from "./counter.js";
import { createMusic } from "./music.js";
import { loadSnapshot, loadLive } from "./repos.js";

const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
const stations = [...document.querySelectorAll(".station")];
const links = [...document.querySelectorAll(".rail a")];
const last = stations.length - 1;
const contact = document.getElementById("contact");
const hint = document.querySelector(".scroll-hint");
const repoList = document.getElementById("repo-list");

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeOut = (t) => 1 - Math.pow(1 - t, 3);

history.scrollRestoration = "manual";

// ---- travel position
let travel = 1; // scroll pixels between two stations
function measure() {
  travel = Math.max(1, (document.documentElement.scrollHeight - window.innerHeight) / last);
}
const position = () => clamp(window.scrollY / travel, 0, last);

// ---- settling on a station
let tween = null;
let direction = 1;
let lastY = 0;
let lastInput = 0;
let touching = false;

function glide(toStation, instant = false) {
  const to = clamp(toStation, 0, last) * travel;
  const gap = Math.abs(to - window.scrollY) / travel;
  if (instant || reduced || gap < 0.002) {
    tween = null;
    window.scrollTo(0, to);
    lastY = to;
    return;
  }
  tween = { from: window.scrollY, to, start: performance.now(), ms: 520 + 900 * Math.min(gap, 1) };
}

function settle() {
  const p = position();
  const base = Math.floor(p + 1e-4);
  const part = p - base;
  if (part < 0.0015) return;
  const forward = direction >= 0 ? part > 0.05 : part > 0.95;
  glide(forward ? base + 1 : base);
}

function takeOver() {
  tween = null;
  lastInput = performance.now();
}

window.addEventListener("wheel", (event) => {
  direction = Math.sign(event.deltaY) || direction;
  takeOver();
}, { passive: true });
window.addEventListener("touchstart", () => {
  touching = true;
  takeOver();
}, { passive: true });
window.addEventListener("touchend", () => {
  touching = false;
  lastInput = performance.now();
}, { passive: true });
window.addEventListener("touchcancel", () => {
  touching = false;
}, { passive: true });
window.addEventListener("scroll", () => {
  const y = window.scrollY;
  if (!tween) {
    if (Math.abs(y - lastY) > 0.5) direction = Math.sign(y - lastY);
    lastInput = performance.now();
  }
  lastY = y;
}, { passive: true });

// ---- moving between stations without scrolling
let handheldActive = false;

window.addEventListener("keydown", (event) => {
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  const focus = document.activeElement;
  const typing = focus && focus !== document.body && focus.tagName !== "CANVAS" && event.key !== "PageDown" && event.key !== "PageUp";
  if (typing) return;
  const here = Math.round(position());
  let to = null;
  if (event.key === "PageDown" || (event.key === " " && !event.shiftKey)) to = here + 1;
  else if (event.key === "PageUp" || (event.key === " " && event.shiftKey)) to = here - 1;
  else if (event.key === "Home") to = 0;
  else if (event.key === "End") to = last;
  else if (!handheldActive && event.key === "ArrowDown") to = here + 1;
  else if (!handheldActive && event.key === "ArrowUp") to = here - 1;
  if (to === null) return;
  event.preventDefault();
  glide(to);
});

links.forEach((link, i) => {
  link.addEventListener("click", (event) => {
    event.preventDefault();
    link.blur();
    glide(i);
  });
});

// Tabbing into a station brings it into view.
stations.forEach((station, i) => {
  station.addEventListener("focusin", () => {
    if (Math.round(position()) !== i) glide(i);
  });
});

function markStation(i) {
  links.forEach((link, n) => {
    if (n === i) link.setAttribute("aria-current", "true");
    else link.removeAttribute("aria-current");
  });
  stations.forEach((station, n) => station.classList.toggle("is-here", n === i));
  const hash = i === 0 ? location.pathname + location.search : "#" + stations[i].id;
  history.replaceState(null, "", hash);
}

// ---- the plain repo list (for assistive tech, and when WebGL is missing)
function fillRepoList(repos) {
  repoList.replaceChildren(
    ...repos.map((repo) => {
      const item = document.createElement("li");
      const link = document.createElement("a");
      link.href = repo.url;
      link.target = "_blank";
      link.rel = "noopener";
      // with the handheld on screen this list is only for screen readers
      link.tabIndex = document.documentElement.classList.contains("no-gl") ? 0 : -1;
      const name = document.createElement("span");
      name.className = "key";
      name.textContent = repo.name;
      const about = document.createElement("span");
      about.className = "value";
      about.textContent = repo.description || (repo.language ? repo.language.toLowerCase() : "no description yet");
      link.append(name, about);
      item.append(link);
      return item;
    })
  );
}

// ---- start
async function start() {
  try {
    await Promise.all([document.fonts.load('22px "Departure Mono"'), document.fonts.load('44px "Departure Mono"')]);
  } catch {
    // the fallback monospace will do
  }

  let field;
  try {
    field = createField(document.getElementById("field"), { reduced });
  } catch (error) {
    console.warn("ASCII field unavailable, showing plain text instead.", error);
    document.documentElement.classList.add("no-field");
    field = { resize() {}, draw() {}, setQuiet() {}, setTheme() {} };
  }
  const ui = createScreens({ compact: window.innerWidth < 760 });

  // light or dark: the page, the character field and the handheld's screens
  const root = document.documentElement;
  const themeSwitch = document.querySelector(".theme");
  const setTheme = (light, remember) => {
    root.dataset.theme = light ? "light" : "dark";
    const next = light ? "Switch to dark theme" : "Switch to light theme";
    themeSwitch.setAttribute("aria-pressed", String(light));
    themeSwitch.setAttribute("aria-label", next);
    themeSwitch.title = next;
    document.querySelector('meta[name="theme-color"]').content = light ? "#ffffff" : "#000000";
    field.setTheme(light);
    ui.setTheme(light);
    if (remember) {
      try {
        localStorage.setItem("theme", light ? "light" : "dark");
      } catch {
        // private mode: the choice lasts for this visit only
      }
    }
  };
  setTheme(root.dataset.theme === "light", false);
  themeSwitch.addEventListener("click", () => setTheme(root.dataset.theme !== "light", true));

  let handheld = null;
  try {
    const { createHandheld } = await import("./handheld.js");
    handheld = createHandheld(document.getElementById("gl"), ui, { reduced });
  } catch (error) {
    console.warn("3D view unavailable, showing the plain list instead.", error);
    document.documentElement.classList.add("no-gl");
  }

  loadSnapshot()
    .catch(() => [])
    .then((snapshot) => {
      if (snapshot.length) {
        ui.setRepos(snapshot);
        fillRepoList(snapshot);
      }
      return loadLive();
    })
    .then((live) => {
      ui.setRepos(live);
      fillRepoList(live);
    })
    .catch(() => {
      // offline or rate limited: the snapshot stays
    });

  const music = createMusic(document.querySelector(".now"));

  measure();
  const wanted = stations.findIndex((s) => "#" + s.id === location.hash);
  glide(wanted > 0 ? wanted : 0, true);

  // stars keep clear of the contact text once it has landed
  const card = contact.querySelector(".card");
  const quietCard = { x: 0, y: 0, w: 0, h: 0, amount: 0 };
  const placeQuiet = () => {
    Object.assign(quietCard, { x: card.offsetLeft, y: card.offsetTop, w: card.offsetWidth, h: card.offsetHeight });
  };
  placeQuiet();
  field.setQuiet([quietCard]);

  // the visit counter rolls up when the contact page first lands
  const visits = contact.querySelector(".visits");
  const odometer = createOdometer(visits.querySelector(".odometer"), { reduced });
  let visitCount = null;
  let rolled = false;
  const rollVisits = () => {
    if (rolled || visitCount === null || stationNow !== last) return;
    rolled = true;
    odometer.roll(visitCount);
  };
  countVisit().then((value) => {
    if (value === null) return; // the service did not answer: no counter
    visitCount = value;
    visits.hidden = false;
    rollVisits();
  });

  let stationNow = -1;
  let smoothP = position();
  let previousP = smoothP;
  let velocity = 0;
  let before = performance.now();

  window.addEventListener("resize", () => {
    const here = Math.round(position());
    measure();
    field.resize();
    if (handheld) handheld.resize();
    ui.remeasure(window.innerWidth < 760);
    placeQuiet();
    glide(here, true);
  });

  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - before) / 1000);
    before = now;

    if (tween) {
      const k = clamp((now - tween.start) / tween.ms, 0, 1);
      const y = tween.from + (tween.to - tween.from) * easeInOut(k);
      window.scrollTo(0, y);
      if (k >= 1) tween = null;
    } else if (!touching && now - lastInput > 150) {
      settle();
    }

    const p = position();
    smoothP += (p - smoothP) * (reduced ? 1 : 1 - Math.exp(-dt * 14));
    if (Math.abs(p - smoothP) < 0.0004) smoothP = p;
    velocity += ((smoothP - previousP) / Math.max(dt, 0.001) - velocity) * 0.2;
    previousP = smoothP;

    const nearest = Math.round(smoothP);
    const resting = Math.abs(smoothP - nearest) < 0.004;
    if (resting && nearest !== stationNow) {
      stationNow = nearest;
      markStation(nearest);
      rollVisits();
    }
    handheldActive = !!handheld && resting && nearest === 1;

    // the menu and the pages' own layers wait until the tunnel has been flown
    const arrived = field.draw(now / 1000, smoothP, velocity);
    if (!(arrived < 0.9)) root.classList.remove("intro");
    if (!(arrived < 1)) music.start();
    if (handheld) {
      handheld.setActive(handheldActive);
      handheld.update(now, smoothP, dt);
    }

    // the contact page flies in from depth and lands flat
    const e = clamp((smoothP - 1.52) / 0.48, 0, 1);
    quietCard.amount = reduced ? clamp((smoothP - 1.5) * 2, 0, 1) : e * e;
    if (reduced) {
      contact.style.transform = "none";
      contact.style.opacity = String(clamp((smoothP - 1.5) * 2, 0, 1));
    } else if (e >= 1) {
      contact.style.transform = "none";
      contact.style.opacity = "1";
    } else {
      const k = 1 - easeOut(e);
      contact.style.transform = `translate3d(0, ${k * 16}vh, ${-k * 2200}px) rotateX(${k * 64}deg)`;
      contact.style.opacity = String(clamp(e * 1.8, 0, 1));
    }
    contact.style.visibility = e > 0 || (reduced && smoothP > 1.5) ? "visible" : "hidden";

    // the plain list stands in for the handheld when there is no WebGL
    if (!handheld) {
      const near = clamp(1 - Math.abs(smoothP - 1) * 2.5, 0, 1);
      stations[1].style.opacity = String(near);
      stations[1].style.visibility = near > 0 ? "visible" : "hidden";
    } else {
      stations[1].style.opacity = String(clamp(1 - Math.abs(smoothP - 1) * 12, 0, 1));
    }

    hint.style.opacity = String(clamp(1 - smoothP * 14, 0, 1));
  }
  requestAnimationFrame(frame);
}

start();
