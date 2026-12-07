import { registerSW } from 'virtual:pwa-register'
import { categories, FieldError, icons, last, parseBackup, selectTasks, themes, timing, today,
  type Backup, type Fields, type Icon, type Sort, type Task, type TaskDetails, type Theme, type UndatedReason } from './model'
import { createStore } from './store'
import { library } from './library'
import './style.css'

const paths = {
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  book: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 3v18m4-13h4m-4 4h4"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2"/><circle cx="12" cy="12" r="7"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/>',
  arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  alert: '<circle cx="12" cy="12" r="9"/><path d="M12 8v4m0 4h.01"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
} as const
const svg = (name: keyof typeof paths) =>
  '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + paths[name] + '</svg>'
const glyphs: Record<Icon, [string, string]> = {
  home: ['🏠', 'Дом'], sparkles: ['✨', 'Уборка'], laundry: ['🛏️', 'Бельё'], filter: ['💧', 'Вода'],
  plant: ['🌿', 'Растение'], paw: ['🐾', 'Питомец'], heart: ['💜', 'Здоровье'], tool: ['🔧', 'Инструмент'],
}
const escape = (value: string) => value.replace(/[&<>"']/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!)
const shortDate = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'long', timeZone: 'UTC' })
const fullDate = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
const plural = new Intl.PluralRules('ru')
const days = (n: number) => n + ' ' + ({ one: 'день', few: 'дня', many: 'дней', other: 'дня', zero: 'дней', two: 'дня' }[plural.select(n)])
const interval = (n: number) => n === 1 ? 'Каждый день' : 'Каждые ' + days(n)
const statusLabels = { overdue: 'Просрочено', soon: 'Скоро', ok: 'По плану', unscheduled: 'Без срока' }
const undatedLabels = { unknown: 'Не помню', never: 'Ещё не делал' }
const themeLabels: Record<Theme, string> = { system: 'Как на устройстве', light: 'Светлая', dark: 'Тёмная' }
const app = document.querySelector<HTMLDivElement>('#app')!
let data: Backup = { version: 2, tasks: [], theme: 'system' }
let view: 'tasks' | 'library' | 'settings' = 'tasks'
let query = ''
let category = ''
let status = ''
let sort: Sort = 'due'
let date = today()
let toastTimer: number | undefined
let ready = false
let busy = false
const store = createStore()
const changes = typeof BroadcastChannel === 'undefined' ? undefined : new BroadcastChannel('davno-changes')

function applyTheme() {
  document.documentElement.dataset.theme = data.theme
  const dark = data.theme === 'dark' || (data.theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches)
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', dark ? '#171521' : '#f8f7fc')
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme)

app.innerHTML = `
  <aside class="sidebar">
    <button class="brand" data-nav="tasks"><span class="brand-icon">${svg('clock')}</span>Давно<span class="question">?</span></button>
    <nav aria-label="Навигация">
      <button data-nav="tasks">${svg('grid')}<span>Мои дела</span></button>
      <button data-nav="library">${svg('book')}<span>Библиотека</span></button>
      <button data-nav="settings">${svg('settings')}<span>Настройки</span></button>
    </nav>
    <div class="privacy">${svg('lock')} Данные на устройстве</div>
  </aside>
  <main id="main"><p class="loading">Загрузка дел…</p></main>
  <div class="toast" id="toast" hidden><span role="status" id="toast-text"></span><button id="toast-action" hidden>Отменить</button></div>
  <dialog id="dialog"></dialog>`
const main = document.querySelector<HTMLElement>('#main')!
const dialog = document.querySelector<HTMLDialogElement>('#dialog')!
const toast = document.querySelector<HTMLElement>('#toast')!
const toastText = document.querySelector<HTMLElement>('#toast-text')!
const toastAction = document.querySelector<HTMLButtonElement>('#toast-action')!

