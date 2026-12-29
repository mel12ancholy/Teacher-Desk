import { describe, expect, it } from 'vitest'
import { routeAccessDecision, type RouteAccessInput } from './guards'
import { ADMIN_REQUIRED_PATHS } from './navigation'

const LEGACY_ADMIN_PATHS = [
  '/classes',
  '/users',
  '/semesters',
  '/logs',
  '/settings',
  '/page-access',
]

function input(overrides: Partial<RouteAccessInput> = {}): RouteAccessInput {
  return {
    path: '/scores',
    isLoggedIn: true,
    isAdmin: false,
    pageAccessLoaded: true,
    hiddenPages: [],
    ...overrides,
  }
}

describe('routeAccessDecision (legacy router.beforeEach exact branch order)', () => {
  it('exposes the exact 6 legacy requiresAdmin paths', () => {
    expect([...ADMIN_REQUIRED_PATHS].sort()).toEqual([...LEGACY_ADMIN_PATHS].sort())
  })

  const cases: Array<{ name: string; input: Partial<RouteAccessInput>; expected: string | null }> = [
    {
      name: 'branch 1: logged out visiting protected path redirects to /login',
      input: { path: '/students', isLoggedIn: false },
      expected: '/login',
    },
    {
      name: 'branch 1: logged out visiting /login passes through',
      input: { path: '/login', isLoggedIn: false },
      expected: null,
    },
    {
      name: 'branch 2: logged in visiting /login redirects to /',
      input: { path: '/login', isLoggedIn: true },
      expected: '/',
    },
    {
      name: 'logged in visiting / with no hidden config passes through',
      input: { path: '/', isLoggedIn: true, hiddenPages: [] },
      expected: null,
    },
    ...LEGACY_ADMIN_PATHS.map((path) => ({
      name: `branch 3: non-admin visiting admin path ${path} redirects to /dashboard`,
      input: { path, isLoggedIn: true, isAdmin: false },
      expected: '/dashboard' as string | null,
    })),
    ...LEGACY_ADMIN_PATHS.map((path) => ({
      name: `branch 3: admin visiting admin path ${path} passes when not hidden`,
      input: { path, isLoggedIn: true, isAdmin: true, pageAccessLoaded: false },
      expected: null,
    })),
    {
      name: '/teachers is NOT admin required for non-admin',
      input: { path: '/teachers', isAdmin: false },
      expected: null,
    },
    {
      name: 'branch 4: pageAccessLoaded=false passes through even when hiddenPages contains path',
      input: { path: '/scores', pageAccessLoaded: false, hiddenPages: ['/scores'] },
      expected: null,
    },
    {
      name: 'branch 4: pageAccessLoaded=true redirects hidden page to /dashboard',
      input: { path: '/scores', pageAccessLoaded: true, hiddenPages: ['/scores'] },
      expected: '/dashboard',
    },
    {
      name: 'branch 4: query string stripped before hidden page comparison',
      input: { path: '/scores?class_id=2', pageAccessLoaded: true, hiddenPages: ['/scores'] },
      expected: '/dashboard',
    },
    {
      name: 'branch 4: hash stripped before hidden page comparison and passes when visible',
      input: { path: '/scores#top', pageAccessLoaded: true, hiddenPages: ['/other'] },
      expected: null,
    },
    {
      name: 'query string on /login treated as /login for logged out',
      input: { path: '/login?next=/scores', isLoggedIn: false },
      expected: null,
    },
    {
      name: 'admin can always access hidden /page-access',
      input: {
        path: '/page-access',
        isAdmin: true,
        pageAccessLoaded: true,
        hiddenPages: ['/page-access'],
      },
      expected: null,
    },
    {
      name: 'non-admin visiting hidden /page-access is redirected (admin branch precedes)',
      input: {
        path: '/page-access',
        isAdmin: false,
        pageAccessLoaded: true,
        hiddenPages: ['/page-access'],
      },
      expected: '/dashboard',
    },
    {
      name: 'admin visiting hidden /dashboard is allowed (/dashboard exempt)',
      input: {
        path: '/dashboard',
        isAdmin: true,
        pageAccessLoaded: true,
        hiddenPages: ['/dashboard'],
      },
      expected: null,
    },
    {
      name: 'non-admin visiting hidden /dashboard also exempt from branch 4',
      input: {
        path: '/dashboard',
        isAdmin: false,
        pageAccessLoaded: true,
        hiddenPages: ['/dashboard'],
      },
      expected: null,
    },
    {
      name: 'precedence 1 before 3: logged-out non-admin visiting hidden admin path -> /login',
      input: {
        path: '/classes',
        isLoggedIn: false,
        isAdmin: false,
        pageAccessLoaded: true,
        hiddenPages: ['/classes'],
      },
      expected: '/login',
    },
    {
      name: 'precedence 3 before 4: non-admin admin path redirects even before pageAccessLoaded',
      input: {
        path: '/settings',
        isLoggedIn: true,
        isAdmin: false,
        pageAccessLoaded: false,
        hiddenPages: [],
      },
      expected: '/dashboard',
    },
    {
      name: 'isPageVisible semantics is literally !hiddenPages.includes(path)',
      input: {
        path: '/homework',
        isLoggedIn: true,
        isAdmin: false,
        pageAccessLoaded: true,
        hiddenPages: ['/homework/extra'],
      },
      expected: null,
    },
  ]

  it.each(cases)('$name', ({ input: partial, expected }) => {
    expect(routeAccessDecision(input(partial))).toBe(expected)
  })
})
