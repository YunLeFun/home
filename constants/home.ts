import type { DevicePluginIcon } from '~/devices/icon'
import type { DevicePluginManifest } from '~/devices/types'
import type { BuiltInHomeTemplateId, DeviceKind, HomeTemplate, VirtualHomeState } from '~/types'
import { airConditionerManifest } from '~/devices/air-conditioner/manifest'
import { christmasTreeManifest } from '~/devices/christmas-tree/manifest'
import { fanManifest } from '~/devices/fan/manifest'
import { handWarmerManifest } from '~/devices/hand-warmer/manifest'
import { nightLightManifest } from '~/devices/night-light/manifest'
import { robotVacuumManifest } from '~/devices/robot-vacuum/manifest'
import { televisionManifest } from '~/devices/television/manifest'

export interface HomeDeviceDefinition {
  id: DeviceKind
  name: string
  description: string
  icon: string
  appIcon: DevicePluginIcon
  route: string
  width: number
  height: number
}

function fromManifest<K extends DeviceKind>(manifest: DevicePluginManifest<K>): HomeDeviceDefinition {
  return {
    id: manifest.kind,
    name: manifest.name,
    description: manifest.description,
    icon: manifest.icon,
    appIcon: manifest.appIcon,
    route: manifest.route,
    ...manifest.size,
  }
}

// Keep the touch layout when a phone rotates. Matches the mobile SCSS media query.
export const MOBILE_HOME_QUERY = '(max-width: 720px), (max-width: 960px) and (pointer: coarse)'

export const HOME_VIEWBOX = {
  width: 1600,
  height: 800,
} as const

export const HOME_DEVICE_ORDER: DeviceKind[] = [
  'television',
  'air-conditioner',
  'fan',
  'robot-vacuum',
  'hand-warmer',
  'night-light',
  'christmas-tree',
]

export const HOME_DEVICES: Record<DeviceKind, HomeDeviceDefinition> = {
  'television': fromManifest(televisionManifest),
  'air-conditioner': fromManifest(airConditionerManifest),
  'fan': fromManifest(fanManifest),
  'robot-vacuum': fromManifest(robotVacuumManifest),
  'hand-warmer': fromManifest(handWarmerManifest),
  'night-light': fromManifest(nightLightManifest),
  'christmas-tree': fromManifest(christmasTreeManifest),
}

