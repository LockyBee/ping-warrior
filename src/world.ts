import {
  BoxGeometry, CircleGeometry, DodecahedronGeometry, BufferAttribute, BufferGeometry, Color, CylinderGeometry,
  DirectionalLight, DoubleSide, Fog, HemisphereLight, Mesh, MeshBasicMaterial, MeshLambertMaterial,
  MirroredRepeatWrapping, PCFShadowMap, PerspectiveCamera, PlaneGeometry, Scene, ShaderMaterial, ShadowMaterial,
  SRGBColorSpace, TextureLoader, WebGLRenderer,
} from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { DEPTH, FOV, HEIGHT, RISE, type View } from './camera'
import { SignalFX } from './signal-fx'
import { Champion } from './champion'
import { lift } from './scoring'
import { concealed } from './engine'
import { ARENA_RADIUS, BRUSH_DEPTH, BRUSH_RADIUS, BRUSH_SPAN, BUSHES, fromAngle } from './field'
import { seedRandom, TAU } from './paint'
import { PLAYERS, type GameState, type PlayerId, type Vec2 } from './types'

const rand = seedRandom(387)
const PARAPET = ARENA_RADIUS + .84
export const BRAZIERS = Array.from({ length: 12 }, (_, i) => fromAngle((i + .5) * TAU / 12, PARAPET))

function ground() {
  const g = new CircleGeometry(PARAPET + .41, 192)
  g.rotateX(-Math.PI / 2)
  const v = g.attributes.position, uv = g.attributes.uv
  // Register the painted outer engraving and the compass with the physical wall.
  for (let i = 0; i < v.count; i++)uv.setXY(i, .5 + v.getX(i) / 31.45, .517 - v.getZ(i) / 31.45)
  const tex = new TextureLoader().load(new URL('art/arena.png', document.baseURI).href)
  tex.colorSpace = SRGBColorSpace
  tex.anisotropy = 4
  return new Mesh(g, new MeshBasicMaterial({ map: tex }))
}

function river() {
  const g = new PlaneGeometry(108, 108)
  g.rotateX(-Math.PI / 2)
  const clock = { value: 0 }
  const m = new ShaderMaterial({
    uniforms: { t: clock },
    vertexShader: `
    varying vec2 p;
    void main(){
      p=position.xz;
      gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
    }`,
    fragmentShader: `
    varying vec2 p;
    uniform float t;
    float hash(vec2 p){
      vec3 h=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));
      h+=dot(h,h.yzx+33.33);
      return fract((h.x+h.y)*h.z);
    }
    float noise(vec2 v){
      vec2 i=floor(v),f=fract(v);f=f*f*(3.-2.*f);
      return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
    }
    void main(){
      float r=length(p);
      vec2 v=vec2(r*2.,atan(p.y,p.x)*16.-t);
      float flow=noise(v*.6);
      vec2 w=v*vec2(2.,.91)+3.*flow;
      float turbulence=abs(noise(w)+noise(w*2.6-t*.32)*.4-.7);
      float foam=pow(max(.0,1.-turbulence),13.);
      vec3 color=mix(vec3(.011,.082,.14),vec3(.03,.34,.4),flow);
      color+=vec3(.45,.75,.83)*foam*(flow*.92);
      color*=.55+.45*smoothstep(14.6,15.8,r);
      gl_FragColor=vec4(mix(color,vec3(.025,.063,.11),smoothstep(15.9,22.,r)),1.);
    }`
  })
  const mesh = new Mesh(g, m)
  mesh.position.y = -1.95
  return { mesh, clock }
}

