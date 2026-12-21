import {
  BufferAttribute, BufferGeometry, DoubleSide, DynamicDrawUsage, Euler, Matrix4, Mesh,
  MeshBasicMaterial, ShaderMaterial, Vector3,
} from 'three'

export function joint(parent: Matrix4, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) {
  const local = new Matrix4().makeRotationFromEuler(new Euler(rx, ry, rz, 'YXZ'))
  return local.setPosition(x, y, z).premultiply(parent)
}

export type Section = [number, number, number, number?, number?]
const palette = new Map<string, number[]>()
function pigment(ink: string) {
  let rgba = palette.get(ink)
  if (!rgba) {
    const glow = ink.startsWith('!')
    const i = parseInt(ink.slice(glow ? 2 : 1), 16)
    const fabric = ['#1451b9', '#2498f7', '#102c67', '#ab1535', '#fd4932', '#591338'].includes(ink)
    rgba = [(i >> 16) / 255, (i >> 8 & 255) / 255, (i & 255) / 255, glow ? 2 : fabric ? 0 : 1]
    palette.set(ink, rgba)
  }
  return rgba
}

// Camera-space highlights on metal, matte woven cloaks, and emissive inlays.
// Pigments are authored directly in display space to keep the costume palette stable.
const vertexShader = `
attribute vec4 pigment;
attribute vec2 detail;
varying vec3 normalV;
varying vec4 dye;
varying vec3 eye;
varying vec2 tex;
varying vec3 localP;
void main(){
  vec4 pos=modelViewMatrix*vec4(position,1.);
  gl_Position=projectionMatrix*pos;
  normalV=normalMatrix*normal;
  eye=-pos.xyz;
  dye=pigment;
  localP=position;
  tex=detail;
}`
const fragmentShader = `
varying vec3 normalV,eye,localP;
varying vec4 dye;
varying vec2 tex;
uniform float flash;
uniform float cover;
uniform vec3 rim;
float hash(vec2 uv){return fract(sin(dot(uv,vec2(41.75,135.38)))*4191.7);}
void main(){
  vec3 n=normalize(normalV),v=normalize(eye);
  n*=dot(n,v)<0.?-1.:1.;
  vec3 l=normalize(vec3(-.52,.77,.35));
  float diffuse=dot(n,l), facing=max(.0,dot(n,v));
  float fresnel=pow(1.-facing,2.35);
  float grain=hash(floor(tex*vec2(62.,88.)));
  float ridge=.08*sin(53.*tex.x+sin(tex.y*4.)*1.5);
  float metal=step(.5,dye.a);
  vec3 r=reflect(-v,n);
  float glossy=pow(max(.0,dot(n,normalize(l+v))),22.);
  float env=smoothstep(.16,.23,r.y)*(1.-smoothstep(.33,.62,r.y));
  float base=.38+.54*max(0.,diffuse)+.12*diffuse;
  vec3 result=dye.rgb*vec3(.88,.97,1.07)*(base+ridge+grain*.12);
  result+=vec3(.2,.41,.62)*metal*(env*.42+glossy*.6);
  result+=vec3(1.,.92,.72)*metal*glossy*(.52+grain*.17);
  result+=rim*(.12+.7*fresnel)*max(.0,-n.x*.6+n.y*.72+.1);
  result+=.36*rim*pow(fresnel,2.)+.045*rim;
  result*=.71+.29*smoothstep(.0,.95,localP.y);
  if(dye.a>1.5)result=dye.rgb*(.93+.22*grain);
  // Let the grass show through the cloak, but keep the helm and rim legible.
  float edge=smoothstep(.46,.95,1.-facing);
  float opacity=mix(1.,.29+.22*smoothstep(.1,2.,localP.y)+.27*edge,cover);
  result=mix(result,result*.73+vec3(.07,.27,.28)+edge*vec3(.15,.36,.29),cover);
  gl_FragColor=vec4(mix(result,vec3(1.,.94,.78),flash),opacity);
}`