export const HOME_TEMPLATES: Record<BuiltInHomeTemplateId, HomeTemplate> = {
  'cloud-apartment': {
    id: 'cloud-apartment',
    name: '云端公寓',
    description: '一室一厅，独立卫浴、玻璃淋浴间和厨洗区由公共过道相连',
    ...HOME_VIEWBOX,
    rooms: [
      { id: 'living-room', name: '客厅', shortName: '客厅', x: 0, y: 0, width: 620, height: 800 },
      { id: 'bedroom', name: '卧室', shortName: '卧室', x: 620, y: 0, width: 400, height: 800, hallDoor: { at: 24, width: 90, depth: 312 } },
      { id: 'bathroom', name: '卫生间', shortName: '卫浴', x: 1020, y: 0, width: 290, height: 800, hallDoor: { at: 48, width: 86, depth: 312 }, tiled: true },
      { id: 'utility-room', name: '厨房与家政区', shortName: '厨洗', x: 1310, y: 0, width: 290, height: 800, tiled: true },
    ],
    surfaces: [
      { id: 'living-wall', roomId: 'living-room', name: '客厅墙面', kind: 'wall', polygon: [{ x: 55, y: 125 }, { x: 570, y: 125 }, { x: 570, y: 430 }, { x: 55, y: 430 }], accepts: ['air-conditioner', 'television'] },
      { id: 'living-left-wall', roomId: 'living-room', name: '客厅左墙', kind: 'wall', wallSide: 'left', polygon: [{ x: 54, y: 65 }, { x: 386, y: 65 }, { x: 386, y: 405 }, { x: 54, y: 405 }], accepts: ['air-conditioner'] },
      { id: 'living-floor', roomId: 'living-room', name: '客厅地面', kind: 'floor', polygon: [{ x: 35, y: 585 }, { x: 600, y: 585 }, { x: 620, y: 790 }, { x: 15, y: 790 }], accepts: ['fan', 'robot-vacuum', 'christmas-tree'] },
      { id: 'living-table', roomId: 'living-room', name: '客厅桌面', kind: 'tabletop', polygon: [{ x: 336, y: 535 }, { x: 526, y: 535 }, { x: 526, y: 590 }, { x: 336, y: 590 }], accepts: ['hand-warmer', 'night-light'] },
      { id: 'bedroom-wall', roomId: 'bedroom', name: '卧室墙面', kind: 'wall', polygon: [{ x: 640, y: 130 }, { x: 995, y: 130 }, { x: 995, y: 430 }, { x: 640, y: 430 }], accepts: ['air-conditioner', 'television'] },
      { id: 'bedroom-floor', roomId: 'bedroom', name: '卧室地面', kind: 'floor', polygon: [{ x: 635, y: 590 }, { x: 1005, y: 590 }, { x: 1005, y: 716 }, { x: 635, y: 716 }], accepts: ['fan', 'robot-vacuum', 'christmas-tree'] },
      { id: 'bedroom-table', roomId: 'bedroom', name: '卧室床头柜', kind: 'tabletop', polygon: [{ x: 933, y: 500 }, { x: 985, y: 500 }, { x: 985, y: 565 }, { x: 933, y: 565 }], accepts: ['hand-warmer', 'night-light'] },
      { id: 'bathroom-floor', roomId: 'bathroom', name: '卫浴干区', kind: 'floor', polygon: [{ x: 1035, y: 646 }, { x: 1295, y: 646 }, { x: 1295, y: 715 }, { x: 1035, y: 715 }], accepts: ['robot-vacuum'] },
      { id: 'utility-wall', roomId: 'utility-room', name: '家政区墙面', kind: 'wall', polygon: [{ x: 1325, y: 130 }, { x: 1495, y: 130 }, { x: 1495, y: 390 }, { x: 1325, y: 390 }], accepts: ['air-conditioner', 'television'] },
      { id: 'utility-floor', roomId: 'utility-room', name: '厨洗区地面', kind: 'floor', polygon: [{ x: 1325, y: 605 }, { x: 1565, y: 605 }, { x: 1565, y: 780 }, { x: 1325, y: 780 }], accepts: ['fan', 'robot-vacuum', 'christmas-tree'] },
      { id: 'utility-table', roomId: 'utility-room', name: '家政操作台', kind: 'tabletop', polygon: [{ x: 1334, y: 425 }, { x: 1480, y: 425 }, { x: 1480, y: 505 }, { x: 1334, y: 505 }], accepts: ['hand-warmer', 'night-light'] },
    ],
    robotRoutes: [
      { roomId: 'living-room', points: [{ x: 70, y: 750 }, { x: 240, y: 750 }, { x: 240, y: 699 }, { x: 70, y: 699 }, { x: 70, y: 724 }, { x: 240, y: 724 }] },
      { roomId: 'bedroom', points: [{ x: 650, y: 710 }, { x: 990, y: 710 }, { x: 990, y: 690 }, { x: 650, y: 690 }] },
      { roomId: 'bathroom', points: [{ x: 1050, y: 699 }, { x: 1280, y: 699 }, { x: 1280, y: 662 }, { x: 1050, y: 662 }] },
      { roomId: 'utility-room', points: [{ x: 1340, y: 765 }, { x: 1540, y: 765 }, { x: 1540, y: 737 }, { x: 1340, y: 737 }, { x: 1340, y: 680 }, { x: 1480, y: 680 }] },
    ],
  },
  'studio': {
    id: 'studio',
    name: '云朵单间',
    description: '适合小空间的一体化工作与休息场景',
    ...HOME_VIEWBOX,
    rooms: [
      { id: 'studio-room', name: '单间', shortName: '单间', x: 0, y: 0, width: 1600, height: 800 },
    ],
    surfaces: [
      { id: 'studio-wall', roomId: 'studio-room', name: '单间墙面', kind: 'wall', polygon: [{ x: 90, y: 110 }, { x: 1500, y: 110 }, { x: 1500, y: 420 }, { x: 90, y: 420 }], accepts: ['air-conditioner', 'television'] },
      { id: 'studio-floor', roomId: 'studio-room', name: '单间地面', kind: 'floor', polygon: [{ x: 45, y: 585 }, { x: 1550, y: 585 }, { x: 1600, y: 790 }, { x: 0, y: 790 }], accepts: ['fan', 'robot-vacuum', 'christmas-tree'] },
      { id: 'studio-table', roomId: 'studio-room', name: '书桌桌面', kind: 'tabletop', polygon: [{ x: 1040, y: 440 }, { x: 1345, y: 440 }, { x: 1360, y: 520 }, { x: 1025, y: 520 }], accepts: ['hand-warmer', 'night-light'] },
    ],
    robotRoutes: [
      { roomId: 'studio-room', points: [{ x: 70, y: 745 }, { x: 1515, y: 745 }, { x: 1515, y: 680 }, { x: 80, y: 680 }, { x: 80, y: 625 }, { x: 1515, y: 625 }] },
    ],
  },
  'my-home': {
    id: 'my-home',
    name: '05 · 广州 · 自己的小家',
    description: '照着真实户型搭的两室一厅：卫生间、厨房、阳台、客厅和两间卧室',
    // A floor plan in centimetres, north up, from the real home's dimension chains.
    // The north-west corner above the bathroom is outside the home; bedroom B's
    // bay window juts out east and bedroom A's south.
    layout: 'plan',
    width: 1060,
    height: 723,
    defaultRoomId: 'home-living',
    rooms: [
      { id: 'home-bathroom', name: '卫生间', shortName: '卫生间', x: 0, y: 142, width: 162, height: 183 },
      { id: 'home-kitchen', name: '厨房', shortName: '厨房', x: 0, y: 325, width: 232, height: 240 },
      { id: 'home-balcony', name: '阳台', shortName: '阳台', x: 180, y: 565, width: 470, height: 146 },
      { id: 'home-living', name: '客厅', shortName: '客厅', x: 232, y: 0, width: 415, height: 565 },
      { id: 'home-bedroom-a', name: '主卧', shortName: '主卧', x: 647, y: 263, width: 333, height: 374 },
      { id: 'home-bedroom-b', name: '次卧', shortName: '次卧', x: 647, y: 0, width: 408, height: 263 },
    ],
    // Devices hang on walls facing west or south, which face the camera.
    surfaces: [
      { id: 'home-bathroom-wall', roomId: 'home-bathroom', name: '卫生间墙面', kind: 'wall', run: [{ x: 162, y: 142 }, { x: 162, y: 325 }], polygon: [{ x: 8, y: 30 }, { x: 88, y: 30 }, { x: 88, y: 150 }, { x: 8, y: 150 }], accepts: ['air-conditioner', 'television'] },
      { id: 'home-bathroom-floor', roomId: 'home-bathroom', name: '卫生间地面', kind: 'floor', polygon: [{ x: 12, y: 154 }, { x: 150, y: 154 }, { x: 150, y: 313 }, { x: 12, y: 313 }], accepts: ['fan', 'robot-vacuum'] },
      { id: 'home-kitchen-wall', roomId: 'home-kitchen', name: '厨房墙面', kind: 'wall', run: [{ x: 232, y: 325 }, { x: 232, y: 565 }], polygon: [{ x: 20, y: 30 }, { x: 220, y: 30 }, { x: 220, y: 140 }, { x: 20, y: 140 }], accepts: ['air-conditioner', 'television'] },
      { id: 'home-kitchen-floor', roomId: 'home-kitchen', name: '厨房地面', kind: 'floor', polygon: [{ x: 12, y: 337 }, { x: 220, y: 337 }, { x: 220, y: 553 }, { x: 12, y: 553 }], accepts: ['fan', 'robot-vacuum', 'christmas-tree'] },
      { id: 'home-kitchen-counter', roomId: 'home-kitchen', name: '厨房台面', kind: 'tabletop', polygon: [{ x: 32, y: 451 }, { x: 59, y: 451 }, { x: 59, y: 475 }, { x: 32, y: 475 }], accepts: ['hand-warmer', 'night-light'] },
      { id: 'home-balcony-floor', roomId: 'home-balcony', name: '阳台地面', kind: 'floor', polygon: [{ x: 192, y: 577 }, { x: 600, y: 577 }, { x: 600, y: 699 }, { x: 192, y: 699 }], accepts: ['fan', 'robot-vacuum', 'christmas-tree'] },
      { id: 'home-living-wall', roomId: 'home-living', name: '客厅墙面', kind: 'wall', run: [{ x: 647, y: 356 }, { x: 647, y: 565 }], polygon: [{ x: 15, y: 40 }, { x: 195, y: 40 }, { x: 195, y: 190 }, { x: 15, y: 190 }], accepts: ['air-conditioner', 'television'] },
      { id: 'home-living-floor', roomId: 'home-living', name: '客厅地面', kind: 'floor', polygon: [{ x: 244, y: 12 }, { x: 635, y: 12 }, { x: 635, y: 553 }, { x: 244, y: 553 }], accepts: ['fan', 'robot-vacuum', 'christmas-tree'] },
      { id: 'home-living-table', roomId: 'home-living', name: '客厅茶几', kind: 'tabletop', polygon: [{ x: 386, y: 398 }, { x: 426, y: 398 }, { x: 426, y: 430 }, { x: 386, y: 430 }], accepts: ['hand-warmer', 'night-light'] },
      { id: 'home-bedroom-a-wall', roomId: 'home-bedroom-a', name: '卧室 A 墙面', kind: 'wall', run: [{ x: 980, y: 263 }, { x: 980, y: 565 }], polygon: [{ x: 15, y: 30 }, { x: 290, y: 30 }, { x: 290, y: 120 }, { x: 15, y: 120 }], accepts: ['air-conditioner', 'television'] },
      { id: 'home-bedroom-a-floor', roomId: 'home-bedroom-a', name: '卧室 A 地面', kind: 'floor', polygon: [{ x: 659, y: 275 }, { x: 968, y: 275 }, { x: 968, y: 553 }, { x: 659, y: 553 }], accepts: ['fan', 'robot-vacuum', 'christmas-tree'] },
      { id: 'home-bedroom-a-table', roomId: 'home-bedroom-a', name: '卧室 A 床头柜', kind: 'tabletop', polygon: [{ x: 937, y: 519 }, { x: 965, y: 519 }, { x: 965, y: 549 }, { x: 937, y: 549 }], accepts: ['hand-warmer', 'night-light'] },
      { id: 'home-bedroom-b-wall', roomId: 'home-bedroom-b', name: '卧室 B 墙面', kind: 'wall', run: [{ x: 647, y: 0 }, { x: 980, y: 0 }], polygon: [{ x: 15, y: 30 }, { x: 318, y: 30 }, { x: 318, y: 120 }, { x: 15, y: 120 }], accepts: ['air-conditioner', 'television'] },
      { id: 'home-bedroom-b-floor', roomId: 'home-bedroom-b', name: '卧室 B 地面', kind: 'floor', polygon: [{ x: 659, y: 12 }, { x: 968, y: 12 }, { x: 968, y: 251 }, { x: 659, y: 251 }], accepts: ['fan', 'robot-vacuum', 'christmas-tree'] },
      { id: 'home-bedroom-b-table', roomId: 'home-bedroom-b', name: '卧室 B 床头柜', kind: 'tabletop', polygon: [{ x: 773, y: 15 }, { x: 803, y: 15 }, { x: 803, y: 45 }, { x: 773, y: 45 }], accepts: ['hand-warmer', 'night-light'] },
    ],
    robotRoutes: [
      { roomId: 'home-bathroom', points: [{ x: 30, y: 240 }, { x: 120, y: 240 }, { x: 120, y: 295 }, { x: 135, y: 295 }, { x: 135, y: 170 }, { x: 95, y: 170 }, { x: 95, y: 240 }] },
      { roomId: 'home-kitchen', points: [{ x: 198, y: 350 }, { x: 198, y: 480 }, { x: 88, y: 480 }, { x: 88, y: 408 }, { x: 198, y: 408 }, { x: 198, y: 445 }, { x: 88, y: 445 }] },
      { roomId: 'home-balcony', points: [{ x: 283, y: 600 }, { x: 550, y: 600 }, { x: 550, y: 682 }, { x: 355, y: 682 }, { x: 355, y: 640 }, { x: 283, y: 640 }] },
      { roomId: 'home-living', points: [{ x: 345, y: 220 }, { x: 585, y: 220 }, { x: 585, y: 300 }, { x: 345, y: 300 }, { x: 345, y: 550 }, { x: 460, y: 550 }, { x: 460, y: 380 }, { x: 580, y: 380 }, { x: 580, y: 550 }] },
      { roomId: 'home-bedroom-a', points: [{ x: 670, y: 290 }, { x: 915, y: 290 }, { x: 915, y: 318 }, { x: 670, y: 318 }, { x: 670, y: 545 }, { x: 760, y: 545 }, { x: 760, y: 345 }, { x: 700, y: 345 }] },
      { roomId: 'home-bedroom-b', points: [{ x: 676, y: 185 }, { x: 676, y: 30 }, { x: 742, y: 30 }, { x: 742, y: 235 }, { x: 948, y: 235 }, { x: 948, y: 87 }] },
    ],
  },
}