function notify(message: string, undo?: () => Promise<void>) {
  clearTimeout(toastTimer)
  toast.hidden = false
  toastText.textContent = message
  toastAction.hidden = !undo
  toastAction.onclick = undo ? () => {
    if (busy) return
    toastAction.hidden = true
    void run(undo)
  } : null
  toastTimer = window.setTimeout(() => {
    toast.hidden = true
    toastAction.onclick = null
  }, undo ? 8000 : 4500)
}
function report(error: unknown) {
  notify(error instanceof Error ? error.message : 'Не удалось сохранить изменения.')
}
async function refresh() {
  data = await store.snapshot()
  date = today()
  applyTheme()
  if (view === 'tasks' && document.querySelector('#task-list')) updateDashboard()
  else if (view === 'settings') {
    const theme = document.querySelector<HTMLSelectElement>('#theme')
    if (theme) theme.value = data.theme
  }
}
async function run(action: () => Promise<void>) {
  if (busy || !ready) return
  busy = true
  try { await action() } catch (error) { report(error) } finally { busy = false }
}
async function changed() {
  changes?.postMessage(null)
  await refresh()
}
changes?.addEventListener('message', () => { if (ready) void refresh().catch(report) })
function refreshDate() {
  if (ready && date !== today()) void refresh().catch(report)
}
window.setInterval(refreshDate, 30_000)
document.addEventListener('visibilitychange', refreshDate)

const option = (value: string, text = value) => `<option value="${value}">${text}</option>`
function stat(icon: keyof typeof paths, tone: string, label: string, key: string) {
  return `<button class="stat" data-filter="${key}"><span class="stat-icon ${tone}">${svg(icon)}</span><span><strong data-count="${key}">0</strong><span class="stat-label">${label}</span></span></button>`
}
function dashboard() {
  main.innerHTML = `
    <div class="dashboard">
    <header class="page-head">
      <div><h1>Мои дела</h1><p>Управляйте привычными делами в своём ритме.</p></div>
      <button class="primary" data-action="add">${svg('plus')} Добавить дело</button>
    </header>
    <section class="hero" aria-label="Давно?">
      <div class="hero-summary">${svg('clock')} <span>Помнит то, что забываешь ты.</span></div>
      <div class="hero-copy"><h2>Помнит то, что<br>забываешь ты<span>.</span></h2>
      <p>От замены фильтра до полива растений.<br class="wide"> Все периодические дела в одном месте.</p></div>
      <div class="hero-art" aria-hidden="true"><div class="orbit outer"></div><div class="orbit inner"></div>
        <span class="spark spark-one">✦</span><span class="spark spark-two">✦</span><span class="spark spark-three">✧</span>
        <div class="clock-face"><i></i><i></i><i></i><i></i><span class="clock-hand hour"></span><span class="clock-hand minute"></span><span class="clock-pin"></span></div>
        <div class="clock-check">${svg('check')}</div>
      </div>
    </section>
    <section class="stats" aria-label="Сводка">
      ${stat('grid', 'violet', 'Всего дел', '')}${stat('alert', 'rose', 'Просрочено', 'overdue')}${stat('clock', 'amber', 'Скоро', 'soon')}${stat('check', 'mint', 'По плану', 'ok')}
    </section>
    <section aria-labelledby="list-heading">
      <div class="section-heading"><h2 id="list-heading">Список дел</h2><span id="result-count"></span></div>
      <div class="filters">
        <label class="search">${svg('search')}<input id="query" type="search" placeholder="Поиск по названию" aria-label="Поиск по названию"></label>
        <details class="filter-disclosure">
          <summary>Фильтры<span id="filter-count" hidden></span>${svg('down')}</summary>
          <div class="filter-options">
            <label><span id="category-label">Категория</span><select id="category" aria-labelledby="category-label">${option('', 'Все категории')}${categories.map(item => option(item)).join('')}</select></label>
            <label><span id="status-label">Статус</span><select id="status" aria-labelledby="status-label">${option('', 'Все статусы')}${Object.entries(statusLabels).map(([key, label]) => option(key, label)).join('')}</select></label>
            <label><span id="sort-label">Сортировка</span><select id="sort" aria-labelledby="sort-label">${option('due', 'По сроку')}${option('name', 'По названию')}${option('elapsed', 'По прошедшим дням')}</select></label>
          </div>
        </details>
      </div>
      <div class="task-list" id="task-list"></div>
    </section>
    <section class="suggestion">
      <span class="suggestion-icon">${svg('book')}</span>
      <div><h2>Идеи для ваших дел</h2><p>В библиотеке уже собраны привычные бытовые задачи.</p></div>
      <button class="link-button" data-nav="library">Открыть библиотеку ${svg('arrow')}</button>
    </section></div>`
  const search = document.querySelector<HTMLInputElement>('#query')!
  search.value = query
  search.oninput = () => { query = search.value; updateDashboard() }
  const categoryInput = document.querySelector<HTMLSelectElement>('#category')!
  categoryInput.value = category
  categoryInput.onchange = () => { category = categoryInput.value; updateDashboard() }
  const statusInput = document.querySelector<HTMLSelectElement>('#status')!
  statusInput.value = status
  statusInput.onchange = () => { status = statusInput.value; updateDashboard() }
  const sortInput = document.querySelector<HTMLSelectElement>('#sort')!
  sortInput.value = sort
  sortInput.onchange = () => { sort = sortInput.value as Sort; updateDashboard() }
  updateDashboard()
}

