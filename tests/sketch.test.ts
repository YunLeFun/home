import { describe, expect, it } from 'vitest'
import { clearCustomFloorplans, exportCustomFloorplans, registerCustomFloorplan } from '~/utils/floorplan-registry'
import { changeRoom, describeSketch, doorAt, fromPlan, newPiece, place, sizeOf, toPlan } from '~/utils/sketch'
import { doorTitle, positionDoor, removeOpening, reviewChanges, slidingPanel } from '~/utils/sketch-review'
import type { Sketch } from '~/utils/sketch'

function example(): Sketch {
  const room = { id: 'main', name: '卧室', x: -220, y: 20, width: 220, height: 400 }
  const bath = { id: 'bath', name: '浴室', x: 0, y: 20, width: 160, height: 250, tiled: true }
  const rooms = [room, bath]
  const bed = newPiece('b', 'bed', room, { x: -110, y: 120 })
  bed.rotation = 270
  return {
    id: 'two-rooms', name: '试画', description: '进门有窗', rooms,
    doors: [doorAt(rooms, { x: 3, y: 120 })!, doorAt(rooms, { x: -100, y: 420 })!],
    furniture: [bed, newPiece('win', 'window', room, { x: -110, y: 25 })],
  }
}

describe('floorplan drawings', () => {
  it('fits negative drawing coordinates, keeps shared openings and restores world-space furniture after save', () => {
    const p = toPlan(example())
    expect(p.width).toBe(380)
    expect(p.height).toBe(400)
    expect(p.furniture?.[0]).toMatchObject({ planX: 110, planY: 100, rotation: 270 })
    expect(p.walls?.flatMap(w => w.openings ?? [])).toHaveLength(2)
    const result = registerCustomFloorplan(p, false)
    expect(result.ok).toBe(true)
    if (!result.ok)
      return
    expect(result.defaultPlacements.every(d => d.roomId === null)).toBe(true)
    const restored = fromPlan(exportCustomFloorplans()[0]!)
    clearCustomFloorplans()
    expect(toPlan(restored).walls).toEqual(p.walls)
    expect(restored.furniture[0]).toMatchObject({ planX: 110, planY: 100, rotation: 270 })
    expect(describeSketch(restored)).toContain('朝左')
    expect(describeSketch(restored)).toContain('进门有窗')
  })

  it('rotates the footprint and clamps to the room without reversing width and depth', () => {
    const s = example()
    const f = s.furniture[0]!
    expect(sizeOf(f)).toEqual({ w: 200, d: 150 })
    place(f, s.rooms[0]!, -500, 800)
    expect(f).toMatchObject({ planX: -120, planY: 345 })
    expect(doorAt(s.rooms, { x: -120, y: 240 })).toBeUndefined()
  })

  it('moves the room, its furniture and door together', () => {
    const s = example()
    const room = s.rooms[0]!
    changeRoom(s, room, { ...room, x: -300, y: -20 })
    expect(s.furniture[0]).toMatchObject({ planX: -190, planY: 80 })
    expect(s.doors[1]).toMatchObject({ x: -180, y: 380 })
  })

  it('keeps a nudge or width edit on one wall and rejects a colliding drop', () => {
    const s = example()
    const door = s.doors[0]!
    expect(doorTitle(s, door)).toBe('卧室 ↔ 浴室')
    expect(positionDoor(s, 0, { x: 0, y: 62 }, {})).toBe('')
    expect(s.doors[0]).toMatchObject({ x: 0, y: 63, width: 86, vertical: true })
    const before = structuredClone(s)
    expect(positionDoor(s, 0, door, { width: 260 })).toContain('不够长')
    expect(positionDoor(s, 0, s.doors[1]!)).toContain('已有门')
    expect(positionDoor(s, 0, { x: -110, y: 130 })).toContain('墙')
    expect(s).toEqual(before)
  })

  it('moves, turns, resizes and removes a sliding panel with its opening', () => {
    const s = example()
    const panel = newPiece('slide', 'sliding-door', s.rooms[0]!, s.doors[0]!)
    s.furniture.push(panel)
    expect(slidingPanel(s, s.doors[0]!)).toBe(panel)
    expect(positionDoor(s, 0, { x: 80, y: 20 })).toBe('')
    expect(positionDoor(s, 0, s.doors[0]!, { width: 120 })).toBe('')
    expect(panel).toMatchObject({ roomId: 'bath', rotation: 0, planX: 80, w: 1.26 })
    const restored = fromPlan(toPlan(s))
    const index = restored.doors.findIndex(d => d.width === 120)
    expect(slidingPanel(restored, restored.doors[index]!)?.id).toBe('slide')
    removeOpening(restored, index)
    expect(restored.doors).toHaveLength(1)
    expect(restored.furniture.some(f => f.id === 'slide')).toBe(false)
  })

  it('copies only the net changes and distinguishes deletion from renumbering', () => {
    const s = fromPlan(toPlan(example()))
    const before = structuredClone(s)
    const i = s.doors.findIndex(d => d.vertical)
    const old = s.doors[i]!
    positionDoor(s, i, { ...old, y: old.y + 30 })
    positionDoor(s, i, { ...old, y: old.y + 10 })
    expect(reviewChanges(before, s)).toEqual(['门' + (i + 1) + ' 卧室 ↔ 浴室 下10'])
    positionDoor(s, i, old)
    expect(reviewChanges(before, s)).toEqual([])
    removeOpening(s, 0)
    expect(reviewChanges(before, s)).toEqual([expect.stringContaining('删除原门1')])
  })

  it('does not silently drop a crossing door or save overlapping rooms', () => {
    const s = example()
    s.doors[0]!.y = 25
    expect(() => toPlan(s)).toThrow(/门洞/)
    s.rooms[1]!.x--
    expect(() => toPlan(s)).toThrow(/重叠/)
  })
})
