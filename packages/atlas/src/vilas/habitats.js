// O habitat de cada território: só serve para reconhecer o lugar de longe, não é medida de nada.
// Quem escolhe é geografia.py (pelo nome, sem repetir, e guarda a escolha). Ordem e nomes precisam bater com HABITATS de lá.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { paint, knead, xf } from './kit.js';
// a, b: solo · p: desenho do solo · g: relva das vilas · f: copas · t: barranco · v: plantas [tipo, peso, escala, cores] · d: densidade · m: marco natural · agua: quanto alaga · rel: relevo
const H = {
  trigal: {
    a: '#e6bb4c',
    b: '#bd8d34',
    p: 1,
    g: '#a3b356',
    f: ['#6f8f3f', '#a9a23e', '#d98f2f'],
    t: '#b67a38',
    v: [
      ['feixe', 3, 1.1, ['#e8bd55', '#d9a63c']],
      ['tufo', 5, 1.2, ['#edc75c', '#d9a838']],
    ],
    d: 1.1,
    m: 'palheiro',
  },
  cerejeiras: {
    a: '#f3c6cf',
    b: '#dfa0b0',
    p: 8,
    g: '#c6cc86',
    f: ['#f093b1', '#f8c4d4', '#de6f94'],
    t: '#b9788a',
    v: [
      ['arvore', 5, 1.15, ['#f29bb7', '#f8c1d1', '#e77d9f']],
      ['tufo', 2, 0.8, ['#f3b6c6']],
    ],
    d: 1.3,
    m: 'copa',
    mc: '#f290b0',
  },
  vulcao: {
    a: '#55494a',
    b: '#2f2a2d',
    p: 4,
    g: '#77705c',
    f: ['#46523f', '#6a5c48', '#c2592c'],
    t: '#3f3435',
    v: [
      ['rocha', 5, 1.1, ['#3d3638', '#54494a']],
      ['espinho', 3, 1.2, ['#2f2a2c', '#4a3f40']],
    ],
    d: 0.9,
    m: 'vulcao',
    rel: 'aspero',
  },
  neve: {
    a: '#f2f6f8',
    b: '#c9dae6',
    p: 6,
    g: '#e9f0f2',
    f: ['#4b7a6a', '#e6eef0', '#7fa395'],
    t: '#8796a5',
    v: [
      ['pinheiroNeve', 6, 1.2, ['#ffffff']],
      ['rocha', 1, 1, ['#8d99a5']],
    ],
    d: 1,
    m: 'pico',
    rel: 'aspero',
  },
  dunas: {
    a: '#f3dba2',
    b: '#d9b06a',
    p: 2,
    g: '#dfc98a',
    f: ['#7f9c4c', '#a4ad5c', '#c7a24a'],
    t: '#cf9850',
    v: [
      ['cacto', 4, 1.2, ['#5f8f4e', '#739c50']],
      ['rocha', 1, 0.8, ['#d3a868']],
    ],
    d: 0.55,
    m: 'oasis',
    rel: 'duna',
  },
  cogumelos: {
    a: '#8a78b4',
    b: '#5b548c',
    p: 8,
    g: '#7fa79a',
    f: ['#3f9690', '#8f6cc8', '#d9558f'],
    t: '#58467a',
    v: [
      ['cogumelo', 6, 1.25, ['#e0588f', '#f08a4a', '#5fc0c0']],
      ['tufo', 2, 0.8, ['#5fb0a8']],
    ],
    d: 1,
    m: 'cogumelao',
  },
  canion: {
    a: '#dc7443',
    b: '#a5442a',
    p: 7,
    g: '#cf9258',
    f: ['#8c9a48', '#b7a34a', '#dd7638'],
    t: '#b2452a',
    v: [
      ['mesa', 3, 1, ['#ffffff']],
      ['cacto', 2, 1, ['#78904c']],
      ['rocha', 2, 0.9, ['#b9532f']],
    ],
    d: 0.7,
    m: 'mesa',
    rel: 'degrau',
  },
  laguna: {
    a: '#f0e4bb',
    b: '#d9c78e',
    p: 0,
    g: '#93d08a',
    f: ['#3fa06a', '#73c47c', '#f3a552'],
    t: '#d6c088',
    v: [
      ['palmeira', 5, 1.2, ['#ffffff']],
      ['junco', 3, 1, ['#6fae6a']],
    ],
    d: 0.9,
    m: 'coqueiral',
    agua: 0.6,
  },
  lavanda: {
    a: '#9871d0',
    b: '#7ea05e',
    p: 1,
    g: '#aac47c',
    f: ['#86a068', '#a98cda', '#cbaaea'],
    t: '#7f6a9a',
    v: [
      ['tufo', 6, 1, ['#8f66c9', '#a985dc']],
      ['cipreste', 2, 1.2, ['#4f7a50']],
    ],
    d: 1.2,
    m: 'ciprestes',
  },
  outono: {
    a: '#d98440',
    b: '#ad5230',
    p: 8,
    g: '#cf9d46',
    f: ['#c4472a', '#e48c2c', '#ecba38'],
    t: '#8a4a2a',
    v: [['arvore', 6, 1.25, ['#c8452a', '#e68a2a', '#eeb93a']]],
    d: 1.6,
    m: 'copa',
    mc: '#d9562a',
  },
  pinheiral: {
    a: '#356a4a',
    b: '#22483a',
    p: 8,
    g: '#5f9462',
    f: ['#265641', '#3a7350', '#578f60'],
    t: '#4d4a3a',
    v: [['pinheiro', 7, 1.35, ['#23533e', '#2f6a49', '#3f7d55']]],
    d: 2.1,
    m: 'pinheirao',
  },
  cha: {
    a: '#82bd5a',
    b: '#478a48',
    p: 9,
    g: '#92c95f',
    f: ['#3f8f45', '#6fb050', '#b7cf5a'],
    t: '#7a6a3f',
    v: [
      ['bambu', 4, 1.2, ['#8cc152', '#b0cc55']],
      ['arbusto', 3, 0.9, ['#2f8a40']],
    ],
    d: 1,
    m: 'bambuzal',
    rel: 'terraco',
  },
  oliveiras: {
    a: '#e3d9b4',
    b: '#b9b083',
    p: 0,
    g: '#bcc08d',
    f: ['#93a883', '#afbd9a', '#728d64'],
    t: '#c0a878',
    v: [
      ['arvore', 4, 0.95, ['#93a883', '#a9b894']],
      ['cipreste', 3, 1.3, ['#3f6a48']],
    ],
    d: 1,
    m: 'ciprestes',
  },
  pedreira: {
    a: '#a3adb3',
    b: '#6f7c86',
    p: 3,
    g: '#93a593',
    f: ['#5d7e72', '#86998a', '#c29a5a'],
    t: '#66717a',
    v: [
      ['bloco', 5, 1.1, ['#a9b3b8', '#87939b']],
      ['rocha', 2, 1, ['#76828a']],
    ],
    d: 1,
    m: 'pedras',
    rel: 'degrau',
  },
  cristais: {
    a: '#e6e6f3',
    b: '#a9a0d6',
    p: 3,
    g: '#bfd2cb',
    f: ['#6cb6bd', '#a5d6d4', '#dda3d3'],
    t: '#8f86b8',
    v: [['cristal', 6, 1.2, ['#7fd6e0', '#c79af0', '#f29ad0']]],
    d: 1,
    m: 'cristalao',
  },
  selva: {
    a: '#4c9c58',
    b: '#1f6a48',
    p: 8,
    g: '#55b84e',
    f: ['#0e8049', '#42b542', '#ec5a3c'],
    t: '#5c4a30',
    v: [
      ['palmeira', 3, 1.3, ['#ffffff']],
      ['arbusto', 5, 1.4, ['#12824a', '#3fae46', '#7cc944']],
    ],
    d: 1.9,
    m: 'selvao',
  },
  flores: {
    a: '#e0606c',
    b: '#7cb45a',
    p: 10,
    g: '#93c95e',
    f: ['#4f9f4c', '#ee6a7a', '#f5bd38'],
    t: '#9a6a48',
    v: [['tufo', 7, 0.9, ['#ee4f62', '#f7c236', '#f08ac0', '#fff3e0']]],
    d: 1.2,
    m: 'canteiro',
  },
  charneca: {
    a: '#bdb39c',
    b: '#9d9480',
    p: 0,
    g: '#aeab88',
    f: ['#8d8d68', '#a79e78', '#9c816c'],
    t: '#8d7d68',
    v: [
      ['tufo', 4, 0.8, ['#a2997a', '#8f8a68']],
      ['rocha', 2, 0.9, ['#a59c8b']],
    ],
    d: 0.5,
  },
  savana: {
    a: '#dcae55',
    b: '#b5803c',
    p: 8,
    g: '#cfb25c',
    f: ['#7c8a3c', '#a49a42', '#c98a3a'],
    t: '#a9622f',
    v: [
      ['acacia', 5, 1.3, ['#7f8f3c', '#98993f']],
      ['tufo', 3, 1, ['#d9b050']],
    ],
    d: 0.9,
    m: 'acacias',
  },
  pantano: {
    a: '#77824a',
    b: '#4b5836',
    p: 8,
    g: '#8b9a5c',
    f: ['#4f6a48', '#75834c', '#a98f4a'],
    t: '#4f4a34',
    v: [
      ['junco', 6, 1.3, ['#8a9a50', '#a39a52']],
      ['arbusto', 2, 1, ['#4f6a48']],
    ],
    d: 1.3,
    m: 'selvao',
    agua: 0.45,
  },
  arrozal: {
    a: '#b4dc6c',
    b: '#7fbf58',
    p: 9,
    g: '#a4d468',
    f: ['#4f9a4c', '#86bf58', '#e0c04a'],
    t: '#7f6a42',
    v: [
      ['junco', 5, 0.9, ['#9fd05c']],
      ['bambu', 2, 1, ['#8cc152']],
    ],
    d: 0.9,
    m: 'bambuzal',
    agua: 0.55,
    rel: 'terraco',
  },
  pirata: {
    cor: '#1f6b6c',
    perto: 1,
    a: '#a39478',
    b: '#625f58',
    p: 8,
    g: '#86a08a',
    f: ['#2c625f', '#58877a', '#a8603a'],
    t: '#435456',
    v: [
      ['barril', 4, 1.6, ['#8a5a34', '#a06a3c']],
      ['bau', 3, 1.5, ['#ffffff']],
      ['seco', 4, 1.7, ['#6b5a4c']],
      ['rocha', 2, 1.5, ['#4a5658', '#5d696a']],
    ],
    va: [
      ['bote', 3, 1.7, ['#8a5a34', '#b0703c']],
      ['espinho', 2, 1.4, ['#3f4b4d', '#526062']],
    ],
    d: 3.2,
    m: ['naufragio', 'caveira'],
    agua: 0.95,
  },
};
export const HABITATS = H,
  IDS = Object.keys(H),
  indice = (id) => Math.max(0, IDS.indexOf(H[id] ? id : 'charneca'));
