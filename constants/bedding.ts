import type { BeddingFormId, BeddingSkinId } from '~/types'

export interface BeddingSkinMeta {
  id: BeddingSkinId
  label: string
}

export interface BeddingFormMeta {
  id: BeddingFormId
  label: string
}

export const BEDDING_SKINS: readonly BeddingSkinMeta[] = [
  { id: 'default', label: '跟随主题' },
  { id: 'olive-tartan', label: '橄榄蓝格' },
  { id: 'christmas-plaid', label: '圣诞格纹' },
  { id: 'winter-frost', label: '冰雪雾蓝' },
  { id: 'warm-cream', label: '晴空奶黄' },
]

export const BEDDING_FORMS: readonly BeddingFormMeta[] = [
  { id: 'draped', label: '自然垂坠' },
  { id: 'neat', label: '整洁铺平' },
  { id: 'folded', label: '叠放床尾' },
]
