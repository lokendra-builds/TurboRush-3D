# Realistic Car Materials in three.js r187 (WebGL2) for colour-only glTF cars

Scope: per-part material recipes for MeshPhysicalMaterial / MeshStandardMaterial when glTF cars ship with colour-only PBR (no maps), procedural textures generated in code, performance costs for a multi-car racing game, common "toy car" mistakes, and auto-assignment by name. Project uses `three@^0.187.0` (checked `/home/lucky/Work/Game/Car-Race/package.json`). Source code claims below were verified directly against the r187 tag on GitHub / the local `node_modules/three` copy.

Convention: three.js `new Color(0xRRGGBB)` / hex values are interpreted as **sRGB** (ColorManagement on by default), while `color.setRGB(r,g,b)` is in the **linear** working space. Physically-based reference tables (physicallybased.info) are in linear; Filament's tables are sRGB. Hex conversions below were computed by me from the linear values (standard sRGB OETF).

---

## Q1. Automotive paint: what MeshPhysicalMaterial settings, and how are metallic flakes done?

### Takeaway
The official three.js car example uses a deliberately simple paint (metalness 1.0, roughness 0.5, clearcoat 1.0, clearcoatRoughness 0.03) and three.js ships a `FlakesTexture` canvas generator meant as a normal map for car paint (used at repeat 10x6, normalScale 0.15 under clearcoat 1 / clearcoatRoughness 0.1). The clearcoat layer is what reads as "car paint"; flakes come from a high-frequency normal map under the coat (cheap) or a custom sparkle shader injected with `onBeforeCompile` (more realistic, more costly, needs anti-aliasing logic).

