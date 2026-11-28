import type { DevicePluginManifest } from '../types'
import { airConditionerIcon } from './icon'

export const airConditionerManifest: DevicePluginManifest<'air-conditioner'> = {
  id: 'fun.yunle.air-conditioner',
  kind: 'air-conditioner',
  version: '1.0.0',
  name: '云端空调',
  description: '冷暖静音控制',
  author: { name: 'YunYouJun', url: 'https://github.com/YunYouJun' },
  category: 'climate',
  homepage: 'https://github.com/YunYouJun/air-conditioner',
  appIcon: airConditionerIcon,
  icon: 'i-carbon-snowflake',
  route: '/items/air-conditioner',
  detailLayout: 'studio',
  size: { width: 190, height: 88 },
  surfaces: ['wall'],
  accent: { cool: '#06b6d4', heat: '#ff6b4a' },
  integrations: [
    {
      id: 'home-assistant',
      name: 'Home Assistant',
      domain: 'climate',
      icon: 'i-carbon-home',
      description: '绑定 climate 实体，同步真实空调的开关、模式与温度',
    },
  ],
}
