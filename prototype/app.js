'use strict'
// A local, one-day sandbox. The six previous days are read-only examples.
const key = 'foodiepet-prototype-1'
const initial = () => ({
  lang: 'ru',
  dark: false,
  pet: 0,
  pats: 0,
  offline: false,
  entries: [
    { id: 0, type: 0, grams: 250 },
    { id: 1, type: 1, grams: 350 },
    { id: 2, type: 3, grams: 180 },
  ],
})
let state = initial()
try {
  const saved = JSON.parse(localStorage.getItem(key))
  if (saved) state = saved
} catch {
  /* Private browsers may disable storage. */
}

const $ = (selector) => document.querySelector(selector)
const dialog = $('dialog')
const t = (ru, en) => (state.lang === 'ru' ? ru : en)
const unit = () => t('г', 'g')
const kcal = () => t('ккал', 'kcal')
const mealTypes = () => [
  t('Завтрак', 'Breakfast'),
  t('Обед', 'Lunch'),
  t('Ужин', 'Dinner'),
  t('Перекус', 'Snack'),
]
const names = () => [t('Персик', 'Peach'), t('Бруно', 'Bruno'), t('Ириска', 'Toffee')]
const species = () => [t('Котик', 'Kitten'), t('Собачка', 'Puppy'), t('Морская свинка', 'Guinea pig')]
const tabs = () => [
  t('Главная', 'Home'),
  t('Дневник', 'Diary'),
  t('Питомцы', 'Pets'),
  t('Статистика', 'Stats'),
]
const nutrients = () => [t('Белки', 'Protein'), t('Жиры', 'Fat'), t('Углеводы', 'Carbs')]
// Illustrative portions and nutrition per 100 g, in atlas order.
const foods = [
  ['Овсянка с ягодами', 'Oats with berries', 250, 88, 3, 1.6, 15],
  ['Салат с курицей', 'Chicken salad', 350, 166, 15, 9, 6],
  ['Яблоко', 'Apple', 180, 52, 0.3, 0.2, 14],
  ['Банан', 'Banana', 120, 89, 1, 0.3, 23],
  ['Яичница', 'Fried eggs', 100, 190, 13, 15, 1],
  ['Капучино', 'Cappuccino', 200, 48, 3, 2, 4.5],
  ['Сырники', 'Cheese pancakes', 150, 210, 14, 9, 18],
  ['Лосось с рисом', 'Salmon and rice', 300, 170, 13, 6, 16],
  ['Круассан', 'Croissant', 70, 406, 8, 21, 46],
].map(([ru, en, grams, ...values], id) => ({ ru, en, grams, values, id }))
const goals = [2000, 100, 67, 250]
const historyKcal = [1540, 1760, 1425, 1980, 1660, 1850]
const photo = (id) =>
  `<span aria-hidden="true" class="dish" style="background-position:${(id % 3) * 50}% ${Math.floor(id / 3) * 50}%"></span>`
const title = (id) => foods[id][state.lang]
const amount = (entry, i = 0) => (foods[entry.id].values[i] * entry.grams) / 100
const total = (i) => Math.round(state.entries.reduce((sum, e) => sum + amount(e, i), 0))
const xp = () => 238 + state.pats + [0, 10, 15, 20, 40][new Set(state.entries.map((e) => e.type)).size]
const pet = () => names()[state.pet]
const patLabel = () => t('Погладить', 'Pet')
const addLabel = () => t('Добавить еду', 'Add food')
const formatDate = (offset, options) => {
  const d = new Date()
  d.setDate(d.getDate() + offset)
  return d.toLocaleDateString(t('ru-RU', 'en-US'), options)
}
let page = 0,
  draft,
  toastTimer
