# Printable Mazes Studio — 3D-Printable Flat Maze & Tracing Stylus STL Generator

Browser-based 3D STL maze and tracing stylus generator built with Three.js, ClipperLib, and JSZip. Design and generate flat mazes with customizable features and export them as STL files for 3D printing.

## Live App
Once GitHub Pages finishes deploying, the generator is hosted at:
**https://jjnguy.github.io/printable-mazes/**

## Features
- **Square Long-Winding Mazes:** Generate deterministic seeded square mazes (50–210 mm, 5–32 cells) with a multi-tendril backtracker, anti-stub scoring, short-stub grafting for extended dead-ends, and fixed print-tuned wall dimensions (1.6 mm inner walls, 2.2 mm outer rim, 2.0 mm base floor, 4.0 mm wall height).
- **Hybrid Debossed QR Code Share Link:** Optionally embed a scannable QR code linking right back to the maker website with the exact maze configuration (`?m=...`, seed & maze options only — excludes stylus and chain): debossed flat into the **bottom face** on 1-sided mazes (zero extra width, large modules) or etched **vertically into a slightly thickened (+1.0 mm) left side wall** on 2-sided mazes. Exports a separate `part_qr_inlay.stl` for contrasting AMS/MMU prints.
- **Central Star Sanctuary Goal:** Every maze leads to a symmetric single-door central star sanctuary (raised 5-pointed star floor badge on standard mazes, carved Star Window roof on captive-ball/2-sided mazes) with bottom-center or bottom-left corner entrance placement.
- **Print-in-Place Captive Rolling Ball & 2-Sided Mode:** Optional captive ball with fixed 0.22 mm Z-gap, support-free 45° retaining lip, constant-width slot, Star Window roof, **Side-A-only Start Arrow nestling pocket with stepped floor divot** (ball prints right in front so it dislodges cleanly), and coupled 2-sided flip mazes with 1–6 square transfer chutes.
- **Matching Auto-Fitted Tracing Stylus & Optional Tether Chain:** Generate a matching support-free stylus (kept locally in the app/exports, excluded from QR/share URLs) and optional one-pass Hopf-linked tether chain.
- **Preview-Only 3D Solution Path Ribbon:** Visualize the solution path of the maze.
- **5 Filament Palettes, Layer Color-Swap Preview:** Choose from 5 color palettes and preview color swaps.
- **100-Step Persisted Undo/Redo:** Easily undo or redo up to 100 steps.
- **Shareable ?c=... URLs:** Share your maze design with others using compact URLs.
- **Export Options:** Export the maze as STL, the stylus as STL, or a full set multi-color ZIP with PRINT_MANIFEST.txt for pause-at-height swaps & Bambu AMS / Prusa MMU setups.

## Local Development
To run the application locally, execute the following command in the terminal:
```powershell
.\serve.ps1
```
This will start a local server at `http://localhost:8767/`.

## License
Licensed under the **GNU General Public License v3.0 (GPL-3.0)** — see [LICENSE](LICENSE) for full details.