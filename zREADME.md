# NEON X-O — Arcade Tic-Tac-Toe

A responsive, zero-build HTML5 Tic-Tac-Toe game built with vanilla HTML5, CSS3, modular JavaScript, Web Audio API sound synthesis, and **Playgama Bridge SDK** integration.

## Project Structure

- `index.html` — Main HTML shell, menu, scoreboard, 3×3 board, end-of-round modal, and Playgama Bridge SDK script
- `style.css` — Dark-neon arcade theme, zero-scroll `100dvh` responsive layout, SVG mark & win-line animations, `touch-action: manipulation`
- `game.js` — Game state controller, Playgama Bridge lifecycle/ads/storage integration, and undo logic
- `ai.js` — AI opponent (`easy` random, `medium` 50% smart/50% random, `hard` unbeatable Minimax with alpha-beta pruning)
- `sound.js` — Zero-asset Web Audio API sound synthesizer with user mute persistence and ad-focus auto-muting

## Local Testing

Open `index.html` directly in any modern browser or serve the directory over a static HTTP server:

```bash
npx serve .
```

When opened offline or outside a Playgama portal (`window.bridge` undefined), the game safely falls back to local mode with `localStorage` score persistence and immediate Undo support.

## Packaging for Playgama Upload

Playgama requires `index.html` to be located directly at the **root** of the `.zip` archive (not nested inside an outer folder).

Include only the runtime files:
- `index.html`
- `style.css`
- `game.js`
- `ai.js`
- `sound.js`

### Option 1: Windows PowerShell

Run from inside the project directory (`d:\game`):

```powershell
Compress-Archive -Path index.html, style.css, game.js, ai.js, sound.js -DestinationPath neon-xo-playgama.zip -Force
```

### Option 2: macOS / Linux Terminal

Run from inside the project directory:

```bash
zip -r neon-xo-playgama.zip index.html style.css game.js ai.js sound.js
```

### Option 3: Windows Explorer / Finder

1. Open the project folder so you can see `index.html` directly.
2. Select `index.html`, `style.css`, `game.js`, `ai.js`, and `sound.js` (do **not** select the parent folder).
3. Right-click the selected files → **Compress to... → ZIP file** (or **Send to → Compressed (zipped) folder**).
4. Upload the resulting `.zip` file to the Playgama Developer Portal and verify with the Playgama Bridge test environment.
