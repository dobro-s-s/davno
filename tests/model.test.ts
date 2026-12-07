import { describe, expect, it } from 'vitest'
import { parseBackup, selectTasks, timing, today, validDate, type Task } from '../src/model'

const task: Task = { id: '1', name: 'Фильтр', category: 'Дом', icon: 'filter', period: 7,
  history: [{ id: '1', date: '2024-03-07' }] }

describe('Календарь', () => {
  it('учитывает високосные даты и локальный день', () => {
    expect(validDate('2024-02-29')).toBe(true)
    expect(validDate('2023-02-29')).toBe(false)
    expect(today(new Date(2024, 1, 29, 23, 59))).toBe('2024-02-29')
    expect(timing({ ...task, history: [{ id: '1', date: '2024-02-28' }] }, '2024-03-01').elapsed).toBe(2)
  })
  it('считает календарные дни и различает границы срока', () => {
    expect(timing(task, '2024-03-10')).toMatchObject({ elapsed: 3, remaining: 4, status: 'ok' })
    expect(timing(task, '2024-03-11')).toMatchObject({ elapsed: 4, remaining: 3, status: 'soon' })
    expect(timing(task, '2024-03-14')).toMatchObject({ remaining: 0, status: 'soon' })
    expect(timing(task, '2024-03-15')).toMatchObject({ remaining: -1, status: 'overdue' })
  })
  it('совмещает поиск, фильтры и сортировку', () => {
    const older: Task = { ...task, id: '2', name: 'Бельё', period: 40, history: [{ id: '2', date: '2024-03-01' }] }
    const newer: Task = { ...task, id: '3', name: 'Зубная щётка', category: 'Здоровье' }
    const tasks = [task, older, newer]
    const names = (query: string, category: string, status: string, sort: 'due' | 'name' | 'elapsed') =>
      selectTasks(tasks, query, category, status, sort, '2024-03-15').map(row => row.task.name)
    expect(names(' фИЛЬТР ', 'Дом', 'overdue', 'due')).toEqual(['Фильтр'])
    expect(names('', 'Здоровье', 'ok', 'due')).toEqual([])
    expect(names('', 'Дом', '', 'due')).toEqual(['Фильтр', 'Бельё'])
    expect(names('', '', '', 'name')).toEqual(['Бельё', 'Зубная щётка', 'Фильтр'])
    expect(names('', '', '', 'elapsed')).toEqual(['Бельё', 'Зубная щётка', 'Фильтр'])
  })
  it('не рассчитывает срок без даты и оставляет такие дела в конце сортировки по времени', () => {
    const undated: Task = { ...task, id: '2', name: 'Бельё', history: [], undatedReason: 'never' }
    expect(timing(undated, '2024-03-15')).toEqual({ elapsed: null, remaining: null, due: null, status: 'unscheduled' })
    for (const sort of ['due', 'elapsed'] as const) {
      expect(selectTasks([undated, task], '', '', '', sort, '2024-03-15').map(row => row.task.id)).toEqual(['1', '2'])
    }
    expect(selectTasks([task, undated], '', '', 'unscheduled', 'name')).toHaveLength(1)
  })
})

describe('Резервная копия', () => {
  it('восстанавливает поддерживаемый формат и отклоняет повреждённые данные', () => {
    const backup = { version: 1, theme: 'dark', tasks: [task] }
    expect(parseBackup(JSON.stringify(backup))).toEqual({ ...backup, version: 2 })
    const invalid = [
      '{', JSON.stringify({ ...backup, version: 3 }), JSON.stringify({ ...backup, tasks: [task, task] }),
      JSON.stringify({ ...backup, tasks: [{ ...task, period: 0 }] }),
      JSON.stringify({ ...backup, tasks: [{ ...task, history: [...task.history, { id: '2', date: '2024-03-06' }] }] }),
    ]
    for (const file of invalid) expect(() => parseBackup(file)).toThrow()
  })
  it('сохраняет причины отсутствия даты в формате 2 и отклоняет пустую историю без причины', () => {
    const tasks = [{ ...task, history: [], undatedReason: 'unknown' },
      { ...task, id: '2', history: [], undatedReason: 'never' }]
    const backup = { version: 2, tasks, theme: 'system' }
    expect(parseBackup(JSON.stringify(backup))).toEqual(backup)
    expect(() => parseBackup(JSON.stringify({ ...backup, version: 1 }))).toThrow()
    expect(() => parseBackup(JSON.stringify({ ...backup, tasks: [{ ...task, history: [] }] }))).toThrow()
  })
})