const lin = (h) => {
    const c = new THREE.Color(h);
    return new THREE.Vector3(c.r, c.g, c.b);
  },
  todos = (f) => IDS.map((id) => f(H[id]));

// --- roupa das vilas: 1 = relva, 2 = copa, 3 = barranco. Mesma conta no mapa (GLSL) e dentro da vila (JS).
export const roupa = {
  uHG: { value: todos((h) => lin(h.g)) },
  uHT: { value: todos((h) => lin(h.t)) },
  uHF: { value: todos((h) => h.f.map(lin)).flat() },
};
export const VESTE_GLSL = `uniform vec3 uHG[${IDS.length}],uHT[${IDS.length}],uHF[${IDS.length * 3}];
vec3 veste(vec3 c,float t,float hf){ if(t<.5) return c; int h=int(hf+.5); float l=dot(c,vec3(.3,.55,.15)), gr=c.g/max(c.r,.001);
 if(t<1.5) return mix(c,uHG[h]*clamp(l/.25,.45,1.45),smoothstep(.92,1.2,gr));
 if(t<2.5) return gr<.9?uHF[h*3+2]*clamp(l/.36,.6,1.3):(gr<1.35?uHF[h*3+1]:uHF[h*3])*clamp(l/.24,.6,1.35);
 return mix(c,uHT[h]*clamp(l/.22,.5,1.7),.72); }`;
