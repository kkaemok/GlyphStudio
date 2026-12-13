import { strToU8, zipSync } from 'fflate'
import { stringify } from 'yaml'
import { fileId } from '../model/project'
import type { BarElement, Element, Project } from '../model/project'
import { validateProject } from '../model/validation'
import { encodePng } from './assets'
import type { AssetCache, Raster } from './assets'
import { columnCellHeight, layerOf, partition } from './layout'
import { labelSize } from './simulation'

type Fields = Record<string, unknown>
type AssetOutput = { path: string; raster: Raster }
export type ExportPlan = { documents: Record<string, string>; assets: AssetOutput[] }

export function yamlDocument(value: object) {
  return stringify(value, { defaultStringType: 'QUOTE_DOUBLE', defaultKeyType: 'PLAIN', lineWidth: 0 })
}

export function barExpressions(element: BarElement): { listener: Fields; pattern: string } {
  if (element.binding === 'health') {
    return { listener: { class: 'health' }, pattern: '[health] // [max_health]' }
  }
  if (element.binding === 'stamina') {
    return {
      listener: { class: 'placeholder', value: '(number)papi:tunacan_stamina_ratio', max: '1' },
      pattern: '[papi:tunacan_stamina] // [papi:tunacan_stamina_max]',
    }
  }
  return { listener: { class: 'placeholder', value: element.value, max: element.max },
    pattern: `[${element.value}] // [${element.max}]` }
}

function commonFields(element: Element, layer: number, order: number): Fields {
  const fields: Fields = { x: element.x, y: element.y, layer, order }
  if (element.opacity !== 1) fields.opacity = element.opacity
  const scale = element.transform
  if (scale.x !== 1 || scale.y !== 1 || scale.static) {
    fields['render-scale'] = { x: scale.x, y: scale.y, 'static-scale': scale.static }
  }
  if (element.condition) fields.conditions = { 1: element.condition }
  return fields
}

