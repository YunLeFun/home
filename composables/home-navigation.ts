import { computed, onBeforeUnmount, onMounted, type Ref, shallowRef, watch } from 'vue'
import type { HomeMenuAction, HomeNavigation, MobilePanel, NavigationBar } from '~/utils/home-navigation'
import type { AppPanel, PanelDeclaration } from '~/utils/home-panels'
import { navigationAction } from '~/utils/home-navigation'
import { resolveHomeHostCapabilities, useYunleHost, type YlfBridge } from './yunle-host'

interface Screen {
  navigation: HomeNavigation
  panel: AppPanel | null
}

// Keep native bars aligned with their CSS slots, including in landscape.
type Frames = Partial<Record<NavigationBar['kind'], NavigationBar['frame']>>
function useBarFrames(root: Ref<HTMLElement | null>, active: Ref<boolean>) {
  const frames = shallowRef<Frames>({})
  watch([root, active], ([element, enabled], _, cleanup) => {
    if (!element || !enabled) {
      frames.value = {}
      return
    }
    const slots = {
      header: element.querySelector('.home-topbar__actions'),
      segments: element.querySelector('.room-tabs'),
      tools: element.querySelector('.scene-life'),
    }
    const title = element.querySelector('.home-topbar__templates')
    const measure = () => {
      const next: Frames = {}
      for (const kind of ['header', 'segments', 'tools'] as const) {
        const rect = slots[kind]?.getBoundingClientRect()
        if (rect && rect.width >= 44 && rect.height >= 44 && rect.height <= 56) {
          const left = kind === 'header' && title ? title.getBoundingClientRect().x : rect.x
          next[kind] = {
            x: Math.round(left), y: Math.round(rect.y),
            width: Math.round(rect.right - left), height: Math.round(rect.height),
          }
        }
      }
      if (JSON.stringify(next) !== JSON.stringify(frames.value))
        frames.value = next
    }
    const observer = new ResizeObserver(measure)
    for (const node of [element, title, element.querySelector('.home-topbar'), ...Object.values(slots)]) {
      if (node)
        observer.observe(node)
    }
    measure()
    cleanup(() => observer.disconnect())
  }, { flush: 'post' })
  return frames
}

/** A panel is scoped to the selected native tab. Keep writes in order even across a slow bridge. */
export function navigationWriter(
  bridge: () => YlfBridge | null,
  acknowledge: (installed: Screen | null) => void,
) {
  let revision = 0
  let installed: Screen | null = null
  let pending = Promise.resolve()

  return (screen: Screen | null) => {
    const request = ++revision
    pending = pending.then(async () => {
      if (request !== revision)
        return
      const host = bridge()
      const previous = installed
      let navigation = screen?.navigation
      const set = async (value: HomeNavigation | null) => {
        try { return await host?.setAppNavigation?.(value) === true }
        catch { return false }
      }
      const present = async (value: AppPanel | null) => {
        try { return await host?.setAppPanel?.(value) === true }
        catch { return false }
      }
      let accepted = navigation && (navigation === previous?.navigation || await set(navigation))
      if (!accepted && navigation?.bars && request === revision) {
        // An unsupported accessory should not take down a working system tab bar.
        const { bars: _, ...base } = navigation
        navigation = base
        accepted = await set(base)
      }
      // A rejected write leaves the previous UI in place. Clearing navigation also removes its panel.
      if (!screen || !navigation || !accepted) {
        if (previous)
          await set(null)
        installed = null
      }
      else if (request !== revision) {
        // The next write owns the panel. Remember what may still need to be removed.
        installed = { navigation, panel: previous?.panel ?? null }
      }
      else {
        const panel = screen.panel
        const shown = panel && await present(panel)
        if (!shown && previous?.panel?.id === navigation.selectedTab)
          await present(null)
        installed = { navigation, panel: shown ? panel : null }
      }
      if (request === revision)
        acknowledge(installed)
    })
    return pending
  }
}