export function veste(attr, tag, id) {
  const h = H[id] || H.charneca,
    F = h.f.map(lin),
    G = lin(h.g),
    T = lin(h.t),
    s = (a, b, x) => {
      x = Math.min(1, Math.max(0, (x - a) / (b - a)));
      return x * x * (3 - 2 * x);
    },
    cl = (x, a, b) => Math.min(b, Math.max(a, x)),
    A = attr.array;
  for (let i = 0; i < A.length; i += 3) {
    const r = A[i],
      g = A[i + 1],
      b = A[i + 2],
      l = r * 0.3 + g * 0.55 + b * 0.15,
      q = g / Math.max(r, 0.001);
    let c,
      k,
      m = 1;
    if (tag === 1) {
      c = G;
      k = cl(l / 0.25, 0.45, 1.45);
      m = s(0.92, 1.2, q);
    } else if (tag === 2) {
      if (!folha(r, g, b)) continue;
      c = q < 0.9 ? F[2] : q < 1.35 ? F[1] : F[0];
      k = q < 0.9 ? cl(l / 0.36, 0.6, 1.3) : cl(l / 0.24, 0.6, 1.35);
    } else {
      c = T;
      k = cl(l / 0.22, 0.5, 1.7);
      m = 0.72;
    }
    A[i] += (c.x * k - r) * m;
    A[i + 1] += (c.y * k - g) * m;
    A[i + 2] += (c.z * k - b) * m;
  }
  attr.needsUpdate = true;
}
// copa outonal tem a mesma cor de base da vila: a variação só escurece ou clareia, então a proporção entre canais identifica
const OUTONAIS = ['#c79247', '#b9793c', '#d3a853'].map(lin);
export const folha = (r, g, b) =>
  (g > r * 1.12 && g > b * 1.2) ||
  (g > r * 1.02 && g > b * 1.6) ||
  OUTONAIS.some((o) => Math.abs(g / r - o.y / o.x) < 0.012 && Math.abs(b / r - o.z / o.x) < 0.012);

