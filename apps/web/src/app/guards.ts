import { ADMIN_REQUIRED_PATHS } from './navigation'

export interface RouteAccessInput {
  path: string
  isLoggedIn: boolean
  isAdmin: boolean
  pageAccessLoaded: boolean
  hiddenPages: string[]
}

export function stripQueryAndHash(path: string): string {
  return path.split('#')[0].split('?')[0]
}

/**
 * Pure port of legacy frontend/src/router/index.js `router.beforeEach` branch order:
 * 1. pathname !== '/login' && !isLoggedIn -> '/login'
 * 2. pathname === '/login' && isLoggedIn -> '/'
 * 3. pathname in ADMIN_REQUIRED_PATHS (6 paths) && !isAdmin -> '/dashboard'
 * 4. pathname !== '/dashboard' && pageAccessLoaded && hiddenPages.includes(pathname)
 *    && !(isAdmin && pathname === '/page-access') -> '/dashboard'
 * Otherwise returns null (allow).
 */
export function routeAccessDecision(input: RouteAccessInput): string | null {
  const pathname = stripQueryAndHash(input.path)

  if (pathname !== '/login' && !input.isLoggedIn) {
    return '/login'
  }
  if (pathname === '/login' && input.isLoggedIn) {
    return '/'
  }
  if (ADMIN_REQUIRED_PATHS.includes(pathname) && !input.isAdmin) {
    return '/dashboard'
  }
  if (
    pathname !== '/dashboard' &&
    input.pageAccessLoaded &&
    input.hiddenPages.includes(pathname) &&
    !(input.isAdmin && pathname === '/page-access')
  ) {
    return '/dashboard'
  }
  return null
}
