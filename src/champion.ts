import { Matrix4 } from 'three'
import { joint, Sculpt } from './sculpt'
import type { FighterState } from './types'
import { clamp, delta } from './field'

const gold = '#efb954', glint = '#ffe3a0', leather = '#492b2c', dark = '#172137'
const sun = {
  plate: '#d0e2eb', shade: '#466086', cloth: '#1451b9', hem: '#2498f7', steel: '#8da7c4',
  inner: '#102c67', light: '!#63f7ff', core: '!#f1ffff'
}
const ash = {
  plate: '#885669', shade: '#352a49', cloth: '#ab1535', hem: '#fd4932', steel: '#63354c',
  inner: '#591338', light: '!#ff733d', core: '!#fff497'
}

// Two articulated suits. Positions use positive Y up and positive Z forward.
export class Champion {
  readonly model: Sculpt
  private angle: number | undefined
  constructor(readonly blue: boolean) { this.model = new Sculpt(blue) }

  pose(f: FighterState, now: number, time: number, dt: number) {
    const m = this.model, b = this.blue, p = b ? sun : ash
    m.clear(Math.min(.68, Math.max(f.damageFlashMs - 110, 0) / 160))
    const breath = Math.sin(time * .0032 + (b ? 0 : 2.4))
    const gait = f.distance * 3.5
    const walk = f.walking && !f.cast ? Math.sin(gait) : 0
    const prep = f.cast ? clamp((now - f.cast.start) / (f.cast.release - f.cast.start), 0, 1) : 0
    const wind = prep
    const wave = f.lastShot > f.lastSlash
    const cut = clamp((now - Math.max(f.lastShot, f.lastSlash)) / (wave ? 275 : 245), 0, 1)
    const swing = cut < 1 ? Math.cos(cut * Math.PI / 2) : 0
    const guard = f.parryActiveUntilMs > now ? 1 : 0
    const strike = (wave || f.chain % 2 ? 1 : -1) * swing
    const dash = now < f.dashUntil || f.edgeRun ? 1 : 0
    const cast = f.cast?.kind === 'ranged' ? prep : 0
    const dir = f.angle
    if (this.angle === undefined || now === 0) this.angle = dir
    this.angle += delta(this.angle, dir) * (1 - Math.exp(-dt / (f.cast ? 24 : 55)))
    const base = joint(new Matrix4(), 0, 0, 0, 0, Math.PI / 2 - this.angle)
    const lift = .925 + (f.walking ? Math.abs(walk) * .075 : .014 * breath) - .09 * wind - .11 * swing - dash * .13
    const hip = joint(base, 0, lift, 0, 0, -walk * .09)
    const body = joint(hip, 0, 0, 0, .1 + .24 * swing + dash * .51 - cast * .14 + Math.abs(walk) * .16,
      .12 + walk * .14 - .74 * strike + .58 * wind + .19 * cast, -.065 * walk)
    const legs = [-1, 1]

    for (const side of legs) {
      const stride = walk * side
      const leg = joint(hip, .178 * side, 0, .045 * side, -stride * .64 + side * .22 - .12 - .21 * dash, 0, side * .2)
      m.loft(leg, [[-.44, .126, .14], [-.22, .16, .173], [.05, .175, .16]], dark)
      const shin = joint(leg, 0, -.41, 0, .14 + .58 * Math.max(0, -stride) + .25 * swing)
      m.loft(shin, [[-.42, .134, .127], [-.32, .144, .14], [-.05, .17, .16], [.04, .19, .18]], [gold, p.steel, p.shade], 6)
      m.loft(shin, [[-.495, .16, .247, 0, .09], [-.41, .158, .25, 0, .09], [-.29, .13, .15]], [dark, p.shade], 7)
      m.loft(shin, [[-.168, .047, .064, 0, .165], [-.02, .172, .116, 0, .119], [.09, .12, .062, 0, .129]], [p.plate, gold], 5)
      const skirt = joint(body, .206 * side, .122, 0, 0, 0, side * .32)
      m.loft(skirt, [[-.39, .2, .25], [-.346, .198, .247], [-.16, .194, .235], [-.015, .155, .192]], [gold, p.shade, p.steel], 6)
    }

    // A folded mantle with independently moving hems and gold piping.
    const flow = (f.walking ? .43 : 0) + .57 * dash + .28 * swing
    const cape = joint(body, 0, .74, -.19, -.11)
    for (let i = -4; i < 4; i++) {
      const fold = (j: number, t: number) => {
        const hem = Math.sin(time * .005 + j * .75) * .085
        const end = (b ? 1.36 : 1.45) - .13 * (j % 2) - Math.abs(j) * .055
        return [j * (.064 + .096 * t) + t * t * hem, -t * end + t * t * (flow * .44 + hem),
        -.026 * (j % 2) - t * (.55 + flow + (j % 2) * .106) - t * t * (.17 + hem)]
      }
      const color = i % 2 === 0 ? p.cloth : p.hem
      m.face(cape, color, ...fold(i, 0), ...fold(i + 1, 0), ...fold(i + 1, .62), ...fold(i, .62))
      m.face(cape, i % 2 === 0 ? p.inner : p.cloth, ...fold(i, .62), ...fold(i + 1, .62), ...fold(i + 1, .935), ...fold(i, .935))
      if (i === -4 || i === 3) {
        const e = i === 3 ? i + .86 : i
        m.face(cape, gold, ...fold(e, .18), ...fold(e + .14, .18), ...fold(e + .14, .94), ...fold(e, .94))
      }
      if (Math.abs(i + .5) < 1.6) {
        const rune = (j: number, y: number) => { const [x, dy, z] = fold(j, y); return [x, dy, z - .043] }
        m.face(cape, b ? glint : gold, ...rune(i * .85, .36), ...rune((i + 1) * .85, .36), ...rune((i + 1) * .39, .54), ...rune(i * .39, .54))
        m.face(cape, gold, ...rune(i * .39, .54), ...rune((i + 1) * .39, .54), ...rune(0, .75))
      }
      m.face(cape, b ? gold : p.hem, ...fold(i, .935), ...fold(i + 1, .935), ...fold(i + 1, 1), ...fold(i, 1))
    }

    m.loft(body, [[-.04, .29, .24], [.08, .33, .22], [.21, .272, .195], [.49, .416, .288], [.665, .49, .252], [.76, .28, .174]],
      [leather, gold, p.shade, p.plate, p.steel], 8)
    m.loft(body, [[.222, .289, .215], [.267, .322, .25], [.314, .344, .24]], [dark, gold], 7)
    m.loft(body, [[.68, .36, .32], [.756, .41, .33], [.83, .343, .28]], [p.cloth, p.hem], 9)
    for (const side of legs) {
      m.face(body, gold, 0, .32, .253, side * .4, .68, .135, 0, .54, .325)
      m.face(body, p.plate, 0, .53, .337, side * .394, .68, .147, side * .22, .7, .268, 0, .671, .315)
    }
    m.loft(body, [[.41, .014, .01, 0, .31], [.554, .102, .078, 0, .32], [.66, .016, .006, 0, .31]], p.light, 4)

    // Helm, raised cheek plates, luminous slit and the different silhouettes of each crest.
    const head = joint(body, 0, .98, .052, -.135 + wind * .12, .25 * strike - .12)
    m.loft(head, [[-.21, .13, .16, 0, .04], [-.115, .242, .238], [.095, .257, .26], [.207, .211, .228], [.27, .118, .137]],
      [p.shade, dark, p.steel, p.plate], 10)
    m.loft(head, [[.028, .27, .292, 0, .008], [.088, .278, .297], [.19, .223, .24], [.264, .12, .16]], [gold, p.plate, p.steel], 10)
    for (const side of legs) {
      m.face(head, p.light, 0, -.06, .286, side * .223, .017, .184, side * .065, .008, .274)
      m.face(head, p.plate, side * .036, -.185, .234, side * .118, -.232, .122, side * .248, .009, .153, side * .098, -.075, .267)
      const crest = joint(head, side * .212, .031, -.024, -.6, 0, -side * (b ? .58 : .71))
      if (b) {
        m.loft(crest, [[-.106, .067, .135], [.043, .084, .186], [.27, .04, .109, 0, -.03], [.42, .008, .008, 0, -.14]],
          [gold, p.plate, glint], 5)
        m.loft(crest, [[-.035, .061, .16, 0, -.134], [.103, .055, .14, 0, -.166], [.24, .005, .007, 0, -.26]], p.steel, 5)
      } else {
        m.loft(crest, [[-.1, .08, .12], [.06, .103, .125], [.2, .083, .087, .052 * side, -.03], [.41, .036, .039, .054 * side, -.13],
        [.57, .002, .005, -.046 * side, -.195]], [gold, p.shade, p.plate, gold], 7)
      }
    }
    m.loft(head, [[-.192, .015, .03, 0, .255], [.068, .06, .054, 0, .291], [.222, .046, .043, 0, .194], [.291, .047, .07, 0, .036]],
      [gold, glint, gold], 5)
    m.loft(head, [[.114, .122, .16, 0, .027], [.29, .13, .24, 0, -.052], [.409, .102, .246, 0, -.213], [.5, .025, .072, 0, -.344]],
      [p.inner, p.hem, b ? p.light : p.hem], 7)
    const plume = joint(head, 0, .41, -.31, Math.PI * .72 + flow * .21, .12 * breath)
    m.loft(plume, [[0, .082, .153], [.23, .156, .144, 0, .053], [.533, .123, .109, 0, -.098], [.878, .011, .01, 0, -.14 + .09 * breath]],
      [p.hem, p.cloth, b ? p.hem : p.light], 6)

    for (const side of legs) {
      const weapon = side < 0
      const arm = joint(body, .43 * side, .613, 0, -.21 + walk * side * .49 - (weapon ? wind * 1.25 + swing * .73 : guard * .72 + cast * .84),
        -.14 * side, side * (.25 + (weapon ? swing * .48 : 0)))
      m.loft(arm, [[-.44, .121, .131], [-.185, .16, .16], [0, .18, .165]], [dark, p.shade])
      const pauldron = joint(arm, side * .033, -.02, 0, 0, 0, -side * .12)
      m.loft(pauldron, [[-.213, .295, .304], [-.16, .32, .327], [-.106, .322, .321], [.117, .235, .238], [.205, .115, .122]],
        [p.shade, gold, p.plate, p.steel], 7)
      m.loft(pauldron, [[.14, .121, .122], [.211, .072, .086], [b ? .277 : .446, .012, .012, .117 * side, -.07]], [gold, p.light], 5)
      m.loft(pauldron, [[.016, .288, .285], [.041, .275, .284]], gold, 8)
      m.loft(pauldron, [[-.051, .312, .308], [-.029, .307, .308]], p.shade, 8)
      const wrist = joint(arm, 0, -.369, 0, -.8 - (weapon ? .21 : .46) + swing * .22)
      m.loft(wrist, [[-.49, .115, .13], [-.31, .143, .148], [-.265, .151, .16], [-.065, .16, .17], [.02, .11, .127]],
        [leather, gold, p.plate, p.shade], 7)
      const hand = joint(wrist, 0, -.416, 0)
      if (weapon) {
        // Construct the sword in world-up coordinates from the actual hand socket.
        const anchor = hand.clone().premultiply(body.clone().invert()).elements
        const blade = joint(body, anchor[12], anchor[13], anchor[14], 1.22 - wind * 1.1 + swing * .18 - guard * .76,
          -.42 - .46 * wind + strike * 1.64, .04)
        m.loft(blade, [[-.46, .054, .056], [-.37, .066, .066], [.17, .052, .05], [.26, .146, .117]],
          [gold, leather, glint], 6)
        for (const sign of legs) {
          m.loft(blade, [[.137, .061, .09, sign * .08], [.27, .095, .086, sign * .19], [.46, .003, .007, sign * .32]],
            [gold, glint], 4)
        }
        m.loft(blade, [[.242, .13, .087], [.46, .215, .091], [1.53, .119, .062, b ? 0 : -.091], [1.96, .002, .002, b ? 0 : -.279]],
          [p.steel, b ? '#c0f7ff' : '#cd5942', p.light], 4, 0)
        for (const sign of legs) {
          m.face(blade, p.light, 0, .25, sign * .109, -.108, .52, sign * .091, b ? 0 : -.091, 1.685, sign * .051, .102, .52, sign * .091)
          m.face(blade, p.core, 0, .41, sign * .117, -.033, .652, sign * .105, b ? 0 : -.074, 1.57, sign * .073, .035, .66, sign * .105)
        }
      } else {
        const shield = joint(arm, .147, -.325, .28, -.25, .79, 0)
        m.loft(shield, [[-.64, .01, .017], [-.17, .347, .093], [.255, .359, .105], [.408, .282, .085], [.525, .015, .02]],
          [gold, p.inner, p.plate, gold], 6)
        for (const sign of legs) {
          m.face(shield, p.cloth, 0, -.5, .068, sign * .292, -.112, .063, sign * .29, .305, .069, 0, .397, .103)
          m.face(shield, glint, 0, -.24, .145, sign * .236, .184, .127, 0, .034, .16)
        }
        m.loft(shield, [[-.195, .01, .017, 0, .164], [.11, .095, .06, 0, .159], [.281, .01, .012, 0, .147]], p.light, 5)
      }
    }
    m.finish()
  }
}