function notify(message) {
  const toast = $('#toast')
  toast.textContent = message
  toast.classList.add('show')
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => toast.classList.remove('show'), 2400)
}
let storageAvailable = true
function save() {
  render()
  try {
    localStorage.setItem(key, JSON.stringify(state))
    storageAvailable = true
  } catch {
    storageAvailable = false
    notify(
      t('Данные доступны только до закрытия страницы', 'Changes only available until you close the page'),
    )
  }
}
function header() {
  const darkLabel = state.dark ? t('Светлая тема', 'Light mode') : t('Тёмная тема', 'Dark mode')
  return `<button class="logo" data-go="0">${icon('paw', 34)}<span>Foodie<span>Pet</span></span></button>
    <nav class="glass">${tabs()
      .map(
        (name, i) =>
          `<button data-go="${i}" ${i === page ? 'aria-current="page"' : ''}>${icon(['home', 'book', 'paw', 'stats'][i])}${name}</button>`,
      )
      .join('')}</nav>
    <div class="tools">
      <button class="circle glass" data-action="theme" aria-label="${darkLabel}">${icon(state.dark ? 'sun' : 'moon')}</button>
      <button class="circle glass" data-action="settings" aria-label="${t('Профиль', 'Profile')}">${icon('profile', 23)}</button>
    </div>`
}
function scene(id, action, content = '') {
  return `<button class="scene" style="background-position:50% ${id * 50}%" ${action}>${content}</button>`
}
function companion() {
  const progress = xp() % 100
  return `<section class="card companion">
    ${scene(
      state.pet,
      `data-action="pat" aria-label="${patLabel()} · ${pet()}"`,
      `
      <span class="badge">${icon('star', 17)}${t('Ур.', 'Lv.')} ${Math.floor(xp() / 100) + 1}</span>
      <span class="reaction" aria-hidden="true">${icon('heart', 34)}${icon('heart', 20)}</span>`,
    )}
    <div class="petbar">
      <button class="petname" data-go="2">${pet()}${icon('right', 17)}</button>
      <div class="progress"><div class="track"><i style="width:${progress}%"></i></div><small>${progress} / 100 XP</small></div>
      <button class="pat" data-action="pat">${icon('heart', 19)}${patLabel()}</button>
    </div>
  </section>`
}
function nutrition() {
  const calories = total(0)
  return `<section class="card nutrition">
    <h2>${t('Рацион за день', 'Daily nutrition')}</h2>
    <div class="metrics">
      <div class="ring">
        <svg viewBox="0 0 160 160" aria-hidden="true">
          <circle cx="80" cy="80" r="73"/>
          <circle cx="80" cy="80" r="73" pathLength="100" stroke-dasharray="${Math.min(100, calories / 20)} 100" transform="rotate(-90 80 80)" style="opacity:${calories ? 1 : 0}"/>
        </svg>
        ${icon('fire', 24)}<strong>${calories}</strong><small>${t('из', 'of')} ${goals[0]} ${kcal()}</small>
      </div>
      <div class="macros">${nutrients()
        .map((n, i) => {
          const val = total(i + 1),
            goal = goals[i + 1]
          return `<div><div class="line"><b>${n}</b><span>${val} ${unit()}</span></div>
          <div class="track" role="img" aria-label="${val} / ${goal} ${unit()}"><i style="width:${Math.min(100, (val / goal) * 100)}%"></i></div></div>`
        })
        .join('')}</div>
    </div>
    ${addButton()}
  </section>`
}
function addButton() {
  return `<button data-action="add" class="primary">${icon('plus', 23)}${addLabel()}</button>`
}
function meals() {
  return `<section class="card meals">
    <div class="line"><h2>${t('Приёмы пищи', 'Meals')}</h2>
    ${page === 0 ? `<button class="link" data-go="1">${t('В дневник', 'View diary')}${icon('arrow', 17)}</button>` : ''}</div>
    ${
      state.entries
        .map(
          ({ id, type, grams, pending }, i) => `
      <button class="item" data-entry="${i}">${photo(id)}
        <span><b>${mealTypes()[type]}</b><small>${title(id)} · ${grams} ${unit()}</small>
        ${pending ? `<small class="pending">${t('В очереди · демо', 'Queued · demo')}</small>` : ''}</span>
        <strong>${Math.round(amount(state.entries[i]))} <span>${kcal()}</span></strong>${icon('right', 18)}
      </button>`,
        )
        .join('') ||
      `<div class="empty">${icon('book', 33)}${t('Что сегодня на завтрак?', 'What’s for breakfast?')}</div>`
    }
    </section>`
}
function streak() {
  const count = state.entries.length ? 7 : 6
  return `<section class="card streak">
    <div class="line"><h2>${t('Моя серия', 'My streak')}</h2><b>${icon('fire', 21)}${count} ${t('дней', 'days')}</b></div>
    <div class="days">${[0, 1, 2, 3, 4, 5, 6]
      .map(
        (i) => `<span>${formatDate(i - 6, { weekday: 'short' })}
      <i class="${i < count ? 'done' : ''}">${i < count ? icon('check', 17) : ''}</i></span>`,
      )
      .join('')}</div>
    <p>${count === 7 ? t('Целая неделя записей!', 'A full week of entries!') : t('Новый день, новая запись', 'A fresh day for a new entry')}</p>
    </section>`
}
function collection() {
  return `<div class="collection">${names()
    .map(
      (name, i) => `<section class="card">
    ${scene(i, `data-pet="${i}" aria-label="${name}"`)}
    <div><h2>${name}</h2><p>${species()[i]}</p>
      <button data-pet="${i}" class="${i === state.pet ? 'selected' : 'primary'}">${i === state.pet ? icon('check') + t('Со мной', 'With me') : t('Выбрать', 'Choose')}</button>
    </div></section>`,
    )
    .join('')}</div>`
}
function stats() {
  const values = [...historyKcal, total(0)]
  const max = Math.max(...values)
  return `<section class="card chart"><h2>${t('Калории за неделю', 'Calories this week')} · ${kcal()}</h2>
    <div>${values.map((v, i) => `<span><b>${v}</b><i style="height:${(v / max) * 74}%"></i>${formatDate(i - 6, { weekday: 'short' })}</span>`).join('')}</div></section>`
}
function render() {
  document.documentElement.lang = state.lang
  document.documentElement.classList.toggle('dark', state.dark)
  $('header').innerHTML = header()
  const date = formatDate(0, { day: 'numeric', month: 'long' })
  $('main').innerHTML =
    `<div class="heading ${page === 0 ? 'today' : ''}"><h1>${page ? tabs()[page] : t('Сегодня', 'Today')}</h1>
    ${page === 2 ? '' : `<span>${icon('calendar', 19)}${date}</span>`}
    ${state.offline ? `<button class="pending" data-action="settings">${t('Офлайн · демо', 'Offline · demo')}</button>` : ''}</div>
    ${
      page === 2
        ? collection()
        : `<div class="layout">${[
            () => companion() + nutrition() + meals() + streak(),
            () => meals() + nutrition(),
            null,
            () => stats() + streak(),
          ][page]()}</div>`
    }`
}

