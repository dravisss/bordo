// Ferramentas da maquete: ruído, materiais de argila e um montador que funde peças.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export const lerp = (a, b, t) => a + (b - a) * t;
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hash = (x, y, z) => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
export function noise(x, y = 0, z = 0) {
  const X = Math.floor(x),
    Y = Math.floor(y),
    Z = Math.floor(z);
  const f = (t) => t * t * (3 - 2 * t),
    u = f(x - X),
    v = f(y - Y),
    w = f(z - Z);
  const l = (k) =>
    lerp(lerp(hash(X, Y, Z + k), hash(X + 1, Y, Z + k), u), lerp(hash(X, Y + 1, Z + k), hash(X + 1, Y + 1, Z + k), u), v);
  return lerp(l(0), l(1), w) * 2 - 1;
}

const GLSL_NOISE = `
varying vec3 vP;
float kH(vec3 p){p=fract(p*.3183099+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float kN(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);
return mix(mix(mix(kH(i),kH(i+vec3(1,0,0)),f.x),mix(kH(i+vec3(0,1,0)),kH(i+vec3(1,1,0)),f.x),f.y),
mix(mix(kH(i+vec3(0,0,1)),kH(i+vec3(1,0,1)),f.x),mix(kH(i+vec3(0,1,1)),kH(i+vec3(1,1,1)),f.x),f.y),f.z);}
vec4 kD(vec3 x){vec3 i=floor(x),w=fract(x),u=w*w*(3.-2.*w),du=6.*w*(1.-w);
float a=kH(i),b=kH(i+vec3(1,0,0)),c=kH(i+vec3(0,1,0)),d=kH(i+vec3(1,1,0)),e=kH(i+vec3(0,0,1)),f=kH(i+vec3(1,0,1)),g=kH(i+vec3(0,1,1)),h=kH(i+vec3(1,1,1));
float k1=b-a,k2=c-a,k3=e-a,k4=a-b-c+d,k5=a-c-e+g,k6=a-b-e+f,k7=-a+b+c-d+e-f-g+h;
return vec4(du*vec3(k1+k4*u.y+k6*u.z+k7*u.y*u.z,k2+k5*u.z+k4*u.x+k7*u.z*u.x,k3+k6*u.x+k5*u.y+k7*u.x*u.y),a+k1*u.x+k2*u.y+k3*u.z+k4*u.x*u.y+k5*u.y*u.z+k6*u.z*u.x+k7*u.x*u.y*u.z);}`;

/** Pintura à mão: pinceladas que seguem a peça e pigmento que puxa ora para o quente, ora para o frio. */
const PINCEL = `
        float kw=kN(vP*.85+11.);
        vec3 kr=vec3(dot(vP,vec3(.8,.6,.1)),dot(vP,vec3(-.6,.8,.2)),vP.z);
        // de longe a pincelada some: nem calcula
        float kst=.5,kpf=1.-smoothstep(.3,1.1,length(fwidth(kr))*15.);
        if(kpf>0.)kst=mix(.5,kN(kr*vec3(2.4,15.,8.)+kw*2.5),kpf);
        diffuseColor.rgb*=1.+(kst-.5)*.42;
        diffuseColor.rgb*=mix(vec3(.92,.99,1.07),vec3(1.08,1.,.90),smoothstep(.22,.78,kw));`;
