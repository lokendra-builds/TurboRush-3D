# Turbo Rush

**A free 3D car racing game that runs in your browser.** Race AI rivals on 5 tracks, in clear weather or rain, earn prize money, buy and upgrade 9 cars, and win a five-championship career. It is built with three.js, and there is nothing to install for players.

![Turbo Rush: racing on the snowy Alpine Pass](public/og-image.jpg)

## Screenshots

| | |
|---|---|
| ![Main menu with the Ox Coupe on the showroom turntable](docs/screenshots/main-menu.jpg) | ![Garage showroom](docs/screenshots/garage.jpg) |
| **Main menu**: cash, driver level, career | **Garage**: buy, paint and upgrade cars |
| ![Green Valley Ring start/finish straight with grandstands](docs/screenshots/green-valley.jpg) | ![Neon City night street circuit](docs/screenshots/neon-city-night.jpg) |
| **Green Valley Ring**: day circuit | **Neon City**: night street circuit with a slipstream |
| ![Neon City in the rain with tyre spray](docs/screenshots/neon-city-rain.jpg) | ![Alpine Pass snowy mountain road](docs/screenshots/alpine-pass.jpg) |
| **Rain**: wet road, spray, less grip | **Alpine Pass**: snowy mountain road |
| ![Forest Rally gravel stage](docs/screenshots/forest-rally.jpg) | ![Cockpit camera on Sunset Canyon](docs/screenshots/cockpit.jpg) |
| **Forest Rally**: off-road gravel | **Cockpit camera**: Sunset Canyon |

A 34-second gameplay video is in [`media/turbo-rush-v2.mp4`](media/turbo-rush-v2.mp4).

## Run it

```bash
npm install      # first time only
npm run dev      # then open the printed http://localhost:... link
```

Production build: `npm run build` (output in `dist/`, serve it with any static web server, e.g. `npx vite preview`).

## How to play

| Key | Action |
|---|---|
| W / ↑ | Throttle |
| S / ↓ | Brake / reverse |
| A D / ← → | Steer |
| Shift | Nitro |
| Space | Handbrake (drift) |
| C | Change camera (chase far → chase near → hood → cockpit on cars with an interior) |
| R | Put the car back on the track |
| Esc | Pause |

**Controller (Xbox / PlayStation, standard mapping):** RT gas, LT brake, left stick steer (analog), A or B handbrake, X or bumpers nitro, Y camera, View reset, Start pause. In menus: d-pad or stick to move, A select, B back.

Menus work with the keyboard too: arrows move, **Enter** selects, **Esc** goes back. Phones and tablets get on-screen buttons.

## Game content

- **Money:** you start with **$100,000**. Prize depends on finishing position × difficulty × track (fastest lap gives a bonus).
- **Cars (9), all realistic 3D models, classes D → S:**
  - Ox Coupe (free starter), Volt GT, Zenith X, Lumen EV, Shade, Kestrel KR, Inferno, Goblin V12, Aurora Concept.
  - The code-built cars from earlier versions are no longer in the garage; a save that had one selected switches to the Ox Coupe.
  - Every car has 4 upgrades with 5 levels each: Engine, Tyres, Handling, Nitro.
  - Paint costs $300.
- **Tracks:**
  - *Green Valley Ring*: circuit, daytime.
  - *Sunset Canyon*: circuit, sunset.
  - *Forest Rally*: **off-road** gravel stage with hills, jumps, loose grip and dust.
  - *Neon City*: **night** street circuit with lit skyscrapers, neon signs, an elevated railway and headlights.
  - *Alpine Pass*: snowy mountain road climbing 38 m, with pines and rock faces.

  Filter tracks by type on the track screen.
- **Weather:** CLEAR or RAIN (on any track). Rain brings falling rain, a wet glossy road, tyre spray, 15% less grip and rain sound.
- **Career:** five championships (D Cup → S Legends), 4 events each, points 25/18/15/12, podium with trophies, cash prizes and unlocks. Driver XP and levels; lap records per track.
- **AI:** racing line, four driver personalities (aggressive, consistent, defensive, late-braker), overtaking and defending, slipstream (up to +12% top speed in a tow); HUD shows SLIPSTREAM and rival chatter.
- **Graphics:** set in Settings: Low, Medium, High or Ultra. Ultra adds ambient occlusion. If a race keeps running below ~28 fps, the game lowers quality automatically.
- **Sound:** engine built from recorded samples, plus effects and light background music. Sound effects and music have separate volume sliders.

Progress is saved in the browser (localStorage). *Settings → Reset save* starts over.

## Project layout

| File | What it does |
|---|---|
| `src/main.js` | Screens, menus, game loop, keyboard menus, auto quality |
| `src/race.js` | One race: grid, countdown, laps, positions, effects, finish |
| `src/track.js` | Track definitions and building (road, terrain, scenery) |
| `src/carPhysics.js` | Arcade driving model, hills and jumps, collisions |
| `src/carModel.js` | Loader/normaliser for the realistic glTF cars (wheels, paint, lights, LOD); legacy code-built car generator |
| `src/ai.js` | AI drivers |
| `src/economy.js` | Car list, prices, upgrades, rewards, save game |
| `src/assets.js` | HDRI, texture and model loading; credits list |
| `src/graphics.js` | Renderer, post-processing, sky/lighting |
| `src/garage.js` | 3D showroom |
| `src/audio.js` | Engine sound, effects, music |
| `src/hud.js` | Speedometer, lap/position, minimap, slipstream badge |
| `src/input.js` | Keyboard, touch buttons and gamepad |
| `src/career.js` | Championships, points, XP, lap records |
| `src/weather.js` | Rain, wet track, headlights |

## Adding a realistic car

1. Put the `.glb` in `public/assets/models/`.
2. Add an entry to `MODEL_FILES` in `src/assets.js`:
   - which node names are wheels;
   - which material is the paint;
   - what to hide.
3. Add the car to `CARS` in `src/economy.js` with `shape: '<your id>'`.
4. Add a credit to `CREDITS` (`src/assets.js`) and to `CREDITS.md`. CC-BY models must be credited.

## Publishing on the web (SEO and AI search)

The game already ships with what search engines and AI assistants look for:

| File | Purpose |
|---|---|
| `index.html` `<head>` | Title, meta description, canonical, Open Graph / Twitter card, `VideoGame` JSON-LD |
| `about.html` | Crawlable guide: features, controls, cars, tracks, FAQ (`FAQPage` JSON-LD) |
| `public/og-image.jpg` | 1200×630 share image |
| `public/llms.txt` | Plain-text summary for LLM-based search (ChatGPT, Perplexity, Gemini…) |
| `robots.txt`, `sitemap.xml` | Generated at build time by the plugin in `vite.config.js` |
| `public/manifest.webmanifest` | Install as an app (PWA manifest, icons) |

Build with your real address so every URL is correct:

```bash
SITE_URL=https://your-domain.com npm run build   # then upload dist/
```

Then add the site to Google Search Console and Bing Webmaster Tools and submit `sitemap.xml`.

## Credits

See [CREDITS.md](CREDITS.md) or the in-game Credits screen.
