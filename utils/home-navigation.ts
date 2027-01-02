import type { YlfNativeBarItem } from '@yunlefun/vue'
import { appName } from '~/constants'

// These IDs are shared by the web dock and the iOS tab bar. Routes and callbacks stay here.
export const homePanels = [
  { id: 'devices', title: '设备', icon: 'switch.2' },
  { id: 'lights', title: '灯光', icon: 'lightbulb' },
  { id: 'footprints', title: '足迹', icon: 'clock.arrow.circlepath' },
] as const

export type MobilePanel = typeof homePanels[number]['id']
export type HomeSheet = MobilePanel | 'closed'

export type HomeTool = YlfNativeBarItem & { perform: () => void }
export type HomeTab = 'home' | MobilePanel

// A partial takeover would position the native room selector over the Web heading in landscape.
// Keep rich counts and private plan names in the page, even on capable hosts.
export function homeTopControls(options: {
  capabilities: ReadonlySet<string>
  currentHome: boolean
  title: string
  rooms: readonly { id: string, shortName: string }[]
  activeRoom: string | null
  signedIn: boolean
  pending: boolean
}) {
  const { capabilities, rooms, activeRoom } = options
  if (!options.currentHome || rooms.length < 1 || rooms.length > 9
    || !['native.bar.placement', 'native.bar.header', 'native.bar.segments'].every(bit => capabilities.has(bit)))
    return null
  const header = [
    { id: 'plans', title: options.title, icon: 'chevron.down' },
    { id: 'layouts', title: '我的布局', icon: 'bookmark' },
    { id: 'edit', title: '编辑家园', icon: 'pencil' },
    { id: 'account', title: options.signedIn ? '我的账号' : '登录云乐坊', icon: 'person.crop.circle', selected: options.signedIn, disabled: options.pending },
  ]
  const segments = rooms.map((room, index) => ({
    id: `room${index}`, title: room.shortName, selected: activeRoom === room.id,
  }))
  segments.unshift({ id: 'overview', title: '全屋', selected: !segments.some(item => item.selected) })
  return { header, segments }
}

export function availablePanels(lights: boolean, footprints: boolean) {
  return homePanels.filter(tab => tab.id === 'devices' || (tab.id === 'lights' ? lights : footprints))
}

export function homeNavigation(options: {
  panels: ReturnType<typeof availablePanels>
  selected: HomeSheet
  night: boolean
  christmas: boolean
}) {
  const tabs = [{ id: 'home', title: '家园', icon: 'house' } as const, ...options.panels]
  return {
    title: appName,
    appearance: options.night ? 'dark' as const : 'light' as const,
    tabs,
    selectedTab: tabs.find(tab => tab.id === options.selected)?.id ?? 'home',
    menu: [
      { id: 'ha', title: '连接 Home Assistant', icon: 'link' },
      { id: 'theme', title: options.christmas ? '关闭节日主题' : '开启节日主题', icon: 'snowflake' },
      { id: 'market', title: '家电市场', icon: 'bag' },
      { id: 'manage', title: '制作与管理小家', icon: 'square.and.pencil' },
      { id: 'immersive', title: '沉浸全屏显示', icon: 'arrow.up.left.and.arrow.down.right' },
      { id: 'privacy', title: '隐私说明', icon: 'hand.raised' },
    ] as const,
  }
}

export type HomeNavigation = ReturnType<typeof homeNavigation>
export type HomeMenuAction = HomeNavigation['menu'][number]['id']

export function menuAction(navigation: HomeNavigation, id: string) {
  return navigation.menu.find(item => item.id === id)?.id
}