/** Sombra fria, luz quente, com a divisa quebrada pela pincelada; quinas gastas e frestas mais fundas. */
const LUZ_PINTADA = `{
        const vec3 kL=vec3(.2126,.7152,.0722);
        float kl=dot(reflectedLight.directDiffuse+reflectedLight.indirectDiffuse,kL)/max(dot(diffuseColor.rgb,kL),.02);
        float kt=smoothstep(.12,.9,kl+(kst-.5)*.34);
        outgoingLight*=mix(vec3(.80,.90,1.15),vec3(1.06,1.01,.92),kt);
        #ifndef FLAT_SHADED
        vec3 kn=normalize(vNormal),kx=dFdx(-vViewPosition),ky=dFdy(-vViewPosition);
        float kc=(dot(dFdx(kn),kx)+dot(dFdy(kn),ky))/(dot(kx,kx)+dot(ky,ky)+1e-7);
        outgoingLight=mix(outgoingLight,outgoingLight*1.32+vec3(.035,.026,.012),smoothstep(7.,24.,kc+(kst-.5)*16.)*.6);
        outgoingLight*=1.-.3*smoothstep(5.,22.,-kc);
        #endif
      }`;

/** Superfície feita à mão: relevo de dedo + pigmento irregular. A textura some de longe para não cintilar. */
export function handmade({ scale = [7, 7, 7], bump = 0.03, mottle = 0.14, rough = 0.9, boil = null, sway = null, pintura = 0, ...rest } = {}) {
  const m = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: rough,
    metalness: 0,
    envMapIntensity: 0.55,
    ...rest,
  });
  const s = scale.map((v) => v.toFixed(3)).join(',');
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uBoil = boil || { value: 0 };
    sh.uniforms.uSway = sway || { value: 0 };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vP;uniform float uSway;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vP=position;
        #ifdef USE_INSTANCING
          vP+=instanceMatrix[3].xyz;
          ${sway ? 'transformed.x+=position.y*position.y*1.6*sin(uSway+vP.x*.7+vP.z*.5);' : ''}
        #endif`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float uBoil;${GLSL_NOISE}`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 kp=vP*vec3(${s})+uBoil*3.1;
        float kfade=1.-smoothstep(.35,1.3,length(fwidth(kp)));
        float kbig=kN(vP*1.3+4.); vec4 k1=vec4(0.,0.,0.,.5),k2=k1; if(kfade>0.){k1=kD(kp);k2=kD(kp*2.3+9.);} float kfin=k1.w*.65+k2.w*.35; vec3 kgr=(k1.xyz*.65+k2.xyz*.35*2.3)*vec3(${s});
        diffuseColor.rgb*=1.+((kbig-.5)*1.1+(kfin-.5)*kfade)*${mottle.toFixed(3)}*2.;${pintura ? PINCEL : ''}`,
      )
      .replace('#include <opaque_fragment>', `${pintura ? LUZ_PINTADA : ''}\n#include <opaque_fragment>`)
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        { vec3 sx=dFdx(-vViewPosition), sy=dFdy(-vViewPosition);
          vec3 r1=cross(sy,normal), r2=cross(normal,sx); float det=dot(sx,r1);
          vec2 dh=vec2(dot(kgr,dFdx(vP)),dot(kgr,dFdy(vP)))*${bump.toFixed(4)}*kfade;
          normal=normalize(abs(det)*normal-sign(det)*(dh.x*r1+dh.y*r2)); }`,
      );
  };
  m.customProgramCacheKey = () => `hm${s}|${bump}|${mottle}|${!!sway}|${pintura}`;
  return m;
}

/** `pintura` liga o acabamento pintado. */
export const mats = (u, pintura = 0) => ({
  clay: handmade({ scale: [9, 9, 9], bump: 0.035, mottle: 0.09, rough: 0.82, pintura }),
  wood: handmade({ scale: [22, 3, 22], bump: 0.03, mottle: 0.2, rough: 0.78, pintura }),
  moss: handmade({ scale: [13, 13, 13], bump: 0.055, mottle: 0.24, rough: 1, pintura }),
  stone: handmade({ scale: [6, 6, 6], bump: 0.06, mottle: 0.17, rough: 0.95, pintura }),
  puppet: handmade({ scale: [8, 8, 8], bump: 0.028, mottle: 0.07, rough: 0.68, boil: u.boil, pintura }),
});

const col = new THREE.Color();
export function paint(geo, color, jitter = 0, seed = 1) {
  const n = geo.attributes.position.count,
    a = new Float32Array(n * 3);
  col.set(color);
  const r = rng(seed);
  const k = 1 + (r() - 0.5) * jitter;
  for (let i = 0; i < n; i++) {
    a[i * 3] = col.r * k;
    a[i * 3 + 1] = col.g * k;
    a[i * 3 + 2] = col.b * k;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return geo;
}
/** Amassa a peça levemente, como argila apertada na mão. */
export function knead(geo, amp = 0.03, freq = 2, seed = 0) {
  let g = geo.clone();
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  g = mergeVertices(g, 1e-4);
  g.computeVertexNormals();
  const p = g.attributes.position,
    nn = g.attributes.normal;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i),
      z = p.getZ(i);
    const d = noise(x * freq + seed, y * freq + seed * 1.7, z * freq) * amp;
    p.setXYZ(i, x + nn.getX(i) * d, y + nn.getY(i) * d, z + nn.getZ(i) * d);
  }
  g.computeVertexNormals();
  return g;
}
let Q = 2;
/** 2 = bonecos, 1 = vila de perto, 0 = vila de longe */ export const setDetail = (q) => (Q = q);
export const rbox = (w, h, d, r = 0.04) =>
  Q === 0 ? new THREE.BoxGeometry(w, h, d) : new RoundedBoxGeometry(w, h, d, Q, Math.min(r, w / 2.01, h / 2.01, d / 2.01));
export const ball = (r, d = 3) => new THREE.IcosahedronGeometry(r, Q === 2 ? d : Q === 1 ? Math.min(d, 3) : d > 2 ? 1 : 0);
export const cyl = (a, b, h, s = 14) => new THREE.CylinderGeometry(a, b, h, Q ? s : Math.min(s, 7));
export const torus = (r, t, a = Math.PI * 2) => new THREE.TorusGeometry(r, t, [4, 6, 8][Q], [12, 24, 30][Q], a);
export const tube = (pts, r, seg = 24, rad = 7) =>
  new THREE.TubeGeometry(
    new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))),
    Q ? seg : Math.ceil(seg / 4),
    r,
    Q ? rad : 4,
  );
export const xf = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s = 1) =>
  new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
    Array.isArray(s) ? new THREE.Vector3(...s) : new THREE.Vector3(s, s, s),
  );

/** Junta tudo que não se mexe em uma malha por material. */
export class Builder {
  constructor() {
    this.b = {};
    this.base = new THREE.Matrix4();
    this.n = 1;
  }
  at(m, fn) {
    const old = this.base;
    this.base = old.clone().multiply(m);
    fn(this);
    this.base = old;
  }
  add(mat, geo, color, m = null, jitter = 0.1) {
    let g = geo.index ? geo.toNonIndexed() : geo.clone();
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    paint(g, color, jitter, this.n++);
    if (m) g.applyMatrix4(m);
    g.applyMatrix4(this.base);
    (this.b[mat] ||= []).push(g);
    return this;
  }
  build(materials, group) {
    for (const [k, list] of Object.entries(this.b)) {
      const mesh = new THREE.Mesh(mergeGeometries(list), materials[k]);
      mesh.castShadow = mesh.receiveShadow = true;
      group.add(mesh);
      list.forEach((g) => g.dispose());
    }
  }
}
/** Obra: pilha de vigas em cruz, uma por tarefa aberta. */
export const vigas = (n) =>
  Array.from({ length: Math.min(n, 24) }, (_, i) => {
    const k = i >> 1,
      s = i % 2 ? 1 : -1;
    return xf(
      k % 2 ? 0 : s * 0.34,
      0.07 + k * 0.125,
      k % 2 ? s * 0.34 : 0,
      0,
      (k % 2 ? 0 : Math.PI / 2) + Math.sin(i * 7) * 0.05,
      0,
    );
  });
