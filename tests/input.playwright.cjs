// Run with pnpm dev and node tests/booth.playwright.cjs checkInput.
// Only the game clock is stepped. Mouse actions go through Chromium hit testing.
const assert = require('node:assert/strict')
const path = require('node:path')

async function installGameClock(page, seed = 10, limit = 0) {
  await page.addInitScript(({ seed, limit }) => {
    let time = 100, count = 0
    const frames = new Map()
    Object.defineProperty(performance, 'now', { value: () => time })
    window.requestAnimationFrame = fn => { frames.set(++count, fn); return count }
    window.cancelAnimationFrame = id => frames.delete(id)
    window.advance = ms => {
      do {
        const dt = Math.min(ms, 250)
        time += dt
        ms -= dt
        const current = [...frames.values()]
        frames.clear()
        for (const fn of current) fn(time)
      } while (ms > 0)
    }
    localStorage.setItem('ping999_max_ping_ms', String(limit))
    const random = crypto.getRandomValues.bind(crypto)
    window.nextSeed = seed
    crypto.getRandomValues = a => {
      if (a instanceof Uint32Array && a.length === 1) { a[0] = window.nextSeed; return a }
      return random(a)
    }
  }, { seed, limit })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.reload({ waitUntil: 'networkidle' })
}

async function center(page, selector) {
  const b = await page.locator(selector).boundingBox()
  assert(b, selector)
  return [b.x + b.width / 2, b.y + b.height / 2]
}

// The simulated duel can submit dozens of WebGL frames in a single task.
// Allow software Chromium to drain that queue before polling the real 350 ms guard.
async function waitForResults(page) {
  await page.waitForFunction(() => document.querySelector('#result[open]:not(.settling)') !== null,
    null, { polling: 20, timeout: 20000 })
}

