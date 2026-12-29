// O mapa de vilas do Atlas. `criaMotor` abre o palco (câmera, luz, laço de desenho) e `monta` troca o mundo
// que está nele. Cada vila é um objeto assado da vila detalhada; de longe entra a versão leve.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { handmade, paint, knead, xf, noise, lerp, smooth, clamp, rng, vigas, setDetail } from './kit.js';
import { Cena, Oclusao, CorFinal } from './acabamento.js';
import { HARN } from './porte.js';
import {
  HABITATS,
  roupa,
  VESTE_GLSL,
  solo,
  SOLO_GLSL,
  planta as fazPlanta,
  marco,
  indice,
} from './habitats.js';
import { monumento, tipoDe, semente } from './monumentos.js';

export const COR = {
  codex: '#4b86a8',
  claude: '#cf6a45',
  hermes: '#d8a02f',
  antigravity: '#8a75b8',
  pi: '#4f9c84',
};
const ATIVO = new Set(['executa', 'escreve', 'pensa']),
  PUFF = 5,
  PARADO = 14;
const clampK = (x) => Math.min(1, Math.max(0, x)),
  pl = (n, a, b) => `${n} ${n === 1 ? a : b}`;
const el = (t, c, x) => {
  const e = document.createElement(t);
  if (c) e.className = c;
  if (x != null) e.textContent = x;
  return e;
};

