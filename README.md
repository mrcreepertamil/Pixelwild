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
- `main.js` — main game entry point and current prototype systems

As Pixelwild grows, systems in `main.js` will be separated into reusable engine modules.

## Deployment

The repository is connected to Cloudflare Pages. The `main` branch is configured as the production branch, and Pages serves the static files from the repository root.
