# Roguelite game build plan

## Decisions

| Question | Decision |
| --- | --- |
| 2D or 3D? | 3D low-poly stylized, with proper lighting, sunlight and reflections |
| Desktop, mobile or both? | Desktop first (WASD + mouse) |
| Stage level vs player level | Same thing: fill the stage XP bar, clear the stage, gain 1 player level |
| What is a "turn"? | A wave of enemies (2 waves per stage) |
| Total length | 35 stages (7 weapons × 5) |
| Carry-over after death | Nothing in version 1 |
| Team and deadline | Solo, no deadline |
| Art style | Free low-poly 3D model packs (Quaternius, KayKit, Kenney) |

## Core design

Loop: fight 2 waves, open chests → XP bar full → boss (every 5th stage) → next stage. Death restarts at stage 1.

| Area | Rule |
| --- | --- |
| Player health | 100 HP; enemies drop small heals (8% chance) |
| Dodge | Dash with short invulnerability, 1.5 s cooldown |
| Camera | Third-person, angled from above, follows the player; mouse aims |
| Wave timing | Wave 2 starts 5 s after wave 1 is cleared, or at 60 s even if wave 1 is alive |
| Wave chests | One free chest after each cleared wave; the next stage starts only after wave chests are opened |
| Timed chests | One at a random spot every 1 min 30 s of play; timer runs across stages and stops on pause |
| Chest cost | Timed chests cost 30 + 2 × stage gold and vanish when the stage ends; wave and boss chests are free |
| Boss chest | Free, always Rare or Epic, on top of the wave chest |
| Chest odds | Common 70%, Rare 25%, Epic 5% |
| Empty ammo | Auto-switch to melee, so a run never soft-locks |
| Fists and melee ammo | None; heal drop chance doubles instead |
| Boss timing | Stages 5, 10, 15, 20, 25, 30, 35; kill unlocks the next weapon |
| Difficulty per stage | Enemy HP ×1.08, damage ×1.05, 8 + 1.5 × stage enemies split over 2 waves (max 40 alive, rest queue) |
| Enemy weapon rule | One tier below the player, minimum fists; stage 1 elites with sticks are the one exception |
| Screens | Menu, HUD, pause, death, victory, settings |
| Saving | Settings and best stage in localStorage |
| Feedback | Hit flash, knockback, damage numbers, sound, screen shake toggle |
| Testing aids | Debug keys: skip stage, give weapon, god mode, fixed random seed |

## Enemies per map

Each map has 3 basic, 2 elite and its own bosses. Behaviour is what makes them differ.

| Map (stages) | Basic | Elite | Boss (stage) |
| --- | --- | --- | --- |
| Urban town (1–12) | Villager: walks at you; Stray dog: fast, weak; Thrower: lobs rocks | Weaponized villager: stick or blade; Watchman: blocks from the front | Iron Golem (5): slam shockwave; Butcher (10): charge and cleaver spin |
| Countryside (13–24) | Farmhand: pitchfork reach; Wild boar: straight charge; Poacher: keeps distance | Hunter: lays slow traps; Scarecrow: plays dead, then ambushes | Harvest Golem (15): summons crows; Bandit Chief (20): calls riders |
| Snowy mountains (25–35) | Mountaineer: tanky; Snow wolf: hunts in packs of 3; Ice scout: chilling shots | Frost knight: front shield; Avalanche bomber: area blasts | Yeti (25): leap and roar; Frost Golem (30): freezes the ground; Warlord (35): 3 phases |

## Weapons, items, economy

| Stages | Player weapon | Ammo drop | Enemy top weapon |
| --- | --- | --- | --- |
| 1–5 | Fists | None | Fists (elites: sticks) |
| 6–10 | Melee | None | Fists |
| 11–15 | Bow | Arrows | Melee |
| 16–20 | Pistol | Bullets | Bow |
| 21–25 | Shotgun | Shells | Pistol |
| 26–30 | AR | Rifle rounds | Shotgun |
| 31–35 | RPG | Rockets | AR |

