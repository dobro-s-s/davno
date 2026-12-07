export const categories = ['Дом', 'Техника', 'Здоровье', 'Растения', 'Питомцы', 'Другое'] as const
export const icons = ['home', 'sparkles', 'laundry', 'filter', 'plant', 'paw', 'heart', 'tool'] as const
export const themes = ['system', 'light', 'dark'] as const
export type Theme = typeof themes[number]
export type Category = typeof categories[number]
export type Icon = typeof icons[number]
export type Status = 'overdue' | 'soon' | 'ok'
export type Sort = 'due' | 'name' | 'elapsed'
export interface Completion { id: string; date: string }
export interface Task {
  id: string
  name: string
  category: Category
  icon: Icon
  period: number
  history: Completion[]
}
export type Fields = Pick<Task, 'name' | 'category' | 'icon' | 'period'> & { date: string }
export interface Backup { version: 1; tasks: Task[]; theme: Theme }

const dayMs = 86_400_000
export function today(now = new Date()): string {
  return [String(now.getFullYear()).padStart(4, '0'), String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0')].join('-')
}
const dateNumber = (date: string) => Date.parse(date + 'T00:00:00Z') / dayMs
export function validDate(date: unknown): date is string {
  return typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    date >= '0001-01-01' && Number.isFinite(dateNumber(date)) &&
    new Date(dateNumber(date) * dayMs).toISOString().slice(0, 10) === date
}
export const last = (task: Task) => task.history[task.history.length - 1]
export function timing(task: Task, date = today()) {
  const elapsed = dateNumber(date) - dateNumber(last(task).date)
  const remaining = task.period - elapsed
  const status: Status = remaining < 0 ? 'overdue' : remaining <= 3 ? 'soon' : 'ok'
  const due = new Date((dateNumber(last(task).date) + task.period) * dayMs)
  return { elapsed, remaining, status, due }
}
const collator = new Intl.Collator('ru')
export function selectTasks(tasks: Task[], query: string, category: string, status: string, sort: Sort, date = today()) {
  const needle = query.trim().toLocaleLowerCase('ru')
  return tasks.map(task => ({ task, ...timing(task, date) }))
    .filter(row => row.task.name.toLocaleLowerCase('ru').includes(needle) &&
      (!category || row.task.category === category) && (!status || row.status === status))
    .sort((a, b) => {
      const name = collator.compare(a.task.name, b.task.name)
      if (sort === 'name') return name
      return (sort === 'elapsed' ? b.elapsed - a.elapsed : a.remaining - b.remaining) || name
    })
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
function oneOf<T extends string>(list: readonly T[], value: unknown): value is T {
  return typeof value === 'string' && list.some(item => item === value)
}
function validId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 120
}
function validDetails(value: Record<string, unknown>) {
  return typeof value.name === 'string' && value.name.trim().length > 0 && value.name.length <= 100 &&
    oneOf(categories, value.category) && oneOf(icons, value.icon) &&
    typeof value.period === 'number' && Number.isInteger(value.period) && value.period >= 1 && value.period <= 36500
}
export function validateFields(fields: Fields, minimum?: string, date = today()) {
  if (!validDetails({ ...fields })) throw new Error('Укажите название и период от 1 до 36 500 дней.')
  if (!validDate(fields.date) || fields.date > date || (minimum && fields.date < minimum)) {
    throw new Error('Проверьте дату последнего выполнения.')
  }
}
export function parseBackup(json: string): Backup {
  const error = () => new Error('Файл не соответствует формату резервной копии «Давно?».')
  let value: unknown
  try { value = JSON.parse(json) } catch { throw error() }
  if (!record(value) || value.version !== 1 || !oneOf(themes, value.theme) || !Array.isArray(value.tasks)) {
    throw error()
  }
  const taskIds = new Set<string>()
  const tasks = value.tasks.map((task: unknown): Task => {
    if (!record(task) || !validId(task.id) || taskIds.has(task.id) || !validDetails(task) ||
        !Array.isArray(task.history) || !task.history.length) throw error()
    taskIds.add(task.id)
    const eventIds = new Set<string>()
    let previous = ''
    const history = task.history.map((event: unknown): Completion => {
      if (!record(event) || !validId(event.id) || eventIds.has(event.id) ||
          !validDate(event.date) || event.date < previous) throw error()
      previous = event.date
      eventIds.add(event.id)
      return { id: event.id, date: event.date }
    })
    return { id: task.id, name: (task.name as string).trim(), category: task.category as Category,
      icon: task.icon as Icon, period: task.period as number, history }
  })
  return { version: 1, tasks, theme: value.theme }
}