function ruins(scene: Scene) {
  const geometries: BufferGeometry[] = []
  const stone = new TextureLoader().load(new URL('art/masonry.png', document.baseURI).href)
  stone.colorSpace = SRGBColorSpace
  stone.wrapS = stone.wrapT = MirroredRepeatWrapping
  stone.anisotropy = 4
  const blocks = [0xf4f9ff, 0xa5bccc, 0xb0bbbf, 0xd6dada, 0xabc9ce, 0xd9e5ed]
  function put(g: BufferGeometry, x: number, y: number, z: number, rot: number, color: number) {
    const v = g.attributes.position, rgb = [], ink = new Color(color)
    for (let i = 0; i < v.count; i++) {
      const tone = .79 + rand() * .19 + Math.min(.23, v.getY(i) * .55)
      rgb.push(ink.r * tone, ink.g * tone, ink.b * tone)
    }
    const uv = g.attributes.uv as BufferAttribute
    if (g instanceof BoxGeometry) {
      const a = rand() * .68, b = rand() * .75
      for (let j = 0; j < uv.count; j++)uv.setXY(j, a + uv.getX(j) * .3, b + uv.getY(j) * .23)
    }
    g.rotateY(rot); g.translate(x, y, z)
    g.setAttribute('color', new BufferAttribute(new Float32Array(rgb), 3))
    geometries.push(g.index ? g : g.setIndex(Array.from({ length: v.count }, (_, i) => i)))
  }
  const pick = () => blocks[Math.floor(rand() * blocks.length)]
  const post = (v: Vec2, h: number, r: number) => {
    const base = new CylinderGeometry(r * .81, r, h, 9, 2)
    put(base, v.x, h / 2 - .12, v.z, 0, pick())
    for (const [y, w] of [[.08, 1.24], [h - .27, 1.06], [h, 1.15]]) {
      put(new CylinderGeometry(r * w, r * (w + .06), .143, 8), v.x, y, v.z, .2, y === h - .27 ? 0xf7b85d : 0xf1f1e9)
    }
  }
  // Keep the near wall low so neither fighter disappears behind the rim.
  for (let i = 0; i < 96; i++) {
    const a = TAU * i / 96, at = fromAngle(a, PARAPET), rot = Math.PI / 2 - a
    const h = .18 + rand() * .14
    put(new BoxGeometry(1.02, 2.91 + h, .88), at.x, h * .5 - 1.452, at.z, rot, pick())
    put(new BoxGeometry(.943, .098, .97), at.x, h + .04, at.z, rot, 0xe4e6d9)
    if (i % 8 === 4) {
      post(at, 1.08, .428)
      put(new CylinderGeometry(.466, .25, .28, 10), at.x, 1.255, at.z, 0, 0xf9b56c)
    } else if (i % 4 === 0) post(at, .62, .38)
    if (i % 3 !== 0) continue
    const outer = fromAngle(a, 18.2 + rand() * .96)
    const h2 = (outer.z > 0 ? 1.51 : 4.83) * (.7 + rand() * .54)
    post(outer, h2, .65)
    put(new CylinderGeometry(.72, 1.26, 3.57, 8), outer.x, -1.69, outer.z, 0, pick())
    for (let j = 0; j < 7; j++) {
      const boulder = new DodecahedronGeometry(.32 + rand() * .95, 0)
      boulder.scale(1, .63, 1); boulder.rotateZ(rand() * .85)
      put(boulder, outer.x + rand() * 2 - 1, -.65 + rand() * .84, outer.z + rand() * 2 - 1, rand() * 6, pick())
    }
  }
  const group = new Mesh(mergeGeometries(geometries), new MeshLambertMaterial({ vertexColors: true, map: stone, emissive: 0x0a1017 }))
  for (const g of geometries) g.dispose()
  group.castShadow = true
  scene.add(group)
}

function reeds() {
  const coords: number[] = [], colors: number[] = []
  function blade(x: number, z: number, h: number, w: number, a: number, pale: boolean) {
    const dx = w * Math.cos(a), dz = w * Math.sin(a)
    const bx = h * Math.sin(a) * .31, bz = -h * Math.cos(a) * .31
    coords.push(x - dx, 0, z - dz, x + dx, 0, z + dz, x + bx, h, z + bz)
    const k = .37 + rand() * .7
    colors.push(.008, .023, .024, .014, .045, .031, ...(pale ? [.62 * k, .49 * k, .18 * k] : [.083 * k, .26 * k, .147 * k]))
  }
  for (const b of BUSHES) {
    for (let i = 0; i < 1380; i++) {
      const a = rand() * TAU, d = Math.sqrt(rand()), p = fromAngle(b + Math.cos(a) * d * BRUSH_SPAN, BRUSH_RADIUS + Math.sin(a) * d * BRUSH_DEPTH)
      const pale = rand() < .09
      blade(p.x, p.z, (.56 + rand() * .81 + (pale ? .23 : 0)) * (1 - d * .35), .027 + rand() * .056, rand() * TAU, pale)
    }
  }
  for (let i = 0; i < 3500; i++) {
    const p = fromAngle(rand() * TAU, PARAPET - .97 + rand() * .63)
    blade(p.x, p.z, rand() * .39 + .1, .028, rand() * TAU, rand() < .05)
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(coords), 3))
  g.setAttribute('color', new BufferAttribute(new Float32Array(colors), 3))
  const mat = new MeshBasicMaterial({ vertexColors: true, side: DoubleSide })
  const clock = { value: 0 }
  mat.onBeforeCompile = shader => {
    shader.uniforms.wind = clock
    shader.vertexShader = 'uniform float wind;\n' + shader.vertexShader.replace('#include <begin_vertex>',
      'vec3 transformed=position;transformed.x+=sin(position.x*2.+wind+position.z)*position.y*.096;')
  }
  return { mesh: new Mesh(g, mat), clock }
}

