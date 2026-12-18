# YunLeFun Home

> 云之彼端的家园

Production domain: `https://home.yunle.fun`

## Native macOS App

`apps/macos` brings the native air-conditioner experience into a unified Home app: room and device navigation, controls for all six virtual devices, a menu-bar panel, a 3D desktop air conditioner, and local persistence. It uses SwiftUI/AppKit with RealityKit to render the original CuteAC USDZ model, shares the air conditioner's state, LCD, airflow and Mac thermal readings with the standalone CuteAC app through the CuteACKit Swift package, and builds independently of the web dependencies.

Run `pnpm macos:dev`, test with `pnpm macos:test`, or build `YunHome.app` with `pnpm macos:build` on macOS 14+ with Swift 6. The native air conditioner can bind to Home Assistant, with Bonjour discovery, Keychain credentials, state subscriptions, and confirmed commands. The UI-independent [HomeDeviceKit](packages/home-device-kit/README.md) is exported as a Swift Package from this repository; run `pnpm device-kit:test` for its protocol and loopback integration tests. Native account login, cloud sync, and full scene editing remain outside this version. See [the native app guide](apps/macos/README.md) and [device connection architecture](docs/native-device-connections.md).

To run Home Assistant on this Mac, use `pnpm ha:up` with Colima running, then open <http://127.0.0.1:8123>. The native connection form discovers both local HA containers and LAN Bonjour services. See [local HA setup and network limits](infra/home-assistant/README.md).

## Development

The project follows the current long-term toolchain: Node.js 24 LTS, pnpm 12, Nuxt 4, Vue 3.5, and TypeScript 6.

```bash
corepack enable
pnpm install
cp .env.example .env
pnpm dev
```

Run the complete local release gate with:

```bash
pnpm check
```

## Device Architecture

The application owns device instances, runtime state, room placement, authentication, and cloud synchronization. Television, air-conditioner, fan, robot-vacuum, hand-warmer, and night-light reducers are framework-independent utilities under `utils/device.ts`; Vue components only render state and dispatch typed actions. The television is a movable wall device with independent power, playback, volume, mute, and HTTPS MP4/WebM source controls.

The production build has no sibling-repository `link:` dependencies and no runtime font/image proxy. The air-conditioner detail uses the public `@yunlefun-home/air-conditioner` renderer while Home continues to own the device instance and state. Its canvas thumbnail stays consistent with the other home devices, and the detail page links to the standalone experience at `https://ac.yunyoujun.cn/`.

Device and layout records are synchronized through `https://api.yunle.fun` (`/v1/home/*` PostgreSQL endpoints) using the signed-in user's OIDC Bearer token; local guest controls work without authentication or network requests.

## Device Plugins

Devices can ship as self-contained plugins under `devices/<kind>/`. A plugin is defined with `defineDevicePlugin()` and has three parts:

