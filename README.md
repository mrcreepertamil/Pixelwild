# Pixelwild

A 2D sandbox game that will evolve into a reusable game engine.

## Run it

Open the repository in GitHub Codespaces and start a simple local web server, or use the Live Server extension. Open `index.html` through that server (ES modules need a web server; opening the file directly may not work).

## Controls

- **A / D** or **← / →** — move
- **Space**, **W**, or **↑** — jump
- **1–4** — select a block
- **Left-click** — mine a block
- **Right-click** — place the selected block
- Use the on-screen buttons on touch devices.

World saves are stored in the browser's local storage on the device where you play.

## Project structure

- `index.html` — browser entry point and interface structure
- `style.css` — presentation
- `main.js` — browser input, Three.js rendering, UI and bridge to the engine\n- `engine/pixelwild_core.cpp` — C++ gameplay core compiled to WebAssembly\n- `data/game.json` — JSON block registry, hotbar and world/time settings\n- `build/pixelwild_core.js` and `.wasm` — generated WebAssembly runtime (built by GitHub Actions)

The C++ core is compiled to WebAssembly by `.github/workflows/build-wasm.yml`. Its current migrated systems include camera-relative movement vectors, vertical movement physics, deterministic terrain height/hash and day-cycle ticking. Three.js rendering, browser input, raycasting and localStorage integration remain in JavaScript as the browser adapter; JSON defines the block registry and world settings. If the generated WASM bundle is not available yet, the prototype temporarily uses its JavaScript compatibility path.

## Deployment

The repository is connected to Cloudflare Pages. The `main` branch is configured as the production branch, and Pages serves the static files from the repository root.
