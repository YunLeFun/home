import { computed, onMounted, watch } from 'vue'

export type HomeThemeId = 'default' | 'christmas'

export const HOME_THEME_STORAGE_KEY = 'yun-home:theme:v1'

/**
 * Whether a date falls within the default Christmas season window (Dec 20–28).
 */
export function isChristmasSeason(date = new Date()): boolean {
  const month = date.getMonth()
  const day = date.getDate()
  return month === 11 && day >= 20 && day <= 28
}

/**
 * Resolve the initial home theme from stored preference or current date.
 */
export function resolveInitialHomeTheme(stored: string | null, now = new Date()): HomeThemeId {
  if (stored === 'christmas' || stored === 'default')
    return stored
  return isChristmasSeason(now) ? 'christmas' : 'default'
}

function applyThemeAttribute(theme: HomeThemeId) {
  if (typeof document === 'undefined')
    return
  if (theme === 'christmas')
    document.documentElement.dataset.homeTheme = 'christmas'
  else
    delete document.documentElement.dataset.homeTheme
}

/**
 * SSR-safe home theme controller (`default` ↔ `christmas`).
 * Starts in `default` during SSR and hydrates from localStorage or the local
 * Christmas season window after mount.
 */
export function useHomeTheme() {
  const theme = useState<HomeThemeId>('home-theme', () => 'default')
  const hydrated = useState<boolean>('home-theme-hydrated', () => false)
  const isChristmas = computed(() => theme.value === 'christmas')

  function setTheme(next: HomeThemeId) {
    theme.value = next
    applyThemeAttribute(next)
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(HOME_THEME_STORAGE_KEY, next)
      }
      catch {
        /* Storage may be unavailable in private browsing. */
      }
    }
  }

  function toggleChristmas() {
    setTheme(theme.value === 'christmas' ? 'default' : 'christmas')
  }

  onMounted(() => {
    if (!hydrated.value) {
      let stored: string | null
      try {
        stored = localStorage.getItem(HOME_THEME_STORAGE_KEY)
      }
      catch {
        stored = null
      }
      theme.value = resolveInitialHomeTheme(stored)
      hydrated.value = true
    }
    applyThemeAttribute(theme.value)
  })

  watch(theme, applyThemeAttribute)

  return { theme, isChristmas, setTheme, toggleChristmas }
}
