// Run against pnpm dev. Playwright is a test-only dependency supplied by the host workspace.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { checkInput, checkHandoff } = require('./input.playwright.cjs')
const { checkEasy } = require('./easy.playwright.cjs')
const { checkAudio } = require('./audio.playwright.cjs')

async function checkCards(page, out) {
  const dir = path.join(out, 'warrior-quips')
  fs.mkdirSync(dir, { recursive: true })
  const ranks = await page.evaluate(async () => {
    // Reuse the exact modules (including Vite timestamps) bound to the live language switch.
    const modules = performance.getEntriesByType('resource')
    const loaded = name => import(modules.find(m => new URL(m.name).pathname === '/src/' + name + '.ts').name)
    const { startGame } = await loaded('engine')
    const { rankLines, computeRank } = await loaded('ranks')
    const { showResults } = await loaded('results')
    const { booth } = await loaded('lobby')
    await Promise.all([...document.querySelectorAll('#card-portraits,.brand')].map(img => img.decode()))
    await document.fonts.ready
    const loadedFaces = [...document.fonts].filter(f => f.status === 'loaded').map(f => f.family)
    for (const name of ['Cinzel', 'Noto Serif SC']) {
      if (!loadedFaces.includes(name)) throw Error('Missing display face ' + name)
    }
    const canvas = document.querySelector('#rank-card')
    const c = canvas.getContext('2d', { alpha: false, willReadFrequently: true })
    const paint = c.fillText.bind(c)
    const runs = []
    c.fillText = (str, x, y) => {
      const m = c.measureText(str)
      runs.push({ str, x: x - m.actualBoundingBoxLeft, y: y - m.actualBoundingBoxAscent,
        right: x + m.actualBoundingBoxRight, bottom: y + m.actualBoundingBoxDescent, font: c.font })
      paint(str, x, y)
    }
    // Exercise the normal rank classifier, the actual result dialog and its Save card action.
    // A fresh browser context holds these fixtures, never the booth's real storage.
    window.startCard = (rank, seed) => {
      const s = startGame(seed, '2p')
      Object.assign(s, { status: 'ended', winner: 'p1', winReason: 'timeout', elapsedMs: 45000, peakPingMs: 120 })
      const loss = ['SKILL ISSUE OFFLINE', 'BLAME THE ROUTER', 'PACKET LOSS VICTIM'].includes(rank)
      const id = loss ? 'p2' : 'p1'
      s.p1.score = 4000
      s.p2.score = 3000
      if (rank === 'DEADLOCK DETECTED') { s.winner = 'draw'; s.p2.score = s.p1.score }
      if (rank === '999ms PSYCHIC GOD') {
        s.p1.maxPingParried = s.peakPingMs = 999
        s.p1.perfectParries = 104
      }
      if (rank === 'FIBER OPTIC MENACE') s.p1.score = 987654
      if (rank === 'AIRPLANE WI-FI SURVIVOR') s.peakPingMs = 520
      if (rank === 'PACKET LOSS VICTIM') s.p2.packetsLost = 1
      if (rank === 'SKILL ISSUE OFFLINE' || rank === 'LOCALHOST LEGEND') s.maxPingMs = s.peakPingMs = 0
      if (computeRank(s, id) !== rank) throw Error('Bad fixture: ' + rank)
      booth.names[id] = seed % 2 ? '无敌穿梭时空剑士东方星河' : 'WWWWWWWWWWWW'
      showResults(s)
      if (loss) document.getElementById('card-p2').click()
      return id
    }
    window.cardRuns = () => runs.slice(-15)
    return rankLines
  })
  const report = []
  assert.equal(Object.keys(ranks).length, 9)
  for (const [i, [rank, pairs]] of Object.entries(ranks).entries()) {
    const variants = new Set()
    for (let seed = 0; seed < 4; seed++) {
      const seat = await page.evaluate(([r, n]) => window.startCard(r, n), [rank, seed])
      let index
      for (const locale of ['en', 'zh']) {
        if (locale === 'zh') await page.evaluate(() => document.querySelector('#result-lang-btn').click())
        const runs = await page.evaluate(() => window.cardRuns())
        assert.equal(runs.length, 15)
        for (const n of [3, 4, 7, 9, 11, 13]) assert.match(runs[n].font, /Cinzel.*Noto Serif SC/)
        const quote = runs[5]
        if (locale === 'en') {
          index = pairs.findIndex(([en]) => en === quote.str)
          assert(index >= 0, quote.str)
          variants.add(index)
        }
        assert.equal(quote.str, pairs[index][locale === 'en' ? 0 : 1])
        for (const [n, b] of runs.entries()) {
          const detail = JSON.stringify({ rank, locale, index, b })
          assert(b.x >= 16 && b.y >= 20 && b.right <= 1182 && b.bottom <= 612, detail)
          if (n < 5) assert(b.right <= 635, 'Helmet ' + detail)
          if (n === 5) assert(b.right <= 665 && b.y >= 372 && b.bottom <= 428, 'Quote ' + detail)
          for (const d of runs.slice(n + 1)) {
            assert(b.right <= d.x || d.right <= b.x || b.bottom <= d.y || d.bottom <= b.y, 'Overlap ' + detail)
          }
        }
        const [download] = await Promise.all([
          page.waitForEvent('download', { timeout: 6000 }),
          page.evaluate(() => document.querySelector('#share-card-btn').click()),
        ])
        const file = String(i + 1).padStart(2, '0') + '-' + (index + 1) + '-' + locale + '.png'
        await download.saveAs(path.join(dir, file))
        const png = fs.readFileSync(path.join(dir, file))
        assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20), png[24], png[25]], [1200, 630, 8, 2])
        const diff = await page.evaluate(async base64 => {
          const image = await createImageBitmap(await (await fetch('data:image/png;base64,' + base64)).blob())
          const ctx = new OffscreenCanvas(1200, 630).getContext('2d')
          ctx.drawImage(image, 0, 0)
          image.close()
          const bytes = ctx.getImageData(0, 0, 1200, 630).data
          const preview = document.querySelector('#rank-card').getContext('2d').getImageData(0, 0, 1200, 630).data
          return bytes.findIndex((value, i) => value !== preview[i] || (i % 4 === 3 && value !== 255))
        }, png.toString('base64'))
        assert.equal(diff, -1, file)
        report.push({ rank, seat, seed, variant: index + 1, locale, file, quote, pixelDiff: 0 })
      }
      const line = await page.evaluate(() => {
        document.querySelector('#result-lang-btn').click()
        const restored = window.cardRuns()[5].str
        document.querySelector('#menu-btn').click()
        return restored
      })
      assert.equal(line, pairs[index][0])
    }
    assert.equal(variants.size, 4)
    console.log(rank, '8/8')
  }
  assert.equal(report.length, 72)
  fs.writeFileSync(path.join(dir, 'checks.json'), JSON.stringify(report, null, 2))
  console.log('72/72 EN/ZH quips, no text overlap, 1200x630 opaque RGB, no preview/export pixel differences')
}