function updateDashboard() {
  const list = document.querySelector<HTMLDivElement>('#task-list')!
  const active = document.activeElement
  const focused = active instanceof HTMLButtonElement && list.contains(active) ? active : undefined
  const dashboard = main.querySelector('.dashboard')!
  dashboard.classList.toggle('has-tasks', data.tasks.length > 0)
  const filterCount = main.querySelector<HTMLElement>('#filter-count')!
  const activeFilters = Number(Boolean(category)) + Number(Boolean(status)) + Number(sort !== 'due')
  filterCount.hidden = activeFilters === 0
  filterCount.textContent = String(activeFilters)
  const rows = selectTasks(data.tasks, query, category, status, sort, date)
  const counts = { '': data.tasks.length, overdue: 0, soon: 0, ok: 0 }
  for (const task of data.tasks) {
    const taskStatus = timing(task, date).status
    if (taskStatus !== 'unscheduled') counts[taskStatus]++
  }
  for (const [key, count] of Object.entries(counts)) {
    const button = document.querySelector<HTMLButtonElement>(`[data-filter="${key}"]`)!
    button.setAttribute('aria-pressed', String(status === key))
    button.querySelector('strong')!.textContent = String(count)
  }
  document.querySelector('#result-count')!.textContent = data.tasks.length ? rows.length + ' / ' + data.tasks.length : ''
  if (!rows.length) {
    const filtered = Boolean(query || category || status)
    list.innerHTML = `<div class="empty"><div class="empty-icon">${svg(filtered ? 'search' : 'grid')}</div>
      <h3>${filtered ? 'Дела не найдены' : 'Здесь будут ваши дела'}</h3>
      <p>${filtered ? 'Попробуйте изменить поиск или фильтры.' : 'Добавьте первое дело и отслеживайте, когда пора повторить.'}</p>
      <button class="secondary" data-action="${filtered ? 'reset' : 'add'}">${filtered ? 'Сбросить фильтры' : svg('plus') + ' Добавить дело'}</button></div>`
  } else list.innerHTML = rows.map(({ task, elapsed, status, remaining, due }) => {
    const name = escape(task.name)
    const label = remaining === 0 ? 'Сегодня' : statusLabels[status]
    const completion = last(task)
    const lastText = completion
      ? shortDate.format(new Date(completion.date + 'T00:00:00Z'))
      : undatedLabels[task.undatedReason ?? 'unknown']
    const ago = elapsed === 0 ? 'Сегодня' : elapsed !== null && elapsed > 0 ? days(elapsed) + ' назад' : ''
    return `<article class="task">
      <span class="task-icon icon-${task.icon}" aria-hidden="true">${glyphs[task.icon][0]}</span>
      <div class="task-copy"><button class="task-name" data-action="details" data-focus="name" data-id="${escape(task.id)}">${name}</button>
      <p>${task.category} <span>·</span> ${interval(task.period)}</p></div>
      <dl class="task-timing">
        <div><dt>Последний раз</dt><dd><strong>${lastText}</strong>${ago ? `<small>${ago}</small>` : ''}</dd></div>
        <div><dt>Следующий срок</dt><dd><strong>${due ? shortDate.format(due) : 'После выполнения'}</strong></dd></div>
      </dl>
      <span class="badge ${status}">${label}</span>
      <div class="task-actions"><button class="icon-button done" data-action="complete" data-id="${escape(task.id)}" aria-label="Отметить выполнение: ${name}" title="Отметить выполнение">${svg('check')}</button>
      <button class="icon-button" data-action="details" data-id="${escape(task.id)}" aria-label="История и настройки: ${name}" title="История и настройки">${svg('more')}</button></div>
    </article>`
  }).join('')
  if (focused) {
    const replacement = [...list.querySelectorAll<HTMLButtonElement>('button')].find(button =>
      button.dataset.id === focused.dataset.id && button.dataset.action === focused.dataset.action &&
      button.dataset.focus === focused.dataset.focus)
    const target = replacement ?? main.querySelector<HTMLInputElement>('#query')
    target?.focus()
  }
}

