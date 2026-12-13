import { z } from 'zod'
import {
  MAX_PROJECT_BYTES, assetSchema, baseElement, elementSchema, id, makeHud, projectSchema,
} from './project'
import type { Asset, Element, Project } from './project'

const legacyAnchor = z.tuple([z.number().min(0).max(100), z.number().min(0).max(100)])
const legacyBase = {
  id: z.string().regex(/^[a-zA-Z0-9-]{1,120}$/), name: z.string().max(200),
  x: z.number().min(-4096).max(4096), y: z.number().min(-4096).max(4096),
}
const legacyElements = z.discriminatedUnion('type', [
  elementSchema.options[0].omit({ group: true, anchor: true, visible: true, locked: true, opacity: true,
    transform: true, condition: true, depth: true, fill: true, empty: true })
    .extend({ ...legacyBase, fillSrc: z.string().optional(), emptySrc: z.string().optional() }).strip(),
  elementSchema.options[1].omit({ group: true, anchor: true, visible: true, locked: true, opacity: true,
    transform: true, condition: true, depth: true }).extend(legacyBase).strip(),
  z.object({ ...legacyBase, type: z.literal('image'), src: z.string(),
    w: z.int().min(4).max(1024), h: z.int().min(4).max(512) }),
])
const legacySchema = z.object({
  version: z.literal(1), name: z.string().max(200), anchor: legacyAnchor,
  disableLegacyOffset: z.boolean().optional(), elements: z.array(legacyElements).max(200),
})

export function decodeProject(text: string): Project {
  if (text.length > MAX_PROJECT_BYTES) throw new Error('Project exceeds the 32 MB limit.')
  const data: unknown = JSON.parse(text)
  if (typeof data !== 'object' || data === null || !('version' in data)) throw new Error('Missing project version.')
  if (data.version === 2) return projectSchema.parse(data)
  if (data.version !== 1) throw new Error('Unsupported project version.')
  const old = legacySchema.parse(data)
  const assets = new Map<string, Asset>()
  function asset(src: string | undefined, name: string, w: number, h: number) {
    if (!src) return null
    const existing = assets.get(src)
    if (existing) return existing.id
    const entry = assetSchema.parse({ id: id(), name, src, width: w, height: h })
    assets.set(src, entry)
    return entry.id
  }
  const elements = old.elements.map((entry): Element => {
    const defaults = baseElement(entry.name, entry.x, entry.y)
    const position = { id: entry.id, x: Math.round(entry.x), y: Math.round(entry.y) }
    if (entry.type === 'image') {
      const key = asset(entry.src, entry.name, entry.w, entry.h)
      if (!key) throw new Error(`Missing image: ${entry.name}`)
      return { ...defaults, ...position, type: 'image', asset: key, w: entry.w, h: entry.h,
        columns: 1, rows: 1, frames: 1, frameTicks: 2, imageScale: 1 }
    }
    if (entry.type === 'bar') {
      const { fillSrc, emptySrc, ...bar } = entry
      return { ...defaults, ...bar, ...position,
        fill: asset(fillSrc, `${bar.name} fill`, bar.w, bar.h),
        empty: asset(emptySrc, `${bar.name} empty`, bar.w, bar.h) }
    }
    return { ...defaults, ...entry, ...position }
  })
  return projectSchema.parse({
    version: 2, name: old.name, disableLegacyOffset: old.disableLegacyOffset !== false,
    huds: [{ ...makeHud(old.name), anchor: old.anchor, elements }], assets: [...assets.values()],
  })
}

export function encodeProject(project: Project, formatted = true) {
  return JSON.stringify(project, null, formatted ? 2 : undefined)
}

export function readProject(file: Blob) {
  if (file.size > MAX_PROJECT_BYTES) throw new Error('Project exceeds the 32 MB limit.')
  return file.text().then(decodeProject)
}
