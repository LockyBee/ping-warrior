import type { GameEvent } from './types'
import { RATE, renderCue, type Cue } from './foley'
import { MenuMusic, MENU_FADE_IN } from './menu-music'

const volume: Record<Cue, number> = {
  swing: .39, heavy: .51, draw: .21, wave: .43, rush: .46,
  guard: .21, clash: .7, cut: .5, impact: .64, finish: .46, fault: .30,
}

export const DEMO_GAIN = .32
type Scene = 'menu' | 'demo' | 'duel'

export class ArenaAudio {
  private ctx?: AudioContext
  private master?: GainNode
  private mix?: DynamicsCompressorNode
  private room?: ConvolverNode
  private distant?: GainNode
  private music?: MenuMusic
  private scene: Scene = 'menu'
  private foreground = true
  private sources = new Map<AudioBufferSourceNode, GainNode>()
  private clips = new Map<Cue, AudioBuffer>()
  muted = false

  private get enabled() { return this.foreground && !this.muted }

  // Called only by trusted user input. Focus changes never construct a context.
  unlock() {
    if (!this.enabled || !window.AudioContext) return
    if (!this.ctx) {
      try {
        this.ctx = new AudioContext({ latencyHint: 'interactive' })
      } catch { return } // Audio may be disabled by the host.
      const ctx = this.ctx
      this.master = ctx.createGain()
      this.master.connect(ctx.destination)
      this.mix = ctx.createDynamicsCompressor()
      this.mix.threshold.value = -9
      this.mix.knee.value = 6
      this.mix.ratio.value = 6
      this.mix.attack.value = .002
      this.mix.release.value = .14
      this.mix.connect(this.master)
      // The distant duel has its own darkened return. The live dry attack and
      // stone reverb stay untouched, and neither inherits the lobby fade.
      this.distant = ctx.createGain()
      const level = this.distant.gain
      if (this.scene === 'demo') {
        // The very first gesture may coincide with a loud parry.
        level.setValueAtTime(0, ctx.currentTime)
        level.linearRampToValueAtTime(DEMO_GAIN, ctx.currentTime + MENU_FADE_IN)
      } else level.value = DEMO_GAIN
      const air = ctx.createBiquadFilter()
      air.type = 'lowpass'
      air.frequency.value = 1260
      air.Q.value = -6
      this.distant.connect(air).connect(this.mix)
      // A short stereo reflection off stone. Leave the dry attack up front.
      const impulse = ctx.createBuffer(2, Math.ceil(ctx.sampleRate * .52), ctx.sampleRate)
      let seed = 3407
      for (let ch = 0; ch < 2; ch++) {
        const a = impulse.getChannelData(ch)
        let low = 0
        for (let i = Math.floor(ctx.sampleRate * (.018 + ch * .003)); i < a.length; i++) {
          seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
          low = .65 * low + .35 * (seed / 2147483648 - 1)
          a[i] = low * Math.exp(-i / ctx.sampleRate * 11)
        }
      }
      const room = this.room = ctx.createConvolver()
      room.buffer = impulse
      const wet = ctx.createGain()
      wet.gain.value = .21
      room.connect(wet).connect(this.mix)
      // Synthesize one combat cue at a time between frames.
      const warm = Object.keys(volume) as Cue[]
      const next = () => {
        this.clip(ctx, warm.shift()!)
        if (warm.length) window.setTimeout(next, 28)
      }
      window.setTimeout(next, 10)
    }
    this.resume()
  }

  private resume() {
    const ctx = this.ctx
    if (!ctx || !this.enabled || ctx.state === 'closed') return
    if (ctx.state === 'running') this.playMenu()
    else void ctx.resume().then(() => this.playMenu()).catch(() => { /* Retry on the next gesture. */ })
  }

  setScene(scene: Scene) {
    if (this.scene === scene) return
    if (this.scene !== 'menu') this.clearCues(this.enabled ? .012 : 0)
    this.scene = scene
    if (scene === 'duel') this.music?.pause(!this.enabled)
    else this.playMenu()
  }

