import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'

// Inside the installed app, long presses and taps should not behave like a web page.
if (window.Capacitor?.isNativePlatform?.()) document.documentElement.classList.add('native-app')

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
