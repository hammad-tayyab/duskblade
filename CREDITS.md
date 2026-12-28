# Credits & Asset Licences

This project uses **only free-licence assets** (CC0, MIT, Apache-2.0, or equivalent permissive licences). Every external model, texture, audio clip, or font added in later sprints must be recorded below with its source URL and licence.

Planned free low-poly 3D model packs for Sprint 1+ (none downloaded yet in Sprint 0):
- Quaternius
- KayKit
- Kenney

## Sprint 0 Assets

No external 3D models, textures, or audio files are used in Sprint 0. All geometry in the lit test scene is procedural low-poly geometry created directly in Three.js.

## Runtime Open-Source Libraries

| Library | Author / Org | Source URL | Licence | Used in |
| --- | --- | --- | --- | --- |
| Three.js | Three.js authors | https://github.com/mrdoob/three.js | MIT | Rendering, lighting, sky, post-processing |
| Rapier (`@dimforge/rapier3d-compat`) | Dimforge | https://github.com/dimforge/rapier.js | Apache-2.0 | 3D physics and collision |

## External Assets

| Asset | Pack / Author | Source URL | Licence | Used in |
| --- | --- | --- | --- | --- |
| Procedural low-poly test props & plaza | In-repo (Three.js primitives) | N/A | Project | Sprint 0 (`src/scenes/boot.ts`) |
| Procedural low-poly player model & bounded urban map | In-repo (Three.js primitives) | N/A | Project | Sprint 1 (`src/entities/player.ts`, `src/scenes/game.ts`) |
