/**
 * Navigation & route metadata for Teacher Desk web shell.
 *
 * i18n convention: `titleKey` and `ROLE_LABEL_KEYS` values are FULL namespace-qualified
 * i18next keys of the form `'layout:<key>'` (e.g. `'layout:menuDashboard'`). With
 * `nsSeparator: ':'`, `t(item.titleKey)` resolves them directly (both `useTranslation()`
 * and `useTranslation('layout')` handle the explicit `layout:` prefix).
 *
 * `title` (Chinese string) and `ROLE_LABELS` are retained ONLY as legacy non-rendering
 * metadata (e.g. Task 6 PageAccess reference table if it chooses legacy names). UI code
 * must always render `t(item.titleKey)` / `t(ROLE_LABEL_KEYS[role])`, never raw `title`.
 */

export interface PageMeta {
  path: string
  title: string
  inMenu: boolean
  adminOnly: boolean
  titleKey: string
}

export interface RouteDescriptor {
  path: string
  name: string
  titleKey: string
  requiresAdmin: boolean
}

export const PAGE_REGISTRY: readonly PageMeta[] = [
  { path: '/dashboard', title: '数据仪表盘', inMenu: true, adminOnly: false, titleKey: 'layout:menuDashboard' },
  { path: '/classes', title: '班级管理', inMenu: true, adminOnly: true, titleKey: 'layout:menuClasses' },
  { path: '/students', title: '学生管理', inMenu: true, adminOnly: false, titleKey: 'layout:menuStudents' },
  { path: '/seating', title: '换座位', inMenu: true, adminOnly: false, titleKey: 'layout:menuSeating' },
  { path: '/conduct-scores', title: '操行分记录', inMenu: true, adminOnly: false, titleKey: 'layout:menuConductScores' },
  { path: '/conduct-details', title: '操行分明细', inMenu: false, adminOnly: false, titleKey: 'layout:menuConductDetails' },
  { path: '/scores', title: '成绩管理', inMenu: true, adminOnly: false, titleKey: 'layout:menuScores' },
  { path: '/attendance', title: '考勤管理', inMenu: true, adminOnly: false, titleKey: 'layout:menuAttendance' },
  { path: '/analysis', title: '成绩分析', inMenu: true, adminOnly: false, titleKey: 'layout:menuAnalysis' },
  { path: '/users', title: '用户管理', inMenu: true, adminOnly: true, titleKey: 'layout:menuUsers' },
  { path: '/teachers', title: '任课教师', inMenu: true, adminOnly: false, titleKey: 'layout:menuTeachers' },
  { path: '/subjects', title: '科目管理', inMenu: true, adminOnly: false, titleKey: 'layout:menuSubjects' },
  { path: '/semesters', title: '学期管理', inMenu: true, adminOnly: true, titleKey: 'layout:menuSemesters' },
  { path: '/logs', title: '操作日志', inMenu: true, adminOnly: true, titleKey: 'layout:menuLogs' },
  { path: '/points', title: '积分系统', inMenu: true, adminOnly: false, titleKey: 'layout:menuPoints' },
  { path: '/points-display', title: '积分展示', inMenu: false, adminOnly: false, titleKey: 'layout:menuPointsDisplay' },
  { path: '/homework', title: '作业管理', inMenu: true, adminOnly: false, titleKey: 'layout:menuHomework' },
  { path: '/notifications', title: '通知中心', inMenu: true, adminOnly: false, titleKey: 'layout:menuNotifications' },
  { path: '/settings', title: '系统设置', inMenu: true, adminOnly: true, titleKey: 'layout:menuSettings' },
]

/** Exact 6 legacy router meta.requiresAdmin paths (includes /page-access, excludes /teachers). */
export const ADMIN_REQUIRED_PATHS: readonly string[] = [
  '/classes',
  '/users',
  '/semesters',
  '/logs',
  '/settings',
  '/page-access',
]

