# 3D Flappy Bird

An endless 3D take on Flappy Bird, built with Three.js (WebGPU), TypeScript and GSAP, with every asset generated in Blender. The roadmap is in [Plan.md](Plan.md).

```sh
bun install
bun run dev      # play at the printed address
bun run test     # game logic tests, including an autopilot run (not `bun test`, which is a different test runner)
bun run build    # type check and production build
bun run share    # build, then serve it to other devices on the same Wi-Fi (port 4180)
```

The game opens on a menu where you pick who flies (a chick, a crow, or Pip, a boy who flaps his arms), with Graphics (Low, Medium, High, motion blur), Settings (sound, time of day, frame-rate display, reset best score) and How to Play. Choices are saved in the browser.

Flap with a tap, click, Space or Up. Pause with the pause button, Esc or P. M toggles sound, B motion blur and F the frame-rate display (on by default in dev).

- `src/game`: rules and tuning (`config.ts`), with no rendering code
- `src/game/course.ts`: where every pipe and tunnel stands, worked out from the speed rules, the same for everyone. A tunnel joins each place to the next: after the last pipe the wind takes over (`sim.guided`), nobody can crash or score, and taps only spin the bird. Control comes back at the first tap after the way out, or 2 seconds later. `src/render/tunnel.ts` bends one set of meshes along the river for each tunnel; `cave.ts` holds the light inside, shared by the water, haze and bird
- `src/world`: endless valley. The river path and terrain are pure functions of the seed; nine chunks are rebuilt in place as the bird moves
- `src/world/places.ts`: green valley, autumn forest, snowy pines, desert oasis and blossom valley, 20 seconds of flying in the first and 35 in each of the others. Borders are halfway through each tunnel. A run starts in a random one, and all five come up before any repeats. `pyramids.ts` places the desert's pyramids; `src/render/place.ts` tells every shader which place a point is in
- `src/world/weather.ts`: fog, rain and leaves, a different mix each run; `src/render/weather.ts` draws them. Looks and sound only, never the flight
- `src/core/birds.ts`: the characters and their colours. They differ only in looks: hits, flight and scoring are the same. Pip is our own design, so don't make him look like another game's character. `src/render/bird.ts` animates them, `src/ui/faces.ts` draws the menu's faces
- `src/audio.ts`: every sound, made in code, with no recordings
- `src/render/splash.ts`, `particles.ts`: the splash, sparks and fluff. `src/main.ts` shows the result 2 seconds after the splash
- `src/render`: Three.js scene, lighting, materials (TSL shaders) and the GSAP camera (`cinema.ts`)
- Time of day: `src/world/daylight.ts` holds the colours and the length of a day; `src/render/lighting.ts` applies them
- Smoothness: `src/render/autoscale.ts` lowers the drawing resolution when frames run late; `src/render/effects.ts` adds motion blur, glow and sun shafts
- `assets/blender`: scripts that generate everything in `public/assets`. Run `assets/blender/build.sh` for all of it, or `build.sh textures.py grass` for one part (needs Blender 5.3; set `BLENDER` if it isn't in /Applications)
- `src/core`: fixed-step loop, input, seeded random numbers
- Quality levels: `src/render/quality.ts`
- `src/ui`: menu, score and messages. `titles.ts` and `banner.ts` are the cartoon titles for places, times of day and weather

The world, characters, effects, sounds and titles are shared with the `pipsqueak` project (the Jamm Play version) by copying, so a change in one has to be copied to the other.
