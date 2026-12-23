import type { ChristmasTreeLightMode, ChristmasTreePalette } from '~/types'
import type { DevicePluginManifest } from '../types'
import { definePluginIcon } from '../icon'

export interface ChristmasTreeLightModeMeta {
  id: ChristmasTreeLightMode
  label: string
}

export interface ChristmasTreePaletteMeta {
  id: ChristmasTreePalette
  label: string
  swatches: [string, string, string]
}

export const CHRISTMAS_TREE_LIGHT_MODES: readonly ChristmasTreeLightModeMeta[] = [
  { id: 'warm', label: '暖白' },
  { id: 'twinkle', label: '闪烁' },
  { id: 'breathe', label: '呼吸' },
  { id: 'aurora', label: '极光' },
]

export const CHRISTMAS_TREE_PALETTES: readonly ChristmasTreePaletteMeta[] = [
  { id: 'classic', label: '经典红金', swatches: ['#d4423b', '#f2c14e', '#fff2cc'] },
  { id: 'frost', label: '冰雪银蓝', swatches: ['#6cb6eb', '#dbe9f7', '#ffffff'] },
  { id: 'pastel', label: '暖糖马卡龙', swatches: ['#f49bb4', '#9edec8', '#ffe49e'] },
]

export const christmasTreeManifest: DevicePluginManifest<'christmas-tree'> = {
  id: 'fun.yunle.christmas-tree',
  kind: 'christmas-tree',
  version: '1.0.0',
  name: '圣诞树',
  description: '分层松枝与星光灯串，随心换色装扮家园',
  author: { name: '云乐坊', url: 'https://github.com/YunLeFun' },
  category: 'fun',
  homepage: 'https://github.com/YunLeFun/home',
  appIcon: definePluginIcon({
    background: ['#dff4ea', '#b6decb'],
    backgroundDark: ['#18362a', '#0f231c'],
    shapes: [
      { type: 'ellipse', cx: 32, cy: 55, rx: 16, ry: 2.6, fill: '#1f3b2e', opacity: 0.16 },
      { type: 'rect', x: 28.5, y: 45, width: 7, height: 6, rx: 1.5, fill: '#7a5234' },
      { type: 'path', d: 'M23 48h18l-2.2 6.5a2 2 0 0 1-1.9 1.3h-9.8a2 2 0 0 1-1.9-1.3Z', fill: '#b84339' },
      { type: 'rect', x: 22, y: 47, width: 20, height: 3, rx: 1.5, fill: '#d1564a' },
      { type: 'polygon', points: '32,27 14,47 50,47', fill: '#286c48' },
      { type: 'polygon', points: '32,19 17.5,37 46.5,37', fill: '#338457' },
      { type: 'polygon', points: '32,12 21.5,27 42.5,27', fill: '#439c68' },
      {
        type: 'group',
        motion: 'pulse',
        origin: [32, 11],
        when: 'active',
        children: [
          { type: 'circle', cx: 32, cy: 11, r: 5.5, fill: 'tone', opacity: 0.32 },
          { type: 'polygon', points: '32,5 33.8,9.2 38.4,9.6 34.9,12.5 36,17 32,14.6 28,17 29.1,12.5 25.6,9.6 30.2,9.2', fill: '#ffcf54' },
        ],
      },
      { type: 'polygon', points: '32,5 33.8,9.2 38.4,9.6 34.9,12.5 36,17 32,14.6 28,17 29.1,12.5 25.6,9.6 30.2,9.2', fill: '#d9d0bd', when: 'idle' },
      { type: 'circle', cx: 27, cy: 23, r: 2.2, fill: 'tone', when: 'active', motion: 'blink', delay: 0.1 },
      { type: 'circle', cx: 36.5, cy: 22.5, r: 2, fill: 'tone-soft', when: 'active', motion: 'blink', delay: 0.6 },
      { type: 'circle', cx: 23.5, cy: 33, r: 2.4, fill: 'tone-soft', when: 'active', motion: 'blink', delay: 0.35 },
      { type: 'circle', cx: 32.5, cy: 32, r: 2.3, fill: 'tone', when: 'active', motion: 'blink', delay: 0.85 },
      { type: 'circle', cx: 40, cy: 33.5, r: 2.1, fill: 'tone', when: 'active', motion: 'blink', delay: 0.2 },
      { type: 'circle', cx: 21, cy: 42.5, r: 2.4, fill: 'tone', when: 'active', motion: 'blink', delay: 0.5 },
      { type: 'circle', cx: 30, cy: 42, r: 2.5, fill: 'tone-soft', when: 'active', motion: 'blink', delay: 0.9 },
      { type: 'circle', cx: 39.5, cy: 43, r: 2.4, fill: 'tone', when: 'active', motion: 'blink', delay: 0.25 },
      { type: 'circle', cx: 27, cy: 23, r: 2, fill: '#b86c66', when: 'idle' },
      { type: 'circle', cx: 36.5, cy: 22.5, r: 1.9, fill: '#c4b48a', when: 'idle' },
      { type: 'circle', cx: 24, cy: 33, r: 2.1, fill: '#c4b48a', when: 'idle' },
      { type: 'circle', cx: 39.5, cy: 33.5, r: 2, fill: '#b86c66', when: 'idle' },
      { type: 'circle', cx: 30, cy: 42, r: 2.2, fill: '#b86c66', when: 'idle' },
    ],
  }),
  icon: 'i-carbon-star-filled',
  route: '/items/christmas-tree',
  detailLayout: 'studio',
  size: { width: 68, height: 68 },
  surfaces: ['floor'],
  accent: { cool: '#2f8f5b', heat: '#d9483b' },
  integrations: [],
}