export async function criaMotor({ palco, rotulos, assets, livre, ao }) {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches,
    leve = await fetch(assets + 'leve.json').then((r) => r.json());
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  palco.append(renderer.domElement);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color();
  scene.fog = new THREE.Fog(0, 3000, 4600);
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
  const camera = new THREE.PerspectiveCamera(26, 1, 2, 4600),
    ctl = new OrbitControls(camera, renderer.domElement);
  Object.assign(ctl, {
    enableDamping: true,
    dampingFactor: 0.08,
    minDistance: 14,
    maxDistance: 2400,
    minPolarAngle: 0.1,
    maxPolarAngle: 1.35,
    zoomToCursor: true,
    screenSpacePanning: false,
  });
  ctl.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE };
  ctl.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_ROTATE };
  let dirty = true,
    luz = true;
  const uN = { value: 0 };
  const fixos = new Set(),
    fixa = (m) => (fixos.add(m), m),
    tv = new THREE.Vector3(),
    mt = new THREE.Matrix4(),
    tc = new THREE.Color();
  const table = new THREE.Mesh(
    new THREE.CircleGeometry(2200, 48),
    new THREE.MeshStandardMaterial({ roughness: 0.95, envMapIntensity: 0.3 }),
  );
  table.rotation.x = -Math.PI / 2;
  table.position.y = -8.3;
  table.receiveShadow = true;
  scene.add(table);
  const argila = handmade({ pintura: 1, scale: [6, 6, 6], bump: 0.04, mottle: 0.12, rough: 0.92 }),
    p0 = argila.onBeforeCompile;
  argila.onBeforeCompile = (s) => {
    p0(s);
    s.uniforms.uN = uN;
    Object.assign(s.uniforms, roupa);
    s.vertexShader = s.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute float aGlow;attribute float aParte;attribute float aVida;attribute float aHab;varying float vG;varying float vF;',
      )
      .replace('void main() {', `${VESTE_GLSL}\nvoid main() {`)
      .replace(
        '#include <color_vertex>',
        '#include <color_vertex>\nvColor.rgb=veste(color,aParte,aHab)*instanceColor;',
      )
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvG=aGlow*max(aVida,0.);vF=step(aVida,-.5);',
      );
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vG;varying float vF;uniform float uN;')
      .replace(
        '#include <roughnessmap_fragment>',
        'diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.56,.45,.27)*(.55+dot(diffuseColor.rgb,vec3(.7))),vF*.86);\n#include <roughnessmap_fragment>',
      )
      .replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\ntotalEmissiveRadiance+=vec3(1.,.55,.2)*vG*(.12+uN*2.6);',
      );
  };
  argila.customProgramCacheKey = () => 'assado';
  fixa(argila);
  const cache = {};
  function carrega(id, li) {
    return (cache[id + li] ||= (async () => {
      const L = leve[id].lods[li],
        b = await (await fetch(assets + L.file)).arrayBuffer(),
        n = L.v,
        g = new THREE.BufferGeometry(),
        c = new Uint8Array(b, n * 12, n * 4),
        C = new Float32Array(n * 3),
        G = new Float32Array(n),
        Q = new Float32Array(n),
        N0 = new Int8Array(b, n * 16, n * 4),
        N = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        for (let k = 0; k < 3; k++) {
          C[i * 3 + k] = (c[i * 4 + k] / 255) ** 2;
          N[i * 3 + k] = N0[i * 4 + k] / 127;
        }
        const p = c[i * 4 + 3];
        if (p === 3 || p === 5 || p === 7) Q[i] = (p - 1) / 2;
        else G[i] = p / 255;
      }
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(b, 0, n * 3), 3));
      g.setAttribute('normal', new THREE.BufferAttribute(N, 3));
      g.setAttribute('color', new THREE.BufferAttribute(C, 3));
      g.setAttribute('aGlow', new THREE.BufferAttribute(G, 1));
      g.setAttribute('aParte', new THREE.BufferAttribute(Q, 1));
      g.setIndex(new THREE.BufferAttribute(new Uint32Array(b, n * 20), 1));
      return g;
    })());
  }
  const matV = handmade({ pintura: 1, scale: [9, 9, 9], bump: 0.02, mottle: 0.2 }),
    matQ = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }),
    matM = handmade({ pintura: 1, scale: [6, 6, 6], bump: 0.02, mottle: 0.1 }),
    matP = handmade({
      pintura: 1,
      scale: [6, 6, 6],
      bump: 0.03,
      mottle: 0.08,
      rough: 0.9,
      emissive: '#c23f28',
      emissiveIntensity: 0.18,
    }),
    matF = handmade({
      pintura: 1,
      scale: [6, 6, 6],
      bump: 0.05,
      mottle: 0.05,
      rough: 1,
      emissive: '#6d675c',
      emissiveIntensity: 0.35,
    }),
    matO = handmade({ pintura: 1, scale: [5, 5, 5], bump: 0.04, mottle: 0.14, rough: 0.82 }),
    matS = new THREE.MeshStandardMaterial({ roughness: 0.6, emissive: '#7a4a08', emissiveIntensity: 0.8 }),
    matB = new THREE.MeshBasicMaterial({
      color: '#2a2015',
      transparent: true,
      opacity: 0.3,
      depthWrite: false,
    });
  [matV, matQ, matM, matP, matF, matO, matS, matB].forEach(fixa);
  const halo = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const x = c.getContext('2d'),
      g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,190,100,.6)');
    g.addColorStop(0.4, 'rgba(255,150,60,.16)');
    g.addColorStop(1, 'rgba(255,140,50,0)');
    x.fillStyle = g;
    x.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  })();
  // --- luz e pós
  const sun = new THREE.DirectionalLight('#fff', 3);
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  sun.shadow.radius = 3;
  scene.add(sun, sun.target);
  const rim = new THREE.DirectionalLight('#9fc3d8', 0.8);
  rim.position.set(14, 10, -16);
  const hemi = new THREE.HemisphereLight('#fff', '#998', 0.7);
  scene.add(rim, hemi);
  let sE = 0;
  const sT = new THREE.Vector3(1e4, 0, 0);
  function sombra() {
    const e = clamp(camera.position.distanceTo(ctl.target) * 0.62, 24, mundo.RAIO * 1.3),
      c = e > mundo.RAIO ? new THREE.Vector3() : ctl.target;
    if (sE && Math.abs(e / sE - 1) < 0.2 && sT.distanceTo(c) < e * 0.18) return;
    sE = e;
    sT.copy(c);
    sun.target.position.copy(c);
    sun.position.set(c.x - 150, c.y + 210, c.z + 130);
    Object.assign(sun.shadow.camera, { left: -e, right: e, top: e, bottom: -e, near: 60, far: 520 });
    sun.shadow.camera.updateProjectionMatrix();
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.03 + e * 0.0009;
    luz = true;
  }
  const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false }),
    comp = new EffectComposer(renderer, rt),
    bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0, 0.55, 0.9),
    pintada3d = new Cena(scene, camera, devicePixelRatio > 1.4 ? 2 : 4),
    oclusao = new Oclusao(pintada3d),
    cor = new CorFinal();
  comp.addPass(pintada3d);
  comp.addPass(oclusao);
  comp.addPass(bloom);
  comp.addPass(cor);
  const tilt = (h) =>
    new ShaderPass({
      uniforms: { tDiffuse: { value: null }, uPx: { value: new THREE.Vector2() }, uV: { value: h ? 0 : 1 } },
      vertexShader:
        'varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: `varying vec2 v;uniform sampler2D tDiffuse;uniform vec2 uPx;uniform float uV;void main(){float b=smoothstep(.3,.62,abs(v.y-.5))*.9;vec4 c=vec4(0);float w=0.;for(int i=-7;i<=7;i++){float f=float(i),g=exp(-f*f/22.);c+=texture2D(tDiffuse,v+uPx*f*b)*g;w+=g;}c/=w;if(uV>.5){vec2 d=v-.5;c.rgb*=1.-dot(d,d)*.38;c.rgb+=(fract(sin(dot(v,vec2(12.9,78.2)))*43758.5)-.5)*.012;}gl_FragColor=c;}`,
    });
  const tH = tilt(true),
    tV = tilt(false);
  comp.addPass(tH);
  comp.addPass(tV);
  let mundo = null,
    noite = 0,
    nv = 0,
    morto = false;
  const cA = new THREE.Color(),
    cB = new THREE.Color(),
    mix = (a, b) => cA.set(a).lerp(cB.set(b), nv);
  function clima() {
    uN.value = nv;
    scene.background.copy(mix('#ecd2a4', '#1b2a36'));
    scene.fog.color.copy(scene.background);
    table.material.color.copy(mix('#dcbd8b', '#2b3a40'));
    sun.color.copy(mix('#ffe6bf', '#8fb0dc'));
    sun.intensity = lerp(3.7, 0.9, nv);
    rim.color.copy(mix('#b4d2dc', '#6f8fc4'));
    rim.intensity = lerp(0.9, 0.6, nv);
    hemi.color.copy(mix('#fff6e4', '#5d7698'));
    hemi.groundColor.copy(mix('#a08f6d', '#2a3238'));
    hemi.intensity = lerp(0.75, 0.4, nv);
    scene.environmentIntensity = lerp(0.38, 0.12, nv);
    // o mapa inteiro pede mais luz que uma vila de perto: os nomes dos territórios ficam sobre ele
    const longe = smooth(120, 420, camera.position.distanceTo(ctl.target));
    cor.material.uniforms.uExp.value = lerp(lerp(0.92, 1.2, longe), 1.25, nv);
    oclusao.junta.uniforms.uForca.value = lerp(1, 0.55, longe);
    cor.material.uniforms.uNoite.value = nv;
    // de longe a sombra de contato abraça o relevo; de perto, a porta e a pedra
    oclusao.calc.uniforms.uRaio.value = clamp(camera.position.distanceTo(ctl.target) * 0.012, 0.6, 5);
    bloom.strength = nv * 0.35;
    bloom.enabled = nv > 0.02;
    mundo.halos.forEach((s) => (s.material.opacity = s.userData.v.on ? nv * s.userData.v.vida * 0.75 : 0));
  }
  // --- câmera
  let fly = null,
    planta = false;
  const W = () => palco.clientWidth || 1,
    H = () => palco.clientHeight || 1;
  function voa(t, p, ja) {
    if (ja || reduced) {
      ctl.target.copy(t);
      camera.position.copy(p);
      ctl.update();
      fly = null;
    } else fly = { k: 0, t0: ctl.target.clone(), p0: camera.position.clone(), t, p };
    dirty = true;
  }
  function enquadra(pts, dir, ja) {
    const [l, t, r, b] = livre(),
      c = new THREE.PerspectiveCamera(camera.fov, camera.aspect, 1, 5000),
      al = new THREE.Vector3(
        pts.reduce((a, p) => a + p.x, 0) / pts.length,
        2,
        pts.reduce((a, p) => a + p.z, 0) / pts.length,
      ),
      lx = (r - l) / W(),
      ly = (b - t) / H(),
      v = new THREE.Vector3();
    let d = 100;
    dir.normalize();
    for (let n = 0; n < 6; n++) {
      let a = 12,
        z = 2400,
        bx;
      for (let i = 0; i < 22; i++) {
        d = (a + z) / 2;
        c.position.copy(al).addScaledVector(dir, d);
        c.lookAt(al);
        c.updateMatrixWorld();
        bx = [9, -9, 9, -9];
        for (const p of pts) {
          v.copy(p).project(c);
          bx[0] = Math.min(bx[0], v.x);
          bx[1] = Math.max(bx[1], v.x);
          bx[2] = Math.min(bx[2], v.y);
          bx[3] = Math.max(bx[3], v.y);
        }
        if (bx[1] - bx[0] <= 2 * lx && bx[3] - bx[2] <= 2 * ly) z = d;
        else a = d;
      }
      const h = d * Math.tan((camera.fov * Math.PI) / 360);
      al.x += ((bx[0] + bx[1]) / 2) * h * camera.aspect;
      al.z -= (((bx[2] + bx[3]) / 2) * h) / Math.max(0.35, dir.y);
    }
    voa(al, al.clone().addScaledVector(dir, d), ja);
  }
  const olho = () => {
      if (planta) return new THREE.Vector3(0, 1, 0.03);
      // quanto mais alto o espaço, mais de cima se olha: o mapa preenche em vez de virar uma faixa
      const [l, t, r, b] = livre(),
        y = Math.min(0.96, Math.max(0.74, (1.3 * (b - t)) / Math.max(1, r - l)));
      return new THREE.Vector3(0, y, Math.sqrt(1 - y * y));
    },
    roda = (vs) =>
      vs.flatMap((v) =>
        Array.from(
          { length: 8 },
          (_, i) =>
            new THREE.Vector3(
              v.x + Math.sin(i * 0.785) * (v.r + 1.5),
              v.y + (i % 2 ? 3 : 0),
              v.z + Math.cos(i * 0.785) * (v.r + 1.5),
            ),
        ),
      );

  // --- o mundo: tudo que depende dos projetos
  async function constroi(mapa) {
    const raiz = new THREE.Group(),
      vilas = mapa.vilas.map((v) => ({
        ...v,
        slug: v.id,
        name: v.nome,
        open: v.abertas,
        done: v.concluidas,
        last: v.ultima,
        harness: v.agentes,
        recent: v.recentes,
        size: v.tamanho,
      })),
      regioes = mapa.territorios.map((g) => ({ ...g, open: g.abertas, habitat: g.tema }));
    let sel = null,
      sobre = null,
      alvo = null,
      dest = { on: null, peso: {}, todos: false };
    const uAlvo = { value: 0 };
    vilas.forEach((v) => {
      const a = semente(v.slug),
        k = v.porte >= 3 ? clampK((Math.log(v.size) - Math.log(19)) / (Math.log(130) - Math.log(19))) : 0.5;
      v.sx = v.esc * (v.porte >= 3 ? 0.9 + 0.1 * k : 1);
      v.sy = v.esc * (v.porte >= 3 ? 0.8 + 0.3 * k + (a - 0.5) * 0.22 : v.porte ? 0.88 + a * 0.26 : 1);
    }); // silhueta: mais história, vila mais alta e mais larga
    const em = (v, p) => [v.x + p[0] * v.sx, v.y + p[1] * v.sy, v.z + p[2] * v.sx],
      porSlug = Object.fromEntries(vilas.map((v) => [v.slug, v])),
      porReg = Object.fromEntries(regioes.map((g) => [g.id, g])),
      parado = (v) => !v.semParada && v.open > 0 && (v.mexido == null || v.mexido >= PARADO),
      tem = (v, e) => !!v.est?.some((q) => q.e === e);
    const RAIO = Math.max(...vilas.map((v) => Math.hypot(v.x / 1.22, v.z) + v.r)) + 5,
      STEP = 1.15;
    const borda = (t) => {
      const e = 1 / Math.hypot(Math.sin(t) / (RAIO * 1.22), Math.cos(t) / RAIO);
      return e * (1 + 0.012 * Math.sin(3 * t + 1) + 0.01 * Math.sin(7 * t));
    };
    function base(x, z) {
      const h = (noise(x * 0.016, 1, z * 0.016) * 0.75 + noise(x * 0.045, 5, z * 0.045) * 0.25 + 0.62) * 3.4,
        k = h / STEP,
        f = k - Math.floor(k);
      return lerp(h, (Math.floor(k) + smooth(0.55, 1, f)) * STEP, 0.85);
    }
    // cada região é um planalto e cada vila sobe mais um pouco: os degraus vêm da medida de relevo escolhida
    regioes.forEach((g, i) => {
      g.alto *= STEP * 1.5;
      g.vs = vilas.filter((v) => v.regiao === g.id);
      g.vs.forEach((v) => (v.reg = g));
    });
    function planalto(x, z) {
      let h = 0,
        q = null;
      for (const g of regioes) {
        if (!g.alto) continue;
        let d = 99;
        for (const v of g.vs) {
          const dx = x - v.x,
            dz = z - v.z,
            l = v.r + 4;
          if (dx > l || dx < -l || dz > l || dz < -l) continue;
          d = Math.min(d, Math.hypot(dx, dz) - v.r);
        }
        const k = 1 - smooth(1.7, 3.3, d);
        if (k * g.alto > h) {
          h = k * g.alto;
          q = [g, k];
        }
      }
      planalto.q = q;
      return h;
    }
    vilas.forEach((v) => {
      v.g = Math.round(base(v.x, v.z) / STEP) * STEP + v.reg.alto + v.alto * STEP * 1.8;
      v.y = v.g + [0.05, 0.75, 0.95, 1.2, 1.2][v.porte] - 0.0;
    });
    const texel = (x, z) => {
      const i = Math.floor((x / LADO + 0.5) * NT),
        j = Math.floor((z / LADO + 0.5) * NT);
      return i < 0 || j < 0 || i >= NT || j >= NT ? -1 : j * NT + i;
    };
    function relevo(x, z) {
      const o = texel(x, z);
      if (o < 0 || dono[o] < 0) return 0;
      const h = regioes[dono[o]].h,
        k = smooth(0.4, 3.5, folga[o]);
      if (h.agua) return -1.1 * smooth(0.42, 0.62, divisas[o * 4 + 3] / 255);
      if (!h.rel || !k) return 0;
      if (h.rel === 'aspero') return k * (1.9 * (1 - Math.abs(noise(x * 0.16, 41, z * 0.16)) * 2.2));
      if (h.rel === 'duna')
        return k * 1.5 * (0.5 + 0.5 * Math.sin(x * 0.5 + z * 0.9 + noise(x * 0.1, 43, z * 0.1) * 3));
      if (h.rel === 'degrau') return k * Math.round((noise(x * 0.11, 45, z * 0.11) + 0.4) * 2.6) * 0.85;
      return k * Math.round((noise(x * 0.09, 47, z * 0.09) + 0.5) * 5) * 0.32;
    }
    function chao(x, z) {
      let w = 0,
        s = 0,
        m = 0;
      for (const v of vilas) {
        const r = v.r,
          dx = x - v.x,
          dz = z - v.z;
        if (Math.abs(dx) > r + 4 || Math.abs(dz) > r + 4) continue;
        const k = 1 - smooth(r + 0.1, r + 4, Math.hypot(dx, dz));
        if (k > 0) {
          // no terreno da própria vila a altura é a dela, mesmo com vizinha mais alta ao lado
          const p = (k * k) / ((1 - k) * (1 - k) + 0.002);
          w += p;
          s += p * v.g;
          m = Math.max(m, k);
        }
      }
      const b = base(x, z) + planalto(x, z) + relevo(x, z);
      return w ? lerp(b, s / w, m) : b;
    }
    // --- territórios: cada ponto do chão pertence à vila mais próxima; a divisa fica no meio do caminho
    const LADO = RAIO * 2.6,
      NT = 720,
      divisas = new Uint8Array(NT * NT * 4),
      marca = new Uint8Array(NT * NT * 4),
      folga = new Float32Array(NT * NT),
      dono = new Int16Array(NT * NT).fill(-1);
    regioes.forEach((g) => {
      g.h = HABITATS[g.habitat] || HABITATS.charneca;
      g.ih = indice(g.habitat);
      g.cor = g.h.cor || g.h.a;
      g.marcos = [];
    });
    {
      const ri = new Map(regioes.map((g, i) => [g.id, i])),
        N = vilas.length,
        X = Float32Array.from(vilas, (v) => v.x),
        Z = Float32Array.from(vilas, (v) => v.z),
        T = (X.t = vilas.map((v) => semente(v.slug + 'lote'))),
        Q = Float32Array.from(vilas, (v) => v.r),
        G = Int16Array.from(vilas, (v) => ri.get(v.regiao)),
        dr = new Float32Array(regioes.length);
      for (let j = 0, o = 0; j < NT; j++)
        for (let i = 0; i < NT; i++, o++) {
          const x0 = ((i + 0.5) / NT - 0.5) * LADO,
            z0 = ((j + 0.5) / NT - 0.5) * LADO;
          if (Math.hypot(x0 / 1.22, z0) > RAIO + 6) {
            dono[o] = -1;
            continue;
          }
          const x = x0 + noise(x0 * 0.09, 3, z0 * 0.09) * 2.2,
            z = z0 + noise(x0 * 0.09, 8, z0 * 0.09) * 2.2;
          let a = 1e9,
            b = 1e9,
            qual = 0,
            seg = 0;
          dr.fill(1e9);
          for (let k = 0; k < N; k++) {
            const dx = x - X[k],
              dz = z - Z[k],
              d = Math.sqrt(dx * dx + dz * dz) - Q[k];
            if (d < a) {
              b = a;
              a = d;
              seg = qual;
              qual = k;
            } else if (d < b) {
              b = d;
              seg = k;
            }
            if (d < dr[G[k]]) dr[G[k]] = d;
          }
          let g = 0,
            d1 = 1e9,
            d2 = 1e9;
          for (let k = 0; k < dr.length; k++)
            if (dr[k] < d1) {
              d2 = d1;
              d1 = dr[k];
              g = k;
            } else if (dr[k] < d2) d2 = dr[k];
          dono[o] = g;
          folga[o] = Math.min(a, (d2 - d1) / 2);
          marca[o * 4] = regioes[g].ih;
          marca[o * 4 + 2] = g + 1;
          marca[o * 4 + 1] = X.t[qual] * 255;
          const ag = regioes[g].h.agua;
          if (ag) {
            const f = noise(x0 * 0.055, 31, z0 * 0.055) + noise(x0 * 0.17, 33, z0 * 0.17) * 0.35;
            divisas[o * 4 + 3] =
              255 *
              clamp(
                Math.min(
                  0.5 + (f + ag - 0.5) * 1.3,
                  0.5 + (a - (regioes[g].h.perto ? 0.8 : 1.4)) * 0.28,
                  0.5 + ((d2 - d1) / 2 - 1.6) * 0.3,
                ),
              );
          }
          divisas[o * 4] = Math.min(255, ((d2 - d1) / 2) * 25.5);
          const ax = x - X[qual],
            az = z - Z[qual],
            bx = x - X[seg],
            bz = z - Z[seg],
            al = Math.hypot(ax, az) || 1,
            bl = Math.hypot(bx, bz) || 1;
          divisas[o * 4 + 1] = Math.min(
            255,
            ((b - a) / Math.max(0.25, Math.hypot(ax / al - bx / bl, az / al - bz / bl))) * 42.5,
          );
          divisas[o * 4 + 2] = X.t[qual] * 255;
        }
    }
    const tex = (d, f) => {
        const t = new THREE.DataTexture(d, NT, NT);
        t.magFilter = t.minFilter = f;
        t.needsUpdate = true;
        return t;
      },
      divisasT = tex(divisas, THREE.LinearFilter),
      marcaT = tex(marca, THREE.NearestFilter);
    setDetail(1);
    const pista = Object.assign(document.createElement('canvas'), { width: 2048, height: 2048 }),
      pistaT = new THREE.CanvasTexture(pista);
    pistaT.flipY = false;
    pistaT.anisotropy = 8;
    {
      const RN = 118,
        TN = 300,
        pos = [],
        col = [],
        idx = [],
        c = new THREE.Color(),
        C = (h) => new THREE.Color(h),
        A = C('#c2ab70'),
        B = C('#97a45c'),
        D = C('#7f9650'),
        E = C('#b58a58');
      for (let i = 0; i <= RN; i++)
        for (let j = 0; j <= TN; j++) {
          const t = (j / TN) * Math.PI * 2,
            r = borda(t) * Math.pow(i / RN, 0.72),
            x = Math.sin(t) * r,
            z = Math.cos(t) * r,
            y = chao(x, z);
          pos.push(x, y, z);
          const n = noise(x * 0.05, 2, z * 0.05),
            n2 = noise(x * 0.3, 6, z * 0.3);
          c.copy(A)
            .lerp(B, smooth(-0.35, 0.35, n + n2 * 0.25))
            .lerp(D, smooth(0.15, 0.6, noise(x * 0.09, 12, z * 0.09)) * 0.7);
          const sl = Math.hypot(chao(x + 0.4, z) - y, chao(x, z + 0.4) - y) / 0.4;
          c.lerp(E, smooth(0.35, 0.9, sl) * 0.7);
          col.push(c.r, c.g, c.b);
          if (i < RN && j < TN) {
            const a = i * (TN + 1) + j,
              b = a + TN + 1;
            idx.push(a, b, a + 1, b, b + 1, a + 1);
          }
        }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      const m = handmade({ pintura: 1, scale: [2.2, 2.2, 2.2], bump: 0.1, mottle: 0.2, rough: 1 }),
        prev = m.onBeforeCompile;
      m.onBeforeCompile = (s) => {
        prev(s);
        s.uniforms.uPista = { value: pistaT };
        s.uniforms.uAlvo = uAlvo;
        s.uniforms.uDiv = { value: divisasT };
        s.uniforms.uDono = { value: marcaT };
        Object.assign(s.uniforms, solo);
        s.fragmentShader = s.fragmentShader
          .replace(
            '#include <common>',
            '#include <common>\nuniform sampler2D uPista,uDiv; uniform float uAlvo;',
          )
          .replace('void main() {', `${SOLO_GLSL}\nvoid main() {`)
          .replace(
            '#include <roughnessmap_fragment>',
            `{ float q=vP.y/${(STEP / 2).toFixed(3)}+.5, w=fwidth(q); float l=1.-smoothstep(.7,2.,abs(fract(q)-.5)/max(w,1e-4)); l*=smoothstep(.004,.03,w)*(1.-smoothstep(.35,.8,w)); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.33,.22,.12),l*.8); vec2 u=vP.xz/${LADO.toFixed(2)}+.5; vec4 dq=texture2D(uDiv,u); vec2 dv=dq.rg*vec2(10.,6.); float lu=dot(diffuseColor.rgb,vec3(.3,.55,.15)), px=length(fwidth(vP.xz));
 diffuseColor.rgb=solo(u,px,dq.a)*mix(1.,clamp(lu/.33,.6,1.35),.55*(1.-gAgua)); diffuseColor.rgb*=mix(.72,1.,smoothstep(.3,2.4,dv.r)); diffuseColor.rgb*=.92+.16*dq.b; diffuseColor.rgb*=mix(.62,1.22,smoothstep(1.,17.,vP.y));
 float lp=1.-smoothstep(.2,.42+px*.6,dv.g); lp*=(1.-smoothstep(.45,1.1,px))*smoothstep(.5,1.,dv.r); diffuseColor.rgb*=1.-lp*.5;
 float lr=1.-smoothstep(.2+px*.35,.34+px*1.1,dv.r); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.09,.05,.025),lr*.88);
 vec2 e=texture2D(uPista,u).rg; diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.76,.56,.3),smoothstep(.25,.7,e.r)*.9); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.72,.16,.05),smoothstep(.25,.7,e.g)); if(uAlvo>.5){ float k=1.-step(.5,abs(floor(texture2D(uDono,u).b*255.+.5)-uAlvo)); diffuseColor.rgb=mix(diffuseColor.rgb*.42,diffuseColor.rgb*1.18+.03,k); } }\n#include <roughnessmap_fragment>\nroughnessFactor=mix(roughnessFactor,.22,gAgua);`,
          )
          .replace(
            '#include <emissivemap_fragment>',
            '#include <emissivemap_fragment>\ntotalEmissiveRadiance+=vec3(1.,.2,.02)*gLava*1.3;',
          );
      };
      m.customProgramCacheKey = () => 'chao';
      const o = new THREE.Mesh(g, m);
      o.receiveShadow = o.castShadow = true;
      raiz.add(o);
      const F = -5,
        S = [
          ['#7d8a4b', 0.25],
          ['#5b4030', 0.7],
          ['#a8623f', 1.0],
          ['#c98f55', 0.8],
          ['#8d5139', 0.9],
          ['#d3b27c', 1.3],
          ['#6d6258', 99],
        ],
        sp = [],
        sc = [],
        si = [],
        SN = 14;
      for (let i = 0; i <= SN; i++)
        for (let j = 0; j <= TN; j++) {
          const t = (j / TN) * Math.PI * 2,
            r = borda(t),
            x = Math.sin(t) * r,
            z = Math.cos(t) * r,
            y0 = chao(x, z),
            y = lerp(y0, F, i / SN);
          let d = y0 - y + noise(x * 0.2, 2, z * 0.2) * 0.3 * (i ? 1 : 0),
            k = 0;
          while (d > S[k][1]) d -= S[k++][1];
          sp.push(x, y, z);
          c.set(S[k][0]);
          sc.push(c.r, c.g, c.b);
          if (i < SN && j < TN) {
            const a = i * (TN + 1) + j,
              b = a + TN + 1;
            si.push(a, b, a + 1, b, b + 1, a + 1);
          }
        }
      const sg = new THREE.BufferGeometry();
      sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
      sg.setAttribute('color', new THREE.Float32BufferAttribute(sc, 3));
      sg.setIndex(si);
      sg.computeVertexNormals();
      const so = new THREE.Mesh(
        sg,
        handmade({ pintura: 1, scale: [1.5, 1.5, 1.5], bump: 0.1, mottle: 0.17, rough: 0.95 }),
      );
      so.castShadow = so.receiveShadow = true;
      raiz.add(so);
      const sh = new THREE.Shape();
      for (let j = 0; j <= 160; j++) {
        const t = (j / 160) * Math.PI * 2,
          r = borda(t) + 3;
        sh[j ? 'lineTo' : 'moveTo'](Math.sin(t) * r, Math.cos(t) * r);
      }
      const w = new THREE.ExtrudeGeometry(sh, {
        depth: 2.6,
        bevelEnabled: true,
        bevelSize: 0.6,
        bevelThickness: 0.6,
        bevelSegments: 2,
      });
      w.rotateX(Math.PI / 2);
      w.translate(0, F, 0);
      w.deleteAttribute('uv');
      const wo = new THREE.Mesh(
        paint(w, '#6b4630'),
        handmade({ pintura: 1, scale: [3, 0.6, 3], bump: 0.05, mottle: 0.2, rough: 0.8 }),
      );
      wo.castShadow = wo.receiveShadow = true;
      raiz.add(wo);
    }
    {
      const l = [],
        S = Math.round((NT / LADO) * 2.4);
      for (let j = 1; j < NT - 1; j += S)
        for (let i = 1; i < NT - 1; i += S) {
          let m = null;
          for (let b = 0; b < S; b++)
            for (let a = 0; a < S; a++) {
              const o = (j + b) * NT + i + a;
              if (dono[o] >= 0 && (!m || divisas[o * 4] < m[0])) m = [divisas[o * 4], i + a, j + b];
            }
          if (!m || m[0] > 5) continue;
          const x = ((m[1] + 0.5) / NT - 0.5) * LADO,
            z = ((m[2] + 0.5) / NT - 0.5) * LADO;
          if (Math.hypot(x, z) < borda(Math.atan2(x, z)) - 1) l.push([x, z]);
        }
      const g = knead(new THREE.OctahedronGeometry(0.38, 0), 0.08, 3, 2),
        m = new THREE.InstancedMesh(
          paint(g, '#efe5cf'),
          handmade({ pintura: 1, scale: [5, 5, 5], bump: 0.05, mottle: 0.2, rough: 1 }),
          Math.max(1, l.length),
        );
      l.forEach(([x, z], i) =>
        m.setMatrixAt(i, xf(x, chao(x, z) + 0.12, z, 0, i * 1.7, 0, [1, 1.25 + (i % 3) * 0.2, 0.9])),
      );
      m.count = l.length;
      m.castShadow = m.receiveShadow = true;
      m.frustumCulled = false;
      raiz.add(m);
    }
    const vias = mapa.estradas.filter((e) => e.via.length > 1),
      naVia = new Set(
        vias.flatMap((e) => e.via.map(([x, z]) => `${Math.round(x / 1.5)},${Math.round(z / 1.5)}`)),
      );
    for (const e of vias)
      for (let n = 0; n < 5; n++)
        e.via = e.via.map((c, i, p) =>
          i && i < p.length - 1
            ? [(p[i - 1][0] + 2 * c[0] + p[i + 1][0]) / 4, (p[i - 1][1] + 2 * c[1] + p[i + 1][1]) / 4]
            : c,
        );
    function acende(v) {
      const N = pista.width,
        c = pista.getContext('2d'),
        k = N / LADO,
        risca = (e, larg, cor) => {
          c.strokeStyle = cor;
          c.lineWidth = larg * k;
          c.beginPath();
          e.via.forEach(([x, z], i) => c[i ? 'lineTo' : 'moveTo']((x + LADO / 2) * k, (z + LADO / 2) * k));
          c.stroke();
        };
      c.globalCompositeOperation = 'source-over';
      c.fillStyle = '#000';
      c.fillRect(0, 0, N, N);
      c.lineCap = c.lineJoin = 'round';
      c.globalCompositeOperation = 'lighter';
      c.filter = 'blur(1.5px)';
      for (const e of vias) risca(e, 0.7 + e.peso * 0.2, '#f00');
      if (v) for (const e of vias) if (e.a === v.slug || e.b === v.slug) risca(e, 0.8 + e.peso * 0.2, '#0f0');
      c.filter = 'none';
      pistaT.needsUpdate = true;
      dirty = true;
    }
    acende(null);
    const lotes = {}; // `${id}.${lod}` → malha instanciada
    async function lote(id, li, cap) {
      const k = `${id}.${li}`;
      if (lotes[k]) return lotes[k];
      const base = await carrega(id, li),
        g = new THREE.BufferGeometry();
      for (const a in base.attributes) g.setAttribute(a, base.attributes[a]);
      g.setIndex(base.index);
      if (lotes[k]) return lotes[k];
      g.setAttribute('aVida', new THREE.InstancedBufferAttribute(new Float32Array(cap), 1));
      g.setAttribute('aHab', new THREE.InstancedBufferAttribute(new Float32Array(cap), 1));
      const m = new THREE.InstancedMesh(g, argila, cap);
      m.count = 0;
      m.castShadow = !id.startsWith('m-');
      m.receiveShadow = true;
      m.frustumCulled = false;
      m.setColorAt(0, new THREE.Color('#fff'));
      raiz.add(m);
      return (lotes[k] = m);
    }
    const lider = (v) => Object.keys(v.harness)[0] || '-',
      idDe = (v) =>
        v.porte === 1 || v.porte === 2
          ? `${v.porte}-${leve[`${v.porte}-${lider(v)}`] ? lider(v) : '-'}`
          : String(v.porte);
    vilas.forEach((v, i) => {
      v.i = i;
      v.id = idDe(v);
      v.meta = leve[v.id];
      v.on = true;
      const d = v.last ?? 9999;
      v.vida = d < 1 ? 1 : d < 7 ? 0.55 : 0;
      v.tom = new THREE.Color('#ffffff').lerp(
        new THREE.Color('#e4dbcb'),
        (v.mexido ?? 999) < 30 || !v.porte ? 0 : 1,
      );
    });
    const cap = {};
    vilas.forEach((v) => (cap[v.id] = (cap[v.id] || 0) + 1));
    await Promise.all(Object.keys(cap).map((id) => lote(id, 1, cap[id])));
    let perto = new Set();
    function arruma() {
      // distribui as vilas entre os objetos de longe e de perto
      for (const [k, m] of Object.entries(lotes)) if (!k.startsWith('m-')) m.count = 0;
      for (const v of vilas) {
        if (v.some) continue;
        const m = (perto.has(v) && lotes[`${v.id}.0`]) || lotes[`${v.id}.1`],
          n = m.count++;
        m.setMatrixAt(n, mt.makeScale(v.sx, v.sy, v.sx).setPosition(v.x, v.y, v.z));
        m.setColorAt(n, v.tom);
        m.geometry.attributes.aHab.setX(n, v.reg.ih);
        m.geometry.attributes.aHab.needsUpdate = true;
        m.geometry.attributes.aVida.setX(n, v.on ? v.vida : -1);
        m.instanceMatrix.needsUpdate =
          m.instanceColor.needsUpdate =
          m.geometry.attributes.aVida.needsUpdate =
            true;
      }
      luz = dirty = true;
    }
    let pedindo = 0,
      chave = '';
    const fr = new THREE.Frustum(),
      esf = new THREE.Sphere();
    function recorta(D) {
      // de perto, vila fora do quadro não é desenhada (a folga guarda as sombras que entram na cena)
      camera.updateMatrixWorld();
      fr.setFromProjectionMatrix(mt.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      let k = '';
      for (const v of vilas) {
        v.some = D < 95 && !fr.intersectsSphere(esf.set(tv.set(v.x, v.y + 2, v.z), v.r + 9));
        k += v.some ? 0 : 1;
      }
      if (k !== chave) {
        chave = k;
        return true;
      }
    }
    function niveis() {
      // detalhe médio só para as mais próximas, dentro de um orçamento de triângulos
      let gasto = 0;
      const c = ctl.target,
        D = camera.position.distanceTo(c),
        l =
          D > 95
            ? []
            : vilas
                .map((v) => [v, Math.max(0, Math.hypot(v.x - c.x, v.z - c.z) - v.r) + (v === sel ? -99 : 0)])
                .filter(([v, d]) => d < D * 0.42)
                .sort((a, b) => a[1] - b[1])
                .slice(0, 4)
                .map((x) => x[0])
                .filter((v) => (gasto += v.meta.lods[0].tris) <= 112000);
      const mudou = recorta(D);
      if (l.length === perto.size && l.every((v) => perto.has(v))) {
        if (mudou) arruma();
        return;
      }
      perto = new Set(l);
      const meu = ++pedindo;
      arruma();
      Promise.all(l.map((v) => lote(v.id, 0, Math.min(4, cap[v.id])))).then(() => {
        if (meu === pedindo) arruma();
      });
    }

    // --- natureza: cada território tem as suas plantas e, nas maiores clareiras, um marco natural
    {
      const matN = handmade({ pintura: 1, scale: [4, 4, 4], bump: 0.05, mottle: 0.2, rough: 1 }),
        matL = new THREE.MeshStandardMaterial({
          color: '#ff5a1c',
          emissive: '#ff4a10',
          emissiveIntensity: 1.5,
          roughness: 0.6,
        }),
        r = rng(12),
        P = {},
        G = {},
        grandes = [],
        livre = (x, z, m) =>
          !naVia.has(`${Math.round(x / 1.5)},${Math.round(z / 1.5)}`) &&
          Math.hypot(x, z) < borda(Math.atan2(x, z)) - m;
      const cand = regioes.map(() => []);
      for (let j = 3; j < NT; j += 4)
        for (let i = 3; i < NT; i += 4) {
          const o = j * NT + i;
          if (dono[o] < 0 || folga[o] < 2.1 || !regioes[dono[o]].h.m) continue;
          const x = ((i + 0.5) / NT - 0.5) * LADO,
            z = ((j + 0.5) / NT - 0.5) * LADO,
            s = Math.min(folga[o], 6.5);
          if (livre(x, z, s)) cand[dono[o]].push([s, x, z]);
        }
      cand.forEach((l, k) => {
        const g = regioes[k],
          max = 2 + Math.min(3, Math.floor(g.vs.length / 7));
        let n = 0;
        for (const [s, x, z] of l.sort((a, b) => b[0] - a[0])) {
          if (n >= max) break;
          if (grandes.some((q) => Math.hypot(q[1] - x, q[2] - z) < q[0] + s + 3)) continue;
          let via = 0;
          for (let a = 0; a < 6.28; a += 0.5)
            if (!livre(x + Math.sin(a) * s * 0.7, z + Math.cos(a) * s * 0.7, 0)) via++;
          if (via > 1) continue;
          grandes.push([s, x, z]);
          g.marcos.push({ x, z, y: chao(x, z), r: s });
          const mk = [].concat(g.h.m)[n++ % [].concat(g.h.m).length],
            e = s * 0.88,
            m = xf(
              x,
              Math.min(
                chao(x, z),
                chao(x + e * 0.7, z),
                chao(x - e * 0.7, z),
                chao(x, z + e * 0.7),
                chao(x, z - e * 0.7),
              ) - 0.1,
              z,
              0,
              r() * 0.8 - 0.4,
              0,
              e,
            );
          (G[mk + (g.h.mc || '')] ||= [mk, g.h.mc, []])[2].push(m);
          if (mk === 'vulcao') (G.lava ||= ['lava', null, []])[2].push(m);
        }
      });
      let n = 0;
      for (let t = 0; t < 26000 && n < 600; t++) {
        const a = r() * 6.283,
          d = borda(a) * Math.sqrt(r()) * 0.98,
          x = Math.sin(a) * d,
          z = Math.cos(a) * d,
          o = texel(x, z),
          u = r();
        if (o < 0 || dono[o] < 0 || folga[o] < 0.55 || !livre(x, z, 0.6)) continue;
        const h = regioes[dono[o]].h,
          mar = h.agua && divisas[o * 4 + 3] / 255,
          vs = (mar > 0.62 && h.va) || h.v;
        if (
          u > h.d * 0.3 ||
          (mar > 0.4 && vs === h.v) ||
          grandes.some((q) => Math.hypot(q[1] - x, q[2] - z) < q[0] * 0.95)
        )
          continue;
        let k = r() * vs.reduce((s, q) => s + q[1], 0),
          q = vs[0];
        for (q of vs) if ((k -= q[1]) < 0) break;
        (P[q[0]] ||= []).push([
          xf(x, chao(x, z) - 0.05, z, 0, r() * 6, 0, q[2] * (0.75 + r() * 0.6)),
          q[3][(r() * q[3].length) | 0],
        ]);
        n++;
      }
      const planta1 = (g, mat, l) => {
        const m = new THREE.InstancedMesh(g, mat, l.length);
        l.forEach(([x, c], i) => {
          m.setMatrixAt(i, x);
          m.setColorAt(i, tc.set(c || '#ffffff'));
        });
        m.castShadow = m.receiveShadow = true;
        m.frustumCulled = false;
        raiz.add(m);
      };
      for (const [k, l] of Object.entries(P)) planta1(fazPlanta(k), matN, l);
      for (const [k, c, l] of Object.values(G))
        planta1(
          marco(k),
          k === 'lava' ? matL : matN,
          l.map((m) => [m, c]),
        );
    }
    let estados = null,
      grupo = null,
      parados = [],
      bichos = [],
      vivas = [],
      halos = [],
      fumo,
      mastro,
      pano,
      sinal,
      sombraM;
    await Promise.all(Object.keys(COR).flatMap((h) => [0, 1].map((li) => lote('m-' + h, li, 120))));
    for (const [k, m] of Object.entries(lotes))
      if (k.startsWith('m-')) m.geometry.attributes.aVida.array.fill(0);
    // monumentos: mudam só quando a estrutura muda
    {
      const l = vilas
        .filter((v) => v.porte >= 3 && v.meta.marco)
        .map((v) => {
          const [x, y, z] = em(v, v.meta.marco),
            s = 1.75 * v.sx,
            g = monumento(tipoDe(v), v.slug);
          g.applyMatrix4(xf(x, y, z, 0, 0.25, 0, s));
          return g;
        });
      if (l.length) {
        const m = new THREE.Mesh(mergeGeometries(l), matO);
        m.castShadow = m.receiveShadow = true;
        raiz.add(m);
      }
    }
    function povo(g, m, n) {
      const o = new THREE.InstancedMesh(g, m, Math.max(1, n));
      o.count = n;
      o.frustumCulled = false;
      grupo.add(o);
      return o;
    }
    function dinamico() {
      if (grupo) {
        raiz.remove(grupo);
        grupo.traverse((o) => {
          if (o.isInstancedMesh) {
            o.geometry.dispose();
            o.dispose();
          } else if (o.isSprite) o.material.dispose();
        });
      }
      grupo = new THREE.Group();
      raiz.add(grupo);
      for (const v of vilas) {
        v.est = estados
          ? estados[v.slug] || []
          : Object.entries(v.recent)
              .filter(([, d]) => d < 1)
              .map(([h]) => ({ h, e: 'descansa', t: 0, n: 1 }));
        v.ativo = v.est.some((q) => ATIVO.has(q.e));
        const d = v.last ?? 9999;
        v.vida = v.ativo ? 1 : d < 1 || v.est.length ? 0.65 : d < 7 ? 0.35 : 0;
      }
      // obra: uma viga por tarefa aberta
      const ms = vilas
          .filter((v) => v.open)
          .flatMap((v) =>
            vigas(v.open).map((m) =>
              mt
                .clone()
                .makeTranslation(...em(v, v.meta.obra))
                .multiply(xf(0, 0, 0, 0, 0.35, 0, 1.15))
                .multiply(m),
            ),
          ),
        ob = povo(paint(new THREE.BoxGeometry(1, 0.12, 0.13), '#c79b66'), matV, ms.length);
      ms.forEach((x, i) => ob.setMatrixAt(i, x));
      ob.castShadow = true;
      // quadros: as barras são dados do projeto, cada quadro com a sua série (a maior barra enche o quadro)
      {
        const SER = {
            projeto: 'visao',
            sessoes: 'sessoes',
            entregas: 'entregas',
            arquivos: 'arquivos',
            ambiente: 'ambiente',
            memoria: 'memoria',
          },
          TOM = {
            projeto: '#4b86a8',
            sessoes: '#cf6a45',
            entregas: '#c98d2b',
            arquivos: '#3f8069',
            ambiente: '#8a75b8',
            memoria: '#5a7f4a',
          },
          l = [];
        for (const v of vilas)
          for (const q of v.meta.quadros || []) {
            let s = v.quadros[SER[q.id]] || [],
              cor = s.map(() => TOM[q.id]);
            if (q.id === 'projeto' && !s.some(Boolean)) {
              s = [v.done, v.open];
              cor = ['#3f8069', '#cf6a45'];
            }
            const top = Math.max(...s, 0);
            if (!top) continue;
            const L = 1.04 / Math.max(s.length, 4),
              x0 = (-L * (s.length - 1)) / 2,
              m0 = new THREE.Matrix4()
                .makeScale(v.sx, v.sy, v.sx)
                .setPosition(v.x, v.y, v.z)
                .multiply(new THREE.Matrix4().fromArray(q.m));
            s.forEach((n, i) => {
              if (n) {
                const h = Math.max(0.03, (n / top) * 0.6);
                l.push([
                  m0.clone().multiply(xf(x0 + i * L, -0.31 + h / 2, 0.085, 0, 0, 0, [L * 0.72, h, 1])),
                  cor[i],
                ]);
              }
            });
          }
        const g = new THREE.PlaneGeometry(1, 1);
        g.deleteAttribute('uv');
        const m = povo(paint(g, '#ffffff'), matQ, l.length);
        l.forEach(([x, c], i) => {
          m.setMatrixAt(i, x);
          m.setColorAt(i, tc.set(c));
        });
      }
      // flâmula: obra aberta e nenhum registro há duas semanas ou mais
      parados = vilas.filter(parado);
      mastro = povo(
        paint(new THREE.CylinderGeometry(0.05, 0.07, 1, 5).translate(0, 0.5, 0), '#6b4630'),
        matM,
        parados.length,
      );
      const sh = new THREE.Shape();
      sh.moveTo(0, 0);
      sh.lineTo(0, 0.9);
      sh.lineTo(1.7, 0.45);
      pano = povo(
        paint(new THREE.ExtrudeGeometry(sh, { depth: 0.05, bevelEnabled: false }), '#c23f28'),
        matP,
        parados.length,
      );
      mastro.castShadow = pano.castShadow = true;
      // mascotes: o que cada agente faz agora; quem passou por aqui em 7 dias dorme na praça
      bichos = [];
      for (const v of vilas) {
        if (!v.porte) continue;
        let k = 0;
        const l = [
          ...v.est.map((q) => [q.h, q.e]),
          ...Object.entries(v.recent)
            .filter(([h, d]) => d < 7 && !v.est.some((q) => q.h === h))
            .map(([h]) => [h, 'descansa']),
        ];
        for (const [h, e] of l) {
          if (!COR[h]) continue;
          const c = v.meta.casas,
            ix = v.porte >= 3 ? HARN.indexOf(h) : Object.keys(v.harness).indexOf(h),
            casa = c[ix] || c[0],
            pr = v.meta.praca,
            a = k * 2.2 + 0.6,
            p = e === 'descansa' ? [pr[0] + Math.cos(a) * 1.3, pr[1], pr[2] + Math.sin(a) * 1.3] : casa,
            q = em(v, p);
          bichos.push({
            v,
            h,
            e,
            x: q[0],
            y: q[1],
            z: q[2],
            ry: e === 'descansa' ? 0.2 : casa[3],
            s: k++ * 1.7 + v.i,
          });
        }
      }
      sombraM = povo(new THREE.CircleGeometry(0.42, 16).rotateX(-Math.PI / 2), matB, bichos.length);
      sinal = povo(new THREE.OctahedronGeometry(0.26, 0), matS, bichos.length);
      bichos.forEach((b, i) => sinal.setColorAt(i, tc.set(b.e === 'parou' ? '#d2492c' : '#f4bb3a')));
      vivas = vilas.filter((v) => v.ativo && v.porte);
      fumo = povo(
        paint(knead(new THREE.IcosahedronGeometry(0.3, 1), 0.06, 4, 3), '#fffaf0'),
        matF,
        vivas.length * PUFF,
      );
      halos = vilas
        .filter((v) => v.vida && v.porte)
        .map((v) => {
          const s = new THREE.Sprite(
            new THREE.SpriteMaterial({
              map: halo,
              blending: THREE.AdditiveBlending,
              depthWrite: false,
              depthTest: false,
              opacity: 0,
            }),
          );
          s.position.set(v.x, v.y + 2, v.z);
          s.scale.setScalar(v.r * 2.3);
          s.userData.v = v;
          grupo.add(s);
          return s;
        });
      arruma();
    }
    function anima(t) {
      const dist = camera.position.distanceTo(ctl.target),
        k = clamp((dist - 40) / 190),
        n = {};
      for (const id of Object.keys(lotes)) if (id.startsWith('m-')) n[id] = 0;
      bichos.forEach((b, i) => {
        const li = perto.has(b.v) ? 0 : 1,
          id = `m-${b.h}.${li}`,
          s = lerp(1.12, Math.min(3, 1 + b.v.r * 0.16), k) * (b.v.on ? 1 : 0),
          u = t + b.s;
        let x = b.x,
          y = b.y,
          z = b.z,
          rx = 0,
          ry = b.ry,
          rz = 0,
          e = [s, s, s],
          alto = 0;
        if (b.e === 'executa') {
          const w = Math.sin(u * 0.7) * (b.v.porte > 1 ? 0.8 : 0.45),
            p = Math.abs(Math.sin(u * 5)) * 0.16;
          x += Math.cos(ry) * w;
          z -= Math.sin(ry) * w;
          y += p * s;
          rx = 0.1;
          ry += Math.sin(u * 0.7 + 1.57) * 0.7;
          rz = Math.sin(u * 5) * 0.09;
          e = [s, s * (0.96 + p * 0.5), s];
        } else if (b.e === 'escreve') {
          rx = 0.16 + Math.sin(u * 9) * 0.035;
          rz = Math.sin(u * 4.5) * 0.05;
        } else if (b.e === 'pensa') {
          ry += Math.sin(u * 0.9) * 0.6;
          rz = Math.sin(u * 0.9) * 0.14;
        } else if (b.e === 'espera') {
          const c = u % 3.2,
            p = c < 0.9 ? Math.abs(Math.sin((c / 0.45) * Math.PI)) * 0.42 : 0;
          y += p * s;
          ry = 0;
          e = [s, s * (1 + p * 0.12), s];
          alto = 1.75 + Math.sin(u * 2.4) * 0.1;
        } else if (b.e === 'parou') {
          rx = 0.42;
          alto = 1.6;
        } else {
          y += 0.18 * s;
          rx = -1.15;
          rz = 0.25;
          e = [s, s, s * (1 + Math.sin(u * 1.25) * 0.05)];
        }
        lotes[id].setMatrixAt(n[id]++, mt.copy(xf(x, y, z, rx, ry, rz, e)));
        sombraM.setMatrixAt(i, xf(x, b.y + 0.05, z, 0, 0, 0, s));
        sinal.setMatrixAt(i, xf(x, b.y + alto * s, z, 0, u * 1.6, 0, alto ? [s, s * 1.5, s] : 0));
      });
      for (const id in n) {
        lotes[id].count = n[id];
        lotes[id].instanceMatrix.needsUpdate = true;
      }
      sombraM.instanceMatrix.needsUpdate = sinal.instanceMatrix.needsUpdate = true;
      parados.forEach((v, i) => {
        const s = v.on ? lerp(0.8, 2.1, k) : 0,
          h = v.meta.topo * 0.55 + 2 * s,
          [x, y, z0] = em(v, v.meta.obra),
          z = z0 - 0.6;
        mastro.setMatrixAt(i, xf(x, y, z, 0, 0, 0, [s, s ? h : 0, s]));
        pano.setMatrixAt(
          i,
          xf(x, y + h - 0.95 * s, z, 0, Math.sin(t * 0.9 + i) * 0.22, Math.sin(t * 1.7 + i * 2) * 0.05, s),
        );
      });
      mastro.instanceMatrix.needsUpdate = pano.instanceMatrix.needsUpdate = true;
      vivas.forEach((v, i) => {
        const q = v.est.find((q) => ATIVO.has(q.e)),
          ix = v.porte >= 3 ? HARN.indexOf(q.h) : 0,
          f = v.meta.fumo[Math.max(0, ix)],
          [fx, fy, fz] = em(v, f);
        for (let j = 0; j < PUFF; j++) {
          const c = (t * 0.13 + j / PUFF + i * 0.21) % 1,
            s = v.on ? smooth(0, 0.15, c) * (1 - smooth(0.7, 1, c)) * (0.5 + c * 1.4) * lerp(0.7, 1.9, k) : 0;
          fumo.setMatrixAt(
            i * PUFF + j,
            xf(fx + c * 1.1 + Math.sin(c * 5 + j) * 0.2, fy + c * lerp(2.3, 5.5, k), fz, 0, 0, 0, s),
          );
        }
      });
      fumo.instanceMatrix.needsUpdate = true;
    }
    const orla = Array.from({ length: 40 }, (_, i) => {
        const a = (i / 40) * Math.PI * 2,
          r = borda(a);
        return new THREE.Vector3(Math.sin(a) * r, 0, Math.cos(a) * r);
      }),
      tudo = (ja) => enquadra(orla, olho(), ja);
    function ate(v, ja) {
      const P = roda([v]);
      P.push(new THREE.Vector3(v.x, v.y + v.meta.topo * v.sy, v.z));
      enquadra(P, planta ? olho() : new THREE.Vector3(0.08, 0.56, 0.83), ja);
    }
    const vaiReg = (g, ja) =>
      enquadra(
        roda([
          ...g.vs,
          ...g.marcos.filter((m) => g.vs.some((v) => Math.hypot(v.x - m.x, v.z - m.z) < v.r + m.r + 14)),
        ]),
        olho(),
        ja,
      );

    // --- ligações: arcos de linha entre vilas, com espessura em pixels para valer de longe e de perto
    let fios = [];
    const varal = new THREE.Group();
    raiz.add(varal);
    function estende(l) {
      for (const o of varal.children) {
        o.geometry.dispose();
        o.material.dispose();
      }
      varal.clear();
      fios = [];
      for (const f of l) {
        const a = porSlug[f.a],
          b = porSlug[f.b];
        if (!a || !b) continue;
        const d = Math.hypot(a.x - b.x, a.z - b.z),
          ya = a.y + a.meta.topo * a.sy * 0.6 + 0.5,
          yb = b.y + b.meta.topo * b.sy * 0.6 + 0.5,
          curva = new THREE.QuadraticBezierCurve3(
            new THREE.Vector3(a.x, ya, a.z),
            new THREE.Vector3((a.x + b.x) / 2, Math.max(ya, yb) + 3 + d * 0.32, (a.z + b.z) / 2),
            new THREE.Vector3(b.x, yb, b.z),
          ),
          g = new LineGeometry().setPositions(curva.getPoints(36).flatMap((p) => [p.x, p.y, p.z])),
          fio = (cor, larg, ordem, opacity) => {
            const o = new Line2(
              g,
              new LineMaterial({
                color: cor,
                linewidth: larg,
                transparent: true,
                opacity,
                depthWrite: false,
                dashed: !!f.traco && ordem > 1,
                dashSize: 1.6,
                gapSize: 1.1,
              }),
            );
            o.renderOrder = ordem;
            o.computeLineDistances();
            o.userData.id = f.id;
            varal.add(o);
            return o;
          };
        fio('#fff4dc', f.larg + 2.6, 1, f.forte ? 0.95 : 0.6);
        fios.push(fio(f.cor, f.larg, 2, 1));
      }
      dirty = true;
    }
    const pegaFio = (ray) => {
      if (!fios.length) return null;
      ray.params.Line2 = { threshold: 6 };
      return ray.intersectObjects(fios, false)[0]?.object.userData.id ?? null;
    };

    // --- ponteiro: vila por um cilindro invisível; território pelo ponto do chão
    const alvos = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(1, 1, 1, 14),
      new THREE.MeshBasicMaterial({ visible: false }),
      vilas.length,
    );
    vilas.forEach((v, i) => {
      const h = v.meta.topo * 0.7 * v.sy + 1.2;
      alvos.setMatrixAt(
        i,
        new THREE.Matrix4().makeScale(v.r * 0.95, h, v.r * 0.95).setPosition(v.x, v.y - 1 + h / 2, v.z),
      );
    });
    alvos.computeBoundingSphere();
    raiz.add(alvos);
    const aro = new THREE.Mesh(
      new THREE.RingGeometry(0.97, 1.05, 56).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({
        color: '#d0452a',
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -6,
        polygonOffsetUnits: -6,
      }),
    );
    aro.visible = false;
    raiz.add(aro);
    const pega = (ray) => {
      const h = ray.intersectObject(alvos)[0];
      return h ? vilas[h.instanceId] : null;
    };
    const terra = (ray) => {
      const { origin: o, direction: d } = ray.ray;
      if (d.y >= 0) return null;
      let y = 3,
        x = 0,
        z = 0;
      for (let i = 0; i < 6; i++) {
        const k = (y - o.y) / d.y;
        x = o.x + d.x * k;
        z = o.z + d.z * k;
        if (Math.hypot(x / 1.22, z) > RAIO) return null;
        y = chao(x, z);
      }
      const t = texel(x, z);
      return t < 0 || dono[t] < 0 ? null : regioes[dono[t]];
    };

    // --- etiquetas: agente trabalhando vem primeiro; sem agente, só o nome
    const caixa = el('div', 'vilas-mundo'),
      pontos = (v) => {
        const p = el('span', 'vilas-pts');
        for (const q of v.est.slice(0, 4)) {
          const i = el('i', 'e-' + q.e);
          i.style.setProperty('--c', COR[q.h] || '#8b7b67');
          p.append(i);
        }
        return p;
      };
    vilas.forEach((v) => {
      const b = (v.el = el('button', 'vilas-tag'));
      b.hidden = true;
      b.onclick = () => (mover ? ao.destino?.(v.regiao) : ao.projeto?.(v.slug));
      b.onpointerenter = b.onfocus = () => passa(v);
      b.onpointerleave = b.onblur = () => passa(null);
      caixa.append(b);
      v.w = 0;
    });
    function etiquetas() {
      for (const v of vilas) {
        const k = v.name + v.open + parado(v) + v.est.map((q) => q.h + q.e);
        if (v.ek === k) continue;
        v.ek = k;
        v.w = 0;
        const b = v.el,
          s = el('span', 'vilas-miolo');
        b.className =
          'vilas-tag' + (v.ativo ? ' viva' : v.est.length ? '' : ' quieta') + (parado(v) ? ' trava' : '');
        if (v.est.length) s.append(pontos(v));
        s.append(el('span', 'vilas-nm', v.name));
        if (v.open) {
          const n = el('em', '', v.open);
          n.title = pl(v.open, 'tarefa aberta', 'tarefas abertas');
          s.append(n);
        }
        b.replaceChildren(s);
      }
    }
    regioes.forEach((g) => {
      const b = (g.el = el('button', 'vilas-reg'));
      b.style.setProperty('--c', g.cor);
      caixa.append(b);
      g.todas = g.vs;
      if (g.id === '~sem') g.vs = g.vs.filter((v) => Math.hypot(v.x - g.vs[0].x, v.z - g.vs[0].z) < 40);
      const m = (k) => g.vs.reduce((a, v) => a + v[k], 0) / g.vs.length;
      g.x = m('x');
      g.z = Math.max(...g.vs.map((v) => v.z + v.r));
      g.y = g.vs[0].g;
      b.onclick = () => (mover ? ao.destino : ao.regiao)?.(g.id);
    });
    function nomesReg() {
      for (const g of regioes) {
        const n = el(
          'small',
          '',
          g.open
            ? pl(g.open, 'aberta', 'abertas')
            : g.id === '~sem'
              ? pl(g.n, 'pasta', 'pastas')
              : 'sem obra',
        );
        g.el.replaceChildren(g.nome, n);
        g.w = 0;
      }
    }
    function nomes() {
      const w = tv,
        W = palco.clientWidth,
        H = palco.clientHeight,
        pb = palco.getBoundingClientRect(),
        D = camera.position.distanceTo(ctl.target),
        usados = [...document.querySelectorAll('[data-vilas-painel]')]
          .filter((b) => b.offsetWidth)
          .map((b) => {
            const r = b.getBoundingClientRect();
            return [r.left - pb.left, r.top - pb.top, r.right - pb.left, r.bottom - pb.top];
          }),
        bate = (b) => usados.some((u) => b[0] < u[2] && b[2] > u[0] && b[1] < u[3] && b[3] > u[1]);
      const poe = (o, x, y, ok, meio, alt, cim) => {
        if (ok) {
          if (!o.w) {
            o.el.hidden = false;
            o.w = o.el.offsetWidth;
            o.h = o.el.offsetHeight;
          }
          const m = o.w / 2 + 4;
          if (W > 2 * m) {
            x = Math.min(W - m, Math.max(m, x));
          }
          const b = [
            x - o.w / 2 - 2,
            cim ? y - o.h / 2 - 1 : y,
            x + o.w / 2 + 2,
            cim ? y + o.h / 2 + 1 : y + o.h,
          ];
          ok = alt || !bate(b);
          if (ok) {
            usados.push(b);
            o.el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,${meio})`;
          }
        }
        if (o.el.hidden === ok) o.el.hidden = !ok;
        return ok;
      };
      const l = vilas
        .map((v) => {
          w.set(v.x, v.g + 0.4, v.z + v.r * 0.96).project(camera);
          return [
            v,
            (w.x * 0.5 + 0.5) * W,
            (-w.y * 0.5 + 0.5) * H,
            w.z,
            (v === sel ? 1e5 : 0) +
              (v === sobre ? 5e4 : 0) +
              (v.ativo ? 9000 : tem(v, 'parou') ? 7000 : tem(v, 'espera') ? 6000 : 0) +
              (dest.peso[v.slug] || 0) +
              v.open * 60 +
              v.porte * 50 +
              v.size * 0.1,
          ];
        })
        .sort((a, b) => b[4] - a[4]);
      const um = ([v, x, y, z, pr]) => {
          const tenta =
            pr >= 900
              ? [
                  [0, 0],
                  [0, 20],
                  [0, -22],
                  [(v.w || 90) * 0.5, 0],
                  [(v.w || 90) * -0.5, 0],
                  [(v.w || 90) * 0.5, 22],
                  [(v.w || 90) * -0.5, 22],
                  [0, 42],
                ]
              : [[0, 0]];
          for (const [ox, oy] of tenta) if (uma(v, x + ox, y + oy, z)) return;
          // o escolhido e o apontado aparecem mesmo sem lugar livre
          if (v === sobre || v === sel) uma(v, x, y, z, true);
        },
        uma = (v, x, y, z, alt) =>
          poe(
            v,
            x,
            y,
            z < 1 &&
              x > 20 &&
              x < W - 20 &&
              y > 24 &&
              y < H &&
              ((v.on &&
                (v.est.length || v.open > 2 || v.porte >= 3 || dest.todos || D < (v.porte ? 210 : 110))) ||
                v === sel ||
                v === sobre ||
                dest.nomes?.has(v.slug)),
            '-50%',
            alt,
            1,
          );
      l.filter((q) => q[4] >= 6000).forEach(um);
      for (const g of regioes) {
        w.set(g.x, g.y + 0.5, g.z + 0.8).project(camera);
        const x = (w.x * 0.5 + 0.5) * W,
          y = (-w.y * 0.5 + 0.5) * H;
        for (const [ox, oy] of [
          [0, 0],
          [0, -26],
          [0, -52],
          [60, -14],
          [-60, -14],
          [0, 24],
          [0, -84],
          [90, -50],
          [-90, -50],
        ])
          if (
            poe(
              g,
              x + ox,
              y + oy,
              w.z < 1 && D > 105 && x > 30 && x < W - 30 && y > 10 && y < H - 40,
              '0',
              false,
              false,
            )
          )
            break;
      }
      l.filter((q) => q[4] < 6000).forEach(um);
      const a = sobre || sel;
      aro.visible = !!a;
      if (a) {
        aro.position.set(a.x, a.g + 0.3, a.z);
        const e = Math.min(0.5, Math.max(0.12, D * 0.0022)),
          r = a.r + 0.6;
        if (aro.k !== `${r}|${e.toFixed(2)}`) {
          aro.k = `${r}|${e.toFixed(2)}`;
          aro.geometry.dispose();
          aro.geometry = new THREE.RingGeometry(r, r + e, 64).rotateX(-Math.PI / 2);
        }
      }
    }
    const mundo = {
      raiz,
      caixa,
      RAIO,
      vilas,
      regioes,
      porSlug,
      porReg,
      tudo,
      ate,
      vaiReg,
      pega,
      pegaFio,
      estende,
      terra,
      anima,
      arruma,
      niveis,
      nomes,
      dinamico,
      get halos() {
        return halos;
      },
      get sel() {
        return sel;
      },
      get sobre() {
        return sobre;
      },
      redesenha() {
        dinamico();
        etiquetas();
        nomesReg();
        arruma();
        dirty = true;
      },
      agentes(e) {
        estados = e;
        this.redesenha();
      },
      atualiza(m) {
        const P = Object.fromEntries(m.vilas.map((v) => [v.id, v])),
          G = Object.fromEntries(m.territorios.map((g) => [g.id, g]));
        for (const v of vilas) {
          const p = P[v.slug];
          Object.assign(v, {
            name: p.nome,
            open: p.abertas,
            done: p.concluidas,
            last: p.ultima,
            harness: p.agentes,
            recent: p.recentes,
            size: p.tamanho,
            mexido: p.mexido,
            quadros: p.quadros,
            sessoes: p.sessoes,
            semParada: p.semParada,
          });
        }
        for (const g of regioes) {
          g.open = G[g.id].abertas;
          g.n = G[g.id].n;
          g.nome = G[g.id].nome;
        }
        this.redesenha();
      },
      escolhe(id) {
        const v = porSlug[id] || null;
        if (v === sel) return;
        sel = v;
        acende(v);
      },
      aponta(v) {
        if (v !== sobre) {
          sobre = v;
          dirty = true;
        }
      },
      mira(g) {
        if (g !== alvo) {
          alvo = g;
          uAlvo.value = g ? regioes.indexOf(g) + 1 : 0;
          dirty = true;
        }
      },
      filtra(d) {
        dest = d;
        vilas.forEach((v) => (v.on = !d.on || d.on.has(v.slug)));
        arruma();
      },
      fim() {
        caixa.remove();
        scene.remove(raiz);
        raiz.traverse((o) => {
          o.geometry?.dispose();
          if (o.isInstancedMesh) o.dispose();
          for (const m of [].concat(o.material || [])) if (!fixos.has(m)) m.dispose();
        });
        [pistaT, divisasT, marcaT].forEach((t) => t.dispose());
      },
    };
    return mundo;
  }

  // --- comandos do ponteiro
  const cv = renderer.domElement,
    ray = new THREE.Raycaster(),
    ptr = new THREE.Vector2();
  let down = null,
    mover = false,
    parada = false,
    antes = { t: 0, x: 0, y: 0, v: null };
  const mira = (e) => {
    const b = cv.getBoundingClientRect();
    ptr.set(((e.clientX - b.left) / b.width) * 2 - 1, 1 - ((e.clientY - b.top) / b.height) * 2);
    ray.setFromCamera(ptr, camera);
    return ray;
  };
  const passa = (v) => {
    if (mundo && v !== mundo.sobre) {
      mundo.aponta(v);
      ao.sobre?.(v?.slug ?? null);
    }
  };
  cv.addEventListener('pointerdown', (e) => {
    down = [e.clientX, e.clientY];
    fly = null;
  });
  cv.addEventListener(
    'wheel',
    () => {
      fly = null;
    },
    { passive: true },
  );
  cv.addEventListener('pointermove', (e) => {
    if (e.buttons || !mundo) return;
    if (mover) {
      const g = mundo.terra(mira(e));
      mundo.mira(g);
      cv.style.cursor = g ? 'copy' : 'not-allowed';
      ao.mira?.(g?.id ?? null);
      return;
    }
    const v = mundo.pega(mira(e));
    passa(v);
    cv.style.cursor = v || mundo.pegaFio(ray) ? 'pointer' : 'grab';
  });
  cv.addEventListener('pointerleave', () => {
    if (mover) mundo?.mira(null);
    else passa(null);
  });
  cv.addEventListener('pointerup', (e) => {
    if (e.button || !down || !mundo || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
    if (mover) {
      const g = mundo.terra(mira(e));
      if (g) ao.destino?.(g.id);
      return;
    }
    // segundo clique no mesmo lugar entra na vila do primeiro: a câmera já saiu do lugar
    if (antes.v && e.timeStamp - antes.t < 380 && Math.hypot(e.clientX - antes.x, e.clientY - antes.y) < 8) {
      const { v } = antes;
      antes.v = null;
      ao.entra?.(v);
      return;
    }
    const v = mundo.pega(mira(e)),
      f = v ? null : mundo.pegaFio(ray);
    antes = { t: e.timeStamp, x: e.clientX, y: e.clientY, v: v?.slug ?? null };
    if (f) ao.fio?.(f);
    else ao.projeto?.(v?.slug ?? null);
  });
  ctl.addEventListener('change', () => (dirty = true));

  // --- laço
  const desvio = { x: 0, y: 0 };
  /** Centra o mundo no pedaço à vista; com um painel novo, a câmera desliza até lá. */
  function centra(dt) {
    const w = W(),
      h = H(),
      [l, t, r, b] = livre(),
      x = w / 2 - (l + r) / 2 - desvio.x,
      y = h / 2 - (t + b) / 2 - desvio.y;
    if (dt && Math.abs(x) + Math.abs(y) < 0.4) return;
    const k = !dt || reduced ? 1 : 1 - Math.exp(-dt * 6);
    desvio.x += x * k;
    desvio.y += y * k;
    camera.setViewOffset(w, h, desvio.x, desvio.y, w, h);
    dirty = true;
  }
  function tamanho() {
    const w = W(),
      h = H();
    camera.aspect = w / h;
    centra(0);
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    comp.setPixelRatio(renderer.getPixelRatio());
    comp.setSize(w, h);
    tH.uniforms.uPx.value.set(0.4 / w, 0);
    tV.uniforms.uPx.value.set(0, 0.4 / h);
    dirty = true;
  }
  const volta = (ja) => {
    if (!mundo) return;
    if (mundo.sel) mundo.ate(mundo.sel, ja);
    else mundo.tudo(ja);
  };
  let ajuste;
  const olheiro = new ResizeObserver(() => {
    tamanho();
    clearTimeout(ajuste);
    ajuste = setTimeout(() => volta(true), 150);
  });
  let clock = 0,
    last = -1,
    prev = performance.now(),
    raf = 0,
    mexeu = -1;
  // em movimento o olho não lê detalhe: menos pixels enquanto a câmera anda, todos quando ela para
  const CHEIO = Math.min(devicePixelRatio, 2);
  ctl.addEventListener('change', () => (mexeu = clock));
  function nitidez() {
    const d = fly || clock - mexeu < 0.25 ? Math.min(CHEIO, 1.25) : CHEIO;
    if (d === renderer.getPixelRatio()) return;
    renderer.setPixelRatio(d);
    tamanho();
  }
  function frame(dt) {
    if (!mundo || parada) return;
    clock += dt;
    nitidez();
    centra(dt);
    if (fly) {
      fly.k = Math.min(1, fly.k + dt / 0.9);
      const e = smooth(0, 1, fly.k);
      camera.position.lerpVectors(fly.p0, fly.p, e);
      ctl.target.lerpVectors(fly.t0, fly.t, e);
      if (fly.k >= 1) fly = null;
      dirty = true;
    }
    ctl.update();
    const R0 = mundo.RAIO,
      m = Math.hypot(ctl.target.x / 1.22, ctl.target.z);
    if (m > R0) {
      ctl.target.x *= R0 / m;
      ctl.target.z *= R0 / m;
    }
    if (Math.abs(nv - noite) > 0.002) {
      nv = lerp(nv, noite, 1 - Math.exp(-dt * 3));
      dirty = true;
    } else nv = noite;
    const tick = Math.floor(clock * 12);
    if (tick !== last && (!reduced || last < 0)) {
      last = tick;
      mundo.anima(reduced ? 1.3 : tick / 12);
      dirty = true;
    }
    if (!dirty) return;
    dirty = false;
    clima();
    mundo.niveis();
    sombra();
    if (luz) {
      renderer.shadowMap.needsUpdate = true;
      luz = false;
    }
    comp.render();
    mundo.nomes();
  }
  const loop = (now) => {
    if (morto) return;
    raf = requestAnimationFrame(loop);
    const dt = Math.min(0.1, Math.max(0, (now - prev) / 1000));
    prev = now;
    frame(dt);
  };
  olheiro.observe(palco);
  tamanho();
  raf = requestAnimationFrame(loop);

  /** A vila que a câmera olha de perto; na vista geral não há uma. */
  function perto() {
    if (!mundo) return null;
    const alvo = fly ? fly.t : ctl.target,
      D = (fly ? fly.p : camera.position).distanceTo(alvo),
      longe = (v) => Math.hypot(v.x - alvo.x, v.z - alvo.z);
    const v = mundo.vilas.reduce((a, b) => (!a || longe(b) < longe(a) ? b : a), null);
    return v && D < v.r * 12 && longe(v) < v.r * 2.5 ? { slug: v.slug, x: v.x, y: v.y, z: v.z } : null;
  }
  function leva(de, v) {
    if (!v) return volta(true);
    const d = new THREE.Vector3(v.x - de.x, v.y - de.y, v.z - de.z);
    for (const p of [ctl.target, camera.position, ...(fly ? [fly.t0, fly.p0, fly.t, fly.p] : [])]) p.add(d);
    ctl.update();
  }

  let vez = 0;
  return {
    /** Troca o mundo. De perto, a câmera segue a vila que estava na tela, mesmo que o terreno dela mude. */
    async monta(mapa, estado = {}) {
      const minha = ++vez,
        novo = await constroi(mapa);
      if (morto || minha !== vez) {
        novo.fim();
        return false;
      }
      const primeira = !mundo,
        ancora = perto();
      mundo?.fim();
      mundo = novo;
      scene.add(novo.raiz);
      rotulos.append(novo.caixa);
      sE = 0;
      last = -1;
      if (estado.agentes) novo.agentes(estado.agentes);
      else novo.redesenha();
      if (estado.filtro) novo.filtra(estado.filtro);
      novo.escolhe(estado.sel ?? null);
      novo.estende(estado.fios ?? []);
      if (primeira) volta(true);
      else if (ancora) leva(ancora, novo.porSlug[ancora.slug]);
      dirty = luz = true;
      return true;
    },
    atualiza: (m) => mundo?.atualiza(m),
    agentes: (e) => mundo?.agentes(e),
    filtra: (d) => mundo?.filtra(d),
    escolhe(id, voa) {
      mundo?.escolhe(id);
      if (voa && mundo?.sel) mundo.ate(mundo.sel);
    },
    liga: (l) => mundo?.estende(l),
    /** Enquadra as duas pontas de uma ligação. */
    par(a, b) {
      this.grupo([a, b]);
    },
    grupo(ids) {
      const l = ids.map((id) => mundo?.porSlug[id]).filter(Boolean);
      if (l.length) enquadra(roda(l), olho());
    },
    aponta: (id) => mundo?.aponta(mundo.porSlug[id] ?? null),
    foca: (id) => mundo?.mira(mundo.porReg[id] ?? null),
    tudo: () => mundo?.tudo(),
    regiao: (id) => {
      const g = mundo?.porReg[id];
      if (g) mundo.vaiReg(g);
    },
    noite(n) {
      noite = n ? 1 : 0;
      dirty = true;
    },
    planta(p) {
      planta = p;
      volta();
    },
    tamanho,
    /** Para de desenhar enquanto outra cena cobre o mapa. */
    pausa(sim) {
      parada = sim;
      dirty = true;
    },
    mover(sim) {
      mover = sim;
      cv.style.cursor = sim ? 'copy' : 'grab';
      passa(null);
      mundo?.mira(null);
    },
    fim() {
      morto = true;
      vez++;
      cancelAnimationFrame(raf);
      clearTimeout(ajuste);
      olheiro.disconnect();
      mundo?.fim();
      mundo = null;
      ctl.dispose();
      fixos.forEach((m) => m.dispose());
      Object.values(cache).forEach((p) => p.then((g) => g.dispose()));
      table.geometry.dispose();
      table.material.dispose();
      halo.dispose();
      scene.environment.dispose();
      comp.passes.forEach((p) => p.dispose?.());
      comp.dispose();
      rt.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      cv.remove();
    },
    raioX: () => ({ comp, mundo, renderer, scene, camera, ctl, frame }),
  };
}
