import { useState } from 'react'
import type { AssetCache } from '../engine/assets'
import { integerOffset, reanchor, union } from '../engine/geometry'
import type { Size, Viewport } from '../engine/geometry'
import { assembleScene } from '../engine/scene'
import type { Simulation } from '../engine/simulation'
import { editSelected, moveSelection, useEditor } from '../model/editor'
import type { Asset, BarElement, Element, Group, Hud, ImageElement, TextElement } from '../model/project'
import { AnchorFields, ColorField, NumberField, SelectField, TextField, Toggle } from './Fields'

const alignment = [['left', 'Left'], ['center', 'Center'], ['right', 'Right']] as const
type Props = {
  hud: Hud; assets: Asset[]; size: Size; viewport: Viewport; cache: AssetCache; tick: number;
  simulation: Simulation; upload: (target: { element: string; field: 'asset' | 'fill' | 'empty' }) => void;
}

export function Inspector({ hud, assets, size, viewport, cache, tick, simulation, upload }: Props) {
  const selection = useEditor(state => state.selection)
  const editable = hud.elements.filter(element => selection.includes(element.id) && !element.locked)
  const selected = hud.elements.filter(element => selection.includes(element.id))
  const element = selected.length === 1 ? selected[0] : undefined
  const [nudge, setNudge] = useState(1)
  function change(patch: Partial<Element>) {
    editSelected(item => Object.assign(item, patch))
  }
  function alignItems(axis: 'x' | 'y', mode: 'start' | 'center' | 'end' | 'spread') {
    const dimension = axis === 'x' ? 'width' : 'height'
    const scene = assembleScene(hud, viewport, cache, simulation, tick)
    const targets = scene.filter(item => editable.some(selected => selected.id === item.element.id))
    if (!targets.length) return
    const bounds = targets.length === 1 ? { x: 0, y: 0, ...size } : union(targets.map(item => item.box))
    const points = new Map<string, number>()
    if (mode === 'spread') {
      targets.sort((a, b) => a.box[axis] - b.box[axis])
      const available = bounds[dimension] - targets.reduce((sum, item) => sum + item.box[dimension], 0)
      let edge = bounds[axis]
      for (const item of targets) {
        points.set(item.element.id, edge - item.box[axis])
        edge += item.box[dimension] + available / Math.max(1, targets.length - 1)
      }
    } else {
      const fraction = mode === 'start' ? 0 : mode === 'center' ? .5 : 1
      targets.forEach(item => points.set(item.element.id,
        bounds[axis] + bounds[dimension] * fraction - item.box[axis] - item.box[dimension] * fraction))
    }
    editSelected(item => { const delta = points.get(item.id); if (delta !== undefined) item[axis] = integerOffset(item[axis] + delta) })
  }
  function moveToGroup(groupId: string) {
    if (!element) return
    const previous = element.anchor ?? hud.groups.find(group => group.id === element.group)?.anchor ?? hud.anchor
    const next = hud.groups.find(group => group.id === groupId)
    change({ group: next?.id ?? null, anchor: null, ...reanchor(element, previous, next?.anchor ?? hud.anchor, size) })
  }
  if (!selection.length) return <section className="panel-content" aria-label="Inspector">
    <h2 className="section">Properties</h2><p className="empty">Select a layer to inspect its properties.</p>
  </section>
  const group = element?.group ? hud.groups.find(group => group.id === element.group) : undefined
  return <section className="panel-content" aria-label="Inspector">
    <h2 className="section">Properties <span>{element?.type ?? `${selection.length} selected`}</span></h2>
    <fieldset disabled={!editable.length}>
      {element && <TextField label="Name" value={element.name} onChange={name => change({ name })} />}
      <h3 className="inspector-group">Position</h3>
      {element && <div className="pair">
        <NumberField label="X offset" value={element.x} min={-8192} max={8192} onChange={x => change({ x })} />
        <NumberField label="Y offset" value={element.y} min={-8192} max={8192} onChange={y => change({ y })} />
      </div>}
      <div className="toolrow">
        <button onClick={() => alignItems('x', 'center')}>Center X</button>
        <button onClick={() => alignItems('y', 'center')}>Center Y</button>
      </div>
      {selection.length > 1 && <details className="help-panel">
        <summary>Align and distribute</summary>
        <div className="toolrow">
          <button onClick={() => alignItems('x', 'start')}>Left</button>
          <button onClick={() => alignItems('x', 'end')}>Right</button>
          <button onClick={() => alignItems('y', 'start')}>Top</button>
          <button onClick={() => alignItems('y', 'end')}>Bottom</button>
        </div>
        {selection.length > 2 && <div className="toolrow">
          <button onClick={() => alignItems('x', 'spread')}>Distribute X</button>
          <button onClick={() => alignItems('y', 'spread')}>Distribute Y</button>
        </div>}
      </details>}
      <div className="mobile-nudge">
        <button aria-label="Move left" onClick={() => moveSelection(-nudge, 0)}>←</button>
        <button aria-label="Move up" onClick={() => moveSelection(0, -nudge)}>↑</button>
        <button aria-label="Move down" onClick={() => moveSelection(0, nudge)}>↓</button>
        <button aria-label="Move right" onClick={() => moveSelection(nudge, 0)}>→</button>
        <select aria-label="Nudge step" value={nudge} onChange={event => setNudge(Number(event.currentTarget.value))}>
          <option value={1}>1 px</option><option value={10}>10 px</option>
        </select>
      </div>
      {element && element.type !== 'text' && <div className="pair">
        <NumberField label="Width" value={element.w} min={element.type === 'bar' ? 4 : 1} max={1024} onChange={w => change({ w })} />
        <NumberField label="Height" value={element.h} min={element.type === 'bar' ? 4 : 1} max={512} onChange={h => change({ h })} />
      </div>}
      {element?.type === 'bar' && <BarFields element={element} assets={assets} change={change}
        upload={field => upload({ element: element.id, field })} />}
      {element?.type === 'text' && <TextFields element={element} change={change} />}
      {element?.type === 'image' && <ImageFields element={element} assets={assets} change={change}
        upload={() => upload({ element: element.id, field: 'asset' })} />}
      {element && <details className="help-panel">
        <summary>Layout and rendering</summary>
        <SelectField label="Layout group" value={element.group ?? ''} onChange={moveToGroup}
          options={[[ '', 'HUD root' ], ...hud.groups.map(item => [item.id, item.name] as const)]} />
        {(!group || group.mode === 'absolute') && <>
          <Toggle label="Independent anchor" checked={element.anchor !== null} onChange={enabled =>
            change({ anchor: enabled ? [...(group?.anchor ?? hud.anchor)] : null,
              ...reanchor(element, element.anchor ?? group?.anchor ?? hud.anchor, group?.anchor ?? hud.anchor, size) })} />
          {element.anchor && <AnchorFields value={element.anchor} onChange={anchor =>
            change({ anchor, ...reanchor(element, element.anchor!, anchor, size) })} label="Element anchor" />}
        </>}
        <div className="pair">
          <NumberField label="Opacity" min={0} max={1} step={.05} value={element.opacity} onChange={opacity => change({ opacity })} />
          <NumberField label="Layer offset" min={-250} max={250} value={element.depth} onChange={depth => change({ depth })} />
        </div>
        {element.type !== 'bar' && <>
          <div className="pair">
            <NumberField label="Render scale X" min={.05} max={16} step={.05} value={element.transform.x}
              onChange={x => change({ transform: { ...element.transform, x } })} />
            <NumberField label="Render scale Y" min={.05} max={16} step={.05} value={element.transform.y}
              onChange={y => change({ transform: { ...element.transform, y } })} />
          </div>
          <Toggle label="Static render scale" checked={element.transform.static}
            onChange={fixed => change({ transform: { ...element.transform, static: fixed } })} />
        </>}
        <Toggle label="Use a condition" checked={element.condition !== null} onChange={enabled =>
          change({ condition: enabled ? { first: 'health', operation: '>', second: '0' } : null })} />
        {element.condition && <ConditionFields condition={element.condition} change={condition => change({ condition })} />}
      </details>}
    </fieldset>
    {group && <GroupFields group={group} />}
  </section>
}