/** Exact 21 protected teacher URL paths (all protected routes, excluding /login). */
export const PROTECTED_ROUTE_PATHS: readonly string[] = [
  '/dashboard',
  '/classes',
  '/students',
  '/seating',
  '/conduct-scores',
  '/conduct-details',
  '/scores',
  '/attendance',
  '/analysis',
  '/users',
  '/teachers',
  '/subjects',
  '/semesters',
  '/logs',
  '/points',
  '/points-display',
  '/settings',
  '/homework',
  '/notifications',
  '/page-access',
  '/profile',
]

const ROUTE_TITLES: Record<string, { name: string; titleKey: string }> = {
  '/login': { name: 'Login', titleKey: 'layout:login' },
  '/dashboard': { name: 'Dashboard', titleKey: 'layout:menuDashboard' },
  '/classes': { name: 'Classes', titleKey: 'layout:menuClasses' },
  '/students': { name: 'Students', titleKey: 'layout:menuStudents' },
  '/seating': { name: 'Seating', titleKey: 'layout:menuSeating' },
  '/conduct-scores': { name: 'ConductScores', titleKey: 'layout:menuConductScores' },
  '/conduct-details': { name: 'ConductDetails', titleKey: 'layout:menuConductDetails' },
  '/scores': { name: 'Scores', titleKey: 'layout:menuScores' },
  '/attendance': { name: 'Attendance', titleKey: 'layout:menuAttendance' },
  '/analysis': { name: 'Analysis', titleKey: 'layout:menuAnalysis' },
  '/users': { name: 'Users', titleKey: 'layout:menuUsers' },
  '/teachers': { name: 'Teachers', titleKey: 'layout:menuTeachers' },
  '/subjects': { name: 'Subjects', titleKey: 'layout:menuSubjects' },
  '/semesters': { name: 'Semesters', titleKey: 'layout:menuSemesters' },
  '/logs': { name: 'Logs', titleKey: 'layout:menuLogs' },
  '/points': { name: 'Points', titleKey: 'layout:menuPoints' },
  '/points-display': { name: 'PointsDisplay', titleKey: 'layout:menuPointsDisplay' },
  '/settings': { name: 'Settings', titleKey: 'layout:menuSettings' },
  '/homework': { name: 'Homework', titleKey: 'layout:menuHomework' },
  '/notifications': { name: 'Notifications', titleKey: 'layout:menuNotifications' },
  '/page-access': { name: 'PageAccess', titleKey: 'layout:menuPageAccess' },
  '/profile': { name: 'Profile', titleKey: 'layout:profile' },
}

/** All 22 teacher URLs (public /login first, then 21 protected routes). */
export const ALL_ROUTES: readonly RouteDescriptor[] = [
  '/login',
  ...PROTECTED_ROUTE_PATHS,
].map((path) => ({
  path,
  name: ROUTE_TITLES[path].name,
  titleKey: ROUTE_TITLES[path].titleKey,
  requiresAdmin: ADMIN_REQUIRED_PATHS.includes(path),
}))

/**
 * PageAccess non-hideable checkboxes per role (Task 6 PageAccess UI protection semantics):
 * dashboard and profile cannot be hidden for a role.
 */
export const NON_HIDEABLE_PATHS: readonly string[] = ['/dashboard', '/profile']

/** Admin-only pages that admins can always access even if listed in hidden_pages. */
export const ADMIN_ALWAYS_ACCESSIBLE_PATHS: readonly string[] = ['/page-access']

export const ROLE_LABEL_KEYS: Record<string, string> = {
  admin: 'layout:roleAdmin',
  class_teacher: 'layout:roleClassTeacher',
  teacher: 'layout:roleTeacher',
}

/** Legacy metadata map (never render raw when locale may be non-Chinese; use ROLE_LABEL_KEYS + t()). */
export const ROLE_LABELS: Record<string, string> = {
  admin: '管理员',
  class_teacher: '班主任',
  teacher: '任课教师',
}
