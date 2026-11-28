# Turbo Rush — Browser 3D Car Racing Game

High-graphics browser racing game (Three.js). Race against AI, earn money, upgrade your car.

## Decisions
- Tech: Three.js + Vite, plain JavaScript (ES modules)
- Gameplay: circuit racing, 3 laps, player vs 3 AI cars
- Economy: money by finishing position x difficulty x track multiplier
- Garage: per-car upgrades (Engine, Tyres, Handling, Nitro — 5 levels each), paint, buy new cars
- Save: browser localStorage
- Cars: procedurally modelled in code (no real brands / licensed models)

## Tasks
1. [x] Project setup (Vite + Three.js)
2. [x] Graphics engine — ACES tone mapping, physical sky + environment reflections, soft shadows, bloom, quality presets
3. [x] Race track — spline circuit, textured road, kerbs, barriers, grass/sand, trees/rocks, start gantry, grandstand, light poles, mountains
4. [x] Car model — clear-coat paint, glass, rims, emissive lights, spoiler, nitro flames
5. [x] Car physics — arcade drive model: throttle, brake, steering, drift, off-road slowdown, wall bounce
6. [x] Camera + effects — chase cam, speed FOV, shake, tire smoke, sparks, nitro
7. [x] AI opponents — racing line following, corner braking, rubber-banding, nitro
8. [x] Race system — grid, countdown, laps, positions, wrong-way, finish, HUD + minimap
9. [x] Money + garage — rewards, upgrades, paint, car purchase, saving
10. [x] Menus — main menu, track/difficulty select, garage, pause, results, settings
11. [x] Sound — synthesized engine, nitro, skid, crash, countdown beeps
12. [x] Testing + polish

## Controls
W/↑ throttle · S/↓ brake/reverse · A/D or ←/→ steer · Shift nitro · Space handbrake (drift) · R reset car · C camera · Esc pause

## Run
```
npm install
npm run dev      # open the printed localhost URL
npm run build    # production build in dist/
```

## Verified (headless Chrome)
- Menu, garage, track select, countdown, racing, results render without console errors
- Full 1-lap autopilot race on both tracks: lap counting, finish order, prize ($1,170 for 4th on Canyon/Hard) and results screen
- Buy car + upgrades + paint deduct the right money and persist after reload
- Track geometry: tightest corner radius > wall offset on both tracks (no folded barriers)

## Ideas for next
- More tracks (night/rain), more cars, lap-time leaderboard
- Real 3D car models (glTF, licensed CC0), engine sound samples
- Career mode / championships, daily rewards

---

# Phase 2 — "NFS / Forza jaisa look"

## Done
- [x] Real photographed skies (Poly Haven HDRI, CC0) for light + reflections
- [x] Real PBR textures for asphalt, grass, sand (Poly Haven, CC0)
- [x] 8 procedural cars with classes D→S, garage badges
- [x] $100,000 starting cash (old saves topped up once)
- [x] Realistic glTF car "Aurora Concept" (full interior) — wheels auto-straightened & spin/steer
- [x] Light background music (procedural, separate Music volume, quieter during races)
- [x] Car detail pass (lights, grille, diffuser, rims), cinematic post-FX, Ultra quality (AO)

## To do (in order)
1. [x] Road bug (ground was 2 huge triangles; also fixed black frames from Inf/NaN in HDR): from the low chase camera the asphalt sometimes looks like sand/grass  *(agent investigating)*
2. [x] Find more realistic free cars: 4 accepted + Aurora (CC-BY), see CREDITS.md
3. [x] Add the found cars: Ox Coupe, Zenith X, Kestrel KR, Goblin V12 (lazy-loaded, hard AI uses them)
4. [x] Credits screen — CC-BY licence requires crediting model authors
5. [x] Performance: hide interiors / small parts on AI & distant cars; auto quality if FPS is low
6. [x] Player car reflects the real track (live environment reflection on the paint)
7. [x] Roadside realism: leaf-card trees + bark (Poly Haven tree models are 1.8M–17M polygons, too heavy for the browser)
8. [x] Camera & feel: hood/cockpit camera for realistic cars, speed effects check
9. [x] Full regression test: full races on Valley (1st, +$2,250) and Forest Rally (1st, +$3,850), garage buy/upgrade, keyboard menus, music — no console errors
10. [x] Update docs + final run instructions (README.md, CREDITS.md)
11. [x] Enhance the 8 code-built cars: curved sides (tumblehome), rounded nose/tail, tucked rocker panels
12. [x] Off-road track type (hills up to 18 m, jumps + landings, rally tape): "Forest Rally" dirt track, loose grip, bumps, dust; track-type filter (All / Circuit / Off-road)
13. [x] Keyboard menus: Enter selects, arrows move focus, Esc goes back

# Phase 3 — more realism
- [x] A. Real landscape HDRIs (distant hills/mountains are photographed) — remove fake cone mountains
- [x] B. Rolling terrain around circuits; dirt on slopes, grass on flats
- [x] C. Natural-looking grass (darker, thinner, less saturated)
- [x] D. All AI opponents + starter car use realistic models
- [x] E. Natural colour grade (+ softer sun glare, lighter dust); longer shadow range
- [x] F. Steel armco barriers on circuits
- [x] G. Every car is a realistic model: 9-car roster (4 new CC0 concept cars from unityfan777); procedural cars removed from the garage
- [x] H. Canyon rocks: smooth weathered boulders instead of faceted shards

# Phase 4 — "ek dam realistic cars"
- [x] Deep research report: reports/Realistic car rendering threejs.md
- [x] Physically based part materials for colour-only models (paint with FlakesTexture under clear-coat, tyre, rim, chrome, trim, lens, caliper, carbon)
- [x] Object-space flakes for paint on meshes without UVs
- [x] Merged wheel meshes split at runtime → wheels spin on Ox, Volt, Shade, Inferno, Kestrel (8/9 cars; Zenith X wheels are fused with its suspension)
- [x] N8AO ambient occlusion in races (High/Ultra) and the garage; studio HDRI for garage reflections
- [x] Road grime: lower body darker/rougher, dusty tyres (per-vertex height baked once per model)
- [x] Brighter LED head/tail lights; three.js deduped (vite.config.js)
- [ ] Textured CC-BY models from Sketchfab (needs a free account to download) — biggest remaining step
- [x] Per-car QA pass (front/side/rear/¾ renders + measurements for all 9): restored wheel detection lost after material swap (Ox, Shade, Inferno, Kestrel), finer/subtler paint flakes (grain gone on Aurora, Lumen, Ox), Zenith X keeps its factory livery, headlight covers glow on cars without separate emitters (Lumen, Inferno)
- [x] Ox Coupe: smooth crease normals, rim inserts spin (gunmetal), high-res tyres, gold accents, no blotchy roughness; simple interior (tub, seats, dash, steering wheel) so the hollow shell is no longer see-through
- [x] Hidden the author's "Unity FAN" text badges on the unityfan777 concept cars

# Phase 5 — towards 10/10
- [x] Tracks: Neon City (night street circuit), Alpine Pass (snowy mountain road); detailed grandstands with crowds, pit building + control tower, sponsor boards, tyre walls, marshal posts
- [x] Weather: rain (streaks, wet roads, spray, grip, overcast sky or night sky kept), real headlights at night / in rain
- [x] Career mode: 5 championships, points, podium + trophies, unlocks, XP/levels, records, weather per event
- [x] AI: racing line, personalities, overtaking/defending, slipstream; HUD slipstream badge + rival ticker
- [x] Fixes: toast no longer covers result buttons; credits for new HDRIs/textures
