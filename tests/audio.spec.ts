import { describe, expect, it } from 'vitest'
import { lengths, RATE, renderCue, type Cue } from '../src/foley'

describe('Arena foley', () => {
  for (const cue of Object.keys(lengths) as Cue[]) {
    it('synthesizes a bounded ' + cue + ' with no hard edge', () => {
      const data = renderCue(cue)
      expect(data.length).toBe(Math.ceil(lengths[cue] * RATE))
      expect(data[0]).toBe(0)
      expect(Math.abs(data[data.length - 1])).toBe(0)
      let energy = 0, peak = 0
      for (const x of data) { peak = Math.max(peak, Math.abs(x)); energy += x * x }
      expect(peak).toBeCloseTo(1)
      expect(Math.sqrt(energy / data.length)).toBeGreaterThan(.02)
    })
  }
})