### Cited Findings
**Official three.js examples (r187)**
- `webgl_materials_car` (Ferrari): body = `MeshPhysicalMaterial({ color: 0xff0000, metalness: 1.0, roughness: 0.5, clearcoat: 1.0, clearcoatRoughness: 0.03 })`; details (rims, trim) = `MeshStandardMaterial({ color: 0xffffff, metalness: 1.0, roughness: 0.5 })`; glass = `MeshPhysicalMaterial({ color: 0xffffff, metalness: 0.25, roughness: 0, transmission: 1.0 })`. Renderer: `ACESFilmicToneMapping`, `toneMappingExposure = 0.85`; `scene.environment` = `venice_sunset_1k.hdr` via HDRLoader with `EquirectangularReflectionMapping`. Materials assigned by `getObjectByName('body' | 'rim_fl' ... | 'trim' | 'glass')`; tyres (`wheel_*`) keep their glTF materials — [three.js webgl_materials_car source](https://github.com/mrdoob/three.js/blob/dev/examples/webgl_materials_car.html)
- `webgl_materials_physical_clearcoat` (r187) "car paint" sphere: `MeshPhysicalMaterial({ clearcoat: 1.0, clearcoatRoughness: 0.1, metalness: 0.9, roughness: 0.5, normalMap: new CanvasTexture(new FlakesTexture()), normalScale: (0.15, 0.15) })`, flakes texture `wrapS/T = RepeatWrapping`, `repeat = (10, 6)`, `texture.anisotropy = 16`. Other spheres show `clearcoatNormalMap` with `clearcoatNormalScale = (2.0, -2.0)` ("y scale is negated to compensate for normal map handedness") — [three.js r187 clearcoat example](https://github.com/mrdoob/three.js/blob/r187/examples/webgl_materials_physical_clearcoat.html)
- `FlakesTexture(width=512, height=512)` (addon, `three/addons/textures/FlakesTexture.js`): fills canvas with flat normal `rgb(127,127,255)`, then draws 4000 random circles of radius 3–6 px, each with a random normal (nx, ny ∈ [-1,1], nz = 1.5, normalised). Documented as "might be used as a normal map to produce a car paint like effect" — [FlakesTexture.js r187](https://github.com/mrdoob/three.js/blob/r187/examples/jsm/textures/FlakesTexture.js)

**MeshPhysicalMaterial properties relevant to paint (r187)**
- `clearcoat` 0–1, `clearcoatRoughness` 0–1, `clearcoatNormalMap` + `clearcoatNormalScale` give the coat its own normals (orange peel) independent of the base `normalMap` (flakes). `iridescence` 0–1, `iridescenceIOR` 1.0–2.333 (default 1.3), `iridescenceThicknessMinimum` 100 nm / `iridescenceThicknessMaximum` 400 nm; `sheen`, `sheenColor`, `sheenRoughness`; `specularIntensity`, `specularColor` (non-metals only) — [three.js MeshPhysicalMaterial docs](https://threejs.org/docs/pages/MeshPhysicalMaterial.html)
- **Deprecation (r187):** `iridescenceThicknessRange` is deprecated since r187; use `iridescenceThicknessMinimum` / `iridescenceThicknessMaximum` — [three.js MeshPhysicalMaterial docs](https://threejs.org/docs/pages/MeshPhysicalMaterial.html); fields confirmed at lines 216/225 of [MeshPhysicalMaterial.js r187](https://github.com/mrdoob/three.js/blob/r187/src/materials/MeshPhysicalMaterial.js)
- New-ish r187 properties confirmed in source: `diffuseRoughness` (+ map; 0 = Lambert, >0 = EON rough diffuse), `dispersion`, `retroreflectivity` (0–1) — [MeshPhysicalMaterial.js r187](https://github.com/mrdoob/three.js/blob/r187/src/materials/MeshPhysicalMaterial.js)
- Feature toggles (`anisotropy`, `clearcoat`, `iridescence`, `sheen`, `transmission`, `dispersion`, `retroreflectivity`, `diffuseRoughness`) are getters/setters that bump `material.version` when crossing 0 ↔ >0, i.e. a **shader recompile** happens when a feature is switched on/off; changing the value while >0 is just a uniform — [MeshPhysicalMaterial.js r187](https://github.com/mrdoob/three.js/blob/r187/src/materials/MeshPhysicalMaterial.js)

**Physical reference / industry practice**
- physicallybased.info "Car Paint": colour (linear) 0.1, 0.1, 0.1, metalness 0, roughness 0, IOR 1.5; description: modern paint is acrylic polyurethane basecoat + clear topcoat, "size of the metal flakes in metallic paints is typically between 100 to 400 microns", total paint thickness ~100 µm — [Physically Based API](https://api.physicallybased.info/materials) / [physicallybased.info](https://physicallybased.info/)
- Filament: clear coat is "treated as a binary value, set to either 0 or 1" (intermediates for transitions); car paint named as the canonical clear-coat example; clear coat layer is always isotropic and dielectric; don't enable it unless needed (cost) — [Filament Materials guide](https://google.github.io/filament/main/materials.html)
- Khronos CarConcept sample: red paint = low-roughness metallic base + clearcoat + **per-pixel noise normal map for flakes**, sampled with "Nearest & linear mip" filter; paint occlusion strength set to 0 to avoid baked door shadows — [Khronos CarConcept README](https://github.com/KhronosGroup/glTF-Sample-Assets/blob/main/Models/CarConcept/README.md)
- CarConcept variants include "Carmine Candy", "Pearly Swirly" and "Torched Graphite" and the asset uses KHR_materials_clearcoat, KHR_materials_iridescence, KHR_materials_emissive_strength, KHR_materials_transmission, KHR_materials_variants — [Khronos CarConcept README](https://github.com/KhronosGroup/glTF-Sample-Assets/blob/main/Models/CarConcept/README.md)
- Unreal's Automotive Materials Pack: 164 material instances from 10 master materials; the car paint master supports Flakes, Orange Peel, Chameleon, Clear Coat and Imperfections; Unreal's clear-coat dual-normal feature puts a second normal (flakes) beneath the coat — [Epic Automotive Materials Pack docs](https://dev.epicgames.com/documentation/en-us/unreal-engine/automotive-materials-pack-in-unreal-engine); [Epic dual normal clear coat docs](https://dev.epicgames.com/documentation/unreal-engine/using-dual-normals-with-clear-coat-in-unreal-engine)
- Babylon.js forum advice: use a normal map plus a custom metallic map so flakes are metal while the paint substrate is dielectric — [Babylon.js forum](https://forum.babylonjs.com/t/nme-and-clearcoat-i-think-i-need-help/19039) (from search snippet, not fetched)
- 2026 three.js showcase "LUSTRE" (Oct 2026): one MeshPhysicalMaterial modified via `onBeforeCompile`, each finish a param set (colour, roughness, metalness, clearcoat, clearcoatRoughness, dirt, iridescence); "hazed" dirt = two octaves of 3D noise that raise roughness and lower clearcoat; reflections from a PMREM of a small procedural environment scene (hex LED grid + softboxes); on touch devices DPR capped at 1.5 and iridescence turned off. Numeric values not published — [three.js forum: LUSTRE](https://discourse.threejs.org/t/lustre-a-car-detailing-page-where-scrolling-changes-the-paint-finish/94907)

**Flake sparkle shaders**
- Wang & Bowles real-time sparkle: offsets a sparkle-grid lookup by the normalised view vector; fails at distance because that vector barely changes, fixed via domain repetition on the view vector, depth-dependent sparkle scaling and an adaptive grid — [Wang & Bowles, EG 2016](https://diglib.eg.org/bitstream/handle/10.2312/sre20161209/049-054.pdf)
- Distant flakes alias because many flakes fall in one pixel; Redshift fades flake randomisation out based on estimated flakes-per-pixel (blend min/max thresholds); smaller flake scale or lower resolution raises that estimate — [Maxon Redshift Flakes shader](https://help.maxon.net/r3d/houdini/en-us/Content/html/Shader+Flakes.html)
- Distant car paint with many glints per pixel looks smooth (stochastic glitter statistics) — [Jakob et al., Discrete Stochastic Microfacet Models](https://research.cs.cornell.edu/stochastic-sg14/stochastic.pdf)

### Inferences
**Recipe P1 – solid (non-metallic) gloss paint** (cheapest convincing paint):
```js
new THREE.MeshPhysicalMaterial({
  color: 0xb01010,          // sRGB; keep saturation below ~85–90% (see Q4)
  metalness: 0.0,
  roughness: 0.35,          // base coat is hidden under the coat; 0.3–0.5
  clearcoat: 1.0,
  clearcoatRoughness: 0.03, // 0.02–0.06 showroom, 0.08–0.15 used/race-worn
  envMapIntensity: 1.0,
});
```
**Recipe P2 – metallic paint** (official-example lineage, toned down so colour survives):
```js
const flakes = new THREE.CanvasTexture(new FlakesTexture(512, 512));
flakes.wrapS = flakes.wrapT = THREE.RepeatWrapping;
flakes.repeat.set(30, 30);          // depends on UV scale; aim for flakes ≈ 1–3 px at typical race distance
flakes.anisotropy = 8;              // texture filtering anisotropy, not material anisotropy
new THREE.MeshPhysicalMaterial({
  color: 0x1a3c8c,
  metalness: 0.6,                   // 0.5–0.8; 1.0 (Ferrari example) gives darker, more mirror-like body
  roughness: 0.4,                   // spreads the flake/base highlight (the "metallic glow" under the coat)
  normalMap: flakes, normalScale: new THREE.Vector2(0.1, 0.1), // 0.05–0.2; >0.3 looks like hammered metal
  clearcoat: 1.0, clearcoatRoughness: 0.03,
});
```
Because `clearcoatNormalMap` is null, the coat stays perfectly smooth over the bumpy flake layer — this is exactly the "dual normal" structure Unreal uses. Note: `normalMap` requires UVs; colour-only glTF cars often have no/garbage UVs → use triplanar flakes in `onBeforeCompile` (hash of `floor(worldOrObjectPos * flakeDensity)` → random normal perturbation) instead of a UV texture.
**Recipe P3 – pearl / chameleon:** P2 + `iridescence: 0.3–1.0`, `iridescenceIOR: 1.3–1.8`, `iridescenceThicknessMinimum: 250`, `iridescenceThicknessMaximum: 600` (my estimate; tune by eye). Turn off on mobile (LUSTRE precedent).
**Recipe P4 – matte / satin wrap:** `metalness 0–0.3, roughness 0.55–0.75, clearcoat 0` (or `clearcoat 1, clearcoatRoughness 0.5–0.7` for satin). Optional `sheen 0.2, sheenColor` ≈ body colour lightened, `sheenRoughness 0.8` for a soft grazing-angle lift.
**Orange peel:** a low-amplitude tiling noise as `clearcoatNormalMap` with `clearcoatNormalScale ≈ (0.02–0.05, -0.02–-0.05)` breaks up perfect mirror reflections on large panels — subtle but it is what makes reflections read as "painted metal" rather than "chrome plastic". Requires UVs.
**Sparkle shader:** for hero/close cameras only; inject into `normal_fragment_maps` or after `lights_fragment_end` via `onBeforeCompile`: cell hash per 3D object-space cell → random flake normal → `pow(max(dot(reflect(-V, Nflake), L), 0), 200–1000)` × sun colour × fade by `fwidth(cellCoord)` (flakes-per-pixel) so it fades to smooth at distance (Maxon/Jakob logic). Cost ≈ a few ALU ops + 1 hash per pixel; one extra shader variant.

### Gaps
- No published numeric values from commercial web configurators (Porsche/BMW/etc.) were found; the CarConcept README gives structure but not numbers.
- Unreal Automotive pack default parameter numbers not retrieved (docs describe features only).
- physicallybased.info flake size (100–400 µm) seems large compared to common automotive literature (often tens of µm); I did not verify further.

---

## Q2. Tyres, rims/alloys (anisotropy), chrome, plastic trim, carbon fibre, brakes, interior

### Takeaway
Tyre rubber is a very dark dielectric (linear albedo ≈ 0.023 ≈ sRGB #2a2a2a, roughness ≈ 0.7); metals need metalness 1 with bright, slightly tinted base colours (Filament: metals sRGB 0.66–1.0); chrome = chromium colour with roughness ≈ 0.02–0.08. MeshPhysicalMaterial `anisotropy` (0–1) gives brushed/machined metal but **requires UVs or tangents** (it builds a TBN from `vUv` derivatives when no tangent attribute exists), so for UV-less wheels you need procedural UVs or an `anisotropyMap`/shader that encodes radial direction.

### Cited Findings
- physicallybased.info (linear values): **Tire** colour 0.023 (grey), metalness 0, roughness 0.7, IOR 1.5; **Chromium** 0.654/0.685/0.701, specularColor 0.591/0.675/0.703; **Aluminum** 0.916/0.923/0.924; **Stainless Steel** 0.669/0.639/0.598; **Iron** 0.530/0.513/0.494; **Titanium** 0.441/0.400/0.361; **Silver** 0.991/0.985/0.974; **Asphalt (fresh)** 0.043/0.041/0.040; **Glass** 1/1/1, IOR 1.52, transmission 1; **Plastic (PC)** IOR 1.5848, **(Acrylic/PMMA)** 1.4905, **(PP)** 1.492 — [Physically Based API](https://api.physicallybased.info/materials)
- Filament sRGB metal colours: Aluminum (0.91, 0.92, 0.92) #e8eaea, Iron (0.77, 0.78, 0.78) #c4c6c6, Titanium (0.76, 0.73, 0.69) #c1baaf, Silver #f7f4e8; dielectric base colour range sRGB ~10–240 (0.04–0.94), metals 170–255 (0.66–1.0); dielectric reflectance 0.5 = 4% default, plastics/glass 4–5%; avoid below 2% — [Filament Materials guide](https://google.github.io/filament/main/materials.html)
- three.js `anisotropy` 0–1 (Filament uses -1..1; three.js uses `anisotropyRotation` in radians CCW from tangent instead); `anisotropyMap` RG = direction in [-1,1] tangent/bitangent space, B = strength multiplied by `anisotropy`; non-colour data. Docs example: `{ metalness: 1, roughness: 0.4, anisotropy: 0.8, anisotropyRotation: Math.PI/2 }` — [three.js MeshPhysicalMaterial docs](https://threejs.org/docs/pages/MeshPhysicalMaterial.html); [MeshPhysicalMaterial.js r187](https://github.com/mrdoob/three.js/blob/r187/src/materials/MeshPhysicalMaterial.js)
- In r187's `normal_fragment_begin`, `USE_ANISOTROPY` builds `tbn` from `vTangent/vBitangent` if the geometry has tangents, else `getTangentFrame(-vViewPosition, normal, vUv)` (screen-space derivatives of position and UV) — so anisotropy direction follows the UV layout — [normal_fragment_begin.glsl.js r187](https://github.com/mrdoob/three.js/blob/r187/src/renderers/shaders/ShaderChunk/normal_fragment_begin.glsl.js)
- Filament: anisotropic model "costs slightly more"; don't set it unless needed; brushed metal is the canonical example — [Filament Materials guide](https://google.github.io/filament/main/materials.html)
- CarConcept tyres: detailed tread geometry replaced by a simple tube + tiled tread normal map (512×128), vertices per wheel dropped 10,260 → 324; normal maps preferred over fine geometry because texture filtering avoids distant aliasing; tiny parts (<3 cm) culled — [Khronos CarConcept README](https://github.com/KhronosGroup/glTF-Sample-Assets/blob/main/Models/CarConcept/README.md)
- The three.js clearcoat example uses a carbon-fibre diffuse + normal map tiled 10×10 under `clearcoat 1, clearcoatRoughness 0.1, roughness 0.5` — [three.js r187 clearcoat example](https://github.com/mrdoob/three.js/blob/r187/examples/webgl_materials_physical_clearcoat.html)
- `sheen`/`sheenColor`/`sheenRoughness` are for cloth/fabric; `diffuseRoughness` (EON) for rough diffuse like fabric/suede — [three.js MeshPhysicalMaterial docs](https://threejs.org/docs/pages/MeshPhysicalMaterial.html)

### Inferences (recipes — values are my synthesis from the references above)
| Part | Material | Parameters |
|---|---|---|
| Tyre tread/sidewall | Standard | `color 0x2a2a2a`→ go slightly darker for new tyres `0x1c1c1c`–`0x262626`; `metalness 0`; `roughness 0.75–0.9` (tread 0.9, sidewall 0.7–0.8; worn/dusty sidewalls lighter grey `0x333330`). Add `normalMap` tread (see procedural) and sidewall lettering. Never pure black 0x000000. |
| Painted alloy (silver) | Standard | `color 0xc8cacc`, `metalness 1`, `roughness 0.25–0.35` (painted silver is metallic paint: alternatively Physical with `clearcoat 1, clearcoatRoughness 0.05`) |
| Machined / diamond-cut face | Physical | `color 0xe8eaea` (aluminium), `metalness 1`, `roughness 0.15–0.25`, `anisotropy 0.6–0.9` with radial/circumferential direction (needs UVs/tangents or `anisotropyMap`), optional `clearcoat 1, clearcoatRoughness 0.03` (lacquered) |
| Gloss black / gunmetal rim | Physical | black: `color 0x0d0d0d, metalness 0, roughness 0.3, clearcoat 1, clearcoatRoughness 0.05`; gunmetal: `color 0x4a4d50, metalness 1, roughness 0.35` |
| Chrome | Standard | `color 0xd3d8da` (≈ chromium linear .654/.685/.701), `metalness 1`, `roughness 0.02–0.08`. Pure white `0xffffff` chrome looks too bright/“silver paint”. Chrome is 100% environment — useless without `scene.environment`. |
| Brushed aluminium/stainless trim | Physical | `color 0xd5d1cb` (stainless) / `0xe8eaea` (alu), `metalness 1`, `roughness 0.3–0.4`, `anisotropy 0.7–0.9`, `anisotropyRotation` 0 or π/2 depending on UV direction |
| Brake disc | Standard | cast iron, machined: `color 0x8a8a88`, `metalness 1`, `roughness 0.35–0.45`; worn rim area darker/rougher; concentric anisotropy optional. Carbon-ceramic: `color 0x3a3a3a, metalness 0.2, roughness 0.6` |
| Brake caliper | Physical | painted: saturated colour (e.g. `0xd01818` / `0xe0b000`), `metalness 0`, `roughness 0.4`, `clearcoat 0.6–1, clearcoatRoughness 0.15` |
| Unpainted plastic trim (bumper lower, mirror base) | Standard | `color 0x1e1e1e`–`0x2a2a2a`, `metalness 0`, `roughness 0.6–0.75` (textured PP). Gloss piano-black trim: `0x080808, roughness 0.08, Physical clearcoat 1` |
| Carbon fibre | Physical | `color 0x1a1a1a`, `metalness 0.3–0.5` (or 0 with procedural weave map), `roughness 0.4`, weave as `map`+`normalMap` (2×2 twill, see procedural), `clearcoat 1`, `clearcoatRoughness 0.03–0.08` |
| Rubber seals / wipers | Standard | `color 0x151515`, `roughness 0.85`, `metalness 0` |
| Interior leather | Physical (or Standard for perf) | `color` dark (`0x2b2420` brown, `0x1b1b1b` black), `metalness 0`, `roughness 0.55–0.7`, optional `sheen 0.3, sheenRoughness 0.6`; Alcantara/fabric: `roughness 0.9, sheen 0.5–1.0, sheenColor` slightly lighter than base, `sheenRoughness 0.8` |
| Dashboard plastic | Standard | `0x1f1f1f`, `roughness 0.7–0.85` |
| Exhaust tip | Standard | stainless recipe, `roughness 0.2`; inner part `0x101010, roughness 0.9` (soot) |
| Number plate / badges | Standard | badge = chrome recipe; plate = `0xf2f2f0, roughness 0.4` (or `retroreflectivity` (r187 Physical) ~0.5 for night headlight bounce — new property, use sparingly) |

- In a racing game, wheels/tyres/discs/calipers can all be `MeshStandardMaterial` except machined faces needing anisotropy; Physical only where a clearcoat/anisotropy feature is actually visible.
- Anisotropy for spinning wheels: direction should be circumferential. If the rim mesh has planar/cylindrical UVs, set `anisotropyRotation`; otherwise generate an `anisotropyMap` encoding `(cos θ, sin θ)` tangent around the hub centre in a planar UV projection you assign yourself (compute UVs = rim-local XY projection, then a radial-direction map is trivial). Without valid UVs the derivative TBN is degenerate and anisotropy streaks will look random.
- Motion: at racing speed the rim blurs; spending Physical/anisotropy on rims mostly matters in garage/menu views. Consider swapping to a Standard rim material in-race (LOD material).

### Gaps
- No authoritative published numbers for brake-disc or leather roughness were found; table values are reasoned estimates.
- No three.js-specific example of radial anisotropy maps for wheels was found (the official anisotropy demo HTML wasn't located at `examples/webgl_materials_anisotropy.html` in r187 — 404).

---

## Q3. Glass, light lenses, emissive LEDs: transmission vs transparency, cost, tint, values for ACES + bloom

### Takeaway
`transmission` is physically nicer but triggers an extra per-camera render pass in which **all opaque objects are rendered again** into a mip-mapped, MSAA HalfFloat render target, and transmissive surfaces cannot see other transmissive/transparent surfaces. For several cars at game frame rates, use `transparent: true` + low `opacity` + strong env reflections for windows (or one transmissive material at reduced `renderer.transmissionResolutionScale`). For lights, use a separate emissive inner mesh with emissiveIntensity pushed above 1 (HDR) so bloom thresholds catch them.

### Cited Findings
- r187 `renderTransmissionPass`: creates per-camera `WebGLRenderTarget` with `generateMipmaps: true`, `HalfFloatType` (if `EXT_color_buffer_half_float`/`float`), `LinearMipmapLinearFilter`, `samples: Math.max(4, capabilities.samples)` ("to avoid feedback loops, the transmission render target requires a resolve"); sized `viewport × renderer.transmissionResolutionScale` (default 1.0), renders the opaque list into it, then resolves MSAA and generates mipmaps each frame — [WebGLRenderer.js r187](https://github.com/mrdoob/three.js/blob/r187/src/renderers/WebGLRenderer.js)
- Docs: MeshPhysicalMaterial costs more per pixel than other built-ins; each enabled feature adds cost; when `transmission` > 0 set `opacity` to 1; `thickness` 0 = thin-walled; `attenuationColor`/`attenuationDistance` tint by volume; `dispersion` only affects transmissive objects — [three.js MeshPhysicalMaterial docs](https://threejs.org/docs/pages/MeshPhysicalMaterial.html)
- Forum (Jan 2023): drcmda reports drei `MeshTransmissionMaterial` with a small buffer at ~0.2 ms vs `MeshPhysicalMaterial` transmission "consistently over 2ms"; "if you use roughness even a resolution of 32x32px will work"; the OP observed draw calls/triangles increase with transmission — [three.js forum thread 46663](https://discourse.threejs.org/t/draw-call-and-triangles-amount-increases-when-having-a-physical-material-with-transmission/46663.md) (note: `transmissionResolutionScale` now provides the built-in way to shrink the buffer)
- three.js cannot show transmissive surfaces through other transmissive surfaces (limitation of the real-time approximation); a GitHub PR notes WebGLRenderer renders all opaque objects twice when a transmission material is present; one user reported 20 FPS with transmission vs 40 without — [three.js forum & PR results summarised via search](https://discourse.threejs.org/t/transmission-effect-pbr-material-performance/59274); [three.js PR #28423](https://github.com/mrdoob/three.js/pull/28423) (search-snippet level; not individually fetched)
- CarConcept: transmission used for windshield/windows; glass excluded from AO bake so it doesn't darken the interior; dashboard emissive uses KHR_materials_emissive_strength — [Khronos CarConcept README](https://github.com/KhronosGroup/glTF-Sample-Assets/blob/main/Models/CarConcept/README.md)
- Bloom: UnrealBloomPass threshold is a luminance threshold — with threshold 1, only values > 1 bloom; common pattern is `emissive` colour + `emissiveIntensity ≈ 10` and `toneMapped: false` on the glowing material so only it blooms — [three.js forum bloom threshold thread](https://discourse.threejs.org/t/what-does-the-threshold-in-unrealbloompass-means-and-how-to-make-a-color-just-pass-that-threshold-a-bit-how-to-calculate-the-threshold-for-a-color/60984) (search-snippet level)
- In r187, `renderer.setEffects()` requires `outputBufferType` HalfFloatType/FloatType ("Use HalfFloatType for HDR rendering with tone mapping and post-processing support") — [WebGLRenderer.js r187](https://github.com/mrdoob/three.js/blob/r187/src/renderers/WebGLRenderer.js)
- physicallybased.info glass IOR 1.52; polycarbonate (headlight lens material) IOR 1.5848, acrylic/PMMA (taillight lens) 1.4905 — [Physically Based API](https://api.physicallybased.info/materials)

### Inferences
**Recipe G1 – cheap window glass (recommended in-race):**
```js
new THREE.MeshPhysicalMaterial({   // Standard also works; Physical only for specularIntensity/ior control
  color: 0x0a0e10, metalness: 0, roughness: 0.02,
  transparent: true, opacity: 0.35,  // 0.25–0.45 front/side; rear/privacy 0.6–0.8 with color 0x050607
  envMapIntensity: 1.5,              // reflections are what sell glass
  depthWrite: false, side: THREE.FrontSide,
});
```
Dark tinted colour + low opacity hides the (usually empty/low-poly) interior; reflections stay strong because specular isn't multiplied by opacity in the same way as diffuse (verify visually). Set `renderOrder` so glass draws after the body. If the cabin is unmodelled, opacity 0.6–0.85 and very dark colour.
**Recipe G2 – transmission glass (menu/garage only):** `transmission 1, roughness 0.02–0.05, thickness 0.0 (thin-walled panes), ior 1.52, color 0xd8e6e6` (slight green-blue tint) or `attenuationColor 0x88aa99, attenuationDistance 0.5` with small thickness; set `renderer.transmissionResolutionScale = 0.5`. Merge all panes of a car into ONE mesh/material; still one extra opaque pass per camera regardless of count (pass is shared), but per-pixel cost scales with screen coverage.
**Headlight assembly:** outer lens = G1 with `opacity 0.15–0.25, roughness 0.0, color 0xffffff`; reflector/housing = chrome recipe (`roughness 0.05–0.15`) — the chrome bowl behind clear polycarbonate is what reads as "headlight". LED/DRL emitter = `MeshStandardMaterial({ color: 0x000000, emissive: 0xfff4e0, emissiveIntensity: 3–8 })` (headlights on), DRL strip 2–4. With ACESFilmic, emissive 1.0 gets compressed to < 1 output, so intensities of 3–10 are needed to look "lit" and to exceed a bloom threshold of ~0.8–1.0 (bloom operates pre-tone-mapping when using an HDR composer).
**Taillights:** lens = Physical `color 0x8a0000`, `metalness 0`, `roughness 0.05`, `transparent, opacity 0.7–0.85` (or `transmission 1` + `attenuationColor 0xff0000` in garage); emitter: off = `emissive 0xff1010, emissiveIntensity 0.3–0.5` (subtle glow, real tail lamps are lit when driving), brake = 4–8. Indicators `0xff8a00`. Reverse `0xffffff`.
**Without separate emitter meshes:** clone the lens material and set `emissive` on it; but then the lens loses its specular-over-glow look.
**Cost ranking (cheapest → dearest):** opaque Standard < Standard transparent (sorting, overdraw) < Physical + clearcoat < Physical + transmission (extra full opaque scene pass + MSAA resolve + mip generation per frame). For N cars, keep `transmission` off; one transmissive player-car windshield is the most you'd spend.

### Gaps
- No quantitative benchmark found for r187 transmission pass cost with `transmissionResolutionScale` < 1 on typical hardware; drcmda's 0.2 ms vs 2 ms figures are from 2023 and a different material.
- No authoritative source found for real-world headlight emissive values in three.js units; numbers above are practical tuning ranges, not measured.

---

## Q4. Common mistakes that make cars look like plastic toys, and fixes

### Takeaway
Most "toy" looks come from: no environment map (metals/clearcoat render black or flat), uniform mid roughness on every part, metalness 0.5-ish everywhere, over-saturated / out-of-range base colours, pure-black tyres, no contact shadow / AO, and missing tone mapping. Fix by giving every part a physically plausible value class, an HDR/PMREM environment, ACES/AgX tone mapping, and AO.

### Cited Findings
- three.js docs: specify an environment map for best results with MeshPhysicalMaterial — [three.js MeshPhysicalMaterial docs](https://threejs.org/docs/pages/MeshPhysicalMaterial.html)
- The official car example relies on an HDR `scene.environment` + ACES tone mapping at exposure 0.85 — [three.js webgl_materials_car source](https://github.com/mrdoob/three.js/blob/dev/examples/webgl_materials_car.html)
- Filament: dielectric base colours should be within sRGB ~0.04–0.94, metals 0.66–1.0; reflectance below 2% doesn't exist in reality — [Filament Materials guide](https://google.github.io/filament/main/materials.html)
- physicallybased.info tire albedo (linear) 0.023 — i.e. not 0 — [Physically Based API](https://api.physicallybased.info/materials)
- CarConcept: bake one shared AO texture for the whole asset; rasterisers benefit even though path tracers ignore it; bake AO with doors open then zero paint AO strength to avoid leftover shadows — [Khronos CarConcept README](https://github.com/KhronosGroup/glTF-Sample-Assets/blob/main/Models/CarConcept/README.md)
- LUSTRE builds its reflections from a PMREM of a small procedural studio scene (light panels + softboxes) — strong, structured highlights rather than a uniform sky — [three.js forum: LUSTRE](https://discourse.threejs.org/t/lustre-a-car-detailing-page-where-scrolling-changes-the-paint-finish/94907)
- three.js ships `RoomEnvironment` (and `ColorEnvironment`, `DebugEnvironment` in r187 `examples/jsm/environments/`) for procedural env maps via PMREMGenerator — verified in local `node_modules/three/examples/jsm/environments` (r187)

### Inferences
| Mistake | Fix |
|---|---|
| No `scene.environment` (or only lights) | PMREM of `RoomEnvironment` or a custom studio scene with emissive strip panels; for a track, a 1k HDR or a cube camera captured occasionally (not per frame). Metals and clearcoat are invisible without it. |
| Same roughness everywhere (e.g. glTF default roughness 1 or exporter 0.5) | Assign by class: paint coat 0.03, chrome 0.05, glass 0.02, rubber 0.8–0.9, plastic 0.65, interior 0.7+. Contrast between glossy body and matte trim/tyres is the #1 realism cue. |
| Exporter defaults `metalness 1` or 0.5 on everything | Metalness is binary-ish: 1 for bare metals, 0 for paint base/plastic/rubber/glass; intermediate only for metallic paint base (0.5–0.8) |
| Saturated pure colours (0xff0000) | Real paint ~ sRGB 0.6–0.8 max channel; e.g. red `0xb01010`, not `0xff0000`; keep dielectrics ≤ 0.94 |
| Pure black tyres/trim (0x000000) | `0x1c1c1c`–`0x2a2a2a`; black paint `0x0a0a0a` + clearcoat |
| Clearcoat roughness too high (looks like rubber) or base roughness 0 + metalness 1 (looks like chrome toy) | clearcoatRoughness ≤ 0.05; base roughness 0.3–0.5 under the coat |
| No AO / contact shadow → car floats | Bake per-vertex AO at load (raycast hemisphere sampling into a `color` attribute or `aoMap` via generated UV2), add a blurred contact-shadow plane/decal under each car (cheapest), or SSAO/GTAO pass (costly for whole scene) |
| Wheel arches/interior lit like exterior | darken by vertex AO or a dark "cavity" material on inner arch meshes (`0x0a0a0a, roughness 1`) |
| No tone mapping / wrong output colour space | `ACESFilmicToneMapping` or `AgXToneMapping`, exposure ~0.8–1.0, output sRGB (default) |
| Perfect flat reflections on huge panels | subtle orange-peel `clearcoatNormalMap`, or flake normal, or slight geometry normal noise |
| Interior visible through clear glass | tint glass darker/opacity higher (G1) |

### Gaps
- No single authoritative "toy car" checklist source found; the table synthesises the cited guidance with common practice.

---

## Q5. Procedural textures and automatic material assignment from mesh/material names

### Takeaway
The official Ferrari example and Khronos guidance both depend on logical part names; for arbitrary glTF cars a keyword/regex classifier over `mesh.name`, `material.name` and parent node names, with fallback heuristics (colour, size, position, original PBR values), is the practical approach. Procedural maps (flakes, tread, sidewall text, carbon weave, orange peel) can be generated once on a canvas and shared by all cars.

### Cited Findings
- Ferrari example assigns by exact object names: `body`, `rim_fl/fr/rr/rl`, `trim`, `glass`, `wheel_*` — [three.js webgl_materials_car source](https://github.com/mrdoob/three.js/blob/dev/examples/webgl_materials_car.html)
- Khronos recommends clean transforms and logical names with proper pivots so parts animate correctly — [Khronos CarConcept README](https://github.com/KhronosGroup/glTF-Sample-Assets/blob/main/Models/CarConcept/README.md)
- CarConcept material names include headlight, brake light, signal light, rim, disc, hardware, Interior 1–3, dashboard, floor mat — [Khronos CarConcept README](https://github.com/KhronosGroup/glTF-Sample-Assets/blob/main/Models/CarConcept/README.md)
- `FlakesTexture` is a pure canvas generator (no assets) — [FlakesTexture.js r187](https://github.com/mrdoob/three.js/blob/r187/examples/jsm/textures/FlakesTexture.js)
- Tread as a tiled 512×128 normal map on a simple tube — [Khronos CarConcept README](https://github.com/KhronosGroup/glTF-Sample-Assets/blob/main/Models/CarConcept/README.md)
- Normal maps need UVs (or tangents); anisotropy and clearcoat normal maps share the derivative-based TBN from UVs — [normal_fragment_begin.glsl.js r187](https://github.com/mrdoob/three.js/blob/r187/src/renderers/shaders/ShaderChunk/normal_fragment_begin.glsl.js)

### Inferences
**Name classifier (order matters; first match wins; lower-case `mesh.name + ' ' + material.name + ' ' + parent.name`):**
```js
const RULES = [
  ['glass',      /glass|window|windshield|windscreen|wind_?shield|screen(?!.*dash)|vitre|cristal/],
  ['headlight',  /head_?light|headlamp|front_?light|lamp_?f|hl_|xenon|led_?f|drl/],
  ['taillight',  /tail_?light|rear_?light|brake_?light|stop_?light|lamp_?r|tl_/],
  ['indicator',  /indicator|blinker|turn_?signal|signal/],
  ['lens',       /lens|lamp|light(?!.*(bar|map))/],
  ['tyre',       /tyre|tire|rubber|pneu|reifen/],
  ['caliper',    /caliper|brake_?clamp/],
  ['disc',       /disc|disk|rotor/],
  ['rim',        /rim|wheel(?!.*(arch|well|house))|alloy|felge|hub|spoke/],
  ['chrome',     /chrome|chrom|mirror_?glass|exhaust|tip|badge|emblem|logo/],
  ['carbon',     /carbon|cf_|fibre|fiber/],
  ['interior',   /interior|seat|dash|steer|cabin|leather|console|door_?card|carpet|mat/],
  ['plate',      /plate|license|licence|kenteken/],
  ['trim',       /trim|grill|grille|bumper_?low|plastic|black|mesh|vent|diffuser|splitter|seal|wiper|mirror/],
  ['body',       /body|paint|carpaint|car_?paint|shell|hood|bonnet|door|fender|wing|roof|trunk|boot|bumper|quarter|panel|spoiler/],
];
```
**Fallback heuristics when names are junk (`Object_12`, `Material.003`):**
- Use the source glTF material: `transmission>0` or `opacity<0.95` → glass/lens; `emissive` non-black → light; `metalness>0.8 && roughness<0.2` → chrome; very dark (luminance < 0.05) & rough → tyre/trim; largest-surface-area material with saturated colour → **body paint** (sum triangle areas per material; the paint is almost always the largest or second-largest).
- Geometry: meshes whose bounding box is a torus-like cylinder at wheel positions (near the 4 lowest-corner hubs) → wheel parts; inside that group darkest = tyre, metallic/bright = rim.
- Position: lights near min/max Z extremes; red/orange at rear = taillight.
- Keep a per-model override JSON for the cars shipped with the game (cheap and deterministic), and run the classifier only as a fallback/dev tool that prints its guesses.

**Procedural textures (generate once at startup, share across all cars):**
- **Flakes normal:** `FlakesTexture` (512²) or custom: per-pixel random normal (cheaper, finer) — CarConcept used per-pixel noise with nearest filtering. Repeat high (20–60) so flakes are sub-pixel to ~2 px at race distances; mipmaps average to flat → paint smooths with distance (desired).
- **Orange peel (clearcoatNormalMap):** 256² tileable value noise blurred (radius ~4 px) → height → normal (Sobel); normalScale 0.02–0.05.
- **Tyre tread normal (512×128, tiled around circumference):** draw tread blocks/grooves as a height map on canvas (black grooves = low), convert to normal via Sobel; `repeat.x` = number of tread repeats around the tyre (e.g. 8–16). Needs cylindrical UVs: if missing, compute `u = atan2(y,x)/(2π)+0.5`, `v = axial` in wheel-local space.
- **Sidewall lettering:** canvas 2048×256 strip, `ctx.font = 'bold 120px sans-serif'`, draw brand/size text in grey `#3a3a3a` on `#262626` (raised rubber is barely lighter) → use as `map` + a height→normal for embossing; map onto sidewall with polar UVs (`u` = angle, `v` = radius). Also a slight roughness change (letters smoother 0.6 vs 0.8) via `roughnessMap`.
- **Carbon-fibre 2×2 twill:** 128² canvas: grid of 8 px cells, alternate warp/weft per diagonal shift; each cell a gradient ellipse (light centre `#3a3a3a`, dark edge `#0e0e0e`) → `map`; same layout as normal map with cells' normals tilted along fibre direction; optionally an `anisotropyMap` alternating 0°/90° per cell (needs UVs). Repeat so a cell ≈ 2–4 mm on the car.
- **Brake disc:** radial canvas: concentric fine lines (rotational machining) in roughnessMap, drilled holes as alphaTest map, darker heat ring.
- **Triplanar fallback for UV-less meshes:** for flakes/orange peel/dirt use `onBeforeCompile` to compute noise from object-space position (`vec3 p = (modelInverse * worldPos)`) — avoids needing UVs and avoids texture seams; cost ~3 noise evaluations/pixel.
- **Dirt/wear (LUSTRE approach):** 3D noise (2 octaves) raises roughness / lowers clearcoat near bottom of car (mask by object-space Y) — cheap and adds realism.
- **Vertex AO at load:** for each vertex cast ~16–32 hemisphere rays against the car's own BVH (three-mesh-bvh) once at load or offline; store in `color` attribute and multiply via `vertexColors` (or as aoMap if UVs exist). One-time cost, zero runtime cost.

**Performance notes for a several-car race:**
- Share materials across cars of the same colour; clone only for colour changes; avoid toggling Physical features at runtime (recompile).
- One Physical paint per car (clearcoat only, no iridescence/sheen in-race), everything else Standard; no transmission in-race; transparent glass instead.
- Material LOD: swap paint to Standard (`roughness 0.15, metalness 0.5`) for distant AI cars if fill-rate bound.
- Use `renderer.compile` / `compileAsync` on load to avoid hitches when new material variants first appear.

### Gaps
- No published, reusable keyword classifier for arbitrary glTF car part names was found; the regex list is my construction and should be tested against the project's actual models.
- Per-vertex AO quality on low-poly colour-only models is untested; may need tessellation or a baked aoMap with generated UV2 (xatlas) for good results.