// --- solo
export const solo = {
  uCa: { value: todos((h) => lin(h.a)) },
  uCb: { value: todos((h) => lin(h.b)) },
  uPt: { value: todos((h) => h.p) },
};
export const SOLO_GLSL = `uniform sampler2D uDono; uniform vec3 uCa[${IDS.length}],uCb[${IDS.length}]; uniform int uPt[${IDS.length}]; float gLava=0.,gAgua=0.;
vec2 kR(vec2 p){ return fract(sin(vec2(dot(p,vec2(127.1,311.7)),dot(p,vec2(269.5,183.3))))*43758.5453); }
float kV(vec2 x){ vec2 n=floor(x),f=fract(x); float a=9.,b=9.; for(int j=-1;j<2;j++) for(int i=-1;i<2;i++){ vec2 g=vec2(i,j),r=g+kR(n+g)-f; float d=dot(r,r); if(d<a){b=a;a=d;}else if(d<b)b=d; } return sqrt(b)-sqrt(a); }
vec3 solo(vec2 u,float px,float agua){ vec4 dn=texture2D(uDono,u); int h=int(dn.r*255.+.5),pt=uPt[h]; float lt=dn.g; vec3 ca=uCa[h],cb=uCb[h]; vec2 w=vP.xz; float n1=kN(vec3(w*.32,3.)),n2=kN(vec3(w*1.5,7.)),k=smoothstep(.2,.8,n1*.7+n2*.3),some=smoothstep(.7,1.5,px);
 float an=floor(lt*5.)*.63; float s=dot(w,vec2(cos(an),sin(an)));
 if(pt==1){ float tipo=fract(lt*7.3); k=mix(smoothstep(-.8,.8,sin(s*3.1+n1*2.)),.5,some); k=tipo<.62?.38+.62*k*(.6+.4*n2):.5+.5*n2; k=mix(k,n1,.25); ca*=.9+.18*fract(lt*13.7); cb=mix(cb,ca,.08); }
 else if(pt==2){ float q=.5+.5*sin(w.x*.5+w.y*.9+n1*6.); k=mix(q*q,.5,some*.5); }
 else if(pt==3){ float e=kV(w*.34); k=smoothstep(.02,.02+max(.09,px*.35),e)*(.55+.45*n1); }
 else if(pt==4){ float e=kV(w*.13+n1*.25); gLava=(1.-smoothstep(.015,.05+px*.02,e))*smoothstep(.4,.62,n1); k=n2; ca=mix(ca,vec3(.95,.2,.03),gLava); cb=mix(cb,vec3(.95,.2,.03),gLava); }
 else if(pt==6){ k=smoothstep(.25,.6,n1); }
 else if(pt==7){ float q=fract(vP.y*.62+n1*.9); k=smoothstep(.0,.12,q)*(1.-smoothstep(.45,.6,q))*.85+.1; }
 else if(pt==8){ vec2 g=mat2(.8,.6,-.6,.8)*w; float n3=kN(vec3(g*.62+n1*2.2,11.)),n4=kN(vec3(g*2.7+n3,17.)); k=smoothstep(.12,.92,n1*.35+n3*.4+n4*.25); }
 else if(pt==9){ k=mix(smoothstep(-.35,.35,sin((s+2.2*sin(dot(w,vec2(-sin(an),cos(an)))*.22))*2.4)),.55,some); }
 else if(pt==10){ float q=s/1.15+n1*.5,id=floor(q),f=fract(q),r=fract(lt*5.7+.19*mod(id,2.)); ca=r<.22?vec3(.74,.1,.13):r<.44?vec3(.88,.52,.08):r<.66?vec3(.8,.32,.5):r<.84?vec3(.86,.78,.64):vec3(.42,.2,.55); vec2 g=mat2(.8,.6,-.6,.8)*w; float campo=smoothstep(.5,.58,kN(vec3(g*.17,21.))*.7+n1*.3)*.85; k=smoothstep(.08,.3,f)*(1.-smoothstep(.7,.92,f))*campo*(.75+.35*n2); k=mix(k,.45*campo,some); cb*=.85+.4*n2; }
 vec3 c=mix(cb,ca,k); gAgua=smoothstep(.5-.02-px*.02,.5+.03+px*.02,agua); float praia=smoothstep(.3,.47,agua); bool pir=h==${IDS.indexOf('pirata')}; c=mix(c,h==${IDS.indexOf('laguna')}?vec3(.93,.84,.6):c*.8,praia); return mix(c,mix(pir?vec3(.02,.2,.21):vec3(.16,.62,.6),pir?vec3(.006,.06,.085):vec3(.02,.27,.4),smoothstep(.55,.95,agua))*(.85+.3*n1),gAgua); }`;

// --- plantas e marcos naturais; base em y = 0. O marco natural tem raio 1.
const cone = (r, h, n = 6) => new THREE.ConeGeometry(r, h, n, 1, true),
  cil = (a, b, h, n = 5, open = true) => new THREE.CylinderGeometry(a, b, h, n, 1, open),
  ico = (r, d = 0) => new THREE.IcosahedronGeometry(r, d),
  oct = (r) => new THREE.OctahedronGeometry(r, 0);
function junta(L) {
  return mergeGeometries(
    L.map(([g, c, m, k]) => {
      let h = k ? knead(g, k, 1.7, 3) : g;
      h = h.index ? h.toNonIndexed() : h;
      for (const a of Object.keys(h.attributes)) if (a !== 'position' && a !== 'normal') h.deleteAttribute(a);
      if (m) h.applyMatrix4(m);
      return paint(h, c);
    }),
  );
}
const W = '#ffffff',
  TR = '#6a4a33',
  gira = (n, f) => Array.from({ length: n }, (_, i) => f((i / n) * Math.PI * 2, i)).flat();
