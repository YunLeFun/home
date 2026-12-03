import { onScopeDispose, readonly, shallowRef } from 'vue'

/** Transient floating notice banner state with automatic timer cleanup. */
export function useNotice(defaultDurationMs = 2400) {
  const notice = shallowRef<string | null>(null)
  let timer: ReturnType<typeof setTimeout> | undefined

  function clearNotice() {
    if (timer) {
      clearTimeout(timer)
      timer = undefined
    }
    notice.value = null
  }

  function showNotice(message: string, durationMs = defaultDurationMs) {
    notice.value = message
    if (timer)
      clearTimeout(timer)
    timer = setTimeout(() => {
      notice.value = null
      timer = undefined
    }, durationMs)
  }

  onScopeDispose(() => {
    if (timer)
      clearTimeout(timer)
  })

  return {
    notice: readonly(notice),
    showNotice,
    clearNotice,
  }
}
