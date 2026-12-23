// Run against pnpm dev with node tests/booth.playwright.cjs checkEasy.
const assert = require('node:assert/strict')
const path = require('node:path')
const { installGameClock, center, waitForResults } = require('./input.playwright.cjs')

async function checkEasy(page, out) {
  await installGameClock(page, 15, 999)
  const click = async selector => page.mouse.click(...await center(page, selector))
  const tick = ms => page.evaluate(n => window.advance(n), ms)
  const pressed = () => page.getAttribute('#easy-btn', 'aria-pressed')
  const snap = async name => {
    await page.mouse.move(5, 300)
    await tick(0)
    await page.screenshot({ path: path.join(out, name + '.png') })
  }
  const size = async width => {
    if (page.viewportSize().width === width) return
    const height = width >= 1600 ? 1080 : width >= 800 ? 800 : 844
    // Wait for the WebGL resize handler before stepping the next frame.
    await page.evaluate(() => {
      window.resized = false
      window.addEventListener('resize', () => { window.resized = true }, { once: true })
    })
    await page.setViewportSize({ width, height })
    await page.waitForFunction(() => window.resized, null, { polling: 20 })
  }
  const checkStrip = async () => {
    const failure = await page.evaluate(() => {
      const bar = document.querySelector('#setup').getBoundingClientRect()
      const items = document.querySelectorAll('#setup button, #entrants input, #connection summary')
      let right = bar.left
      for (const item of items) {
        if (!item.offsetWidth) continue
        const r = item.getBoundingClientRect()
        if (r.left < right - .5 || r.right > bar.right || r.top < bar.top || r.bottom > bar.bottom ||
          item.scrollWidth > item.clientWidth + 1 || item.scrollHeight > item.clientHeight + 1)
          return item.id || item.tagName
        right = r.right
      }
      return bar.left < 0 || bar.right > innerWidth ? 'setup' : null
    })
    assert.equal(failure, null, 'Setup at ' + page.viewportSize().width + 'px: ' + failure)
  }
  const widths = [390, 460, 585, 586, 680, 681, 800, 1050, 1280, 1920]
  const guide = page.locator('#opening-tip')
  const checkGuide = async label => {
    for (const width of [390, 1920, 1280]) {
      await size(width)
      await tick(0)
      const fits = await guide.evaluate(el => {
        const r = el.getBoundingClientRect()
        const skills = document.querySelector('#skills').getBoundingClientRect()
        return r.width > 0 && r.left >= 0 && r.right <= innerWidth &&
          r.top > innerHeight / 2 && r.bottom < skills.top && skills.left >= 0 && skills.right <= innerWidth &&
          getComputedStyle(el).pointerEvents === 'none' && getComputedStyle(el).visibility === 'visible'
      })
      assert(fits, label + ' opening at ' + width)
      if (width === 1280 || label.startsWith('easy-')) await snap(label + '-hud-' + width)
    }
  }
  const enter = async () => {
    await click('#start-btn')
    await click('#bind-save')
    await tick(0)
    assert.equal(await page.locator('#app.playing').count(), 1)
  }
  const leave = async () => {
    await page.keyboard.press('Escape')
    await click('#return-btn')
    assert(await guide.isHidden())
  }
  assert.equal(await pressed(), 'false')
  await click('#easy-btn')
  await page.reload({ waitUntil: 'networkidle' })
  assert.equal(await pressed(), 'true')
  await page.evaluate(async () => {
    const src = performance.getEntriesByType('resource').find(e => new URL(e.name).pathname === '/src/scene3d.ts')
    const { DuelScene } = await import(src.name)
    const proto = DuelScene.prototype, render = proto.render, events = proto.events
    window.actions = []
    proto.render = function (s, ...args) {
      window.frameInfo = { easy: s.easy, demo: !!s.exhibition, time: s.stageMs,
        last: s.p1.lastActiveInputMs, jump: s.p1.longestJump, score: s.p1.score, hp: s.p1.hp }
      return render.call(this, s, ...args)
    }
    proto.events = function (s) {
      if (!s.exhibition) for (const e of s.events) {
        if (e.owner === 'p1' && (e.type === 'packet-sent' || e.type === 'bonus')) window.actions.push(e.kind || e.bonus)
      }
      return events.call(this, s)
    }
  })
  await tick(2100)
  assert.deepEqual(await page.evaluate(() => [window.frameInfo.demo, window.frameInfo.easy]), [true, false])
  assert(await guide.isHidden())

  for (const lang of ['en', 'zh']) {
    if (lang === 'zh') await click('#lang-btn')
    for (const mode of ['1p', '2p']) {
      await click('#mode-' + mode + '-btn')
      assert.equal(await page.locator('#easy-btn').isVisible(), mode === '1p')
      for (const width of widths) {
        await size(width)
        await checkStrip()
      }
      await size(1280)
    }
    await click('#mode-1p-btn')
    assert.equal(await pressed(), 'true')
    await click('#easy-btn')
    for (const w of widths) { await size(w); await checkStrip() }
    await size(1280)
    await click('#easy-btn')
  }
  await click('#lang-btn')
  await tick(2100)
  for (const w of [390, 1920, 1280]) {
    await size(w)
    await snap('easy-en-menu-' + w)
  }
  await click('#start-btn')
  assert.match(await page.textContent('#bind-guide'), /25%/)
  assert.equal(await page.locator('#bind-p1-melee-0, #bind-p1-preview-0').count(), 0)
  await snap('easy-en-confirm')
  await click('#bind-save')
  await tick(500)
  assert.deepEqual(await page.locator('#p1-actions kbd').allTextContents(), ['Q', 'E', 'R'])
  await checkGuide('easy-en')
  await page.keyboard.down('q')
  assert.deepEqual(await page.evaluate(() => window.actions), ['ranged'])
  await page.keyboard.up('q')
  await page.keyboard.press('w')
  await click('#skill-dash')
  assert.deepEqual(await page.evaluate(() => window.actions), ['ranged', 'dash'])
  await tick(1875)
  assert(await guide.isVisible(), 'hovering a skill must not displace the opening guide')
  assert(await page.locator('#skill-dash .tip').isHidden())
  assert.equal(await guide.evaluate(el => el.style.opacity), '0.5')
  await tick(125)
  assert(await guide.evaluate(el => el.hidden))
  assert(await page.locator('#skill-dash .tip').isVisible())
  assert.match(await page.textContent('#p1-actions .hint'), /EASY/)
  await snap('easy-en-hud-after')
  await leave()
  await click('#lang-btn')
  await click('#scheme')
  await snap('easy-zh-menu-1280')
  await click('#start-btn')
  assert.equal(await page.locator('#bind-p1-adjust-0').count(), 0)
  await click('#bind-p1-ranged-0')
  await page.keyboard.press('f')
  await click('#bind-save')
  await tick(350)
  assert.deepEqual(await page.locator('#p1-actions kbd').allTextContents(), ['F', 'K', 'L'])
  assert.match(await guide.textContent(), /新手.*WASD.*F.*自动瞄准/)
  await checkGuide('easy-zh')
  await page.evaluate(() => { window.actions = [] })
  await page.keyboard.down('f')
  assert.deepEqual(await page.evaluate(() => window.actions), ['ranged'])
  await page.keyboard.up('f')
  await leave()
  // An award just inside the window remains part of the score, but the
  // notification must not linger or reappear after four seconds of inactivity.
  await page.evaluate(() => { window.nextSeed = 39 })
  await click('#start-btn')
  await page.keyboard.press('Enter')
  await tick(0)
  assert(await guide.isVisible(), 'keyboard confirmation with stationary mouse')
  await page.keyboard.press('f')
  await tick(4000)
  assert.match(await page.textContent('#p1-earned .chaos'), /1,540/)
  const earned = await page.textContent('#hud-p1-score')
  await tick(1)
  assert.equal(await page.locator('#p1-earned .chaos').count(), 0)
  assert.equal(await page.textContent('#hud-p1-score'), earned)
  await tick(7000)
  await waitForResults(page)
  assert.match(await page.textContent('#end-badge'), /新手/)
  assert.equal(await page.evaluate(() => window.frameInfo.score), 1540)
  await snap('easy-zh-result-1280')
  await click('#restart-btn')
  await tick(100)
  assert.equal(await page.locator('#skills .skill').count(), 3)
  assert(await guide.isVisible())
  await leave()
  await page.evaluate(() => { window.nextSeed = 15 })
  await click('#mode-2p-btn')
  await enter()
  assert.equal(await page.locator('#skills .skill').count(), 8)
  assert.match(await guide.textContent(), /P1.*P2/)
  assert.equal(await page.evaluate(() => window.frameInfo.easy), false)
  await checkGuide('two-zh')
  await leave()
  await click('#mode-1p-btn')
  await click('#easy-btn')
  // With seed 15 an idle fighter gets a real correction at 8.7 s. Previously
  // one tap at the start unlocked 1,830 passive points on this same replay.
  await enter()
  await page.evaluate(() => { window.actions = [] })
  await page.keyboard.press('l')
  await tick(10000)
  const info = await page.evaluate(() => window.frameInfo)
  assert.equal(info.time, 10000)
  assert.equal(info.last, 0)
  assert(info.jump > 4)
  assert.equal(info.score, info.hp * 50)
  assert.deepEqual(await page.evaluate(() => window.actions), ['parry'])
  assert.equal(await page.locator('#p1-earned .chaos').count(), 0)
  await snap('easy-afk-10s')
  await leave()
  await page.reload({ waitUntil: 'networkidle' })
  assert.equal(await pressed(), 'false')
  await enter()
  assert.deepEqual(await page.locator('#p1-actions kbd').allTextContents(), ['H', 'J', 'K', 'L'])
  await checkGuide('full-zh')
  await leave()
  console.log('Easy on/off, persistence, remapping, tap-to-cast, 2P and demo isolation, EN/ZH layouts, 2500 ms fade and 10 s idle replay passed')
}

module.exports = { checkEasy }
