# CosmicMemoir Handover

## Project

Vite multi-page site:

- Login: React + React Three Fiber, `index.html`
- Memoir: Canvas/WebGL page, `universe.html`
- Online: https://sayzwx.github.io/cosmic-memoir/
- Local: `npm run dev` on `http://127.0.0.1:5173/`

## Current Login Experience

**Status: completed and frozen.** The login page is no longer an active optimization area. Preserve its current visual design, interaction and performance limits unless a new request explicitly reopens it.

1. Deep-space nebula, background streaking star lights, layered celestial systems, and a central black hole.
2. Cursor is a DOM meteor with directional tail: `src/components/MeteorCursor.jsx`.
3. Clicking a companion star triggers a restrained particle burst, then wakes the form after 620 ms.
4. Login form appears as a flowing star-river input band, not an orbit card.
5. Authentication success triggers the 4-second black-hole flight and redirects to `universe.html` after 4.5 seconds.

## Important Implementation Notes

- `GalaxyParticles.jsx` + `shaders/galaxy.js`: one particle draw call for spiral arms and the inner accretion flow.
- Inner flow shape is fixed; only rotation/turbulence changes. Do not reintroduce time-accumulated radial drift.
- Mouse particle push applies only outside radius `13`; the inner capture zone is unaffected.
- `AccretionDisk.jsx` intentionally returns `null`. The former standalone ring geometry was removed because it visually separated from the spiral arms.
- `BlackHole.jsx`: event horizon, Fresnel photon shell, low-opacity lensing shell, and horizon dust.
- `NebulaStreaks.jsx`: 100 animated star-light streaks on the deep nebula shell.
- `DistantCelestials.jsx`: world-fixed, layered distant stellar systems. No physical comet objects remain.
- `CompanionStars.jsx`: companion star interaction and burst particles.
- `LoginOverlay.jsx` + `styles/login.css`: DOM form, star-river materialization, hint/error/submit state.

## Authentication

- Username: `mjsx`
- Password: `foo`
- Logic: `src/hooks/useAuth.js`
- Session timeout: 1 hour; clear with `?logout`.

## Main Files

| File | Purpose |
|---|---|
| `src/components/Scene.jsx` | R3F scene composition |
| `src/components/CameraRig.jsx` | Camera orbit and black-hole transition |
| `src/components/GalaxyParticles.jsx` | Spiral arms and unified inner accretion particles |
| `src/shaders/galaxy.js` | Galaxy motion, inner heating, capture-zone interaction rule |
| `src/components/BlackHole.jsx` | Event horizon and photon/lensing shells |
| `src/components/CompanionStars.jsx` | Clickable stars and collision burst |
| `src/components/LoginOverlay.jsx` | Login UI and authentication flow |
| `src/components/MeteorCursor.jsx` | Meteor pointer |
| `src/styles/login.css` | Login, meteor, star-river styles |
| `universe.html`, `js/`, `engine/`, `data/` | Memoir page |

## Current Main Page Phase

- Status: M8 v3 visual optimization completed and published to `gh-pages`.
- Module map: `docs/MAIN_PAGE_MODULES.md`.
- M2 narrative UI specification: `docs/M2_NARRATIVE_UI_SPEC.md` (approved, awaiting implementation).
- M8 dark-matter chapter: `darkMatterCosmicWeb` v3 uses a dynamic volumetric cosmic backdrop, enhanced spiral galaxy, five crystal memory nodes, mobile/desktop quality tiers, and local replaceable assets under `assets/memories/m8/`.
- Planning is split into page experience, journey and controls, content system, shared rendering foundation, and five independent chapter scenes.
- Current full Chinese handover: `docs/HANDOVER_2026-07-29.md` (updated 2026-07-31).

## Latest Session (2026-08-13) — Cube bloom rebuild: volume-cloud crystal orbs, core energy source, hover labels

