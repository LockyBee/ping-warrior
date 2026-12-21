export const MENU_FADE_IN = .8
export const MENU_GAIN = .16
const MENU_FADE_OUT = .4

// A single streaming player keeps the two-minute track compressed in the
// browser cache. Pause preserves its position across duels and focus changes.
export class MenuMusic {
  private readonly player = new Audio('./audio/lobby-theme.mp3')
  private readonly bus: GainNode
  private pauseTimer?: number

  constructor(private readonly ctx: AudioContext, destination: AudioNode) {
    this.player.loop = true
    this.bus = ctx.createGain()
    this.bus.gain.value = 0
    ctx.createMediaElementSource(this.player).connect(this.bus).connect(destination)
    // Start the ramp on playback, even if decoding took longer than the fade.
    this.player.onplaying = () => {
      if (!this.player.paused && this.pauseTimer === undefined) this.fade(MENU_GAIN, MENU_FADE_IN)
    }
  }

  play() {
    if (this.pauseTimer !== undefined) {
      window.clearTimeout(this.pauseTimer)
      this.pauseTimer = undefined
      if (!this.player.paused) this.fade(MENU_GAIN, MENU_FADE_IN)
    }
    if (this.player.paused && !this.player.error) {
      // A fast pause can abort play(). A blocked start can retry on a gesture.
      void this.player.play().catch(() => {})
    }
  }

  pause(immediate = false) {
    if (this.pauseTimer !== undefined) window.clearTimeout(this.pauseTimer)
    if (immediate || this.player.paused) {
      this.stopPlayback()
      return
    }
    this.fade(0, MENU_FADE_OUT)
    this.pauseTimer = window.setTimeout(() => this.stopPlayback(), MENU_FADE_OUT * 1000)
  }

  private stopPlayback() {
    this.pauseTimer = undefined
    this.player.pause()
    this.bus.gain.cancelScheduledValues(this.ctx.currentTime)
    this.bus.gain.value = 0
  }

  private fade(level: number, seconds: number) {
    const gain = this.bus.gain, now = this.ctx.currentTime
    const current = gain.value
    gain.cancelScheduledValues(now)
    gain.setValueAtTime(current, now)
    gain.linearRampToValueAtTime(level, now + seconds)
  }
}