  private playMenu() {
    if (!this.enabled || this.scene === 'duel' || this.ctx?.state !== 'running') return
    // Keep the mastered track independent of combat compression and reverb.
    this.music ??= new MenuMusic(this.ctx, this.master!)
    this.music.play()
  }

  setForeground(active: boolean) {
    if (active === this.foreground) return
    this.foreground = active
    this.syncOutput()
  }

  // Retire one-shot voices at the source. A closing menu must not unmask a
  // previous attack when the next exhibition starts.
  private clearCues(fade: number) {
    if (!this.ctx) return
    const now = this.ctx.currentTime
    for (const [source, { gain }] of this.sources) {
      if (fade) {
        gain.setValueAtTime(gain.value, now)
        gain.linearRampToValueAtTime(0, now + fade)
      }
      source.stop(now + fade)
    }
    this.sources.clear()
  }

  private syncOutput() {
    const ctx = this.ctx
    if (!ctx || !this.master || ctx.state === 'closed') return
    const now = ctx.currentTime, gain = this.master.gain
    gain.cancelScheduledValues(now)
    // suspend() can freeze the clock before the next render quantum.
    gain.value = 0
    if (this.enabled) {
      gain.setValueAtTime(0, now)
      gain.linearRampToValueAtTime(1, now + (this.scene === 'duel' ? .06 : MENU_FADE_IN))
      this.resume()
    } else {
      // A media element has its own clock, independent of ctx.suspend().
      this.music?.pause(true)
      this.clearCues(0)
      void ctx.suspend().then(() => {
        if (this.enabled) this.resume() // Focus may have returned during suspend.
      }).catch(() => { /* The master is already silent. */ })
    }
  }

  private clip(ctx: AudioContext, cue: Cue) {
    const cached = this.clips.get(cue)
    if (cached) return cached
    const pcm = renderCue(cue)
    const buffer = ctx.createBuffer(1, pcm.length, RATE)
    buffer.getChannelData(0).set(pcm)
    this.clips.set(cue, buffer)
    return buffer
  }

  toggleMute() {
    this.muted = !this.muted
    this.syncOutput()
    return this.muted
  }

  private play(cue: Cue, event: GameEvent, pitch = 1) {
    const ctx = this.ctx!
    const source = ctx.createBufferSource()
    source.buffer = this.clip(ctx, cue)
    const now = ctx.currentTime
    const pan = ctx.createStereoPanner()
    const side = Math.max(-.54, Math.min(.54, event.x * .06))
    pan.pan.setValueAtTime(side, now)
    if (cue === 'rush') pan.pan.linearRampToValueAtTime(side + .37 * Math.cos(event.value ?? 0), now + .16)
    const gain = ctx.createGain()
    gain.gain.value = volume[cue]
    // Small variations across consecutive strikes, independent of simulation RNG.
    source.playbackRate.value = pitch * (1 + .043 * Math.sin(event.atMs * .273 + event.z))
    source.connect(gain).connect(pan)
    if (this.scene === 'demo') pan.connect(this.distant!)
    else {
      pan.connect(this.mix!)
      pan.connect(this.room!)
    }
    this.sources.set(source, gain)
    source.onended = () => {
      this.sources.delete(source)
      source.disconnect(); gain.disconnect(); pan.disconnect()
    }
    source.start(now)
  }

  playEvents(events: readonly GameEvent[]) {
    if (!this.enabled || this.scene === 'menu' || this.ctx?.state !== 'running') return
    for (const e of events) {
      switch (e.type) {
        case 'cast-start':
          this.play(e.kind === 'ranged' ? 'draw' : e.value === 3 ? 'heavy' : 'swing', e, e.value === 2 ? 1.1 : 1)
          break
        case 'ranged-fired': this.play('wave', e); break
        case 'damage': this.play('impact', e, e.value === 2 ? .82 : 1); break
        case 'parry-start': this.play('guard', e); break
        case 'parry-reflect': this.play('clash', e); break
        case 'slice': this.play('cut', e); break
        case 'dash': this.play('rush', e); break
        case 'link-fault': this.play('fault', e, e.owner ? .83 : 1); break
        case 'match-end': this.play('finish', e); break
      }
    }
  }
}

export const synthAudio = new ArenaAudio()
