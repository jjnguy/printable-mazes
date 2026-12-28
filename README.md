# Printable Mazes Studio — 3D-Printable Flat Maze & Tracing Stylus STL Generator

Browser-based 3D STL maze and tracing stylus generator built with Three.js, ClipperLib, and JSZip. Design and generate flat mazes with customizable features and export them as STL files for 3D printing.

## Live App
Once GitHub Pages finishes deploying, the generator is hosted at:
**https://jjnguy.github.io/printable-mazes/**

## Features
- **Rectangular & Circular (Polar) Mazes:** Generate deterministic seeded mazes with a Long-Winding algorithm (multi-tendril backtracker with anti-stub scoring and short-stub grafting for extended dead-ends) and optional loop braiding.
- **Two Goal Modes:** Choose between a Central Star Sanctuary (symmetric raised 5-pointed star inside a single-door chamber) or a Second Outer Exit.
- **Full Physical Customization:** Adjust maze dimensions (width/depth/diameter 50–210 mm), complexity/rings, wall height, wall thickness, extra outer rim strength, base floor thickness, rounded or crisp square wall corners, optional hanging/tether eyelets, and flanking Start/Finish badges outside corridors.
- **Matching Auto-Fitted Tracing Stylus STL Generator:** Generate a tracing stylus in two support-free print modes (Flat-Print Pencil Wand with optional 4 mm string tether eyelet, or Upright Turned Lathe Stylus) with live corridor clearance metrics.
- **Print-in-Place Captive Rolling Ball:** Optional toggleable ball with configurable release Z-gap, support-free 45° upper retaining lip, a single central doorway into the open Star goal, auto-fitted stylus slot, and separate `part4_captive_ball.stl` export for AMS/MMU multi-color prints.
- **Print-in-Place Tether Chain:** A thin 6.0 mm wide, support-free Hopf-linked chain connecting the maze and stylus in one pass, with configurable length and link clearance gap, one-pass footprint indicator, and multi-part ZIP exports.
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