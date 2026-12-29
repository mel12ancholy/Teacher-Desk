import { Suspense, lazy, type ComponentType, type LazyExoticComponent, type ReactNode } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { LoadingState } from '@teacher-desk/ui'
import ParentLayout from './ParentLayout'
import { parentAccessDecision, readParentCode } from './guards'

export type ParentRouteLoader = () => Promise<{ default: ComponentType }>

/** Explicit parent URL -> Vite import.meta.glob key map (pages owned by Task 14). */
export const PARENT_ROUTE_MODULE_PATHS: Record<string, string> = {
  '/login': '../features/auth/LoginPage.tsx',
  '/home': '../features/overview/HomePage.tsx',
  '/scores': '../features/scores/ScoresPage.tsx',
  '/homework': '../features/homework/HomeworkPage.tsx',
  '/notifications': '../features/notifications/NotificationsPage.tsx',
}

const pageModuleLoaders = import.meta.glob('../features/*/*Page.tsx') as Record<
  string,
  () => Promise<unknown>
>

function resolveParentRouteLoader(modulePath: string): ParentRouteLoader {
  return () => {
    const loader = pageModuleLoaders[modulePath]
    if (!loader) {
      return Promise.reject(
        new Error(`Parent feature page is missing from glob: ${modulePath}`),
      )
    }
    return loader() as Promise<{ default: ComponentType }>
  }
}

/** All 5 parent URL keys -> lazy loader resolving to module `{ default: ComponentType }`. */
export const parentRouteLoaders: Record<string, ParentRouteLoader> = Object.fromEntries(
  Object.entries(PARENT_ROUTE_MODULE_PATHS).map(([url, modulePath]) => [
    url,
    resolveParentRouteLoader(modulePath),
  ]),
)

const lazyPages: Record<string, LazyExoticComponent<ComponentType>> = Object.fromEntries(
  Object.entries(parentRouteLoaders).map(([url, loader]) => [url, lazy(loader)]),
)

function renderLazyPage(path: string): ReactNode {
  const LazyComponent = lazyPages[path]
  return (
    <Suspense fallback={<LoadingState />}>
      <LazyComponent />
    </Suspense>
  )
}

export interface ParentGuardProps {
  children: ReactNode
}

/** Guard wrapper using pure `parentAccessDecision` and legacy `localStorage.parent_code`. */
export function ParentGuard({ children }: ParentGuardProps) {
  const location = useLocation()
  const decision = parentAccessDecision(location.pathname, Boolean(readParentCode()))
  if (decision) {
    return <Navigate to={decision} replace />
  }
  return <>{children}</>
}

/** Pure route table for the parent app (mounted inside BrowserRouter/MemoryRouter by caller). */
export function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={renderLazyPage('/login')} />
      <Route
        path="/"
        element={
          <ParentGuard>
            <ParentLayout />
          </ParentGuard>
        }
      >
        <Route index element={<Navigate to="/login" replace />} />
        <Route path="home" element={renderLazyPage('/home')} />
        <Route path="scores" element={renderLazyPage('/scores')} />
        <Route path="homework" element={renderLazyPage('/homework')} />
        <Route path="notifications" element={renderLazyPage('/notifications')} />
        <Route path="*" element={<Navigate to="/home" replace />} />
      </Route>
    </Routes>
  )
}

export { AppRoutes as ParentRoutes }
export default AppRoutes
