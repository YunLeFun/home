import type { FurnitureVariant } from '~/constants/furniture'
import { BALCONY_DOOR, MASTER_WARDROBE } from '~/constants/furniture'
import type { BeddingFormId, BeddingSkinId, BuiltInHomeTemplateId, FurnitureKind, HomePoint } from '~/types'
import type { TabletopSpec } from '~/utils/scene3d/projection'
import { floorDepth, planX, planZ, wallHeight, worldX } from '~/utils/scene3d/projection'

export type { FurnitureKind }

/**
 * One piece of furniture in diorama space. x and z are the centre of its
 * footprint, y its base; w, d and h its width, depth and height.
 */
export interface FurnitureSpec {
  id: string
  kind: FurnitureKind
  roomId: string
  x: number
  y?: number
  z?: number
  w?: number
  d?: number
  h?: number
  variant?: FurnitureVariant
  /** Optional bedding fabric skin override for beds. */
  skin?: BeddingSkinId
  /** Optional bedding drape/fold form for beds. */
  form?: BeddingFormId
  /** Turn about the vertical, in degrees: 0 faces the viewer, 90 east, 180 north, 270 west. */
  rotation?: number
  /** Lamps glow in the evening and at night. */
  light?: boolean
  /** The tabletop surface this piece carries, which moves with it. */
  tabletop?: string
  /** The piece this one stands on or hangs over, which it moves with. */
  on?: string
}

/** Back wall tint of each room, by room. */
export type RoomAccent = 'warm' | 'sky' | 'clay'

/** A run of wall on a floor plan, along its centre line in plan centimetres. */
export interface PlanWall {
  points: HomePoint[]
  /**
   * Full walls reach the ceiling; cut walls stop low so the camera sees over
   * them; rails are a balcony's glass railing. Full when unset.
   */
  height?: 'full' | 'cut' | 'rail'
  /** Door gaps along the wall, in centimetres from its first point. */
  openings?: Array<{ at: number, width: number }>
}

/** The rooms of a floor plan template, built from walls. */
export interface PlanShell {
  walls: PlanWall[]
  /** Floor outlines of rooms that are not their rectangle, in plan centimetres. */
  outlines?: Record<string, HomePoint[]>
  /** Rooms with tiled floors rather than planks. */
  tiled?: string[]
}

export interface Scene3DTemplate {
  rooms: Record<string, RoomAccent>
  tabletops: Record<string, TabletopSpec>
  furniture: FurnitureSpec[]
  /** Floor plan templates: the walls and floors to build. */
  plan?: PlanShell
  /** Look into a fitted room from its open aisle. Angles are in radians. */
  roomViews?: Record<string, { yaw: number, pitch: number, height: number, margin: number }>
}

// 05 · 广州 · 自己的小家 (my-home) is a floor plan of 1060 × 723 cm.
const myX = (x: number) => planX(x, 1060)
const myZ = (y: number) => planZ(y, 723)
const DEGREE = Math.PI / 180

/**
 * Points along a circular arc on a floor plan, ends included.
 *
 * @param cx - Centre x
 * @param cy - Centre y
 * @param r - Radius
 * @param from - Start angle in degrees, 0 east and 90 south
 * @param to - End angle in degrees
 * @param steps - Number of straight pieces
 * @returns The points
 */
function arc(cx: number, cy: number, r: number, from: number, to: number, steps: number): HomePoint[] {
  return Array.from({ length: steps + 1 }, (_, index) => {
    const angle = DEGREE * (from + (to - from) * index / steps)
    return { x: Math.round((cx + r * Math.cos(angle)) * 10) / 10, y: Math.round((cy + r * Math.sin(angle)) * 10) / 10 }
  })
}

