import type { Element, Hud } from '../model/project'
import type { AssetCache, Raster } from './assets'
import { fillWidth, guiAnchor, guiSize, imageDimensions, textStart } from './geometry'
import type { Point, Rect, Size, Viewport } from './geometry'
import { aroundPivot, groupTranslation, layerOf, partition, placeBucket, renderTransform } from './layout'
import { barValues, labelSize, matchesCondition, simulatePattern } from './simulation'
import type { Simulation } from './simulation'
import { paintText, textMetrics } from './text'

type Appearance = {
  metric: Size
  trimmedTop?: number
  box: (position: Point) => Rect
  draw: (context: CanvasRenderingContext2D, position: Point) => void
}
export type SceneItem = { element: Element; box: Rect; layer: number; draw: (context: CanvasRenderingContext2D) => void }
type PreviewTools = {
  selection: string[]; background: 'world' | 'dark' | 'light';
  grid: number; clean: boolean; vanilla: boolean; guides: { axis: 'x' | 'y'; value: number }[]; marquee: Rect | null
}

function rasterDraw(context: CanvasRenderingContext2D, raster: Raster, source: Rect, target: Rect) {
  context.drawImage(raster.canvas, source.x, source.y, source.width, source.height,
    target.x, target.y, target.width, target.height)
}

function appearance(element: Element, cache: AssetCache, simulation: Simulation, tick: number): Appearance {
  if (element.type === 'text') {
    const sample = element.sample || simulatePattern(element.pattern, simulation)
    const metric = textMetrics(sample, element.scale)
    return {
      metric,
      box: ({ x, y }) => ({ x: textStart(x, metric.width, element.align), y: y + metric.baseline, width: metric.width, height: metric.height }),
      draw: (context, { x, y }) => paintText(context, sample, x, y, element.scale, element.align, element.color),
    }
  }
  if (element.type === 'image') {
    const frame = Math.floor(tick / element.frameTicks) % element.frames
    const raster = cache.image(element, frame)
    const trim = raster?.trim
    const sequence = element.frames > 1
    const source = trim && sequence ? { ...trim, y: 0, height: element.h } : trim
    const dimensions = source ? imageDimensions(source, element.imageScale)
      : imageDimensions({ width: element.w, height: element.h }, element.imageScale)
    return {
      metric: dimensions, trimmedTop: source?.y,
      box: ({ x, y }) => ({ x: x + Math.round((source?.x ?? 0) * dimensions.effectiveScale),
        y: y + (source?.y ?? 0), width: dimensions.width, height: dimensions.height }),
      draw(context, { x, y }) {
        if (!raster || !source) {
          context.strokeStyle = '#e4a9a9'
          context.strokeRect(x + .5, y + .5, dimensions.width - 1, dimensions.height - 1)
          return
        }
        rasterDraw(context, raster, source, {
          x: x + Math.round(source.x * dimensions.effectiveScale), y: y + source.y,
          width: dimensions.width, height: dimensions.height,
        })
      },
    }
  }
  return {
    metric: { width: element.w, height: element.h },
    box: position => ({ ...position, width: element.w, height: element.h }),
    draw(context, { x, y }) {
      const empty = cache.bar(element, false)
      const fill = cache.bar(element, true)
      context.drawImage(empty.canvas, x, y)
      const [value, maximum] = barValues(element, simulation)
      if (fill.trim && maximum > 0) {
        const width = fillWidth(value / maximum, Math.min(element.steps, element.w - 2), fill.trim.width)
        const start = fill.trim.x + (element.direction === 'right' ? fill.trim.width - width : 0)
        if (width > 0) rasterDraw(context, fill, { ...fill.trim, x: start, width }, {
          ...fill.trim, x: x + 1 + start, y: y + 1 + fill.trim.y, width,
        })
      }
      if (element.text) {
        const height = labelSize(element.h)
        paintText(context, `${value} // ${maximum}`, x + Math.round(element.w / 2),
          y + Math.floor((element.h - height) / 2), height / 8, 'center', element.textColor)
      }
    },
  }
}

export function assembleScene(hud: Hud, viewport: Viewport, cache: AssetCache, simulation: Simulation, tick: number): SceneItem[] {
  const gui = guiSize(viewport)
  return partition(hud).flatMap(bucket => {
    const appearances = bucket.elements.map(element => appearance(element, cache, simulation, tick))
    const active = bucket.elements.map(element => matchesCondition(element.condition, simulation))
    const points = placeBucket(bucket, appearances.map(shape => shape.metric), gui, tick,
      appearances.map((shape, i) => active[i] ? shape.metric.width : 0))
    const origin = guiAnchor(bucket.anchor, gui)
    const animation = groupTranslation(bucket.group, tick)
    return bucket.elements.flatMap((element, i) => {
      if (!active[i]) return []
      const shape = appearances[i]
      const position = points[i]
      // Shader scale is applied to the local draw position before adding the GUI anchor.
      // Row advancement is in draw space while row padding and column cell offsets are compiled locations.
      const mode = bucket.group?.mode
      const compiledPadding = mode === 'column' || mode === 'stack' ? bucket.group?.padding ?? 0 : 0
      const pivot = { x: origin.x + element.x + animation.x + compiledPadding,
        y: position.y + (shape.trimmedTop ?? 0) }
      const scale = renderTransform(element, gui, viewport)
      return [{
        element, box: aroundPivot(shape.box(position), pivot, scale), layer: layerOf(hud, element),
        draw(context: CanvasRenderingContext2D) {
          context.save()
          context.globalAlpha = element.opacity
          context.translate(pivot.x, pivot.y)
          context.scale(scale.x, scale.y)
          context.translate(-pivot.x, -pivot.y)
          shape.draw(context, position)
          context.restore()
        },
      }]
    })
  }).sort((a, b) => a.layer - b.layer)
}

