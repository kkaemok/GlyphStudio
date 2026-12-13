import { describe, expect, it } from 'vitest'
import {
  alphaBounds, editorToGui, fillWidth, guiAnchor, guiSize, guiToFramebuffer,
  imageDimensions, listenerFrame, reanchor, rowLayout, snapRect, textStart,
} from '../src/engine/geometry'
import { groupTranslation, layerOf, partition, renderTransform } from '../src/engine/layout'
import { textMetrics } from '../src/engine/text'
import { makeBar, makeGroup, starterProject } from '../src/model/project'

describe('Glyph geometry', () => {
  it('rounds effective GUI dimensions up and preserves fractional anchors', () => {
    const view = { framebuffer: { width: 1281, height: 721 }, guiScale: 3 }
    const gui = guiSize(view)
    expect(gui).toEqual({ width: 427, height: 241 })
    expect(guiAnchor([50, 50], gui)).toEqual({ x: 213.5, y: 120.5 })
    expect(guiToFramebuffer({ x: 213.5, y: 120.5 }, view)).toEqual({ x: 640.5, y: 360.5 })
    expect(guiSize({ ...view, guiScale: 2 })).toEqual({ width: 641, height: 361 })
  })

  it('maps an editor pointer and maintains anchors within one GUI pixel', () => {
    expect(editorToGui({ x: 250, y: 150 }, { x: 10, y: 15, width: 480, height: 270 },
      { width: 240, height: 135 })).toEqual({ x: 120, y: 67.5 })
    expect(reanchor({ x: -58, y: -44 }, [50, 100], [0, 0], { width: 427, height: 241 }))
      .toEqual({ x: 156, y: 197 })
  })

  it('uses Kotlin raster rounding and actual alpha bounds', () => {
    const pixels = new Uint8ClampedArray(4 * 12)
    pixels[(1 * 4 + 1) * 4 + 3] = 255
    pixels[(2 * 4 + 2) * 4 + 3] = 12
    expect(alphaBounds(pixels, 4, 3)).toEqual({ x: 1, y: 1, width: 2, height: 2 })
    expect(alphaBounds(new Uint8ClampedArray(4), 1, 1)).toBeNull()
    expect(imageDimensions({ width: 7, height: 3 }, .5)).toEqual({ width: 5, height: 2, effectiveScale: 2 / 3 })
  })

  it('selects the empty listener frame and the correct partial width', () => {
    expect(listenerFrame(Number.NaN, 25)).toBe(0)
    expect(listenerFrame(.5, 5)).toBe(3)
    expect(fillWidth(.5, 5, 17)).toBe(10)
    expect(fillWidth(0, 5, 17)).toBe(0)
    expect(fillWidth(2, 5, 17)).toBe(17)
  })

  it('uses integer center alignment and the bundled glyph metrics', () => {
    expect(textStart(50, 11, 'center')).toBe(45)
    expect(textStart(50, 11, 'right')).toBe(39)
    expect(textMetrics('A A', 1)).toMatchObject({ height: 8, width: 16, baseline: 0 })
  })

  it('lays out rows with hidden elements and evenly distributed space', () => {
    expect(rowLayout([10, 0, 18, 9], { gap: 2, padding: 3, minWidth: 60, maxWidth: 200, justify: 'space-between' }))
      .toEqual({ width: 60, offsets: [3, 13, 21, 48] })
  })

  it('tracks snap guides and leaves stationary geometry unchanged', () => {
    expect(snapRect({ x: 19, y: 30, width: 8, height: 10 }, [], { width: 100, height: 90 }, 10, 2, false))
      .toEqual({ x: 1, y: 0, guides: [{ axis: 'x', value: 20 }, { axis: 'y', value: 30 }] })
  })

  it('isolates per-element anchors and applies screen-dependent shader scale', () => {
    const hud = starterProject().huds[0]
    const group = makeGroup('Layer', [30, 62])
    const bar = makeBar()
    bar.group = group.id
    hud.groups.push(group)
    hud.elements.push(bar)
    expect(partition(hud).map(bucket => bucket.anchor)).toEqual([[50, 100], [30, 62]])
    expect(layerOf(hud, bar)).toBe(8)
    bar.transform = { x: 2, y: 3, static: true }
    expect(renderTransform(bar, { width: 480, height: 270 }, { framebuffer: { width: 1440, height: 810 }, guiScale: 3 }))
      .toEqual({ x: 2 / 3, y: 1 })
    group.animation = { duration: 20, xPerTick: .5, yPerTick: -.5 }
    expect(groupTranslation(group, 23)).toEqual({ x: 2, y: -1 })
  })
})