async function checkBooth(page, out) {
  const click = id => page.locator('#' + id).click()
  const snapshot = async name => {
    await page.mouse.move(0, 0)
    await page.screenshot({ path: path.join(out, name + '.png'), animations: 'disabled' })
  }
  const expectFits = async selector => {
    const overflow = await page.locator(selector).evaluateAll(els => els
      .filter(e => e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1)
      .map(e => e.id || e.className))
    assert.deepEqual(overflow, [], selector)
  }
  const leaders = () => page.locator('#menu-leaders li').evaluateAll(items =>
    items.map(item => [item.querySelector('b').textContent, item.querySelector('strong').textContent]))
  for (const locale of ['en', 'zh']) {
    const zh = locale === 'zh'
    if (zh) await click('lang-btn')
    await click('mode-1p-btn')
    await snapshot('warrior-' + locale + '-lobby')
    for (const mode of ['mouse', 'keyboard', '2p']) {
      if (mode === 'keyboard') await click('scheme')
      if (mode === '2p') await click('mode-2p-btn')
      await click('help-btn')
      const first = await page.locator('#help-content p b').allTextContents()
      assert.deepEqual(first.slice(0, 2).map(s => s.trim()), zh
        ? ['趁卡顿狂赚高分。', '击倒即胜。'] : ['Lag = Massive Points.', 'Knock out your rival to win.'])
      assert.equal(first.length, mode === '2p' ? 10 : 9)
      await expectFits('#info, #help-content, #info .actions')
      if (mode !== 'keyboard') await snapshot('warrior-' + locale + (mode === 'mouse' ? '-help' : '-help-2p'))
      await click('resume-btn')
      if (mode === 'keyboard') await click('scheme')
    }
    await click('board-btn')
    await click('score-tab')
    assert.equal((await leaders())[0][0], 'Skywire')
    await page.keyboard.press('ArrowRight')
    assert.equal(await page.locator('#wins-tab').getAttribute('aria-selected'), 'true')
    assert.equal(await page.locator('#board-panel').getAttribute('aria-labelledby'), 'wins-tab')
    assert.equal((await leaders()).length, 5)
    assert.deepEqual((await leaders())[0], ['LagMage', zh ? '8 胜' : '8 WINS'])
    assert.match(await page.locator('#board-scope').textContent(), /Sample|示例/)
    for (const [width, height] of [[1280,800], [960,640], [390,844], [320,580], [667,375], [680,360]]) {
      await page.setViewportSize({ width, height })
      await expectFits('#booth-board, #board-panel, #menu-leaders, #board-tabs, #board-tabs button')
      if ([1280,390,667].includes(width)) await snapshot('warrior-' + locale + '-wins-' + width)
    }
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.keyboard.press('Escape')
    assert.equal(await page.locator('#booth-board').isVisible(), false)
    await click('board-btn')
    await click('wins-tab')
    await page.mouse.click(670, 455)
    assert.equal(await page.locator('#booth-board').isVisible(), false)
    await click('board-btn')
    await click('wins-tab')
    await click('start-btn')
    assert.equal(await page.locator('#booth-board').isVisible(), false)
    assert.equal(await page.locator('#keybinds.shared[open]').count(), 1)
    assert.equal(await page.locator('#app.playing').count(), 0)
    await click('bind-save')
    assert(await page.locator('#app.playing').count())
    await page.keyboard.press('Escape')
    await click('return-btn')
  }

  await page.evaluate(async () => {
    const entries = performance.getEntriesByType('resource')
    const loaded = name => import(entries.find(m => new URL(m.name).pathname === '/src/' + name + '.ts').name)
    const { startGame, queueInput } = await loaded('engine')
    const { showResults } = await loaded('results')
    const { booth } = await loaded('lobby')
    window.finishMatch = (mode, winner) => {
      let s = queueInput(startGame(71, mode), 'p1', 'parry')
      if (mode === '2p') s = queueInput(s, 'p2', 'parry')
      Object.assign(s, { status: 'ended', winner, winReason: winner === 'draw' ? 'timeout' : 'ko', elapsedMs: 45000 })
      s.p1.score = winner === 'draw' ? 500 : 6500
      s.p2.score = 500
      booth.names.p1 = 'Nova'
      booth.names.p2 = 'Orion'
      showResults(s)
    }
  })
  const finish = async (mode, winner) => {
    await page.evaluate(args => window.finishMatch(...args), [mode, winner])
    await click('result-lang-btn')
    await click('result-lang-btn')
    await click('menu-btn')
    await click('board-btn')
    await click('wins-tab')
    const rows = await leaders()
    await click('board-close')
    return rows
  }
  assert.deepEqual(await finish('1p', 'p2'), [])
  assert.deepEqual(await finish('2p', 'p2'), [['Orion', '1 胜']])
  assert.deepEqual(await finish('1p', 'p1'), [['Nova', '1 胜'], ['Orion', '1 胜']])
  assert.deepEqual(await finish('2p', 'draw'), [['Nova', '1 胜'], ['Orion', '1 胜']])
  assert.deepEqual(await finish('2p', 'p2'), [['Orion', '2 胜'], ['Nova', '1 胜']])
  await page.reload({ waitUntil: 'networkidle' })
  await click('lang-btn')
  await click('board-btn')
  await click('wins-tab')
  assert.deepEqual(await leaders(), [['Orion', '2 WINS'], ['Nova', '1 WIN']])
  await click('reset-btn')
  await page.reload({ waitUntil: 'networkidle' })
  await click('board-btn')
  assert.deepEqual(await leaders(), [])
  await click('wins-tab')
  assert.deepEqual(await leaders(), [])
  assert.equal(await page.locator('#reset-btn').isDisabled(), true)
  console.log('Help EN/ZH × 3 profiles, both tabs, keyboard, outside, Start, wins, reload and reset passed')
}

