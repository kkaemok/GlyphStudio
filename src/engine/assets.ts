import { MAX_ASSET_AXIS, MAX_ASSET_BYTES, MAX_RASTER_PIXELS, assetSchema, id } from '../model/project'
import type { Asset, BarElement, ImageElement } from '../model/project'
import { alphaBounds } from './geometry'
import type { Rect } from './geometry'

type CanvasPair = { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D }
export type Raster = { canvas: HTMLCanvasElement; trim: Rect | null }

export function createCanvas(width: number, height: number): CanvasPair {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) throw new Error('Canvas is unavailable.')
  context.imageSmoothingEnabled = false
  return { canvas, context }
}

export async function decodeImage(src: string) {
  const image = new Image()
  image.src = src
  await image.decode()
  if (image.naturalWidth < 1 || image.naturalHeight < 1
    || Math.max(image.naturalWidth, image.naturalHeight) > MAX_ASSET_AXIS) {
    throw new Error(`Images must be at most ${MAX_ASSET_AXIS} pixels per axis.`)
  }
  return image
}

export async function imageFile(file: File, existingId?: string): Promise<Asset> {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) throw new Error('Choose a PNG, JPEG, or WebP image.')
  if (file.size > MAX_ASSET_BYTES) throw new Error('Images must be 8 MB or smaller.')
  const src = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error(`Could not read ${file.name}.`))
    reader.readAsDataURL(file)
  })
  const image = await decodeImage(src)
  return assetSchema.parse({
    id: existingId ?? id(), name: file.name.slice(0, 200),
    width: image.naturalWidth, height: image.naturalHeight, src,
  })
}

function finishRaster({ canvas, context }: CanvasPair): Raster {
  return { canvas, trim: alphaBounds(context.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height) }
}

type Decoded = { src: string; image?: HTMLImageElement; issue?: string; task: Promise<void> }

export class AssetCache {
  private images = new Map<string, Decoded>()
  private rasters = new Map<string, Raster>()
  private rasterPixels = 0

  private clearRasters() {
    this.rasters.clear()
    this.rasterPixels = 0
  }

  sync(assets: Asset[]) {
    const ids = new Set(assets.map(asset => asset.id))
    for (const key of this.images.keys()) if (!ids.has(key)) {
      this.images.delete(key)
      this.clearRasters()
    }
    return Promise.all(assets.map(asset => {
      const cached = this.images.get(asset.id)
      if (cached?.src === asset.src) return cached.task
      this.clearRasters()
      const entry: Decoded = { src: asset.src, task: Promise.resolve() }
      entry.task = decodeImage(asset.src).then(image => {
        if (this.images.get(asset.id) !== entry) return
        const decodedPixels = [...this.images.values()].reduce((sum, item) => sum
          + (item.image ? item.image.naturalWidth * item.image.naturalHeight : 0), 0)
        if (decodedPixels + image.naturalWidth * image.naturalHeight > MAX_RASTER_PIXELS) {
          entry.issue = 'The project exceeds the decoded asset pixel limit.'
        } else entry.image = image
      }, error => {
        entry.issue = error instanceof Error ? error.message : 'Image could not be decoded.'
      })
      this.images.set(asset.id, entry)
      return entry.task
    }))
  }

  problem(key: string) { return this.images.get(key)?.issue }

  private raster(key: string, create: () => Raster) {
    let raster = this.rasters.get(key)
    if (!raster) {
      raster = create()
      const pixels = raster.canvas.width * raster.canvas.height
      while (this.rasterPixels + pixels > MAX_RASTER_PIXELS / 2 || this.rasters.size >= 192) {
        const oldest = this.rasters.entries().next().value
        if (!oldest) break
        this.rasterPixels -= oldest[1].canvas.width * oldest[1].canvas.height
        this.rasters.delete(oldest[0])
      }
      this.rasters.set(key, raster)
      this.rasterPixels += pixels
    }
    return raster
  }

  image(element: ImageElement, frame: number) {
    const image = this.images.get(element.asset)?.image
    if (!image) return null
    const { w, h, columns, rows } = element
    const cellWidth = Math.floor(image.naturalWidth / columns)
    const cellHeight = Math.floor(image.naturalHeight / rows)
    if (cellWidth < 1 || cellHeight < 1 || frame >= columns * rows) return null
    return this.raster(JSON.stringify(['image', element.asset, frame, w, h, columns, rows]), () => {
      const pair = createCanvas(w, h)
      pair.context.drawImage(image, (frame % columns) * cellWidth, Math.floor(frame / columns) * cellHeight,
        cellWidth, cellHeight, 0, 0, w, h)
      return finishRaster(pair)
    })
  }

  bar(element: BarElement, fill: boolean) {
    const textureId = fill ? element.fill : element.empty
    const texture = textureId ? this.images.get(textureId)?.image : undefined
    const { w, h, border, bg, color } = element
    const width = fill ? w - 2 : w
    const height = fill ? h - 2 : h
    return this.raster(JSON.stringify(['bar', fill, Boolean(texture), textureId, width, height, border, bg, color]), () => {
      const pair = createCanvas(width, height)
      const { context } = pair
      if (!fill) {
        context.fillStyle = border
        context.fillRect(0, 0, w, h)
        context.clearRect(1, 1, w - 2, h - 2)
      }
      const inset = fill ? 0 : 1
      if (texture) context.drawImage(texture, inset, inset, w - 2, h - 2)
      else {
        context.fillStyle = fill ? color : bg
        context.fillRect(inset, inset, w - 2, h - 2)
      }
      return finishRaster(pair)
    })
  }
}

export async function encodePng(canvas: HTMLCanvasElement) {
  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(value =>
    value ? resolve(value) : reject(new Error('PNG encoding failed.')), 'image/png'))
  return new Uint8Array(await blob.arrayBuffer())
}
