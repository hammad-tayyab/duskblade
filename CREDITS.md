# Credits & Asset Licences

This project uses **only free-licence assets** (CC0, MIT, Apache-2.0, or equivalent permissive licences). Every external model, texture, audio clip, or font added in later sprints must be recorded below with its source URL and licence.

## Runtime Open-Source Libraries

| Library | Author / Org | Source URL | Licence | Used in |
| --- | --- | --- | --- | --- |
| Three.js | Three.js authors | https://github.com/mrdoob/three.js | MIT | Rendering, lighting, sky, post-processing, `GLTFLoader` |
| Rapier (`@dimforge/rapier3d-compat`) | Dimforge | https://github.com/dimforge/rapier.js | Apache-2.0 | 3D physics and collision |

## External Assets

| Asset | Pack / Author | Source URL | Licence | Used in |
| --- | --- | --- | --- | --- |
| Procedural low-poly test props & plaza | In-repo (Three.js primitives) | N/A | Project | Sprint 0 (`src/scenes/boot.ts`) |
| Procedural low-poly player model | In-repo (Three.js primitives) | N/A | Project | Sprint 1 (`src/entities/player.ts`) |
| `building-small-a.glb` | Starter Kit City Builder (Kenney) | https://github.com/KenneyNL/Starter-Kit-City-Builder | CC0 1.0 Universal (https://creativecommons.org/publicdomain/zero/1.0/) | Sprint 2 — Finished Urban street (`public/models/urban/`) |
| `building-small-b.glb` | Starter Kit City Builder (Kenney) | https://github.com/KenneyNL/Starter-Kit-City-Builder | CC0 1.0 Universal (https://creativecommons.org/publicdomain/zero/1.0/) | Sprint 2 — Finished Urban street (`public/models/urban/`) |
| `building-small-c.glb` | Starter Kit City Builder (Kenney) | https://github.com/KenneyNL/Starter-Kit-City-Builder | CC0 1.0 Universal (https://creativecommons.org/publicdomain/zero/1.0/) | Sprint 2 — Finished Urban street (`public/models/urban/`) |
| `building-small-d.glb` | Starter Kit City Builder (Kenney) | https://github.com/KenneyNL/Starter-Kit-City-Builder | CC0 1.0 Universal (https://creativecommons.org/publicdomain/zero/1.0/) | Sprint 2 — Finished Urban street (`public/models/urban/`) |
| `building-garage.glb` | Starter Kit City Builder (Kenney) | https://github.com/KenneyNL/Starter-Kit-City-Builder | CC0 1.0 Universal (https://creativecommons.org/publicdomain/zero/1.0/) | Sprint 2 — Finished Urban street (`public/models/urban/`) |
| `pavement-fountain.glb` | Starter Kit City Builder (Kenney) | https://github.com/KenneyNL/Starter-Kit-City-Builder | CC0 1.0 Universal (https://creativecommons.org/publicdomain/zero/1.0/) | Sprint 2 — Finished Urban street (`public/models/urban/`) |
| `grass-trees.glb` | Starter Kit City Builder (Kenney) | https://github.com/KenneyNL/Starter-Kit-City-Builder | CC0 1.0 Universal (https://creativecommons.org/publicdomain/zero/1.0/) | Sprint 2 — Finished Urban street (`public/models/urban/`) |
| `grass-trees-tall.glb` | Starter Kit City Builder (Kenney) | https://github.com/KenneyNL/Starter-Kit-City-Builder | CC0 1.0 Universal (https://creativecommons.org/publicdomain/zero/1.0/) | Sprint 2 — Finished Urban street (`public/models/urban/`) |
| `road-straight-lightposts.glb` | Starter Kit City Builder (Kenney) | https://github.com/KenneyNL/Starter-Kit-City-Builder | CC0 1.0 Universal (https://creativecommons.org/publicdomain/zero/1.0/) | Sprint 2 — Finished Urban street (`public/models/urban/`) |
| `Textures/colormap.png` | Starter Kit City Builder (Kenney) | https://github.com/KenneyNL/Starter-Kit-City-Builder | CC0 1.0 Universal (https://creativecommons.org/publicdomain/zero/1.0/) | Sprint 2 — Shared palette texture (`public/models/urban/Textures/`) |
| Procedural low-poly villager & hit spark FX | In-repo (Three.js primitives) | N/A | Project | Sprint 3 (`src/entities/enemy.ts`, `src/render/combat-fx.ts`) |
| Procedural low-poly gold coin, XP gem & heal cross pickups | In-repo (Three.js primitives) | N/A | Project | Sprint 4 (`src/entities/pickup.ts`) |
| Procedural low-poly chests, elite stick/blade/shield props, Iron Golem boss & shockwave FX, melee blade | In-repo (Three.js primitives) | N/A | Project | Sprints 5–6 (`src/entities/chest.ts`, `src/entities/boss.ts`, `src/entities/enemy.ts`, `src/entities/player.ts`) |
| Procedural low-poly ranged weapons, projectiles, muzzle flash, Stray Dog, Thrower, Butcher boss & telegraphs | In-repo (Three.js primitives) | N/A | Project | Sprints 7–8 (`src/entities/projectile.ts`, `src/entities/player.ts`, `src/entities/enemy.ts`, `src/entities/boss.ts`, `src/render/combat-fx.ts`) |
| Three.js `Reflector` planar water reflection + procedural Countryside & Snow maps, hazards, remaining 10 enemies & 5 bosses | Three.js MIT / In-repo primitives | https://github.com/mrdoob/three.js | MIT / Project | Sprints 9–10 (`src/render/water.ts`, `src/render/maps.ts`, `src/entities/hazard.ts`, `src/entities/dynamic-boss.ts`, `src/scenes/victory.ts`) |
| Procedural Web Audio SFX synthesizer, Main Menu, Pause & Settings overlays, localStorage save system | In-repo (Web Audio API / DOM) | N/A | Project | Sprint 11 (`src/systems/audio.ts`, `src/systems/storage.ts`, `src/scenes/menu.ts`, `src/ui/pause.ts`) |
