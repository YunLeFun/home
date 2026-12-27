import type { FurnitureKind } from '~/types'

/** How a kind of furniture behaves when the user arranges the home. */
export interface FurnitureKindInfo {
  name: string
  /**
   * Floor pieces stand on the floor and have a footprint. Wall pieces hang on
   * a wall, lamps stand on or hang over another piece; neither has one.
   */
  mount: 'floor' | 'wall' | 'over'
  /** The user can move, turn and remove it, and add more. */
  movable: boolean
  /** Solid on the floor: floor devices cannot go there. Rugs lie flat, so devices stand on them. */
  blocks: boolean
  /** Footprint when a piece gives no width and depth, and the size of added pieces, in metres. */
  size: { w: number, d: number, h?: number }
  /** Added pieces of this kind carry a tabletop for tabletop devices. */
  top?: boolean
  /** Added pieces of this kind glow at night. */
  light?: boolean
}

export const FURNITURE_VARIANTS = ['arch', 'bush', 'tall', 'denim', 'bare', 'ink', 'mint', 'orange', 'navy', 'dual', 'plain', 'red', 'handheld', 'grey', 'fitted', 'swing'] as const
export type FurnitureVariant = typeof FURNITURE_VARIANTS[number]
export function isFurnitureVariant(value: unknown): value is FurnitureVariant {
  return FURNITURE_VARIANTS.some(variant => variant === value)
}

export const FURNITURE_KINDS: Record<FurnitureKind, FurnitureKindInfo> = {
  'sofa': { name: '沙发', mount: 'floor', movable: true, blocks: true, size: { w: 2, d: 0.9 } },
  'coffee-table': { name: '茶几', mount: 'floor', movable: true, blocks: true, size: { w: 1.1, d: 0.6, h: 0.42 }, top: true },
  'console': { name: '矮柜', mount: 'floor', movable: true, blocks: true, size: { w: 1.6, d: 0.45, h: 0.5 }, top: true },
  'table-lamp': { name: '台灯', mount: 'over', movable: false, blocks: false, size: { w: 0.32, d: 0.32 } },
  'floor-lamp': { name: '落地灯', mount: 'floor', movable: true, blocks: true, size: { w: 0.4, d: 0.4 }, light: true },
  'pendant': { name: '吊灯', mount: 'over', movable: false, blocks: false, size: { w: 0.4, d: 0.4 } },
  'plant': { name: '绿植', mount: 'floor', movable: true, blocks: true, size: { w: 0.36, d: 0.36 } },
  'rug': { name: '地毯', mount: 'floor', movable: true, blocks: false, size: { w: 2, d: 1.4 } },
  'bed': { name: '床', mount: 'floor', movable: true, blocks: true, size: { w: 1.5, d: 2 } },
  'nightstand': { name: '床头柜', mount: 'floor', movable: true, blocks: true, size: { w: 0.5, d: 0.45, h: 0.56 }, top: true },
  'shelf': { name: '置物架', mount: 'wall', movable: false, blocks: false, size: { w: 2.4, d: 0.3 } },
  'laundry': { name: '洗衣柜', mount: 'floor', movable: true, blocks: true, size: { w: 1.5, d: 0.6, h: 0.9 }, top: true },
  'basket': { name: '收纳篮', mount: 'floor', movable: true, blocks: true, size: { w: 0.52, d: 0.52 } },
  'desk': { name: '书桌', mount: 'floor', movable: true, blocks: true, size: { w: 1.4, d: 0.7, h: 0.76 }, top: true },
  'clock': { name: '挂钟', mount: 'wall', movable: false, blocks: false, size: { w: 0.6, d: 0.1 } },
  'window': { name: '窗', mount: 'wall', movable: false, blocks: false, size: { w: 2, d: 0.2 } },
  'moon-gate': { name: '圆窗', mount: 'wall', movable: false, blocks: false, size: { w: 1.2, d: 0.1 } },
  'counter': { name: '橱柜', mount: 'floor', movable: false, blocks: true, size: { w: 1.4, d: 0.62, h: 0.9 } },
  'kitchen-rack': { name: '厨房置物架', mount: 'floor', movable: true, blocks: true, size: { w: 0.42, d: 0.4, h: 0.84 } },
  'utility-cart': { name: '平板推车', mount: 'floor', movable: true, blocks: true, size: { w: 0.6, d: 0.4, h: 0.85 } },
  'fridge': { name: '冰箱', mount: 'floor', movable: false, blocks: true, size: { w: 0.6, d: 0.64, h: 1.8 } },
  'dining-table': { name: '餐桌', mount: 'floor', movable: true, blocks: true, size: { w: 1, d: 0.9, h: 0.75 }, top: true },
  'vanity': { name: '洗手台', mount: 'floor', movable: false, blocks: true, size: { w: 0.7, d: 0.48, h: 0.82 } },
  'toilet': { name: '马桶', mount: 'floor', movable: false, blocks: true, size: { w: 0.44, d: 0.62 } },
  'shower': { name: '淋浴房', mount: 'floor', movable: false, blocks: true, size: { w: 1, d: 1.24, h: 2.12 } },
  'bathtub': { name: '浴缸', mount: 'floor', movable: true, blocks: true, size: { w: 1.6, d: 0.75, h: 0.58 } },
  'wardrobe': { name: '衣柜', mount: 'floor', movable: true, blocks: true, size: { w: 1.6, d: 0.58, h: 2.15 } },
  'radiator': { name: '暖气片', mount: 'floor', movable: true, blocks: true, size: { w: 1.2, d: 0.12, h: 0.65 } },
  'moving-box': { name: '纸箱', mount: 'floor', movable: true, blocks: true, size: { w: 0.54, d: 0.42, h: 0.44 } },
  'tv-panel': { name: '电视柜', mount: 'floor', movable: true, blocks: true, size: { w: 1.5, d: 0.4, h: 0.5 } },
  'sliding-door': { name: '推拉门', mount: 'wall', movable: false, blocks: false, size: { w: 1.6, d: 0.1, h: 2.1 } },
  'washer': { name: '洗衣机', mount: 'floor', movable: true, blocks: true, size: { w: 0.6, d: 0.6, h: 0.85 } },
  'bay-seat': { name: '飘窗', mount: 'floor', movable: false, blocks: true, size: { w: 1.8, d: 0.5 } },
}

