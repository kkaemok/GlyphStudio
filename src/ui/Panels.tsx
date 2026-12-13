import { useState } from 'react'
import type { Simulation } from '../engine/simulation'
import type { Size } from '../engine/geometry'
import { changeHudAnchor, duplicateSelected, groupSelected, removeSelected, reorderSelected, ungroupSelected, useEditor } from '../model/editor'
import { dongwon, makeBar, makeHud, makeImage, makeText, referencedAssets } from '../model/project'
import type { Element, Hud, Project } from '../model/project'
import { AnchorFields, SelectField, TextField, Toggle } from './Fields'
import { GroupFields } from './Inspector'
import { Icon } from './Icon'
import type { IconName } from './Icon'

type ExplorerProps = {
  hud: Hud; project: Project; size: Size; importFiles: (files: FileList | File[], createLayer: boolean) => void;
  pickAssets: (createLayer: boolean, replaceId?: string) => void;
}

export function Layers({ hud, size, pickAssets }: ExplorerProps) {
  const selection = useEditor(state => state.selection)
  const select = useEditor(state => state.select)
  const edit = useEditor(state => state.edit)
  const clipboard = useEditor(state => state.clipboard)
  const add = (element: Element) => edit((_project, draft) => { draft.elements.push(element) }, [element.id])
  const count = selection.length
  const editable = hud.elements.some(element => selection.includes(element.id) && !element.locked)
  return <div className="layer-panel">
    <div className="rail-label">Elements <span aria-label="Element count">{hud.elements.length}</span></div>
    <div className="layers-list">
      {[...hud.elements].reverse().map(element => {
        const active = selection.includes(element.id)
        return <div className={`layer-row ${active ? 'active' : ''} ${element.visible ? '' : 'is-hidden'}`} key={element.id}>
          <button type="button" className="layer" aria-pressed={active} onClick={event => {
            const multiple = event.shiftKey || event.ctrlKey || event.metaKey
            select(multiple ? active ? selection.filter(key => key !== element.id) : [...selection, element.id]
              : [element.id])
          }}>
            <span className="swatch" style={{ background: element.type === 'image' ? 'var(--faint)' : element.color }} />
            <span className="layer-name" title={element.name}>{element.name}</span><small>{element.type}</small>
          </button>
          <button className="layer-toggle" aria-label={`${element.visible ? 'Hide' : 'Show'} ${element.name}`}
            title={element.visible ? 'Hide layer' : 'Show layer'} onClick={() => edit((_project, draft) => {
              const item = draft.elements.find(item => item.id === element.id)
              if (item) item.visible = !item.visible
            })}><Icon name={element.visible ? 'eye' : 'hidden'} /></button>
          <button className="layer-toggle" aria-label={`${element.locked ? 'Unlock' : 'Lock'} ${element.name}`}
            title={element.locked ? 'Unlock layer' : 'Lock layer'} onClick={() => edit((_project, draft) => {
              const item = draft.elements.find(item => item.id === element.id)
              if (item) item.locked = !item.locked
            })}><Icon name={element.locked ? 'lock' : 'unlock'} /></button>
        </div>
      })}
      {!hud.elements.length && <p className="empty">No layers</p>}
    </div>
    <div className="toolrow layer-actions" aria-label="Layer actions">
      <Tool name="up" label="Move layer forward" disabled={!editable} action={() => reorderSelected(1)} />
      <Tool name="down" label="Move layer backward" disabled={!editable} action={() => reorderSelected(-1)} />
      <Tool name="copy" label="Duplicate layer" disabled={!count} action={duplicateSelected} />
      <Tool name="trash" label="Delete layer" disabled={!editable} action={removeSelected} danger />
    </div>
    <div className="toolrow selection-actions">
      <Tool name="copy" label="Copy selection" disabled={!count} action={() => useEditor.getState().copy()} />
      <Tool name="paste" label="Paste selection" disabled={!clipboard} action={() => useEditor.getState().paste()} />
      <Tool name="group" label="Group selection" disabled={count < 2} action={() => groupSelected(size)} />
      <button disabled={!editable} onClick={() => ungroupSelected(size)}>Ungroup</button>
    </div>
    <div className="rail-label add-label">Add element</div>
    <div className="add-tools">
      <button className="rail-action" onClick={() => add(makeBar())}><Icon name="bar" /><span>Progress bar</span><Icon name="plus" /></button>
      <button className="rail-action" onClick={() => add(makeText())}><Icon name="text" /><span>Text</span><Icon name="plus" /></button>
      <button className="rail-action" onClick={() => pickAssets(true)}><Icon name="image" /><span>Image</span><Icon name="plus" /></button>
    </div>
    {hud.groups.length > 0 && <div className="panel-content">
      <h2 className="section">Layout groups</h2>
      {hud.groups.map(group => <GroupFields key={group.id} group={group} />)}
    </div>}
  </div>
}

export function Tool({ name, label, disabled = false, action, danger = false }: {
  name: IconName; label: string; disabled?: boolean; action: () => void; danger?: boolean;
}) {
  return <button className={`icon-button ${danger ? 'danger' : ''}`} type="button" disabled={disabled}
    aria-label={label} title={label} onClick={action}><Icon name={name} /></button>
}

