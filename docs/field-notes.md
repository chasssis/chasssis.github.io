# Field notes — original on-page copy (archived)

This was the section copy displayed on the demo before it became the portfolio
landing page. Preserved here per request; not rendered anywhere.

## Header
- Brand: `FIELD SIGNAL`
- Center: `N 35.1495° / W 90.0490°` (removed for opsec — Memphis coordinates)

## № 001 — LUMINANCE (hero)
> Every surface **is a signal.**
>
> scroll to descend ↓

## № 002 — THE SOURCE
> **The scene is real geometry,**
>
> lit and rotating at sixty frames a second. Nothing here is a video.
> A knot of triangles catches a key light and an amber rim,
> and the renderer writes what it sees into an offscreen texture.

## № 003 — THE GRID
> **Then the screen becomes a grid.**
>
> A fragment shader divides the viewport into cells. Each cell samples
> the scene once, measures its brightness, and swaps itself for a
> character — dense glyphs where the light is, thin ones in shadow.

## № 004 — THE DESCENT
> **The camera falls toward the valley,**
>
> and the ground is a plane of sine waves pretending to be hills.
> Scroll position drives everything you see — the dolly, the rotation,
> even how coarse the glyph grid is — through one scrubbed timeline.

## № 005 — END OF TRANSMISSION
> **Read the light, write the glyph.**
>
> lenis · gsap scrolltrigger · three.js · one fragment shader

## How the 4D Penrose triangle works (implementation notes)

The Penrose triangle is impossible in 3D because following the beams around
the loop accumulates a depth mismatch of `L·(1,1,1)` — the loop can't close.
The classic sculpture trick: leave the loop open (three beams along x, y, z)
and view it orthographically along `(1,1,1)`, where the gap projects to zero.

The 4D version closes the loop for real. Decompose each vertex into its
depth along the view axis `d=(1,1,1)/√3` and everything perpendicular. The
depth climbs linearly around the loop (total `H = L√3`); replace that climb
with a circle of radius `R = H/2π` in the (depth, w) plane. The loop now
genuinely closes through the 4th dimension — no cut, no gap — and projecting
out `w` from the aligned view reproduces the drawing exactly.

Scroll scrubs a 4D rotation mixing `w` with the screen axes: the hidden
closure circle leaks into visible space and the triangle untwists into a
smooth loop, then re-seals (mirrored) at rotation π.