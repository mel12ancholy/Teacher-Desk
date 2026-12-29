import { AppProviders } from './providers'
import { AppRoutes } from './router'

export function App() {
  return (
    <AppProviders>
      <AppRoutes />
    </AppProviders>
  )
}

export default App