function render() {
  for (const button of app.querySelectorAll<HTMLButtonElement>('nav [data-nav]')) {
    if (button.dataset.nav === view) button.setAttribute('aria-current', 'page')
    else button.removeAttribute('aria-current')
  }
  if (view === 'tasks') { dashboard(); return }
  if (view === 'library') {
    main.innerHTML = `<header class="page-head"><div><h1>Библиотека</h1><p>Выберите дело и настройте его под свой ритм.</p></div></header>
      <div class="library-grid">${library.map((item, index) => `<article class="template">
        <span class="task-icon icon-${item.icon}" aria-hidden="true">${glyphs[item.icon][0]}</span>
        <div><h2>${item.name}</h2><p>${item.category} · ${interval(item.period)}</p></div>
        <button class="icon-button done" data-action="template" data-index="${index}" aria-label="Добавить: ${item.name}" title="Выбрать шаблон">${svg('plus')}</button>
      </article>`).join('')}</div>`
    return
  }
  main.innerHTML = `<header class="page-head"><div><h1>Настройки</h1></div></header>
    <section class="settings-panel"><h2>Оформление</h2><label class="setting-row">Тема
      <select id="theme">${themes.map(item => option(item, themeLabels[item])).join('')}</select></label></section>
    <section class="settings-panel"><h2>Резервная копия</h2><p>Сохраните дела, историю и тему в JSON или восстановите их из файла.</p>
      <div class="setting-actions"><button class="secondary" data-action="export">Экспортировать JSON</button>
      <button class="secondary" data-action="import">Импортировать JSON</button>
      <input type="file" id="import-file" accept=".json,application/json" hidden></div></section>`
  const theme = document.querySelector<HTMLSelectElement>('#theme')!
  theme.value = data.theme
  theme.onchange = () => void run(async () => { await store.theme(theme.value as Theme); await changed() })
  const fileInput = document.querySelector<HTMLInputElement>('#import-file')!
  fileInput.onchange = () => {
    const file = fileInput.files?.[0]
    fileInput.value = ''
    if (!file) return
    void run(async () => {
      const json = await file.text()
      const backup = parseBackup(json)
      confirmDialog('Заменить локальные данные?', `В файле дел: ${backup.tasks.length}. Импорт заменит текущие дела, историю и тему.`,
        'Заменить данные', async () => { await store.replace(json); await changed(); notify('Данные восстановлены') })
    })
  }
}