function BarFields({ element, assets, change, upload }: {
  element: BarElement; assets: Asset[]; change: (patch: Partial<BarElement>) => void; upload: (field: 'fill' | 'empty') => void;
}) {
  const choices = [['', 'None'], ...assets.map(asset => [asset.id, asset.name])] as [string, string][]
  return <>
    <SelectField label="Binding" value={element.binding} options={[
      ['health', 'Health · native'], ['stamina', 'Stamina · TunaCan'], ['custom', 'Custom numeric listener'],
    ]} onChange={binding => change({ binding })} />
    {element.binding === 'custom' && <>
      <TextField label="Value expression" value={element.value} maxLength={500} onChange={value => change({ value })} />
      <TextField label="Maximum expression" value={element.max} maxLength={500} onChange={max => change({ max })} />
    </>}
    <div className="pair">
      <ColorField label="Fill" value={element.color} onChange={color => change({ color })} />
      <ColorField label="Empty" value={element.bg} onChange={bg => change({ bg })} />
      <ColorField label="Border" value={element.border} onChange={border => change({ border })} />
      <ColorField label="Label" value={element.textColor} onChange={textColor => change({ textColor })} />
    </div>
    <SelectField label="Fill direction" value={element.direction}
      options={[[ 'left', 'Left to right' ], [ 'right', 'Right to left' ]]} onChange={direction => change({ direction })} />
    <NumberField label="Fill stages" value={element.steps} min={1} max={200} onChange={steps => change({ steps })} />
    <Toggle label="Show numeric label" checked={element.text} onChange={text => change({ text })} />
    <details className="help-panel">
      <summary>Textures</summary>
      <SelectField label="Fill texture" value={element.fill ?? ''} options={choices} onChange={fill => change({ fill: fill || null })} />
      <button onClick={() => upload('fill')}>Upload fill texture</button>
      <SelectField label="Empty texture" value={element.empty ?? ''} options={choices} onChange={empty => change({ empty: empty || null })} />
      <button onClick={() => upload('empty')}>Upload empty texture</button>
    </details>
  </>
}

