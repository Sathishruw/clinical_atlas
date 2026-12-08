import { createRoot } from 'react-dom/client'
import '@fontsource-variable/bricolage-grotesque/wght.css'
import '@fontsource-variable/dm-sans/wght.css'
import './styles.css'
import App from './App.tsx'

createRoot(document.getElementById('root')!).render(<App />)