function openDialog(title: string, body: string) {
  const wasOpen = dialog.open
  dialog.setAttribute('aria-labelledby', 'dialog-title')
  dialog.innerHTML = `<header class="dialog-head"><h2 id="dialog-title">${escape(title)}</h2>
    <button class="icon-button" data-action="close" aria-label="Закрыть">${svg('close')}</button></header>${body}`
  if (!wasOpen) dialog.showModal()
  else (dialog.querySelector<HTMLElement>('[autofocus]') ?? dialog.querySelector<HTMLElement>('.dialog-head button'))?.focus()
}

function showForm(task?: Task, template?: TaskDetails) {
  const fields = task ?? template
  const completion = task && last(task)
  const dateMode = completion ? 'known' : task?.undatedReason ?? 'known'
  const min = task?.history.at(-2)?.date ?? '0001-01-01'
  openDialog(task ? 'Редактировать дело' : 'Добавить дело', `
    <form id="task-form" novalidate>
      <label>Название<input name="name" required maxlength="100" value="${escape(fields?.name ?? '')}" placeholder="Например, полить растения" autofocus></label>
      <label>Категория<select name="category">${categories.map(item => option(item)).join('')}</select></label>
      <fieldset><legend>Иконка</legend><div class="icon-picker">${icons.map(item => `
        <label title="${glyphs[item][1]}"><input type="radio" name="icon" value="${item}" aria-label="${glyphs[item][1]}" ${item === (fields?.icon ?? 'home') ? 'checked' : ''}><span aria-hidden="true">${glyphs[item][0]}</span></label>`).join('')}</div></fieldset>
      ${completion ? '' : `<label><span id="date-mode-label">Последнее выполнение</span><select name="dateMode" aria-labelledby="date-mode-label">
        ${option('known', 'Указать дату')}${Object.entries(undatedLabels).map(([key, label]) => option(key, label)).join('')}
        </select></label>`}
      <div class="form-pair"><label id="date-field">Дата последнего выполнения<input name="date" type="date" required min="${min}" max="${today()}" value="${completion?.date ?? ''}"></label>
      <label>Период, дней<input name="period" type="number" min="1" max="36500" step="1" required value="${fields?.period ?? 30}"></label></div>
      <p class="form-error" id="task-form-error" role="alert" hidden></p>
      <div class="dialog-actions"><button type="button" class="secondary" data-action="close">Отмена</button>
      <button class="primary" type="submit">Сохранить</button></div>
    </form>`)
  const form = document.querySelector<HTMLFormElement>('#task-form')!
  form.querySelector('select')!.value = fields?.category ?? 'Дом'
  const dateInput = form.querySelector<HTMLInputElement>('[name=date]')!
  const mode = form.querySelector<HTMLSelectElement>('[name=dateMode]')
  const feedback = form.querySelector<HTMLElement>('.form-error')!
  const clearError = () => {
    const invalid = form.querySelector('[aria-invalid]')
    invalid?.removeAttribute('aria-describedby')
    invalid?.removeAttribute('aria-invalid')
    feedback.hidden = true
  }
  form.addEventListener('input', clearError)
  if (mode) {
    mode.value = dateMode
    const updateDateInput = () => {
      dateInput.disabled = mode.value !== 'known'
      form.querySelector<HTMLElement>('#date-field')!.hidden = dateInput.disabled
    }
    mode.onchange = updateDateInput
    updateDateInput()
  }
  form.onsubmit = event => {
    event.preventDefault()
    clearError()
    const values = new FormData(form)
    void run(async () => {
      const details = { name: String(values.get('name')), category: values.get('category') as Fields['category'],
        icon: values.get('icon') as Icon, period: Number(values.get('period')) }
      const entered: Fields = mode && mode.value !== 'known'
        ? { ...details, date: null, undatedReason: mode.value as UndatedReason }
        : { ...details, date: dateInput.value }
      try {
        await store.save(entered, task && { id: task.id, previous: completion })
      } catch (error) {
        feedback.textContent = error instanceof Error && !(error instanceof DOMException)
          ? error.message : 'Не удалось сохранить дело.'
        feedback.hidden = false
        if (error instanceof FieldError) {
          const input = form.querySelector<HTMLElement>(`[name="${error.field}"]`)
          input?.setAttribute('aria-invalid', 'true')
          input?.setAttribute('aria-describedby', feedback.id)
          input?.focus()
        }
        return
      }
      dialog.close()
      await changed()
      if (view === 'library') { view = 'tasks'; render() }
      notify(task ? 'Изменения сохранены' : 'Дело добавлено')
    })
  }
}