function TextFields({ element, change }: { element: TextElement; change: (patch: Partial<TextElement>) => void }) {
  return <>
    <label className="field">Glyph pattern<textarea value={element.pattern} maxLength={2000} rows={3} spellCheck={false}
      onChange={event => change({ pattern: event.currentTarget.value })} /></label>
    <TextField label="Preview text" value={element.sample} maxLength={500} onChange={sample => change({ sample })} />
    <div className="pair">
      <ColorField label="Color" value={element.color} onChange={color => change({ color })} />
      <NumberField label="Text scale" value={element.scale} min={.25} max={5} step={.25} onChange={scale => change({ scale })} />
    </div>
    <SelectField label="Text alignment" value={element.align} options={alignment} onChange={align => change({ align })} />
  </>
}

function ImageFields({ element, assets, change, upload }: {
  element: ImageElement; assets: Asset[]; change: (patch: Partial<ImageElement>) => void; upload: () => void;
}) {
  return <>
    <SelectField label="Image asset" value={element.asset} options={assets.map(asset => [asset.id, asset.name])}
      onChange={asset => change({ asset })} />
    <button onClick={upload}>Upload image</button>
    <NumberField label="Image scale" value={element.imageScale} min={.25} max={4} step={.25}
      onChange={imageScale => change({ imageScale })} />
    <details className="help-panel">
      <summary>Spritesheet</summary>
      <div className="pair">
        <NumberField label="Columns" value={element.columns} min={1} max={16} onChange={columns => change({ columns })} />
        <NumberField label="Rows" value={element.rows} min={1} max={16} onChange={rows => change({ rows })} />
        <NumberField label="Frames" value={element.frames} min={1} max={64} onChange={frames => change({ frames })} />
        <NumberField label="Ticks per frame" value={element.frameTicks} min={1} max={100} onChange={frameTicks => change({ frameTicks })} />
      </div>
      <p className="small">Set Width and Height to the size of one displayed frame.</p>
    </details>
  </>
}

