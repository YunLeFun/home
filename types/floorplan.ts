import type { FurnitureVariant } from '~/constants/furniture'
import type { PlanWall, RoomAccent, Scene3DTemplate } from '~/constants/scene3d'
import type { DevicePlacement, FurnitureKind, HomePoint, HomeRobotRoute, HomeSurface, HomeTemplate } from './home'

export interface CustomFloorplanRoom {
  id: string
  name: string
  shortName?: string
  x: number
  y: number
  width: number
  height: number
  accent?: RoomAccent
  tiled?: boolean
  outline?: HomePoint[]
}

export interface CustomFloorplanFurnitureInput {
  id: string
  kind: FurnitureKind
  roomId: string
  /** Plan centimetres from west edge (used when `x` is omitted). */
  planX?: number
  /** Plan centimetres from north edge (used when `z` is omitted). */
  planY?: number
  x?: number
  y?: number
  z?: number
  w?: number
  d?: number
  h?: number
  variant?: FurnitureVariant
  rotation?: number
  light?: boolean
  tabletop?: string
  on?: string
}

export interface CustomFloorplanDocument {
  schemaVersion: 1
  /** Rectangular drawing with explicit doorways and no automatic appliance staging. */
  sketch?: boolean
  id: string
  name: string
  description?: string
  width: number
  height: number
  defaultRoomId?: string
  rooms: CustomFloorplanRoom[]
  walls?: PlanWall[]
  furniture?: CustomFloorplanFurnitureInput[]
  surfaces?: HomeSurface[]
  robotRoutes?: HomeRobotRoute[]
}

export interface CompiledCustomFloorplan {
  plan: CustomFloorplanDocument
  template: HomeTemplate
  scene3d: Scene3DTemplate
  defaultPlacements: DevicePlacement[]
}

export type FloorplanCompileResult
  = | ({ ok: true } & CompiledCustomFloorplan)
    | { ok: false, errors: string[] }