export const defaultPlacements: Record<BuiltInHomeTemplateId, VirtualHomeState['placements']> = {
  'cloud-apartment': [
    { deviceId: 'television', roomId: 'living-room', surfaceId: 'living-wall', u: 0.73, v: 0.8, rotation: 0 },
    { deviceId: 'air-conditioner', roomId: 'living-room', surfaceId: 'living-left-wall', u: 0.8, v: 0.12, rotation: 0 },
    { deviceId: 'fan', roomId: 'bedroom', surfaceId: 'bedroom-floor', u: 0.82, v: 0.52, rotation: 0 },
    { deviceId: 'robot-vacuum', roomId: 'utility-room', surfaceId: 'utility-floor', u: 0.76, v: 0.78, rotation: 0 },
    { deviceId: 'hand-warmer', roomId: 'living-room', surfaceId: 'living-table', u: 0.58, v: 0.45, rotation: 0 },
    { deviceId: 'night-light', roomId: 'bedroom', surfaceId: 'bedroom-table', u: 0.3, v: 0.62, rotation: 0 },
    { deviceId: 'christmas-tree', roomId: 'living-room', surfaceId: 'living-floor', u: 0.14, v: 0.68, rotation: 0 },
  ],
  'studio': [
    { deviceId: 'television', roomId: 'studio-room', surfaceId: 'studio-wall', u: 0.37, v: 0.58, rotation: 0 },
    { deviceId: 'air-conditioner', roomId: 'studio-room', surfaceId: 'studio-wall', u: 0.30, v: 0.22, rotation: 0 },
    { deviceId: 'fan', roomId: 'studio-room', surfaceId: 'studio-floor', u: 0.88, v: 0.55, rotation: 0 },
    { deviceId: 'robot-vacuum', roomId: 'studio-room', surfaceId: 'studio-floor', u: 0.58, v: 0.82, rotation: 0 },
    { deviceId: 'hand-warmer', roomId: 'studio-room', surfaceId: 'studio-table', u: 0.54, v: 0.45, rotation: 0 },
    { deviceId: 'night-light', roomId: 'studio-room', surfaceId: 'studio-table', u: 0.19, v: 0.5, rotation: 0 },
    { deviceId: 'christmas-tree', roomId: 'studio-room', surfaceId: 'studio-floor', u: 0.14, v: 0.52, rotation: 0 },
  ],
  'my-home': [
    { deviceId: 'television', roomId: 'home-bedroom-a', surfaceId: 'home-bedroom-a-wall', u: 0.6, v: 0.52, rotation: 0 },
    { deviceId: 'air-conditioner', roomId: 'home-living', surfaceId: 'home-living-wall', u: 0.79, v: 0.02, rotation: 0 },
    { deviceId: 'fan', roomId: 'home-bedroom-a', surfaceId: 'home-bedroom-a-floor', u: 0.27, v: 0.925, rotation: 0 },
    { deviceId: 'robot-vacuum', roomId: 'home-living', surfaceId: 'home-living-floor', u: 0.59, v: 0.62, rotation: 0 },
    { deviceId: 'hand-warmer', roomId: 'home-living', surfaceId: 'home-living-table', u: 0.5, v: 0.5, rotation: 0 },
    { deviceId: 'night-light', roomId: 'home-bedroom-a', surfaceId: 'home-bedroom-a-table', u: 0.5, v: 0.5, rotation: 0 },
    { deviceId: 'christmas-tree', roomId: 'home-living', surfaceId: 'home-living-floor', u: 0.08, v: 0.4, rotation: 0 },
  ],
}

export function createDefaultHomeState(templateId: BuiltInHomeTemplateId = 'cloud-apartment', changedAt = '1970-01-01T00:00:00.000Z'): VirtualHomeState {
  return {
    version: 2,
    templateId,
    placements: defaultPlacements[templateId].map(placement => ({ ...placement })),
    furniture: [],
    layouts: [],
    revision: 0,
    changedAt,
  }
}
