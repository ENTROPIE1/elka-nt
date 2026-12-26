import { Color } from 'three';

// Общий снег: ложится на всё, что смотрит вверх. Один параметр на всю сцену.
export const snowUniforms = { uSnow: { value: 0 } };

export const NOISE = /* glsl */ `
float h31(vec3 p){ p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float n3(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z); }
// Единый вид снега для земли, камней, веток и ёлки
float snowGrain(vec3 p){ return .82 + .3 * n3(p * 1.7) * n3(p * 9.) + .1 * n3(p * .4); }
vec3 snowGlint(vec3 p, vec3 eye){
  vec2 sp = p.xz * 42.; float tw = h31(vec3(floor(sp), 7.));
  float glint = pow(.5 + .5 * sin(tw * 9e4 + dot(eye, vec3(31., 23., 37.))), 6.);
  return step(.985, tw) * glint * smoothstep(.32, .05, length(fract(sp) - .5)) * vec3(1.5, 1.8, 2.3) * smoothstep(18., 3., distance(eye, p)); }`;
export const SNOW_COLOR = 0xb9cdf0;
const snowRGB = new Color(SNOW_COLOR).toArray().map((v) => v.toFixed(4)).join(', ');

export function withSnow(material, { uniform = snowUniforms.uSnow, scale = 6, bias = 0, pattern = '', skirt = 0 } = {}) {
  material.onBeforeCompile = (s) => {
    s.uniforms.uSnow = uniform;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSnowN; varying vec3 vSnowP;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec4 snowP = vec4(transformed, 1.); vec3 snowN = normal;
        #ifdef USE_INSTANCING
          snowP = instanceMatrix * snowP; snowN = mat3(instanceMatrix) * snowN;
        #endif
        vSnowP = (modelMatrix * snowP).xyz; vSnowN = mat3(modelMatrix) * snowN;`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float uSnow; varying vec3 vSnowN; varying vec3 vSnowP;\n${NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        ${pattern}
        float snowSkirt = ${skirt.toFixed(2)} * smoothstep(.24, .0, vSnowP.y) * uSnow; // у земли снега больше
        float snowK = smoothstep(.2, .55, snowSkirt + normalize(vSnowN).y + (n3(vSnowP * ${scale.toFixed(2)}) - .5) * .7 + ${bias.toFixed(2)} - (1. - uSnow) * 1.6);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(${snowRGB}) * snowGrain(vSnowP), snowK);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, .9, snowK);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= 1. - snowK;')
      // под снегом рельеф камня не виден
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(mix(normal, nonPerturbedNormal, snowK));')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance = mix(totalEmissiveRadiance, snowGlint(vSnowP, cameraPosition), snowK);');
  };
  material.customProgramCacheKey = () => `snow-${scale}-${bias}-${pattern}-${skirt}`;
  return material;
}
