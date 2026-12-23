import { t } from './i18n'
import { fighterName } from './labels'
import { announce, el } from './hud'
import { Booth } from './leaderboard'
import { PLAYERS, type GameMode } from './types'

export const booth = new Booth()
export const board = el<HTMLDialogElement>('booth-board')
export const connection = el<HTMLDetailsElement>('connection')
const opener = el('board-btn')
const scoreTab = el('score-tab'), winsTab = el('wins-tab')
let activeTab = scoreTab
const names = { p1: el<HTMLInputElement>('nick-p1'), p2: el<HTMLInputElement>('nick-p2') }

export function populateBoard(list: HTMLElement, results = false) {
  const wins = !results && activeTab === winsTab
  const entries = wins ? booth.mostWins : booth.top
  list.replaceChildren()
  for (const [index, row] of entries.entries()) {
    const li = document.createElement('li')
    const place = document.createElement('small'), name = document.createElement('b'), score = document.createElement('strong')
    place.textContent = String(index + 1).padStart(2, '0')
    name.textContent = row.callsign
    name.dir = 'auto'
    score.textContent = 'wins' in row
      ? row.wins.toLocaleString('en-US') + t(row.wins === 1 ? ' WIN' : ' WINS', ' 胜')
      : row.score.toLocaleString('en-US')
    li.append(place, name, score)
    if (results && 'fresh' in row && row.fresh) {
      li.className = 'fresh'
      const tag = document.createElement('em')
      tag.textContent = t('New', '新上榜')
      li.append(tag)
    }
    list.append(li)
  }
  if (!entries.length) list.textContent = wins
    ? t('Win a duel to claim the first spot.', '赢下一场对决，成为首位上榜玩家。')
    : t('Finish a duel to set the first score.', '完成一场对决，留下首条成绩。')
}

export function clearNicknames() {
  const cleared = booth.clearNames()
  for (const id of PLAYERS) names[id].value = ''
  if (!cleared) announce(t('Nicknames cleared for this session only', '仅清除了本次会话的昵称'))
}

export function refreshLobby(mode: GameMode) {
  const top = booth.top[0]
  el('king').textContent = top?.callsign ?? t('Unclaimed', '虚位以待')
  opener.querySelector('small')!.textContent = booth.samples ? t('Booth king · Sample', '展台榜首 · 示例') : t('Booth king', '展台榜首')
  opener.setAttribute('aria-label', t('Booth Top 5 · ', '展台 TOP 5 · ') + (booth.samples ? t('Sample leader', '示例榜首') : t('Booth king', '展台榜首')) + ' · ' + el('king').textContent)
  for (const id of PLAYERS) {
    const cpu = mode === '1p' && id === 'p2'
    const label = cpu ? fighterName('p2') : booth.names[id]
    el('hud-' + id + '-name').textContent = label
    el('hud-' + id + '-tag').hidden = label === id.toUpperCase()
    el(id + '-earned').setAttribute('aria-label', label + t(' bonuses', ' 加分'))
  }
}

function refreshBoard() {
  for (const tab of [scoreTab, winsTab]) {
    tab.setAttribute('aria-selected', String(tab === activeTab))
    tab.tabIndex = tab === activeTab ? 0 : -1
  }
  const panel = el('board-panel')
  panel.setAttribute('aria-labelledby', activeTab.id)
  panel.scrollTop = 0
  populateBoard(el('menu-leaders'))
  el('board-scope').textContent = booth.samples ? t('Sample', '示例记录') : booth.sessionOnly ? t('This session', '本次会话') : t('This browser', '当前浏览器')
  el('board-note').textContent = booth.samples ? t('Only active players make the board.', '仅有操作的玩家上榜。')
    : activeTab === winsTab ? t('Ties go to the higher personal best.', '同胜场按个人历史最高分排名。')
      : t('Highest single-duel scores', '单局最高得分')
  el<HTMLButtonElement>('reset-btn').disabled = !booth.top.length && !booth.mostWins.length
}

export function initLobby(mode: () => GameMode) {
  for (const id of PLAYERS) {
    const input = names[id]
    const sync = () => { input.value = booth.names[id] === id.toUpperCase() ? '' : booth.names[id] }
    sync()
    input.onfocus = () => input.select()
    input.oninput = () => {
      if (!booth.rename(id, input.value)) announce(t('Nickname saved for this session only', '昵称仅在本次会话有效'))
      refreshLobby(mode())
    }
    input.onblur = sync
  }

  for (const tab of [scoreTab, winsTab]) {
    tab.onclick = () => {
      activeTab = tab
      refreshBoard()
    }
    tab.onkeydown = e => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return
      e.preventDefault()
      activeTab = e.key === 'Home' ? scoreTab : e.key === 'End' ? winsTab : tab === scoreTab ? winsTab : scoreTab
      refreshBoard()
      activeTab.focus({ preventScroll: true })
    }
  }

  opener.onclick = () => {
    if (board.open) { board.close(); return }
    connection.open = false
    refreshBoard()
    // Keep the first click on Start or a setting available to its actual target.
    board.show()
    opener.setAttribute('aria-expanded', 'true')
    el('board-close').focus({ preventScroll: true })
  }
  board.onclose = () => opener.setAttribute('aria-expanded', String(board.open))
  el('board-close').onclick = () => board.close()
  el('reset-btn').onclick = () => {
    booth.reset()
    refreshLobby(mode())
    refreshBoard()
    el('board-note').textContent = booth.sessionOnly ? t('Cleared for this session only.', '仅清除了本次会话的成绩。') : t('Both leaderboards cleared.', '两个榜单均已清空。')
  }
  function dismissOutside(e: Event) {
    const target = e.target as Node
    if (board.open && !board.contains(target) && !opener.contains(target)) board.close()
    if (connection.open && !connection.contains(target)) connection.open = false
  }
  document.addEventListener('pointerdown', dismissOutside)
  document.addEventListener('focusin', dismissOutside)
  return setupFullscreen()
}

function setupFullscreen() {
  const button = el<HTMLButtonElement>('fullscreen-btn')
  const root = document.documentElement
  function sync() {
    const full = !!document.fullscreenElement
    const supported = full ? !!document.exitFullscreen : !!root.requestFullscreen && document.fullscreenEnabled !== false
    const label = !supported ? t('Fullscreen unavailable', '当前环境不支持全屏') : full ? t('Exit fullscreen', '退出全屏') : t('Enter fullscreen', '进入全屏')
    button.setAttribute('aria-pressed', String(full))
    button.setAttribute('aria-label', label)
    button.title = label
    button.disabled = !supported
  }
  document.addEventListener('fullscreenchange', sync)
  button.onclick = async () => {
    button.blur()
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await root.requestFullscreen()
    } catch {
      announce(t('Fullscreen unavailable', '当前环境不支持全屏'), 2200)
    } finally { sync() }
  }
  return sync
}
