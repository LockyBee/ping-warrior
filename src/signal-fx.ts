import {
  AdditiveBlending, Mesh, RingGeometry, ShaderMaterial, SRGBColorSpace, WebGLRenderTarget,
  type Camera, type Scene, type WebGLRenderer,
} from 'three'
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js'
import { ARENA_RADIUS } from './field'
import { flashPower } from './highlights'
import { CRITICAL_MS, MAX_PING_MS } from './network'
import type { GameState } from './types'

// The warning follows the stone, even while the camera is tracking along the rim.
function burningRim() {
  const geometry = new RingGeometry(ARENA_RADIUS - 2.6, ARENA_RADIUS + .52, 192)
  geometry.rotateX(-Math.PI / 2)
  const mesh = new Mesh(geometry, new ShaderMaterial({
    transparent: true, depthWrite: false, blending: AdditiveBlending,
    uniforms: { heat: { value: 0 }, time: { value: 0 }, radius: { value: ARENA_RADIUS } },
    vertexShader: `
      varying vec2 ground;
      void main() {
        ground = position.xz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }`,
    fragmentShader: `
      varying vec2 ground;
      uniform float heat, time, radius;
      void main() {
        float r = length(ground) - radius;
        float a = atan(ground.x, ground.y);
        float pulse = 0.66 + 0.34 * cos(a * 12. + time * 3.);
        float runes = smoothstep(.68, .96, sin(a * 96.));
        float glow = exp(-abs(r-.16)*1.9) * (.83 + .35*pulse);
        float line = (1.-smoothstep(.01,.07,abs(r-.19))) +
                     (1.-smoothstep(.025,.14,abs(r+.17)))*runes*pulse;
        gl_FragColor = vec4(1., .044 + line * .39, .014, heat * (glow + .64 * line));
      }`,
  }))
  mesh.position.y = .024
  return mesh
}

export class SignalFX {
  readonly rim = burningRim()
  // Prepare the offscreen pass during the opening frame. Zero strength keeps
  // the title screen intact and avoids synchronous shader linking on the first spike.
  private target?: WebGLRenderTarget
  private material = new ShaderMaterial({
    depthWrite: false, depthTest: false,
    uniforms: { frame: { value: null as WebGLRenderTarget['texture'] | null }, power: { value: 0 }, tick: { value: 0 } },
    vertexShader: `varying vec2 pos;
      void main() { pos=uv; gl_Position=vec4(position.xy,0.,1.); }`,
    fragmentShader: `
      uniform sampler2D frame;
      uniform float power, tick;
      varying vec2 pos;
      float hash(float n) { return fract(sin(n*94.13+tick*7.)*341.15); }
      void main() {
        float band = hash(floor(pos.y*35.));
        float tear = step(.75,band);
        float fine = hash(floor(pos.y*204.));
        float jitter = (band-.875)*.26*tear + .004*(fine-.5);
        vec2 p = pos + vec2(jitter*power,0.);
        vec2 split = vec2((.005 + .006*tear + .002*fine)*power,0.);
        vec3 rgb = vec3(texture2D(frame,p+split).r,texture2D(frame,p).g,texture2D(frame,p-split).b);
        float scan = .5+.5*cos(gl_FragCoord.y*1.57);
        rgb *= 1. - .38*scan*power;
        rgb += vec3(.08,.18,.22)*power*tear*step(.70,fine);
        gl_FragColor = vec4(rgb,1.);
        #include <colorspace_fragment>
      }`,
  })
  private quad = new FullScreenQuad(this.material)

  draw(renderer: WebGLRenderer, scene: Scene, camera: Camera, s: GameState, reduced: boolean) {
    const heat = this.rim.material.uniforms
    const prime = !this.target && !reduced && s.status === 'idle'
    this.rim.visible = prime || (s.status === 'playing' && s.currentPingMs >= CRITICAL_MS)
    heat.heat.value = prime ? 0 : .48 + .52 * (s.currentPingMs - CRITICAL_MS) / (MAX_PING_MS - CRITICAL_MS)
    heat.time.value = reduced ? 0 : s.stageMs / 1000
    const power = reduced ? 0 : flashPower(s)
    if (!prime && power < .03) {
      renderer.render(scene, camera)
      return
    }
    const { width, height } = renderer.domElement
    this.target ??= new WebGLRenderTarget(width, height, { colorSpace: SRGBColorSpace })
    this.target.setSize(width, height)
    renderer.setRenderTarget(this.target)
    renderer.render(scene, camera)
    renderer.setRenderTarget(null)
    const u = this.material.uniforms
    u.frame.value = this.target.texture
    u.power.value = power
    u.tick.value = Math.floor(s.stageMs / 46)
    this.quad.render(renderer)
  }
}
