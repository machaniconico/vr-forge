import * as T from 'three'
import { colors } from '@/features/lab/sceneColors'

const worldVertex = `
varying vec3 world;
void main() {
  vec4 p = modelMatrix * vec4(position, 1.0);
  world = vec3(position.x, 0.0, -position.y);
  gl_Position = projectionMatrix * viewMatrix * p;
}`

export function infiniteGrid(y: number) {
  const material = new T.ShaderMaterial({
    uniforms: { minor: { value: new T.Color(colors.grid) }, major: { value: new T.Color(colors.major) }, height: { value: y } },
    vertexShader: `
      varying vec3 world;
      uniform float height;
      void main() {
        world = vec3(position.x + cameraPosition.x, height, position.y + cameraPosition.z);
        gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
      }`,
    fragmentShader: `
      varying vec3 world;
      uniform vec3 minor, major;
      float grid(float spacing) {
        vec2 uv = world.xz / spacing;
        vec2 edge = abs(fract(uv - 0.5) - 0.5) / max(fwidth(uv), vec2(0.0001));
        return 1.0 - min(1.0, min(edge.x, edge.y));
      }
      void main() {
        float d = distance(cameraPosition, world);
        float a = grid(0.25) * (1.0 - smoothstep(2.0, 13.0, d));
        float b = grid(1.0) * (1.0 - smoothstep(9.0, 47.0, d));
        gl_FragColor = vec4(mix(minor, major, b), max(a * 0.72, b));
        #include <colorspace_fragment>
      }`,
    side: T.DoubleSide, transparent: true, depthWrite: false,
  })
  const mesh = new T.Mesh(new T.PlaneGeometry(180, 180), material)
  mesh.frustumCulled = false
  mesh.renderOrder = -2
  return mesh
}

export function opticalGlass(color: string, opacity = 0.14) {
  return new T.ShaderMaterial({
    uniforms: { tint: { value: new T.Color(color) }, opacity: { value: opacity } },
    vertexShader: `
      varying vec3 viewNormal, viewPosition;
      void main() {
        vec4 pos = modelViewMatrix * vec4(position, 1.0);
        viewPosition = -pos.xyz;
        viewNormal = normalMatrix * normal;
        gl_Position = projectionMatrix * pos;
      }`,
    fragmentShader: `
      varying vec3 viewNormal, viewPosition;
      uniform vec3 tint;
      uniform float opacity;
      void main() {
        float facing = abs(dot(normalize(viewNormal), normalize(viewPosition)));
        float fresnel = pow(1.0 - facing, 3.0);
        gl_FragColor = vec4(tint * (0.68 + fresnel * 0.65), opacity * (0.35 + fresnel * 1.9));
        #include <colorspace_fragment>
      }`,
    side: T.DoubleSide, transparent: true, depthWrite: false, forceSinglePass: true,
  })
}

export const MAX_OVERDRAW_LAYERS = 12
export const layerCenter = (index: number) => new T.Vector2(Math.sin(index) * 0.9, Math.cos(index) * 0.9)
export function overdrawHeatmap() {
  return new T.ShaderMaterial({
    uniforms: {
      centers: { value: Array.from({ length: MAX_OVERDRAW_LAYERS }, (_, i) => layerCenter(i)) },
      layers: { value: 0 },
      cold: { value: new T.Color(colors.cold) },
      warm: { value: new T.Color(colors.right) },
      hot: { value: new T.Color(colors.heat) },
    },
    vertexShader: worldVertex,
    fragmentShader: `
      varying vec3 world;
      uniform vec2 centers[${MAX_OVERDRAW_LAYERS}];
      uniform int layers;
      uniform vec3 cold, warm, hot;
      void main() {
        float count = 0.0;
        for (int i = 0; i < ${MAX_OVERDRAW_LAYERS}; i++) {
          if (i >= layers) break;
          vec2 d = abs(world.xz - centers[i]);
          count += 1.0 - smoothstep(1.86, 1.90, max(d.x, d.y));
        }
        float t = count / ${MAX_OVERDRAW_LAYERS.toFixed(1)};
        vec3 color = mix(mix(cold, warm, clamp(t * 2.0, 0.0, 1.0)), hot, clamp(t * 2.0 - 1.0, 0.0, 1.0));
        gl_FragColor = vec4(color, 0.16 + min(1.0, count) * 0.24 + t * 0.42);
        #include <colorspace_fragment>
      }`,
    transparent: true, side: T.DoubleSide, depthWrite: false, forceSinglePass: true,
  })
}

/** Local optical bloom for the convergence marker, with no full-screen render pass. */
export function opticalGlow(color: string) {
  return new T.ShaderMaterial({
    uniforms: { tint: { value: new T.Color(color) } },
    vertexShader: `
      varying vec2 local;
      void main() {
        local = uv * 2.0 - 1.0;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      varying vec2 local;
      uniform vec3 tint;
      void main() {
        float r = length(local);
        float ring = exp(-pow((r - 0.45) * 5.0, 2.0)) * (1.0 - smoothstep(0.73, 1.0, r));
        gl_FragColor = vec4(tint, ring * 0.24);
        #include <colorspace_fragment>
      }`,
    blending: T.AdditiveBlending, depthWrite: false, transparent: true,
  })
}
