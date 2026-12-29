// A vila por dentro: a mesma vila do mapa em detalhe, com um quadro do Bordo na frente de cada prédio.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mats, handmade, paint, knead, ball, lerp, smooth, setDetail } from '../kit.js';
import { Cena, Oclusao, CorFinal, corExata } from '../acabamento.js';
import { veste, HABITATS } from '../habitats.js';
import { monumento, tipoDe } from '../monumentos.js';
import { fazPorte } from './porte.js';
import { fazTerreno } from './terreno.js';
import { fazLugares } from './lugares.js';
import { fazCasas } from './casas.js';
import { fazCenario } from './cenario.js';
import { fazMascotes } from './mascotes.js';
import { fazTelas } from './telas.js';

const FPS = 12,
  PUFF = 7;
const pintada = (w, h, fn) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  fn(c.getContext('2d'));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
};

export function criaCena({ palco, rotulos, dados, bonecos, habitat, noite, livre, vivas = [], ao }) {
  let data = dados;
  const lares = Object.entries(data.harness)
    .sort((a, b) => b[1] - a[1])
    .map(([k]) => k.toLowerCase())
    .filter((k) => bonecos.includes(k));
  for (const h of bonecos) if (!lares.includes(h)) lares.push(h);
  const porte = fazPorte({ porte: data.porte, lares, open: data.total.tasks }),
    terreno = fazTerreno({ porte }),
    lugares = fazLugares({ porte, terreno }),
    casas = fazCasas({ lugares, porte, terreno }),
    cenario = fazCenario({ porte, terreno, casas, lugares }),
    { HARNESSES, Mascot } = fazMascotes({ terreno }),
    { Screen } = fazTelas({ lugares, vivas });
  const { P, K, PORTES } = porte,
    { lot, pad, FLOOR, outline, height } = terreno,
    { PLACES } = lugares,
    small = P < 3;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let morto = false,
    dirty = true,
    fly = null,
    blur = 1,
    focus = null,
    night = noite ? 1 : 0,
    nv = night,
    clock = 0;

  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  const cv = renderer.domElement;
  palco.append(cv);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color();
  scene.fog = new THREE.Fog(0, 66, 130);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  const camera = new THREE.PerspectiveCamera(26, 1, 0.5, 160),
    ctl = new OrbitControls(camera, cv);
  Object.assign(ctl, {
    enableDamping: true,
    dampingFactor: 0.08,
    minDistance: 4,
    maxDistance: 62,
    minPolarAngle: 0.15,
    maxPolarAngle: 1.5,
    zoomToCursor: true,
  });

  // --- vila, terreno e o habitat do território
  const u = { boil: { value: 0 }, sway: { value: 0 }, water: { value: 0 } },
    M = mats(u, 1);
  setDetail(1);
  const village = casas.buildVillage(M);
  scene.add(village.group);
  const terrain = terreno.buildTerrain(M, casas.shades(village.trees));
  scene.add(terrain);
  if (!small) scene.add(terreno.buildWater(u.water));
  const relva = terreno.buildGrass(
    handmade({ scale: [4, 4, 4], bump: 0, mottle: 0.15, rough: 1, sway: u.sway, side: THREE.DoubleSide }),
    casas.blocked(),
  );
  scene.add(relva);
  let cena = null;
  if (HABITATS[habitat]) {
    terrain.traverse((o) => {
      if (o.isMesh && o.geometry.attributes.color && o.material !== M.wood)
        veste(o.geometry.attributes.color, o.material === M.moss ? 1 : 3, habitat);
    });
    village.group.traverse((o) => {
      if (o.isMesh && o.material === M.moss) veste(o.geometry.attributes.color, 2, habitat);
    });
    veste(relva.instanceColor, 1, habitat);
    cena = cenario.tema(habitat, M, village, u.water, data.slug);
    if (cena) {
      scene.add(cena.group);
      cenario.capina(relva, cena.usados);
    }
  }

  // --- os prédios e os quadros do Bordo; tudo aqui é refeito quando os dados mudam
  const procMat = new THREE.MeshStandardMaterial({
    color: '#f1c57a',
    emissive: '#ffa63d',
    emissiveIntensity: 0.4,
  });
  let obra = null;
  function monta() {
    setDetail(1);
    if (obra) {
      scene.remove(obra);
      limpa(obra, new Set([...Object.values(M), procMat]));
    }
    const places = lugares.buildPlaces(M, data);
    obra = places.group;
    const procs = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.075, 10, 8),
      procMat,
      Math.max(1, places.lamps.length),
    );
    procs.count = places.lamps.length;
    places.lamps.forEach((m, i) => procs.setMatrixAt(i, m));
    obra.add(procs);
    const minha = obra;
    places.pics.forEach(({ m, src }) =>
      new THREE.TextureLoader().load(src, (t) => {
        if (morto || obra !== minha) return t.dispose();
        t.colorSpace = THREE.SRGBColorSpace;
        t.anisotropy = 4;
        const a = t.image.width / t.image.height,
          w = Math.min(0.5, 0.66 * a),
          h = w / a,
          p = new THREE.Mesh(
            new THREE.PlaneGeometry(w, h),
            new THREE.MeshStandardMaterial({ map: t, roughness: 1, side: THREE.DoubleSide }),
          );
        p.applyMatrix4(m);
        p.translateY(-h / 2);
        p.castShadow = true;
        minha.add(p);
        dirty = true;
      }),
    );
    scene.add(obra);
    setDetail(2);
    dirty = true;
  }
  monta();
  const screens = Object.fromEntries(Object.keys(PLACES).map((id) => [id, new Screen(id, data, M, scene)]));
  Object.values(screens).forEach((s) => {
    s.onload = () => (dirty = true);
    s.abre = (r) => ao.abre?.(r);
  });
  const hits = (small ? [] : Object.entries(PLACES)).map(([id, { hit: h }]) => {
    const m = new THREE.Mesh(
      new THREE.SphereGeometry(h[3], 10, 8),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    m.position.set(h[0], h[1], h[2]);
    m.userData.place = id;
    scene.add(m);
    return m;
  });
  if (P >= 3) {
    const m = new THREE.Mesh(
        monumento(tipoDe(data), data.slug),
        handmade({ scale: [5, 5, 5], bump: 0.04, mottle: 0.14, rough: 0.82 }),
      ),
      x = -6.4 * K,
      z = -5.6 * K;
    m.position.set(x, height(x, z) + 1.5, z);
    m.scale.setScalar(1.12);
    m.rotation.y = 0.25;
    m.castShadow = m.receiveShadow = true;
    scene.add(m);
  }

  // --- plaquinha de latão e mesa
  {
    const pk = Math.min(1, K * 1.9),
      t = pintada(768, 160, (x) => {
        const g = x.createLinearGradient(0, 0, 768, 160);
        g.addColorStop(0, '#d8ae5c');
        g.addColorStop(0.5, '#f0d190');
        g.addColorStop(1, '#bd8d3d');
        x.fillStyle = g;
        x.fillRect(0, 0, 768, 160);
        x.strokeStyle = '#6b4a1f';
        x.lineWidth = 4;
        x.strokeRect(14, 14, 740, 132);
        x.fillStyle = '#3e2a14';
        x.textAlign = 'center';
        let fs = 64;
        do x.font = `${fs}px Georgia`;
        while (x.measureText(data.name).width > 690 && (fs -= 3) > 20);
        x.fillText(data.name, 384, 82, 700);
        x.font = 'italic 27px Georgia';
        x.fillText(data.subtitle || PORTES[P], 384, 122, 690);
      }),
      m = new THREE.Mesh(
        new THREE.PlaneGeometry(2.45 * pk, 0.51 * pk),
        new THREE.MeshStandardMaterial({ map: t, metalness: 0.45, roughness: 0.42 }),
      );
    m.position.set(
      0,
      FLOOR - 0.38,
      Math.max(...[-0.11, -0.05, 0, 0.05, 0.11].map((a) => (outline(a) + 0.7) * Math.cos(a))) + 0.03,
    );
    scene.add(m);
  }
  const table = new THREE.Mesh(
    new THREE.CircleGeometry(90, 64),
    new THREE.MeshStandardMaterial({ roughness: 0.95, envMapIntensity: 0.3 }),
  );
  table.rotation.x = -Math.PI / 2;
  table.position.y = FLOOR - 0.8;
  table.receiveShadow = true;
  scene.add(table);

  // --- luz de mesa
  const sun = new THREE.DirectionalLight('#fff', 3);
  sun.position.set(-15, 21, 13);
  sun.castShadow = true;
  sun.shadow.mapSize.set(3072, 3072);
  Object.assign(sun.shadow.camera, { left: -18, right: 18, top: 18, bottom: -18, near: 5, far: 60 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.035;
  sun.shadow.radius = 4.5;
  const rim = new THREE.DirectionalLight('#9fc3d8', 0.8);
  rim.position.set(14, 10, -16);
  const hemi = new THREE.HemisphereLight('#fff', '#998', 0.7);
  scene.add(sun, rim, hemi);

  // --- moradores: só os agentes que já trabalharam aqui
  const mascots = Object.keys(HARNESSES)
    .map((id, i) =>
      bonecos.includes(id) && lot[id] && village.homes[id] && pad.praca ? new Mascot(id, M, scene, i) : null,
    )
    .filter(Boolean);
  const homes = mascots.map((m) => {
    const h = village.homes[m.id],
      mat = casas.glassMat(),
      l = m.l,
      light = new THREE.PointLight('#ffab52', 0, 6.5, 1.7);
    light.position.set(l.x + l.dx * 0.95, l.y + 1.0, l.z + l.dz * 0.95);
    scene.add(new THREE.Mesh(mergeGeometries(h.glass), mat), light);
    return { ...h, mat, light, glow: 0 };
  });
  {
    const vivas = new Set(mascots.map((m) => m.id)),
      rest = [
        ...village.glassDim,
        ...Object.entries(village.homes)
          .filter(([k]) => !vivas.has(k))
          .flatMap(([, h]) => h.glass),
      ];
    if (rest.length) scene.add(new THREE.Mesh(mergeGeometries(rest), casas.glassMat()));
  }
  mascots.forEach((m) => {
    m.state = 'idle';
    m.el = document.createElement('button');
    m.el.className = 'vilas-tag';
    m.el.hidden = true;
    m.el.onclick = () => ao.morador?.(m.id);
    rotulos.append(m.el);
  });

  // --- lanternas, fumaça e fogueira
  const lampMat = new THREE.MeshStandardMaterial({
      color: '#f1c57a',
      emissive: '#ffa63d',
      emissiveIntensity: 0,
    }),
    lamps = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.068, 10, 8),
      lampMat,
      Math.max(1, village.lanterns.length),
    );
  lamps.count = village.lanterns.length;
  village.lanterns.forEach((p, i) => lamps.setMatrixAt(i, new THREE.Matrix4().makeTranslation(p)));
  scene.add(lamps);
  const haloMat = new THREE.SpriteMaterial({
    map: pintada(128, 128, (x) => {
      const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
      g.addColorStop(0, 'rgba(255,190,100,.75)');
      g.addColorStop(0.25, 'rgba(255,160,70,.28)');
      g.addColorStop(1, 'rgba(255,140,50,0)');
      x.fillStyle = g;
      x.fillRect(0, 0, 128, 128);
    }),
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    opacity: 0,
  });
  village.lanterns.forEach((p) => {
    const s = new THREE.Sprite(haloMat);
    s.position.copy(p);
    s.scale.setScalar(1.5);
    scene.add(s);
  });
  const puffG = paint(knead(ball(0.17, 4), 0.045, 5, 3), '#fffaf0'),
    puffM = handmade({
      scale: [9, 9, 9],
      bump: 0.05,
      mottle: 0.05,
      rough: 1,
      emissive: '#6d675c',
      emissiveIntensity: 0.35,
    });
  const smoke = homes.map(() => {
    const s = new THREE.InstancedMesh(puffG, puffM, PUFF);
    s.castShadow = true;
    s.frustumCulled = false;
    scene.add(s);
    return s;
  });
  const flames = village.fire
    ? [0, 1, 2, 3].map((i) => {
        const f = new THREE.Mesh(
          new THREE.ConeGeometry(0.13 - i * 0.015, 0.5 - i * 0.05, 7),
          new THREE.MeshStandardMaterial({
            color: ['#e8743b', '#f0a03c', '#f6c65a', '#e8743b'][i],
            emissive: ['#e0561f', '#f08a20', '#f6b040', '#e0561f'][i],
            emissiveIntensity: 1.1,
          }),
        );
        f.position
          .copy(village.fire)
          .add(new THREE.Vector3(Math.cos(i * 1.8) * 0.11, 0.14, Math.sin(i * 1.8) * 0.11));
        scene.add(f);
        return f;
      })
    : [];
  const fireLight = new THREE.PointLight('#ff8b3a', 0, 7, 1.6);
  if (village.fire) fireLight.position.copy(village.fire).add(new THREE.Vector3(0, 0.7, 0));
  const oakLight = new THREE.PointLight('#ffb763', 0, 9, 1.5);
  oakLight.position.set(0, P === 4 ? 9.4 : P === 3 ? 8.1 : 4.6, -1.7 * K);
  scene.add(fireLight, oakLight);

  // --- pós: desfoque de miniatura, grão e vinheta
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
      uniforms: {
        tDiffuse: { value: null },
        uPx: { value: new THREE.Vector2() },
        uFocus: { value: 0.5 },
        uAmt: { value: 1 },
        uV: { value: h ? 0 : 1 },
      },
      vertexShader:
        'varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: `varying vec2 v;uniform sampler2D tDiffuse;uniform vec2 uPx;uniform float uFocus,uAmt,uV;void main(){float b=smoothstep(.2,.62,abs(v.y-uFocus))*uAmt;vec4 c=vec4(0);float w=0.;for(int i=-7;i<=7;i++){float f=float(i),g=exp(-f*f/22.);c+=texture2D(tDiffuse,v+uPx*f*b)*g;w+=g;}c/=w;
  if(uV>.5){vec2 d=v-.5;c.rgb*=1.-dot(d,d)*.42;c.rgb+=(fract(sin(dot(v,vec2(12.9,78.2)))*43758.5)-.5)*.014;}gl_FragColor=c;}`,
    });
  const tH = tilt(true),
    tV = tilt(false);
  comp.addPass(tH);
  comp.addPass(tV);

  // --- câmera
  function voa(p, t, b, ja) {
    if (ja || reduced) {
      camera.position.copy(p);
      ctl.target.copy(t);
      blur = b;
      ctl.update();
      fly = null;
    } else fly = { k: 0, p0: camera.position.clone(), t0: ctl.target.clone(), b0: blur, p, t, b };
    dirty = true;
  }
  /** Pedaço do palco sem barra nem painel por cima, em frações da tela. */
  function vista() {
    const L = palco.clientWidth || 1,
      A = palco.clientHeight || 1,
      [l, t, r, b] = livre();
    return { L, A, fx: (r - l) / L, fy: (b - t) / A, x: L / 2 - (l + r) / 2, y: A / 2 - (t + b) / 2 };
  }
  const desvio = { x: 0, y: 0 };
  /** Centra a cena no pedaço à vista; quando o painel abre, a câmera desliza em vez de saltar. */
  function centra(dt) {
    const v = vista(),
      x = v.x - desvio.x,
      y = v.y - desvio.y;
    if (dt && Math.abs(x) + Math.abs(y) < 0.4) return;
    const k = !dt || reduced ? 1 : 1 - Math.exp(-dt * 6);
    desvio.x += x * k;
    desvio.y += y * k;
    camera.setViewOffset(v.L, v.A, desvio.x, desvio.y, v.L, v.A);
    dirty = true;
  }
  function geral(ja) {
    const v = vista(),
      f = [0.34, 0.5, 0.67, 0.89, 1][P],
      asp = Math.max(1, (cena ? 1.7 : 1.45) / ((camera.aspect * v.fx) / v.fy)) / Math.min(1, v.fy * 1.08),
      t = new THREE.Vector3(cena ? 1.3 * K : 0, [0.1, 0.6, 0.8, 1, 1][P], 0.4 * K),
      p = new THREE.Vector3(5 * f, 19 * f, 47 * f).multiplyScalar(asp * 0.94).add(t);
    voa(p, t, 1.1, ja);
  }
  /** O quadro no centro, do maior tamanho que cabe. */
  let visto = null;
  function chega(id, ja) {
    const s = screens[id],
      p = s.p,
      v = (visto = vista()),
      d = Math.max(2.5 / (0.4617 * v.fy), 3.05 / (0.4617 * camera.aspect * v.fx)),
      t = s.far.clone();
    t.y += 0.06;
    // com interface de verdade no papel, a câmera olha bem de frente: o texto não entorta
    if (s.viva) ctl.maxPolarAngle = Math.PI / 2;
    voa(
      t.clone().add(new THREE.Vector3(Math.sin(p.rot) * d, s.viva ? 0 : 0.35, Math.cos(p.rot) * d)),
      t,
      s.viva ? 0 : 0.12,
      ja,
    );
  }
  function foca(id, ja) {
    if (id === focus && !ja) return;
    if (focus) screens[focus].focus(false);
    // vila pequena tem um quadro só, que troca de painel
    if (small)
      for (const [k, s] of Object.entries(screens)) {
        const on = k === (id || 'projeto');
        s.g.visible = s.post.visible = on;
        if (on && focus && id) {
          s.k = 1;
          s.pose();
        }
      }
    focus = id;
    if (id) {
      screens[id].focus(true);
      chega(id, ja);
    } else geral(ja);
    fala();
  }
  const fala = () => ao.fala?.(focus ? screens[focus].speak : '');

  // --- ponteiro
  const ray = new THREE.Raycaster(),
    ptr = new THREE.Vector2();
  let down = null;
  function pick(e) {
    const b = cv.getBoundingClientRect();
    ptr.set(((e.clientX - b.left) / b.width) * 2 - 1, 1 - ((e.clientY - b.top) / b.height) * 2);
    ray.setFromCamera(ptr, camera);
    return (
      (focus && ray.intersectObject(screens[focus].mesh)[0]) ||
      ray.intersectObjects([
        ...Object.values(screens)
          .filter((s) => s.g.visible)
          .map((s) => s.mesh),
        ...hits,
      ])[0]
    );
  }
  cv.addEventListener('pointermove', (e) => {
    if (e.buttons) return;
    const h = pick(e),
      s = h?.object.userData.screen,
      f = focus && screens[focus];
    let on = !!h;
    if (f) {
      if (s === f) on = f.move(h.uv);
      else if (f.hover >= 0) {
        f.hover = -1;
        f.draw();
      }
      dirty = true;
    }
    cv.style.cursor = on ? 'pointer' : 'grab';
  });
  cv.addEventListener('pointerdown', (e) => {
    down = [e.clientX, e.clientY];
    fly = null;
  });
  cv.addEventListener('pointerup', (e) => {
    if (e.button || !down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
    const h = pick(e);
    if (!h) return;
    const s = h.object.userData.screen,
      id = small && !focus ? 'projeto' : s ? s.id : h.object.userData.place;
    if (id !== focus) ao.area?.(id);
    else if (s) {
      s.click(h.uv);
      fala();
      dirty = true;
    }
  });
  cv.addEventListener(
    'wheel',
    (e) => {
      const s = focus && screens[focus];
      if (s && s.view === 'list' && pick(e)?.object === s.mesh) {
        e.preventDefault();
        e.stopImmediatePropagation();
        s.wheel(e.deltaY * (e.deltaMode ? 30 : 1.4));
        dirty = true;
      } else fly = null;
    },
    { capture: true, passive: false },
  );
  ctl.addEventListener('change', () => {
    dirty = true;
    mexeu = clock;
  });

  // --- luz do dia e da noite
  const cA = new THREE.Color(),
    cB = new THREE.Color(),
    mix = (a, b) => cA.set(a).lerp(cB.set(b), nv);
  function clima() {
    const busy = mascots.some((m) => m.state === 'work');
    scene.background.copy(mix('#ecd2a4', '#1b2a36'));
    scene.fog.color.copy(scene.background);
    table.material.color.copy(mix('#dcbd8b', '#2b3a40'));
    sun.color.copy(mix('#ffe6bf', '#8fb0dc'));
    sun.intensity = lerp(3.9, 0.95, nv);
    rim.color.copy(mix('#b4d2dc', '#6f8fc4'));
    rim.intensity = lerp(0.9, 0.7, nv);
    hemi.color.copy(mix('#fff6e4', '#5d7698'));
    hemi.groundColor.copy(mix('#a08f6d', '#2a3238'));
    hemi.intensity = lerp(0.75, 0.42, nv);
    scene.environmentIntensity = lerp(0.38, 0.13, nv);
    cor.material.uniforms.uExp.value = lerp(0.92, 1.25, nv);
    cor.material.uniforms.uNoite.value = nv;
    procMat.emissiveIntensity = lerp(0.5, 3, nv);
    Object.values(screens).forEach((s) => s.mat.color.setScalar(lerp(1, s.want ? 0.85 : 0.5, nv)));
    lampMat.emissiveIntensity = lerp(0.15, busy ? 2.6 : 0.7, nv);
    haloMat.opacity = nv * (busy ? 0.8 : 0.25);
    oakLight.intensity = small ? 0 : nv * (busy ? 16 : 4);
    bloom.strength = nv * 0.32;
    bloom.enabled = nv > 0.02;
  }

  // --- movimento, a 12 quadros por segundo
  const mtx = new THREE.Matrix4(),
    v3 = new THREE.Vector3(),
    esc = new THREE.Vector3(),
    one = new THREE.Quaternion();
  function passo(t) {
    u.boil.value = Math.floor(t * 4) % 3;
    u.sway.value = t * 1.3;
    u.water.value = t * 1.4;
    mascots.forEach((m, i) => {
      m.update(t, camera);
      const h = homes[i],
        on = m.state === 'work' ? 1 : m.state === 'rest' ? 0.35 : 0;
      h.glow = lerp(h.glow, on, 0.18);
      h.mat.emissiveIntensity = h.glow * lerp(0.9, 2.7, nv);
      h.light.intensity = h.glow * nv * 9;
      for (let k = 0; k < PUFF; k++) {
        const c = (t * 0.17 + k / PUFF + i * 0.21) % 1,
          s = h.glow > 0.6 ? smooth(0, 0.15, c) * (1 - smooth(0.7, 1, c)) * (0.45 + c * 1.3) : 0;
        v3.set(
          h.smoke.x + Math.sin(c * 5 + k) * 0.14 + c * (m.id === 'hermes' ? 1.7 : 0.65),
          h.smoke.y + c * 2.3,
          h.smoke.z + Math.cos(c * 4 + k * 2) * 0.12,
        );
        smoke[i].setMatrixAt(k, mtx.compose(v3, one, esc.set(s, s * 0.86, s)));
      }
      smoke[i].instanceMatrix.needsUpdate = true;
      smoke[i].visible = !focus;
    });
    cena?.step(t);
    if (village.sails && mascots.some((m) => m.state === 'work')) village.sails.rotation.z = t * 0.55;
    const fire = mascots.some((m) => m.state === 'idle');
    flames.forEach((f, i) => {
      f.visible = fire;
      f.scale.set(1, 0.8 + Math.abs(Math.sin(t * 7 + i * 2)) * 0.5, 1);
      f.rotation.z = Math.sin(t * 5 + i) * 0.16;
    });
    fireLight.intensity = fire ? lerp(1.2, 13, nv) * (0.9 + Math.sin(t * 9) * 0.1) : 0;
  }
  const w = new THREE.Vector3();
  function etiquetas() {
    const L = palco.clientWidth,
      A = palco.clientHeight;
    const postas = [];
    for (const m of mascots) {
      w.copy(m.pos).project(camera);
      const on = !focus && m.dito && w.z < 1 && Math.abs(w.x) < 0.98 && Math.abs(w.y) < 0.98;
      m.el.hidden = !on;
      if (on) postas.push({ m, x: (w.x * 0.5 + 0.5) * L, y: (-w.y * 0.5 + 0.5) * A });
    }
    // quem está embaixo fica no lugar; as etiquetas que se encostam sobem em pilha
    postas.sort((p, q) => q.y - p.y);
    postas.forEach((p, i) => {
      p.m.larg ||= p.m.el.offsetWidth;
      for (const q of postas.slice(0, i))
        if (Math.abs(p.x - q.x) < (p.m.larg + q.m.larg) / 2 + 4 && p.y > q.y - 26) p.y = q.y - 26;
      p.m.el.style.transform = `translate(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px) translate(-50%,-100%)`;
    });
  }
  // --- a interface do Bordo pousada no papel do quadro
  const CANTOS = [
    [-0.6, 0.4125],
    [0.6, 0.4125],
    [0.6, -0.4125],
    [-0.6, -0.4125],
  ];
  let posta = '';
  function folha() {
    const s = focus && screens[focus];
    if (!s || !s.viva) {
      if (posta) ao.folha?.(null);
      posta = '';
      return;
    }
    const L = palco.clientWidth,
      A = palco.clientHeight;
    s.mesh.updateWorldMatrix(true, false);
    let atras = false;
    const cantos = CANTOS.map(([x, y]) => {
      w.set(x, y, 0).applyMatrix4(s.mesh.matrixWorld).project(camera);
      if (w.z > 1) atras = true;
      return [(w.x * 0.5 + 0.5) * L, (-w.y * 0.5 + 0.5) * A];
    });
    // de costas, os cantos trocam de lado
    if (cantos[1][0] <= cantos[0][0]) atras = true;
    const f = { cantos, k: atras ? 0 : s.k, parada: !fly && s.k === 1 },
      chave = JSON.stringify(f, (_, v) => (typeof v === 'number' ? +v.toFixed(2) : v));
    if (chave === posta) return;
    posta = chave;
    ao.folha?.(f);
  }
  function tamanho() {
    const L = palco.clientWidth || 1,
      A = palco.clientHeight || 1;
    camera.aspect = L / A;
    centra(0);
    camera.updateProjectionMatrix();
    renderer.setSize(L, A);
    comp.setPixelRatio(renderer.getPixelRatio());
    comp.setSize(L, A);
    tH.uniforms.uPx.value.set(0.62 / L, 0);
    tV.uniforms.uPx.value.set(0, 0.62 / A);
    dirty = true;
  }
  let ajuste;
  const olheiro = new ResizeObserver(() => {
    tamanho();
    clearTimeout(ajuste);
    // o painel abre ao lado: a câmera recentra o quadro no espaço que sobrou
    ajuste = setTimeout(() => (focus ? chega(focus) : geral()), 60);
  });

  let last = -1,
    prev = performance.now(),
    raf = 0;
  // em movimento o olho não lê detalhe: menos pixels enquanto a câmera anda, todos quando ela para
  const CHEIO = Math.min(devicePixelRatio, 2);
  let mexeu = -1;
  function nitidez() {
    const d = fly || clock - mexeu < 0.25 ? Math.min(CHEIO, 1.25) : CHEIO;
    if (d === renderer.getPixelRatio()) return;
    renderer.setPixelRatio(d);
    tamanho();
  }
  /** Diante do quadro aberto nada fica na frente: telhado ou folha no caminho é cortado na chegada. */
  const PERTO = camera.near;
  function livraFrente() {
    const chegou = focus ? (fly ? smooth(0.5, 1, fly.k) : 1) : 0,
      n = lerp(PERTO, Math.max(PERTO, camera.position.distanceTo(ctl.target) - 0.9), chegou);
    if (Math.abs(n - camera.near) < 0.001) return;
    camera.near = n;
    camera.updateProjectionMatrix();
  }
  function frame(dt) {
    clock += dt;
    nitidez();
    // algo abriu ou fechou ao lado: o quadro volta a caber inteiro no espaço à vista
    if (focus && visto && !fly) {
      const v = vista();
      if (Math.abs(v.fx - visto.fx) + Math.abs(v.fy - visto.fy) > 0.02) chega(focus);
    }
    centra(dt);
    if (fly) {
      fly.k = Math.min(1, fly.k + dt / 1.1);
      const e = smooth(0, 1, fly.k);
      camera.position.lerpVectors(fly.p0, fly.p, e);
      ctl.target.lerpVectors(fly.t0, fly.t, e);
      blur = lerp(fly.b0, fly.b, e);
      if (fly.k >= 1) {
        fly = null;
        if (!(focus && screens[focus].viva)) ctl.maxPolarAngle = 1.5;
      }
      dirty = true;
    }
    for (const s of Object.values(screens)) if (s.step(reduced ? 1 : dt)) dirty = true;
    ctl.update();
    if (Math.abs(nv - night) > 0.002) {
      nv = lerp(nv, night, 1 - Math.exp(-dt * 3));
      dirty = true;
    } else nv = night;
    const tick = Math.floor(clock * (reduced ? 1 : FPS));
    if (tick !== last) {
      last = tick;
      clima();
      passo(reduced ? 1.3 : tick / FPS);
      renderer.shadowMap.needsUpdate = true;
      dirty = true;
    }
    if (!dirty) return;
    dirty = false;
    livraFrente();
    w.copy(ctl.target).project(camera);
    tH.uniforms.uFocus.value = tV.uniforms.uFocus.value = w.y * 0.5 + 0.5;
    tH.uniforms.uAmt.value = tV.uniforms.uAmt.value = blur;
    comp.render();
    etiquetas();
    folha();
  }
  const loop = (now) => {
    if (morto) return;
    raf = requestAnimationFrame(loop);
    const dt = Math.min(0.1, Math.max(0, (now - prev) / 1000));
    prev = now;
    frame(dt);
  };
  tamanho();
  foca(null, true);
  olheiro.observe(palco);
  raf = requestAnimationFrame(loop);

  function limpa(raiz, fica = new Set()) {
    raiz.traverse((o) => {
      o.geometry?.dispose();
      if (o.isInstancedMesh) o.dispose();
      for (const m of [].concat(o.material || []))
        if (!fica.has(m)) {
          m.map?.dispose();
          m.dispose();
        }
    });
  }
  const marca = (a) => screens[focus]?.[a];
  return {
    atualiza(r) {
      data = r;
      monta();
      Object.values(screens).forEach((s) => s.troca(r));
      fala();
    },
    moradores(l) {
      for (const m of mascots) {
        const x = l.find((q) => q.h === m.id);
        if (!x) continue;
        m.dito = true;
        m.set(x.faz, last / FPS);
        m.threads = Math.min(5, x.n);
        m.el.className = 'vilas-tag' + (x.faz === 'work' ? ' viva' : x.e ? '' : ' quieta');
        m.el.title = x.texto;
        const s = document.createElement('span'),
          p = document.createElement('span'),
          i = document.createElement('i'),
          n = document.createElement('span');
        s.className = 'vilas-miolo';
        p.className = 'vilas-pts';
        i.className = 'e-' + (x.e ?? 'descansa');
        i.style.setProperty('--c', m.info.color);
        n.textContent = m.info.name;
        p.append(i);
        s.append(p, n);
        if (x.n > 1) {
          const e = document.createElement('em');
          e.textContent = x.n;
          s.append(e);
        }
        m.el.replaceChildren(s);
        m.larg = 0;
      }
      dirty = true;
    },
    foca,
    /** O painel ao lado abriu ou fechou: o quadro se ajeita no espaço à vista. */
    ajusta() {
      if (focus) chega(focus);
      else geral();
    },
    volta() {
      const v = !!marca('back') && screens[focus].back();
      if (v) fala();
      dirty = true;
      return v;
    },
    seta(d) {
      if (!focus) return;
      screens[focus].arrow(d);
      fala();
      dirty = true;
    },
    entra() {
      if (!focus) return;
      screens[focus].enter();
      fala();
      dirty = true;
    },
    noite(n) {
      night = n ? 1 : 0;
      dirty = true;
    },
    fim() {
      morto = true;
      cancelAnimationFrame(raf);
      clearTimeout(ajuste);
      olheiro.disconnect();
      ctl.dispose();
      limpa(scene);
      scene.environment.dispose();
      pmrem.dispose();
      comp.passes.forEach((p) => p.dispose?.());
      comp.dispose();
      rt.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      cv.remove();
      mascots.forEach((m) => m.el.remove());
    },
    raioX: () => ({ comp, scene, camera, ctl, screens, mascots, renderer, frame }),
  };
}