export class World {
  readonly renderer: WebGLRenderer
  private readonly scene = new Scene()
  private readonly camera = new PerspectiveCamera(FOV, 1, .1, 145)
  private readonly signal = new SignalFX()
  private readonly grass = reeds()
  private readonly water = river()
  private readonly heroes = { p1: new Champion(true), p2: new Champion(false) }
  private coverFade = 0
  private readonly light = new DirectionalLight(0xfff4d9, 2.26)

  constructor(overlay: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' })
    this.renderer.domElement.id = 'world'
    overlay.before(this.renderer.domElement)
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = PCFShadowMap
    this.scene.background = new Color(0x031523)
    this.scene.fog = new Fog(0x102433, 25, 62)
    this.scene.add(ground(), this.signal.rim, this.grass.mesh, this.water.mesh, new HemisphereLight(0xc8dcfd, 0x406478, 1.31))
    const shadow = new CircleGeometry(PARAPET, 128)
    shadow.rotateX(-Math.PI / 2)
    const receiver = new Mesh(shadow, new ShadowMaterial({ opacity: .53, color: 0x000817 }))
    receiver.position.y = .016; receiver.receiveShadow = true
    this.scene.add(receiver)
    this.light.castShadow = true
    this.light.shadow.mapSize.set(1024, 1024)
    const frustum = this.light.shadow.camera
    frustum.left = frustum.bottom = -16
    frustum.right = frustum.top = 16
    frustum.near = .5; frustum.far = 61
    this.light.shadow.normalBias = .025
    this.light.shadow.bias = -.0003
    this.scene.add(this.light, this.light.target)
    ruins(this.scene)
    for (const id of PLAYERS) this.scene.add(this.heroes[id].model.mesh)
  }

  resize(v: View) {
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.6))
    this.renderer.setSize(v.width, v.height, false)
    this.camera.aspect = v.width / v.height
    this.camera.updateProjectionMatrix()
  }
  draw(s: GameState, v: View, t: number, dt: number, reduced: boolean) {
    const d = v.distance
    this.camera.position.set(v.x + d * RISE * Math.sin(v.yaw), HEIGHT + d * DEPTH, v.z + d * RISE * Math.cos(v.yaw))
    this.camera.lookAt(v.x, HEIGHT, v.z)
    this.light.position.set(v.x - 16, 18, v.z - 10)
    this.light.target.position.set(v.x, 0, v.z)
    const fog = this.scene.fog as Fog
    fog.near = d + 4; fog.far = d + 27
    this.grass.clock.value = t * .0027
    this.grass.mesh.visible = s.mode === '1p'
    this.coverFade = s.mode !== '1p' || s.status === 'idle' || !s.networkMs ? 0 :
      concealed(s, s.p1) ? Math.min(1, this.coverFade + dt / 160) : Math.max(0, this.coverFade - dt / 85)
    this.heroes.p1.model.setCover(this.coverFade)
    this.water.clock.value = t * .00069
    for (const id of PLAYERS) {
      const f = s[id], rig = this.heroes[id]
      const mesh = rig.model.mesh
      mesh.visible = !hidden(s, id)
      if (!mesh.visible) continue
      rig.pose(f, s.elapsedMs, t, dt)
      const height = lift(f)
      mesh.position.set(f.x, .022 + height, f.z)
      mesh.rotation.set(height * Math.sin(f.angle) * .35, 0, f.hp ? -height * Math.cos(f.angle) * .35 : 1.34)
    }
    this.signal.draw(this.renderer, this.scene, this.camera, s, reduced)
  }
}

export function hidden(s: GameState, id: PlayerId) {
  return s.mode === '1p' && id === 'p2' && concealed(s, s[id])
}