| Drop | Basic | Elite | Boss |
| --- | --- | --- | --- |
| Gold | 1–3 | 8–12 | 60 |
| XP | 10 | 35 | 150 |
| Ammo chance | 30% | 70% | 100% |

| Chest item | Effect | Rarity |
| --- | --- | --- |
| Medkit | Restore 40 HP | Common |
| Boots | +10% move speed | Common |
| Ammo pouch | +30% ammo capacity | Common |
| Magnet | Wider gold and XP pickup | Common |
| Armor plate | −10% damage taken, stacks to 50% | Rare |
| Whetstone / scope | +15% weapon damage | Rare |
| Quick hands | +12% attack or reload speed | Rare |
| Second wind | Revive once at 30% HP | Epic |

All numbers are starting values to tune in playtests.

## Tech stack and architecture

| Part | Choice |
| --- | --- |
| Engine | Three.js |
| Physics and collision | Rapier |
| Language and build | TypeScript, Vite |
| Models | glTF (.glb) low-poly packs, compressed |
| Maps | Blender or JSON prop layouts over a terrain mesh |
| Balance data | JSON files for weapons, enemies, items, stages |
| Tests | Vitest for rules, Playwright for smoke tests |
| Hosting | Vercel |

```text
src/
  scenes/    boot, menu, game, death, victory
  entities/  player, enemy, boss, pickup, chest
  systems/   combat, waves, loot, xp, difficulty
  render/    lights, sky, water, effects
  data/      weapons.json, enemies.json, items.json, stages.json
  ui/        hud, pause
public/models/
tests/
```

## Graphics

The look comes from light, colour and effects more than from detailed models. Target 60 fps with 40 enemies.

| Area | What to use |
| --- | --- |
| Sunlight | One directional light with soft shadows, plus sky fill light |
| Colour | ACES tone mapping, one palette per map |
| Reflections | Environment map on metal and ice; true reflections on water only |
| Effects | Light bloom, fog, muzzle flash, hit particles |
| Urban mood | Warm late-afternoon sun, street lamps |
| Countryside mood | Bright midday, moving grass, pond |
| Snow mood | Cold blue light, falling snow, shiny ice |
| Low-end option | Settings switch for shadows and bloom |

## Sprints with tests

Run one sprint at a time and commit only when its test passes. Sprint 2 sets the visual bar and Sprint 5 is the first fun check.

| Sprint | Build | Automated test | Play test (done when) |
| --- | --- | --- | --- |
| 0 Setup | Vite, Three.js, Rapier, folders, deploy | Build and page load pass | Lit test scene live on Vercel |
| 1 Movement | Player model, follow camera, bounded urban map, dash | Player stays inside bounds | Movement feels responsive |
| 2 Graphics slice | Sun, shadows, sky, bloom, fog, one finished street | Page loads all models | You like the look; 60 fps |
| 3 Combat | Fists, HP, villager AI, animations, death, restart | Damage and death rules | Kill and be killed, restart is clean |
| 4 Waves and XP | 2 waves with 60 s overlap, gold, XP, heals, stage bar, HUD | Wave 2 timing; drop rates with fixed seed | Stage clears when bar fills |
| 5 Chests and loop | Wave and timed chests, items, difficulty scaling, debug keys | One chest per cleared wave, 90 s timer, odds, cost, stacking | Stages 1–4 playable end to end |
| 6 First boss | Elites, Iron Golem, boss chest, weapon unlock | Unlock triggers once | Golem is beatable and readable |
| 7 Weapons | All 7 weapons, ammo, fallback to melee | Ammo use, pickup, fallback | Each weapon feels different |
| 8 Urban complete | Remaining urban enemies, Butcher | Enemy data loads and spawns | Stages 1–12 playable |
| 9 Countryside | Hills, water, new enemies, 2 bosses | Stage 13 loads the new map | Stages 13–24 playable |
| 10 Snow | Mountain terrain, ice, new enemies, 3 bosses, victory | Full run with god mode | Stage 35 reaches victory screen |
| 11 Polish | Sound, menus, settings, balance, performance | Smoke test, 60 fps at 40 enemies | 3 friends play; fix top complaints |