function showDetails(task: Task) {
  openDialog(task.name, `<p class="detail-meta">${task.category} · ${interval(task.period)}</p>
    <h3>История выполнений</h3>${task.history.length ? `<ol class="history">${[...task.history].reverse().map(event =>
      `<li><time datetime="${event.date}">${fullDate.format(new Date(event.date + 'T00:00:00Z'))}</time></li>`).join('')}</ol>`
      : '<p class="history-empty">Пока нет отметок о выполнении.</p>'}
    <div class="dialog-actions"><button class="danger" data-action="delete" data-id="${escape(task.id)}">Удалить дело</button>
    <button class="secondary" data-action="edit" data-id="${escape(task.id)}">Редактировать</button></div>`)
}
function confirmDialog(title: string, message: string, label: string, action: () => Promise<void>) {
  openDialog(title, `<p class="confirm-copy">${escape(message)}</p><div class="dialog-actions">
    <button class="secondary" data-action="close" autofocus>Отмена</button>
    <button class="danger" id="confirm-action">${escape(label)}</button></div>`)
  document.querySelector<HTMLButtonElement>('#confirm-action')!.onclick = () => void run(async () => {
    await action()
    dialog.close()
  })
}

app.addEventListener('click', event => {
  const button = (event.target as Element).closest<HTMLButtonElement>('button')
  if (!button || !ready) return
  if (button.dataset.nav) {
    view = button.dataset.nav as typeof view
    render()
    window.scrollTo(0, 0)
    return
  }
  if (button.dataset.filter !== undefined) {
    status = button.dataset.filter
    document.querySelector<HTMLSelectElement>('#status')!.value = status
    updateDashboard()
    return
  }
  const task = data.tasks.find(item => item.id === button.dataset.id)
  switch (button.dataset.action) {
    case 'add': showForm(); break
    case 'template': showForm(undefined, library[Number(button.dataset.index)]); break
    case 'details': if (task) showDetails(task); break
    case 'edit': if (task) showForm(task); break
    case 'close': dialog.close(); break
    case 'reset':
      query = ''; category = ''; status = ''
      for (const field of main.querySelectorAll<HTMLInputElement | HTMLSelectElement>('#query, #category, #status')) field.value = ''
      updateDashboard()
      break
    case 'delete':
      if (task) confirmDialog('Удалить дело?', `«${task.name}» и вся его история будут удалены.`, 'Удалить',
        async () => { await store.remove(task.id); await changed(); notify('Дело удалено') })
      break
    case 'complete':
      if (task) void run(async () => {
        const eventId = await store.complete(task.id)
        if (!eventId) {
          if (toastAction.hidden) notify('Сегодня уже отмечено')
          return
        }
        await changed()
        notify('Выполнение отмечено', async () => {
          const undone = await store.undo(task.id, eventId)
          await changed()
          notify(undone ? 'Отметка отменена' : 'Отметка уже изменилась')
        })
      })
      break
    case 'import': document.querySelector<HTMLInputElement>('#import-file')?.click(); break
    case 'export':
      void run(async () => {
        const backup = await store.snapshot()
        const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }))
        const link = document.createElement('a')
        link.href = url
        link.download = `davno-${today()}.json`
        document.body.append(link)
        link.click()
        link.remove()
        window.setTimeout(() => URL.revokeObjectURL(url), 30_000)
        notify('Резервная копия готова')
      })
      break
  }
})

void store.snapshot().then(snapshot => {
  data = snapshot
  ready = true
  applyTheme()
  render()
}).catch(() => {
  main.innerHTML = '<p role="alert">Не удалось открыть хранилище. Проверьте, разрешено ли браузеру сохранять данные, и обновите страницу.</p>'
})
registerSW()
