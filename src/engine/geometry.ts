import type { Anchor, Group } from '../model/project'

export type Point = { x: number; y: number }
export type Size = { width: number; height: number }
export type Rect = Point & Size
export type Viewport = { framebuffer: Size; guiScale: number }

export const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))
export const integerOffset = (value: number) => clamp(Math.round(value), -8192, 8192)

export function guiSize({ framebuffer, guiScale }: Viewport): Size {
  return { width: Math.ceil(framebuffer.width / guiScale), height: Math.ceil(framebuffer.height / guiScale) }
}

export function guiAnchor(anchor: Anchor, size: Size): Point {
  return { x: size.width * anchor[0] / 100, y: size.height * anchor[1] / 100 }
}

export function reanchor(point: Point, before: Anchor, after: Anchor, size: Size): Point {
  const old = guiAnchor(before, size)
  const next = guiAnchor(after, size)
  return { x: integerOffset(point.x + old.x - next.x), y: integerOffset(point.y + old.y - next.y) }
}

export function editorToGui(point: Point, canvas: Rect, gui: Size): Point {
  return { x: (point.x - canvas.x) * gui.width / canvas.width, y: (point.y - canvas.y) * gui.height / canvas.height }
}

export function guiToFramebuffer(point: Point, viewport: Viewport): Point {
  const gui = guiSize(viewport)
  return {
    x: point.x * viewport.framebuffer.width / gui.width,
    y: point.y * viewport.framebuffer.height / gui.height,
  }
}

export function imageDimensions(size: Size, scale: number) {
  const height = Math.round(size.height * scale)
  const effectiveScale = height / size.height
  return { width: Math.round(size.width * effectiveScale), height, effectiveScale }
}

export function listenerFrame(ratio: number, stages: number) {
  return Number.isNaN(ratio) ? 0 : clamp(Math.round(ratio * stages), 0, stages)
}

export function fillWidth(ratio: number, stages: number, width: number) {
  const frame = listenerFrame(ratio, stages)
  return frame === 0 ? 0 : Math.max(1, Math.floor(frame / stages * width))
}

export function textStart(x: number, width: number, align: 'left' | 'center' | 'right') {
  return x - (align === 'center' ? Math.trunc(width / 2) : align === 'right' ? width : 0)
}

export function offsetStart(width: number, offset: Group['offset']) {
  return textStart(0, width, offset)
}

export function rowLayout(widths: number[], group: Pick<Group, 'gap' | 'padding' | 'minWidth' | 'maxWidth' | 'justify'>) {
  const active = widths.filter(width => width > 0).length
  const content = widths.reduce((sum, width) => sum + width, 0) + group.gap * Math.max(0, active - 1)
  const width = clamp(content + 2 * group.padding, group.minWidth, group.maxWidth)
  const free = Math.max(0, width - 2 * group.padding - content)
  let cursor = group.padding + (group.justify === 'center' ? Math.trunc(free / 2) : group.justify === 'end' ? free : 0)
  let placed = 0
  return { width, offsets: widths.map(item => {
    if (item === 0) return cursor
    if (placed > 0) {
      cursor += group.gap
      if (group.justify === 'space-between') cursor += Math.trunc(free * placed / (active - 1))
        - Math.trunc(free * (placed - 1) / (active - 1))
    }
    placed += 1
    const start = cursor
    cursor += item
    return start
  }) }
}

export function alphaBounds(data: Uint8ClampedArray, width: number, height: number): Rect | null {
  let left = width
  let top = height
  let right = -1
  let bottom = -1
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (data[(y * width + x) * 4 + 3] === 0) continue
      left = Math.min(left, x)
      right = Math.max(right, x)
      top = Math.min(top, y)
      bottom = Math.max(bottom, y)
    }
  }
  return right < 0 ? null : { x: left, y: top, width: right - left + 1, height: bottom - top + 1 }
}

export function contains(rect: Rect, point: Point, pad = 0) {
  return point.x >= rect.x - pad && point.x <= rect.x + rect.width + pad
    && point.y >= rect.y - pad && point.y <= rect.y + rect.height + pad
}

export function intersects(a: Rect, b: Rect) {
  return a.x <= b.x + b.width && b.x <= a.x + a.width
    && a.y <= b.y + b.height && b.y <= a.y + a.height
}

export function fromPoints(a: Point, b: Point): Rect {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y),
    width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) }
}

export function union(rects: Rect[]): Rect {
  const x = Math.min(...rects.map(rect => rect.x))
  const y = Math.min(...rects.map(rect => rect.y))
  return { x, y, width: Math.max(...rects.map(rect => rect.x + rect.width)) - x,
    height: Math.max(...rects.map(rect => rect.y + rect.height)) - y }
}

export function snapRect(rect: Rect, others: Rect[], size: Size, step: number, tolerance: number, smart: boolean) {
  const guides: { axis: 'x' | 'y'; value: number }[] = []
  function snapAxis(axis: 'x' | 'y', dimension: 'width' | 'height') {
    const points = [rect[axis], rect[axis] + rect[dimension] / 2, rect[axis] + rect[dimension]]
    const targets = smart ? [0, size[dimension] / 2, size[dimension], ...others.flatMap(other =>
      [other[axis], other[axis] + other[dimension] / 2, other[axis] + other[dimension]])] : []
    let closest = tolerance + Number.EPSILON
    let delta = 0
    let guide = 0
    for (const point of points) {
      const candidates = step > 0 ? [...targets, Math.round(point / step) * step] : targets
      for (const target of candidates) {
        if (Math.abs(target - point) < closest) {
          closest = Math.abs(target - point)
          delta = target - point
          guide = target
        }
      }
    }
    if (closest <= tolerance) guides.push({ axis, value: guide })
    return delta
  }
  return { x: snapAxis('x', 'width'), y: snapAxis('y', 'height'), guides }
}
