import { Suspense, lazy, type ComponentType, type LazyExoticComponent, type ReactNode } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { LoadingState } from '@teacher-desk/ui'
import Layout from './Layout'
import { routeAccessDecision } from './guards'
import { useAuthStore } from './authStore'
import { PROTECTED_ROUTE_PATHS } from './navigation'

export type RouteLoader = () => Promise<{ default: ComponentType }>

/** Explicit URL -> Vite import.meta.glob key map (never statically imports feature pages). */
export const ROUTE_MODULE_PATHS: Record<string, string> = {
  '/login': '../features/auth/LoginPage.tsx',
  '/dashboard': '../features/dashboard/DashboardPage.tsx',
  '/classes': '../features/classes/ClassesPage.tsx',
  '/students': '../features/students/StudentsPage.tsx',
  '/seating': '../features/seating/SeatingPage.tsx',
  '/conduct-scores': '../features/conduct/ConductScoresPage.tsx',
  '/conduct-details': '../features/conduct/ConductDetailsPage.tsx',
  '/scores': '../features/scores/ScoresPage.tsx',
  '/attendance': '../features/attendance/AttendancePage.tsx',
  '/analysis': '../features/analytics/ScoreAnalysisPage.tsx',
  '/users': '../features/users/UsersPage.tsx',
  '/teachers': '../features/teachers/TeachersPage.tsx',
  '/subjects': '../features/subjects/SubjectsPage.tsx',
  '/semesters': '../features/semesters/SemestersPage.tsx',
  '/logs': '../features/logs/LogsPage.tsx',
  '/points': '../features/points/PointsPage.tsx',
  '/points-display': '../features/points/PointsDisplayPage.tsx',
  '/settings': '../features/settings/SettingsPage.tsx',
  '/homework': '../features/homework/HomeworkPage.tsx',
  '/notifications': '../features/notifications/NotificationsPage.tsx',
  '/page-access': '../features/page_access/PageAccessPage.tsx',
  '/profile': '../features/auth/ProfilePage.tsx',
}

const pageModuleLoaders = import.meta.glob('../features/*/*Page.tsx') as Record<
  string,
  () => Promise<unknown>
>

function resolveRouteLoader(modulePath: string): RouteLoader {
  return () => {
    const loader = pageModuleLoaders[modulePath]
    if (!loader) {
      return Promise.reject(
        new Error(`Feature page is missing from import.meta.glob('../features/*/*Page.tsx'): ${modulePath}`),
      )
    }
    return loader() as Promise<{ default: ComponentType }>
  }
}

/** All 22 URL keys -> lazy loader resolving to module `{ default: ComponentType }` (verified by Task 15). */
export const routeLoaders: Record<string, RouteLoader> = Object.fromEntries(
  Object.entries(ROUTE_MODULE_PATHS).map(([url, modulePath]) => [url, resolveRouteLoader(modulePath)]),
)

const lazyPages: Record<string, LazyExoticComponent<ComponentType>> = Object.fromEntries(
  Object.entries(routeLoaders).map(([url, loader]) => [url, lazy(loader)]),
)

export function renderLazyPage(path: string): ReactNode {
  const LazyComponent = lazyPages[path]
  return (
    <Suspense fallback={<LoadingState />}>
      <LazyComponent />
    </Suspense>
  )
}

export interface ProtectedRouteProps {
  children: ReactNode
}

/**
 * Route guard wrapping <Navigate> decisions from pure routeAccessDecision.
 * Subscribes to auth token, isAdmin, pageAccessLoaded and hiddenPages so once Layout finishes
 * fetching page access, any newly-hidden current page is redirected to /dashboard automatically.
 */
export function ProtectedRoute({ children }: ProtectedRouteProps) {
  const location = useLocation()
  const token = useAuthStore((state) => state.token)
  const isAdmin = useAuthStore((state) => state.isAdmin)
  const pageAccessLoaded = useAuthStore((state) => state.pageAccessLoaded)
  const hiddenPages = useAuthStore((state) => state.hiddenPages)

  const decision = routeAccessDecision({
    path: location.pathname,
    isLoggedIn: Boolean(token),
    isAdmin,
    pageAccessLoaded,
    hiddenPages,
  })

  if (decision) {
    return <Navigate to={decision} replace />
  }
  return <>{children}</>
}

/** Pure route table (router wrapper BrowserRouter/MemoryRouter lives in main.tsx or test). */
export function AppRoutes() {
  return (
    <Routes>
      <Route
        path="/login"
        element={<ProtectedRoute>{renderLazyPage('/login')}</ProtectedRoute>}
      />
      <Route
        path="/"
        element={
          <ProtectedRoute>
            <Layout />
          </ProtectedRoute>
        }
      >
        <Route index element={<Navigate to="/dashboard" replace />} />
        {PROTECTED_ROUTE_PATHS.map((fullPath) => (
          <Route
            key={fullPath}
            path={fullPath.slice(1)}
            element={<ProtectedRoute>{renderLazyPage(fullPath)}</ProtectedRoute>}
          />
        ))}
        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </Route>
    </Routes>
  )
}

export default AppRoutes
