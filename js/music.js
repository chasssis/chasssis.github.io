// The site's music: one track from the site's own files, on a loop, from
// the moment the tunnel has been flown. Browsers keep a page silent until
// the visitor clicks or presses a key, so on most first visits it starts
// then. The speaker and the slider, top left, turn it off and set it.

import { config } from "./config.js";

function recall(name, fallback) {
  try {
    return localStorage.getItem(name) ?? fallback;
  } catch {
    return fallback;
  }
}

function remember(name, value) {
  try {
    localStorage.setItem(name, value);
  } catch {
    // private mode: the choice lasts for this visit only
  }
}

export function createMusic(bar) {
  const { file, volume = 0.35 } = config.music || {};
  if (!bar || !file) return { start() {} };
  const mute = bar.querySelector(".now-mute");
  const slider = bar.querySelector(".now-volume");

  const audio = new Audio(file);
  audio.loop = true;
  audio.preload = "none";
  audio.volume = Number(recall("volume", volume));
  slider.value = String(audio.volume);
  let muted = recall("muted", "") === "yes";
  let started = false;

  const play = () => {
    if (started && !muted) audio.play().catch(() => {}); // refused until the first click or key
  };
  const showMute = () => {
    const label = muted ? "Turn the music on" : "Mute the music";
    mute.setAttribute("aria-pressed", String(muted));
    mute.setAttribute("aria-label", label);
    mute.title = label;
  };
  showMute();
  bar.hidden = false;

  mute.addEventListener("click", () => {
    muted = !muted;
    remember("muted", muted ? "yes" : "");
    showMute();
    if (muted) audio.pause();
    else play();
  });
  slider.addEventListener("input", () => {
    audio.volume = Number(slider.value);
    remember("volume", slider.value);
    if (muted && audio.volume > 0) mute.click();
  });
  for (const gesture of ["pointerdown", "keydown"]) {
    window.addEventListener(gesture, () => audio.paused && play(), { passive: true });
  }

  return {
    start() {
      if (started) return;
      started = true;
      play();
    },
  };
}
