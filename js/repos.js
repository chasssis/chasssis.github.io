// Repo data: a snapshot that ships with the site, then a live refresh from
// the GitHub API when it is reachable. The snapshot keeps the handheld
// working offline and when the API's anonymous rate limit runs out.

import { config } from "./config.js";

const CACHE_KEY = "repos:" + config.user;
const CACHE_MS = 10 * 60 * 1000;

function tidy(list) {
  return list
    .filter((r) => !r.fork && !config.hidden.includes(r.name))
    .map((r) => ({
      name: r.name,
      description: (r.description || "").trim(),
      url: r.html_url,
      homepage: (r.homepage || "").trim(),
      language: r.language || "",
      stars: r.stargazers_count || 0,
      pushed: r.pushed_at,
      created: r.created_at,
      archived: !!r.archived,
      clone: r.html_url + ".git",
    }));
}

export async function loadSnapshot() {
  const res = await fetch("data/repos.json");
  if (!res.ok) throw new Error("snapshot " + res.status);
  return tidy(await res.json());
}

export async function loadLive() {
  try {
    const cached = JSON.parse(sessionStorage.getItem(CACHE_KEY) || "null");
    if (cached && Date.now() - cached.at < CACHE_MS) return cached.list;
  } catch {
    // unreadable cache: fall through to the network
  }
  const res = await fetch(`https://api.github.com/users/${config.user}/repos?per_page=100&sort=pushed`, {
    headers: { Accept: "application/vnd.github+json" },
  });
  if (!res.ok) throw new Error("github " + res.status);
  const list = tidy(await res.json());
  try {
    sessionStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), list }));
  } catch {
    // storage unavailable: nothing to do
  }
  return list;
}

export const SORTS = ["featured", "recent", "stars", "name"];

export function sortRepos(list, mode) {
  const byRecent = (a, b) => new Date(b.pushed) - new Date(a.pushed);
  const out = list.slice();
  if (mode === "recent") return out.sort(byRecent);
  if (mode === "stars") return out.sort((a, b) => b.stars - a.stars || byRecent(a, b));
  if (mode === "name") return out.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
  const rank = (r) => {
    const i = config.pinned.findIndex((n) => n.toLowerCase() === r.name.toLowerCase());
    return i === -1 ? config.pinned.length : i;
  };
  return out.sort((a, b) => rank(a) - rank(b) || byRecent(a, b));
}
