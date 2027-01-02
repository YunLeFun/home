import { computed, onMounted } from 'vue'
import type { HomeNavigation } from '~/utils/home-navigation'
import type { AppPanel } from '~/utils/home-panels'

export type YlfHapticStyle = 'light' | 'medium' | 'heavy' | 'success'
export type YlfDisplayMode = 'immersive' | 'titlebar'
export type YlfPlatform = 'ios' | 'android'

export interface YlfSafeAreaInsets {
  top: number
  bottom: number
  left: number
  right: number
}

export interface YlfCapsuleRect {
  x: number
  y: number
  width: number
  height: number
}

export interface YlfHostEnv {
  platform: YlfPlatform
  appId?: string
  displayMode?: YlfDisplayMode
  trusted?: boolean
  capsuleVisible?: boolean
  titleBarVisible?: boolean
  safeAreaInsets?: YlfSafeAreaInsets
  capsuleRect?: YlfCapsuleRect
}

export interface YlfBridge {
  version?: number
  inYunleApp?: boolean
  canIUse?: (method: string) => Promise<boolean>
  getEnv?: () => Promise<YlfHostEnv>
  setAppNavigation?: (configuration: HomeNavigation | null) => Promise<boolean>
  setAppPanel?: (configuration: AppPanel | null) => Promise<boolean>
  hideCapsule?: () => Promise<void>
  showCapsule?: () => Promise<void>
  hideTitleBar?: () => Promise<void>
  showTitleBar?: () => Promise<void>
  closeBrowser?: () => Promise<void>
  haptic?: (style: YlfHapticStyle) => Promise<void>
  setClipboard?: (text: string) => Promise<void>
}

interface HostState {
  inApp: boolean
  platform: YlfPlatform | null
  displayMode: YlfDisplayMode | null
  titleBarVisible: boolean
  capsuleVisible: boolean
  trusted: boolean
  safeAreaInsets: YlfSafeAreaInsets
  capsuleRect: YlfCapsuleRect | null
}

const ZERO_INSETS: YlfSafeAreaInsets = { top: 0, bottom: 0, left: 0, right: 0 }

let initialized = false
let hapticSupported: Promise<boolean> | null = null
let clipboardSupported: Promise<boolean> | null = null

function getBridge(): YlfBridge | null {
  if (typeof window === 'undefined')
    return null
  const candidate = (window as unknown as { ylf?: YlfBridge }).ylf
  return candidate?.inYunleApp ? candidate : null
}

function clampPx(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.round(value) : 0
}

export function computeCapsuleClearance(options: {
  titleBarVisible: boolean
  capsuleVisible: boolean
  capsuleRect: YlfCapsuleRect | null
  viewportWidth: number
}): number {
  if (options.titleBarVisible || !options.capsuleVisible || !options.capsuleRect)
    return 0
  const rect = options.capsuleRect
  if (rect.width <= 0 || rect.height <= 0)
    return 0
  // Only reserve right clearance when the floating capsule sits inside the top-right viewport edge.
  if (rect.y < -4 || rect.y >= 120 || rect.x <= options.viewportWidth * 0.45)
    return 0
  return Math.max(0, Math.round(options.viewportWidth - rect.x + 8))
}

function applyHostCssVars(state: HostState) {
  if (typeof document === 'undefined')
    return
  const root = document.documentElement
  if (!state.inApp) {
    delete root.dataset.yunleApp
    delete root.dataset.yunleDisplay
    root.style.removeProperty('--app-safe-top')
    root.style.removeProperty('--app-safe-bottom')
    root.style.removeProperty('--app-safe-left')
    root.style.removeProperty('--app-safe-right')
    root.style.removeProperty('--app-capsule-right')
    root.style.removeProperty('--app-floating-bottom')
    return
  }

  root.dataset.yunleApp = state.platform ?? 'ios'
  root.dataset.yunleDisplay = state.titleBarVisible ? 'titlebar' : 'immersive'

  const { top, bottom, left, right } = state.safeAreaInsets
  root.style.setProperty('--app-safe-top', `${top}px`)
  root.style.setProperty('--app-safe-bottom', `${bottom}px`)
  root.style.setProperty('--app-safe-left', `${left}px`)
  root.style.setProperty('--app-safe-right', `${right}px`)

  const capsuleRight = typeof window === 'undefined'
    ? 0
    : computeCapsuleClearance({
        titleBarVisible: state.titleBarVisible,
        capsuleVisible: state.capsuleVisible,
        capsuleRect: state.capsuleRect,
        viewportWidth: window.innerWidth,
      })
  root.style.setProperty('--app-capsule-right', `${capsuleRight}px`)
  // An iOS title bar collapses into controls on both edges of the same row.
  const floatingBottom = state.platform === 'ios' && state.displayMode === 'titlebar' && capsuleRight && state.capsuleRect
    ? clampPx(state.capsuleRect.y + state.capsuleRect.height)
    : 0
  root.style.setProperty('--app-floating-bottom', `${floatingBottom}px`)
}

