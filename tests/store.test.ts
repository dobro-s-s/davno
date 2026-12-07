import 'fake-indexeddb/auto'
import { expect, it } from 'vitest'
import { last, type Fields } from '../src/model'
import { createStore } from '../src/store'

const fields: Fields = { name: ' Сменить фильтр ', category: 'Дом', icon: 'filter', date: '2024-03-07', period: 30 }
const open = () => createStore(crypto.randomUUID())

it('добавляет, редактирует и удаляет дело вместе с историей', async () => {
  const store = open()
  await store.save(fields)
  const [task] = (await store.snapshot()).tasks
  expect(task.name).toBe('Сменить фильтр')
  await store.complete(task.id, '2024-03-14')
  const current = (await store.snapshot()).tasks[0]
  const edit = { id: current.id, previous: last(current) }
  await expect(store.save({ ...fields, date: '2024-03-06' }, edit)).rejects.toThrow('Проверьте дату')
  await store.save({ ...fields, date: '2024-03-15', period: 20 }, edit)
  const [edited] = (await store.snapshot()).tasks
  expect(edited.period).toBe(20)
  expect(edited.history.map(event => event.date)).toEqual(['2024-03-07', '2024-03-15'])
  await store.remove(task.id)
  expect((await store.snapshot()).tasks).toEqual([])
})

it('атомарно защищает от дублей и отменяет выбранную отметку', async () => {
  const name = crypto.randomUUID()
  const store = createStore(name)
  const secondTab = createStore(name)
  await store.save(fields)
  const [task] = (await store.snapshot()).tasks
  const ids = await Promise.all([store.complete(task.id, '2024-03-14'), secondTab.complete(task.id, '2024-03-14')])
  expect(ids.filter(Boolean)).toHaveLength(1)
  expect(last((await store.snapshot()).tasks[0]).date).toBe('2024-03-14')
  expect(await store.undo(task.id, ids.find(Boolean)!)).toBe(true)
  expect((await store.snapshot()).tasks).toEqual([task])
})

it('заменяет хранилище целиком и сохраняет данные при ошибке', async () => {
  const from = open()
  const to = open()
  await from.save(fields)
  await from.theme('dark')
  await to.save({ ...fields, name: 'Старое дело' })
  const original = await from.snapshot()
  await to.replace(JSON.stringify(original))
  expect(await to.snapshot()).toEqual(original)
  await expect(to.replace('{"version":1,"tasks":[]}')).rejects.toThrow()
  expect(await to.snapshot()).toEqual(original)
})

it('сохраняет отметку из другой вкладки при редактировании названия', async () => {
  const store = open()
  await store.save(fields)
  const [task] = (await store.snapshot()).tasks
  const edit = { id: task.id, previous: last(task) }
  await store.complete(task.id, '2024-03-14')
  await expect(store.save({ ...fields, date: '2024-03-12' }, edit)).rejects.toThrow('История изменилась')
  await store.save({ ...fields, name: 'Новое название' }, edit)
  const [updated] = (await store.snapshot()).tasks
  expect(updated.name).toBe('Новое название')
  expect(updated.history.map(event => event.date)).toEqual(['2024-03-07', '2024-03-14'])
})
