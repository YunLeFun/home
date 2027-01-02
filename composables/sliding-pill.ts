import { computed, onMounted, shallowRef } from 'vue'
import type { Ref } from 'vue'
import { MOBILE_HOME_QUERY } from '~/constants/home'

/** A shared moving highlight. Leave an overflowing room strip to native scrolling. */
export function useSlidingPill(navRef: Readonly<Ref<HTMLElement | null>>) {
  const selected = shallowRef<{ left: number, width: number }>()
  const drag = shallowRef<{ left: number, width: number }>()
  const fits = shallowRef(false)
  let press: { id: number, x: number, y: number, bounds: DOMRect, buttons: HTMLButtonElement[] } | undefined
  let suppressClick = false

  function measure() {
    const nav = navRef.value
    const button = nav?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]')
    fits.value = !!nav && nav.scrollWidth <= nav.clientWidth
    if (!nav || !button || !button.offsetWidth) {
      selected.value = undefined
      return
    }
    selected.value = { left: button.offsetLeft, width: button.offsetWidth }
    if (button.offsetLeft < nav.scrollLeft)
      nav.scrollLeft = button.offsetLeft
    else if (button.offsetLeft + button.offsetWidth > nav.scrollLeft + nav.clientWidth)
      nav.scrollLeft = button.offsetLeft + button.offsetWidth - nav.clientWidth
  }

  function cancel() {
    press = undefined
    drag.value = undefined
  }

  function down(event: PointerEvent) {
    const nav = navRef.value
    suppressClick = false
    if (!nav || !fits.value || event.button !== 0 || !event.isPrimary || !window.matchMedia(MOBILE_HOME_QUERY).matches)
      return
    press = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      bounds: nav.getBoundingClientRect(),
      buttons: [...nav.querySelectorAll<HTMLButtonElement>('button')].filter(button => button.offsetWidth > 0),
    }
  }

  function move(event: PointerEvent) {
    const nav = navRef.value
    if (!nav || !press || event.pointerId !== press.id)
      return
    const { x, y, bounds, buttons } = press
    const dx = event.clientX - x
    if (!drag.value) {
      if (Math.abs(dx) < 6 || Math.abs(event.clientY - y) > Math.abs(dx))
        return
      nav.setPointerCapture(event.pointerId)
      suppressClick = true
    }
    const position = event.clientX - bounds.left - nav.clientLeft
    const first = buttons[0]
    const last = buttons.at(-1)
    if (!first || !last)
      return
    const target = buttons.find(button => position < button.offsetLeft + button.offsetWidth) ?? last
    const width = target.offsetWidth
    const left = Math.min(last.offsetLeft + last.offsetWidth - width, Math.max(first.offsetLeft, position - width / 2))
    drag.value = { left, width }
    return target
  }

  function up(event: PointerEvent) {
    if (!press || event.pointerId !== press.id)
      return
    const { top, bottom } = press.bounds
    const target = drag.value && move(event)
    cancel()
    if (event.clientY < top - 30 || event.clientY > bottom + 30)
      return
    // Commit only on release. A drag back to the current tab must not toggle it off.
    if (target && target.getAttribute('aria-pressed') !== 'true')
      target.click()
  }

  function onClick(event: MouseEvent) {
    if (suppressClick && event.detail) {
      event.stopPropagation()
      event.preventDefault()
      suppressClick = false
    }
  }

  const style = computed(() => {
    const pill = drag.value ?? selected.value
    // Individual translate applies before scale, so a stretched lens stays under the finger.
    return pill && { translate: `${pill.left}px 0`, width: `${pill.width}px` }
  })

  onMounted(measure)
  useResizeObserver(navRef, measure)
  useEventListener(navRef, 'pointerdown', down)
  useEventListener(navRef, 'pointermove', move)
  useEventListener(navRef, 'pointerup', up)
  useEventListener(navRef, 'pointercancel', cancel)
  useEventListener(navRef, 'lostpointercapture', (event) => {
    if (event.target === navRef.value && event.pointerId === press?.id)
      cancel()
  })
  useEventListener(navRef, 'click', onClick, { capture: true })
  return { measure, style, fits, dragging: computed(() => !!drag.value) }
}
