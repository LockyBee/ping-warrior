// Original mono source sounds. Filtering turbulent air gives a moving blade its
// swish. A short contact excites several unrelated modes in the two steel parts.
export const RATE = 44100
export const lengths = {
  swing: .34, heavy: .43, draw: .29, wave: .72, rush: .72,
  guard: .31, clash: 1.05, cut: .55, impact: .43, finish: 1.48, fault: .35,
}
export type Cue = keyof typeof lengths

export function renderCue(cue: Cue) {
  const data = new Float32Array(Math.ceil(lengths[cue] * RATE))
  let seed = 11471 + Object.keys(lengths).indexOf(cue)
  const noise = () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return seed / 2147483648 - 1
  }

  // A resonant band of noise with independent rise, decay and moving center.
  function air(start: number, rise: number, decay: number, from: number, peak: number, to: number, q: number, gain: number) {
    const first = Math.round(start * RATE)
    const n = Math.min(data.length - first, Math.ceil((rise + decay) * RATE))
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0
    let b = 0, a1 = 0, a2 = 0, level = 0
    for (let i = 0; i < n; i++) {
      if (i % 16 === 0) {
        const t = i / RATE
        const p = t < rise ? t / rise : (t - rise) / decay
        const hz = t < rise ? from + (peak - from) * p : to + (peak - to) * (1 - p) ** 3
        const w = Math.PI * 2 * hz / RATE, alpha = Math.sin(w) / (2 * q)
        b = alpha / (1 + alpha)
        a1 = 2 * Math.cos(w) / (1 + alpha)
        a2 = (alpha - 1) / (1 + alpha)
        const amp = t < rise ? p * p * (3 - 2 * p) : Math.exp(-3.3 * p) * (1 - p)
        level = amp * gain / Math.sqrt(b)
      }
      const x = noise()
      const y = b * (x - x2) + a1 * y1 + a2 * y2
      data[first + i] += y * level
      x2 = x1; x1 = x; y2 = y1; y1 = y
    }
  }

  function ring(start: number, hz: number, gain: number, decay: number) {
    const first = Math.round(start * RATE)
    const step = Math.PI * 2 * hz / RATE
    const damp = Math.exp(-1 / (RATE * decay))
    let amplitude = gain
    for (let i = first; i < data.length && amplitude > .00003; i++) {
      data[i] += Math.sin((i - first) * step) * amplitude * Math.min(1, (i - first) / 28)
      amplitude *= damp
    }
  }

  function steel(at: number, pitch: number, volume: number, sustain: number) {
    air(at, .0006, .037, 6000, 9600, 2400, .62, volume * .52)
    air(at, .001, .07, 1800, 3150, 940, 1.5, volume * .39)
    for (const [hz, gain, seconds] of [
      [487, .22, .054], [1031, .21, .105], [1694, .24, .17], [1721, .12, .125],
      [2812, .17, .11], [4103, .19, .076], [5840, .1, .05], [8682, .066, .034],
    ]) ring(at, hz * pitch, volume * gain, seconds * sustain)
  }

  function body(at: number, weight: number) {
    air(at, .003, .18, 270, 138, 65, .95, weight * .85)
    air(at, .002, .089, 740, 590, 197, .73, weight * .58)
    ring(at, 96, weight * .41, .038)
    ring(at + .014, 67, weight * .31, .054)
  }

  switch (cue) {
    case 'swing':
    case 'heavy': {
      const hit = cue === 'heavy' ? .111 : .078
      const depth = cue === 'heavy' ? .73 : 1
      air(0, hit, .24, 98, 390 * depth, 91, 1.23, .8)
      air(.018, hit - .013, .18, 400, 1750 * depth, 170, 1.65, .52)
      air(.025, hit - .03, .145, 1900, 5700, 870, .65, .25)
      air(hit, .013, .17, 1260, 770, 245, 3.7, .23)
      steel(hit + .006, 1.16 * depth, .23, .75)
      break
    }
    case 'draw':
      air(0, .096, .18, 241, 2120, 610, 1.8, .49)
      air(.012, .09, .12, 3800, 6800, 1400, .91, .24)
      steel(.015, 1.21, .29, .85)
      break
    case 'wave':
      air(0, .014, .34, 397, 275, 62, 1.22, .8)
      air(0, .017, .42, 3260, 4810, 490, .78, .38)
      air(.009, .043, .57, 1670, 1280, 210, 3.6, .52)
      air(.026, .064, .61, 1210, 818, 120, 5.5, .28)
      steel(0, 1.26, .37, 1.7)
      break
    case 'rush':
      air(0, .046, .59, 63, 176, 48, .73, .74)
      air(.004, .055, .52, 320, 694, 87, .82, .45)
      air(.018, .089, .38, 1580, 3520, 310, .7, .29)
      air(.066, .084, .55, 210, 567, 86, 1.18, .43)
      air(.14, .048, .52, 878, 1680, 278, .65, .19)
      body(.145, .31)
      break
    case 'guard':
      air(0, .025, .15, 170, 810, 270, .83, .46)
      steel(.031, .59, .49, .45)
      steel(.057, .84, .22, .32)
      break
    case 'clash':
      body(0, .71)
      steel(0, .81, 1.24, 1.72)
      steel(.006, 1.036, 1.02, 1.56)
      steel(.043, .79, .33, .68)
      air(.009, .042, .3, 5440, 2900, 670, 2.8, .26)
      break
    case 'cut':
      steel(0, 1.27, .85, 1.08)
      air(0, .01, .31, 2340, 4200, 343, .84, .46)
      air(.008, .028, .32, 912, 770, 164, 1.3, .37)
      break
    case 'impact':
      body(0, 1.08)
      steel(.002, .51, .81, .84)
      steel(.024, .64, .33, .65)
      air(.002, .0015, .074, 2600, 3200, 715, .75, .57)
      air(.033, .008, .2, 350, 195, 67, 1.38, .32)
      break
    case 'fault': {
      // A broken carrier, three decimated chirps, then the receiver shuts off.
      body(0, .42)
      for (const [at, hz, hold] of [[0, 1210, 6], [.057, 735, 10], [.145, 328, 17]]) {
        air(at, .001, .072, 820, 4260, 480, 1.2, .53)
        const start = Math.round(at * RATE)
        for (let i = 0; i < RATE * .085; i++) {
          const t = Math.floor(i / hold) * hold / RATE
          const voltage = Math.sin(2 * Math.PI * hz * t * (1 - t * 2.8))
          data[start + i] += Math.tanh(voltage * 4) * Math.exp(-t * 44) * Math.min(1, t * 740) * .58
        }
      }
      break
    }
    case 'finish':
      body(0, .68)
      steel(.004, .4, .42, 1.5)
      for (const [i, hz] of [126, 255, 346, 519, 775, 1164, 1612].entries()) {
        ring(.002, hz, .48 / (1 + i * .36), .48 - i * .054)
      }
  }
  // Smooth sharp transients, and taper the final 14 ms to avoid cut-off clicks.
  let peak = .01
  for (let i = 0; i < data.length; i++) {
    data[i] = Math.tanh(data[i] * .85) * Math.min(1, (data.length - 1 - i) / (.014 * RATE))
    peak = Math.max(peak, Math.abs(data[i]))
  }
  for (let i = 0; i < data.length; i++) data[i] /= peak
  return data
}
