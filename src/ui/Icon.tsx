import type { SVGProps } from 'react'

const paths = {
  undo: 'M8 6 3 11l5 5M3 11h11a5 5 0 0 1 0 10h-3',
  redo: 'm16 6 5 5-5 5m5-5H10a5 5 0 0 0 0 10h3',
  folder: 'M3 6h7l2 2h9v11H3z',
  save: 'M4 4h13l3 3v13H4zM8 4v6h8V4M8 20v-6h8v6',
  sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 1 0 0-8zm0-6v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2',
  moon: 'M20.5 15.3A8.9 8.9 0 0 1 8.7 3.5a9 9 0 1 0 11.8 11.8Z',
  download: 'M12 3v12m-4-4 4 4 4-4M4 16v4h16v-4',
  layers: 'm12 3 9 5-9 5-9-5zM3 12l9 5 9-5M3 16l9 5 9-5',
  sliders: 'M3 6h18M3 12h18M3 18h18M8 3v6m8 0v6m-6 0v6',
  bar: 'M3 8h18v8H3zM6 12h8',
  text: 'M4 7V4h16v3M12 4v16m-4 0h8',
  image: 'M3 4h18v16H3zM4 17l5-5 3 3 3-4 5 6M8 8v2',
  plus: 'M12 6v12M6 12h12',
  up: 'M12 20V4m-6 6 6-6 6 6',
  down: 'M12 4v16m-6-6 6 6 6-6',
  copy: 'M8 8h12v12H8zM16 4H4v12',
  paste: 'M8 5H5v16h14V5h-3M8 3h8v5H8z',
  trash: 'M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
  viewport: 'M3 5h18v14H3zM12 9v6m-3-3h6',
  code: 'm8 6-6 6 6 6m8-12 6 6-6 6m-2-14-4 16',
  simulate: 'M4 12h4l2-6 4 12 2-6h4',
  close: 'm6 6 12 12M18 6 6 18',
  eye: 'M2 12s4-6 10-6 10 6 10 6-4 6-10 6-10-6-10-6zm8 0a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
  hidden: 'M2 12s4-6 10-6 10 6 10 6-4 6-10 6-10-6-10-6zm2 9L20 3',
  lock: 'M6 10h12v11H6zM8 10V7a4 4 0 0 1 8 0v3',
  unlock: 'M6 10h12v11H6zM8 10V7a4 4 0 0 1 8 0',
  side: 'M3 5h18v14H3zM8 5v14',
  group: 'M3 3h18v18H3zM7 7h4v4H7zM13 13h4v4h-4z',
} as const

export type IconName = keyof typeof paths
export function Icon({ name, ...props }: SVGProps<SVGSVGElement> & { name: IconName }) {
  return <svg className="icon" viewBox="0 0 24 24" aria-hidden="true" {...props}><path d={paths[name]} /></svg>
}
