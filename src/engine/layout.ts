import type { Anchor, Element, Group, Hud } from '../model/project'
import { guiAnchor, offsetStart, rowLayout } from './geometry'
import type { Point, Rect, Size, Viewport } from './geometry'

export type LayoutBucket = { anchor: Anchor; group?: Group; elements: Element[] }

export function partition(hud: Hud): LayoutBucket[] {
  const groups = new Map(hud.groups.map(group => [group.id, group]))
  const buckets = new Map<string, LayoutBucket>()
  for (const element of hud.elements) {
    if (!element.visible) continue
    const group = element.group ? groups.get(element.group) : undefined
    const anchor = element.anchor ?? group?.anchor ?? hud.anchor
    const key = `${group?.id ?? ''}:${anchor.join(',')}`
    let bucket = buckets.get(key)
    if (!bucket) {
      bucket = { anchor, group, elements: [] }
      buckets.set(key, bucket)
    }
    bucket.elements.push(element)
  }
  return [...buckets.values()]
}

export function elementAnchor(hud: Hud, element: Element): Anchor {
  return element.anchor ?? hud.groups.find(group => group.id === element.group)?.anchor ?? hud.anchor
}

export function layerOf(hud: Hud, element: Element) {
  return element.depth + 4 * hud.elements.findIndex(item => item.id === element.id)
}

export function groupTranslation(group: Group | undefined, tick: number): Point {
  const animation = group?.animation
  if (!animation) return { x: 0, y: 0 }
  const frame = tick % animation.duration
  return { x: Math.round(frame * animation.xPerTick), y: Math.round(frame * animation.yPerTick) }
}

export function placeBucket(
  bucket: LayoutBucket, metrics: Size[], gui: Size, tick: number, effectiveWidths = metrics.map(metric => metric.width),
): Point[] {
  const { group } = bucket
  const anchor = guiAnchor(bucket.anchor, gui)
  const translate = groupTranslation(group, tick)
  const points = bucket.elements.map(element => ({
    x: anchor.x + element.x + translate.x, y: anchor.y + element.y + translate.y,
  }))
  if (!group) return points
  if (group.mode === 'row') {
    const row = rowLayout(effectiveWidths, group)
    return points.map((point, index) => ({ x: point.x + row.offsets[index] + offsetStart(row.width, group.offset),
      y: point.y + group.padding }))
  }
  // HudParser seeds non-row container width with the maximum image component width.
  const max = Math.max(0, ...metrics.map((metric, i) => bucket.elements[i].type === 'text' ? 0 : metric.width))
  let y = group.padding
  return points.map((point, i) => {
    const difference = max - effectiveWidths[i]
    const align = group.align === 'left' ? 0 : group.align === 'right' ? difference : Math.trunc(difference / 2)
    const offset = offsetStart(max, group.offset)
    if (group.mode === 'absolute') return { x: point.x + offset + align, y: point.y }
    const position = { x: point.x + group.padding + offset + align, y: point.y + y }
    if (group.mode === 'column') y += columnCellHeight(bucket.elements[i]) + group.gap
    return position
  })
}

export function renderTransform(element: Element, gui: Size, viewport: Viewport) {
  const { x, y, static: fixed } = element.transform
  return fixed ? { x: x * gui.width / viewport.framebuffer.width, y: y * gui.height / viewport.framebuffer.height } : { x, y }
}

export function aroundPivot(rect: Rect, pivot: Point, scale: Point): Rect {
  return {
    x: pivot.x + (rect.x - pivot.x) * scale.x,
    y: pivot.y + (rect.y - pivot.y) * scale.y,
    width: rect.width * scale.x,
    height: rect.height * scale.y,
  }
}

export function columnCellHeight(element: Element) {
  if (element.type === 'text') return Math.round(8 * element.scale)
  return element.type === 'image' ? Math.round(element.h * element.imageScale) : element.h
}
