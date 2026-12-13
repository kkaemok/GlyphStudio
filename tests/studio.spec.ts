import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { strFromU8, unzipSync } from 'fflate'
import { parse } from 'yaml'

test('desktop editing, preview, persistence and Glyph bundle', async ({ page }, testInfo) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'HUD preview' })).toBeVisible()
  await page.getByRole('button', { name: 'Progress bar', exact: true }).click()
  await expect(page.getByLabel('Element count')).toHaveText('3')
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(page.getByLabel('Element count')).toHaveText('2')
  await page.getByRole('button', { name: 'Redo', exact: true }).click()
  await expect(page.getByLabel('Element count')).toHaveText('3')
  await page.getByRole('button', { name: 'YAML', exact: true }).click()
  await expect(page.locator('dialog')).toBeVisible()
  await expect(page.locator('#code')).toContainText('dongwon_hud_layout')
  await page.keyboard.press('Escape')

  await page.getByRole('button', { name: 'View settings' }).click()
  await page.getByLabel('GUI resolution').selectOption('custom')
  await page.getByLabel('Framebuffer width').fill('1281')
  await page.getByLabel('Framebuffer height').fill('721')
  await expect(page.locator('.status')).toContainText('427 × 241 GUI')
  await page.getByLabel('Compare 4:3').check()
  await expect(page.getByLabel('4:3 comparison preview')).toBeVisible()
  await page.getByRole('button', { name: 'Switch to light theme' }).click()
  await expect(page.locator('body')).toHaveClass('light')
  await expect(page.locator('.rail-footer')).toContainText('Saved locally')
  await page.reload()
  await expect(page.getByLabel('Element count')).toHaveText('3')
  await expect(page.locator('body')).toHaveClass('light')
  await page.getByRole('button', { name: 'Switch to dark theme' }).click()
  await page.getByRole('button', { name: 'Stamina bar' }).click()
  await page.screenshot({ path: testInfo.outputPath('desktop.png') })

  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export ZIP' }).click()
  const file = await download
  const bytes = await readFile((await file.path())!)
  const bundle = unzipSync(bytes)
  expect(Object.keys(bundle)).toContain('huds/dongwon_hud.yml')
  expect(Object.keys(bundle).filter(name => name.endsWith('.png'))).toHaveLength(6)
  const hud = parse(strFromU8(bundle['huds/dongwon_hud.yml']))
  expect(hud.dongwon_hud.layouts['1'].gui).toEqual({ x: 50, y: 100 })
  expect(strFromU8(bundle['images/dongwon_hud.yml'])).toContain('tunacan_stamina_ratio')
  expect(errors).toEqual([])
  if (process.env.GLYPH_SAMPLE_ZIP) await file.saveAs(process.env.GLYPH_SAMPLE_ZIP)
})

test('opens a v0.8 project and rejects unsafe asset URLs', async ({ page }) => {
  await page.goto('/')
  const payload = { version: 1, name: 'legacy_demo', anchor: [50, 100], elements: [{
    id: 'old-text', name: 'Old label', type: 'text', color: '#ffffff', scale: 1,
    x: -41, y: -59, pattern: '[health]', sample: '12', align: 'center',
  }] }
  await page.getByLabel('Project file').setInputFiles({
    name: 'legacy.glyph.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(payload)),
  })
  await expect(page.getByRole('button', { name: 'Old label text' })).toBeVisible()
  await page.getByLabel('Project file').setInputFiles({
    name: 'malformed.glyph.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ ...payload, elements: [
      { id: 'bad', name: 'Bad asset', type: 'image', x: 0, y: 0, w: 10, h: 10, src: 'https://invalid.example/' },
    ] })),
  })
  await expect(page.getByRole('status')).toContainText('Invalid')
  await expect(page.getByRole('button', { name: 'Old label text' })).toBeVisible()
})

for (const viewport of [{width: 390, height: 844}, {width: 820, height: 1180}, {width: 844, height: 390}]) {
  test.describe(`touch workspace ${viewport.width}×${viewport.height}`, () => {
    test.use({ viewport, hasTouch: true })
    test('keeps the preview accessible and supports precise movement', async ({ page }, testInfo) => {
      await page.goto('/')
      const preview = page.getByLabel('HUD preview', { exact: true })
      await expect(preview).toBeVisible()
      await page.getByRole('button', { name: 'Inspector', exact: true }).tap()
      await expect(page.getByLabel('X offset', { exact: true })).toHaveValue('-58')
      await page.getByRole('button', { name: 'Move right', exact: true }).tap()
      await expect(page.getByLabel('X offset', { exact: true })).toHaveValue('-57')
      await expect(preview).toBeVisible()
      expect((await preview.boundingBox())?.height).toBeGreaterThan(100)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(viewport.width)
      await page.screenshot({ path: testInfo.outputPath('touch.png') })
    })
  })
}

test('drags, selects and groups layers, reuses a sprite asset, and exports it', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'View settings' }).click()
  await page.getByLabel('Smart snap').uncheck()
  await page.getByRole('button', { name: 'View settings' }).click()
  const preview = await page.getByLabel('HUD preview', { exact: true }).boundingBox()
  expect(preview).not.toBeNull()
  const { x, y, width, height } = preview!
  await page.mouse.move(x + width / 2, y + height * (231 / 270))
  await page.mouse.down()
  await page.mouse.move(x + width * .57, y + height * (231 / 270), { steps: 5 })
  await page.mouse.up()
  await expect(page.getByLabel('X offset', { exact: true })).toHaveValue('-24')
  await page.getByRole('button', { name: 'Health bar' }).click({ modifiers: ['Shift'] })
  await page.getByRole('button', { name: 'Group selection' }).click()
  await expect(page.getByText('Group · Group 1')).toBeVisible()
  await page.getByRole('button', { name: 'Ungroup', exact: true }).click()

  await page.getByRole('button', { name: 'Assets', exact: true }).click()
  const base64 = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 16
    canvas.height = 8
    const context = canvas.getContext('2d')!
    context.fillStyle = '#ff7a30'
    context.fillRect(0, 0, 8, 8)
    context.fillStyle = '#5798ff'
    context.fillRect(8, 0, 8, 8)
    return canvas.toDataURL().split(',')[1]
  })
  await page.getByRole('button', { name: 'Import assets', exact: true }).click()
  await page.getByLabel('Image files').setInputFiles({
    name: 'two-frames.png', mimeType: 'image/png', buffer: Buffer.from(base64, 'base64'),
  })
  await expect(page.getByText('16 × 8 · Unused')).toBeVisible()
  await page.getByRole('button', { name: 'Place', exact: true }).click()
  await page.getByText('Spritesheet', { exact: true }).click()
  await page.getByLabel('Columns', { exact: true }).fill('2')
  await page.getByLabel('Columns', { exact: true }).press('Tab')
  await page.getByLabel('Frames', { exact: true }).fill('2')
  await page.getByLabel('Frames', { exact: true }).press('Tab')
  await expect(page.getByText('16 × 8', { exact: true })).toBeVisible()
  const event = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export ZIP' }).click()
  const file = await event
  const archive = unzipSync(await readFile((await file.path())!))
  const definitions = parse(strFromU8(archive['images/dongwon_hud.yml'])) as Record<string, { type: string; files?: string[] }>
  const sequence = Object.values(definitions).find(definition => definition.type === 'sequence')
  expect(sequence?.files).toHaveLength(2)
  for (const filename of sequence?.files ?? []) expect(archive[`assets/${filename}`].byteLength).toBeGreaterThan(20)
})