async function checkInput(page, out) {
  await installGameClock(page)
  await page.evaluate(async () => {
    const scene = performance.getEntriesByType('resource').find(e => new URL(e.name).pathname === '/src/scene3d.ts')
    const { DuelScene } = await import(scene.name)
    // Observe the actual command queue and the fighter handed to the renderer.
    const proto = DuelScene.prototype, render = proto.render, events = proto.events
    const log = window.duel = { commands: [], menus: [], drags: 0, cues: 0 }
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (...args) {
      log.cues++
      return start.apply(this, args)
    }
    proto.render = function (s, ...rest) {
      log.frame = { demo: !!s.exhibition, stage: s.stageMs, x: s.p1.x, z: s.p1.z, score: s.p1.score,
        seed: s.seed, status: s.status, reason: s.winReason, ping: s.currentPingMs, hp: [s.p1.hp, s.p2.hp],
        distance: [s.p1.distance, s.p2.distance], otherScore: s.p2.score }
      return render.call(this, s, ...rest)
    }
    proto.events = function (s) {
      if (!s.exhibition) for (const e of s.events) {
        if (e.type === 'packet-sent' && e.owner === 'p1') log.commands.push(e.kind)
      }
      return events.call(this, s)
    }
    window.addEventListener('contextmenu', e => log.menus.push(e.defaultPrevented))
    window.addEventListener('dragstart', () => log.drags++)
    window.advance(0)
  })

  const tick = ms => page.evaluate(ms => window.advance(ms), ms)
  const read = () => page.evaluate(() => window.duel)
  const position = selector => center(page, selector)
  const click = async selector => page.mouse.click(...await position(selector))
  const right = async (selector, expected = true) => {
    const before = (await read()).menus.length
    await page.mouse.click(...await position(selector), { button: 'right' })
    assert.deepEqual((await read()).menus.slice(before), [expected], selector + ' context menu')
  }
  const snap = name => page.screenshot({ path: path.join(out, name + '.png') })
  const demo = () => page.locator('#app.attracting').count()
  const countMoves = async () => (await read()).commands.filter(k => k === 'move').length

  assert.deepEqual(await page.evaluate(() => {
    const field = document.createElement('textarea')
    document.querySelector('#app').append(field)
    const checks = [
      getComputedStyle(document.querySelector('#app')).userSelect,
      getComputedStyle(document.querySelector('#nick-p1')).userSelect,
      getComputedStyle(field).userSelect,
      field.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })),
      [...document.images].every(img => !img.draggable && getComputedStyle(img).webkitUserDrag === 'none'),
    ]
    field.remove()
    return checks
  }), ['none', 'text', 'text', true, true])
  await right('#start-btn')
  await right('#nick-p1', false)
  await click('#nick-p1')
  await page.keyboard.type('Nova')
  await tick(1999)
  await page.mouse.move(600, 400)
  assert.equal(await demo(), 0)
  await tick(1)
  assert.equal(await demo(), 1)
  await page.mouse.move(601, 400)
  await page.keyboard.insertText('星')
  assert.equal(await page.locator('#nick-p1').inputValue(), 'Nova星')
  await tick(1020)
  const opening = (await read()).frame
  assert.equal(opening.stage, 1020)
  assert(opening.distance.every(d => d > 0))
  assert.equal(await page.textContent('#demo-ping'), opening.ping + ' ms')
  await click('#board-btn')
  await page.mouse.move(960, 120, { steps: 6 })
  await tick(2980)
  assert.equal((await read()).frame.stage, 4000)
  await page.keyboard.press('Escape')
  await tick(50)
  assert.equal((await read()).frame.stage, 4050)
  await snap('warrior-en-live-demo')
  // A genuine long duel, followed by a short intermission and a fresh draw.
  await page.evaluate(() => { window.nextSeed = 12 })
  await tick(16500 - 4050)
  assert.equal((await read()).frame.stage, 16500)
  const endDemo = await page.evaluate(() => {
    for (let i = 0; i < 160 && window.duel.frame.status === 'playing'; i++) window.advance(250)
    return window.duel.frame
  })
  assert.deepEqual([endDemo.seed, endDemo.status, endDemo.reason], [10, 'ended', 'ko'])
  assert.equal(Math.min(...endDemo.hp), 0)
  assert.deepEqual([endDemo.score, endDemo.otherScore], [0, 0])
  await tick(1199)
  assert.deepEqual((await read()).frame, endDemo)
  await tick(1)
  const restarted = (await read()).frame
  assert.deepEqual([restarted.seed, restarted.status, restarted.stage], [12, 'playing', 0])
  await tick(1020)
  assert.notDeepEqual((await read()).frame.distance, opening.distance)
  assert((await read()).cues > 0, 'After a gesture the lobby duel should be audible')
  assert.equal(await page.locator('dialog[open]').count(), 0)
  assert.deepEqual(await page.evaluate(() => ['scores', 'wins'].map(key =>
    localStorage.getItem('ping999_ring_' + key + '_v1'))), [null, null])
  console.log('Lobby KO at ' + endDemo.stage + ' ms, 1200 ms hold, fresh seed, distant cues, no results or scores')
  await click('#help-btn')
  assert.equal(await demo(), 0)
  await right('#info-title')
  await click('#info-bindings')
  await tick(2300)
  assert.equal(await demo(), 0)
  // Removing [open] is synchronous but the close events that restart the lobby
  // timer are queued by the browser. Drain both before advancing the test clock.
  await page.evaluate(() => {
    window.closedDialogs = Promise.all(['#info', '#keybinds'].map(selector =>
      new Promise(resolve => document.querySelector(selector).addEventListener('close', () => resolve(), { once: true }))))
  })
  await click('#bind-cancel')
  await click('#resume-btn')
  await page.evaluate(() => window.closedDialogs)
  await tick(1999)
  assert.equal(await demo(), 0)
  await tick(1)
  assert.equal(await demo(), 1)
  assert.equal(await page.evaluate(() => localStorage.getItem('ping999_ring_wins_v1')), null)
  console.log('Demo at 2000 ms, nickname input, 1px motion, leaderboard, help and key editor passed')

  await page.evaluate(() => { window.nextSeed = 71 })
  const beforeConfirm = (await read()).cues
  await page.keyboard.down('Enter')
  await page.keyboard.down('Enter') // auto-repeat must not confirm the same key press
  await page.keyboard.up('Enter')
  await tick(2300)
  assert.equal(await page.locator('#app.ready:not(.attracting) #keybinds[open]').count(), 1)
  assert.equal(await page.textContent('#bind-save'), 'Enter arena')
  assert.equal((await read()).cues, beforeConfirm)
  await page.keyboard.press('Enter')
  await tick(20)
  assert.equal(await demo(), 0)
  assert.equal((await read()).frame.seed, 71)
  assert.equal((await read()).frame.ping, 0)
  assert.equal(await page.textContent('#hud-p1-name'), 'Nova星')
  assert.equal((await read()).frame.score, 500)
  assert.equal(await countMoves(), 0)
  // The actual broadcast is transient. Hold one frame visible during hit testing.
  await page.evaluate(() => { document.querySelector('#broadcast').hidden = false })
  const zones = ['#arena-3d', '#hud-p1-score', '#hud-ping', '#wire-canvas', '#link-label', '#broadcast',
    '#skill-parry', '#skill-ranged', '#mute-btn', '#pause-btn']
  for (const selector of zones) await right(selector)
  assert.deepEqual((await read()).commands, zones.map(() => 'move'))
  assert.equal(await page.locator('#mute-btn').getAttribute('aria-pressed'), 'false')
  assert.equal(await page.locator('#info').isVisible(), false)
  assert.equal(await page.evaluate(() => window.getSelection().toString()), '')
  assert.equal((await read()).drags, 0)

  const start = (await read()).frame
  await page.mouse.move(...await position('#skill-parry'))
  await page.mouse.down({ button: 'right' })
  await tick(150)
  const beforeTurn = await countMoves()
  await page.mouse.move(...await position('#hud-ping'), { steps: 6 })
  await tick(180)
  const afterTurn = await countMoves()
  assert(afterTurn > beforeTurn)
  const end = (await read()).frame
  assert(Math.hypot(end.x - start.x, end.z - start.z) > .1)
  await page.mouse.up({ button: 'right' })
  await page.mouse.move(40, 400)
  await tick(180)
  assert.equal(await countMoves(), afterTurn)
  await page.keyboard.down('q')
  await right('#skill-dash')
  await page.keyboard.up('q')
  await tick(120)
  assert.equal(await countMoves(), afterTurn)
  assert(!(await read()).commands.includes('ranged'))
  await click('#skill-parry')
  assert.equal((await read()).commands.at(-1), 'parry')
  await page.mouse.down({ button: 'right' })
  await page.keyboard.press('s')
  const stopped = await countMoves()
  await page.mouse.move(900, 140)
  await tick(200)
  await page.mouse.up({ button: 'right' })
  assert.equal(await countMoves(), stopped)
  assert.equal((await read()).commands.at(-1), 'steer')
  await page.mouse.down({ button: 'right' })
  await page.keyboard.press('Escape')
  await page.mouse.up({ button: 'right' })
  const paused = await countMoves()
  await right('#resume-btn')
  await click('#resume-btn')
  await page.mouse.move(240, 490)
  await tick(240)
  assert.equal(await countMoves(), paused)
  console.log(zones.length + ' right-click zones, continuous movement, release, Q cancel, left click, S and pause passed')

  // Let an actual game end while holding the button. Probe hit targets in the same task.
  await page.mouse.down({ button: 'right' })
  const guarded = await page.evaluate(() => {
    const dialog = document.querySelector('#result')
    for (let i = 0; i < 200 && !dialog.open; i++) window.advance(250)
    if (!dialog.open) throw Error('The duel did not finish')
    return ['restart-btn', 'next-player-btn', 'menu-btn', 'result-close'].every(id => {
      const button = document.getElementById(id)
      const rect = button.getBoundingClientRect()
      return !button.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2))
    })
  })
  assert.equal(guarded, true)
  await page.mouse.up({ button: 'right' })
  const ended = await countMoves()
  await waitForResults(page)
  for (const selector of ['#rank-card', '#menu-btn', '#next-player-btn', '#restart-btn', '#share-card-btn']) await right(selector)
  assert.equal(await page.locator('#result').isVisible(), true)
  assert.equal(await countMoves(), ended)
  await click('#restart-btn')
  await tick(50)
  assert.equal(await page.locator('#result').isVisible(), false)
  assert.equal(await page.locator('#keybinds').isVisible(), false)
  assert.equal(await page.locator('#app.playing').count(), 1)
  assert.equal((await read()).frame.stage, 50)
  assert.equal(await page.textContent('#hud-p1-name'), 'Nova星')
  await page.keyboard.press('Escape')
  await click('#return-btn')
  await tick(2100)
  await click('#start-btn')
  assert.equal(await page.locator('#keybinds').isVisible(), true)
  assert.equal(await demo(), 0)
  await click('#bind-save')
  await tick(20)
  assert.equal(await page.locator('#app.playing:not(.attracting)').count(), 1)
  console.log('Results navigation guard, result right clicks, rematch and Start from demo passed')
}