function modal(heading, body) {
  dialog.innerHTML = `<div class="line"><h2 id="modal-title">${heading}</h2>
    <button class="circle" data-action="close" aria-label="${t('Закрыть', 'Close')}">${icon('close')}</button></div>${body}`
  if (!dialog.open) dialog.showModal()
  dialog.scrollTop = 0
}
function settings() {
  const language = state.lang === 'ru' ? 'English' : 'Русский'
  modal(
    t('Профиль', 'Profile'),
    `
    <button class="item" data-action="language">${t('Язык', 'Language')}<strong>${language}</strong>${icon('right')}</button>
    <h3>${t('Прототип', 'Prototype')}</h3>
    <p>${t('Тестовый день хранится в этом браузере. Связь с сервером имитируется.', 'This sample day stays in your browser. Server sync is simulated.')}</p>
    <button class="item" data-action="offline" role="switch" aria-checked="${state.offline}">
      ${t('Без связи', 'Offline')}<i class="toggle"></i></button>
    <button class="item" data-action="empty">${t('Начать пустой день', 'Start an empty day')}${icon('right')}</button>
    <button class="item" data-action="restore">${t('Вернуть примеры', 'Restore examples')}${icon('right')}</button>`,
  )
}
function foodList(query = '') {
  const recent = [...new Set(state.entries.map((e) => e.id))]
  const matches = [...recent, ...foods.map((f) => f.id).filter((id) => !recent.includes(id))].filter((id) =>
    title(id).toLowerCase().includes(query.trim().toLowerCase()),
  )
  $('#list').innerHTML =
    matches
      .map((id) => {
        const first = recent.includes(id) ? recent[0] : matches.find((i) => !recent.includes(i))
        const label = recent.includes(id) ? t('Недавние', 'Recent') : t('Все блюда', 'All foods')
        return `${!query && id === first ? `<h3>${label}</h3>` : ''}
      <button class="item" data-food="${id}">${photo(id)}
        <span><b>${title(id)}</b><small>${foods[id].values[0]} ${kcal()} / 100 ${unit()}</small></span>${icon('plus', 20)}
      </button>`
      })
      .join('') || `<p>${t('В примерах нет такого блюда', 'No matching sample foods')}</p>`
}
function add() {
  modal(
    addLabel(),
    `<label class="search">${icon('search')}<input type="search" placeholder="${t('Найти блюдо', 'Find food')}" aria-label="${t('Поиск', 'Search')}"></label><div id="list"></div>`,
  )
  foodList()
  $('.search input').oninput = (e) => foodList(e.target.value)
}
function portion(id, index = -1) {
  const last = state.entries.findLast((e) => e.id === id)
  draft =
    index >= 0
      ? { ...state.entries[index], index }
      : { id, index, grams: last?.grams ?? foods[id].grams, type: last?.type ?? 0 }
  modal(
    index >= 0 ? t('Изменить запись', 'Edit entry') : t('Порция', 'Portion'),
    `
    <form>
      <div class="detail">${photo(id)}<h2>${title(id)}</h2><output id="energy"></output></div>
      <div class="choices">${mealTypes()
        .map(
          (type, i) =>
            `<label><input type="radio" name="type" value="${i}" ${draft.type === i ? 'checked' : ''}><span>${type}</span></label>`,
        )
        .join('')}</div>
      <div class="quantity">
        <button type="button" class="circle glass" data-step="-25" aria-label="−25 ${unit()}">${icon('minus')}</button>
        <label><input id="grams" aria-label="${t('Граммы', 'Grams')}" type="number" inputmode="numeric" min="1" max="5000" value="${draft.grams}" required> ${unit()}</label>
        <button type="button" class="circle glass" data-step="25" aria-label="+25 ${unit()}">${icon('plus')}</button>
      </div>
      <div class="breakdown"></div>
      <button class="primary" type="submit">${icon('check')}${index >= 0 ? t('Сохранить', 'Save') : t('Записать в дневник', 'Add to diary')}</button>
      <button type="button" class="secondary" data-action="${index >= 0 ? 'delete' : 'add'}">${index >= 0 ? t('Удалить запись', 'Delete entry') : t('Назад к поиску', 'Back to search')}</button>
    </form>`,
  )
  $('#grams').oninput = recalc
  $('form').onsubmit = submit
  recalc()
}
function recalc() {
  draft.grams = Number($('#grams').value)
  const valid = $('#grams').validity.valid
  $('#energy').textContent = valid
    ? Math.round(amount(draft)) + ' ' + kcal()
    : t('От 1 до 5000 г', '1 to 5000 g')
  $('.breakdown').innerHTML = nutrients()
    .map((n, i) => `<small>${n}<b>${valid ? Math.round(amount(draft, i + 1)) : '—'} ${unit()}</b></small>`)
    .join('')
}
function react(message) {
  $('.reaction')?.classList.add('happy')
  if (storageAvailable) notify(message)
}
function submit(e) {
  e.preventDefault()
  const before = xp()
  const { id, grams, index } = draft
  const entry = { id, grams, type: Number(e.currentTarget.elements.type.value), pending: state.offline }
  if (index >= 0) state.entries[index] = entry
  else state.entries.push(entry)
  dialog.close()
  save()
  const extra = xp() - before
  const message = state.offline
    ? t('На устройстве · демо', 'On device · demo')
    : t('Запись сохранена', 'Entry saved')
  if (index < 0 && !page) window.scrollTo(0, 0)
  react(message + (extra > 0 ? '  +' + extra + ' XP' : ''))
}
function remove() {
  const index = draft.index
  modal(
    t('Удалить запись?', 'Delete entry?'),
    `
    <p>${title(draft.id)} · ${draft.grams} ${unit()}</p>
    <button class="primary" id="confirm">${t('Удалить', 'Delete')}</button>
    <button class="secondary" data-action="close">${t('Отмена', 'Cancel')}</button>`,
  )
  $('#confirm').onclick = () => {
    state.entries.splice(index, 1)
    dialog.close()
    save()
  }
}
function resetDay(empty) {
  state.entries = empty ? [] : initial().entries
  state.pats = 0
  page = 0
  dialog.close()
  save()
  window.scrollTo(0, 0)
}
const actions = {
  close: () => dialog.close(),
  settings,
  add,
  delete: remove,
  theme() {
    state.dark = !state.dark
    save()
  },
  language() {
    state.lang = t('en', 'ru')
    save()
    settings()
  },
  offline() {
    state.offline = !state.offline
    if (!state.offline) state.entries.forEach((e) => (e.pending = false))
    save()
    settings()
  },
  empty: () => resetDay(true),
  restore: () => resetDay(false),
  pat() {
    const bonus = state.pats < 5
    if (bonus) state.pats++
    save()
    react(
      pet() +
        [
          ' ' + t('мурчит', 'purrs'),
          ' ' + t('виляет хвостом', 'wags his tail'),
          ' ' + t('радостно пищит', 'squeaks happily'),
        ][state.pet] +
        (bonus ? '  +1 XP' : ' ♡'),
    )
  },
}
document.addEventListener('click', (e) => {
  if (e.target === dialog) {
    const r = dialog.getBoundingClientRect()
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dialog.close()
  }
  const button = e.target.closest('button')
  if (!button) return
  const { go, action, food, entry, step, pet: chosen } = button.dataset
  if (go !== undefined || chosen !== undefined) {
    if (chosen !== undefined) state.pet = Number(chosen)
    page = Number(go ?? 0)
    save()
    window.scrollTo(0, 0)
  } else if (action) actions[action]()
  else if (food !== undefined) portion(Number(food))
  else if (entry !== undefined) portion(state.entries[entry].id, Number(entry))
  else if (step) {
    $('#grams').value = Math.min(5000, Math.max(1, draft.grams + Number(step)))
    recalc()
  }
})
render()
