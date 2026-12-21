// Stepped gameplay, real Web Audio clock, no browser autoplay bypass.
const assert = require('node:assert/strict')
const { installGameClock } = require('./input.playwright.cjs')

async function checkAudio(page) {
  await installGameClock(page, 12)
  const click = async selector => {
    const box = await page.locator(selector).boundingBox()
    assert(box, selector)
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  }
  const tick = ms => page.evaluate(ms => window.advance(ms), ms)
  const until = fn => page.waitForFunction(fn, null, { polling: 20, timeout: 5000 })
  const samples = (bus = 'meter') => page.evaluate(bus => {
    const data = new Float32Array(window[bus].fftSize)
    window[bus].getFloatTimeDomainData(data)
    return Math.sqrt(data.reduce((sum, value) => sum + value ** 2, 0) / data.length)
  }, bus)
  await page.evaluate(async () => {
    const audio = performance.getEntriesByType('resource').find(e => new URL(e.name).pathname === '/src/audio.ts')
    const { synthAudio } = await import(audio.name)
    window.sfx = synthAudio
    window.cues = []
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (...args) {
      const cue = [...synthAudio.clips].find(([, pcm]) => pcm === this.buffer)?.[0]
      window.cues.push({ cue, scene: synthAudio.scene })
      return start.apply(this, args)
    }
    window.advance(0)
    document.body.click() // Synthetic input cannot unlock the music.
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'x' }))
  })
  await tick(4600)
  assert.deepEqual(await page.evaluate(() => [sfx.scene, !!sfx.ctx, cues.length]), ['demo', false, 0])
  const themeRequests = () => page.evaluate(() => performance.getEntriesByType('resource')
    .filter(entry => entry.initiatorType === 'audio').map(entry => entry.name))
  assert.deepEqual(await themeRequests(), [])
  await page.keyboard.press('x')
  await until(() => sfx.ctx?.state === 'running' && !!sfx.music)
  await page.evaluate(() => {
    window.meter = sfx.ctx.createAnalyser()
    meter.fftSize = 4096
    sfx.master.connect(meter)
    window.aiMeter = sfx.ctx.createAnalyser()
    sfx.distant.connect(aiMeter)
    window.score = sfx.music
    window.song = score.player
  })
  const playing = () => until(() => !song.paused && !song.error && Math.abs(score.bus.gain.value - .16) < .0001)
  await playing()
  assert.deepEqual(await page.evaluate(() => [song.loop, song.currentSrc, song.duration > 120,
    song.duration < 125]), [true, new URL('./audio/lobby-theme.mp3', page.url()).href, true, true])
  const paused = () => page.evaluate(() => song.paused)
  // The relative asset must stay local, even when hosted below the domain root.
  assert(await page.evaluate(() => song.getAttribute('src') === './audio/lobby-theme.mp3'))
  const rms = await samples()
  assert(rms > .003 && rms < .2, 'audible menu music, RMS ' + rms)
  await tick(4200)
  await until(() => Math.abs(sfx.distant.gain.value - .32) < .001)
  const demoCues = await page.evaluate(() => cues.filter(c => c.scene === 'demo').map(c => c.cue))
  for (const cue of ['wave', 'impact', 'clash', 'fault']) assert(demoCues.includes(cue), cue)
  await click('#help-btn')
  await tick(2500)
  await page.waitForTimeout(120)
  assert.equal(await samples('aiMeter'), 0, 'no distant combat under help')
  assert.deepEqual(await page.evaluate(() => [sfx.scene, sfx.music === score, cues.length]),
    ['menu', true, demoCues.length])
  await click('#resume-btn')
  await click('#mute-btn')
  await until(() => sfx.ctx.state === 'suspended')
  assert(await paused())
  await page.evaluate(() => {
    window.dispatchEvent(new Event('blur'))
    window.dispatchEvent(new Event('focus'))
  })
  await tick(4700)
  assert.deepEqual(await page.evaluate(() => [sfx.ctx.state, sfx.master.gain.value, cues.length]),
    ['suspended', 0, demoCues.length])
  await click('#mute-btn')
  const restored = () => until(() => sfx.ctx.state === 'running' && sfx.master.gain.value > .999
    && (sfx.scene === 'duel' ? song.paused : !song.paused))
  await restored()
  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  await until(() => sfx.ctx.state === 'suspended')
  assert(await paused())
  await tick(3100)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await restored()
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await until(() => sfx.ctx.state === 'suspended')
  assert(await paused())
  await tick(3000)
  await page.evaluate(() => {
    delete document.hidden
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await restored()
  assert.equal(await page.evaluate(() => cues.length), demoCues.length)
  await click('#start-btn')
  await tick(3100)
  assert.deepEqual(await page.evaluate(() => [sfx.scene, sfx.music === score, cues.length]),
    ['menu', true, demoCues.length])
  await click('#bind-save')
  await until(() => sfx.scene === 'duel' && song.paused && score.bus.gain.value === 0)
  const position = await page.evaluate(() => song.currentTime)
  await page.waitForTimeout(150) // Clear the analyser's rolling window.
  const silent = await samples()
  assert(silent < 1e-6, 'music still playing during duel, RMS ' + silent)
  await page.keyboard.press('w')
  await tick(240)
  assert(await page.evaluate(() => cues.some(c => c.scene === 'duel' && c.cue === 'swing')))
  assert.equal(await page.evaluate(() => song.currentTime), position)
  await page.keyboard.press('Escape')
  await click('#return-btn')
  await playing()
  assert(await page.evaluate(at => sfx.music === score && song.currentTime > at, position))
  assert((await samples()) > .003)
  // Seek near the real file's end and observe automatic wraparound.
  const duration = await page.evaluate(async () => {
    const done = new Promise(resolve => song.addEventListener('seeked', resolve, { once: true }))
    song.currentTime = song.duration - .75
    await done
    return song.duration
  })
  await until(() => song.currentTime > .12 && song.currentTime < 3 && !song.paused)
  assert((await samples()) > .003, 'no output after looping')
  const requests = await themeRequests()
  assert(requests.length && requests.every(url => url === new URL('./audio/lobby-theme.mp3', page.url()).href))
  console.log('Local MP3 loop passed:', duration, 's, gain', await page.evaluate(() => score.bus.gain.value))
  // Interrupt the fade before the audio clock can advance by even one frame.
  await click('#start-btn')
  await page.evaluate(() => {
    document.querySelector('#bind-save').click()
    document.querySelector('#mute-btn').click()
  })
  await until(() => sfx.ctx.state === 'suspended')
  await page.waitForTimeout(450)
  const resumedPeak = await page.evaluate(async () => {
    document.querySelector('#mute-btn').click()
    const start = sfx.ctx.currentTime
    const data = new Float32Array(meter.fftSize)
    let peak = 0
    for (let i = 0; i < 50; i++) {
      await new Promise(resolve => setTimeout(resolve, 15))
      const dt = sfx.ctx.currentTime - start
      if (dt > .4) break
      if (dt < .12) continue
      meter.getFloatTimeDomainData(data)
      for (const sample of data) peak = Math.max(peak, Math.abs(sample))
    }
    return peak
  })
  await restored()
  assert.equal(resumedPeak, 0, 'unmuting a duel must not bring back a frozen music tail')
  console.log('Real menu RMS', rms.toFixed(5), 'duel quiet floor', silent, 'demo cues', demoCues.length,
    'at 32%. Help, preflight, mute, blur, hidden, live attacks and return passed.')

  // A first click on Mute must not make any noise. Unmute is itself a gesture.
  await page.reload({ waitUntil: 'networkidle' })
  await click('#mute-btn')
  await page.evaluate(async () => {
    const audio = performance.getEntriesByType('resource').find(e => new URL(e.name).pathname === '/src/audio.ts')
    window.sfx = (await import(audio.name)).synthAudio
  })
  assert.deepEqual(await page.evaluate(() => [sfx.muted, !!sfx.ctx]), [true, false])
  await click('#mute-btn')
  await until(() => sfx.ctx?.state === 'running' && !!sfx.music)
  await click('#mute-btn')

  await until(() => sfx.music.player.paused && sfx.ctx.state === 'suspended')
}

module.exports = { checkAudio }
