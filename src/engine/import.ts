import { strFromU8, unzipSync } from 'fflate'
import { parse } from 'yaml'
import { MAX_ASSET_AXIS, MAX_PROJECT_BYTES, baseElement, makeGroup, makeHud, makeImage, projectSchema } from '../model/project'
import type { Anchor, Asset, Element, Project } from '../model/project'
import { clamp, integerOffset } from './geometry'
import { AssetCache, imageFile } from './assets'

type Mapping = Record<string, unknown>
const object = (value: unknown): Mapping =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Mapping : {}
const number = (value: unknown, fallback = 0) => typeof value === 'number' && Number.isFinite(value) ? value : fallback
const string = (value: unknown, fallback = '') => typeof value === 'string' ? value : fallback
const align = (value: unknown) => value === 'center' || value === 'right' ? value : 'left'

function readBundle(bytes: Uint8Array) {
  let total = 0
  let entries = 0
  const seen = new Set<string>()
  return unzipSync(bytes, { filter(entry) {
    entries += 1
    total += entry.originalSize
    if (entries > 450 || total > MAX_PROJECT_BYTES) throw new Error('ZIP exceeds the entry or expanded-size limit.')
    const name = entry.name
    if (seen.has(name)) throw new Error('ZIP contains repeated paths.')
    seen.add(name)
    if (name.startsWith('/') || name.includes('\\') || name.split('/').includes('..')) {
      throw new Error('ZIP contains an unsafe path.')
    }
    return /^(?:huds|layouts|images|texts)\/[^/]+\.ya?ml$/i.test(name)
      || /^assets\/.+\.(?:png|jpe?g|webp)$/i.test(name)
  } })
}

