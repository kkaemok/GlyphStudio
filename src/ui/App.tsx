import { useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react'
import { AssetCache, imageFile } from '../engine/assets'
import { exportZip, generateProject } from '../engine/export'
import { guiSize } from '../engine/geometry'
import { importGlyphZip } from '../engine/import'
import { defaultSimulation } from '../engine/simulation'
import { currentHud, duplicateSelected, moveSelection, removeSelected, useEditor } from '../model/editor'
import { MAX_PROJECT_BYTES, fileId, makeImage } from '../model/project'
import type { Asset } from '../model/project'
import { encodeProject, readProject } from '../model/serialization'
import { restoreProject, saveProject } from '../model/storage'
import { validateProject } from '../model/validation'
import { Icon } from './Icon'
import type { IconName } from './Icon'
import { Inspector } from './Inspector'
import { Assets, Layers, ProjectPanel, SimulationPanel, Tool } from './Panels'
import { Viewport, selectedViewport, viewDefaults } from './Viewport'
import type { ViewOptions } from './Viewport'

type Left = 'layers' | 'assets' | 'project'
type Right = 'inspector' | 'simulation'
type Picker = { type: 'add'; createLayer: boolean } | { type: 'replace'; id: string }
  | { type: 'assign'; element: string; field: 'asset' | 'fill' | 'empty' }
type Modal = 'yaml' | 'validation' | 'import'

function download(blob: Blob, filename: string) {
  const link = document.createElement('a')
  const url = URL.createObjectURL(blob)
  link.href = url
  link.download = filename
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 15000)
}

function menuButton<T extends string>(key: T, label: string, icon: IconName, current: T, select: (key: T) => void) {
  return <button key={key} aria-pressed={current === key} onClick={() => select(key)}><Icon name={icon} />{label}</button>
}

function useProjectRecovery(notify: (message: string) => void) {
  const [status, setStatus] = useState('Recovering project')
  const notifyRef = useRef(notify)
  notifyRef.current = notify
  useEffect(() => {
    let live = true
    let unsubscribe: (() => void) | undefined
    let queue = Promise.resolve()
    const initial = useEditor.getState().project
    restoreProject().then(project => {
      if (!live) return
      if (project && useEditor.getState().project === initial) {
        useEditor.setState({ project, hudId: project.huds[0].id, selection: [], past: [], future: [] })
      }
      setStatus(project ? 'Recovered locally' : 'Local workspace')
    }).catch(() => {
      if (live) { setStatus('Recovery unavailable'); notifyRef.current('Could not recover the locally saved project.') }
    }).finally(() => {
      if (!live) return
      unsubscribe = useEditor.subscribe((state, previous) => {
        if (state.project === previous.project) return
        setStatus('Saving locally')
        queue = queue.then(() => saveProject(state.project)).then(() => {
          if (live && state.project === useEditor.getState().project) setStatus('Saved locally')
        }).catch(() => {
          if (live) setStatus('Local save failed')
        })
      })
    })
    return () => { live = false; unsubscribe?.() }
  }, [])
  return status
}

