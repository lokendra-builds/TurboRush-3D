# Additional free, textured, fictional car models (CC0 / CC-BY) beyond the sources already searched

Scope: sources not covered by the earlier search (Objaverse 1.0, Khronos samples, Poly Haven, Kenney, Quaternius, three.js/Babylon assets, OpenGameArt in part). Models already held by the project are not repeated. Research date: 2026-11-27. "Verified" means the URL answered HTTP 200/206 to a curl HEAD or ranged GET, or the Sketchfab public API returned the model's metadata.

## Q1. Do Objaverse-XL or other open datasets (ShapeNet, GSO, ABO, CARLA and similar) contain usable, permissively licensed, textured car models with direct download?

### Takeaway
In practice, no. Objaverse-XL's GitHub portion has about 2.7k car-named glTF/GLB files with direct raw URLs, but its licence field is the repository's code licence (MIT, Apache and so on), not a licence for the art. Many files are untraced Sketchfab rips of real-brand cars, and the ones with a clear origin are low-poly. ShapeNet and ABO are non-commercial. CARLA's assets are CC-BY on paper, but they are real-brand cars in Unreal format.

### Cited Findings
- Objaverse-XL on Hugging Face has metadata parquets per source: github.parquet (~797 MB), thingiverse.parquet (~340 MB), sketchfab.parquet (~80 MB, the same Sketchfab set as Objaverse 1.0) and smithsonian.parquet (~0.3 MB). The columns are fileIdentifier, source, license, fileType, sha256 and metadata. — [HF tree API](https://huggingface.co/api/datasets/allenai/objaverse-xl/tree/main?recursive=true)
- I queried github.parquet remotely with DuckDB, filtering for glb/gltf files whose path contains car/vehicle/supercar/sedan/coupe and similar words. **2,757 files matched.** Their licences: None 2,304; MIT 325; Apache-2.0 72; GPL-3.0 29; **CC0-1.0 8**; others a handful. — [github.parquet](https://huggingface.co/datasets/allenai/objaverse-xl/resolve/main/github/github.parquet)
- The licence values are the GitHub repo licence. Examples showing that these do not cover the art:
  - `DhaniaKamalia/WebXRCar/.../mclaren-car/Model/car.glb` (Apache)
  - `pratikyadav/maps/.../ferrari_458_italia/scene.gltf` and `2017_kia_sportage/scene.gltf` (Apache; the folder names follow Sketchfab's export layout)
  - `gecko0307/vehicle-demo/data/car/porsche_911.gltf` (Boost)
  - `metadriverse/metadrive/.../vehicle/ferra|lada|beetle/vehicle.gltf` (Apache)
  - Source for all of these: [github.parquet](https://huggingface.co/datasets/allenai/objaverse-xl/resolve/main/github/github.parquet)
- Sample checks of permissively tagged, non-brand hits (ranged GET of the GLB JSON header, all HTTP 206) found only low-poly game props:
  - AndyGura/gg-web-engine `car_0.glb`: 109 KB, 1 image, copyright "Gurakl Games".
  - punctuationpictures `car.glb` (CC0 repo): 77 KB, 0 images.
  - alexichepura/bevy_garage `car-race.glb`: 25 KB, 0 images.
  - Term164/town-planner `car1_blue.gltf`: 3 images, separate tire nodes, low-poly.
  - Sources: [car_0.glb](https://raw.githubusercontent.com/AndyGura/gg-web-engine/f749e820ff6265fa451b12b24c57ebe08e1f9841/examples/fly-city/src/assets/car_0.glb), [car.glb](https://raw.githubusercontent.com/punctuationpictures/travelling-salesman/317cfd7ca0acd21f4872601301012861660f0919/static/geometry/cars/car.glb), [car-race.glb](https://raw.githubusercontent.com/alexichepura/bevy_garage/7f21cf37ee3621c99a818212b656290d4acf9487/assets/car-race.glb), [car1_blue.gltf](https://raw.githubusercontent.com/Term164/town-planner/a1225851e71d9202458d0d36f277034444863a04/assets/models/cars/car1_blue/car1_blue.gltf)
- ShapeNet terms: "Researcher shall use the Database only for non-commercial research and educational purposes". Access needs an account approved by an administrator. — [ShapeNet terms](https://www.shapenet.org/terms)
- Amazon Berkeley Objects (7,953 glTF 2.0 product models) is released under CC BY-NC 4.0. It is also household products, not cars. — [ABO paper](https://arxiv.org/abs/2110.06199v2), [AWS listing](https://aws.amazon.com/marketplace/pp/prodview-ygocdgcstr7v2)
- CARLA README: "CARLA specific assets are distributed under CC-BY License". It also says Unreal Engine 4 "follows its own license terms". — [CARLA README](https://raw.githubusercontent.com/carla-simulator/carla/master/README.md)
- MetaDrive's vehicle folders are named after real cars ("ferra", "lada", "beetle"). — [github.parquet listing](https://huggingface.co/datasets/allenai/objaverse-xl/resolve/main/github/github.parquet)

### Inferences
- Objaverse-XL GitHub is not a safe source. To use any file you would have to trace its real author and licence by hand, and the traceable ones fall far below Goblin quality.
- Thingiverse files are untextured STL, so they are not useful here. Smithsonian (~0.3 MB of metadata) holds museum scans, so any cars there would be real historical vehicles.
- CARLA's vehicles are recognisable real cars (Tesla, Audi, Mustang and others, from memory of CARLA's blueprint library; not re-verified here). They are Unreal .uasset files, not glTF, and some use Epic marketplace materials. They fail the "fictional" rule and are hard to extract.
- Google Scanned Objects is household items, so no realistic cars (not re-verified this session).

### Gaps
- I did not scan Objaverse-XL's 2,304 unlicensed or MIT hits one by one. A manual pass might find a few originals, but provenance would still be unknown.
- I did not check CARLA's vehicle list in its current docs during this session.

## Q2. Which other sites offer CC0/CC-BY car models with direct download? (licence, login, formats, quality, examples)

### Takeaway
The best new no-login source is **Stunt Rally 3** on GitHub. Every car has a per-car about.txt naming its author, licence (CC0 / CC-BY / CC-BY-SA) and original URL, and .blend sources are on raw.githubusercontent. But most of its cars are real-brand copies or sci-fi oddities, and the textures are older non-PBR sets, so it adds at most 1–2 usable cars. Poly Pizza, ambientCG, itch.io and Godot demos offer only low-poly cars or none. BlendSwap and Fab need a login.

### Cited Findings
**Stunt Rally 3 (GitHub, no login)**
- The project aims to use only "CC0, CC-BY or CC-BY-SA" assets. Its docs admit that some old car textures (underside, rear lamps) "were likely based on some unlicensed found images". — [SR3 data.md](https://raw.githubusercontent.com/stuntrally/stuntrally3/main/docs/data.md)
- The maintainer is focusing on "Sci-Fi, and concept models, not based on real vehicles". He keeps curated Sketchfab collections of CC models: [Vehicles in Stunt Rally already](https://sketchfab.com/cryham/collections/vehicles-in-stunt-rally-already-b478078f853644349fe0758b3c448170) and [Vehicles ToDo](https://sketchfab.com/cryham/collections/vehicles-todo-for-stunt-rally-327a2dd7593f47c7b97af6b806a60bb8). — [SR3 vehicles.md](https://raw.githubusercontent.com/stuntrally/stuntrally3/main/docs/vehicles.md)
- Per-car licences from about.txt in [data/cars](https://github.com/stuntrally/stuntrally3/tree/main/data/cars) (names from [cars.xml](https://raw.githubusercontent.com/stuntrally/stuntrally3/main/config/cars.xml)):
  - **LF "Tiger"**: MasterLife, CC-BY, "Created from scratch". It looks strongly like a Lexus LC (spindle grille, seen in [the LF preview](https://raw.githubusercontent.com/stuntrally/stuntrally3/main/data/cars/_previews/LF.jpg)), so it needs a brand check and is likely to be rejected.
    - The .blend is verified HTTP 200: [LF.blend](https://raw.githubusercontent.com/stuntrally/blendfiles/master/cars/LF/LF.blend) (5.2 MB).
    - Game meshes are Ogre `.mesh` with separate front and rear wheel meshes.
    - Textures are old-style: body colour, reflection/spec and interior PNGs, no normal or roughness maps ([textures dir](https://github.com/stuntrally/stuntrally3/tree/main/data/cars/LF/textures)).
  - **Real-brand, so excluded:**
    - Y7 = `veneno.blend` (Lamborghini Veneno, CC-BY) — [blendfiles/cars/Y7](https://github.com/stuntrally/blendfiles/tree/master/cars/Y7)
    - XZ = `bmw_m3_gt3.blend` (CC0) — [blendfiles/cars/XZ](https://github.com/stuntrally/blendfiles/tree/master/cars/XZ)
    - SZ = `suzuki-escudo.blend` — [blendfiles/cars/SZ](https://github.com/stuntrally/blendfiles/tree/master/cars/SZ)
    - ES = "mitsubshi-lancer-evo-9" (CC-BY-SA)
    - HI = Hyundai i20 (CC-BY)
    - SX = "subaru-brz-varis" (CC-BY)
  - **Sci-fi / off-road, not road cars:** 3B "Scorpion" (Valery Kharitonov, CC-BY 4.0, a three-wheeled sci-fi buggy, seen in [the 3B preview](https://raw.githubusercontent.com/stuntrally/stuntrally3/main/data/cars/_previews/3B.jpg)), BE "Gazelle" (TooManyDemons, CC-BY 4.0, a two-wheeler), MO monster truck, U8, UV, TW, TU off-roaders, V1–V3 spaceships. YG is the Goblin, which the project already has.
  - **unityfan777 vehicles:** R1–R3 are unityfan777 "FREE Sci-Fi Vehicle 001 / 012-01 / 007", recorded as "CC Zero". — [R1 about.txt](https://raw.githubusercontent.com/stuntrally/stuntrally3/main/data/cars/R1/about.txt)

**Sketchfab (identification only; downloads need login)**
- The API download endpoint returns **HTTP 401** without a token (tested on the Goblin uid). — [API endpoint](https://api.sketchfab.com/v3/models/0a20e49ad5774d778567cb5c3f345786/download)
- Searching the public API with `license=cc0` for cars returns museum and nature scans and no cars. — [Sketchfab search API](https://api.sketchfab.com/v3/search?type=models&q=car&license=cc0&downloadable=true)
- **unityfan777's "FREE Concept Car" models are now labelled "Free Standard" on Sketchfab, not CC0, even though the titles still say "public domain (CC0)".** — [Concept Car 037](https://sketchfab.com/3d-models/none-646a3a31b0224379b6e767abc34d58dd), [user listing via API](https://api.sketchfab.com/v3/models?user=unityfan777&downloadable=true)
  - Later models in that series that the project does not have: Concept Car 003 (762k faces), 004 (406k), 005 (500k), 006 (544k), 007 (1.04M), 011 (320k), 025 (484k), 002-02 (507k), "Ai based ConceptCar" 049 (213k) and 050 (236k), ConceptCar 051 (331k). — same API listing
- New CC-BY fictional or generic car candidates found through the public API, all "CC Attribution" and downloadable, with face counts from the API. Each needs a Sketchfab login to download. Listed best first; follow each link for the model page:
  1. [Futuristic Muscle car (Launch Control Ready)](https://sketchfab.com/3d-models/futuristic-muscle-car-launch-control-ready-47d7ffa796d84d1bbdebe9a007028e0e) — jungle_jim, 103k faces, 2025. Tagged fiction / cyberpunk.
  2. [Cyberpunk Car](https://sketchfab.com/3d-models/cyberpunk-car-ae4c8e8009224158b7700435c4f536c4) — merttetik (Mert Tetik), 129k faces, 2023. "textured in LigidPainter", "realistic, Game-ready".
  3. [Generic Sedan Car](https://sketchfab.com/3d-models/generic-sedan-car-58c33766470d46e7b2aed542650494e5) — mmcworks (MMC Works), 113k faces, 2023. "generic design… Separated parts and rigged". Its tags list ford/vw/kia, so a visual check is needed.
  4. [Vintage Racing Car](https://sketchfab.com/3d-models/vintage-racing-car-0b4cd62e8620486f9b62c32d87d3ed0e) — jeandiz (SpatialNeglect), 86k faces, 2022, tagged 4k / pbr. Retro rather than modern.
  5. [Muscle Car Concept](https://sketchfab.com/3d-models/muscle-car-concept-aa5dbdc7d492478ababfd4d385b8339f) — ViktorKom, 137k faces, 2020, two 4K PBR texture sets. Described as "Inspired by real existing prototypes: Ch…", so it needs a brand check.
  6. [Generic Coupe "Azura"](https://sketchfab.com/3d-models/generic-coupe-azura-2e1a3699de7e4f688d328dc005ef1aac) — mk2design, 36k faces, 2024, "Free to use… credits". Tagged mitsubishi / Eclipse, so there is a likely resemblance and it needs a check.
  7. [3d model Supercar GT](https://sketchfab.com/3d-models/3d-model-supercar-gt-7900878b89b24523a4cafdb4eeb3b9c1) — zizian, 33k faces, 2023. Tagged ford / le / heritage, so it may be a Ford GT lookalike and needs a check.
  8. [Race Car 01](https://sketchfab.com/3d-models/race-car-01-7243b4952d4341ff96d2c5a9ff431238) — toddeppe, "Generic LMGT3 race car", 610k faces, 2025. Too heavy without decimation.
  9. [Cyber Vehicle](https://sketchfab.com/3d-models/cyber-vehicle-27674d0e2429461fa5604d598bf97ae5) — whisper.alt, 109k faces, three 4K sets. A flying car with a gun, not a road car.
  10. [Sci-Fi Buggy](https://sketchfab.com/3d-models/sci-fi-buggy-085bd97876a64eacbc041299ac945e9c) — tiyamakes, 162k faces, 2024. Off-road.
  11. Older and possibly already in Objaverse 1.0: [Cyberpunk Car](https://sketchfab.com/3d-models/cyberpunk-car-040f40e20e9344f5bd368e4db3d3b2ac) by SamTheCaribbean (48k faces, 2019), [DraftPunk Cyberpunk Car](https://sketchfab.com/3d-models/draftpunk-coursework-cyberpunk-car-a6d8bf6728484dcea0054e9235c2bcf0) by sipabyss (130k faces), [Sports Car Highpoly](https://sketchfab.com/3d-models/sports-car-highpoly-b7fda87c2571485c813794eb4677fa02) by kryik1023 (658k faces, an untextured texturing-challenge base).
  - Source for the whole list: [Sketchfab search API](https://api.sketchfab.com/v3/search?type=models&q=fictional+car&license=by&downloadable=true)
- The Vintage Racing Car description says "GET IT ON FAB", so Sketchfab models are now also listed on Fab, which needs an Epic login. — [model page](https://sketchfab.com/3d-models/vintage-racing-car-0b4cd62e8620486f9b62c32d87d3ed0e)

**Other sites**
- **Poly Pizza**: the API returns HTTP 401 without a key. Its car search lists low-poly models (Quaternius, Google Poly) and real-brand fan models (Mazda RX-7, Camaro, Dodge Charger, Rolls Royce). — [poly.pizza/search/car](https://poly.pizza/search/car)
- **ambientCG**: its API search for "car" with type 3DModel returns only road-line decals (RoadLines006–017), no vehicles. — [ambientCG API](https://ambientcg.com/api/v2/full_json?q=car&type=3DModel)
- **BlendSwap**: the download page `blendswap.com/blend/22108/download` serves a login page. Licences per blend include CC0 and CC-BY, but files come as .blend behind a free account. — [BlendSwap download](https://blendswap.com/blend/22108/download)
- **itch.io**:
  - CC0 car packs found are low-poly or PSX style: [Low Poly Car Randomness A01](https://kaytomasu.itch.io/low-poly-car-randomness-a01-turbo) (CC0, GLB), [A02 City](https://kaytomasu.itch.io/low-poly-car-randomness-a02-city), [PSX Style Cars](https://ggbot.itch.io/psx-style-cars) (CC0), [Car-LowPoly](https://xiuhdev.itch.io/car-lowpoly) (CC0).
  - [Void1Gaming covered car](https://void1gaming.itch.io/free-covered-car-3d-model-collection) is PBR but a covered car, with no licence confirmed.
  - itch.io downloads go through a JavaScript download page, so they are not curl-friendly.
- **Godot demo-projects truck_town**: only low-poly trucks and a car_base scene. Model credits list only a tree and a lamp from Sketchfab. — [truck_town README](https://raw.githubusercontent.com/godotengine/godot-demo-projects/master/3d/truck_town/README.md)
- **Commercial marketplaces** (CGTrader free "Royalty Free (no AI)", Superhive): their custom licences generally do not allow redistributing the raw asset in an open-source repo. — [CGTrader search results example](https://www.cgtrader.com/free-3d-models/car/luxury-car/low-poly-car-no-1)

### Inferences
- Since the Fab migration, Sketchfab's CC0 label seems to be used mainly by museums, and some former-CC0 creators now show "Free Standard". CC0 dedications cannot be revoked, so copies of unityfan777 models obtained while labelled CC0 (and recorded as CC0 by Objaverse 1.0 and Stunt Rally) should stay CC0. Their newer models with no CC0 record are "needs check": the title says CC0 but the licence field says Free Standard.
- CC-BY models downloaded by the user from Sketchfab with their own free account may be redistributed in an open-source game with attribution. That is the licence's whole point, so login is a hurdle for getting the files, not for using them.
- Stunt Rally's per-car records are useful mainly as a vetted list of licences and Sketchfab/BlendSwap sources. Its art (non-PBR, 2010s) is below the Goblin's level.

### Gaps
- Sketchfab archive metadata (GLB size, texture count, texture resolution) is not returned without auth, so the <25 MB size and texture-map completeness of the listed candidates are unverified.
- I did not visually check the Sketchfab candidates for brand resemblance. Items 3, 5, 6 and 7 carry brand tags.
- I did not search exhaustively for GitHub open-source racing games beyond SR3 (for example VDrift, Speed Dreams, SuperTuxKart). Their car licences are typically GPL, Free Art License or CC-BY-SA, which this project excludes (from prior knowledge; not re-verified).

## Q3. Realistically, can we get 6+ Goblin-quality fictional textured cars under CC0/CC-BY without login? If not, what is the best alternative?

### Takeaway
Not without a login. Beyond what the project already holds, I found **zero** new Goblin-quality, fictional, CC0/CC-BY car models with a working plain-curl URL. The no-login pool (Objaverse-XL GitHub, Poly Pizza, ambientCG, Godot demos, Stunt Rally) gives either low-poly cars, real-brand copies, or older non-PBR art. The realistic route is for the user to download about 4–8 CC-BY models from Sketchfab with a free account (Q2 list), check them for brand resemblance, convert or compress them to GLB, and credit authors in the game.

### Cited Findings
- Sketchfab download requires auth (HTTP 401 without a token). — [API endpoint](https://api.sketchfab.com/v3/models/0a20e49ad5774d778567cb5c3f345786/download)
- The search API found at least 7 newer CC-BY fictional or generic car candidates (2020–2025) in the 33k–137k face range, several with 4K PBR sets. — [Sketchfab search API](https://api.sketchfab.com/v3/search?type=models&q=concept+car&license=by&downloadable=true)
- BlendSwap and Fab also need logins. — [BlendSwap download](https://blendswap.com/blend/22108/download)

### Inferences
- **Recommended path:**
  1. The user logs into Sketchfab and downloads the glTF/GLB of the first 4–8 models on the Q2 candidate list.
  2. Record author, licence, URL and any changes (CC-BY 4.0 needs a credit and an indication of changes).
  3. Run gltf-transform to resize textures to 2K, use WebP/KTX2 and Draco/meshopt, and decimate the heavier ones to get under 25 MB.
  4. Split or rename wheel nodes where needed.
- **Second option:** paid packs whose licence explicitly allows redistribution in open-source projects are rare. Most marketplace licences forbid shipping raw assets in a public repo. One workaround is to keep paid assets out of the repo and load them at runtime from a private bucket; whether that is acceptable depends on the specific licence.
- **Third option:** re-texture what the project already has, for example making colour/livery variants of the Goblin, CarConcept, KTKR and Coupeox. This gives more on-track variety without new sourcing.

### Gaps
- No exact count of Sketchfab CC-BY fictional cars at Goblin quality exists. The API search returned about 300 hits with ≥30k faces across queries, and most were real-brand models or not cars. About 7–11 usable candidates surfaced; brand checks may cut that number.
