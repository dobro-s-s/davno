import { openDB, type DBSchema } from 'idb'
import { last, parseBackup, today, validateFields, type Backup, type Completion, type Fields, type Task, type Theme } from './model'

interface Database extends DBSchema {
  tasks: { key: string; value: Task }
  settings: { key: 'theme'; value: Theme }
}

export function createStore(name = 'davno-v1') {
  const db = openDB<Database>(name, 1, {
    upgrade(database) {
      database.createObjectStore('tasks', { keyPath: 'id' })
      database.createObjectStore('settings')
    },
  })
  async function snapshot(): Promise<Backup> {
    const tx = (await db).transaction(['tasks', 'settings'])
    const [tasks, theme] = await Promise.all([tx.objectStore('tasks').getAll(), tx.objectStore('settings').get('theme')])
    await tx.done
    return { version: 2, tasks, theme: theme ?? 'system' }
  }
  async function change(id: string, update: (task: Task) => boolean) {
    const tx = (await db).transaction('tasks', 'readwrite')
    const task = await tx.store.get(id)
    if (!task) throw new Error('Дело больше недоступно.')
    if (update(task)) await tx.store.put(task)
    await tx.done
  }
  return {
    snapshot,
    async save(fields: Fields, edit?: { id: string; previous?: Completion }) {
      const { date, name, category, icon, period } = fields
      const details = { name: name.trim(), category, icon, period }
      if (edit) {
        await change(edit.id, task => {
          const current = last(task)
          const dateChanged = (edit.previous?.date ?? null) !== date
          if (dateChanged && current?.id !== edit.previous?.id) {
            throw new Error('История изменилась. Откройте дело заново, чтобы исправить дату.')
          }
          if (date === null && current && dateChanged) {
            throw new Error('Дата уже записана в истории. Укажите точную дату.')
          }
          const effectiveFields = !dateChanged && current ? { ...fields, date: current.date } : fields
          validateFields(effectiveFields, task.history.at(-2)?.date)
          Object.assign(task, details)
          if (date === null && !current) task.undatedReason = fields.undatedReason
          if (date !== null && dateChanged) {
            const completion = { id: crypto.randomUUID(), date }
            if (current) task.history[task.history.length - 1] = completion
            else {
              task.history.push(completion)
              delete task.undatedReason
            }
          }
          return true
        })
        return
      }
      validateFields(fields)
      await (await db).add('tasks', { ...details, id: crypto.randomUUID(),
        ...(fields.date === null
          ? { history: [], undatedReason: fields.undatedReason }
          : { history: [{ id: crypto.randomUUID(), date: fields.date }] }) })
    },
    async remove(id: string) { await (await db).delete('tasks', id) },
    async complete(id: string, date = today()) {
      const event = { id: crypto.randomUUID(), date }
      let added = false
      await change(id, task => {
        const current = last(task)
        if (current && current.date >= date) return false
        task.history.push(event)
        added = true
        return true
      })
      return added ? event.id : undefined
    },
    async undo(id: string, eventId: string) {
      let undone = false
      await change(id, task => {
        const index = task.history.findIndex(event => event.id === eventId)
        if (index < 0 || (index === 0 && !task.undatedReason)) return false
        task.history.splice(index, 1)
        undone = true
        return true
      })
      return undone
    },
    async theme(theme: Theme) { await (await db).put('settings', theme, 'theme') },
    async replace(json: string) {
      const backup = parseBackup(json)
      const tx = (await db).transaction(['tasks', 'settings'], 'readwrite')
      const tasks = tx.objectStore('tasks')
      await Promise.all([tasks.clear(), ...backup.tasks.map(task => tasks.add(task)),
        tx.objectStore('settings').put(backup.theme, 'theme'), tx.done])
    },
  }
}