Branch `m8-v3-dev`. Cube module version bumped to `m8-v7-06` (bump on every cube change so browsers don't serve the stale module). Worktree clean after commit; published to `gh-pages`.

### Changes (3 files)
1. `engine/renderers/darkMatter/CosmicAetherCube.js` — bloom (chapter-select expansion) rebuilt:
   - **Crystal orbs**: removed the flat shaded "plastic-ball" surface sphere; replaced with an in-built ray-marched **volume cloud** wrapped in a transparent **crystal shell**. The volume shader (`VOLUME_CLOUD`) marches the camera ray through a 3D fbm density field (center lighting + slow drift + rotation), 5 distinct forms via `uType` (supernova shell / blue spiral / tricolor collision / stellar nursery / spiral smoke-ring). The shell (`CRYSTAL_SHELL`) adds fresnel RGB dispersion, energy flow lines and speculars, brightening on hover. Old `BRANCH_NEBULA_*` shaders are now dead constants (kept in file).
   - **Core energy source**: new white-hot stellar core orb (`CORE_ORB`, turbulence + pulse + glow); glow layers 3→4 (added near-core hot layer); accretion-disc particles 140→220 with brighter opacity.
   - **Hover labels**: chapter-name labels no longer always visible — they fade in only while hovering the matching orb (`bloomHoverFade` smoothing); hover also brightens shell / volume cloud / connGlow.
   - `f.crystalShell` added to `bloomFaces`; FLY/SWALLOW stages updated to fade/move it together with the orb.
2. `engine/renderers/RedshiftRenderer.js` — added `pointermove` → `setBloomHover` (M9 was missing hover detection); `CUBE_MODULE_VERSION` → `m8-v7-06`.
3. `engine/renderers/DarkMatterRenderer.js` — `CUBE_MODULE_VERSION` → `m8-v7-06`.

### Verification
- `npm test`: 97/97 passed. `npm run build`: passed. `node --check` on all changed files: passed.
- Local E2E (vite dev): cube open → expansion → white-hot core orb + 5 crystal orbs (colored) visible; hover shows chapter label; no sceneError.

### Previous sessions (2026-08-12)
- Release (commit `f1e1d7a`): M8 cube v6 rollback & M9 improvements — see README.md.
- Cleanup (commit `21369f3`): removed unused `@react-three/drei`, dead `engine/renderers/redshift/recessionGalaxies.js`, debug `screenshot_raw.txt`; `.gitignore` gains `.vite/`.

## Previous Session (2026-08-03) — M8 v3.5 polish (published)

Changes made on branch `m8-v3-dev` (worktree clean before this session, now dirty with these 4 files):

1. `engine/renderers/darkMatter/SharpSpiralGalaxy.js` — center vortex:
   - Fixed rotation direction: GLSL `mat2` is column-major, old `mat2(cs,-sn,sn,cs)` was actually **clockwise**, opposite to the (counterclockwise) spiral arms. Now `mat2(cs,sn,-sn,cs)` = CCW, matching the arms.
   - Speed +~25%: `0.013 + 0.036/(1+0.32r)` → `0.0165 + 0.045/(1+0.32r)`.
   - Core particle share 18% → 24%, point size cap 12 → 16, bigger/brighter core stars, new `aCore` attribute with hot blaze glow.
   - New center vortex glow sprite + hot core sprite (gated by quality `optionalEffects`), pulsing with intensity.
2. `engine/renderers/darkMatter/CrystalMemoryNode.js` + `CrystalMemoryNodeShaders.js` — crystals upgraded from line-outline look to volumetric 3D:
   - Geometry: octahedron detail 3 on high (was 2).
   - Fragment shader rewritten: facet shading with dynamic light, Blinn glint, fresnel spectral dispersion, internal volumetric glow (depth fade + rotating caustics), removed all thin-line/path/wire outline rendering.
   - Energy shell: hard wires → soft flowing bands.
   - New per-crystal orbiting micro-shards (InstancedMesh x10, high quality only) + additive glow sprite (non-low).
   - `drawCalls` exposed per node.
3. `engine/renderers/DarkMatterRenderer.js` — drawCallExpectation now sums real per-node draw calls.

Status:
- `npm test`: 93/93 passed. `npm run build`: passed. `node --check` on all changed files: passed.
- Headless Edge screenshot verified: scene renders, 4 visible crystals at expected positions with correct colors, warm galaxy core present.
- NOT deployed — user acceptance pending, then `npx gh-pages -d dist -b gh-pages -m "deploy: ..."`.
- Note: these 4 files were previously minified single-line (from publish commit); they are now prettier-formatted readable code. Diff is large but content-equivalent except the listed changes.

Next steps (suggested order):
1. User visual acceptance (desktop + mobile) → deploy to `gh-pages`.
2. Real photos replacing M8 placeholder SVGs.
3. M2 narrative UI Phase 1.
4. M9/M10/M11/M12 chapter planning.

## Commands

```powershell
npm run dev
npm run build
npm test
npx gh-pages -d dist -b gh-pages -m "deploy: message"
```

## Verification

- Tests: 97 Vitest tests
- Latest `npm run build`: passed
- Latest `npm test`: passed (97/97)
- M8/M9 JavaScript syntax and data-contract checks: passed
- Published branch: `gh-pages`
- Online URL: https://sayzwx.github.io/cosmic-memoir/

## Caution

- Keep the accretion flow in `GalaxyParticles`; standalone rings look disconnected.
- Preserve world-fixed deep-space objects; do not attach them to the camera.
- Screenshot files in the repo root are untracked and should not be committed unintentionally.
- All 2026-08-03 / 08-12 / 08-13 work is committed on `m8-v3-dev` and published to `gh-pages`; see Latest Session.