/** Per-document JSAPI integration. Web controls stay visible until a positive acknowledgement. */
export function useHomeNavigation(options: {
  surface: Ref<HTMLElement | null>
  navigation: (frames: Frames) => HomeNavigation | null
  panel: () => PanelDeclaration | null
  selectTab: (id: MobilePanel | 'home') => void
  selectMenu: (id: HomeMenuAction) => void
  selectBar: (kind: NavigationBar['kind'], id: string) => void
}) {
  const { getBridge, host, refreshEnv } = useYunleHost()
  const dialogOpen = shallowRef(false)
  useMutationObserver(options.surface, () => {
    dialogOpen.value = Boolean(options.surface.value?.querySelector('dialog[open]'))
  }, { attributes: true, attributeFilter: ['open'], subtree: true })
  const installed = shallowRef<Screen | null>(null)
  const capabilities = shallowRef({
    navigation: false,
    panel: false,
    bars: false,
    barKinds: { header: false, segments: false, tools: false },
  })
  const eligible = computed(() => host.value.platform === 'ios' && host.value.trusted && host.value.titleBarVisible)
  const native = computed(() => installed.value !== null)
  const frames = useBarFrames(options.surface, computed(() => native.value && capabilities.value.bars))
  const navigation = computed(() => {
    if (!eligible.value || !capabilities.value.navigation || dialogOpen.value)
      return null
    const raw = options.navigation(frames.value)
    if (!raw)
      return null
    if (!raw.bars?.length)
      return raw
    const allowedBars = raw.bars.filter(bar => capabilities.value.barKinds[bar.kind])
    if (allowedBars.length === raw.bars.length)
      return raw
    const { bars: _, ...base } = raw
    return allowedBars.length ? { ...base, bars: allowedBars } : base
  })
  const panel = computed(() => navigation.value && capabilities.value.panel ? options.panel() : null)
  const screen = computed(() => navigation.value ? { navigation: navigation.value, panel: panel.value?.payload ?? null } : null)
  const nativePanel = computed(() => Boolean(panel.value && installed.value?.panel?.id === panel.value.payload.id))
  const panelHeight = computed(() => installed.value?.panel?.preferredHeight)
  const nativeHeader = computed(() => installed.value?.navigation.bars?.some(bar => bar.kind === 'header'))
  const nativeSegments = computed(() => installed.value?.navigation.bars?.some(bar => bar.kind === 'segments'))
  const nativeTools = computed(() => installed.value?.navigation.bars?.some(bar => bar.kind === 'tools'))
  let revision = 0
  const send = navigationWriter(getBridge, value => installed.value = value)

  async function probe() {
    const request = ++revision
    const bridge = getBridge()
    capabilities.value = {
      navigation: false,
      panel: false,
      bars: false,
      barKinds: { header: false, segments: false, tools: false },
    }
    if (!eligible.value || !bridge?.setAppNavigation || !bridge.canIUse)
      return
    const [nav, sheet] = await Promise.all([
      bridge.canIUse('setAppNavigation').catch(() => false),
      bridge.setAppPanel ? bridge.canIUse('setAppPanel').catch(() => false) : false,
    ])
    if (request === revision) {
      const resolved = resolveHomeHostCapabilities({
        envCapabilities: host.value.capabilities,
        version: bridge.version,
        canNavigation: nav === true,
        canPanel: sheet === true,
      })
      capabilities.value = {
        navigation: resolved.navigation,
        panel: resolved.panel,
        bars: resolved.bars,
        barKinds: resolved.barKinds,
      }
    }
  }

  function receive(event: Event) {
    if (!native.value || !navigation.value || !(event instanceof CustomEvent) || document.querySelector('dialog[open]'))
      return
    if (event.type === 'ylf:panel') {
      if (panel.value && installed.value?.panel === panel.value.payload)
        panel.value?.receive(event.detail)
      return
    }
    if (!installed.value || !navigationAction(installed.value.navigation, event.detail))
      return
    const action = navigationAction(navigation.value, event.detail)
    if (action?.kind === 'tab')
      options.selectTab(action.id)
    else if (action?.kind === 'menu')
      options.selectMenu(action.id)
    else if (action)
      options.selectBar(action.kind, action.id)
  }

  async function restore(event: PageTransitionEvent) {
    if (event.persisted) {
      await refreshEnv()
      await probe()
    }
  }

  watch(eligible, probe)
  watch(screen, send)
  onMounted(() => {
    window.addEventListener('ylf:navigation', receive)
    window.addEventListener('ylf:panel', receive)
    window.addEventListener('pageshow', restore)
    void probe()
  })
  onBeforeUnmount(() => {
    revision++
    window.removeEventListener('ylf:navigation', receive)
    window.removeEventListener('ylf:panel', receive)
    window.removeEventListener('pageshow', restore)
    void send(null)
  })
  return { native, nativeHeader, nativeSegments, nativeTools, nativePanel, panelHeight, clear: () => send(null) }
}