function ConditionFields({ condition, change }: { condition: NonNullable<Element['condition']>; change: (condition: NonNullable<Element['condition']>) => void }) {
  return <div>
    <TextField label="First expression" value={condition.first} maxLength={500} onChange={first => change({ ...condition, first })} />
    <SelectField label="Operation" value={condition.operation} options={[
      ['==', 'Equal'], ['!=', 'Not equal'], ['>', 'Greater than'], ['<', 'Less than'],
      ['>=', 'Greater or equal'], ['<=', 'Less or equal'],
    ]} onChange={operation => change({ ...condition, operation })} />
    <TextField label="Second expression" value={condition.second} maxLength={500} onChange={second => change({ ...condition, second })} />
    <p className="small">The preview evaluates numeric literals and simulation values. Other expressions are evaluated on the server.</p>
  </div>
}

export function GroupFields({ group }: { group: Group }) {
  const edit = useEditor(state => state.edit)
  const update = (patch: Partial<Group>) => edit((_project, hud) => {
    const target = hud.groups.find(item => item.id === group.id)
    if (target) Object.assign(target, patch)
  })
  return <details className="help-panel">
    <summary>Group · {group.name}</summary>
    <TextField label="Group name" value={group.name} onChange={name => update({ name })} />
    <SelectField label="Layout mode" value={group.mode} onChange={mode => update({ mode })}
      options={[[ 'absolute', 'Absolute' ], [ 'row', 'Row' ], [ 'column', 'Column' ], [ 'stack', 'Stack' ]]} />
    <AnchorFields value={group.anchor} onChange={anchor => update({ anchor })} label="Group anchor" />
    <div className="pair">
      <SelectField label="Layout offset" value={group.offset} onChange={offset => update({ offset })} options={alignment} />
      {group.mode !== 'row' && <SelectField label="Layout alignment" value={group.align}
        onChange={align => update({ align })} options={alignment} />}
    </div>
    {group.mode !== 'absolute' && <div className="pair">
      <NumberField label="Gap" value={group.gap} min={0} max={512} onChange={gap => update({ gap })} />
      <NumberField label="Padding" value={group.padding} min={0} max={512} onChange={padding => update({ padding })} />
    </div>}
    {group.mode === 'row' && <>
      <div className="pair">
        <NumberField label="Minimum width" value={group.minWidth} min={0} max={4096} onChange={minWidth => update({ minWidth })} />
        <NumberField label="Maximum width" value={group.maxWidth} min={1} max={4096} onChange={maxWidth => update({ maxWidth })} />
      </div>
      <SelectField label="Justify" value={group.justify} onChange={justify => update({ justify })}
        options={[[ 'start', 'Start' ], [ 'center', 'Center' ], [ 'end', 'End' ], [ 'space-between', 'Space between' ]]} />
    </>}
    <Toggle label="Looping translation" checked={group.animation !== null} onChange={enabled =>
      update({ animation: enabled ? { duration: 20, xPerTick: 1, yPerTick: 0 } : null })} />
    {group.animation && <div className="pair">
      <NumberField label="Duration (ticks)" min={1} max={200} value={group.animation.duration}
        onChange={duration => update({ animation: { ...group.animation!, duration } })} />
      <NumberField label="X px per tick" min={-20} max={20} step={.1} value={group.animation.xPerTick}
        onChange={xPerTick => update({ animation: { ...group.animation!, xPerTick } })} />
      <NumberField label="Y px per tick" min={-20} max={20} step={.1} value={group.animation.yPerTick}
        onChange={yPerTick => update({ animation: { ...group.animation!, yPerTick } })} />
    </div>}
  </details>
}
