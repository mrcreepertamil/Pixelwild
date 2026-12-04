# Pixelwild

Pixelwild is a browser-first game player with a built-in 3D voxel sandbox. The original sandbox is preserved as the featured game, while the home screen now acts as a local game library.

## Play

Open the deployed site or serve the repository root with a local web server. The home page is the Pixelwild Player. Select **Play Pixelwild** to launch the built-in game.

## Add games

Use **Import HTML game** to add a self-contained `.html` or `.htm` game (up to 8 MB). Imported games are stored in this browser's IndexedDB library and can be launched from the player. Imported HTML runs in a sandboxed iframe; some games that depend on external files, server APIs, or special browser permissions may need to be packaged as a self-contained page to work.

The library is local to the browser and device. Clearing site data removes imported games.

## Project structure

- `index.html` — Pixelwild Player launcher and library
- `player.css` / `player.js` — player interface, IndexedDB library, HTML import and sandboxed runtime host
- `play.html` — preserved original Pixelwild 3D sandbox game
- `style.css` / `main.js` — original game presentation and gameplay runtime
- `engine/pixelwild_core.cpp` — C++ gameplay systems compiled to WebAssembly
- `data/game.json` — block registry and world/time configuration
- `build/pixelwild_core.js` and `.wasm` — generated WebAssembly runtime

## Built-in game controls

- **WASD** or arrow keys — move
- **Space**, **W**, or **↑** — jump
- **1–4** — select a block
- **Left-click** — mine
- **Right-click** — place
- Touch controls are available on mobile.

World saves for the built-in game remain in browser storage. Imported games are isolated from the parent player page in a sandboxed iframe.

## WebAssembly build

The `.github/workflows/build-wasm.yml` workflow compiles the C++ core with Emscripten when engine sources change.

## Deployment

The repository is configured for Cloudflare Pages with the `main` branch served from the repository root.
