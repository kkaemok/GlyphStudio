import { createRoot } from 'react-dom/client'
import { App } from './ui/App'
import './style.css'

const container = document.getElementById('root')
if (!container) throw new Error('Glyph Studio mount point is missing.')
createRoot(container).render(<App />)