async function checkBindings(page, out) {
  const click = id => page.locator('#' + id).click()
  const key = code => page.keyboard.press(code)
  const label = id => page.textContent('#' + id)
  const active = () => page.locator('#app.playing').count()
  const editor = page.locator('#keybinds[open]')
  const saved = mode => page.evaluate(mode => JSON.parse(localStorage.getItem('ping999_keys_v1_' + mode)), mode)
  const size = (width, height) => page.setViewportSize({ width, height })
  const snap = async name => {
    await page.mouse.move(0, 0)
    await page.screenshot({ path: path.join(out, 'warrior-' + name + '.png'), animations: 'disabled' })
  }
  const leave = async () => {
    await key('Escape')
    await click('return-btn')
    assert.equal(await active(), 0)
  }
  for (const locale of ['en', 'zh']) {
    const zh = locale === 'zh'
    if (zh) await click('lang-btn')
    const apply = zh ? '应用' : 'Apply'
    const enter = zh ? '进入对决' : 'Enter arena'
    await click('mode-1p-btn')
    await click('bindings-btn')
    assert.equal(await label('bind-save'), apply)
    await click('bind-save')
    assert.equal(await active(), 0)
    await click('help-btn')
    await click('info-bindings')
    assert.equal(await label('bind-save'), apply)
    await click('bind-save')
    assert.equal(await page.locator('#info[open]').count(), 1)
    await click('resume-btn')

    for (const profile of ['mouse', 'solo', 'shared']) {
      if (profile === 'solo') await click('scheme')
      if (profile === 'shared') await click('mode-2p-btn')
      const dual = profile === 'shared'
      const ranged = dual ? 'bind-p2-ranged-0' : 'bind-p1-ranged-0'
      const defaultKey = dual ? ',' : profile === 'mouse' ? 'Q' : 'H'
      const original = await saved(profile)
      await click('start-btn')
      assert.equal(await editor.count(), 1)
      assert.equal(await label('bind-save'), enter)
      assert.equal(await active(), 0)
      assert.equal(await page.locator('#bind-columns section').count(), dual ? 2 : 1)
      assert.equal(await label(ranged), defaultKey)
      await snap(locale + '-pre-duel-' + profile)
      for (const [width, height] of [[1280,800], [960,640], [390,844], [320,580], [667,375]]) {
        await size(width, height)
        const issues = await editor.evaluate(dialog => {
          const bad = [dialog, ...dialog.querySelectorAll('#bind-columns, .bind-row, .actions, .actions button, #bind-status, #bind-guide')]
            .filter(e => e.scrollWidth > e.clientWidth + 1)
            .map(e => e.id || e.className)
          if (dialog.scrollHeight > dialog.clientHeight + 1) bad.push('dialog scroll')
          const columns = dialog.querySelector('#bind-columns')
          if (columns.clientHeight < 80) bad.push('columns hidden')
          if ((window.innerWidth >= 960 || window.innerHeight >= 844) &&
              columns.scrollHeight > columns.clientHeight + 1) bad.push('unexpected scroll')
          const prev = dialog.querySelector('#bind-cancel').getBoundingClientRect()
          const save = dialog.querySelector('#bind-save').getBoundingClientRect()
          if (save.bottom > innerHeight || save.top < 0 || (prev.right > save.left && prev.bottom > save.top)) bad.push('buttons')
          return bad
        })
        assert.deepEqual(issues, [], [locale, profile, width, height].join(' '))
        if (dual && width === 390) await snap(locale + '-pre-duel-390')
      }
      await size(1280, 800)
      await click(ranged)
      await key('Enter')
      assert.equal(await label(ranged), '…')
      assert.equal(await active(), 0)
      await key('f')
      assert.equal(await label(ranged), 'F')
      if (profile === 'solo') await key('Escape')
      else await click(dual ? 'bind-close' : 'bind-cancel')
      await editor.waitFor({ state: 'hidden' })
      assert.equal(await active(), 0)
      assert.deepEqual(await saved(profile), original)
      await click('start-btn')
      assert.equal(await label(ranged), defaultKey)
      await click('bind-reset')
      assert.equal(await page.evaluate(() => document.activeElement.id), 'bind-save')
      assert.equal(await active(), 0)
      await click(ranged)
      await key('f')
      if (dual) await click('bind-save')
      else await key('Enter')
      assert.equal(await editor.count(), 0)
      assert.equal(await active(), 1)
      assert.equal((await saved(profile))[dual ? 'p2' : 'p1'].ranged[0], 'KeyF')
      assert.equal(await page.textContent(dual ? '#p2-skill-ranged kbd' : '#skill-ranged kbd'), 'F')
      await leave()
      await click('bindings-btn')
      assert.equal(await label('bind-save'), apply)
      assert.equal(await label(ranged), 'F')
      await click('bind-reset')
      await click('bind-save')
      assert.equal(await active(), 0)
      if (profile === 'solo') await click('scheme')
    }
  }
  console.log('Pre-duel EN/ZH × 3 controls × 5 sizes, capture, confirm, cancel, Esc, close and settings passed')
}

module.exports = { checkCards, checkBooth, checkInput, checkHandoff, checkEasy, checkBindings, checkAudio }

if (require.main === module) {
  const { chromium } = require(require.resolve('@playwright/test', { paths: [__dirname, path.resolve(__dirname, '../../../apps/studio')] }))
  const out = path.resolve(__dirname, '../test-artifacts')
  async function main() {
    const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
    fs.mkdirSync(out, { recursive: true })
    const errors = []
    try {
      for (const check of Object.values(module.exports)) {
        if (process.argv[2] && process.argv[2] !== check.name) continue
        const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 })
        page.on('pageerror', e => errors.push(e.message))
        page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
        await page.goto('http://127.0.0.1:4180/', { waitUntil: 'networkidle' })
        await check(page, out)
        await page.close()
      }
      assert.deepEqual(errors, [])
    } finally { await browser.close() }
  }
  main().catch(e => { console.error(e); process.exitCode = 1 })
}
