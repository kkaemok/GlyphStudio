import { describe, expect, it } from 'vitest'
import { strFromU8, strToU8, unzipSync } from 'fflate'
import { parse } from 'yaml'
import { barExpressions, encodeArchive, yamlDocument } from '../src/engine/export'
import { createEditor } from '../src/model/editor'
import { makeBar, starterProject } from '../src/model/project'
import { decodeProject, encodeProject } from '../src/model/serialization'
import { validateProject } from '../src/model/validation'

describe('project and bundle', () => {
  it('round-trips the versioned project and preserves listener expressions', () => {
    const project = starterProject()
    expect(decodeProject(encodeProject(project))).toEqual(project)
    const bar = makeBar('Custom', 'custom')
    bar.value = '(number)papi:food'
    bar.max = '20'
    expect(barExpressions(bar)).toEqual({
      listener: { class: 'placeholder', value: '(number)papi:food', max: '20' },
      pattern: '[(number)papi:food] // [20]',
    })
  })

  it('migrates a v0.8 project and its texture references', () => {
    const bar = makeBar('Health', 'health')
    const migrated = decodeProject(JSON.stringify({ version: 1, name: 'legacy', anchor: [50, 100],
      elements: [{ ...bar, x: -58.1, fillSrc: 'data:image/png;base64,AAAA' }] }))
    expect(migrated.huds[0].elements[0]).toMatchObject({ x: -58, fill: migrated.assets[0].id, visible: true })
    expect(migrated.disableLegacyOffset).toBe(true)
  })

  it('rejects malformed projects and non-image protocols', () => {
    const project = starterProject()
    expect(() => decodeProject('{"version":3}')).toThrow('Unsupported project version')
    expect(() => decodeProject('{"version":2,"__proto__":{"polluted":true}}')).toThrow()
    project.assets.push({ id: 'fake', name: 'Phony', width: 10, height: 10, src: 'javascript:alert(1)' })
    expect(() => decodeProject(encodeProject(project))).toThrow()
    expect({}).not.toHaveProperty('polluted')
  })

  it('detects duplicate HUD export IDs and invalid maximum', () => {
    const project = starterProject()
    project.huds.push({ ...project.huds[0], id: 'other', name: 'Dongwon HUD' })
    const bar = makeBar('Custom', 'custom')
    bar.max = '0'
    project.huds[0].elements.push(bar)
    expect(validateProject(project).map(problem => problem.message)).toEqual(expect.arrayContaining([
      'Duplicate HUD export name: dongwon_hud.', 'Custom: Maximum must be positive.',
    ]))
  })

  it('undoes and redoes the complete HUD state', () => {
    const editor = createEditor()
    const before = editor.getState().project
    editor.getState().edit((_project, hud) => { hud.elements[0].x = 21 })
    expect(editor.getState().project.huds[0].elements[0].x).toBe(21)
    editor.getState().undo()
    expect(editor.getState().project).toBe(before)
    editor.getState().redo()
    expect(editor.getState().project.huds[0].elements[0].x).toBe(21)
  })

  it('escapes scalars and produces a readable deterministic ZIP', () => {
    const data = { 'odd:key': { text: '":\n# YAML? [tag] 한국어', number: '1', flag: false } }
    const yaml = yamlDocument(data)
    expect(parse(yaml)).toEqual(data)
    const archive = encodeArchive({ 'layouts/test.yml': strToU8(yaml) })
    expect(strFromU8(unzipSync(archive)['layouts/test.yml'])).toBe(yaml)
    expect(encodeArchive({ 'layouts/test.yml': strToU8(yaml) })).toEqual(archive)
  })
})
