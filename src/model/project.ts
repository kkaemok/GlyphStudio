import { z } from 'zod'

export const id = () => crypto.randomUUID()
export const MAX_PROJECT_BYTES = 32 * 1024 * 1024
export const MAX_ASSET_BYTES = 8 * 1024 * 1024
export const MAX_ASSET_AXIS = 4096
export const MAX_RASTER_PIXELS = 32 * 1024 * 1024
export const anchorSchema = z.tuple([z.number().min(0).max(100), z.number().min(0).max(100)])
const identifier = z.string().regex(/^[a-zA-Z0-9_-]{1,120}$/)
const label = z.string().max(200)
const color = z.string().regex(/^#[0-9a-f]{6}$/i)
const offset = z.int().min(-8192).max(8192)
const bindingExpression = z.string().max(500)
const transform = z.object({ x: z.number().min(.05).max(16), y: z.number().min(.05).max(16), static: z.boolean() }).strict()
const condition = z.object({
  first: bindingExpression,
  second: bindingExpression,
  operation: z.enum(['==', '!=', '>=', '<=', '<', '>']),
}).strict()
const common = {
  id: identifier, name: label, x: offset, y: offset,
  group: identifier.nullable(), anchor: anchorSchema.nullable(),
  visible: z.boolean(), locked: z.boolean(), opacity: z.number().min(0).max(1),
  transform, condition: condition.nullable(), depth: z.int().min(-250).max(250),
}
const width = z.int().min(1).max(1024)
const height = z.int().min(1).max(512)
const bounds = { w: width, h: height }
export const elementSchema = z.discriminatedUnion('type', [
  z.object({ ...common, type: z.literal('bar'), w: width.min(4), h: height.min(4),
    color, bg: color, border: color, textColor: color, text: z.boolean(),
    binding: z.enum(['health', 'stamina', 'custom']), value: bindingExpression, max: bindingExpression,
    steps: z.int().min(1).max(200), direction: z.enum(['left', 'right']),
    fill: identifier.nullable(), empty: identifier.nullable(),
  }).strict(),
  z.object({ ...common, type: z.literal('text'), pattern: z.string().max(2000),
    sample: z.string().max(500), scale: z.number().min(.25).max(5), color,
    align: z.enum(['left', 'center', 'right']),
  }).strict(),
  z.object({ ...common, ...bounds, type: z.literal('image'), asset: identifier,
    columns: z.int().min(1).max(16), rows: z.int().min(1).max(16),
    frames: z.int().min(1).max(64), frameTicks: z.int().min(1).max(100),
    imageScale: z.number().min(.25).max(4),
  }).strict(),
])
const animation = z.object({
  duration: z.int().min(1).max(200),
  xPerTick: z.number().min(-20).max(20), yPerTick: z.number().min(-20).max(20),
}).strict()
export const groupSchema = z.object({
  id: identifier, name: label, anchor: anchorSchema,
  mode: z.enum(['absolute', 'row', 'column', 'stack']), offset: z.enum(['left', 'center', 'right']),
  align: z.enum(['left', 'center', 'right']), justify: z.enum(['start', 'center', 'end', 'space-between']),
  gap: z.int().min(0).max(512), padding: z.int().min(0).max(512),
  minWidth: z.int().min(0).max(4096), maxWidth: z.int().min(1).max(4096),
  animation: animation.nullable(),
}).strict()
export const hudSchema = z.object({
  id: identifier, name: label, anchor: anchorSchema, elements: z.array(elementSchema).max(200),
  groups: z.array(groupSchema).max(100),
}).strict()
const assetData = z.string().max(Math.ceil(MAX_ASSET_BYTES / 3) * 4 + 50)
  .regex(/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/)
export const assetSchema = z.object({
  id: identifier, name: label, width: z.int().min(1).max(MAX_ASSET_AXIS),
  height: z.int().min(1).max(MAX_ASSET_AXIS), src: assetData,
}).strict()
export const projectSchema = z.object({
  version: z.literal(2), name: label, disableLegacyOffset: z.boolean(),
  huds: z.array(hudSchema).min(1).max(30), assets: z.array(assetSchema).max(200),
}).strict()

export type Project = z.infer<typeof projectSchema>
export type Hud = z.infer<typeof hudSchema>
export type Anchor = z.infer<typeof anchorSchema>
export type Element = z.infer<typeof elementSchema>
export type BarElement = Extract<Element, { type: 'bar' }>
export type ImageElement = Extract<Element, { type: 'image' }>
export type TextElement = Extract<Element, { type: 'text' }>
export type Group = z.infer<typeof groupSchema>
export type Asset = z.infer<typeof assetSchema>

export function baseElement(name: string, x = -40, y = -100) {
  return {
    id: id(), name, x, y, group: null, anchor: null, visible: true, locked: false,
    opacity: 1, transform: { x: 1, y: 1, static: false }, condition: null, depth: 0,
  }
}

export function makeBar(name = 'Progress bar', binding: BarElement['binding'] = 'stamina', x = -58, y = -80, fillColor = '#479db5'): BarElement {
  return {
    ...baseElement(name, x, y), type: 'bar', w: 116, h: 10, color: fillColor,
    bg: '#2a2d32', border: '#101215', textColor: '#ffffff', text: true,
    binding, value: '(number)papi:tunacan_stamina_ratio', max: '1',
    steps: 100, direction: 'left', fill: null, empty: null,
  }
}

export function makeText(): TextElement {
  return { ...baseElement('Text'), type: 'text', color: '#ffffff', scale: 1, align: 'left',
    sample: 'Level 12', pattern: 'Level [papi:tunacan_level]' }
}

export function makeImage(asset: Asset): ImageElement {
  const scale = Math.min(1, 256 / Math.max(asset.width, asset.height))
  return {
    ...baseElement(asset.name, -20), type: 'image', asset: asset.id,
    w: Math.max(1, Math.round(asset.width * scale)), h: Math.max(1, Math.round(asset.height * scale)),
    columns: 1, rows: 1, frames: 1, frameTicks: 2, imageScale: 1,
  }
}

export function makeHud(name: string): Hud {
  return { id: id(), name, anchor: [50, 100], elements: [], groups: [] }
}

export function makeGroup(name: string, anchor: Anchor): Group {
  return { id: id(), name, anchor: [...anchor], mode: 'absolute', offset: 'left', align: 'left',
    justify: 'start', gap: 4, padding: 0, minWidth: 0, maxWidth: 4096, animation: null }
}

export function dongwon() {
  return [
    makeBar('Health', 'health', -58, -58, '#c74747'),
    makeBar('Stamina', 'stamina', -58, -44),
  ]
}

export function starterProject(): Project {
  return { version: 2, name: 'dongwon_hud', disableLegacyOffset: true,
    huds: [{ ...makeHud('dongwon_hud'), elements: dongwon() }], assets: [] }
}

export const fileId = (value: string) => value.toLowerCase().replace(/[^a-z0-9_]+/g, '_')
  .replace(/^_+|_+$/g, '').slice(0, 64) || 'glyph_hud'

export function referencedAssets(project: Project) {
  return new Set(project.huds.flatMap(hud => hud.elements.flatMap(element => {
    if (element.type === 'image') return [element.asset]
    if (element.type === 'bar') return [element.fill, element.empty].filter(item => item !== null)
    return []
  })))
}
