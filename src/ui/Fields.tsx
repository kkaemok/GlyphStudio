import { useId, useState } from 'react'
import type { ReactNode } from 'react'
import type { Anchor } from '../model/project'

type NumberProps = { label: string; value: number; min: number; max: number; step?: number; onChange: (value: number) => void }
export function NumberField({ label, value, min, max, step = 1, onChange }: NumberProps) {
  const [draft, setDraft] = useState<string | null>(null)
  return <label className="field">{label}
    <input type="number" value={draft ?? value} min={min} max={max} step={step}
      onFocus={() => setDraft(String(value))}
      onChange={event => setDraft(event.currentTarget.value)}
      onBlur={event => {
        const next = event.currentTarget.valueAsNumber
        setDraft(null)
        if (Number.isFinite(next) && next >= min && next <= max && next !== value) onChange(step === 1 ? Math.round(next) : next)
      }}
      onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur() }} />
  </label>
}

export function TextField({ label, value, onChange, maxLength = 200 }: {
  label: string; value: string; onChange: (value: string) => void; maxLength?: number;
}) {
  return <label className="field">{label}<input value={value} maxLength={maxLength} spellCheck={false}
    onChange={event => onChange(event.currentTarget.value)} /></label>
}

export function SelectField<T extends string>({ label, value, options, onChange }: {
  label: string; value: T; options: ReadonlyArray<readonly [T, string]>; onChange: (value: T) => void;
}) {
  return <label className="field">{label}<select value={value}
    onChange={event => { const option = options.find(([key]) => key === event.currentTarget.value); if (option) onChange(option[0]) }}>
    {options.map(([key, text]) => <option value={key} key={key}>{text}</option>)}
  </select></label>
}

export function Toggle({ label, checked, onChange }: { label: ReactNode; checked: boolean; onChange: (value: boolean) => void }) {
  return <label className="check"><input type="checkbox" checked={checked} onChange={event => onChange(event.currentTarget.checked)} /> {label}</label>
}

export const anchors: [string, string][] = [
  ['50,100', 'Bottom center'], ['0,0', 'Top left'], ['50,0', 'Top center'], ['100,0', 'Top right'],
  ['0,100', 'Bottom left'], ['100,100', 'Bottom right'], ['50,50', 'Center'],
]
export function AnchorFields({ value, onChange, label = 'HUD anchor' }: { value: Anchor; onChange: (value: Anchor) => void; label?: string }) {
  const options = anchors.some(([key]) => key === value.join(',')) ? anchors
    : [...anchors, [value.join(','), 'Custom'] as [string, string]]
  return <>
    <SelectField label={label} value={value.join(',')} options={options}
      onChange={value => { const [x, y] = value.split(',').map(Number); onChange([x, y]) }} />
    <div className="pair">
      <NumberField label="Anchor X %" value={value[0]} min={0} max={100} step={.1} onChange={x => onChange([x, value[1]])} />
      <NumberField label="Anchor Y %" value={value[1]} min={0} max={100} step={.1} onChange={y => onChange([value[0], y])} />
    </div>
  </>
}

export function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  const key = useId()
  return <div className="field"><label htmlFor={key}>{label}</label><input id={key} type="color" value={value}
    onChange={event => onChange(event.currentTarget.value)} /></div>
}
