import { appName } from '~/constants'

// These IDs are shared by the web dock and the iOS tab bar. Routes and callbacks stay here.
export const homePanels = [
  { id: 'devices', title: '设备', icon: 'switch.2' },
  { id: 'lights', title: '灯光', icon: 'lightbulb' },
  { id: 'footprints', title: '足迹', icon: 'clock.arrow.circlepath' },
] as const

export type MobilePanel = typeof homePanels[number]['id']
export type HomeSheet = MobilePanel | 'closed'

export interface BarButton {
  id: string
  title: string
  selected: boolean
  icon?: string
  disabled?: boolean
}
export type HomeTool = BarButton & { perform: () => void }
export interface NavigationBar {
  kind: 'segments' | 'tools' | 'header'
  frame: { x: number, y: number, width: number, height: number }
  items: BarButton[]
}

export function availablePanels(lights: boolean, footprints: boolean) {
  return homePanels.filter(tab => tab.id === 'devices' || (tab.id === 'lights' ? lights : footprints))
}

export function homeNavigation(options: {
  panels: ReturnType<typeof availablePanels>
  selected: HomeSheet
  night: boolean
  christmas: boolean
  bars?: NavigationBar[]
}) {
  const tabs = [{ id: 'home', title: '家园', icon: 'house' } as const, ...options.panels]
  return {
    version: 1 as const,
    title: appName,
    appearance: options.night ? 'dark' as const : 'light' as const,
    tabs,
    selectedTab: tabs.find(tab => tab.id === options.selected)?.id ?? 'home',
    ...(options.bars?.length ? { bars: options.bars } : {}),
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

/** Reject stale or undeclared actions, even if another template used to offer them. */
export function navigationAction(config: HomeNavigation, detail: unknown) {
  if (!detail || typeof detail !== 'object' || !('id' in detail) || !('kind' in detail))
    return
  if (detail.kind === 'tab') {
    const tab = config.tabs.find(item => item.id === detail.id)
    if (tab)
      return { kind: 'tab' as const, id: tab.id }
  }
  if (detail.kind === 'menu') {
    const menu = config.menu.find(item => item.id === detail.id)
    if (menu)
      return { kind: 'menu' as const, id: menu.id }
  }
  if (detail.kind === 'segments' || detail.kind === 'tools' || detail.kind === 'header') {
    const bar = config.bars?.find(bar => bar.kind === detail.kind)
    const item = bar?.items.find(item => !item.disabled && item.id === detail.id)
    if (item)
      return { kind: detail.kind, id: item.id } as const
  }
}
