import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ArenaAudio } from '../src/audio'
import type { GameEvent } from '../src/types'

// Record graph connections and automation times. The Chromium suite also
// decodes the bundled MP3 and checks the output samples.
class Param {
  value = 0
  setValueAtTime = vi.fn((value: number) => { this.value = value })
  linearRampToValueAtTime = vi.fn((value: number) => { this.value = value })
  cancelScheduledValues = vi.fn()
}

class Port {
  outputs: Port[] = []
  connect(node: Port) { this.outputs.push(node); return node }
  disconnect() { this.outputs = [] }
}

function source() {
  return Object.assign(new Port(), {
    start: vi.fn(), stop: vi.fn(), playbackRate: new Param(),
  })
}

class Track {
  loop = false
  paused = true
  onplaying?: () => void
  play = vi.fn(async () => { this.paused = false; this.onplaying?.() })
  pause = vi.fn(() => { this.paused = true })
}

class Mixer {
  currentTime = 0
  sampleRate = 44100
  state = 'running'
  destination = new Port()
  mix = Object.assign(new Port(), { threshold: {}, knee: {}, ratio: {}, attack: {}, release: {} })
  room = new Port()
  gains: (Port & { gain: Param })[] = []
  media = new Port()
  createMediaElementSource = vi.fn(() => this.media)
  sounds: ReturnType<typeof source>[] = []
  createGain() {
    const node = Object.assign(new Port(), { gain: new Param() })
    this.gains.push(node)
    return node
  }
  createStereoPanner() { return Object.assign(new Port(), { pan: new Param() }) }
  createBiquadFilter() { return Object.assign(new Port(), { frequency: new Param(), Q: {} }) }
  createDynamicsCompressor() { return this.mix }
  createConvolver() { return this.room }
  createBuffer(_: number, n: number) { return { getChannelData: () => new Float32Array(n) } }
  createBufferSource() { const s = source(); this.sounds.push(s); return s }
  suspend = vi.fn(async () => { this.state = 'suspended' })
  resume = vi.fn(async () => { this.state = 'running' })
}

const cues: GameEvent[] = (['damage', 'link-fault', 'parry-reflect'] as const)
  .map(type => ({ type, atMs: 0, x: 0, z: 0 }))

