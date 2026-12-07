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
    return { version: 1, tasks, theme: theme ?? 'system' }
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
    async save(fields: Fields, edit?: { id: string; previous: Completion }) {
      const { date, ...details } = fields
      if (edit) {
        await change(edit.id, task => {
          const current = last(task)
          const dateChanged = edit.previous.date !== date
          if (dateChanged && current.id !== edit.previous.id) {
            throw new Error('История изменилась. Откройте дело заново, чтобы исправить дату.')
          }
          validateFields({ ...fields, date: dateChanged ? date : current.date }, task.history[task.history.length - 2]?.date)
          Object.assign(task, details, { name: details.name.trim() })
          if (dateChanged) task.history[task.history.length - 1] = { id: crypto.randomUUID(), date }
          return true
        })
        return
      }
      validateFields(fields)
      await (await db).add('tasks', { ...details, name: details.name.trim(), id: crypto.randomUUID(),
        history: [{ id: crypto.randomUUID(), date }] })
    },
    async remove(id: string) { await (await db).delete('tasks', id) },
    async complete(id: string, date = today()) {
      const event = { id: crypto.randomUUID(), date }
      let added = false
      await change(id, task => {
        if (last(task).date >= date) return false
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
        if (index <= 0) return false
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
