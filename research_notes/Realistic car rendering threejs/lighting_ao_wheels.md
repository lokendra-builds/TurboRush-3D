# Lighting, Reflections, AO, Shadows, Post-processing and Wheel Splitting for Photoreal Cars (three.js r187, WebGL2)

Note on method: about 18 searches and fetches (Nov 2026). Primary sources: the three.js examples source on GitHub `dev`, the threejs.org docs, the N8AO README and discourse.threejs.org. Points marked "(author knowledge, unverified this session)" sit under Inferences and still need checking.

## (a) Environment lighting and reflections: studio vs outdoor HDRI, settings, and track reflections on moving cars

### Takeaway
The official three.js car examples light the car only with an equirectangular HDR in `scene.environment` (the PMREM is built automatically). They use ACES at exposure ~0.85 and no punctual lights. A baked AO/shadow texture under the car does the grounding. For a racing game, use the HDRI (or a PMREM of the track) as the base IBL. Add a low-resolution, throttled CubeCamera only if moving reflections of the track are needed, and hide the car during the capture.

### Cited Findings
- **webgl_materials_car setup:** `renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.85;` and `scene.environment = new HDRLoader().load('textures/equirectangular/venice_sunset_1k.hdr')` with `mapping = THREE.EquirectangularReflectionMapping`. The background is a flat colour `0x333333` with `Fog(0x333333, 10, 15)`, and `backgroundBlurriness` is not used. The light comes from an outdoor *sunset* HDRI at only 1k resolution. — [three.js webgl_materials_car source](https://raw.githubusercontent.com/mrdoob/three.js/dev/examples/webgl_materials_car.html)
- **Car materials in that example:**
  - Body: `MeshPhysicalMaterial({ color: 0xff0000, metalness: 1.0, roughness: 0.5, clearcoat: 1.0, clearcoatRoughness: 0.03 })`.
  - Details/rims: `MeshStandardMaterial({ color: 0xffffff, metalness: 1.0, roughness: 0.5 })`.
  - Glass: `MeshPhysicalMaterial({ color: 0xffffff, metalness: 0.25, roughness: 0, transmission: 1.0 })`.

  The key to the paint look is a metallic, mid-rough base under a full-strength, near-mirror clearcoat. — [same source](https://raw.githubusercontent.com/mrdoob/three.js/dev/examples/webgl_materials_car.html)
- **GroundedSkybox example (webgl_materials_envmaps_groundprojected):**
  - Import: `import { GroundedSkybox } from 'three/addons/objects/GroundedSkybox.js'`.
  - Construction: `new GroundedSkybox(envMap, 15 /*height*/, 100 /*radius*/)` with `skybox.position.y = height - 0.01`.
  - HDRI: `blouberg_sunrise_2_1k.hdr` (Greg Zaal / Poly Haven).
  - Renderer: ACES Filmic at default exposure, `antialias: true`.
  - Body: black paint `metalness 1.0, roughness 0.8, clearcoat 1.0, clearcoatRoughness 0.2`.

  — [three.js groundprojected example source](https://raw.githubusercontent.com/mrdoob/three.js/dev/examples/webgl_materials_envmaps_groundprojected.html)
- **Scene API:** `backgroundBlurriness` (default 0, range 0–1, only affects env maps assigned to `background`), `backgroundIntensity` (default 1), `backgroundRotation` (Euler), `environment`, `environmentIntensity` (default 1), `environmentRotation` (Euler, only affects physical materials when `environment` is used). `scene.environment` does not override a material's own `envMap`. `overrideMaterial` can be opted out per material via `Material#allowOverride = false`. — [three.js Scene docs](https://threejs.org/docs/pages/Scene.html)
- **Deprecated loader:** `RGBELoader` was renamed `HDRLoader` in r180 (PR #31604), import path `three/addons/loaders/HDRLoader.js`. RGBMLoader was removed in r180. The migration guide says HDRJPGLoader was removed in favour of `UltraHDRLoader`. Older tutorials using `RGBELoader` must be updated. — [r180 notes mirror](https://sourceforge.net/projects/three-js.mirror/files/r180); [HDRLoader docs](https://threejs.org/docs/pages/HDRLoader.html); [Migration Guide](https://github.com/mrdoob/three.js/wiki/Migration-Guide)
- **CubeCamera practice:**
  - The official docs pattern is: hide the car (`car.visible = false`), call `cubeCamera.update(renderer, scene)`, then restore visibility, so the car does not reflect itself. The cube camera must be updated whenever its position changes. — [three.js CubeCamera docs](https://threejs.org/docs/pages/CubeCamera.html)
  - Resolution: one user reports anything above 512 px "drops frames to half" (anecdotal). — [discourse: Threejs performance (Car Visualization)](https://discourse.threejs.org/t/threejs-performance-car-visualization/26854)
  - A secondary guide recommends a 256–512 render target, using layers to keep heavy geometry and particles out of the cube capture, and updating every few frames. — [salivity tutorial (secondary)](https://salivity.github.io/three.js/article/dynamic-cubecamera-reflections-in-three-js)
- **Custom PMREM environment (2026 showcase):** the LUSTRE car-detailing showcase (Oct 2026) uses no HDRI. Its reflections come from "a PMREM of a small environment scene built from the same hex grid and side softboxes as the ceiling", plus a RectAreaLight strip. This is a procedural studio, the RoomEnvironment-style approach. — [discourse: LUSTRE](https://discourse.threejs.org/t/lustre-a-car-detailing-page-where-scrolling-changes-the-paint-finish/94907)
- **Common cause of a plastic look:** forum advice is that a plastic look on glossy or metal surfaces is usually missing environment reflections. Use `scene.environment`/PMREM, add soft shadows, and use a controlled neutral studio for configurators. — [discourse: Help in making model realistic](https://discourse.threejs.org/t/help-in-making-model-realistic/16657); [Qt car configurator example](https://doc.qt.io/qt-6/qtdoc-demos-car-configurator-example.html)

### Inferences
- **Studio vs outdoor HDRI:** the official car demos use *outdoor* HDRIs (sunset/sunrise) because their low sun and sky gradient give long, readable highlights across the clearcoat. A studio HDRI (softboxes) gives configurator-style hard-edged highlight strips. For a racing game, the HDRI should match the track's sky and sun direction so the reflections agree with the real shadows. Use a studio HDRI only for garage/menu scenes.
- **Recommended game setup** (author knowledge, unverified this session):
  - Load a 1k–2k `.hdr` (or `.exr` / UltraHDR `.jpg` for smaller downloads) with `HDRLoader`.
  - Assign it to `scene.environment`. three.js runs it through PMREMGenerator internally. To control the result, call `new PMREMGenerator(renderer).fromEquirectangular(tex).texture` explicitly.
  - Set `environmentIntensity` to about 0.6–1.5 and tune it with exposure.
  - Rotate `environmentRotation.y` so the HDRI sun lines up with the DirectionalLight that casts shadows.
  - `backgroundBlurriness` of 0.05–0.3 is used in garage/menu scenes to soften a visible HDRI background. It costs little because it samples the PMREM mips.
- **Track reflections on moving cars, cheapest to most expensive:**
  1. **Static HDRI only.** Zero per-frame cost, but no track features in the reflections.
  2. **One PMREM of the track.** Capture a CubeCamera once per track or per sector (for example 256 px), run `PMREMGenerator.fromCubemap`, and assign it to `scene.environment`. The cost falls on track load, not per frame.
  3. **Dynamic CubeCamera parented to the player car.**
     - Use 128–256 px with `HalfFloatType` and render a reduced layer set (road, barriers, skybox; no other cars and no particles).
     - Update one cube face per frame (6-frame round robin) or the whole cube every N frames.
     - A full update is 6 extra scene renders, so it is only affordable with heavy layer culling.
     - A raw CubeCamera texture is not PMREM-filtered, so rough materials look wrong. Either run PMREM on it (extra cost) or apply it only to low-roughness clearcoat or chrome via `material.envMap`.
- **AI/opponent cars** should share a static environment, not one CubeCamera each.

### Gaps
- No primary source gave a measured ms cost for CubeCamera at 128/256/512 in r187. Benchmark on target hardware.
- I did not fetch Poly Haven directly. Candidate studio HDRIs often used for cars (e.g. "studio_small_09", "photo_studio_loft_hall") are author knowledge, unverified this session.
- I found no published Bruno Simon, PlayCanvas or Babylon configurator write-up giving exact HDRI and intensity values in this session.

## (b) Ambient occlusion and contact shadows in r187: GTAOPass, SSAOPass, N8AO, realism-effects, baked AO, contact shadows

### Takeaway
For a WebGL2 racing game:
- **Baked car AO:** bake AO for the car into the glTF (`aoMap`), or use a pre-rendered AO/shadow decal plane under the car, as the official Ferrari demo does. This is essentially free.
- **Dynamic screen-space AO:** if you need it, use N8AO (actively maintained, WebGL2, half-res mode, ~0.7 ms Medium at 1080p on a high-end GPU) or the built-in GTAOPass.
- **Avoid realism-effects:** it is incompatible with current three.js.
- **Avoid the per-frame contact shadow:** the webgl_shadow_contact technique costs a full extra depth render plus 4 blur passes every frame.

### Cited Findings
- **GTAOPass (webgl_postprocessing_gtao):**
  - Chain: `RenderPass → GTAOPass(scene, camera, width, height) → OutputPass`, output `GTAOPass.OUTPUT.Denoise`.
  - AO params via `gtaoPass.updateGtaoMaterial({ radius: 0.25, distanceExponent: 1, thickness: 1, scale: 1, samples: 16, distanceFallOff: 1, screenSpaceRadius: false })`.
  - Denoise params via `updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 4, radiusExponent: 1, rings: 2, samples: 16 })`.
  - `gtaoPass.blendIntensity` ranges 0–1.
  - Output modes: Default, Diffuse, AO, Denoise, Depth, Normal.

  — [three.js webgl_postprocessing_gtao source](https://raw.githubusercontent.com/mrdoob/three.js/dev/examples/webgl_postprocessing_gtao.html)
- **N8AO compatibility and usage:**
  - Requires WebGL 2 ("WebGL 1 is not supported"), recommends r161 or later, and is not yet WebGPU-compatible.
  - `N8AOPass` replaces `RenderPass` in three's EffectComposer. `N8AOPostPass` is for pmndrs `postprocessing`, placed after its RenderPass.
  - Use SMAA, because "hardware antialiasing doesn't work with AO".
- **N8AO parameters:**
  - `aoRadius` (world units, 1–2 orders of magnitude below scene scale), `distanceFalloff` (default 1).
  - `intensity` (default 5, applied as `pow(ao, intensity)`), `color`, `screenSpaceRadius`.
  - `halfRes` ("usually 2x to 4x speedup"), `aoSamples`, `denoiseSamples`, `denoiseRadius`, `denoiseIterations`.
  - `setQualityMode('Performance'|'Low'|'Medium'|'High'|'Ultra')` plus Neural variants, and `accumulate` for a static camera.
  - Changing these settings recompiles shaders, so set them at startup.
- **N8AO costs (v2.1, 1080p, Apple M5 Max):** Medium ~0.70 ms, Ultra ~2.0 ms, Neural-Medium ~1.1 ms, Neural-High ~1.5 ms. Depth-aware upsampling ~0.1 ms. `depthAwareUpsampling` is now always on.

  — [N8AO README](https://github.com/N8python/n8ao)
- **realism-effects (0beqz):** "has not been updated for two years" and is "not compatible with current threejs version" (Aug 2025). The sibling screen-space-reflections repo is deprecated and "does not work anymore with the latest three.js version". — [discourse: Substitutes for realism-effects](https://discourse.threejs.org/t/substitutes-for-realism-effects/86443); [0beqz/screen-space-reflections](https://github.com/0beqz/screen-space-reflections); [realism-effects npm](https://www.npmjs.com/package/realism-effects)
- **Baked AO in the official demos:** both car demos load `models/gltf/ferrari_ao.png` onto a plane under the car. The plane uses `PlaneGeometry(0.655*4, 1.3*4)` and `MeshBasicMaterial({ map: shadow, blending: THREE.MultiplyBlending, toneMapped: false, transparent: true, premultipliedAlpha: true })`, is rotated `-PI/2`, and is parented to the car so it moves with it. — [groundprojected example](https://raw.githubusercontent.com/mrdoob/three.js/dev/examples/webgl_materials_envmaps_groundprojected.html); [webgl_materials_car](https://raw.githubusercontent.com/mrdoob/three.js/dev/examples/webgl_materials_car.html)
- **webgl_shadow_contact technique (per frame):**
  1. Set `scene.overrideMaterial` to a patched `MeshDepthMaterial` (`gl_FragColor = vec4(vec3(0.0), (1.0 - fragCoordZ) * darkness)`).
  2. Render from an orthographic camera looking *up* from the plane (frustum = plane size 2.5×2.5, near 0, far `CAMERA_HEIGHT = 0.3`) into a 512×512 `WebGLRenderTarget`.
  3. Run horizontal and vertical blur (`HorizontalBlurShader`/`VerticalBlurShader`, `h = v = blur/256`) twice: once at `blur = 3.5`, then at `blur*0.4`.
  4. Show the result on a `MeshBasicMaterial` plane (`transparent, depthWrite: false, scale.y = -1`).

  Parameters: darkness 1–5 (default 1), opacity 0–1. — [three.js webgl_shadow_contact source](https://raw.githubusercontent.com/mrdoob/three.js/dev/examples/webgl_shadow_contact.html)
- **Known Neutral-tone-mapping AO issue:** with Khronos Neutral tone mapping (r166), one user's AO rendered *white* instead of dark. — [discourse: AO wrong with Khronos Neutral](https://discourse.threejs.org/t/ambient-occlusion-wrong-with-khronos-neutral-tone-mapper/68192)

### Inferences
- **Contact shadow cost for a racing game:**
  - The camera far plane only captures geometry within 0.3 units of the plane, so per-car cost is mostly the car's draw calls plus four 512² full-screen blurs.
  - That suits one player car, but not 8+ AI cars on uneven track.
  - Cheaper options: render the contact shadow once at load (the car underside does not change) and keep the resulting texture as a decal. Or reuse the Ferrari approach: a pre-baked AO PNG on a multiply-blended quad under each car.
  - The quad is flat, so on banked or curved road you must align it to the road normal (raycast down) and offset it slightly (polygonOffset) to avoid z-fighting.
- **Baked AO on the car body** (author knowledge, unverified this session):
  - glTF supports `occlusionTexture`, which three.js maps to `aoMap`. three.js reads aoMap from uv (`aoMap.channel`, configurable since r151) and attenuates only indirect (environment) light, which is exactly what makes IBL-lit cars look grounded.
  - Bake it offline in Blender, which is better than baking at runtime.
  - A runtime alternative is per-vertex AO: raycast with three-mesh-bvh (hemisphere samples per vertex) and write it to a vertex colour attribute. The cost is seconds at load for ~100k verts, and it needs reasonably dense geometry.
- **Recommended stack:**
  - Baked AO map on the car, plus a baked shadow decal under the car, plus real DirectionalLight shadows for the car-on-track shadow.
  - Optional N8AO in `halfRes` Performance/Low quality for track-environment AO.
- **SSAOPass** (the older Crytek-style SSAO) is noisier and less physically based than GTAO. I found no r187 deprecation notice for it, but GTAOPass is the newer built-in option.

### Gaps
- I found no measured ms cost for GTAOPass or SSAOPass in r187. N8AO's figures come from a very high-end Apple GPU, so expect 3–5× higher cost on mid-range laptops or phones (inference).
- drei `<ContactShadows>` source was not fetched. It is believed to follow the same algorithm as webgl_shadow_contact, with `frames={1}` to render once (author knowledge, unverified).
- I did not verify whether pmndrs `postprocessing` (v6 or v7 beta) has a breaking issue with r187 specifically.

## (c) Post-processing: tone mapping, bloom, anti-aliasing and exposure

### Takeaway
- **Tone mapping:**
  - ACES Filmic (exposure ~0.85–1) is what the official car demos ship.
  - AgX (r160+) gives a lower-contrast, more natural look that suits colour grading.
  - Khronos Neutral (r162+, `THREE.NeutralToneMapping`) keeps paint colours closest to their albedo, which makes it the configurator choice.
- **Anti-aliasing:** with EffectComposer, give the composer's render target MSAA samples (WebGL2), or use SMAAPass before OutputPass. TAARenderPass has no reprojection, so it is unsuitable for a moving game camera.

### Cited Findings
- **The three main tone mappers:**
  - **ACES** "boosts contrast and tends to darken your image" and shifts hues at high intensity, with oranges turning yellow.
  - **AgX** "very intentionally aims at a low-contrast default look" (donmccurdy), so it looks flatter "by design".
  - **Neutral** aims at faithful colour. Recommended "for product visualization or when colors must match a client's palette".

  You may need to re-tune lights and exposure after switching. — [discourse: Tone Mapping Overview](https://discourse.threejs.org/t/tone-mapping-overview/75204)
- **Introduction versions:** AgX requires r160+ and Neutral (Khronos) r162+. Khronos PBR Neutral was designed for product and e-commerce visualisation and is supported by Filament, Babylon.js, model-viewer and three.js. AgX is less saturated than ACES by design. — [discourse: Is AgX implemented correctly](https://discourse.threejs.org/t/is-agx-tonemapping-implemented-correctly/60609); [gamedev.net: Khronos PBR Neutral released](https://gamedev.net/news/khronos-pbr-neutral-tone-mapper-released-for-true-to-life-color-rendering-of-3d-objects-r2733); [three.js PR #27413](https://github.com/mrdoob/three.js/pull/27413)
- **Exposure in the official demos:** `webgl_materials_car` uses ACES with `toneMappingExposure = 0.85`. The groundprojected example uses ACES with default exposure (1.0). — [car example](https://raw.githubusercontent.com/mrdoob/three.js/dev/examples/webgl_materials_car.html); [groundprojected example](https://raw.githubusercontent.com/mrdoob/three.js/dev/examples/webgl_materials_envmaps_groundprojected.html)
- **SMAAPass placement:** SMAAPass "operates in linear-srgb so this pass must be executed before OutputPass". — [three.js SMAAPass docs](https://threejs.org/docs/pages/SMAAPass.html)
- **TAARenderPass limits:** TAARenderPass "uses no reprojection so it is no TRAA implementation". It only accumulates while the camera is static. — [three.js TAARenderPass docs](https://threejs.org/docs/pages/TAARenderPass.html)
- **MSAA with EffectComposer:** `WebGLMultisampleRenderTarget` was removed in favour of `WebGLRenderTarget({ samples: 4 })`. The render target should be HalfFloat and linear-sRGB, and `samples` cannot be changed after creation. Passes that create their own internal targets get no MSAA (OutlinePass, for example). — [discourse: AA techniques performance](https://discourse.threejs.org/t/performance-of-different-antialiasing-techniques/56740); [discourse: OutlinePass + multisampled target](https://discourse.threejs.org/t/combine-outlinepass-and-multisampled-webglrendertarget/86482); [discourse: updating sample count](https://discourse.threejs.org/t/updating-sample-count-on-webglmultisamplerendertarget/14224)
- **Subjective AA ranking (2023–24 thread, no measurements):** slowest to fastest is SSAA, TAA, SMAA, multisampled RT, FXAA, MSAA. Samples:4 was "better than nothing, but still far from TAA or SSAA". FXAA "looked rough". — [discourse: AA techniques performance](https://discourse.threejs.org/t/performance-of-different-antialiasing-techniques/56740)
- **SSAO edge artefacts:** one user saw white edges when combining SSAO with SMAA or MSAA. — [discourse: AA techniques thread / search result](https://discourse.threejs.org/t/performance-of-different-antialiasing-techniques/56740)
- **N8AO and hardware AA:** N8AO says to use SMAA because hardware AA doesn't work with its AO. — [N8AO README](https://github.com/N8python/n8ao)
- **Mobile DPR:** LUSTRE (2026) caps DPR at 1.5 on touch devices for performance. — [discourse: LUSTRE](https://discourse.threejs.org/t/lustre-a-car-detailing-page-where-scrolling-changes-the-paint-finish/94907)

### Inferences
- **Racing-game composer recommendation:**
  - `EffectComposer(renderer, new WebGLRenderTarget(w, h, { type: HalfFloatType, samples: 4 }))`
  - then `RenderPass`
  - then optional AO (N8AOPostPass/GTAOPass; drop MSAA and use SMAA if AO is enabled)
  - then `UnrealBloomPass`
  - then `SMAAPass` (if no MSAA)
  - then `OutputPass` (does tone mapping and sRGB conversion)
- **Bloom** (author knowledge, unverified this session):
  - With HDR input, keep `UnrealBloomPass` threshold high (~0.9–1.0 in linear HDR, i.e. only sun glints and headlights bloom), strength 0.2–0.5, radius 0.3–0.6.
  - A low threshold blooms the whole clearcoat and gives the "toy/glowy" look.
- **Specular aliasing:** thin chrome trim and clearcoat specular highlights shimmer. MSAA does not fix shading aliasing, only edges.
  - Raise roughness slightly on tiny chrome parts (e.g. 0.15 instead of 0).
  - Supersample with DPR up to ~1.5 on desktop if the budget allows.
- **Exposure:** pick the tone mapper first, then set `toneMappingExposure` so white paint does not clip. Typically 0.8–1.0 for ACES, and higher (~1.0–1.4) for AgX/Neutral, since they don't darken like ACES.
- **Tone mapper choice by scene:**
  - **Neutral:** garage/menu screens where paint colour fidelity matters. Beware the reported AO-whitening issue.
  - **AgX:** sunny tracks with very bright skies, because it desaturates highlights gracefully.
  - **ACES:** a punchier look.

### Gaps
- I found no authoritative per-technique ms benchmarks for SMAA, MSAA or TAA in three.js. Measure with `EXT_disjoint_timer_query_webgl2`.
- I did not verify r181–r187 release notes for AO or tone-mapping changes in this session. The latest confirmed relevant change is the r180 HDRLoader rename.
- I did not confirm whether `UnrealBloomPass` defaults changed in recent releases.

## (d) Splitting a merged glTF wheel mesh at runtime so each wheel can spin

### Takeaway
No ready-made three.js or glTF-Transform function splits a mesh into connected components. Implement it in three steps:
1. Run a union-find over triangles after welding vertices by position (`BufferGeometryUtils.mergeVertices`).
2. Group the resulting islands by which wheel they belong to (quadrant or k-means on the island centroid).
3. For each wheel, compute the axle centre and radius from its bounding box, translate the geometry so the axle sits at the origin, and parent it to a pivot `Object3D`.

Keep calipers and brake discs out of the spinning group. The real fix is still to separate wheels in Blender and name nodes like the Ferrari demo does (`wheel_fl`, etc.).

### Cited Findings
- **Named wheel nodes:** the official car demo relies on separate, named wheel nodes: `carModel.getObjectByName('wheel_fl' | 'wheel_fr' | 'wheel_rl' | 'wheel_rr')`, rotated each frame with `wheels[i].rotation.x = time * Math.PI * 2`. — [webgl_materials_car source](https://raw.githubusercontent.com/mrdoob/three.js/dev/examples/webgl_materials_car.html)
- **Union-find for connected parts:** forum advice for detecting disconnected parts of a geometry is to put vertices and faces in a disjoint-set (union-find) structure and build one geometry per component. — [discourse: detect disconnected parts of a geometry](https://discourse.threejs.org/t/looking-for-code-to-detect-disconnected-parts-of-a-geometry/44948); [discourse: how to split mesh into multiple meshes](https://discourse.threejs.org/t/how-to-split-mesh-into-multiple-meshes-completely/24462)
- **three-merge-split:** this npm package splits per face, not per connected island. — [npm three-merge-split](https://www.npmjs.com/package/three-merge-split)
- **Reference port:** a Rust mesh-repair crate gives a reference connected-components split (one independent mesh per component) that can be ported. — [mesh-repair components.rs](https://docs.rs/mesh-repair/0.2.0/src/mesh_repair/components.rs.html)
- **Pivot placement:** wheels spinning about the model origin instead of their centre is a pivot problem. The fix is to make wheels separate entities with the pivot at the hub, use child/parent grouping, and give front wheels a steering pivot group. — [Babylon forum: pivot not at center](https://forum.babylonjs.com/t/pivot-point-not-at-center-of-imported-mesh/34412); [PlayCanvas forum: rotation of wheel](https://forum.playcanvas.com/t/rotation-of-wheel/11474); [discourse: car wheels not rotating with useGLTF](https://discourse.threejs.org/t/car-model-wheels-not-rotating-using-usegltf/55872); [Babylon car gamelet](https://babylonjsguide.github.io/gamelets/Car.html)

### Inferences
These are algorithm notes. They are engineering inference and author knowledge, not verified against a source in this session.

1. **Weld first.** glTF meshes duplicate vertices at UV and normal seams, so a naive index-based union-find over-splits (a tyre tread becomes many islands). Use a *position-only* key to find connectivity: quantise positions to ~1e-4 of the model size and hash them. Do not use the welded geometry for rendering. Keep the original attributes and just map each original vertex to a component id.
2. **Union-find.** For each triangle (a, b, c), union(key(a), key(b)) and union(key(b), key(c)). The component id = find(key(v)). This is O(n·α(n)) and takes milliseconds for 100k triangles.
3. **Assign islands to wheels.**
   - A wheel is usually several islands (tyre, rim, spokes, bolts, logo).
   - Compute each island's centroid and bounding box in the car's local frame. Cluster centroids by sign of (x − carCentre.x) and (z − carCentre.z), or by k-means with k=4 (k=2 if the asset has "two wheels per axle" meshes).
   - If the whole car body is one mesh, first discard the biggest island (the body). Keep only islands whose bounding box lies within the wheel-arch regions, below the axle-height threshold.
4. **Axle centre and radius.**
   - Per wheel cluster, take the bounding box. The axle axis is the box's *smallest* extent, normally the car's lateral axis.
   - Centre = box centre on the two large axes. Radius = half the larger extent of the other two.
   - For more robust results, fit a circle (least squares) to the tyre-island vertices projected onto the wheel plane.
5. **Rebuild.**
   - For each wheel, extract its triangles into a new BufferGeometry (copy all attributes, re-index), then call `geometry.translate(-cx, -cy, -cz)`.
   - Create `pivot = new Object3D()` at (cx, cy, cz) under the car root, with the wheel mesh as its child. For front wheels, add a `steer` Object3D whose Y rotation is applied on top of the spin.
   - Remove those triangles from the original geometry (rebuild the index without them).
   - Multi-material meshes have `geometry.groups`. Preserve per-group material indices when splitting.
6. **Non-spinning parts.** Brake calipers must stay in the steering pivot but not the spin pivot. Brake discs (rotors) spin.
   - Calipers are typically a separate island that is off-axis: its centroid is offset from the axle centre, and its bounding box does not wrap 360°.
   - Heuristic: an island spins if its centroid lies within ~5% of the radius from the axle line *and* it is roughly rotationally symmetric (bounding box extents on the two wheel-plane axes are about equal). Everything else is a caliper or suspension part.
   - Check per material name too (e.g. "caliper", "brake"), which assets often carry.
7. **Do it offline when possible.** Use glTF-Transform (Node script) or Blender ("Separate > By Loose Parts", then set origin to geometry centre). Ship pre-split, named wheel nodes, so the runtime only does `getObjectByName`.
   - I found no glTF-Transform built-in that splits a mesh by connected components. You would write a custom transform that reads accessors and creates new Primitives and Nodes.
8. **Instancing.** After splitting, the four wheels are geometrically identical (mirrored left/right). Use one geometry with a scale.x = -1 mirror (watch front-face winding) or an InstancedMesh to reduce memory.
9. **Motion blur and alias of spinning spokes.** At racing speeds, spokes alias (wagon-wheel effect). Games swap to a blurred-disc texture or fade in a motion-blur wheel mesh above a speed threshold. This is inference; no source fetched.

### Gaps
- I found no published three.js utility or glTF-Transform function that splits by connected components. The algorithm above is author-derived.
- I found no source on calipers specifically. The heuristic in step 6 is untested.

## (e) What web car demos and configurators do to avoid the "plastic toy" look

### Takeaway
The recurring ingredients:
- an HDRI or PMREM-of-a-studio environment (not punctual lights alone)
- clearcoat paint, metallic 1.0 with mid roughness under a ~0.03 clearcoat roughness
- a baked AO or contact shadow grounding the car
- tone mapping (ACES/AgX/Neutral)
- restrained exposure
- material variety (dirt/roughness noise, tinted glass with transmission)

### Cited Findings
- **Official three.js car demos:** HDRI env, clearcoat paint (`clearcoat 1.0, clearcoatRoughness 0.03`), transmission glass, a baked AO shadow plane, ACES at 0.85 exposure, fog blending the floor into the background. — [webgl_materials_car](https://raw.githubusercontent.com/mrdoob/three.js/dev/examples/webgl_materials_car.html)
- **LUSTRE (Oct 2026):**
  - One `MeshPhysicalMaterial` patched via `onBeforeCompile`, with parameters for colour, roughness, metalness, clearcoat, clearcoat roughness, dirt and iridescence.
  - "Hazed dirt" uses 2 octaves of 3D noise that raise roughness and reduce clearcoat.
  - The PMREM of a softbox studio scene is the environment, with a RectAreaLight highlight strip.
  - Iridescence is disabled on touch devices and DPR is capped at 1.5.

  — [discourse: LUSTRE](https://discourse.threejs.org/t/lustre-a-car-detailing-page-where-scrolling-changes-the-paint-finish/94907)
- **Configurator 2025:** a performance-focused three.js car configurator (Nov 2025) describes "adaptive visual quality" and a "White Clay" mode, but publishes no lighting or AO specifics. — [discourse: Performance-Focused Real-Time 3D Car Configurator](https://discourse.threejs.org/t/performance-focused-real-time-3d-car-configurator-in-three-js/87892)
- **Clearcoat value (disputed):** one secondary blog claims car paint needs clearcoat of only 0.0–0.1. This conflicts with the official three.js example (`clearcoat: 1.0, clearcoatRoughness: 0.03`). The blog likely confused clearcoat with clearcoatRoughness, so treat it as unreliable. — [salivity clearcoat article](https://salivity.github.io/three.js/article/three-js-clearcoat-property-for-car-paint); contradicted by [webgl_materials_car](https://raw.githubusercontent.com/mrdoob/three.js/dev/examples/webgl_materials_car.html)

### Inferences
- **Common causes of the plastic look:**
  - no env map, or `environmentIntensity` too low
  - a non-metallic body with no clearcoat
  - `roughness` 0 everywhere (no variation)
  - no AO under or inside the wheel arches
  - tyres that are too black or too shiny: real tyres are dark grey, roughness ~0.8–0.9, non-metallic
  - a bloom threshold that is too low
- **Cheap fixes for racing games:**
  - a subtle roughness or dirt mask
  - `clearcoatNormalMap` with orange-peel noise at very low scale
  - a darker interior through glass: glass with `transmission` is expensive, because it triggers an extra opaque pass. For racing, use `transparent: true, opacity ~0.3` with env reflections instead.

### Gaps
- I did not fetch the Bruno Simon folio source or any PlayCanvas, Babylon or Sketchfab car pipeline write-ups this session, so I have no cited specifics for them. Bruno Simon's 2019 folio is known to use a stylised (matcap-based) look rather than a photoreal one (author knowledge, unverified).
- No source quantified the cost of `transmission` glass in r187.
