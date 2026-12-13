import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent, WheelEvent as ReactWheelEvent } from 'react'
import { AssetCache } from '../engine/assets'
import { clamp, contains, editorToGui, fromPoints, guiAnchor, guiSize, integerOffset, intersects, snapRect, union } from '../engine/geometry'
import type { Point, Rect, Size, Viewport as ViewportModel } from '../engine/geometry'
import { assembleScene, paintScene } from '../engine/scene'
import type { SceneItem } from '../engine/scene'
import type { Simulation } from '../engine/simulation'
import { useEditor } from '../model/editor'
import type { Hud } from '../model/project'
import { Icon } from './Icon'
import { Toggle } from './Fields'

export type ViewOptions = {
  preset: string; custom: ViewportModel; zoom: number; scene: 'world' | 'dark' | 'light';
  grid: boolean; gridSnap: boolean; step: number; smart: boolean; clean: boolean; pixel: boolean;
  vanilla: boolean; rulers: boolean; compare: boolean; pan: boolean;
}

export const viewDefaults: ViewOptions = {
  preset: '480,270', custom: { framebuffer: { width: 1920, height: 1080 }, guiScale: 3 },
  zoom: 1, scene: 'world', grid: true, gridSnap: false, step: 10, smart: true, clean: false,
  pixel: false, vanilla: true, rulers: true, compare: false, pan: false,
}

const presets: [string, string][] = [
  ['480,270', '480 × 270'], ['640,360', '640 × 360'], ['320,180', '320 × 180'],
  ['480,360', '480 × 360 (4:3)'], ['640,270', '640 × 270 (wide)'], ['custom', 'Custom framebuffer'],
]

export function selectedViewport(options: ViewOptions): ViewportModel {
  if (options.preset === 'custom') return options.custom
  const [width, height] = options.preset.split(',').map(Number)
  return { guiScale: 3, framebuffer: { width: width * 3, height: height * 3 } }
}

type Props = {
  hud: Hud; cache: AssetCache; assetRevision: number; simulation: Simulation;
  options: ViewOptions; update: (patch: Partial<ViewOptions>) => void;
  tick: number; status: string; onYaml: () => void;
}
type Gesture =
  | { kind: 'move'; pointer: number; start: Point; boxes: Rect[]; positions: Map<string, Point> }
  | { kind: 'box'; pointer: number; start: Point; additive: string[] }
  | { kind: 'pan'; pointer: number; start: Point; initial: Point }

function useFit(stage: React.RefObject<HTMLDivElement | null>, size: Size, rulers: boolean) {
  const [available, setAvailable] = useState<Size>({ width: 100, height: 100 })
  useLayoutEffect(() => {
    if (!stage.current) return
    const observer = new ResizeObserver(([entry]) => {
      setAvailable({ width: entry.contentRect.width, height: entry.contentRect.height })
    })
    observer.observe(stage.current)
    return () => observer.disconnect()
  }, [stage])
  const margin = rulers ? 20 : 0
  return Math.max(.04, Math.min((available.width - margin) / size.width, (available.height - margin) / size.height, 1200 / size.width))
}

