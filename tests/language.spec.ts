import { afterEach, describe, expect, it, vi } from 'vitest'
import { actionName, movementLabel, KEYS, profileName } from '../src/bindings'
import { startGame } from '../src/engine'
import { LANGUAGE_KEY, readLanguage, setLanguage, t } from '../src/i18n'
import { bonusName, combatLabel, fighterName, linkName, skillName } from '../src/labels'
import { linkAt } from '../src/network'
import { rankLines } from '../src/ranks'
import { BONUS_NAMES, type Bonus } from '../src/scoring'
import { cardData, rankCopy } from '../src/shareCard'
import type { RankTier } from '../src/types'

afterEach(() => {
  setLanguage('en')
  vi.unstubAllGlobals()
})

describe('Language preferences', () => {
  it('starts in English independent of browser language and accepts only a saved choice', () => {
    vi.stubGlobal('navigator', { language: 'zh-CN' })
    const scores = new Map<string, string>()
    vi.stubGlobal('localStorage', { getItem: (key: string) => scores.get(key) ?? null })
    expect(readLanguage()).toBe('en')
    scores.set(LANGUAGE_KEY, 'not-a-language')
    expect(readLanguage()).toBe('en')
    scores.set(LANGUAGE_KEY, 'zh')
    expect(readLanguage()).toBe('zh')
    scores.set(LANGUAGE_KEY, 'en')
    expect(readLanguage()).toBe('en')
  })

  it('keeps the toggle available when storage is blocked', () => {
    vi.stubGlobal('localStorage', { getItem() { throw new Error('denied') } })
    expect(readLanguage()).toBe('en')
    setLanguage('zh')
    expect(t('Start duel', '开始对决')).toBe('开始对决')
  })

  it('localizes controls, live connection, bonuses and floating text without changing key codes', () => {
    const codes = structuredClone(KEYS)
    setLanguage('zh')
    expect(profileName('mouse')).toBe('单人 · 键鼠')
    expect(movementLabel(KEYS.p2.move)).toBe('方向键')
    expect(actionName({ id: 'p1', action: 'adjust', index: 1 })).toBe('向右微调')
    expect(skillName('ranged')).toBe('剑气')
    expect(fighterName('p2')).toBe('维斯珀')
    expect([40, 220, 520, 999].map(ms => linkName(linkAt(ms).label))).toEqual(['稳定', '波动', '拥堵', '高延迟'])
    expect(combatLabel('PARRY +120')).toBe('弹反 +120')
    expect(combatLabel('CUT +40')).toBe('斩断 +40')
    for (const key of Object.keys(BONUS_NAMES) as Bonus[]) expect(bonusName(key)).toMatch(/\p{Script=Han}/u)
    expect(KEYS).toEqual(codes)
    setLanguage('en')
    expect(combatLabel('PARRY +120')).toBe('PARRY +120')
    expect(bonusName('ko')).toBe('Knockout')
  })
})

describe('Bilingual scorecards', () => {
  const pairs = (Object.keys(rankLines) as RankTier[]).flatMap(rank =>
    rankLines[rank].map(([en, zh], variant) => ({ rank, variant, en, zh })))

  it('has nine pools of four distinct, complete translation pairs', () => {
    expect(Object.keys(rankLines)).toHaveLength(9)
    for (const pool of Object.values(rankLines)) expect(pool).toHaveLength(4)
    expect(new Set(pairs.map(pair => pair.en)).size).toBe(36)
    expect(new Set(pairs.map(pair => pair.zh)).size).toBe(36)
  })

  for (const locale of ['en', 'zh'] as const) {
    it.each(pairs)(locale + ' quip $rank #$variant follows its paired translation', pair => {
      setLanguage(locale)
      const copy = rankCopy(pair.rank, pair.variant)
      expect(copy.line).toBe(pair[locale])
      expect(copy.line).toMatch(locale === 'zh' ? /\p{Script=Han}/u : /[a-z]/)
      expect(copy.line).not.toMatch(/[\r\n]/)
      setLanguage(locale === 'en' ? 'zh' : 'en')
      expect(rankCopy(pair.rank, pair.variant).line).toBe(locale === 'en' ? pair.zh : pair.en)
      setLanguage(locale)
      expect(rankCopy(pair.rank, pair.variant)).toEqual(copy)
    })
  }

  it('uses all four quips across seeds, with stable per-seat choices independent of redraws or names', () => {
    const seen = new Set<string>()
    for (const seed of [0xfffffffe, 0xffffffff, 0, 1]) {
      const s = startGame(seed, '2p')
      s.status = 'ended'
      s.winner = 'draw'
      s.elapsedMs = 45000
      const before = structuredClone(s)
      setLanguage('en')
      const line = cardData(s, 'p1', 'Sky').line
      seen.add(line)
      const pair = rankLines['DEADLOCK DETECTED'].find(([en]) => en === line)!
      expect(cardData(s, 'p2', 'Sky').line).not.toBe(line)
      setLanguage('zh')
      expect(cardData(s, 'p1', '星河').line).toBe(pair[1])
      setLanguage('en')
      expect(cardData(s, 'p1', 'Sky').line).toBe(line)
      expect(s).toEqual(before)
    }
    expect(seen.size).toBe(4)
  })

  it.each(Object.keys(rankLines) as RankTier[])('preserves the two title lines and localizes the joke for %s', rank => {
    const en = rankCopy(rank)
    expect(en.title.join(' ')).toBe(rank)
    setLanguage('zh')
    const zh = rankCopy(rank)
    expect(zh.title).toHaveLength(2)
    for (const line of [...zh.title, zh.line]) expect(line).toMatch(/\p{Script=Han}/u)
    expect(zh.rank).toBe(zh.title.join(''))
    setLanguage('en')
    expect(rankCopy(rank)).toEqual(en)
  })

  it('changes only presentation, preserving the winner, numbers, nickname and canonical rank', () => {
    const s = startGame(43, '2p')
    s.status = 'ended'
    s.winner = 'p2'
    s.winReason = 'ko'
    s.p2.perfectParries = 1
    s.p2.maxPingParried = 999
    s.p2.score = 22220
    const before = structuredClone(s)
    const en = cardData(s, 'p2', '星火')
    setLanguage('zh')
    expect(cardData(s, 'p2', '星火')).toMatchObject({
      name: '星火', mode: '本地双人', rank: '999 毫秒预判之神', result: '胜利', finish: '击倒',
      parry: en.parry, count: '1', score: '22,220',
    })
    expect(cardData(s, 'p1', 'P1').result).toBe('落败')
    setLanguage('en')
    expect(cardData(s, 'p2', '星火')).toEqual(en)
    expect(s).toEqual(before)
  })
})
