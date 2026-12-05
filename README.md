# Skyforge

Skyforge is a Three.js flight and dogfight game packaged as a Reddit app with Devvit Web. Open the post in expanded mode to choose a map and flight mode, then pilot a fighter across alpine terrain.

## Gameplay

Choose one of the available maps from the flight deck and start a sortie in one of three modes:

- **Dogfight:** AI bandits hunt and attack you. Shoot them down while avoiding their fire.
- **Practice:** Bandits fly and dodge but do not shoot. Ammunition is unlimited.
- **Free Flight:** Fly through the terrain without enemy aircraft.

The game includes keyboard and mouse controls, gamepad input where the browser supports it, and on-screen touch controls on touch devices. The pause menu provides resume, restart, control settings, and a link back to Reddit.

### Controls

| Action | Keyboard / mouse | Gamepad |
| --- | --- | --- |
| Pitch and roll | W / S and A / D | Left stick |
| Yaw | Q / E | Bumpers |
| Accelerate / afterburner | Hold Shift | Right trigger |
| Airbrake | Ctrl or Z | Left trigger |
| Fire cannon | F, J, or left click | A / Cross |
| Drop bomb | Space, B, or right click | B / Circle |
| Change camera | C or 1–5 | View / Share |
| Look around | Hold V and move mouse, or middle-drag | Right stick |
| Standard / expert controls | M | D-pad down |
| Pause | Esc or P | Options |
| Respawn | Enter or Backspace | Pause menu |
| Help | H | — |
| Mute | U | — |
| Invert pitch | I | — |

On touchscreens, drag the on-screen flight stick to steer and use the touch buttons for actions and power controls.

## Project structure

```text
src/
  client/
    splash.html, splash.ts, splash.css   Inline post view and expanded-mode launch
    game.html, game.ts, game.css         Expanded game entry point
    skyforge/                             Migrated flight, terrain, HUD, and input modules
  server/                                 Devvit server routes (Hono)
  shared/                                 Types shared across client and server
public/                                   Static files copied into the client build
  skyforge/                               Terrain, aircraft, cockpit, menu, and audio assets
devvit.json                               Entrypoints and Reddit menu/form/trigger mappings
```

The inline splash stays lightweight and asks Devvit to open the `game` entry point. The expanded view loads Three.js and the Skyforge game modules. Vite bundles the client and copies public assets to `dist/client`.

The game runs entirely on the client and does not require a new game API. The server is a Hono app using Devvit Web server APIs; its existing menu actions, example form, install trigger, and sample counter API are part of the project scaffold.

## Development setup

Use Node.js **24.18.0** (the version in `.nvmrc`) and install dependencies:

```bash
npm install
npm run login
npm run dev
```

The Devvit CLI will guide you through selecting a subreddit for playtesting. The configured development subreddit is `skyforge001_dev2` in `devvit.json`.

## Project commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Build and playtest the app through Devvit |
| `npm run build` | Build client and server output with Vite |
| `npm run test:types` | Type-check the TypeScript project |
| `npm run lint` | Run ESLint on the project source |
| `npm run test:unit` | Run Node.js unit tests in `src/**/*.test.ts` |
| `npm run deploy` | Run type-check and lint, then upload the app |
| `npm run launch` | Deploy and publish the app |
| `npm run login` | Sign in to the Devvit CLI |
| `npm run prettier` | Format project files with Prettier |

## Devvit configuration

`devvit.json` maps the inline `default` entry to `splash.html` and the expanded `game` entry to `game.html`. It also registers the existing moderator menu actions, example form, and app-install trigger. Update this file when adding or renaming a post entry point or registering a new menu, form, or trigger endpoint.

## Tech stack

- **Client:** TypeScript and JavaScript, Three.js, and Vite
- **Reddit integration:** `@devvit/web/client` for expanded mode and navigation
- **Server:** Node.js, Hono, and `@devvit/web/server`
- **Shared types:** `src/shared`

For Devvit Web documentation, see the [Reddit for Developers docs](https://developers.reddit.com/docs).
