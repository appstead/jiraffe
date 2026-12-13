# jiraffe's pictures

- `banner.png`: the README's banner (2560×800, shown at 1280×400).
- `social-preview.png`: the repository's social preview (1280×640). Upload it in the repository's
  Settings → General → Social preview.
- `icon.png`: the app icon (1024×1024, transparent corners). The page's favicon is this icon at 32×32, inlined in
  `src/ui/index.html`: `sips -Z 32 icon.png --out fav.png`, then base64.

Made from:

- `giraffe.py`: the giraffe, a Blender scene with patches shaped like cards (Chebyshev Voronoi). It is rendered with a
  transparent background, whole to `giraffe.png` and its head to `head.png`:
  `Blender -b --factory-startup --python giraffe.py -- "$PWD/giraffe.png" 1100 full`, then
  `… -- "$PWD/head.png" 1200 head`.
- `card.html`: the giraffe, a small board with the chips of what its cards lack, and the text. Use
  `?layout=social`, `?layout=banner` or `?layout=icon`.
- `shoot.mjs`: shoots every layout with headless Chrome at its exact size: `node shoot.mjs`.
