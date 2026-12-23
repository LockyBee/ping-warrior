import { el } from './hud'
import { booth, populateBoard } from './lobby'
import { BONUS_NAMES, breakdown, HP_POINTS, type Bonus } from './scoring'
import { cardData, downloadShareCard, drawCard } from './shareCard'
import { t } from './i18n'
import { bonusName, fighterName } from './labels'
import { PLAYERS, type GameState, type PlayerId } from './types'

const result = el<HTMLDialogElement>('result')
const download = el<HTMLButtonElement>('share-card-btn')
const card = el<HTMLCanvasElement>('rank-card')
const portraits = el<HTMLImageElement>('card-portraits')
const logo = document.querySelector<HTMLImageElement>('.brand')!
const status = el('card-status')

const names = booth.names
let current: GameState
let selected: PlayerId
let unlockNavigation: number | undefined
let fontsReady = false

// Load both scripts even if the first duel starts in English. A fast language
// switch must never measure a fallback face and download it as the final card.
async function prepareCardFonts() {
  await Promise.allSettled([
    document.fonts.load('700 32px "Cinzel"', 'PING WARRIOR'),
    document.fonts.load('700 32px "Noto Serif SC"', '预判之神'),
  ])
  await document.fonts.ready
  fontsReady = true
  if (result.open) renderCard()
}
void prepareCardFonts()

for (const asset of [portraits, logo]) {
  asset.addEventListener('load', () => { if (result.open) renderCard() })
}

function displayTotals(s: GameState) {
  const red = s.mode === '1p' ? 'AI' : 'P2'
  const totals = el('totals')
  totals.replaceChildren()
  const row = (title: string, a: number | string, b: number | string) => {
    for (const value of [title, a, b]) {
      const cell = document.createElement('span')
      cell.textContent = value.toLocaleString('en-US')
      totals.append(cell)
    }
  }
  const a = breakdown(s.p1), b = breakdown(s.p2)
  row(t('Scorecard', '得分明细'), 'P1', red)
  row(t('Network chaos', '网络异常'), a.chaos, b.chaos)
  row(t('Combat', '战斗'), a.combat, b.combat)
  row(t('Knockout', '击倒'), a.ko, b.ko)
  row(t('Highlights', '高光操作'), a.highlights, b.highlights)
  row(t('Health × ', '剩余生命 × ') + HP_POINTS, a.health, b.health)
  row(t('Total', '总分'), s.p1.score, s.p2.score)
  const moments = el('end-moments')
  moments.replaceChildren()
  for (const id of PLAYERS) {
    const f = s[id]
    const bonuses = (Object.keys(BONUS_NAMES) as Bonus[]).filter(key => key !== 'ko' && f.points[key])
    if (!bonuses.length) continue
    const detail = document.createElement('div')
    const who = document.createElement('b')
    who.textContent = id === 'p1' ? 'P1' : red
    detail.append(who)
    for (const key of bonuses) {
      const entry = document.createElement('span')
      entry.textContent = bonusName(key) + ' +' + f.points[key].toLocaleString('en-US')
      detail.append(entry)
    }
    moments.append(detail)
  }
}

function data() { return cardData(current, selected, names[selected]) }

function renderCard() {
  const f = current[selected]
  const stats = selected.toUpperCase() + t('  ·  Best chain ×', '  ·  最高连击 ×') + f.maxCombo + t('  ·  Packets lost ', '  ·  丢包数 ') + f.packetsLost
  el('end-rank').textContent = stats
  download.disabled = !fontsReady || !logo.naturalWidth || !portraits.naturalWidth
  if (!fontsReady) return
  drawCard(card, data(), portraits, logo)
}

function selectPlayer(id: PlayerId) {
  selected = id
  for (const player of PLAYERS) el('card-' + player).setAttribute('aria-pressed', String(player === id))
  el('card-name').textContent = names[id]
  renderCard()
}

function displayWinner() {
  const { winner, mode, winReason } = current
  const title = el('end-title')
  if (winner === 'draw' || !winner) {
    title.textContent = t('Draw', '平局')
    return
  }
  const who = winner === 'p2' && mode === '1p' ? fighterName('p2') + ' (AI)' : names[winner]
  title.textContent = who + (winReason === 'ko' ? t(' wins by KO', ' 击倒对手获胜') : t(' wins on points', ' 积分获胜'))
}

export function showResults(s: GameState) {
  current = s
  booth.record(s, names)
  selected = s.mode === '2p' && s.winner === 'p2' ? 'p2' : 'p1'
  refreshResults()
  // Don't let the last combat click leave the results. Keyboard and card controls stay available.
  clearTimeout(unlockNavigation)
  result.classList.add('settling')
  result.showModal()
  unlockNavigation = window.setTimeout(() => result.classList.remove('settling'), 350)
  el('restart-btn').focus({ preventScroll: true })
  result.scrollTop = 0
}

// Changing the language or player must never insert the same duel twice.
export function refreshResults() {
  const s = current
  el('local-title').textContent = booth.samples ? t('Top 5 · Sample', '展台 TOP 5 · 示例')
    : booth.sessionOnly ? t('Top 5 · Session', '本次会话 TOP 5') : t('Booth Top 5', '展台 TOP 5')
  status.textContent = ''
  el('card-tabs').hidden = s.mode === '1p'
  displayWinner()
  displayTotals(s)
  populateBoard(el('leaderboard-list'), true)
  selectPlayer(selected)
  const { mode, duration } = data()
  el('end-badge').textContent = mode + (s.easy ? t(' · Easy', ' · 新手') : '') + '  /  ' + duration
}

for (const id of PLAYERS) el('card-' + id).onclick = () => selectPlayer(id)

download.onclick = async () => {
  if (!result.open) return
  download.disabled = true
  try { await downloadShareCard(card, data()) }
  catch { status.textContent = t('Card export failed. Please try again.', '导出战绩卡失败，请重试。') }
  finally { download.disabled = false }
}
