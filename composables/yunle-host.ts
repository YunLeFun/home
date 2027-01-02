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

export interface YlfNativeActionSheetOption {
  id: string
  title: string
  icon?: string
  destructive?: boolean
  disabled?: boolean
}

export interface YlfNativeActionSheetConfig {
  version: 1
  title: string
  message?: string
  cancelTitle?: string
  actions: readonly YlfNativeActionSheetOption[]
}

export interface YlfNativeConfirmConfig {
  version: 1
  title: string
  message?: string
  confirmTitle: string
  cancelTitle?: string
  destructive?: boolean
}

export interface YlfHostEnv {
  platform: YlfPlatform
  appId?: string
  displayMode?: YlfDisplayMode
  trusted?: boolean
  capabilities?: readonly string[]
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
  showActionSheet?: (configuration: YlfNativeActionSheetConfig) => Promise<string | null>
  showConfirm?: (configuration: YlfNativeConfirmConfig) => Promise<boolean>
  hideCapsule?: () => Promise<void>
  showCapsule?: () => Promise<void>
  hideTitleBar?: () => Promise<void>
  showTitleBar?: () => Promise<void>
  closeBrowser?: () => Promise<void>
  haptic?: (style: YlfHapticStyle) => Promise<void>
  setClipboard?: (text: string) => Promise<void>
}

export interface ResolvedHostCapabilities {
  navigation: boolean
  panel: boolean
  bars: boolean
  barKinds: { header: boolean, segments: boolean, tools: boolean }
  actionSheet: boolean
  confirm: boolean
}

export function resolveHomeHostCapabilities(options: {
  envCapabilities?: readonly string[] | null
  version?: number
  canNavigation: boolean
  canPanel: boolean
  canActionSheet?: boolean
  canConfirm?: boolean
}): ResolvedHostCapabilities {
  const version = options.version ?? 0
  if (Array.isArray(options.envCapabilities) && options.envCapabilities.length > 0) {
    const set = new Set(options.envCapabilities)
    const barKinds = {
      header: options.canNavigation && set.has('native.bar.header'),
      segments: options.canNavigation && set.has('native.bar.segments'),
      tools: options.canNavigation && set.has('native.bar.tools'),
    }
    return {
      navigation: options.canNavigation && set.has('native.navigation'),
      panel: options.canPanel && set.has('native.panel'),
      bars: barKinds.header || barKinds.segments || barKinds.tools,
      barKinds,
      actionSheet: options.canActionSheet === true && set.has('native.overlay.actionSheet'),
      confirm: options.canConfirm === true && set.has('native.overlay.confirm'),
    }
  }
  const hasBars = options.canNavigation && version >= 9
  return {
    navigation: options.canNavigation,
    panel: options.canPanel,
    bars: hasBars,
    barKinds: { header: hasBars, segments: hasBars, tools: hasBars },
    actionSheet: options.canActionSheet === true,
    confirm: options.canConfirm === true,
  }
}

interface HostState {
  inApp: boolean
  platform: YlfPlatform | null
  displayMode: YlfDisplayMode | null
  titleBarVisible: boolean
  capsuleVisible: boolean
  trusted: boolean
  capabilities: string[]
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
    capabilities: [],
    safeAreaInsets: { ...ZERO_INSETS },
    capsuleRect: null,
  }))

  const capabilitySet = computed<ReadonlySet<string>>(() => new Set(host.value.capabilities))

  function hasCapability(name: string): boolean {
    return capabilitySet.value.has(name)
  }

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
          capabilities: [],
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
      const capabilities = Array.isArray(env?.capabilities)
        ? env.capabilities.filter((item): item is string => typeof item === 'string')
        : []
      host.value = {
        inApp: true,
        platform: env?.platform ?? 'ios',
        displayMode,
        titleBarVisible,
        capsuleVisible,
        trusted: Boolean(env?.trusted),
        capabilities,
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

  async function confirmNative(options: Omit<YlfNativeConfirmConfig, 'version'>): Promise<boolean | null> {
    const bridge = getBridge()
    if (!bridge?.showConfirm || !host.value.trusted)
      return null
    if (host.value.capabilities.length > 0 && !capabilitySet.value.has('native.overlay.confirm'))
      return null
    const supported = bridge.canIUse ? await bridge.canIUse('showConfirm').catch(() => false) : false
    if (!supported)
      return null
    try {
      return await bridge.showConfirm({ version: 1, ...options }) === true
    }
    catch {
      return null
    }
  }

  async function showActionSheetNative(options: Omit<YlfNativeActionSheetConfig, 'version'>): Promise<string | null | undefined> {
    const bridge = getBridge()
    if (!bridge?.showActionSheet || !host.value.trusted)
      return undefined
    if (host.value.capabilities.length > 0 && !capabilitySet.value.has('native.overlay.actionSheet'))
      return undefined
    const supported = bridge.canIUse ? await bridge.canIUse('showActionSheet').catch(() => false) : false
    if (!supported)
      return undefined
    try {
      const result = await bridge.showActionSheet({ version: 1, ...options })
      return typeof result === 'string' ? result : null
    }
    catch {
      return undefined
    }
  }

  return {
    getBridge,
    host,
    capabilities: capabilitySet,
    hasCapability,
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
    confirmNative,
    showActionSheetNative,
  }
}
