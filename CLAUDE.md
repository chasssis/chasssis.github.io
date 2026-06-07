# chasssis.github.io — Portfolio Site

Static personal portfolio deployed to GitHub Pages at chasssis.github.io.

## Structure
```
index.html          main site
css/css.css         all styles
js/main.js          scroll reveals, theme toggle, footer year
play/               v1 of the site (kept as a nostalgia link in the footer)
favicon.ico
CNAME               custom domain config
```

## Stack
Vanilla HTML/CSS/JS — no build step, no framework, no npm. Fonts are Inter (body) and JetBrains Mono (brand/code accents), loaded from Google Fonts.

## Known placeholders still in index.html
- Line 88: `"placeholder — swap in your own bio"` note in the about section
- Line 112: `[your city]` in the facts aside

## Rules
- No frameworks, no dependencies, no build system — must stay deployable directly from GitHub Pages
- Test JS changes by opening `index.html` in a browser; no dev server needed
- Don't add npm, bundlers, or anything that requires a build step