export function App() {
  const project = useEditor(state => state.project)
  const hud = useEditor(currentHud)
  const history = useEditor(state => state.past.length)
  const future = useEditor(state => state.future.length)
  const edit = useEditor(state => state.edit)
  const [cache] = useState(() => new AssetCache())
  const [assetRevision, setAssetRevision] = useState(0)
  const [options, setOptions] = useState<ViewOptions>(viewDefaults)
  const [sim, setSim] = useState(defaultSimulation)
  const [tick, setTick] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [left, setLeft] = useState<Left>('layers')
  const [right, setRight] = useState<Right>('inspector')
  const [mobile, setMobile] = useState<Left | Right>('layers')
  const [leftWidth, setLeftWidth] = useState(241)
  const [rightWidth, setRightWidth] = useState(292)
  const [hidden, setHidden] = useState({ left: false, right: false })
  const [light, setLight] = useState(() => {
    try { return localStorage.getItem('glyph-studio-theme') === 'light' } catch { return false }
  })
  const [modal, setModal] = useState<Modal | null>(null)
  const [activePath, setActivePath] = useState('')
  const [toast, setToast] = useState('')
  const [warnings, setWarnings] = useState<string[]>([])
  const [exporting, setExporting] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const assetFile = useRef<HTMLInputElement>(null)
  const picker = useRef<Picker>({ type: 'add', createLayer: true })
  const dialog = useRef<HTMLDialogElement>(null)
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const importBusy = useRef(false)
  const viewport = selectedViewport(options)
  const size = guiSize(viewport)

  function notify(message: string) {
    if (toastTimer.current) clearTimeout(toastTimer.current)
    setToast(message)
    toastTimer.current = setTimeout(() => setToast(''), 3800)
  }
  const saveStatus = useProjectRecovery(notify)

  useEffect(() => {
    let live = true
    cache.sync(project.assets).then(() => { if (live) setAssetRevision(value => value + 1) })
    return () => { live = false }
  }, [cache, project.assets])

  useEffect(() => {
    document.body.classList.toggle('light', light)
    try { localStorage.setItem('glyph-studio-theme', light ? 'light' : 'dark') } catch { /* Private storage may be unavailable. */ }
  }, [light])

  useEffect(() => {
    if (!playing) return
    const timer = setInterval(() => setTick(value => (value + 1) % 12000), 50)
    return () => clearInterval(timer)
  }, [playing])

  useEffect(() => {
    const element = dialog.current
    if (modal && !element?.open) element?.showModal()
    else if (!modal && element?.open) element.close()
  }, [modal])

  useEffect(() => {
    function keyboard(event: KeyboardEvent) {
      if (event.target instanceof HTMLElement && event.target.matches('input,select,textarea,[contenteditable=true]')) return
      if (dialog.current?.open) return
      const state = useEditor.getState()
      const command = event.ctrlKey || event.metaKey
      const key = event.key.toLowerCase()
      if (command && ['z', 'y', 'c', 'v', 'd', 'a'].includes(key)) {
        event.preventDefault()
        if (key === 'z') (event.shiftKey ? state.redo : state.undo)()
        if (key === 'y') state.redo()
        if (key === 'c') state.copy()
        if (key === 'v') state.paste()
        if (key === 'd') duplicateSelected()
        if (key === 'a') state.select(currentHud(state).elements.filter(element => element.visible).map(element => element.id))
      } else if (key === 'delete') {
        event.preventDefault()
        removeSelected()
      } else {
        const step = event.shiftKey ? 10 : 1
        if (key === 'arrowleft' || key === 'arrowright' || key === 'arrowup' || key === 'arrowdown') {
          event.preventDefault()
          moveSelection(key === 'arrowleft' ? -step : key === 'arrowright' ? step : 0,
            key === 'arrowup' ? -step : key === 'arrowdown' ? step : 0)
        }
      }
    }
    window.addEventListener('keydown', keyboard)
    return () => window.removeEventListener('keydown', keyboard)
  }, [])

  const problems = useMemo(() => {
    const issues = validateProject(project, false)
    for (const asset of project.assets) {
      const message = cache.problem(asset.id)
      if (message) issues.push({ severity: 'error', message: `${asset.name}: ${message}` })
    }
    return issues
  }, [project, cache, assetRevision])
  const errors = problems.filter(problem => problem.severity === 'error').length
  const status = errors ? `${errors} export ${errors === 1 ? 'error' : 'errors'}`
    : problems.length ? `${problems.length} ${problems.length === 1 ? 'warning' : 'warnings'}` : 'Ready to export'
  const yaml = useMemo(() => {
    if (modal !== 'yaml') return { documents: {}, error: '' }
    try { return { documents: generateProject(project, cache).documents, error: '' } }
    catch (error) { return { documents: {}, error: error instanceof Error ? error.message : 'Could not generate YAML.' } }
  }, [project, cache, modal, assetRevision])
  const paths = Object.keys(yaml.documents)
  const path = paths.includes(activePath) ? activePath : paths[0]

  async function openProject(selected: File) {
    try {
      const loaded = selected.name.toLowerCase().endsWith('.zip')
        ? await importGlyphZip(selected, project.disableLegacyOffset)
        : { project: await readProject(selected), warnings: [] }
      const serious = validateProject(loaded.project, false).filter(issue => issue.message.startsWith('Duplicate'))
      if (serious.length) throw new Error(serious[0].message)
      useEditor.getState().open(loaded.project)
      if (loaded.warnings.length) { setWarnings(loaded.warnings); setModal('import') }
      notify('Project opened')
    } catch (error) { notify(error instanceof Error ? error.message : 'Could not open this project.') }
  }

  async function importAssets(files: FileList | File[], target: Picker) {
    if (importBusy.current || !files.length) return
    const current = useEditor.getState()
    const adding = target.type === 'add'
    if (adding && current.project.assets.length + files.length > 200) { notify('A project can contain at most 200 assets.'); return }
    if (adding && target.createLayer && currentHud(current).elements.length + files.length > 200) {
      notify('A HUD can contain at most 200 elements.'); return
    }
    const existingBytes = current.project.assets.reduce((sum, asset) => sum + asset.src.length, 0)
    if (existingBytes + Array.from(files).reduce((sum, file) => sum + Math.ceil(file.size * 4 / 3), 0) > MAX_PROJECT_BYTES) {
      notify('These assets would exceed the project size limit.')
      return
    }
    importBusy.current = true
    try {
      const imported: Asset[] = []
      for (const file of Array.from(files).slice(0, adding ? files.length : 1)) {
        imported.push(await imageFile(file, target.type === 'replace' ? target.id : undefined))
      }
      const elements = adding && target.createLayer ? imported.map(makeImage) : []
      const latest = useEditor.getState()
      if (!latest.project.huds.some(item => item.id === current.hudId)) throw new Error('The original HUD is no longer open.')
      latest.edit((draft, hud) => {
        const originalHud = draft.huds.find(item => item.id === current.hudId) ?? hud
        if (target.type === 'replace') {
          draft.assets = draft.assets.map(asset => asset.id === target.id ? imported[0] : asset)
        } else if (target.type === 'assign') {
          const element = originalHud.elements.find(item => item.id === target.element && !item.locked)
          if (element?.type === 'image' && target.field === 'asset') element.asset = imported[0].id
          else if (element?.type === 'bar' && target.field !== 'asset') element[target.field] = imported[0].id
          else return
          draft.assets.push(imported[0])
        } else {
          draft.assets.push(...imported)
          originalHud.elements.push(...elements)
        }
      }, elements.length ? elements.map(element => element.id) : undefined)
      notify(imported.length === 1 ? 'Asset imported' : `${imported.length} assets imported`)
    } catch (error) { notify(error instanceof Error ? error.message : 'Could not import image.') }
    finally { importBusy.current = false }
  }

  function pick(target: Picker) {
    picker.current = target
    if (assetFile.current) {
      assetFile.current.multiple = target.type === 'add'
      assetFile.current.click()
    }
  }

  async function exportProject() {
    setExporting(true)
    try {
      const bytes = await exportZip(project, cache)
      download(new Blob([new Uint8Array(bytes)], { type: 'application/zip' }), `${fileId(project.name)}-glyph.zip`)
      notify('Glyph ZIP exported')
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Export failed.')
    } finally { setExporting(false) }
  }

  function setPanelWidth(side: LeftResize, width: number) {
    const update = side === 'left' ? setLeftWidth : setRightWidth
    update(Math.max(175, Math.min(side === 'left' ? 380 : 440, width)))
  }
  function resize(event: ReactPointerEvent<HTMLDivElement>, side: LeftResize) {
    const start = event.clientX
    const initial = side === 'left' ? leftWidth : rightWidth
    const target = event.currentTarget
    target.setPointerCapture(event.pointerId)
    function move(next: PointerEvent) {
      const delta = next.clientX - start
      setPanelWidth(side, initial + (side === 'left' ? delta : -delta))
    }
    target.addEventListener('pointermove', move)
    target.addEventListener('lostpointercapture', () => target.removeEventListener('pointermove', move), { once: true })
  }
  function resizeWithKey(event: ReactKeyboardEvent, side: LeftResize) {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    event.stopPropagation()
    const width = side === 'left' ? leftWidth : rightWidth
    const delta = event.key === 'ArrowLeft' ? -10 : 10
    setPanelWidth(side, width + (side === 'left' ? delta : -delta))
  }
  function panel<T extends Left | Right>(value: T, update: (value: T) => void) { update(value); setMobile(value) }
  const explorer = { hud, project, size, pickAssets: (createLayer: boolean, replaceId?: string) =>
    pick(replaceId ? { type: 'replace', id: replaceId } : { type: 'add', createLayer }),
  importFiles: (assets: FileList | File[], createLayer: boolean) => { void importAssets(assets, { type: 'add', createLayer }) } }
  const activeLeft = (name: Left) => left === name || mobile === name
  const activeRight = (name: Right) => right === name || mobile === name
  const layoutStyle = { '--rail': `${leftWidth}px`, '--inspector': `${rightWidth}px` } as CSSProperties

  return <div className="app" style={layoutStyle}>
    <header className="masthead">
      <div className="brand"><svg className="brand-mark" viewBox="0 0 28 28" aria-hidden="true"><path d="M2 2h24v5H7v14h14v-5h-7v-5h12v15H2z" /></svg>
        <strong>Glyph Studio</strong></div>
      <div className="project-field"><label htmlFor="project-name">Project</label><span className="breadcrumb-slash" aria-hidden="true">/</span>
        <input id="project-name" aria-label="Project name" spellCheck={false} value={project.name} maxLength={200}
          onChange={event => { const name = event.currentTarget.value; edit(draft => { draft.name = name }) }} /></div>
      <div className="header-actions">
        <div className="history-actions"><Tool name="undo" label="Undo" disabled={!history} action={() => useEditor.getState().undo()} />
          <Tool name="redo" label="Redo" disabled={!future} action={() => useEditor.getState().redo()} /></div>
        <button className="action" aria-label="Open project" onClick={() => file.current?.click()}><Icon name="folder" /><span>Open</span></button>
        <button className="action" aria-label="Save project" onClick={() => download(new Blob([encodeProject(project)], { type: 'application/json' }),
          `${fileId(project.name)}.glyph.json`)}><Icon name="save" /><span>Save</span></button>
        <Tool name={light ? 'moon' : 'sun'} label={light ? 'Switch to dark theme' : 'Switch to light theme'} action={() => setLight(!light)} />
        <button className="primary action" disabled={exporting} onClick={exportProject}><Icon name="download" /><span>{exporting ? 'Exporting…' : 'Export ZIP'}</span></button>
      </div>
      <input ref={file} type="file" accept=".json,.zip" aria-label="Project file" hidden onChange={event => {
        const selected = event.currentTarget.files?.[0]
        if (selected) void openProject(selected)
        event.currentTarget.value = ''
      }} />
      <input ref={assetFile} type="file" accept="image/png,image/jpeg,image/webp" aria-label="Image files" hidden
        onChange={event => {
          const files = Array.from(event.currentTarget.files ?? [])
          if (files.length) void importAssets(files, picker.current)
          event.currentTarget.value = ''
        }} />
    </header>
    <main data-mobile-tab={mobile} data-left-panel={left} data-right-panel={right}
      className={`${hidden.left ? 'hide-left' : ''} ${hidden.right ? 'hide-right' : ''}`}>
      <aside className="side left" aria-label="Project explorer">
        <nav className="side-nav left-nav" aria-label="Project panels">
          {menuButton('layers', 'Layers', 'layers', left, value => panel(value, setLeft))}
          {menuButton('assets', 'Assets', 'image', left, value => panel(value, setLeft))}
          {menuButton('project', 'Project', 'folder', left, value => panel(value, setLeft))}
        </nav>
        {activeLeft('layers') && <div className="side-content" data-panel-content="layers"><Layers {...explorer} /></div>}
        {activeLeft('assets') && <div className="side-content" data-panel-content="assets"><Assets {...explorer} /></div>}
        {activeLeft('project') && <div className="side-content" data-panel-content="project"><ProjectPanel {...explorer} /></div>}
        <div className="rail-footer"><i className="status-dot" aria-hidden="true" />{saveStatus}</div>
        <div className="resize-handle left-resize" role="separator" aria-orientation="vertical" aria-label="Resize explorer"
          aria-valuemin={175} aria-valuemax={380} aria-valuenow={leftWidth} tabIndex={0}
          onPointerDown={event => resize(event, 'left')} onKeyDown={event => resizeWithKey(event, 'left')} />
      </aside>
      <Viewport hud={hud} cache={cache} assetRevision={assetRevision} simulation={sim} options={options}
        update={patch => setOptions(value => ({ ...value, ...patch }))} tick={tick} status={status} onYaml={() => setModal('yaml')} />
      <nav className="mobile-tabs" aria-label="Editor panels">
        {menuButton('layers', 'Layers', 'layers', mobile, setMobile)}
        {menuButton('assets', 'Assets', 'image', mobile, setMobile)}
        {menuButton('inspector', 'Inspector', 'sliders', mobile, setMobile)}
        {menuButton('simulation', 'Simulate', 'simulate', mobile, setMobile)}
        {menuButton('project', 'Project', 'folder', mobile, setMobile)}
      </nav>
      <aside className="side right" aria-label="Element tools">
        <nav className="side-nav" aria-label="Element panels">
          {menuButton('inspector', 'Inspector', 'sliders', right, value => panel(value, setRight))}
          {menuButton('simulation', 'Simulate', 'simulate', right, value => panel(value, setRight))}
        </nav>
        {activeRight('inspector') && <div className="side-content" data-panel-content="inspector">
          <Inspector hud={hud} assets={project.assets} size={size} viewport={viewport} cache={cache} tick={tick}
            simulation={sim} upload={target => pick({ type: 'assign', ...target })} /></div>}
        {activeRight('simulation') && <div className="side-content" data-panel-content="simulation">
          <SimulationPanel values={sim} update={patch => setSim(value => ({ ...value, ...patch }))} tick={tick}
            setTick={setTick} playing={playing} setPlaying={setPlaying} /></div>}
        <div className="resize-handle right-resize" role="separator" aria-orientation="vertical" aria-label="Resize inspector"
          aria-valuemin={175} aria-valuemax={440} aria-valuenow={rightWidth} tabIndex={0}
          onPointerDown={event => resize(event, 'right')} onKeyDown={event => resizeWithKey(event, 'right')} />
      </aside>
    </main>
    <footer>
      <div className="footer-tools">
        <button title="Toggle explorer" aria-pressed={!hidden.left} aria-label="Toggle explorer" onClick={() => setHidden(state => ({ ...state, left: !state.left }))}><Icon name="side" /></button>
        <button title="Toggle inspector" aria-pressed={!hidden.right} aria-label="Toggle inspector" onClick={() => setHidden(state => ({ ...state, right: !state.right }))}><Icon name="side" /></button>
      </div>
      <button className={errors ? 'danger' : ''} onClick={() => setModal('validation')}>Validation{problems.length ? ` (${problems.length})` : ''}</button>
      <span>Glyph · Java HUD</span>
    </footer>
    <dialog ref={dialog} aria-labelledby="dialog-title" onClose={() => setModal(null)}>
      <div className="dialog-head">
        <h2 id="dialog-title">{modal === 'yaml' ? 'Generated configuration' : modal === 'import' ? 'Import notes' : 'Export validation'}</h2>
        <Tool name="close" label="Close dialog" action={() => setModal(null)} />
      </div>
      {modal === 'yaml' && (yaml.error ? <p className="dialog-message">{yaml.error}</p> : <>
        <div className="yaml-tabs" aria-label="Configuration files">{paths.map(item =>
          <button key={item} aria-pressed={item === path} onClick={() => setActivePath(item)}>{item}</button>)}</div>
        <pre id="code" tabIndex={0}>{yaml.documents[path]}</pre>
        <div className="dialog-foot"><button onClick={async () => {
          try { await navigator.clipboard.writeText(yaml.documents[path]); notify('YAML copied') }
          catch { const code = document.getElementById('code'); if (code) window.getSelection()?.selectAllChildren(code) }
        }}>Copy YAML</button></div>
      </>)}
      {modal === 'validation' && <div className="dialog-message">{!problems.length
        ? <p>No project validation errors. Server placeholders and in-game rendering require a server check.</p>
        : <ul>{problems.map((problem, index) => <li key={index}><strong>{problem.severity}: </strong>{problem.message}</li>)}</ul>}</div>}
      {modal === 'import' && <ul className="dialog-message">{warnings.map(warning => <li key={warning}>{warning}</li>)}</ul>}
      {modal && toast && <p className="dialog-notice" role="status">{toast}</p>}
    </dialog>
    {!modal && toast && <div id="toast" role="status">{toast}</div>}
  </div>
}

type LeftResize = 'left' | 'right'
