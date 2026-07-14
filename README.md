# FIELD SIGNAL — ASCII scroll 

A demo of the effects from sondaven.com, rebuilt from scratch:

1. **3D ASCII rendering** — a live Three.js scene (torus knot centerpiece + sine-wave
   terrain (full animated, scroll-interactive ASCII world) is rendered into an offscreen texture, then a fullscreen fragment
   shader divides the viewport into cells, samples the scene's luminance per
   cell, and replaces each cell with a glyph from a runtime-generated
   character atlas (` .':~+=o*%#@`, ordered dark → dense).
2. **Scroll-driven 3D** — Lenis smooth scroll + GSAP ScrollTrigger scrub one
   timeline that drives the camera dolly, object rotation, and even the glyph
   grid density (`uCell`) as you scroll. Text reveals use masked word spans.

How sondaven.com differs: their canvases play **pre-rendered videos** of 3D
scenes through the same kind of ASCII shader (uniforms like `u_gamma`,
`u_blackPoint`, `u_gridSize`), rather than rendering geometry live. Same
shader idea, different source texture.

## Run

```
python -m http.server 8741
```

then open http://localhost:8741/ — no build step, deps load from CDN with
SRI pins.

## Current Files

- `index.html` — sections + CDN scripts
- `style.css` — editorial theme (Instrument Serif / IBM Plex Mono), grain, reveal masks
- `main.js` — glyph atlas, ASCII shader, scene, scroll choreography

END GOAL - 

Integrate information/showcase into the ASCII world for a portfolio/intro personal site. Elements are to be tastefully revealed slong the scrolling journey, and must not visually take away from the main art pieces of the site. 

Desireables:
-space for a ~300-400 word bio
-space for contact piece
-showcase for homelabs
-showcase of Netrecon with a visual animation that exaplins it