# chassis

Personal site, in black and white. Three stations on one page: the wordmark in
a field of ASCII stars and Y2K icons, a chrome handheld that shows my GitHub
repos, and a contact plaque with chrome links and a visit counter.
Scrolling flies between stations in 3D; when you stop, the page settles flat.
The disc in the corner switches between the dark theme and a light one, and the
choice is remembered.

No build step. Serve the folder with any static server:

    python -m http.server 8137

## Where things are

- `js/config.js`: GitHub username, pinned repos, hidden repos, the visit counter, the music
- `js/field.js`: the ASCII renderer (stars, icons, chrome lettering) and the
  fly-through; where each icon sits is near the top of its `main()`
- `assets/icons/*.svg`: the contact marks; `css/site.css` cuts them out of chrome
- `js/counter.js`: the visit counter and its number wheels
- `js/music.js`: the looping track (set in `js/config.js`) with its mute button and volume slider
- `assets/icons/y2k.png`: the icons, baked for the renderer by
  `tools/bake_icons.py` from the pictures in `reference/noun-y2k/picked/`
- `credits.html`: who made what
- `js/handheld.js`: the 3D handheld and its buttons
- `js/screens.js`: what the handheld's two screens show
- `js/main.js`: scrolling, stations, start-up
- `data/repos.json`: snapshot of the repo list, used until the live GitHub
  request answers (and when it cannot)

## Credits

- Typefaces: Michroma by Vernon Adams for the page, Departure Mono by Helena
  Zhang for the character art and the handheld's screens; both SIL Open Font
  License (`assets/fonts/OFL-Michroma.txt`, `assets/fonts/OFL.txt`)
- three.js, MIT License (`vendor/three/LICENSE`)
- Icons from the Noun Project (CC BY 3.0) by Lailatul Fauziah, Wawan Waluyo,
  Zainul Abidin, Hamim Jazuli, Dwi Yanti and Ferifrey; the full
  list with links is in `credits.html`
- Pointer: Ccrosshair by morten8035, from RW-Designer (CC BY)
- Brand marks: outlines from Simple Icons (CC0); the marks themselves are
  trademarks of their owners
- Visit count kept by Abacus (abacus.jasoncameron.dev)
