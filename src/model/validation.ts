import { MAX_RASTER_PIXELS, fileId, projectSchema } from './project'
import type { Element, Project } from './project'

export type Problem = { severity: 'error' | 'warning'; message: string; element?: string }

export function validateProject(project: Project, checkSchema = true): Problem[] {
  if (checkSchema) {
    const parsed = projectSchema.safeParse(project)
    if (!parsed.success) return parsed.error.issues.map(issue => ({
      severity: 'error', message: `${issue.path.join('.')}: ${issue.message}`,
    }))
  }
  const problems: Problem[] = []
  const error = (message: string, element?: string) => problems.push({ severity: 'error', message, element })
  const warning = (message: string, element?: string) => problems.push({ severity: 'warning', message, element })
  function duplicates(items: string[], label: string) {
    const seen = new Set<string>()
    for (const item of items) {
      if (seen.has(item)) error(`Duplicate ${label}: ${item}.`)
      seen.add(item)
    }
  }
  duplicates(project.huds.map(hud => hud.id), 'HUD ID')
  duplicates(project.huds.map(hud => fileId(hud.name)), 'HUD export name')
  duplicates(project.assets.map(asset => asset.id), 'asset ID')
  if (project.assets.reduce((sum, asset) => sum + asset.width * asset.height, 0) > MAX_RASTER_PIXELS) {
    error('The project exceeds the decoded asset pixel limit.')
  }
  let exportedPixels = 0
  const assets = new Map(project.assets.map(asset => [asset.id, asset]))
  for (const hud of project.huds) {
    duplicates(hud.groups.map(group => group.id), `group ID in ${hud.name}`)
    duplicates(hud.elements.map(element => element.id), `element ID in ${hud.name}`)
    if (!hud.elements.some(element => element.visible)) warning(`HUD "${hud.name}" has no visible elements and will be omitted.`)
    const groups = new Map(hud.groups.map(group => [group.id, group]))
    for (const group of hud.groups) {
      if (group.maxWidth < group.minWidth) error(`${group.name}: maximum width must be at least the minimum width.`)
    }
    for (const element of hud.elements) {
      if (!element.visible) continue
      const group = element.group ? groups.get(element.group) : undefined
      const issue = (message: string) => error(`${element.name}: ${message}`, element.id)
      if (element.group && !group) issue('Its layout group is missing.')
      if (group && group.mode !== 'absolute') {
        if (element.type === 'bar') issue('Move composite bars to an absolute group.')
        if (element.anchor) issue('Use the group anchor in flow layouts.')
      }
      if (element.type === 'image') {
        exportedPixels += element.w * element.h * element.frames
        const asset = assets.get(element.asset)
        if (!asset) issue('Choose an image asset.')
        if (element.frames > element.columns * element.rows) issue('Frames exceed the spritesheet cells.')
        if (asset && (asset.width < element.columns || asset.height < element.rows)) issue('The asset is smaller than its spritesheet grid.')
        if (asset && (asset.width % element.columns || asset.height % element.rows)) {
          warning(`${element.name}: incomplete spritesheet pixels at the right or bottom are ignored.`, element.id)
        }
      } else if (element.type === 'bar') {
        exportedPixels += element.w * element.h + (element.w - 2) * (element.h - 2)
        if (element.fill && !assets.has(element.fill)) issue('Choose a valid fill texture.')
        if (element.empty && !assets.has(element.empty)) issue('Choose a valid empty texture.')
        if (element.binding === 'custom') {
          if (!validExpression(element.value) || !validExpression(element.max)) issue('Enter both valid numeric listener expressions.')
          if (Number.isFinite(Number(element.max)) && Number(element.max) <= 0) issue('Maximum must be positive.')
        }
        if (element.transform.static || element.transform.x !== 1 || element.transform.y !== 1) issue('Resize composite bars with Width and Height.')
      } else {
        if (!element.pattern.trim()) issue('Enter a Glyph text pattern.')
        const bracketCount = [...element.pattern].reduce((count, character) =>
          character === '[' ? count + 1 : character === ']' ? count - 1 : count, 0)
        if (bracketCount !== 0) issue('The text pattern has unmatched placeholder brackets.')
      }
      checkCondition(element, issue)
    }
  }
  if (exportedPixels > MAX_RASTER_PIXELS) error('Reduce sprite frames or image dimensions before exporting. The project exceeds the export pixel limit.')
  if (!project.huds.some(hud => hud.elements.some(element => element.visible))) error('Add a visible element before exporting.')
  return problems
}

function validExpression(expression: string) {
  return Boolean(expression.trim()) && !/[\[\]\u0000-\u001f]/.test(expression)
}

function checkCondition(element: Element, issue: (message: string) => void) {
  const condition = element.condition
  if (condition && (!validExpression(condition.first) || !validExpression(condition.second))) {
    issue('Enter two Glyph placeholder expressions for the condition.')
  }
}
