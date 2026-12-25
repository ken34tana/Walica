import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import { App } from './App'
import { openStore } from './store'
import './style.css'

registerSW({ immediate: true })
openStore().then((store) => createRoot(document.getElementById('root')!).render(<App store={store} />))