export async function importGlyphZip(file: File, disableLegacyOffset: boolean): Promise<{ project: Project; warnings: string[] }> {
  if (file.size > MAX_PROJECT_BYTES) throw new Error('ZIP exceeds the 32 MB limit.')
  const files = readBundle(new Uint8Array(await file.arrayBuffer()))
  const collect = (directory: string) => {
    const found = new Map<string, Mapping>()
    for (const [path, bytes] of Object.entries(files)) {
      if (!path.startsWith(`${directory}/`)) continue
      for (const [key, value] of Object.entries(object(parse(strFromU8(bytes), { maxAliasCount: 0 })))) {
        if (found.has(key)) throw new Error(`Duplicate ${directory} identifier: ${key}.`)
        found.set(key, object(value))
      }
    }
    return found
  }
  const definitions = collect('huds')
  const layouts = collect('layouts')
  const images = collect('images')
  const fonts = collect('texts')
  const cache = new AssetCache()
  const warnings = new Set<string>()
  const assetPaths = new Map<string, Asset>()
  const huds: Project['huds'] = []
  const warnFields = (data: Mapping, supported: string[], name: string) => {
    if (Object.keys(data).some(key => !supported.includes(key))) warnings.add(`${name}: unsupported settings were omitted.`)
  }
  for (const [identifier, definition] of definitions) {
    if (huds.length >= 30) throw new Error('A project can contain at most 30 HUDs.')
    const hud = makeHud(identifier)
    warnFields(definition, ['layouts'], identifier)
    for (const instance of Object.values(object(definition.layouts)).map(object)) {
      const name = string(instance.name)
      const layout = layouts.get(name)
      if (!layout) { warnings.add(`Missing layout "${name}".`); continue }
      const mode = layout.layout ?? 'absolute'
      if (mode !== 'absolute') { warnings.add(`Skipped non-absolute layout "${name}".`); continue }
      warnFields(instance, ['name', 'gui', 'pixel', 'x', 'y'], name)
      warnFields(layout, ['layout', 'images', 'texts', 'x', 'y', 'opacity', 'offset', 'align'], name)
      const gui = object(instance.gui)
      const pixel = object(instance.pixel)
      const anchor: Anchor = [
        clamp(number(instance.x) + number(gui.x), 0, 100),
        clamp(number(instance.y) + number(gui.y), 0, 100),
      ]
      const group = makeGroup(name, anchor)
      group.offset = align(layout.offset ?? 'center')
      group.align = align(layout.align)
      hud.groups.push(group)
      const translateX = number(pixel.x) + number(layout.x)
      const translateY = number(pixel.y) + number(layout.y) + (disableLegacyOffset ? 0 : -54)
      const elements: { element: Element; order: number; layer: number }[] = []
      for (const [kind, data] of [['image', object(layout.images)], ['text', object(layout.texts)]] as const) {
        for (const entry of Object.values(data).map(object)) {
          if (hud.elements.length + elements.length >= 200) throw new Error('A HUD can contain at most 200 elements.')
          const elementName = string(entry.name, kind)
          warnFields(entry, ['name', 'x', 'y', 'opacity', 'layer', 'scale', 'order', 'align', 'color', 'pattern'], elementName)
          const x = integerOffset(translateX + number(entry.x))
          const y = integerOffset(translateY + number(entry.y))
          const opacity = clamp(number(pixel.opacity, 1) * number(layout.opacity, 1) * number(entry.opacity, 1), 0, 1)
          let element: Element
          if (kind === 'image') {
            const image = images.get(elementName)
            if (image?.type !== 'single') { warnings.add(`Skipped unsupported image "${elementName}".`); continue }
            warnFields(image, ['type', 'file'], elementName)
            const path = `assets/${string(image.file)}`
            const bytes = files[path]
            if (!bytes) { warnings.add(`Missing asset "${path}".`); continue }
            let asset = assetPaths.get(path)
            if (!asset) {
              const extension = path.slice(path.lastIndexOf('.') + 1).toLowerCase()
              asset = await imageFile(new File([new Uint8Array(bytes)], path.split('/').at(-1) ?? elementName,
                { type: `image/${extension === 'jpg' ? 'jpeg' : extension}` }))
              if (Math.max(asset.width, asset.height) > MAX_ASSET_AXIS) throw new Error('Asset is too large.')
              assetPaths.set(path, asset)
              await cache.sync([...assetPaths.values()])
            }
            const imageElement = makeImage(asset)
            imageElement.w = Math.min(1024, asset.width)
            imageElement.h = Math.min(512, asset.height)
            if (asset.width > 1024 || asset.height > 512) warnings.add(`${elementName}: resized to Studio's editable image limit.`)
            imageElement.imageScale = clamp(number(entry.scale, 1), .25, 4)
            const trim = cache.image(imageElement, 0)?.trim
            element = { ...imageElement, name: elementName, x, y: integerOffset(y - (trim?.y ?? 0)) }
          } else {
            const font = fonts.get(elementName)
            if (!font || number(font.scale) !== 8 || font['merge-default-bitmap'] !== true || !Array.isArray(font.include) || font.include.length) {
              warnings.add(`${elementName}: preview uses Studio's default bitmap font; the original font is not preserved.`)
            }
            const color = string(entry.color, '#ffffff')
            element = { ...baseElement(elementName, x, y), type: 'text', pattern: string(entry.pattern),
              sample: '', scale: clamp(number(entry.scale, 1), .25, 5), align: align(entry.align),
              color: /^#[0-9a-f]{6}$/i.test(color) ? color : '#ffffff' }
          }
          elements.push({ element: { ...element, group: group.id, opacity },
            order: number(entry.order), layer: number(entry.layer) })
        }
      }
      elements.sort((a, b) => a.order - b.order)
      const firstIndex = hud.elements.length
      elements.forEach(({ element, layer }, index) => {
        const depth = Math.round(layer) - 4 * (firstIndex + index)
        if (Math.abs(depth) > 250) warnings.add(`${element.name}: layer exceeded Studio's editable range.`)
        hud.elements.push({ ...element, depth: clamp(depth, -250, 250) })
      })
    }
    if (hud.elements.length) huds.push(hud)
  }
  if (!huds.length) throw new Error('The ZIP has no supported absolute HUD layers with usable image or text definitions.')
  const project = projectSchema.parse({
    version: 2, name: file.name.replace(/\.zip$/i, '').slice(0, 200), disableLegacyOffset, assets: [...assetPaths.values()], huds,
  })
  return { project, warnings: [...warnings] }
}