export function Viewport({ hud, cache, assetRevision, simulation, options, update, tick, status, onYaml }: Props) {
  const stage = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const selection = useEditor(state => state.selection)
  const [viewOpen, setViewOpen] = useState(false)
  const [pan, setPan] = useState<Point>({ x: 0, y: 0 })
  const [cursor, setCursor] = useState<Point | null>(null)
  const [draft, setDraft] = useState<Point | null>(null)
  const [marquee, setMarquee] = useState<Rect | null>(null)
  const [guides, setGuides] = useState<ReturnType<typeof snapRect>['guides']>([])
  const gesture = useRef<Gesture | null>(null)
  const movement = useRef<Point | null>(null)
  const boxRef = useRef<Rect | null>(null)
  const pointers = useRef(new Map<number, Point>())
  const pinch = useRef<{ distance: number; zoom: number } | null>(null)
  const viewport = useMemo(() => selectedViewport(options), [options])
  const dimensions = guiSize(viewport)
  const fit = useFit(stage, dimensions, options.rulers)
  const scale = fit * options.zoom
  const baseline = useMemo(() => assembleScene(hud, viewport, cache, simulation, tick),
    [hud, viewport, cache, simulation, tick, assetRevision])
  const preview = useMemo(() => {
    if (!draft || gesture.current?.kind !== 'move') return baseline
    const positions = gesture.current.positions
    return assembleScene({ ...hud, elements: hud.elements.map(element => positions.has(element.id)
      ? { ...element, x: integerOffset(element.x + draft.x), y: integerOffset(element.y + draft.y) } : element) },
    viewport, cache, simulation, tick)
  }, [baseline, draft, hud, viewport, cache, simulation, tick])

  useEffect(() => {
    if (!canvas.current) return
    const ratio = options.pixel ? 1 : Math.min(4, Math.max(1, Math.floor(4096 / Math.max(dimensions.width, dimensions.height))),
      Math.max(1, Math.ceil(scale * (window.devicePixelRatio || 1))))
    paintScene(canvas.current, dimensions, ratio, guiAnchor(hud.anchor, dimensions), preview, {
      selection, background: options.scene, grid: options.grid ? options.step : 0,
      clean: options.clean, vanilla: options.vanilla, guides, marquee,
    })
  }, [dimensions.width, dimensions.height, scale, hud.anchor, preview, selection, options, guides, marquee])

  const fromPointer = (event: ReactPointerEvent<HTMLCanvasElement>) => editorToGui(
    { x: event.clientX, y: event.clientY }, event.currentTarget.getBoundingClientRect(), dimensions,
  )
  function resetGesture() {
    gesture.current = null
    movement.current = null
    boxRef.current = null
    setDraft(null)
    setMarquee(null)
    setGuides([])
  }
  function pointerDown(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (event.button !== 0 && event.button !== 1) return
    const screen = { x: event.clientX, y: event.clientY }
    pointers.current.set(event.pointerId, screen)
    event.currentTarget.setPointerCapture(event.pointerId)
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()]
      resetGesture()
      pinch.current = { distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), zoom: options.zoom }
      return
    }
    if (options.pan || event.button === 1) {
      gesture.current = { kind: 'pan', pointer: event.pointerId, start: screen, initial: pan }
      return
    }
    if (options.clean) return
    const start = fromPointer(event)
    const reverse = [...baseline].reverse()
    const hitTest = (item: SceneItem, pad: number) => contains(item.box, start, pad)
    const hit = reverse.find(item => hitTest(item, 0))
      ?? reverse.find(item => hitTest(item, event.pointerType === 'touch' ? Math.min(15, 10 / scale) : 3))
    const editor = useEditor.getState()
    if (!hit) {
      const additive = event.shiftKey ? editor.selection : []
      editor.select(additive)
      gesture.current = { kind: 'box', pointer: event.pointerId, start, additive }
      return
    }
    const key = hit.element.id
    const keys = event.shiftKey
      ? editor.selection.includes(key) ? editor.selection.filter(item => item !== key) : [...editor.selection, key]
      : editor.selection.includes(key) ? editor.selection : [key]
    editor.select(keys)
    const movable = baseline.filter(item => keys.includes(item.element.id) && !item.element.locked)
    if (!hit.element.locked && movable.length && keys.includes(key)) {
      gesture.current = { kind: 'move', pointer: event.pointerId, start, boxes: movable.map(item => item.box),
        positions: new Map(movable.map(({ element }) => [element.id, { x: element.x, y: element.y }])) }
    }
  }
  function pointerMove(event: ReactPointerEvent<HTMLCanvasElement>) {
    const point = fromPointer(event)
    setCursor(point)
    if (pointers.current.has(event.pointerId)) pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
    if (pinch.current && pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()]
      update({ zoom: clamp(pinch.current.zoom * Math.hypot(a.x - b.x, a.y - b.y) / pinch.current.distance, .25, 4) })
      return
    }
    const state = gesture.current
    if (!state || event.pointerId !== state.pointer) return
    if (state.kind === 'pan') {
      setPan({ x: state.initial.x + event.clientX - state.start.x, y: state.initial.y + event.clientY - state.start.y })
    } else if (state.kind === 'box') {
      const box = fromPoints(point, state.start)
      if (Math.max(box.width, box.height) * scale >= 3) {
        boxRef.current = box
        setMarquee(box)
      }
    } else {
      const x = point.x - state.start.x
      const y = point.y - state.start.y
      if (!movement.current && Math.hypot(x, y) * scale < 2) return
      const bounds = union(state.boxes)
      const target = { ...bounds, x: bounds.x + x, y: bounds.y + y }
      const fixed = baseline.filter(item => !state.positions.has(item.element.id)).map(item => item.box)
      const snap = event.altKey ? { x: 0, y: 0, guides: [] }
        : snapRect(target, fixed, dimensions, options.gridSnap ? options.step : 0, Math.min(8, 6 / scale), options.smart)
      const delta = { x: Math.round(x + snap.x), y: Math.round(y + snap.y) }
      movement.current = delta
      setDraft(delta)
      setGuides(snap.guides)
    }
  }
  function finish(event: ReactPointerEvent<HTMLCanvasElement>, cancel = false) {
    pointers.current.delete(event.pointerId)
    if (pinch.current) { if (pointers.current.size < 2) pinch.current = null; return }
    const state = gesture.current
    if (!state || state.pointer !== event.pointerId) return
    const editor = useEditor.getState()
    const delta = movement.current
    if (!cancel && state.kind === 'move' && delta && (delta.x || delta.y)) {
      editor.edit((_project, draftHud) => {
        for (const element of draftHud.elements) {
          const start = state.positions.get(element.id)
          if (start && !element.locked) {
            element.x = integerOffset(start.x + delta.x)
            element.y = integerOffset(start.y + delta.y)
          }
        }
      })
    } else if (!cancel && state.kind === 'box' && boxRef.current) {
      const box = boxRef.current
      editor.select([...new Set([...state.additive, ...baseline.filter(item => intersects(box, item.box)).map(item => item.element.id)])])
    }
    resetGesture()
  }
  function wheel(event: ReactWheelEvent) {
    if (event.ctrlKey || event.metaKey) update({ zoom: clamp(options.zoom * Math.exp(-event.deltaY / 500), .25, 4) })
    else if (options.pan) setPan(point => ({ x: point.x - event.deltaX, y: point.y - event.deltaY }))
  }
  const selected = hud.elements.find(element => element.id === selection[0])
  return <section className="workspace" aria-label="HUD workspace">
    <div className="preview-panel">
      <div className="toolbar">
        <h1><Icon name="viewport" /> HUD preview</h1>
        <div className="view-selects">
          <select aria-label="Preview background" value={options.scene}
            onChange={event => update({ scene: event.currentTarget.value as ViewOptions['scene'] })}>
            <option value="world">Minecraft mockup</option><option value="dark">Dark</option><option value="light">Light</option>
          </select>
          <select aria-label="GUI resolution" value={options.preset} onChange={event => {
            update({ preset: event.currentTarget.value }); setPan({ x: 0, y: 0 })
          }}>
            {presets.map(([value, label]) => <option value={value} key={value}>{label}</option>)}
          </select>
        </div>
        <div className="viewport-actions">
          <button className="icon-button" aria-label="View settings" title="View settings" aria-expanded={viewOpen}
            onClick={() => setViewOpen(!viewOpen)}><Icon name="sliders" /></button>
          <button className="action" onClick={onYaml}><Icon name="code" /> YAML</button>
        </div>
        {(viewOpen || options.preset === 'custom') && <div className="view-extra">
          {options.preset === 'custom' && <div className="view-toggles">
            <label>Framebuffer W <input aria-label="Framebuffer width" type="number" min={1} max={16384}
              value={options.custom.framebuffer.width} onChange={event => {
                const width = event.currentTarget.valueAsNumber
                if (width > 0 && width <= 16384 && Math.ceil(width / options.custom.guiScale) <= 4096) {
                  update({ custom: { ...options.custom, framebuffer: { ...options.custom.framebuffer, width } } })
                }
              }} /></label>
            <label>H <input aria-label="Framebuffer height" type="number" min={1} max={16384}
              value={options.custom.framebuffer.height} onChange={event => {
                const height = event.currentTarget.valueAsNumber
                if (height > 0 && height <= 16384 && Math.ceil(height / options.custom.guiScale) <= 4096) {
                  update({ custom: { ...options.custom, framebuffer: { ...options.custom.framebuffer, height } } })
                }
              }} /></label>
            <label>GUI scale <input aria-label="GUI scale" type="number" min={1} max={64}
              value={options.custom.guiScale} onChange={event => {
                const guiScale = Math.round(event.currentTarget.valueAsNumber)
                if (guiScale > 0 && guiScale <= 64 && Math.ceil(Math.max(options.custom.framebuffer.width, options.custom.framebuffer.height) / guiScale) <= 4096) {
                  update({ custom: { ...options.custom, guiScale } })
                }
              }} /></label>
          </div>}
          {viewOpen && <div className="view-toggles">
            <Toggle label="Grid" checked={options.grid} onChange={grid => update({ grid })} />
            <Toggle label="Smart snap" checked={options.smart} onChange={smart => update({ smart })} />
            <Toggle label="Grid snap" checked={options.gridSnap} onChange={gridSnap => update({ gridSnap })} />
            <label>Spacing <input aria-label="Grid spacing" type="number" min={2} max={200} value={options.step}
              onChange={event => { const step = Math.round(event.currentTarget.valueAsNumber); if (step >= 2 && step <= 200) update({ step }) }} /></label>
            <Toggle label="Rulers" checked={options.rulers} onChange={rulers => update({ rulers })} />
            <Toggle label="Clean view" checked={options.clean} onChange={clean => update({ clean })} />
            <Toggle label="Pixel view" checked={options.pixel} onChange={pixel => update({ pixel })} />
            <Toggle label="Vanilla HUD" checked={options.vanilla} onChange={vanilla => update({ vanilla })} />
            <Toggle label="Compare 4:3" checked={options.compare} onChange={compare => update({ compare })} />
            <Toggle label="Pan tool" checked={options.pan} onChange={pan => update({ pan })} />
            <label>Zoom <input aria-label="Zoom" type="range" min={25} max={400} step={5}
              value={Math.round(options.zoom * 100)} onChange={event => update({ zoom: Number(event.currentTarget.value) / 100 })} /></label>
            <button onClick={() => { update({ zoom: 1 }); setPan({ x: 0, y: 0 }) }}>Fit</button>
          </div>}
        </div>}
      </div>
      <div className={`stage-row${options.compare ? ' compare' : ''}`}>
        <div className="stage" ref={stage}>
          <div className="viewport" style={{ width: dimensions.width * scale, height: dimensions.height * scale,
            transform: `translate(${pan.x}px, ${pan.y}px)` }}>
            {options.rulers && <>
              <div className="ruler ruler-x" aria-hidden="true"><span>0</span><span>{dimensions.width / 2}</span><span>{dimensions.width}</span></div>
              <div className="ruler ruler-y" aria-hidden="true"><span>0</span><span>{dimensions.height / 2}</span><span>{dimensions.height}</span></div>
            </>}
            <canvas ref={canvas} aria-label="HUD preview" tabIndex={0}
              className={`${options.pixel ? 'pixel-preview' : ''} ${options.pan ? 'panning' : ''}`}
              onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={event => finish(event)}
              onPointerCancel={event => finish(event, true)} onLostPointerCapture={event => finish(event, true)}
              onPointerLeave={() => setCursor(null)} onWheel={wheel} />
          </div>
        </div>
        {options.compare && <Comparison hud={hud} cache={cache} simulation={simulation} tick={tick} options={options} revision={assetRevision} />}
      </div>
      <div className="status">
        <span>{selection.length > 1 ? `${selection.length} selected` : selected ? `X ${selected.x}  Y ${selected.y}`
          : cursor ? `X ${Math.round(cursor.x)}  Y ${Math.round(cursor.y)}` : `Anchor ${hud.anchor.join('%, ')}%`}</span>
        <span>{dimensions.width} × {dimensions.height} GUI · Scale {viewport.guiScale} · {Math.round(scale * 100)}%</span>
        <span className="validation-status"><i className="status-dot" aria-hidden="true" />{status}</span>
      </div>
    </div>
  </section>
}

function Comparison({ hud, cache, simulation, tick, options, revision }: {
  hud: Hud; cache: AssetCache; simulation: Simulation; tick: number; options: ViewOptions; revision: number;
}) {
  const viewport = { framebuffer: { width: 1440, height: 1080 }, guiScale: 3 }
  const dimensions = guiSize(viewport)
  const stage = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const scale = useFit(stage, dimensions, false)
  useEffect(() => {
    if (!canvas.current) return
    paintScene(canvas.current, dimensions, 1, guiAnchor(hud.anchor, dimensions),
      assembleScene(hud, viewport, cache, simulation, tick), {
        selection: [], clean: true, grid: 0, guides: [], marquee: null, background: options.scene, vanilla: options.vanilla,
      })
  }, [hud, cache, simulation, tick, options.scene, options.vanilla, revision])
  return <div className="stage comparison" ref={stage}>
    <span>480 × 360 GUI</span>
    <div className="viewport" style={{ width: dimensions.width * scale, height: dimensions.height * scale }}>
      <canvas ref={canvas} aria-label="4:3 comparison preview" className="pixel-preview" />
    </div>
  </div>
}