function paintWorld(context: CanvasRenderingContext2D, width: number, height: number) {
  context.fillStyle = '#718caa'
  context.fillRect(0, 0, width, height)
  context.fillStyle = '#a8bbca'
  context.fillRect(0, height * .43, width, height * .17)
  for (let i = 0; i < 12; i += 1) {
    const x = Math.floor(i * width / 11)
    const y = Math.floor(height * .43 + Math.sin(i * 1.7) * height * .065)
    context.fillStyle = i % 2 ? '#657c6c' : '#758777'
    context.fillRect(x, y, Math.ceil(width / 11), height - y)
  }
  context.fillStyle = '#536a3e'
  context.fillRect(0, height * .62, width, height * .38)
  for (let i = 0; i < 10; i += 1) {
    const y = Math.floor(height * .63 + i * i * height * .004)
    context.fillStyle = i % 2 ? '#627b45' : '#58713f'
    context.fillRect(0, y, width, Math.ceil(height * .023))
  }
}

function paintVanilla(context: CanvasRenderingContext2D, width: number, height: number) {
  context.fillStyle = '#b4b9b1'
  context.fillRect(width / 2 - 4.5, height / 2 - .5, 9, 1)
  context.fillRect(width / 2 - .5, height / 2 - 4.5, 1, 9)
  const x = Math.round(width / 2 - 91)
  const y = height - 23
  context.fillStyle = '#202020b8'
  context.fillRect(x, y, 182, 22)
  context.strokeStyle = '#929292'
  for (let i = 0; i < 9; i += 1) context.strokeRect(x + 1 + i * 20, y + 1, 19, 19)
  context.strokeStyle = '#ffffff'
  context.strokeRect(x, y, 21, 21)
  context.fillStyle = '#1b1e20'
  context.fillRect(x, y - 5, 182, 3)
  context.fillStyle = '#7eba45'
  context.fillRect(x, y - 5, 63, 3)
}

export function paintScene(
  canvas: HTMLCanvasElement, size: Size, ratio: number, anchor: Point, items: SceneItem[], tools: PreviewTools,
) {
  const width = Math.round(size.width * ratio)
  const height = Math.round(size.height * ratio)
  if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height }
  const context = canvas.getContext('2d')
  if (!context) return
  context.setTransform(ratio, 0, 0, ratio, 0, 0)
  context.imageSmoothingEnabled = false
  const { width: w, height: h } = size
  if (tools.background === 'world') paintWorld(context, w, h)
  else {
    context.fillStyle = tools.background === 'light' ? '#b9b9b9' : '#26282d'
    context.fillRect(0, 0, w, h)
  }
  if (tools.vanilla) paintVanilla(context, w, h)
  function line(axis: 'x' | 'y', value: number) {
    if (!context) return
    if (axis === 'x') { context.moveTo(value, 0); context.lineTo(value, h) }
    else { context.moveTo(0, value); context.lineTo(w, value) }
  }
  if (tools.grid > 0 && !tools.clean) {
    context.strokeStyle = '#ffffff19'
    context.lineWidth = .65
    context.beginPath()
    for (let x = tools.grid; x < w; x += tools.grid) line('x', x)
    for (let y = tools.grid; y < h; y += tools.grid) line('y', y)
    context.stroke()
    context.strokeStyle = '#dbf4e4a0'
    context.beginPath()
    line('x', anchor.x)
    line('y', anchor.y)
    context.stroke()
  }
  items.forEach(item => item.draw(context))
  if (tools.clean) return
  context.lineWidth = .65
  context.strokeStyle = '#ffffff'
  context.setLineDash([3, 2])
  for (const { box, element } of items) if (tools.selection.includes(element.id)) {
    context.strokeRect(box.x - .5, box.y - .5, box.width + 1, box.height + 1)
  }
  if (tools.marquee) {
    const box = tools.marquee
    context.fillStyle = '#a3c6aa33'
    context.fillRect(box.x, box.y, box.width, box.height)
    context.strokeRect(box.x, box.y, box.width, box.height)
  }
  context.setLineDash([])
  context.strokeStyle = '#8ff5c3'
  context.beginPath()
  for (const { axis, value } of tools.guides) line(axis, value)
  context.stroke()
}