/**
 * Integrates Home with the YunLeFun native iOS / Android container (`window.ylf`).
 * Safe no-op in regular browsers and SSR.
 */
export function useYunleHost() {
  const host = useState<HostState>('yunle-host-env', () => ({
    inApp: false,
    platform: null,
    displayMode: null,
    titleBarVisible: false,
    capsuleVisible: false,
    trusted: false,
    safeAreaInsets: { ...ZERO_INSETS },
    capsuleRect: null,
  }))

  async function refreshEnv() {
    const bridge = getBridge()
    if (!bridge) {
      if (host.value.inApp) {
        host.value = {
          inApp: false,
          platform: null,
          displayMode: null,
          titleBarVisible: false,
          capsuleVisible: false,
          trusted: false,
          safeAreaInsets: { ...ZERO_INSETS },
          capsuleRect: null,
        }
        applyHostCssVars(host.value)
      }
      return
    }

    try {
      const env = await bridge.getEnv?.()
      const displayMode: YlfDisplayMode = env?.displayMode ?? 'immersive'
      const titleBarVisible = env?.titleBarVisible ?? displayMode === 'titlebar'
      const capsuleVisible = env?.capsuleVisible ?? !titleBarVisible
      host.value = {
        inApp: true,
        platform: env?.platform ?? 'ios',
        displayMode,
        titleBarVisible,
        capsuleVisible,
        trusted: Boolean(env?.trusted),
        safeAreaInsets: {
          top: clampPx(env?.safeAreaInsets?.top),
          bottom: clampPx(env?.safeAreaInsets?.bottom),
          left: clampPx(env?.safeAreaInsets?.left),
          right: clampPx(env?.safeAreaInsets?.right),
        },
        capsuleRect: env?.capsuleRect
          ? {
              x: Number(env.capsuleRect.x) || 0,
              y: Number(env.capsuleRect.y) || 0,
              width: clampPx(env.capsuleRect.width),
              height: clampPx(env.capsuleRect.height),
            }
          : null,
      }
      applyHostCssVars(host.value)
    }
    catch {
      host.value = {
        ...host.value,
        inApp: true,
        platform: host.value.platform ?? 'ios',
      }
      applyHostCssVars(host.value)
    }
  }

  function triggerHaptic(style: YlfHapticStyle = 'light') {
    const bridge = getBridge()
    if (!bridge?.haptic)
      return
    if (!hapticSupported) {
      hapticSupported = bridge.canIUse
        ? bridge.canIUse('haptic').catch(() => false)
        : Promise.resolve(false)
    }
    void hapticSupported.then((ok) => {
      if (ok)
        return bridge.haptic?.(style).catch(() => undefined)
    })
  }

  async function copyText(text: string): Promise<boolean> {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(text)
        triggerHaptic('success')
        return true
      }
      catch {
        // Fall through to native bridge in WKWebView contexts where Clipboard API is restricted.
      }
    }
    const bridge = getBridge()
    if (bridge?.setClipboard) {
      if (!clipboardSupported) {
        clipboardSupported = bridge.canIUse
          ? bridge.canIUse('setClipboard').catch(() => false)
          : Promise.resolve(false)
      }
      if (await clipboardSupported) {
        try {
          await bridge.setClipboard(text)
          triggerHaptic('success')
          return true
        }
        catch {
          return false
        }
      }
    }
    return false
  }

  const onViewportChange = () => {
    if (getBridge())
      void refreshEnv()
  }

  onMounted(() => {
    if (initialized)
      return
    initialized = true
    void refreshEnv()
    window.addEventListener('resize', onViewportChange, { passive: true })
    window.addEventListener('orientationchange', onViewportChange, { passive: true })
  })

  async function setTitleBarVisible(visible: boolean) {
    const bridge = getBridge()
    if (!bridge || host.value.displayMode !== 'titlebar' || host.value.titleBarVisible === visible)
      return
    try {
      if (visible)
        await bridge.showTitleBar?.()
      else
        await bridge.hideTitleBar?.()
      await refreshEnv()
    }
    catch {
      // Ignore on legacy containers without titlebar toggle support.
    }
  }

  async function toggleImmersive() {
    await setTitleBarVisible(!host.value.titleBarVisible)
  }

  return {
    getBridge,
    host,
    inApp: computed(() => host.value.inApp),
    platform: computed(() => host.value.platform),
    titleBarVisible: computed(() => host.value.titleBarVisible),
    isImmersiveApp: computed(() => host.value.inApp && !host.value.titleBarVisible),
    canToggleTitleBar: computed(() => host.value.inApp && host.value.displayMode === 'titlebar'),
    refreshEnv,
    setTitleBarVisible,
    toggleImmersive,
    haptic: triggerHaptic,
    copyText,
  }
}
