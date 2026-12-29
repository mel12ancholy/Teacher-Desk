import fs from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { apiClient } from '@web/app/apiClient'
import {
  archiveHomework,
  createHomework,
  deleteHomework,
  getHomework,
  listClasses,
  listHomeworks,
  listSubjects,
  updateHomework,
} from './api'

describe('homework api serialization via shared apiClient', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('uses plural /homeworks router prefix via apiClient without axios or raw fetch', () => {
    const src = fs.readFileSync(path.resolve(process.cwd(), 'apps/web/src/features/homework/api.ts'), 'utf-8')
    expect(src.includes('axios')).toBe(false)
    expect(/fetch\s*\(/.test(src)).toBe(false)
    expect(src.includes('/homeworks')).toBe(true)
    expect(src.includes("'/homework'")).toBe(false)
  })

  it('serializes list filters with archived=false default and omitting null filters', async () => {
    const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValue({ total: 0, data: [] } as never)
    await listHomeworks({ page: 1, page_size: 20, archived: false, class_id: null, subject_id: null })
    expect(getSpy).toHaveBeenLastCalledWith('/homeworks', {
      params: { page: 1, page_size: 20, archived: false },
    })

    await listHomeworks({ page: 2, page_size: 50, archived: true, class_id: 3, subject_id: 7 })
    expect(getSpy).toHaveBeenLastCalledWith('/homeworks', {
      params: { page: 2, page_size: 50, archived: true, class_id: 3, subject_id: 7 },
    })

    await listHomeworks({ page: 1, page_size: 20, archived: null })
    expect(getSpy).toHaveBeenLastCalledWith('/homeworks', {
      params: { page: 1, page_size: 20 },
    })
  })

  it('calls classes and subjects endpoints directly on this feature api', async () => {
    const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValue([] as never)
    await listClasses()
    expect(getSpy).toHaveBeenLastCalledWith('/classes')
    await listSubjects()
    expect(getSpy).toHaveBeenLastCalledWith('/subjects')
    await getHomework(12)
    expect(getSpy).toHaveBeenLastCalledWith('/homeworks/12')
  })

  it('sends exact HomeworkCreate and HomeworkUpdate bodies (no class_id in update)', async () => {
    const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValue({} as never)
    const putSpy = vi.spyOn(apiClient, 'put').mockResolvedValue({} as never)

    const createBody = {
      title: '练习一',
      content: '课本P10',
      class_id: 2,
      subject_id: 4,
      due_date: '2026-12-30T18:00:00',
    }
    await createHomework(createBody)
    expect(postSpy).toHaveBeenLastCalledWith('/homeworks', createBody)

    const updateBody = {
      title: '练习一(改)',
      content: null,
      subject_id: null,
      due_date: null,
    }
    await updateHomework(9, updateBody)
    expect(putSpy).toHaveBeenLastCalledWith('/homeworks/9', updateBody)
    expect(putSpy.mock.calls.at(-1)?.[1]).not.toHaveProperty('class_id')
  })

  it('uses PUT /homeworks/{id}/archive with is_archived body and DELETE for removal', async () => {
    const putSpy = vi.spyOn(apiClient, 'put').mockResolvedValue({} as never)
    const delSpy = vi.spyOn(apiClient, 'delete').mockResolvedValue({} as never)

    await archiveHomework(5, true)
    expect(putSpy).toHaveBeenLastCalledWith('/homeworks/5/archive', { is_archived: true })
    await archiveHomework(5, false)
    expect(putSpy).toHaveBeenLastCalledWith('/homeworks/5/archive', { is_archived: false })
    await deleteHomework(5)
    expect(delSpy).toHaveBeenLastCalledWith('/homeworks/5')
  })
})