/** Kinds the user can add, in the order the catalogue lists them. */
export const FURNITURE_CATALOGUE: FurnitureKind[] = [
  'sofa',
  'coffee-table',
  'dining-table',
  'desk',
  'bed',
  'nightstand',
  'console',
  'laundry',
  'rug',
  'plant',
  'floor-lamp',
  'basket',
  'wardrobe',
  'bathtub',
  'moving-box',
  'washer',
  'kitchen-rack',
  'utility-cart',
]

export function isFurnitureKind(value: unknown): value is FurnitureKind {
  return typeof value === 'string' && Object.hasOwn(FURNITURE_KINDS, value)
}

export const MASTER_WARDROBE = {
  id: 'home-bedroom-a-wardrobe',
  label: '圆角展示推拉衣柜',
  sceneName: '主卧 · 门边圆角展示推拉衣柜',
  size: { w: 2.06, d: 0.49, h: 2.41 },
} as const

export const BALCONY_DOOR = {
  id: 'home-balcony-door',
  size: { w: 2.85, d: 0.074, h: 2.1 },
  jamb: 0.038,
  leafWidth: 0.933, // 12.5 mm overlap at each meeting stile
} as const

export const PHOTO_LABELS: Partial<Record<string, string>> = {
  "home-bedroom-a-coat": "衣帽架",
  [MASTER_WARDROBE.id]: MASTER_WARDROBE.label,
  "home-bedroom-a-bed": "米色智能软包床",
  "home-tv-cart": "移动电视架",
  "home-bedroom-b-rack": "挂衣架",
  "home-bedroom-b-wardrobe": "雕花衣柜",
  "home-glass-cabinet": "玻璃高柜",
  "home-printer": "打印机边桌",
  "home-office": "双屏办公桌",
  'home-kitchen-door': '厨房推拉门',
  [BALCONY_DOOR.id]: '阳台推拉门',
  'home-bathroom-door': '卫生间门',
  'home-bedroom-a-door': '主卧门',
  'home-bedroom-b-door': '次卧门',
  'home-laptop': '笔记本推车',
}