describe('Arena audio lifecycle', () => {
  let audio: ArenaAudio, ctx: Mixer, track: Track
  const open = vi.fn(function () { return ctx })
  const load = vi.fn(function () { return track })
  const musicGain = () => ctx.gains.find(node => ctx.media.outputs.includes(node))!.gain
  beforeEach(() => {
    vi.useFakeTimers()
    audio = new ArenaAudio()
    ctx = new Mixer()
    track = new Track()
    open.mockClear()
    load.mockClear()
    vi.stubGlobal('window', { AudioContext: open, setTimeout, clearTimeout })
    vi.stubGlobal('AudioContext', open)
    vi.stubGlobal('Audio', load)
  })
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

  it('keeps both buses locked before a gesture, including a background round trip', () => {
    audio.setScene('demo')
    audio.setForeground(false)
    audio.setForeground(true)
    audio.playEvents(cues)
    expect(open).not.toHaveBeenCalled()
    expect(load).not.toHaveBeenCalled()
    audio.unlock()
    expect(load).toHaveBeenCalledWith('./audio/lobby-theme.mp3')
    expect(track.loop).toBe(true)
    audio.unlock()
    audio.setScene('menu')
    audio.setScene('demo')
    expect(open).toHaveBeenCalledTimes(1)
    expect(track.play).toHaveBeenCalledOnce()
    expect(ctx.createMediaElementSource).toHaveBeenCalledOnce()
  })

  it('fades gently, pauses after 400ms and resumes the same player on return', () => {
    audio.unlock()
    const gain = musicGain()
    expect(gain.linearRampToValueAtTime).toHaveBeenCalledWith(.16, .8)
    ctx.currentTime = 7
    audio.setScene('duel')
    expect(gain.linearRampToValueAtTime).toHaveBeenLastCalledWith(0, 7.4)
    vi.advanceTimersByTime(399)
    expect(track.paused).toBe(false)
    vi.advanceTimersByTime(1)
    expect(track.paused).toBe(true)
    ctx.currentTime = 50
    audio.unlock()
    expect(track.paused).toBe(true)
    audio.setScene('menu')
    expect(load).toHaveBeenCalledOnce()
    expect(track.play).toHaveBeenCalledTimes(2)
    expect(gain.linearRampToValueAtTime).toHaveBeenLastCalledWith(.16, 50.8)
  })

  it('cancels a pending pause on quick return and ignores late playback during a duel', () => {
    audio.unlock()
    audio.setScene('duel')
    track.onplaying?.()
    expect(musicGain().value).toBe(0)
    audio.setScene('menu')
    vi.advanceTimersByTime(500)
    expect(track.paused).toBe(false)
    expect(musicGain().value).toBe(.16)
    expect(track.play).toHaveBeenCalledOnce()
  })

  it('can retry media playback after a blocked gesture without creating a second source', async () => {
    track.play.mockRejectedValueOnce(new Error('Blocked'))
    audio.unlock()
    await Promise.resolve()
    expect(musicGain().value).toBe(0)
    audio.unlock()
    expect(track.paused).toBe(false)
    expect(ctx.createMediaElementSource).toHaveBeenCalledOnce()
  })

  it('sends demo attacks, impacts and faults only through the 32% bus, leaving live dry and wet paths intact', () => {
    audio.unlock()
    audio.playEvents(cues)
    expect(ctx.sounds).toHaveLength(0)
    audio.setScene('demo')
    audio.playEvents(cues)
    const distant = ctx.gains.find(node => node.gain.value === .32)!
    expect(distant.outputs[0].outputs[0]).toBe(ctx.mix)
    const routes = () => ctx.sounds.map(sound => sound.outputs[0].outputs[0].outputs)
    expect(routes()).toEqual(cues.map(() => [distant]))
    audio.setScene('menu')
    for (const s of ctx.sounds) expect(s.stop).toHaveBeenCalledWith(.012)
    audio.playEvents(cues)
    expect(ctx.sounds).toHaveLength(cues.length)
    audio.setScene('duel')
    audio.playEvents(cues)
    expect(routes().slice(cues.length)).toEqual(cues.map(() => [ctx.mix, ctx.room]))
  })

  it('cuts output immediately and never lets a focus change override mute', async () => {
    audio.setScene('demo')
    audio.unlock()
    audio.playEvents(cues)
    const master = ctx.gains.find(node => node.outputs.includes(ctx.destination))!.gain
    ctx.currentTime = 2
    audio.toggleMute()
    expect(master.value).toBe(0)
    expect(track.paused).toBe(true)
    for (const s of ctx.sounds) expect(s.stop).toHaveBeenCalledOnce()
    audio.setForeground(false)
    audio.setForeground(true)
    audio.unlock()
    await Promise.resolve()
    expect(ctx.state).toBe('suspended')
    expect(ctx.resume).not.toHaveBeenCalled()
    audio.toggleMute()
    await ctx.resume.mock.results[0].value
    expect(master.linearRampToValueAtTime).toHaveBeenCalledWith(1, 2.8)
    expect(ctx.state).toBe('running')
    expect(track.paused).toBe(false)
  })

  it('suspends in the background, discards missed cues and never starts music on resuming a duel', async () => {
    audio.setScene('duel')
    audio.unlock()
    audio.setForeground(false)
    await Promise.resolve()
    expect(ctx.suspend).toHaveBeenCalledOnce()
    audio.playEvents(cues)
    audio.setForeground(true)
    await Promise.resolve()
    expect(ctx.resume).toHaveBeenCalledOnce()
    expect(ctx.sounds).toHaveLength(0)
    expect(load).not.toHaveBeenCalled()
  })

  it('does not freeze a half-finished menu fade for playback after unmute in battle', () => {
    audio.unlock()
    ctx.currentTime = 2
    audio.setScene('duel')
    ctx.currentTime = 2.05
    audio.toggleMute()
    audio.toggleMute()
    expect(track.paused).toBe(true)
    expect(musicGain().value).toBe(0)
    expect(track.play).toHaveBeenCalledOnce()
  })

  it('recovers if the host first denies audio and then accepts a user gesture', async () => {
    open.mockImplementationOnce(() => { throw new Error('Audio unavailable') })
    audio.unlock()
    ctx.state = 'suspended'
    ctx.resume.mockRejectedValueOnce(new Error('User activation required'))
    audio.unlock()
    await Promise.resolve()
    expect(load).not.toHaveBeenCalled()
    audio.unlock()
    await Promise.resolve()
    expect(track.paused).toBe(false)
  })
})
