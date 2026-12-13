import { create } from 'zustand'
import { integerOffset, reanchor } from '../engine/geometry'
import type { Size } from '../engine/geometry'
import { id, makeGroup, starterProject } from './project'
import type { Anchor, Element, Hud, Project } from './project'

type History = { project: Project; hudId: string; selection: string[] }
type Change = (draft: Project, hud: Hud) => void
type Editor = History & {
  past: History[]; future: History[]; clipboard: { elements: Element[]; hudId: string } | null;
  select: (selection: string[]) => void;
  selectHud: (id: string) => void;
  open: (project: Project) => void;
  edit: (change: Change, selection?: string[], hudId?: string) => void;
  undo: () => void;
  redo: () => void;
  copy: () => void;
  paste: () => void;
}

function frame(state: Editor): History {
  return { project: state.project, hudId: state.hudId, selection: state.selection }
}

export function currentHud(state: History) {
  return state.project.huds.find(hud => hud.id === state.hudId) ?? state.project.huds[0]
}

export function createEditor(initial: Project = starterProject()) {
  return create<Editor>((set, get) => ({
    project: initial, hudId: initial.huds[0].id, selection: initial.huds[0].elements.slice(-1).map(element => element.id),
    past: [], future: [], clipboard: null,
    select: selection => set({ selection }),
    selectHud: hudId => set({ hudId, selection: [] }),
    open: project => set(state => ({
      project, hudId: project.huds[0].id, selection: [], clipboard: null,
      past: [...state.past.slice(-59), frame(state)], future: [],
    })),
    edit: (change, selection, nextHudId) => set(state => {
      const project = { ...state.project, huds: structuredClone(state.project.huds), assets: [...state.project.assets] }
      const hud = currentHud({ ...state, project })
      change(project, hud)
      const old = state.project
      if (old.assets.length === project.assets.length && old.assets.every((asset, i) => asset === project.assets[i])) {
        project.assets = old.assets
      }
      if (project.assets === old.assets && project.name === old.name && project.disableLegacyOffset === old.disableLegacyOffset
        && JSON.stringify(project.huds) === JSON.stringify(old.huds)) return state
      const hudId = nextHudId ?? (project.huds.some(item => item.id === hud.id) ? hud.id : project.huds[0].id)
      const remaining = currentHud({ ...state, project, hudId }).elements
      return { project, hudId,
        selection: (selection ?? state.selection).filter(key => remaining.some(element => element.id === key)),
        past: [...state.past.slice(-59), frame(state)], future: [] }
    }),
    undo: () => set(state => {
      const previous = state.past.at(-1)
      return previous ? { ...previous, past: state.past.slice(0, -1), future: [frame(state), ...state.future] } : state
    }),
    redo: () => set(state => {
      const next = state.future[0]
      return next ? { ...next, past: [...state.past, frame(state)], future: state.future.slice(1) } : state
    }),
    copy: () => set(state => {
      const elements = currentHud(state).elements.filter(element => state.selection.includes(element.id))
      return elements.length ? { clipboard: { elements, hudId: state.hudId } } : state
    }),
    paste: () => {
      const state = get()
      if (!state.clipboard) return
      const { elements, hudId } = state.clipboard
      const hud = currentHud(state)
      const copies = elements.map(element => ({
        ...structuredClone(element), id: id(), x: integerOffset(element.x + 4), y: integerOffset(element.y + 4),
        group: hud.id === hudId && hud.groups.some(group => group.id === element.group) ? element.group : null, locked: false,
      }))
      state.edit((_project, draft) => { draft.elements.push(...copies) }, copies.map(item => item.id))
    },
  }))
}

export const useEditor = createEditor()

export function editSelected(fn: (element: Element) => void) {
  const state = useEditor.getState()
  state.edit((_project, hud) => {
    hud.elements.forEach(element => { if (state.selection.includes(element.id) && !element.locked) fn(element) })
  })
}

export function moveSelection(x: number, y: number) {
  editSelected(element => {
    element.x = integerOffset(element.x + x)
    element.y = integerOffset(element.y + y)
  })
}

export function removeSelected() {
  const state = useEditor.getState()
  state.edit((_project, hud) => { hud.elements = hud.elements.filter(element => element.locked || !state.selection.includes(element.id)) }, [])
}

export function duplicateSelected() {
  const state = useEditor.getState()
  const copies = currentHud(state).elements.filter(element => state.selection.includes(element.id)).map(element => ({
    ...structuredClone(element), id: id(), name: `${element.name} copy`.slice(0, 200),
    x: integerOffset(element.x + 4), y: integerOffset(element.y + 4), locked: false,
  }))
  state.edit((_project, hud) => { hud.elements.push(...copies) }, copies.map(element => element.id))
}

export function reorderSelected(direction: -1 | 1) {
  const state = useEditor.getState()
  state.edit((_project, hud) => {
    const elements = hud.elements
    for (let i = direction === 1 ? elements.length - 2 : 1; i >= 0 && i < elements.length; i -= direction) {
      const neighbor = i + direction
      if (state.selection.includes(elements[i].id) && !elements[i].locked
        && !state.selection.includes(elements[neighbor].id) && !elements[neighbor].locked) {
        ;[elements[i], elements[neighbor]] = [elements[neighbor], elements[i]]
      }
    }
  })
}

export function groupSelected(size: Size) {
  const state = useEditor.getState()
  state.edit((_project, hud) => {
    const group = makeGroup(`Group ${hud.groups.length + 1}`, hud.anchor)
    const selected = hud.elements.filter(element => state.selection.includes(element.id) && !element.locked)
    if (selected.length < 2) return
    for (const element of selected) {
      const anchor = element.anchor ?? hud.groups.find(item => item.id === element.group)?.anchor ?? hud.anchor
      Object.assign(element, reanchor(element, anchor, group.anchor, size), { group: group.id, anchor: null })
    }
    hud.groups.push(group)
  })
}

export function ungroupSelected(size: Size) {
  editSelected(element => {
    if (!element.group) return
    const hud = currentHud(useEditor.getState())
    const before = element.anchor ?? hud.groups.find(item => item.id === element.group)?.anchor ?? hud.anchor
    Object.assign(element, reanchor(element, before, hud.anchor, size), { group: null, anchor: null })
  })
}

export function changeHudAnchor(anchor: Anchor, size: Size) {
  useEditor.getState().edit((_project, hud) => {
    for (const element of hud.elements) {
      if (!element.anchor && !element.group) Object.assign(element, reanchor(element, hud.anchor, anchor, size))
    }
    hud.anchor = anchor
  })
}
