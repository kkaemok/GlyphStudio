import { asciiGlyphs } from './bitmap'
import { textStart } from './geometry'
import type { TextElement } from '../model/project'

export function textMetrics(text: string, scale: number) {
  const height = Math.max(1, Math.round(8 * scale))
  const baseline = Math.trunc((height - 8) / 4)
  const glyphs = Array.from(text, character => {
    const bitmap = asciiGlyphs[character]
    const width = bitmap ? Math.round(bitmap[0] * height / 8)
      : character === ' ' ? 3 : Math.max(1, Math.round(height * ((character.codePointAt(0) ?? 0) > 255 ? 1 : .5)))
    return { character, bitmap, width, advance: character === ' ' ? 4 : width + 1 }
  })
  return { height, baseline, width: glyphs.reduce((sum, glyph) => sum + glyph.advance, 0), glyphs }
}

export function paintText(context: CanvasRenderingContext2D, text: string, x: number, y: number,
  scale: number, align: TextElement['align'], color: string) {
  const { height, baseline, width, glyphs } = textMetrics(text, scale)
  let position = textStart(x, width, align)
  const top = y + baseline
  context.fillStyle = color
  context.textAlign = 'left'
  context.textBaseline = 'top'
  context.font = `${height}px monospace`
  for (const glyph of glyphs) {
    if (glyph.bitmap && glyph.width > 0) {
      const [bitmapWidth, rows] = glyph.bitmap
      for (let row = 0; row < height; row += 1) {
        for (let column = 0; column < glyph.width; column += 1) {
          if (rows[Math.floor(row * 8 / height)] & (1 << Math.floor(column * bitmapWidth / glyph.width))) {
            context.fillRect(position + column, top + row, 1, 1)
          }
        }
      }
    } else if (glyph.character !== ' ') context.fillText(glyph.character, position, top)
    position += glyph.advance
  }
}
