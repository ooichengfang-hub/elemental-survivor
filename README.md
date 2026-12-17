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

## Immersion (v2: dark sanctuary update)

- **Sound engine built in the browser (no audio files):** a master compressor, a generated dark cavern reverb, and stereo panning based on where each sound happens. Pitch and filter vary slightly on every play, and the number of overlapping sounds is capped.
- **Layered spell sounds** for every spell: flame whoosh plus deep blast, meteor whistle plus ground slam, ice chimes and glass shatter, electric snaps, rolling thunder, wind vortex.
- **Combat sounds:** hits and kills sound different by monster material (flesh, bone, stone). Crits have a metallic ring. Gems clink in a rising chain when you collect them fast. Level-up plays a cathedral bell and brass. The boss arrives with a war horn and gong. You hear a heartbeat when HP is low.
- **Ambience:** a low drone, hollow dungeon wind and a dark minor pad. On boss waves it switches to a tense drum rhythm. Toggle with the ♫ button or `N`. Mute everything with 🔊 or `M`.
- **Visuals:** basalt flagstones, etched rune circles, flickering iron braziers, drifting embers, ash and mist. Spells, braziers and the staff light up the dark floor. Scorch, frost and ichor marks stay on the floor and fade. A pillar of light appears on level-up. The boss bursts through cracks in the ground and has a boss health bar at the top. The HUD uses a crimson health orb and gold-and-obsidian styling.

## Online Co-op (2–4 players)

Play the same run with up to 3 friends, on desktop or phone. No accounts and no installs.

1. **Host:** on the title screen tap **ONLINE CO-OP**, enter a name if you like (optional), then tap **HOST ROOM**.
2. **Room Code:** you get a 4-character code, for example `B7WR`. Codes never use 0/O/1/I, so they are easy to read out loud.
3. **Share Link:** tap **Copy Invite Link** or **Share** to send `https://ooichengfang-hub.github.io/elemental-survivor/?room=CODE`. A friend who opens the link lands on Join with the code already filled in and only needs to tap **JOIN ROOM**. They can also type the code themselves.
4. The lobby shows each wizard with their colour: **Crimson**, **Sapphire**, **Emerald** and **Amethyst**. The host taps **START EXPEDITION**, which works with 1–4 players.

**How co-op plays**
- Each wizard has their own camera and spells. XP is shared by the team. Each extra wizard adds 45% more monster spawns and gives bosses 35% more HP.
- **Level-ups don't pause the game.** Every player gets their own 3 cards and a golden shield for up to 10 seconds while they choose. Pick by click, tap, or 1/2/3.
- **Revive:** a wizard at 0 HP is **Downed** and kneels inside a pulsing golden ring. A living teammate who stands in the ring for **3 seconds** brings them back at 50% HP. The run ends only when **every** wizard is downed.
- The party strip shows everyone's HP and Downed/Reviving status. Edge arrows point to teammates who are off-screen, and they flash red/gold when that teammate needs a revive.
- If a guest leaves, the run goes on. If the host leaves, guests get a "Host disconnected" notice.

**Tech:** peer-to-peer WebRTC through [PeerJS](https://peerjs.com). The library is bundled in `vendor/peerjs.min.js`. Rooms are found through the free PeerJS cloud signalling server, with Google and Cloudflare STUN for NAT traversal. The host's browser runs the real simulation and streams snapshots about 20 times a second. Guests send their input about 30 times a second and smooth or predict their own wizard locally. There is no TURN relay, so a few very strict networks (some corporate or carrier-grade NATs) may fail to connect. Switching to another Wi-Fi or a mobile hotspot usually fixes this.

![Co-op gameplay](screenshots/coop-gameplay.png)

## Files

- `index.html`: page and UI screens
- `style.css`: styling, responsive for desktop and mobile
- `game.js`: game logic, rendering and audio
- `vendor/peerjs.min.js`: PeerJS 1.5.5 (MIT), the WebRTC data-channel library used for online co-op
