# jiraffe's pictures

- `banner.png`: the README's banner (2560×800, shown at 1280×400).
- `social-preview.png`: the repository's social preview (1280×640). Upload it in the repository's
  Settings → General → Social preview.
- `icon.png`: the app icon (1024×1024, transparent corners). The page's favicon is this icon at 32×32, inlined in
  `src/ui/index.html`: `sips -Z 32 icon.png --out fav.png`, then base64.

Made from:

- `giraffe.py`: the giraffe, a Blender scene rendered with Cycles to `peek.png` (transparent background). It is a
  realistic head and neck, bent down to look at what is in front of it, with fur, a ragged mane, tufted ossicones,
  lashes and a reticulated coat: `Blender -b --factory-startup --python giraffe.py -- "$PWD/peek.png" 1400 160`. The
  last number is the samples; 24–48 is enough for a quick look.
- `card.html`: the giraffe peeking from behind a board (on the icon, one card) at a card that lacks fields, and the
  text. Use `?layout=social`, `?layout=banner` or `?layout=icon`.
- `shoot.mjs`: shoots every layout with headless Chrome at its exact size: `node shoot.mjs`.