const palma = (x, z, h, inc = 0.18, e = 1) => [
  [cil(0.07 * e, 0.12 * e, h, 4), '#9a7650', xf(x + (inc * h) / 2, h / 2, z, 0, 0, -inc)],
  ...gira(7, (a, i) => [
    [
      new THREE.SphereGeometry(1, 5, 3),
      i % 2 ? '#5aa652' : '#418c48',
      xf(x + inc * h, h, z, 0, a).multiply(xf(0.4 * e, -0.05 * e, 0, 0, 0, -0.38, [0.5 * e, 0.07 * e, 0.17 * e])),
    ],
  ]),
];
const cogu = (x, z, h, r, cor = W) => [
  [cil(r * 0.24, r * 0.34, h, 6), '#f3e6cf', xf(x, h / 2, z)],
  [new THREE.SphereGeometry(r, 9, 4, 0, 6.2832, 0, 1.6), cor, xf(x, h - r * 0.12, z, 0, 0, 0, [1, 0.72, 1])],
  ...gira(4, (a) => [[oct(r * 0.13), '#fff6e6', xf(x + Math.cos(a) * r * 0.62, h + r * 0.42, z + Math.sin(a) * r * 0.62)]]),
];
const pinho = (x, z, s, c1 = W, topo) => [
  [cil(0.09 * s, 0.12 * s, 0.5 * s, 4), TR, xf(x, 0.25 * s, z)],
  ...[
    [0.62, 1.1, 0.95],
    [0.46, 1.0, 1.5],
    [0.29, 0.85, 2.0],
  ].flatMap(([r, h, y], i) => [
    [cone(r * s, h * s, 6), c1, xf(x, y * s, z, 0, i)],
    ...(topo ? [[cone(r * s * 0.66, h * s * 0.62, 6), topo, xf(x, (y + h * 0.215) * s, z, 0, i)]] : []),
  ]),
];
const F = {
  arvore: () => [
    [cil(0.1, 0.16, 1, 5), TR, xf(0, 0.45, 0)],
    [ico(0.72), W, xf(0, 1.35, 0), 0.12],
    [ico(0.48), W, xf(0.42, 1.05, 0.15), 0.12],
    [ico(0.5), W, xf(-0.38, 1.1, -0.1), 0.12],
  ],
  pinheiro: () => pinho(0, 0, 0.95),
  pinheiroNeve: () => pinho(0, 0, 0.95, '#4b7f6c', '#f6fafc'),
  palmeira: () => palma(-0.2, 0, 1.9),
  junco: () =>
    gira(5, (a, i) => [
      [
        cone(0.05, 0.9 + (i % 3) * 0.25, 3),
        W,
        xf(Math.cos(a) * 0.2, 0.45, Math.sin(a) * 0.2, Math.sin(a) * 0.2, 0, -Math.cos(a) * 0.2),
      ],
    ]),
  tufo: () =>
    gira(4, (a, i) => [
      [
        cone(0.17, 0.5 + (i % 2) * 0.16, 4),
        W,
        xf(Math.cos(a) * 0.19, 0.24, Math.sin(a) * 0.19, Math.sin(a) * 0.25, 0, -Math.cos(a) * 0.25),
      ],
    ]),
  feixe: () => [[cil(0.42, 0.42, 0.62, 9, false), W, xf(0, 0.38, 0, 0, 0, Math.PI / 2)]],
  rocha: () => [[ico(0.5), W, xf(0, 0.2, 0, 0, 0, 0, [1.1, 0.8, 0.9]), 0.15]],
  espinho: () => [
    [cone(0.28, 1.5, 5), W, xf(0, 0.7, 0, 0.08)],
    [cone(0.2, 0.9, 5), W, xf(0.3, 0.4, 0.1, 0, 0, -0.3)],
  ],
  cacto: () => [
    [cil(0.17, 0.19, 1.4, 6, false), W, xf(0, 0.7, 0)],
    [cil(0.1, 0.1, 0.4, 5), W, xf(0.27, 0.65, 0, 0, 0, Math.PI / 2)],
    [cil(0.1, 0.1, 0.55, 5, false), W, xf(0.45, 0.88, 0)],
    [cil(0.09, 0.09, 0.45, 5, false), W, xf(-0.3, 0.75, 0, 0, 0, 0.5)],
  ],
  cogumelo: () => cogu(0, 0, 0.75, 0.5),
  mesa: () => [
    [cil(0.62, 0.85, 0.5, 7), '#a5442a', xf(0, 0.25, 0)],
    [cil(0.56, 0.62, 0.35, 7), '#e08a55', xf(0, 0.67, 0)],
    [cil(0.52, 0.58, 0.4, 7, false), '#c25a34', xf(0, 1.04, 0)],
  ],
  bambu: () =>
    gira(4, (a, i) => {
      const h = 1.7 + (i % 3) * 0.35,
        x = Math.cos(a) * 0.2,
        z = Math.sin(a) * 0.2;
      return [
        [cil(0.045, 0.055, h, 3), W, xf(x, h / 2, z)],
        [cone(0.26, 0.6, 4), W, xf(x * 1.3, h, z * 1.3, 0.3, a)],
      ];
    }),
  arbusto: () => [
    [ico(0.45), W, xf(0, 0.28, 0), 0.1],
    [ico(0.32), W, xf(0.4, 0.2, 0.12), 0.1],
  ],
  cipreste: () => [
    [cil(0.07, 0.08, 0.3, 4), TR, xf(0, 0.15, 0)],
    [new THREE.SphereGeometry(0.3, 6, 5), W, xf(0, 1.15, 0, 0, 0, 0, [1, 3.3, 1])],
  ],
  bloco: () => [
    [new THREE.BoxGeometry(0.8, 0.55, 0.6), W, xf(0, 0.27, 0, 0, 0.3)],
    [new THREE.BoxGeometry(0.5, 0.42, 0.45), W, xf(0.12, 0.75, 0.02, 0, -0.4)],
  ],
  cristal: () => [
    [oct(0.3), W, xf(0, 0.55, 0, 0.1, 0, 0.1, [1, 2.6, 1])],
    [oct(0.2), W, xf(0.3, 0.3, 0.1, 0, 0, -0.45, [1, 2.4, 1])],
    [oct(0.17), W, xf(-0.25, 0.26, 0.08, 0.2, 0, 0.5, [1, 2.4, 1])],
  ],
  acacia: () => [
    [cil(0.06, 0.1, 1.2, 4), TR, xf(0, 0.6, 0, 0, 0, 0.1)],
    [ico(0.8), W, xf(0, 1.35, 0, 0, 0, 0, [1.15, 0.3, 1.15]), 0.08],
  ],
  barril: () => [
    [cil(0.2, 0.2, 0.3, 8), W, xf(0, 0.16, 0)],
    [cil(0.25, 0.2, 0.24, 8, false), W, xf(0, 0.42, 0, Math.PI)],
    [cil(0.245, 0.245, 0.06, 8), '#3a3a3a', xf(0, 0.3, 0)],
    [cil(0.2, 0.24, 0.5, 8, false), W, xf(0.45, 0.24, 0.1, 0, 0.5, Math.PI / 2)],
  ],
  bau: () => [
    [new THREE.BoxGeometry(0.72, 0.36, 0.46), '#7a4a2a', xf(0, 0.2, 0)],
    [cil(0.23, 0.23, 0.72, 8, false), '#8f5a32', xf(0, 0.52, -0.2, -0.5, 0, Math.PI / 2)],
    [new THREE.BoxGeometry(0.6, 0.12, 0.36), '#f0bd3a', xf(0, 0.42, 0.03)],
    [new THREE.BoxGeometry(0.1, 0.38, 0.48), '#d8a63e', xf(0, 0.2, 0)],
  ],
  seco: () => [
    [cil(0.07, 0.15, 1.1, 5), W, xf(0, 0.52, 0, 0, 0, 0.12)],
    [cone(0.07, 0.8, 4), W, xf(0.22, 1.25, 0, 0, 0, -0.8)],
    [cone(0.06, 0.75, 4), W, xf(-0.35, 1.3, 0.05, 0.2, 0, 0.7)],
    [cone(0.05, 0.6, 4), W, xf(-0.05, 1.35, -0.2, -0.6)],
  ],
  bote: () => [
    [new THREE.SphereGeometry(0.5, 8, 3, 0, 6.2832, 1.57, 1.57), W, xf(0, 0.32, 0, 0, 0, 0, [1.5, 0.6, 0.62])],
    [cil(0.44, 0.44, 0.03, 8, false), '#4a3020', xf(0, 0.25, 0, 0, 0, 0, [1.5, 1, 0.6])],
    [new THREE.BoxGeometry(0.1, 0.05, 0.56), '#d6a566', xf(0.15, 0.32, 0)],
    [new THREE.BoxGeometry(0.1, 0.05, 0.56), '#d6a566', xf(-0.25, 0.32, 0)],
  ],
  // marcos
  naufragio: () => {
    const T = xf(0, 0.12, 0, 0.1, 0.35, 0.2),
      p = (g, c, m, k) => [g, c, T.clone().multiply(m), k],
      pano = (w, h) => {
        const g = new THREE.PlaneGeometry(w, h, 3, 2),
          q = g.attributes.position;
        for (let i = 0; i < q.count; i++) {
          q.setZ(i, 0.16 * (1 - ((2 * q.getX(i)) / w) ** 2));
          if (q.getY(i) < -h * 0.4) q.setY(i, q.getY(i) + (i % 2) * 0.12);
        }
        g.computeVertexNormals();
        const f = g.clone();
        f.scale(-1, 1, 1);
        const ix = g.toNonIndexed(),
          b = ix.clone(),
          P = b.attributes.position;
        for (let i = 0; i < P.count; i += 3) {
          const x = [P.getX(i), P.getY(i), P.getZ(i)];
          P.setXYZ(i, P.getX(i + 1), P.getY(i + 1), P.getZ(i + 1));
          P.setXYZ(i + 1, ...x);
        }
        b.computeVertexNormals();
        return mergeGeometries([ix, b]);
      };
    return [
      p(new THREE.SphereGeometry(0.5, 12, 4, 0, 6.2832, 1.57, 1.57), '#5a3a26', xf(0, 0.42, 0, 0, 0, 0, [1.85, 0.85, 0.72])),
      p(cil(0.47, 0.47, 0.05, 12, false), '#a8743f', xf(0, 0.4, 0, 0, 0, 0, [1.85, 1, 0.72])),
      p(new THREE.BoxGeometry(0.42, 0.34, 0.56), '#6f4629', xf(-0.66, 0.56, 0)),
      p(new THREE.BoxGeometry(0.46, 0.05, 0.62), '#d8a63e', xf(-0.66, 0.74, 0)),
      p(cil(0.025, 0.045, 0.7, 5), '#4a3020', xf(1.05, 0.6, 0, 0, 0, -1.1)),
      p(cil(0.03, 0.05, 1.7, 5), '#4a3020', xf(-0.15, 1.2, 0)),
      p(cil(0.03, 0.05, 1.0, 5), '#4a3020', xf(0.48, 0.85, 0, 0, 0, -0.25)),
      p(pano(0.95, 0.62), '#25282b', xf(-0.15, 1.15, 0.03)),
      p(pano(0.7, 0.42), '#2f3336', xf(-0.15, 1.7, 0.03)),
      p(pano(0.6, 0.45), '#25282b', xf(0.52, 0.98, 0.03, 0, 0, -0.25)),
      p(new THREE.SphereGeometry(0.11, 7, 5), '#f1e8d2', xf(-0.15, 1.2, 0.2, 0, 0, 0, [1, 1, 0.35])),
      ...[-0.6, 0.6].map((a) => p(new THREE.BoxGeometry(0.4, 0.045, 0.03), '#f1e8d2', xf(-0.15, 1.05, 0.2, 0, 0, a))),
      [ico(0.4), '#465254', xf(0.75, 0.08, 0.5), 0.1],
      [ico(0.32), '#5a6667', xf(-0.55, 0.05, 0.6), 0.1],
    ];
  },
  caveira: () => [
    [new THREE.SphereGeometry(0.68, 12, 8), '#b9b9ab', xf(0, 0.92, -0.05, 0, 0, 0, [1, 0.95, 0.98]), 0.07],
    [new THREE.BoxGeometry(0.72, 0.42, 0.62, 2, 1, 2), '#a9aa9d', xf(0, 0.3, 0.2), 0.04],
    ...[-0.26, 0.26].map((x) => [new THREE.SphereGeometry(0.2, 8, 6), '#1d2628', xf(x, 0.92, 0.52, 0, 0, 0, [1, 1.1, 0.6])]),
    [cone(0.1, 0.22, 3), '#1d2628', xf(0, 0.64, 0.6)],
    ...[-0.24, -0.08, 0.08, 0.24].map((x) => [new THREE.BoxGeometry(0.11, 0.2, 0.06), '#e6e2d0', xf(x, 0.36, 0.54)]),
    [ico(0.38), '#4c5859', xf(-0.72, 0.12, 0.2), 0.1],
    [ico(0.34), '#5a6667', xf(0.72, 0.1, 0.1), 0.1],
  ],
  palheiro: () =>
    [
      [0, 0, 1],
      [0.62, 0.35, 0.6],
      [-0.6, 0.3, 0.55],
    ].flatMap(([x, z, s]) => [
      [cil(0.42 * s, 0.4 * s, 0.6 * s, 9), '#dfae45', xf(x, 0.3 * s, z)],
      [cone(0.52 * s, 0.75 * s, 9), '#f0ca66', xf(x, 0.95 * s, z)],
    ]),
  copa: () => [
    [cil(0.1, 0.2, 0.9, 6), '#5b3d2e', xf(0, 0.45, 0)],
    ...[
      [0, 1.2, 0, 0.55],
      [0.48, 1.0, 0.15, 0.42],
      [-0.46, 1.02, -0.05, 0.44],
      [0.05, 1.0, 0.45, 0.4],
      [-0.02, 1.0, -0.46, 0.4],
    ].map(([x, y, z, r]) => [ico(r, 1), W, xf(x, y, z), 0.1]),
  ],
  vulcao: () => [
    [cil(0.3, 1.05, 1.15, 12), '#6b5a56', xf(0, 0.55, 0), 0.07],
    [cil(0.3, 0.12, 0.2, 12), '#2a2426', xf(0, 1.03, 0)],
  ],
  lava: () => [[new THREE.CircleGeometry(0.27, 12).rotateX(-Math.PI / 2), W, xf(0, 1.06, 0)]],
  pico: () =>
    [
      [0, 0, 1],
      [0.55, 0.3, 0.62],
      [-0.58, 0.18, 0.55],
    ].flatMap(([x, z, s]) => [
      [cone(0.62 * s, 1.5 * s, 7), '#7f8fa0', xf(x, 0.75 * s, z), 0.05],
      [cone(0.36 * s, 0.82 * s, 7), '#fbfdff', xf(x, 1.14 * s, z), 0.04],
    ]),
  oasis: () => [
    [new THREE.CircleGeometry(0.85, 16).rotateX(-Math.PI / 2), '#8fb35a', xf(0, 0.07, 0)],
    [new THREE.CircleGeometry(0.6, 16).rotateX(-Math.PI / 2), '#2f9fae', xf(0, 0.1, 0)],
    ...palma(-0.75, 0.1, 1.0, 0.2, 0.55),
    ...palma(0.45, -0.6, 1.2, -0.15, 0.6),
    ...palma(0.5, 0.55, 0.85, 0.2, 0.5),
  ],
  cogumelao: () => [
    ...cogu(0, 0, 1.15, 0.7, '#e0508a'),
    ...cogu(0.68, 0.35, 0.6, 0.36, '#f08a4a'),
    ...cogu(-0.65, 0.3, 0.7, 0.38, '#56bcc0'),
  ],
  mesa_: () => [
    [cil(0.8, 1.05, 0.4, 9), '#9c3f27', xf(0, 0.2, 0), 0.05],
    [cil(0.72, 0.8, 0.3, 9), '#e59460', xf(0, 0.55, 0)],
    [cil(0.66, 0.73, 0.35, 9), '#bd5230', xf(0, 0.87, 0)],
    [cil(0.64, 0.66, 0.16, 9, false), '#e8a06a', xf(0, 1.12, 0)],
  ],
  coqueiral: () => [...palma(-0.3, 0, 1.6, 0.15, 0.8), ...palma(0.3, 0.35, 1.3, 0.25, 0.7), ...palma(0.1, -0.5, 1.4, -0.2, 0.7)],
  ciprestes: () =>
    [
      [-0.5, 0.1, 1],
      [0, -0.2, 1.25],
      [0.5, 0.12, 0.95],
    ].map(([x, z, s]) => [new THREE.SphereGeometry(0.2 * s, 7, 6), '#3f6d48', xf(x, 0.75 * s, z, 0, 0, 0, [1, 3.9, 1])]),
  pinheirao: () => [
    ...pinho(0, 0, 0.85, '#1f4c39'),
    ...pinho(0.55, 0.35, 0.6, '#2d6547'),
    ...pinho(-0.55, 0.25, 0.65, '#28593f'),
  ],
  bambuzal: () =>
    gira(8, (a, i) => {
      const h = 1.3 + (i % 3) * 0.25,
        r = 0.25 + (i % 2) * 0.35,
        x = Math.cos(a) * r,
        z = Math.sin(a) * r;
      return [
        [cil(0.035, 0.045, h, 4), '#a5bf55', xf(x, h / 2, z)],
        [cone(0.22, 0.6, 5), '#6fb04a', xf(x, h, z)],
      ];
    }),
  pedras: () => [
    [new THREE.BoxGeometry(1.3, 0.5, 1.0), '#87939b', xf(0, 0.25, 0, 0, 0.3)],
    [new THREE.BoxGeometry(0.85, 0.5, 0.7), '#a9b3b8', xf(-0.12, 0.75, 0, 0, 0.1)],
    [new THREE.BoxGeometry(0.45, 0.55, 0.45), '#c3cbce', xf(0.05, 1.27, 0, 0, 0.6)],
  ],
  cristalao: () => [
    [oct(0.4), '#8edbe6', xf(0, 0.85, 0, 0.05, 0, 0.08, [1, 2.7, 1])],
    [oct(0.3), '#c99bf2', xf(0.5, 0.5, 0.15, 0, 0, -0.4, [1, 2.4, 1])],
    [oct(0.28), '#f3a3d5', xf(-0.48, 0.48, 0.1, 0.1, 0, 0.42, [1, 2.4, 1])],
    [oct(0.2), '#a9e6e0', xf(0.05, 0.3, 0.55, 0.5, 0, 0, [1, 2.2, 1])],
  ],
  selvao: () => [
    ...palma(0.1, -0.2, 1.7, 0.12, 0.8),
    [ico(0.5, 1), '#0f7a46', xf(-0.45, 0.4, 0.1), 0.1],
    [ico(0.42, 1), '#3fae46', xf(0.45, 0.35, 0.3), 0.1],
    [ico(0.3), '#ec5a3c', xf(0, 0.3, 0.6), 0.08],
  ],
  canteiro: () =>
    gira(6, (a, i) => [
      [cil(0.02, 0.03, 0.7, 3), '#4f9a48', xf(Math.cos(a) * 0.5, 0.35, Math.sin(a) * 0.5)],
      [
        oct(0.24),
        ['#ee4f62', '#f7c236', '#f08ac0'][i % 3],
        xf(Math.cos(a) * 0.5, 0.85, Math.sin(a) * 0.5, 0, 0, 0, [1, 1.35, 1]),
      ],
    ]),
  acacias: () =>
    [
      [-0.4, 0, 1],
      [0.45, 0.25, 0.8],
    ].flatMap(([x, z, s]) => [
      [cil(0.05, 0.09, 1.0 * s, 5), TR, xf(x, 0.5 * s, z)],
      [ico(0.6 * s, 1), '#83923e', xf(x, 1.1 * s, z, 0, 0, 0, [1.1, 0.28, 1.1]), 0.05],
    ]),
};
export const planta = (k) => junta(F[k]()),
  marco = (k) => junta(F[k === 'mesa' ? 'mesa_' : k]());