- `manifest`: name, route, footprint, accepted surfaces, accent tones, and integrations (for example Home Assistant `climate`). `HOME_DEVICES` derives its metadata from the manifest.
- `state`: a framework-independent state machine (`create`, `normalize`, `reduce`, `isAction`, `isActive`, `tone`). `utils/device.ts` delegates every device kind to it, and fails loudly if the plugin is not installed.
- `components`: lazily imported `glyph`, `quickControl`, and `panel` slots. The quick-control shell and the `/items/[device]` route resolve them through the registry (the glyph is the device's illustration on its detail page), so each plugin's UI and dependencies load in their own chunk.

`plugins/0.device-plugins.ts` installs `BUILTIN_DEVICE_PLUGINS` before any other Nuxt plugin and preloads glyphs for the detail page's first render. Every device ships as a plugin: air conditioner, fan, robot vacuum, hand warmer, television, and night light. The air conditioner's `@yunlefun-home/air-conditioner` renderer and Home Assistant binding form only load with its detail panel, and the television's player only loads with its panel; the others use their quick control as the detail panel.

## Cloud Home Architecture

The home is a 3D diorama (`components/home/HomeScene3D.vue`, `utils/scene3d/`, three.js) drawn from a renderer-independent home model:

- Room templates and device placements are stored on a plan: a 1600 × 800 front elevation in which each surface (wall, floor, tabletop) is a polygon, and a placement is a surface plus surface-local `u`/`v` coordinates, never screen pixels. `utils/scene3d/projection.ts` maps the plan into the diorama.
- HTML/CSS owns device hotspots and labels, room tabs, device-first quick controls, auth, and sync status. The diorama renders on demand and pauses while nothing moves or it is off screen.
- Desktop starts with a full-home overview and can focus a room; mobile restores the most recently used room. The device tray follows the active room and shows connected-device counts.
- Unplaced devices stay in a compact inbox. Edit mode expands the inbox and current-room groups, and provides an explicit room selector for reassignment.
- Editing happens in the diorama: surfaces that accept the selected device light up, a pointer or touch drag casts a ray onto those surfaces' planes and maps the hit back to the plan (`findSurfaceAlongRay`), and the drop goes through the placement rules in `utils/home.ts` (`createPlacementAtPoint`: snapping, floor obstacles, collisions). A marker previews the drop and turns coral where it is not allowed. Devices can also be dragged in from the tray, or selected there and placed with a tap on a lit surface. Selected devices can be rotated or moved out of the room from a toolbar, or with the arrow keys, `R` and `Delete` on their hotspot.
- The server render and first paint show a pre-rendered poster of the diorama (`public/scene/<template>-<day|night>-<width>.webp`, `HomeScenePoster.vue`) until it has drawn its first frame. Browsers without WebGL2 keep the poster and device tray. After a context loss or a failed 3D startup, the poster offers a retry without reloading the page. Regenerate the posters with `pnpm scene:posters` against a running dev server after changing the 3D scene; `--template <id>` limits the export to one template.
- 小云入住 loads the optional Xiaoyun model and Three.js Meshopt decoder on demand. The GLB uses lossless `EXT_meshopt_compression` without quantization or mesh simplification. Its cel colors and outlines follow the scene phase and the nearby bedside light. The PWA caches the small scene posters and leaves the model out of the initial download.
- With `prefers-reduced-motion: reduce`, ambient motion and camera easing stop and frames only render when something changes. The preference is followed live.
- The apartment automatically hides walls that block the view of the room as the camera orbits. Manual mode remembers the selected room's individual wall settings as you switch modes. Adjacent rooms share their partition.
- The 3D television uses the same video source and playback controls as the device detail page. The default source is the [MDN flower video](https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4). Custom video hosts must allow cross-origin access for the scene to display their frames.
- Layout and device snapshots carry an ISO `changedAt` timestamp. Login, reconnect, focus, and online events compare local and cloud timestamps; the newer snapshot wins and is synchronized back using last-write-wins semantics.

Curated footprint homes include `01 · 北京 · 折叠燕子窝`, `02 · 通州 · 独立大开间`, `03 · 杭州 · 阴森天鹅堡`, `04 · 广州 · 商场藏身处`, and the default `05 · 广州 · 自己的小家` (`my-home`), a real two-bedroom flat whose six rooms are unrolled west to east along the back wall at about three quarters of their true widths (legacy `cloud-apartment` and `studio` templates remain supported for saved layouts). Users can also create local-only homes via YunHome Floorplan JSON v1 (`docs/floorplan-spec.md`), AI floorplan generation & JSON editing, 2D sketching with a trace underlay, or by uploading `.glb`/`.gltf` 3D models stored in browser IndexedDB without cloud sync.

## YunLe OIDC Auth & Platform API

Home uses top-level Authorization Code + S256 PKCE via `@yunlefun/auth` against the self-hosted OIDC issuer at `https://auth.yunle.fun`:

- Login happens on `https://auth.yunle.fun` (phone, email, or password).
- `home-web` exchanges the one-time authorization code at the OIDC token endpoint and calls `https://api.yunle.fun` with the Bearer Access Token for layout, device state, and HA binding synchronization.
- No iframe, popup, session forwarding, or legacy custom-ticket exchange is required.

Useful environment variables:

```bash
NUXT_PUBLIC_SITE_ORIGIN=https://home.yunle.fun
NUXT_PUBLIC_AUTH_CLIENT_ID=home-web
NUXT_PUBLIC_AUTH_ORIGIN=https://auth.yunle.fun
NUXT_PUBLIC_AUTH_REDIRECT_URI=https://home.yunle.fun/auth/callback
NUXT_PUBLIC_API_ORIGIN=https://api.yunle.fun
NUXT_PUBLIC_DEVICE_SYNC_ENABLED=true
NUXT_PUBLIC_HOME_SYNC_ENABLED=true
```

## Home Assistant Air Conditioners

The air-conditioner panel can bind a virtual device to a Home Assistant `climate.*` entity. Home Assistant must already expose and control the actual air conditioner; verify its integration and model support in HA first. Home uses the official `home-assistant-js-websocket` client, with one shared connection per HA address in each page. The Worker does not proxy device commands, states, or HA credentials.

Device bindings are stored per authenticated user in `https://api.yunle.fun/v1/home/device-bindings` (PostgreSQL). Binding records contain `state: { binding: { provider, baseUrl, entityId } }`; unbinding writes a timestamped `state: { binding: null }` tombstone. Cached bindings are only pulled from the API, so an old browser cannot upload its cache to resurrect a removed binding.

To connect, sign in as the owner on the local panel, open **空调控制 → 绑定真实设备**, enter the HA base address and a long-lived access token, test the connection, select an entity, and save. Use a dedicated non-administrator HA account. HTTPS Home pages require an HTTPS HA base URL with a valid certificate and reachable WSS endpoint. HTTP local development can use `http://localhost:8123`. A publicly reachable HA endpoint also enables control outside the home while this page is running. Proxy or tunnel authentication must allow the WebSocket handshake.

HA tokens are stored only in this browser's localStorage, isolated by YunLe user ID and normalized HA origin. They are never included in cloud records, Nuxt state/payloads, Worker requests, or logs. A different browser loads the binding and prompts for its own token. LocalStorage remains accessible to scripts on the same origin. Unbinding retains the host token for other devices; **删除此 HA 的本机令牌** removes it and disconnects all devices using that host on this browser. Revoking a token in HA requires entering a new token.

Only explicit user actions issue device commands. Temperature changes are debounced for 600 ms; commands are serialized per device. Off-state mode and temperature preferences stay local until the next user power-on, which applies both settings. The interface shows optimistic values until HA reports the requested fields. After a five-second confirmation deadline, or a service failure, Home rereads HA; it reports uncertainty if the desired state is still unconfirmed. A HA report confirms HA's state and does not independently verify physical hardware execution.

Bound devices publish only confirmed, available HA snapshots to `home_device_states`, with `homeAssistant.bindingKey` and `homeAssistant.reportedAt` metadata. Cloud snapshot versions advance independently of HA's timestamp; cloud LWW data never overrides an online device or triggers commands. Disconnecting, switching accounts, or unbinding cancels pending work. Reconnection restores subscriptions and reads HA's current state without replaying offline commands.

Version 1 supports Celsius climate entities with an `off` mode and `cool` or `heat`, using each entity's temperature range and step. Other active modes, such as dry and fan-only, retain their actual labels and are not implicitly changed to cooling. Unavailable/unknown entities disable controls. Background control, native widgets, shared household permissions, and a persistent bridge are outside this version.

Run `pnpm check` before shipping. Automated tests exercise the official client's authentication, shared connections, subscription recovery, command planning, pending-state reconciliation, token isolation, and cloud tombstones through simulated HA sockets. Real-device acceptance still requires testing with the household HA instance and air conditioner.

Local validation evidence and the two remaining upstream dependency-audit blockers are recorded in [Home Assistant v1 validation](docs/home-assistant-validation.md).

## EdgeOne Pages Deployment

`home.yunle.fun` runs on EdgeOne Pages as a pure static site (`pnpm generate` -> `.output/public`, with zero Cloud Functions) so mainland visitors reach it reliably without MU / function-execution overhead. The project is connected to this GitHub repository: every push to `main` builds a production deployment and other branches get preview URLs. `edgeone.json` pins the EdgeOne build to its available Node `24.18.0` independently of `.node-version` for local development and CI. It configures `pnpm generate`, and static cache headers for `.output/public`.

Set the same `NUXT_PUBLIC_*` variables as in the Cloudflare section under the EdgeOne project's environment variables; they are baked into the generated client bundle and prerendered pages at build time, so they must not include secrets.

## Cloudflare Workers Deployment

The Cloudflare target remains available as a fallback. It runs on Cloudflare Workers with Workers Assets. Setting `NITRO_PRESET=cloudflare-module` switches Nuxt to the ESM `cloudflare-module` Nitro preset (`pnpm deploy` sets this automatically); `wrangler.jsonc` points to the generated module entry and static asset directory.

Configure the `NUXT_PUBLIC_*` values in the Cloudflare dashboard (and the EdgeOne project). Cloud synchronization does not require a Worker secret.

Create a preview deployment and complete the authentication/cloud-sync smoke tests before running the production command:

```bash
pnpm build
pnpm wrangler dev
pnpm deploy
```

`apps.yunle.fun` includes `Yun Home` as a first-party fallback app. To update the PostgreSQL catalog entry after deploying, use the Admin console or seed script in `../admin`.

### Xiaoyun model

The [yun model directory](https://github.com/YunYouJun/yun/tree/main/models/xiaoyun) owns the model sources and release lock. Run `pnpm scene:assets` to prepare the verified GLB before invoking Nuxt or Vitest directly. The standard dev, test, build and generate scripts do this automatically. The file under public/scene is generated and read-only. Set `YUN_ASSET_CACHE` for a shared cache or `YUN_ASSET_CDN` for an HTTPS mirror. To adopt a new version, run yun’s `models/xiaoyun/sync.mjs` with this repository’s `scripts/xiaoyun` directory as the destination. Keep the lock and runner together.

### Vehicle models

Home owns the [yunbot 01](./models/vehicles/ninebot-fz3-110) authoring source and variant manifest. Run `pnpm vehicle:export <output-directory>` to generate standard and mobile GLBs for both configurations. The scene does not download them on startup.

### Local 3D home dashboard

Choose `05 · 广州 · 自己的小家` (`my-home`) in the floor plan selector. The public static site supports a simulated device panel and eight lighting zones. Zone lighting only changes the model.

The static site uses the shared YunLe login SDK and exposes the simulation only. Real controls require the local service on this Mac. Create a private file at `~/.local/share/yun-home/credentials/home-owner.json` (mode 0600) containing `{"userId":"<immutable YunLe user ID>"}`. Use the verified account ID, never the nickname or login. A missing configuration disables access.

Run `pnpm generate` then `node scripts/local-home/serve.mjs --open`. Owner login uses the registered https://home.yunle.fun/auth/callback and a fixed return to http://127.0.0.1:41977/. The one-use code travels in a fragment. The PKCE verifier and YunLe grant stay in the local process. A tab session expires after eight hours at the latest. Sign out using the avatar to invalidate that session and its HA controls. The local server checks the verified subject on each read and command. Commands also require a fresh account lookup.

HA 同步 reads local status. 授权并记住 authorizes the supported devices together using the macOS Keychain. Use 解除授权 before clearing site data. Stop the service with Ctrl+C. Never proxy this adapter to a public network.
