import type { HomePoint } from '~/types'
import type { Door, Piece, Sketch } from './sketch'
import { FURNITURE_KINDS } from '~/constants/furniture'
import { doorAt, place } from './sketch'

function neighbours(s: Sketch, d: Door) {
  return s.rooms.filter(r => d.vertical
    ? (d.x === r.x || d.x === r.x + r.width) && d.y >= r.y && d.y <= r.y + r.height
    : (d.y === r.y || d.y === r.y + r.height) && d.x >= r.x && d.x <= r.x + r.width)
}

export function doorTitle(s: Sketch, d: Door) {
  const names = neighbours(s, d).map(r => r.name)
  return names.length > 1 ? names.join(' ↔ ') : (names[0] ?? '') + '外门'
}

export function slidingPanel(s: Sketch, d: Door) {
  return s.furniture.find(f => f.kind === 'sliding-door' && !!((f.rotation ?? 0) % 180) === d.vertical
    && Math.abs(f.planX - d.x) < 16 && Math.abs(f.planY - d.y) < 16)
}

export function overlapsDoor(s: Sketch, d: Door, except = -1) {
  return s.doors.some((other, i) => i !== except && d.vertical === other.vertical && (d.vertical
    ? d.x === other.x && Math.abs(d.y - other.y) < (d.width + other.width) / 2
    : d.y === other.y && Math.abs(d.x - other.x) < (d.width + other.width) / 2))
}

/** Called against the original drag snapshot. A rejected drop never changes the plan. */
export function positionDoor(s: Sketch, index: number, point: HomePoint, edit?: { width?: number }) {
  const old = s.doors[index]
  if (!old)
    return '请选择门'
  const next = doorAt(s.rooms, point, edit?.width ?? old.width, edit ? old : undefined)
  if (!next)
    return edit ? '这段墙不够长，请减小门宽' : '请拖到足够长的墙上'
  if (overlapsDoor(s, next, index))
    return '这里已有门，请错开位置'
  const panel = slidingPanel(s, old)
  if (panel) {
    const adjacent = neighbours(s, next)
    const room = adjacent.find(r => r.id === panel.roomId) ?? adjacent[0]!
    panel.rotation = next.vertical ? (next.x === room.x ? 90 : 270) : (next.y === room.y ? 0 : 180)
    panel.w = Math.min(next.vertical ? room.height : room.width, next.width + 6) / 100
    place(panel, room, next.x, next.y)
  }
  s.doors[index] = { ...next, key: old.key }
  return ''
}

export function removeOpening(s: Sketch, index: number) {
  const panel = slidingPanel(s, s.doors[index]!)
  if (panel)
    s.furniture = s.furniture.filter(f => f !== panel)
  s.doors.splice(index, 1)
}

function motion(x: number, y: number) {
  const dx = Math.round(x)
  const dy = Math.round(y)
  return [dx && ((dx > 0 ? '右' : '左') + Math.abs(dx)), dy && ((dy > 0 ? '下' : '上') + Math.abs(dy))].filter(Boolean).join(' ')
}

const xy = (x: number, y: number) => '(' + Math.round(x) + ',' + Math.round(y) + ')'
const size = (f: Piece) => Math.round(f.w * 100) + '×' + Math.round(f.d * 100)

/** Summarise final changes, ignoring intermediate drag steps and changes undone. */
export function reviewChanges(before: Sketch, after: Sketch) {
  const changes: string[] = []
  if (before.name !== after.name)
    changes.push('改名为「' + after.name + '」')
  if (before.description !== after.description)
    changes.push('备注 ' + (after.description || '已清空'))
  for (const r of after.rooms) {
    const old = before.rooms.find(a => a.id === r.id)
    if (!old) {
      changes.push('新增' + r.name + xy(r.x, r.y) + ' ' + r.width + '×' + r.height)
      continue
    }
    const parts = [
      old.name !== r.name && '改名为' + r.name,
      motion(r.x - old.x, r.y - old.y),
      (r.width !== old.width || r.height !== old.height) && r.width + '×' + r.height,
      !!old.tiled !== !!r.tiled && (r.tiled ? '换地砖' : '换木地板'),
    ].filter(Boolean)
    if (parts.length)
      changes.push(old.name + ' ' + parts.join(' '))
  }
  for (const r of before.rooms) {
    if (!after.rooms.some(a => a.id === r.id))
      changes.push('删除' + r.name)
  }
  for (const [i, d] of after.doors.entries()) {
    const old = before.doors.find(a => a.key === d.key)
    const name = '门' + (i + 1) + ' ' + doorTitle(after, d)
    if (!old) {
      changes.push('新增' + name + xy(d.x, d.y) + ' 宽' + d.width)
      continue
    }
    const parts = [motion(d.x - old.x, d.y - old.y), old.width !== d.width && '宽' + d.width, old.vertical !== d.vertical && '换到' + (d.vertical ? '竖墙' : '横墙')].filter(Boolean)
    if (parts.length)
      changes.push(name + ' ' + parts.join(' '))
  }
  for (const [i, d] of before.doors.entries()) {
    if (!after.doors.some(a => a.key === d.key))
      changes.push('删除原门' + (i + 1) + ' ' + doorTitle(before, d))
  }
  for (const [i, f] of after.furniture.entries()) {
    if (f.kind === 'sliding-door' && after.doors.some(d => slidingPanel(after, d) === f))
      continue
    const old = before.furniture.find(a => a.id === f.id)
    const room = after.rooms.find(r => r.id === f.roomId)!
    const name = room.name + ' ' + FURNITURE_KINDS[f.kind].name + (i + 1)
    if (!old) {
      changes.push('新增' + name + xy(f.planX, f.planY) + ' ' + size(f) + ' ' + (f.rotation ?? 0) + '°')
      continue
    }
    const orig = before.rooms.find(r => r.id === old.roomId)!
    const parts = [
      old.roomId !== f.roomId ? '从' + orig.name + '移至' + xy(f.planX, f.planY) : motion(f.planX - old.planX + orig.x - room.x, f.planY - old.planY + orig.y - room.y),
      (old.rotation ?? 0) !== (f.rotation ?? 0) && '转至' + f.rotation + '°',
      size(old) !== size(f) && size(f),
    ].filter(Boolean)
    if (parts.length)
      changes.push(name + ' ' + parts.join(' '))
  }
  for (const [i, f] of before.furniture.entries()) {
    if (!after.furniture.some(a => a.id === f.id) && after.rooms.some(r => r.id === f.roomId) && !before.doors.some(d => slidingPanel(before, d) === f))
      changes.push('删除' + FURNITURE_KINDS[f.kind].name + (i + 1))
  }
  return changes
}