export function generateProject(project: Project, cache: AssetCache): ExportPlan {
  const errors = validateProject(project).filter(problem => problem.severity === 'error')
  if (errors.length) throw new Error(errors[0].message)
  const documents: Record<string, string> = {}
  const assets: AssetOutput[] = []
  for (const hud of project.huds) {
    const buckets = partition(hud)
    if (!buckets.length) continue
    const hudName = fileId(hud.name)
    const font = `${hudName}_font`
    const hudLayouts: Fields = {}
    const layouts: Fields = {}
    const imageDefinitions: Fields = {}
    let hasText = false
    function saveRaster(name: string, raster: Raster | null, display: string) {
      if (!raster?.trim) throw new Error(`${display}: the image is unavailable or fully transparent.`)
      const path = `${hudName}/${name}.png`
      assets.push({ path: `assets/${path}`, raster })
      return { path, top: raster.trim.y }
    }
    buckets.forEach((bucket, index) => {
      const layoutName = `${hudName}_layout_${index + 1}`
      hudLayouts[index + 1] = { name: layoutName, gui: { x: bucket.anchor[0], y: bucket.anchor[1] },
        pixel: { x: 0, y: project.disableLegacyOffset ? 0 : 54 } }
      const group = bucket.group
      const layout: Fields = { offset: group?.offset ?? 'left', align: group?.align ?? 'left' }
      if (group && group.mode !== 'absolute') Object.assign(layout, {
        layout: group.mode, gap: group.gap, padding: group.padding,
        'min-width': group.minWidth, 'max-width': group.maxWidth, justify: group.justify,
      })
      if (group?.animation) layout.animations = {
        type: 'loop', duration: group.animation.duration,
        'x-equation': `t * (${group.animation.xPerTick})`, 'y-equation': `t * (${group.animation.yPerTick})`,
      }
      const images: Fields = {}
      const texts: Fields = {}
      bucket.elements.forEach((element, order) => {
        const name = `${layoutName}_${order + 1}`
        const common = commonFields(element, layerOf(hud, element), order * 3)
        const addImage = (record: Fields) => { images[Object.keys(images).length + 1] = record }
        const addText = (record: Fields) => {
          hasText = true
          texts[Object.keys(texts).length + 1] = { name: font, ...record }
        }
        if (element.type === 'bar') {
          const empty = saveRaster(`${name}_empty`, cache.bar(element, false), element.name)
          const fill = saveRaster(`${name}_fill`, cache.bar(element, true), element.name)
          const expressions = barExpressions(element)
          imageDefinitions[`${name}_empty`] = { type: 'single', file: empty.path }
          imageDefinitions[`${name}_fill`] = {
            type: 'listener', file: fill.path, split: Math.min(element.steps, element.w - 2),
            'split-type': element.direction, setting: { listener: expressions.listener },
          }
          addImage({ ...common, name: `${name}_empty`, y: element.y + empty.top })
          addImage({ ...common, name: `${name}_fill`, x: element.x + 1, y: element.y + 1 + fill.top,
            layer: layerOf(hud, element) + 1, order: order * 3 + 1 })
          if (element.text) {
            const size = labelSize(element.h)
            addText({ ...common, pattern: expressions.pattern,
              x: element.x + Math.round(element.w / 2), y: element.y + Math.floor((element.h - size) / 2),
              scale: size / 8, align: 'center', color: element.textColor,
              layer: layerOf(hud, element) + 2, order: order * 3 + 2 })
          }
        } else if (element.type === 'image') {
          const frames = Array.from({ length: element.frames }, (_, frame) =>
            saveRaster(element.frames === 1 ? name : `${name}_frame_${frame + 1}`, cache.image(element, frame), element.name))
          imageDefinitions[name] = frames.length === 1 ? { type: 'single', file: frames[0].path }
            : { type: 'sequence', files: frames.map(frame => frame.path), frame: element.frameTicks }
          addImage({ ...common, name, y: element.y + (frames.length === 1 ? frames[0].top : 0),
            scale: element.imageScale,
            ...(group?.mode === 'column' ? { 'cell-height': columnCellHeight(element) } : {}) })
        } else {
          addText({ ...common, pattern: element.pattern, scale: element.scale, align: element.align, color: element.color,
            ...(group?.mode === 'column' ? { 'cell-height': columnCellHeight(element) } : {}) })
        }
      })
      if (Object.keys(images).length) layout.images = images
      if (Object.keys(texts).length) layout.texts = texts
      layouts[layoutName] = layout
    })
    documents[`huds/${hudName}.yml`] = yamlDocument({ [hudName]: { layouts: hudLayouts } })
    documents[`layouts/${hudName}.yml`] = yamlDocument(layouts)
    if (Object.keys(imageDefinitions).length) documents[`images/${hudName}.yml`] = yamlDocument(imageDefinitions)
    if (hasText) documents[`texts/${hudName}.yml`] = yamlDocument({
      [font]: { scale: 8, 'merge-default-bitmap': true, 'use-unifont': true, include: [] },
    })
  }
  return { documents, assets }
}

export function installNotes(project: Project) {
  const huds = project.huds.filter(hud => hud.elements.some(element => element.visible)).map(hud => fileId(hud.name))
  return [
    'Glyph Studio export', '',
    'Copy the exported folders into plugins/Glyph/. Add the following HUD names to default-hud in config.yml:',
    ...huds.map(name => `  - ${name}`), '',
    `Server setting used for placement: disable-legacy-offset: ${project.disableLegacyOffset}`,
    'The TunaCan bindings require PlaceholderAPI and the TunaCan expansion on the server.',
    'Reload Glyph, regenerate the server resource pack, and verify the HUD in a Java client.',
    '',
  ].join('\n')
}

export function encodeArchive(files: Record<string, Uint8Array>) {
  return zipSync(files, { level: 0, mtime: new Date(1980, 0, 1) })
}

export async function exportZip(project: Project, cache: AssetCache) {
  await cache.sync(project.assets)
  const plan = generateProject(project, cache)
  const files: Record<string, Uint8Array> = {}
  for (const [path, yaml] of Object.entries(plan.documents)) files[path] = strToU8(yaml)
  for (const { path, raster } of plan.assets) files[path] = await encodePng(raster.canvas)
  files['INSTALL.txt'] = strToU8(installNotes(project))
  return encodeArchive(files)
}