// Stream one articulated mesh per hero. Reuse the GPU buffers across frames.
export class Sculpt {
  private readonly positions = new BufferAttribute(new Float32Array(12288 * 3), 3).setUsage(DynamicDrawUsage)
  private readonly normals = new BufferAttribute(new Float32Array(12288 * 3), 3).setUsage(DynamicDrawUsage)
  private readonly colors = new BufferAttribute(new Float32Array(12288 * 4), 4).setUsage(DynamicDrawUsage)
  private readonly detail = new BufferAttribute(new Float32Array(12288 * 2), 2).setUsage(DynamicDrawUsage)
  private readonly geo = new BufferGeometry()
  private readonly shader = new ShaderMaterial({
    vertexShader, fragmentShader, side: DoubleSide, forceSinglePass: true,
    uniforms: { flash: { value: 0 }, cover: { value: 0 }, rim: { value: new Vector3(.27, .77, 1) } }
  })
  readonly mesh = new Mesh(this.geo, this.shader)
  // A depth-only pass avoids blending every internal plate through the armour.
  private readonly depth = new Mesh(this.geo, new MeshBasicMaterial({
    colorWrite: false, depthWrite: true, transparent: true, side: DoubleSide, forceSinglePass: true,
  }))
  private count = 0
  private readonly normal = new Vector3()
  private readonly edge = new Vector3()
  private readonly smooth = new Vector3()
  constructor(blue: boolean) {
    if (!blue) this.shader.uniforms.rim.value.set(1, .32, .094)
    this.geo.setAttribute('position', this.positions).setAttribute('normal', this.normals)
      .setAttribute('pigment', this.colors).setAttribute('detail', this.detail)
    this.mesh.frustumCulled = false
    this.mesh.castShadow = true
    this.depth.visible = this.depth.frustumCulled = false
    this.depth.renderOrder = 1
    this.mesh.renderOrder = 2
    this.mesh.add(this.depth)
  }
  setCover(amount: number) {
    this.shader.uniforms.cover.value = amount
    this.depth.visible = this.shader.transparent = amount > 0
  }
  clear(flash = 0) { this.count = 0; this.shader.uniforms.flash.value = flash }
  private add(v: Vector3, col: number[], u: number, w: number, smooth?: Vector3) {
    const i = this.count++
    const n = this.smooth.copy(this.normal)
    if (smooth) n.lerp(smooth, .68).normalize()
    this.positions.setXYZ(i, v.x, v.y, v.z)
    this.normals.setXYZ(i, n.x, n.y, n.z)
    this.colors.setXYZW(i, col[0], col[1], col[2], col[3])
    this.detail.setXY(i, u, w)
  }
  loft(m: Matrix4, sections: Section[], colors: string | string[], sides = 8, phase = Math.PI / sides) {
    const rings = sections.map(([y, w, d, x = 0, z = 0]) => Array.from({ length: sides }, (_, i) => {
      const a = phase + i * Math.PI * 2 / sides
      return new Vector3(x + w * Math.sin(a), y, z + d * Math.cos(a)).applyMatrix4(m)
    }))
    const band = (i: number) => pigment(typeof colors === 'string' ? colors : colors[Math.min(i, colors.length - 1)])
    for (let j = 1; j < rings.length; j++) {
      const a = rings[j - 1], b = rings[j], col = band(j - 1)
      const normals = a.map((v, i) => this.edge.subVectors(a[(i + 1) % sides], v).clone().cross(new Vector3().subVectors(b[i], v)).normalize())
      const smoothed = sides < 6 ? [] : normals.map((n, i) => n.clone().add(normals[(i + sides - 1) % sides]).normalize())
      for (let i = 0; i < sides; i++) {
        const k = (i + 1) % sides
        this.normal.copy(normals[i])
        this.add(a[i], col, i, j - 1, smoothed[i]); this.add(a[k], col, i + 1, j - 1, smoothed[k]); this.add(b[i], col, i, j, smoothed[i])
        this.add(a[k], col, i + 1, j - 1, smoothed[k]); this.add(b[k], col, i + 1, j, smoothed[k]); this.add(b[i], col, i, j, smoothed[i])
      }
    }
    for (const j of [0, rings.length - 1]) {
      const v = rings[j], col = band(Math.max(0, j - 1))
      this.normal.set(0, j === 0 ? -1 : 1, 0).transformDirection(m)
      for (let i = 1; i < v.length - 1; i++) {
        this.add(v[0], col, 0, 0); this.add(v[i], col, i, 1); this.add(v[i + 1], col, i + 1, 1)
      }
    }
  }
  face(m: Matrix4, ink: string, ...xyz: number[]) {
    const v: Vector3[] = [], col = pigment(ink)
    for (let i = 0; i < xyz.length; i += 3)v.push(new Vector3(xyz[i], xyz[i + 1], xyz[i + 2]).applyMatrix4(m))
    for (let j = 1; j < v.length - 1; j++) {
      this.normal.subVectors(v[j], v[0]).cross(this.edge.subVectors(v[j + 1], v[0])).normalize()
      for (const i of [0, j, j + 1]) this.add(v[i], col, xyz[i * 3], xyz[i * 3 + 1])
    }
  }
  finish() {
    if (this.count > this.positions.count) throw new Error('Armour mesh capacity exceeded')
    this.geo.setDrawRange(0, this.count)
    for (const a of [this.positions, this.normals, this.colors, this.detail]) {
      a.clearUpdateRanges()
      a.addUpdateRange(0, this.count * a.itemSize)
      a.needsUpdate = true
    }
  }
}