// Positions follow the template plans, so furniture lines up with the placement surfaces.
export const SCENE3D_TEMPLATES: Record<BuiltInHomeTemplateId, Scene3DTemplate> = {
  'cloud-apartment': {
    rooms: { 'living-room': 'warm', 'bedroom': 'sky', 'bathroom': 'sky', 'utility-room': 'clay' },
    tabletops: {
      'living-table': { height: 0.44, z0: 1.47, z1: 2.23 },
      'bedroom-table': { height: 0.56, z0: 0.10, z1: 0.51 },
      'utility-table': { height: 0.9, z0: 0.08, z1: 0.6 },
    },
    furniture: [
      { id: 'living-window', kind: 'window', roomId: 'living-room', x: worldX(175), y: wallHeight(365), w: 2.1, h: 1.53 },
      { id: 'living-dining', kind: 'dining-table', roomId: 'living-room', x: worldX(156), z: 1.56, w: 1.34, d: 0.8, h: 0.75 },
      { id: 'living-media-console', kind: 'console', roomId: 'living-room', x: worldX(432), z: 0.26, w: 2, d: 0.48, h: 0.5 },
      { id: 'living-lamp', kind: 'table-lamp', roomId: 'living-room', x: worldX(512), y: 0.5, z: 0.24, light: true, on: 'living-media-console' },
      { id: 'living-plant', kind: 'plant', roomId: 'living-room', x: worldX(578), z: 0.42 },
      { id: 'living-rug', kind: 'rug', roomId: 'living-room', x: worldX(431), z: 2.35, w: 3.35, d: 3 },
      { id: 'living-sofa', kind: 'sofa', roomId: 'living-room', x: worldX(431), z: 3.35, w: 3, d: 0.95, rotation: 180 },
      { id: 'living-table', kind: 'coffee-table', roomId: 'living-room', x: worldX(431), z: 1.85, w: 2.1, d: 0.9, h: 0.44, tabletop: 'living-table' },
      { id: 'bedroom-clock', kind: 'clock', roomId: 'bedroom', x: worldX(665), y: wallHeight(196), w: 0.48 },
      { id: 'bedroom-window', kind: 'window', roomId: 'bedroom', x: worldX(815), y: wallHeight(315), w: 1.75, h: 1.29 },
      { id: 'bedroom-pendant', kind: 'pendant', roomId: 'bedroom', x: worldX(957), y: 1.95, z: 0.65, light: true },
      { id: 'bedroom-rug', kind: 'rug', roomId: 'bedroom', x: worldX(809), z: 1.78, w: 2.62, d: 1.65 },
      { id: 'bed', kind: 'bed', roomId: 'bedroom', x: worldX(809), z: 1.09, w: 1.8, d: 2.1 },
      { id: 'bedroom-side-table', kind: 'nightstand', roomId: 'bedroom', x: worldX(959), z: 0.31, w: 0.62, d: 0.54, h: 0.56, tabletop: 'bedroom-table' },
      { id: 'bath-mirror', kind: 'moon-gate', roomId: 'bathroom', x: worldX(1075), y: 1.54, z: 0.035, w: 0.66 },
      { id: 'bath-vanity', kind: 'vanity', roomId: 'bathroom', x: worldX(1075), z: 0.31, w: 0.82, d: 0.54, h: 0.83 },
      { id: 'bath-toilet', kind: 'toilet', roomId: 'bathroom', x: worldX(1157), z: 0.38 },
      { id: 'bath-shower', kind: 'shower', roomId: 'bathroom', x: worldX(1251), z: 0.66, w: 1, d: 1.24, h: 2.12 },
      { id: 'bath-mat', kind: 'rug', roomId: 'bathroom', x: worldX(1251), z: 1.65, w: 0.86, d: 0.51 },
      { id: 'utility-shelf', kind: 'shelf', roomId: 'utility-room', x: worldX(1410), y: 1.7, w: 1.7 },
      { id: 'utility-lamp', kind: 'table-lamp', roomId: 'utility-room', x: worldX(1480), y: 0.9, z: 0.22, light: true, on: 'utility-cabinet' },
      { id: 'utility-cabinet', kind: 'laundry', roomId: 'utility-room', x: worldX(1414), z: 0.36, w: 1.82, d: 0.68, h: 0.9, tabletop: 'utility-table' },
      { id: 'utility-baskets', kind: 'basket', roomId: 'utility-room', x: worldX(1355), z: 1.17 },
      { id: 'utility-fridge', kind: 'fridge', roomId: 'utility-room', x: worldX(1546), z: 0.37 },
      { id: 'utility-counter', kind: 'counter', roomId: 'utility-room', x: worldX(1549), z: 1.90, w: 2.06, d: 0.62, rotation: 270 },
    ],
  },
  'studio': {
    rooms: { 'studio-room': 'warm' },
    tabletops: {
      'studio-table': { height: 0.76, z0: 0.12, z1: 0.72 },
    },
    furniture: [
      { id: 'studio-window', kind: 'window', roomId: 'studio-room', x: worldX(240), y: wallHeight(330), w: 2.7, h: 1.38 },
      { id: 'studio-clock', kind: 'clock', roomId: 'studio-room', x: worldX(1530), y: wallHeight(150), w: 0.58 },
      { id: 'studio-shelf', kind: 'shelf', roomId: 'studio-room', x: worldX(1185), y: 1.72, w: 2.1 },
      { id: 'studio-rug', kind: 'rug', roomId: 'studio-room', x: 0, z: floorDepth(728), w: 13.6, d: 1.7 },
      { id: 'studio-sofa', kind: 'sofa', roomId: 'studio-room', x: worldX(400), z: 0.98, w: 4.2, d: 1 },
      { id: 'studio-floor-lamp', kind: 'floor-lamp', roomId: 'studio-room', x: worldX(150), z: 0.42, light: true },
      { id: 'studio-bed', kind: 'bed', roomId: 'studio-room', x: worldX(855), z: 1.3, w: 2.9, d: 2.56 },
      { id: 'studio-desk', kind: 'desk', roomId: 'studio-room', x: worldX(1192), z: 0.42, w: 3.1, d: 0.8, h: 0.76, tabletop: 'studio-table' },
      { id: 'studio-desk-lamp', kind: 'table-lamp', roomId: 'studio-room', x: worldX(1322), y: 0.76, z: 0.24, light: true, on: 'studio-desk' },
      { id: 'studio-plant', kind: 'plant', roomId: 'studio-room', x: worldX(1460), z: 0.46, variant: 'tall' },
    ],
  },
  'my-home': {
    roomViews: { 'home-bedroom-a': { yaw: -1.96, pitch: 0.865, height: 1.18, margin: 0.15 }, 'home-bathroom': { yaw: 1.22, pitch: 0.72, height: 1.19, margin: 0.22 }, 'home-bedroom-b': { yaw: -0.58, pitch: 0.66, height: 1.12, margin: 0.3 }, 'home-kitchen': { yaw: 2.13, pitch: 0.5, height: 1.24, margin: 0.18 } },
    rooms: { 'home-bathroom': 'sky', 'home-kitchen': 'clay', 'home-balcony': 'warm', 'home-living': 'warm', 'home-bedroom-a': 'sky', 'home-bedroom-b': 'clay' },
    tabletops: {
      'home-kitchen-counter': { height: 0.9 },
      'home-living-table': { height: 0.42 },
      'home-bedroom-a-table': { height: 0.56 },
      'home-bedroom-b-table': { height: 0.535 },
    },
    plan: {
      walls: [
        // Outside walls. The north-west corner steps in around the bathroom, the
        // entry door opens in the living room's north wall, and both bay windows jut out.
        { points: [{ x: 0, y: 565 }, { x: 0, y: 142 }, { x: 232, y: 142 }, { x: 232, y: 0 }, { x: 980, y: 0 }], openings: [{ at: 810, width: 75 }] },
        { points: [{ x: 980, y: 0 }, { x: 980, y: 565 }], openings: [{ at: 129, width: 123 }] },
        { points: [{ x: 980, y: 129 }, { x: 1055, y: 129 }, { x: 1055, y: 252 }, { x: 980, y: 252 }] },
        // The kitchen has a solid back wall. Balcony access is through the living room.
        { points: [{ x: 0, y: 565 }, { x: 980, y: 565 }], height: 'cut', openings: [{ at: 355, width: 285 }, { at: 787, width: 142 }] },
        { points: [{ x: 787, y: 565 }, { x: 787, y: 637 }, { x: 929, y: 637 }, { x: 929, y: 565 }], height: 'cut' },
        { points: [{ x: 180, y: 565 }, { x: 180, y: 711 }, { x: 576, y: 711 }, ...arc(576, 637, 74, 90, 0, 6).slice(1), { x: 650, y: 565 }], height: 'rail' },
        // Inside walls: the ones running north to south stay up, the rest are cut away.
        { points: [{ x: 162, y: 142 }, { x: 162, y: 325 }], openings: [{ at: 93, width: 70 }] },
        { points: [{ x: 0, y: 325 }, { x: 232, y: 325 }], height: 'cut', openings: [{ at: 175, width: 55 }] },
        { points: [{ x: 232, y: 325 }, { x: 232, y: 565 }] },
        { points: [{ x: 647, y: 0 }, { x: 647, y: 565 }], openings: [{ at: 172, width: 75 }, { at: 282, width: 74 }] },
        { points: [{ x: 647, y: 263 }, { x: 980, y: 263 }], height: 'cut' },
      ],
      outlines: {
        // The living room reaches past the bathroom, to the kitchen door.
        'home-living': [{ x: 232, y: 0 }, { x: 647, y: 0 }, { x: 647, y: 565 }, { x: 232, y: 565 }, { x: 232, y: 325 }, { x: 162, y: 325 }, { x: 162, y: 142 }, { x: 232, y: 142 }],
        'home-balcony': [{ x: 180, y: 565 }, { x: 650, y: 565 }, ...arc(576, 637, 74, 0, 90, 6), { x: 180, y: 711 }],
        'home-bedroom-a': [{ x: 647, y: 263 }, { x: 980, y: 263 }, { x: 980, y: 565 }, { x: 929, y: 565 }, { x: 929, y: 637 }, { x: 787, y: 637 }, { x: 787, y: 565 }, { x: 647, y: 565 }],
        'home-bedroom-b': [{ x: 647, y: 0 }, { x: 980, y: 0 }, { x: 980, y: 129 }, { x: 1055, y: 129 }, { x: 1055, y: 252 }, { x: 980, y: 252 }, { x: 980, y: 263 }, { x: 647, y: 263 }],
      },
      tiled: ['home-living', 'home-bathroom', 'home-kitchen', 'home-balcony'],
    },
    furniture: [
      { id: "home-office", kind: "desk", roomId: "home-living", x: myX(442), z: myZ(43), w: 2, d: 0.7, h: 0.77, rotation: 0 },
      { id: "home-glass-cabinet", kind: "wardrobe", roomId: "home-living", x: myX(622), z: myZ(49), w: 0.8, d: 0.38, h: 2.07, rotation: 270 },
      { id: "home-shoes", kind: "console", roomId: "home-living", x: myX(256), z: myZ(105), w: 0.72, d: 0.4, h: 0.94, rotation: 90 },
      { id: "home-drawers", kind: "console", roomId: "home-living", x: myX(187), z: myZ(190), w: 0.82, d: 0.39, h: 1, rotation: 90 },
      { id: "home-printer", kind: "console", roomId: "home-living", x: myX(618), z: myZ(131), w: 0.78, d: 0.43, h: 0.75, rotation: 270 },
      { id: "home-laptop", kind: "utility-cart", roomId: "home-living", x: myX(526), z: myZ(125), w: 0.5, d: 0.37, h: 0.66, rotation: 0 },
      { id: "home-bath-vanity", kind: "vanity", roomId: "home-bathroom", x: myX(50), z: myZ(294), w: 0.86, d: 0.48, h: 0.83, rotation: 180 },
      { id: "home-bath-toilet", kind: "toilet", roomId: "home-bathroom", x: myX(41), z: myZ(183), w: 0.54, d: 0.69, h: 1.62, rotation: 0 },
      { id: "home-bath-shower", kind: "shower", roomId: "home-bathroom", x: myX(131), z: myZ(189), w: 0.48, d: 0.7, h: 2, rotation: 0 },
      { id: "home-bedroom-a-bed", kind: "bed", roomId: "home-bedroom-a", x: myX(867), z: myZ(433), w: 1.5, d: 2.06, h: 1.32, rotation: 270 },
      { id: "home-bedroom-a-side-table", kind: "nightstand", roomId: "home-bedroom-a", x: myX(951), z: myZ(534), w: 0.42, d: 0.4, h: 0.56, rotation: 270, tabletop: "home-bedroom-a-table" },
      { id: MASTER_WARDROBE.id, kind: 'wardrobe', variant: 'fitted', roomId: 'home-bedroom-a', x: myX(860), z: myZ(294), ...MASTER_WARDROBE.size, rotation: 0 },
      { id: "home-bedroom-a-bay", kind: "bay-seat", roomId: "home-bedroom-a", x: myX(858), z: myZ(598), w: 1.3, d: 0.64, h: 0.61, rotation: 180 },
      { id: "home-bedroom-a-coat", kind: "wardrobe", roomId: "home-bedroom-a", x: myX(679), z: myZ(537), w: 0.36, d: 0.36, h: 1.8, rotation: 0 },
      { id: "home-bedroom-b-bed", kind: "bed", roomId: "home-bedroom-b", x: myX(888), z: myZ(115), w: 1.5, d: 2.07, h: 1.33, rotation: 0 },
      { id: "home-bedroom-b-side-table", kind: "nightstand", roomId: "home-bedroom-b", x: myX(788), z: myZ(29), w: 0.43, d: 0.41, h: 0.535, rotation: 0, tabletop: "home-bedroom-b-table" },
      { id: "home-bedroom-b-wardrobe", kind: "wardrobe", roomId: "home-bedroom-b", x: myX(708), z: myZ(33), w: 1.04, d: 0.54, h: 1.93, rotation: 0 },
      { id: "home-bedroom-b-bay", kind: "bay-seat", roomId: "home-bedroom-b", x: myX(1014), z: myZ(190.5), w: 1.11, d: 0.8, h: 0.62, rotation: 270 },
      { id: "home-bedroom-b-rack", kind: "wardrobe", roomId: "home-bedroom-b", x: myX(931), z: myZ(237), w: 0.69, d: 0.38, h: 1.6, rotation: 0 },
      { id: 'home-kitchen-counter', kind: 'counter', variant: 'fitted', roomId: 'home-kitchen', x: myX(35), z: myZ(445), w: 2.26, d: 0.56, h: 0.9, rotation: 90, tabletop: 'home-kitchen-counter' },
      { id: 'home-kitchen-cupboards', kind: 'shelf', variant: 'fitted', roomId: 'home-kitchen', x: myX(7), z: myZ(445), w: 2.26, d: 0.32, y: 0.9, rotation: 90, light: true },
      { id: 'home-kitchen-window', kind: 'window', variant: 'fitted', roomId: 'home-kitchen', x: myX(43), z: myZ(558), y: 0.95, w: 0.69, h: 1.22, rotation: 180 },
      { id: 'home-kitchen-fridge', kind: 'fridge', variant: 'fitted', roomId: 'home-kitchen', x: myX(194), z: myZ(529), w: 0.62, d: 0.56, h: 1.58, rotation: 180 },
      { id: 'home-kitchen-rack', kind: 'kitchen-rack', variant: 'tall', roomId: 'home-kitchen', x: myX(128), z: myZ(534), w: 0.66, d: 0.46, h: 1.64, rotation: 180 },
      // Closed against the east wall face at 226 cm, sliding west behind the cart.
      { id: 'home-kitchen-door', kind: 'sliding-door', variant: 'fitted', roomId: 'home-kitchen', x: myX(196), z: myZ(334), w: 0.60, d: 0.04, h: 2.1 },
      { id: BALCONY_DOOR.id, kind: 'sliding-door', roomId: 'home-balcony', x: myX(497.5), z: myZ(565), ...BALCONY_DOOR.size },
      // Interior hinged room doors, open by default so walkways stay clear.
      { id: 'home-bathroom-door', kind: 'sliding-door', variant: 'swing', roomId: 'home-bathroom', x: myX(161.5), z: myZ(270), w: 0.70, d: 0.05, h: 2.1, rotation: 90 },
      { id: 'home-bedroom-b-door', kind: 'sliding-door', variant: 'swing', roomId: 'home-bedroom-b', x: myX(647.5), z: myZ(209.5), w: 0.75, d: 0.05, h: 2.1, rotation: 90 },
      { id: 'home-bedroom-a-door', kind: 'sliding-door', variant: 'swing', roomId: 'home-bedroom-a', x: myX(647.5), z: myZ(319), w: 0.74, d: 0.05, h: 2.1, rotation: 90 },
      { id: 'home-kitchen-stove-rack', kind: 'kitchen-rack', roomId: 'home-kitchen', x: myX(87), z: myZ(361) },
      { id: 'home-kitchen-cart', kind: 'utility-cart', roomId: 'home-kitchen', x: myX(141), z: myZ(366) },
      { id: 'home-balcony-laundry', kind: 'washer', roomId: 'home-balcony', x: myX(216), z: myZ(636), w: 0.6, d: 0.6, h: 0.85, rotation: 90 },
      { id: 'home-balcony-plant', kind: 'plant', roomId: 'home-balcony', x: myX(612), z: myZ(598), variant: 'tall' },
      { id: 'home-balcony-basket', kind: 'basket', roomId: 'home-balcony', x: myX(303), z: myZ(680) },

      { id:'home-dining-table',kind:'dining-table',roomId:'home-living',x:myX(582),z:myZ(484),w:1.12,d:1.18,h:.76 },
      { id:'home-dining-pendant',kind:'pendant',roomId:'home-living',x:myX(432),y:2.01,z:myZ(322),light:true },
      { id:'home-living-sofa',kind:'sofa',roomId:'home-living',x:myX(284),z:myZ(431),w:2.22,d:.89,rotation:90 },
      { id:'home-living-table',kind:'coffee-table',roomId:'home-living',x:myX(406),z:myZ(414),w:.88,d:.88,h:.42,tabletop:'home-living-table' },
      { id:'home-dock',kind:'console',roomId:'home-living',x:myX(614),z:myZ(386),w:.48,d:.46,h:.74,rotation:270 },
      { id:'home-tv-cart',kind:'tv-panel',roomId:'home-bedroom-a',x:myX(688),z:myZ(437),w:1.54,d:.50,h:1.62,rotation:90 },
    ],
  },
}
