// The visit counter: a row of number wheels that roll up to the count, like
// the hit counters of old home pages. The count itself is kept by a small
// public counting service (see config.js); a visit is one browser session,
// so reloading does not add to it.

import { config } from "./config.js";

// Resolves to the number of visits so far, this one included, or to null
// when the service cannot be reached.
export async function countVisit() {
  const { service, namespace, key, start = 1 } = config.counter || {};
  if (!service || !namespace) return null;
  // previews on your own machine keep a count of their own
  const local = /^(localhost|127\.|\[::1\]|$)/.test(location.hostname);
  const name = local ? key + "-dev" : key;
  let counted = false;
  try {
    counted = sessionStorage.getItem("visit-counted") === name;
  } catch {
    // no session storage: every load counts
  }
  try {
    let response = await fetch(`${service}/${counted ? "get" : "hit"}/${namespace}/${name}`, { cache: "no-store" });
    if (response.status === 404 && counted) response = await fetch(`${service}/hit/${namespace}/${name}`, { cache: "no-store" });
    if (!response.ok) return null;
    const value = Number((await response.json()).value);
    if (!Number.isFinite(value)) return null;
    try {
      sessionStorage.setItem("visit-counted", name);
    } catch {
      // see above
    }
    return value + start - 1;
  } catch {
    return null;
  }
}

// Builds the wheels inside el. roll(value) turns them from where they are
// to value; each wheel moves only while the one to its right passes 9.
export function createOdometer(el, { places = 6, reduced = false } = {}) {
  el.textContent = "";
  const strips = [];
  for (let i = 0; i < places; i++) {
    const wheel = document.createElement("span");
    wheel.className = "wheel";
    const strip = document.createElement("span");
    strip.className = "strip";
    strip.textContent = "0\n1\n2\n3\n4\n5\n6\n7\n8\n9\n0";
    wheel.append(strip);
    el.append(wheel);
    strips.unshift(strip); // strips[0] is the units wheel
  }

  let shown = 0;
  let frame = 0;
  function show(value) {
    shown = value;
    strips.forEach((strip, i) => {
      const x = value / 10 ** i;
      const whole = Math.floor(x);
      const lead = 10 ** -i; // the part of a step during which this wheel is turning
      const turn = Math.max(0, (x - whole - (1 - lead)) / lead);
      strip.style.transform = `translateY(${(-((whole % 10) + turn) * 100) / 11}%)`; // eleven lines in a strip
    });
  }
  show(0);

  return {
    roll(value, seconds = 2.6) {
      cancelAnimationFrame(frame);
      el.setAttribute("aria-label", String(value));
      if (reduced || seconds <= 0) return show(value);
      const from = shown;
      const start = performance.now();
      const step = (now) => {
        const k = Math.min(1, (now - start) / (seconds * 1000));
        const eased = 1 - Math.pow(1 - k, 4);
        show(k >= 1 ? value : from + (value - from) * eased);
        if (k < 1) frame = requestAnimationFrame(step);
      };
      frame = requestAnimationFrame(step);
    },
  };
}