export function Assets({ project, pickAssets, importFiles }: ExplorerProps) {
  const [dragging, setDragging] = useState(false)
  const usage = referencedAssets(project)
  const edit = useEditor(state => state.edit)
  return <section className="panel-content asset-panel" aria-label="Asset library">
    <h2 className="section">Asset library <span>{project.assets.length}</span></h2>
    <div className={`asset-drop${dragging ? ' dragging' : ''}`}
      onDragOver={event => { event.preventDefault(); setDragging(true) }}
      onDragLeave={() => setDragging(false)}
      onDrop={event => { event.preventDefault(); setDragging(false); importFiles(event.dataTransfer.files, false) }}>
      <button onClick={() => pickAssets(false)}>Import assets</button>
      <p className="small">Drop PNG, JPEG, or WebP files here.</p>
    </div>
    {project.assets.map(asset => <div className="asset-row" key={asset.id}>
      <div className="asset-info"><img alt="" src={asset.src} />
        <div><strong title={asset.name}>{asset.name}</strong><span className="small">
          {asset.width} × {asset.height}{usage.has(asset.id) ? '' : ' · Unused'}</span></div>
      </div>
      <div className="toolrow">
        <button onClick={() => { const element = makeImage(asset); edit((_project, hud) => { hud.elements.push(element) }, [element.id]) }}>Place</button>
        <button onClick={() => pickAssets(false, asset.id)}>Replace</button>
        {!usage.has(asset.id) && <Tool name="trash" label={`Remove unused asset ${asset.name}`} danger
          action={() => edit(draft => { draft.assets = draft.assets.filter(item => item.id !== asset.id) })} />}
      </div>
    </div>)}
  </section>
}

export function ProjectPanel({ project, hud, size }: Pick<ExplorerProps, 'project' | 'hud' | 'size'>) {
  const edit = useEditor(state => state.edit)
  const selectHud = useEditor(state => state.selectHud)
  return <section className="panel-content" aria-label="Project settings">
    <h2 className="section">HUD settings</h2>
    <SelectField label="Active HUD" value={hud.id} options={project.huds.map(item => [item.id, item.name])} onChange={selectHud} />
    <TextField label="HUD identifier" value={hud.name} onChange={name => edit((_project, item) => { item.name = name })} />
    <div className="toolrow">
      <button disabled={project.huds.length >= 30} onClick={() => {
        let number = project.huds.length + 1
        while (project.huds.some(item => item.name === `hud_${number}`)) number += 1
        const next = makeHud(`hud_${number}`)
        edit(draft => { draft.huds.push(next) }, [], next.id)
      }}>New HUD</button>
      <button disabled={project.huds.length <= 1} onClick={() => {
        if (confirm(`Delete HUD "${hud.name}"?`)) edit(draft => { draft.huds = draft.huds.filter(item => item.id !== hud.id) }, [])
      }}>Delete HUD</button>
    </div>
    <AnchorFields value={hud.anchor} onChange={anchor => changeHudAnchor(anchor, size)} />
    <p className="small">Offsets are GUI pixels. Changing the HUD anchor preserves absolute layer positions at the current resolution, rounded to a GUI pixel.</p>
    <Toggle label="Server disables legacy Y offset" checked={project.disableLegacyOffset}
      onChange={disable => edit(draft => { draft.disableLegacyOffset = disable })} />
    <p className="small">Match <code>disable-legacy-offset</code> in the server configuration.</p>
    <h2 className="section">Presets</h2>
    <div className="preset-actions">
      <button onClick={() => {
        if (hud.elements.length && !confirm('Replace this HUD with the Dongwon preset?')) return
        const elements = dongwon()
        edit((_project, draft) => { draft.anchor = [50, 100]; draft.elements = elements; draft.groups = [] }, [elements[1].id])
      }}>Dongwon HP + SP</button>
      <button onClick={() => {
        if (!hud.elements.length || confirm('Clear this HUD?')) edit((_project, draft) => { draft.elements = []; draft.groups = [] }, [])
      }}>Empty HUD</button>
    </div>
    <details className="help-panel"><summary>Editor shortcuts</summary>
      <p className="small">Shift-click to select several layers. Drag an empty canvas area to box-select. Arrows move by 1 px or 10 px with Shift. Hold Alt to bypass snapping while dragging.</p>
    </details>
  </section>
}

export function SimulationPanel({ values, update, tick, setTick, playing, setPlaying }: {
  values: Simulation; update: (patch: Partial<Simulation>) => void; tick: number;
  setTick: (tick: number) => void; playing: boolean; setPlaying: (playing: boolean) => void;
}) {
  const sliders = [
    ['health', 'Health', 0, values.maxHealth], ['maxHealth', 'Max health', 1, 500],
    ['stamina', 'Stamina', 0, values.maxStamina], ['maxStamina', 'Max stamina', 1, 500],
    ['mana', 'Mana', 0, 100], ['experience', 'Experience', 0, 100], ['custom', 'Custom value', 0, 100],
  ] as const
  return <section className="panel-content" aria-label="Simulation">
    <h2 className="section">Preview values</h2>
    {sliders.map(([key, label, min, max]) => <label className="sim" key={key}>
      <span>{label} <output>{values[key]}</output></span>
      <input type="range" aria-label={label} min={min} max={max} value={values[key]}
        onChange={event => {
          const value = Number(event.currentTarget.value)
          if (key === 'maxHealth') update({ maxHealth: value, health: Math.min(value, values.health) })
          else if (key === 'maxStamina') update({ maxStamina: value, stamina: Math.min(value, values.stamina) })
          else update({ [key]: value })
        }} />
    </label>)}
    <TextField label="Custom placeholder" maxLength={120} value={values.customName} onChange={customName => update({ customName })} />
    <p className="small note">Exports use live Glyph expressions.</p>
    <h2 className="section">Animation preview</h2>
    <label className="sim"><span>Tick <output>{tick}</output></span>
      <input type="range" min={0} max={199} value={tick} aria-label="Animation tick"
        onChange={event => { setPlaying(false); setTick(Number(event.currentTarget.value)) }} />
    </label>
    <button onClick={() => setPlaying(!playing)}>{playing ? 'Pause' : 'Play'} animation</button>
  </section>
}
