# Elemental Survivor

An endless survival game starring an elemental wizard. Waves of monsters keep coming forever. Your spells cast themselves, and every level-up lets you pick **1 of 3** skills.

**▶ Play:** https://ooichengfang-hub.github.io/elemental-survivor/

Runs in any modern browser on desktop or phone. It is plain HTML, CSS and JavaScript with no dependencies and no build step.

## Controls

| Action | Desktop | Mobile / iPhone |
|---|---|---|
| Move | `WASD` or Arrow keys | Drag anywhere on the arena to use the floating joystick |
| Arcane Dash (brief invulnerability, 3 s cooldown) | `Space` | **DASH** button (bottom right) |
| Pause | `P` or `Esc` | ⏸ button |
| Pick an upgrade | Click a card or press `1` / `2` / `3` | Tap a card |
| Mute | `M` or 🔊 button | 🔊 button |

## Monsters

Waves change every 30 seconds and are announced with a banner. Each wave brings more monsters, and they get tougher and faster.

| Monster | Behaviour |
|---|---|
| 🟢 Slime | Basic chaser |
| 🔴 Imp | Tougher chaser (from wave 2) |
| 🦇 Shadow Bat | Fast, weaving rusher (from wave 2) |
| 💀 Bone Archer | Keeps its distance and shoots arrows (from wave 3) |
| 🗿 Stone Golem | Slow, tanky brute (from wave 4) |
| 🟣 Void Spitter | Fires a spread of void bolts (from wave 5) |
| 👹 **Boss** | Every 5th wave. Uses radial volleys, telegraphed ground slams and charges, and summons minions. Drops a burst of XP, a big heal orb and a magnet |

Monsters drop XP gems in three tiers (blue, green, red). Sometimes they drop a health potion or a magnet orb that pulls in every gem.

## Elemental spells

You start with **Fireball**. Unlock the other spells from level-up cards. Spells can be upgraded up to Lv. 8.

| Element | Spell | Effect |
|---|---|---|
| 🔥 Fire | **Fireball** | Explosive fireballs fly at the nearest monster, dealing area damage and burning over time |
| ☄️ Fire | **Meteor Shower** | Delayed fiery meteors fall on clusters of enemies and leave burning ground |
| ❄️ Ice | **Frost Shard** | Piercing icicles that chill and slow enemies |
| 🌨️ Ice | **Blizzard Nova** | An expanding frost ring that damages and freezes nearby monsters |
| ⚡ Lightning | **Chain Lightning** | An instant bolt that jumps between several enemies |
| 🌩️ Lightning | **Thunder Strike** | High-damage lightning strikes random nearby monsters |
| 🔮 Arcane | **Arcane Orbs** | Glowing orbs circle you and shred anything they touch |
| 🌪️ Wind | **Gale Pulse** | A wind shockwave that damages enemies and knocks them back |

**Passive upgrades:** ⏳ Arcane Haste (−7% cooldowns), 👢 Swift Boots (+8% move speed), ❤️ Vitality (+20 max HP and a heal), 🧲 Soul Magnet (+30% pickup range), ✨ Elemental Mastery (+12% damage). Each passive goes up to Lv. 5.

## Features

- Dark-fantasy arena with a rune-stone floor, a robed wizard with hat and staff, additive glows, hit flashes, knockback, damage numbers, death particles and screen shake
- Sound effects made with Web Audio (casts, hits, level-up chime, boss warning). Sound starts on your first tap or key press
- HUD showing HP, XP and level, wave, timer, kills, and your spells and passives with level badges
- Your best wave and best kills are saved in the browser

## Files

- `index.html`: page and UI screens
- `style.css`: styling, responsive for desktop and mobile
- `game.js`: game logic, rendering and audio
