import { t } from './i18n'
import { BONUS_NAMES, type Bonus } from './scoring'
import { NAMES, type PlayerId, type Skill } from './types'

const bonusZh: Record<Bonus, string> = {
  snap: '网络回弹', warp: '瞬间转移', twin: '双人闪现', outside: '飞出地图',
  freeze: '剑气悬停', skip: '瞬移剑气', phantom: '隔空斩', burst: '延迟爆发',
  rally: '剑气对弹', precision: '极限弹反', clutch: '残血反杀', ko: '击倒',
}

const skills = {
  ranged: ['Wave', '剑气'], melee: ['Cleave', '横斩'], dash: ['Dash', '突进'], parry: ['Parry', '弹反'],
} as const

export function skillName(skill: Skill) { return t(skills[skill][0], skills[skill][1]) }
export function bonusName(key: Bonus) { return t(BONUS_NAMES[key], bonusZh[key]) }
export function fighterName(id: PlayerId) { return t(NAMES[id], id === 'p1' ? '阿斯特' : '维斯珀') }

const links: Record<string, string> = {
  Stable: '稳定', Unstable: '波动', Congested: '拥堵', 'High ping': '高延迟',
}

export function linkName(label: string) { return t(label, links[label] ?? label) }

export function combatLabel(text: string) {
  if (text.startsWith('PARRY ')) return t(text, '弹反' + text.slice(5))
  if (text.startsWith('CUT ')) return t(text, '斩断' + text.slice(3))
  return text
}
