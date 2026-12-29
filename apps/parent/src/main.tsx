import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { initI18n } from '@teacher-desk/i18n'
import App from './app/App'
import './index.css'

void initI18n().then(() => {
  const container = document.getElementById('root')
  if (!container) {
    throw new Error('Root container #root was not found in index.html')
  }
  createRoot(container).render(
    <StrictMode>
      <BrowserRouter basename={import.meta.env.BASE_URL}>
        <App />
      </BrowserRouter>
    </StrictMode>,
  )
})