async function checkHandoff(page, out) {
  // Seed 15 used to give the idle player 5,080 points from two corrections.
  await installGameClock(page, 15, 999)
  const click = async selector => page.mouse.click(...await center(page, selector))
  const boards = () => page.evaluate(() => ['scores', 'wins'].map(k => localStorage.getItem('ping999_ring_' + k + '_v1')))
  const start = async () => {
    await click('#start-btn')
    await click('#bind-save')
    assert.equal(await page.locator('#app.playing').count(), 1)
  }
  const finish = async () => {
    await page.evaluate(() => {
      const result = document.querySelector('#result')
      for (let i = 0; i < 200 && !result.open; i++) window.advance(250)
      if (!result.open) throw Error('The duel did not finish')
    })
    await waitForResults(page)
  }
  await click('#nick-p1')
  await page.keyboard.type('Nova')
  await start()
  await page.mouse.move(300, 200)
  await finish()
  assert.match(await page.textContent('#end-title'), /AI.*KO/)
  const score = await page.locator('#totals span').allTextContents()
  assert.deepEqual([score[4], score[19]], ['0', '0'])
  assert.deepEqual(await boards(), [null, null])
  assert.match(await page.textContent('#local-title'), /Sample/)
  assert.equal(await page.locator('#leaderboard-list li').count(), 5)
  await page.screenshot({ path: path.join(out, 'warrior-idle-ko.png') })
  await click('#menu-btn')
  assert.equal(await page.inputValue('#nick-p1'), 'Nova')
  assert.equal(await page.textContent('#king'), 'Skywire')

  // Record a real two-player win before handing both seats to the next visitors.
  await click('#mode-2p-btn')
  await click('#nick-p2')
  await page.keyboard.type('Orion')
  await start()
  await page.keyboard.press('Comma')
  await page.evaluate(() => window.advance(1500))
  await page.keyboard.down('j')
  await finish()
  await page.keyboard.up('j')
  const saved = await boards()
  assert.deepEqual(JSON.parse(saved[0]).map(row => row.callsign).sort(), ['Nova', 'Orion'])
  assert.equal(JSON.parse(saved[1]).find(row => row.callsign === 'Nova').wins, 1)
  for (const locale of ['en', 'zh']) {
    if (locale === 'zh') await click('#result-lang-btn')
    assert.equal(await page.textContent('#next-player-btn'), locale === 'zh' ? '换下一位' : 'Next player')
    await page.mouse.move(0, 0)
    await page.screenshot({ path: path.join(out, 'warrior-' + locale + '-next-player.png') })
    for (const [width, height] of [[960,640], [480,820], [390,844], [320,580], [1280,800]]) {
      await page.setViewportSize({ width, height })
      const fits = await page.evaluate(() => {
        const bar = document.querySelector('#result .actions')
        return [bar, ...bar.children].every(el => el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1)
      })
      assert(fits, locale + ' result controls at ' + width)
    }
  }
  await click('#next-player-btn')
  assert.equal(await page.locator('dialog[open], #app.playing').count(), 0)
  assert.equal(await page.evaluate(() => document.activeElement.id), 'nick-p1')
  for (const id of ['p1', 'p2']) {
    assert.equal(await page.inputValue('#nick-' + id), '')
    assert.equal(await page.getAttribute('#nick-' + id, 'placeholder'), id.toUpperCase())
    assert.equal(await page.textContent('#hud-' + id + '-name'), id.toUpperCase())
  }
  assert.equal(await page.evaluate(() => localStorage.getItem('ping999_names_v1')), null)
  assert.deepEqual(await boards(), saved)
  await page.reload({ waitUntil: 'networkidle' })
  assert.equal(await page.inputValue('#nick-p1'), '')
  assert.equal(await page.inputValue('#nick-p2'), '')
  assert.deepEqual(await boards(), saved)
  console.log('Idle solo KO, samples, Main menu, EN/ZH Next player, both leaderboards and reload passed')
}

module.exports = { checkInput, checkHandoff, installGameClock, center, waitForResults }
