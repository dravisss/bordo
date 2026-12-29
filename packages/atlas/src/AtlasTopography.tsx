import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import type { MemoryEdge, MemoryFact, Project, SessionRecord, TaskItem } from '@bordo/domain';
import type { ConstellationRecord, GraphResult, Relation } from './original/types';
import type { Filters } from './original/model';
import type { Lens } from './original/state';
import {
  buildTopographyScene,
  computeTopoMetric,
  settlementTierLabel,
  type TopoMetric,
  type TopoProject,
  type TopoProvince,
} from './topographyModel';

export interface AtlasTopographyProps {
  graph: GraphResult;
  projects: Project[];
  sessions: SessionRecord[];
  tasks: TaskItem[];
  memoryFacts: MemoryFact[];
  memoryEdges: MemoryEdge[];
  constellations: Array<{ tag: string; name: string; state: string }>;
  relations: Relation[];
  lens: Lens;
  entity: string | null;
  focus: string | null;
  filters: Filters;
  hits: Set<string> | null;
  onEntity: (id: string | null) => void;
  onFocus: (tag: string | null) => void;
  onMoveProjectRegion?: (project: TopoProject, target: TopoProvince) => Promise<void> | void;
}

const STORAGE_KEY = 'bordo:atlas-topo:region-overrides:v1';
const GRID_SEG = 240;
const MAX_HILL_H = 13.8;

type ThemeMode = 'diorama' | 'noturno';

function detectDarkMode(): boolean {
  if (typeof document === 'undefined') return false;
  const el = document.documentElement;
  return el.getAttribute('data-theme') === 'dark' || el.classList.contains('dark');
}

const PALETTES = {
  diorama: {
    bg: '#d4dfd7',
    isDark: 0.0,
    cWater: '#cad8cf',
    cShore: '#e8e5d8',
    cMeadow: '#f1efe4',
    cMoss: '#84a693',
    cCliff: '#b9aa90',
    cSummit: '#d69072',
    cInk: '#24302b',
    cCoastInk: '#315c4c',
    cMist: '#d8e3db',
    hemiSky: '#fffdf7',
    hemiGround: '#889e90',
    hemiInt: 0.86,
    sunColor: '#fff4de',
    sunInt: 0.96,
    rimColor: '#9ab7aa',
    rimInt: 0.3,
    wallLight: '#f6f3e8',
    wallMid: '#e8e4d6',
    wallWarm: '#eee2d1',
    plinth: '#dfd8c8',
    roofHot: '#be6f50',
    roofWarm: '#346351',
    roofCool: '#6c8078',
    roofDormant: '#a7b0a9',
    inkEdge: '#26312d',
    inkEdgeOpacity: 0.42,
    windowLitColor: '#f7ca6c',
    windowLitEmissive: '#e09830',
    windowLitInt: 0.48,
    treeA: '#43735f',
    treeB: '#5d8c76',
    treeC: '#315c4c',
    treeTrunk: '#655444',
    roadColor: '#9a8e78',
    decalTitle: 'rgba(36, 74, 60, 0.86)',
    decalSub: 'rgba(83, 97, 90, 0.78)',
    trailDeclared: '#be6f50',
    trailDerived: '#315c4c',
    trailGraphiti: '#9a6a12',
    trailActive: '#d77e5c',
    mmProvinceFill: 'rgba(247, 246, 240, 0.92)',
    mmProvinceSel: 'rgba(190, 111, 80, 0.30)',
    mmProvinceStroke: 'rgba(49, 92, 76, 0.50)',
    mmReticle: 'rgba(38, 49, 45, 0.80)',
    mmDots: { hot: '#be6f50', warm: '#315c4c', cool: '#687c74', dormant: '#a3ada7', selected: '#d77e5c' },
  },
  noturno: {
    bg: '#121715',
    isDark: 1.0,
    cWater: '#0f1412',
    cShore: '#1a2420',
    cMeadow: '#1e2c27',
    cMoss: '#2e4e42',
    cCliff: '#2d3733',
    cSummit: '#7a4b39',
    cInk: '#86c9b0',
    cCoastInk: '#4d8d75',
    cMist: '#131917',
    hemiSky: '#58786d',
    hemiGround: '#0a0e0c',
    hemiInt: 0.66,
    sunColor: '#ffe7c4',
    sunInt: 0.88,
    rimColor: '#3e7a64',
    rimInt: 0.44,
    wallLight: '#2c3b35',
    wallMid: '#23312c',
    wallWarm: '#343b35',
    plinth: '#273630',
    roofHot: '#de8d6b',
    roofWarm: '#3e7a64',
    roofCool: '#4d635b',
    roofDormant: '#2a3430',
    inkEdge: '#86c9b0',
    inkEdgeOpacity: 0.3,
    windowLitColor: '#ffe594',
    windowLitEmissive: '#e5b654',
    windowLitInt: 1.45,
    treeA: '#2a5243',
    treeB: '#386b58',
    treeC: '#214236',
    treeTrunk: '#3a332b',
    roadColor: '#4c665b',
    decalTitle: 'rgba(134, 201, 176, 0.84)',
    decalSub: 'rgba(145, 168, 160, 0.66)',
    trailDeclared: '#e69a7a',
    trailDerived: '#86c9b0',
    trailGraphiti: '#e5b654',
    trailActive: '#f5ad85',
    mmProvinceFill: 'rgba(28, 41, 36, 0.94)',
    mmProvinceSel: 'rgba(222, 141, 107, 0.34)',
    mmProvinceStroke: 'rgba(134, 201, 176, 0.46)',
    mmReticle: 'rgba(233, 239, 233, 0.85)',
    mmDots: { hot: '#de8d6b', warm: '#3e7a64', cool: '#6c877d', dormant: '#4b5954', selected: '#f5ad85' },
  },
} as const;

function hash2(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}
function noise2(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy);
  const b = hash2(ix + 1, iy);
  const c = hash2(ix, iy + 1);
  const d = hash2(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}
function fbm(x: number, y: number): number {
  let v = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < 3; i++) {
    v += amp * (noise2(x * freq, y * freq) - 0.5);
    freq *= 2.08;
    amp *= 0.48;
  }
  return v;
}
function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}
function hashSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return (h % 10000) / 10000;
}
function seededRand(seed: number, step: number): number {
  const x = Math.sin(seed * 913.7 + step * 127.1) * 43758.5453;
  return x - Math.floor(x);
}

function makeGableRoofGeo(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-0.56, 0);
  shape.lineTo(0.56, 0);
  shape.lineTo(0, 0.48);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: 1.12, bevelEnabled: false });
  geo.translate(0, 0, -0.56);
  return geo;
}

function makeFacadeTexture(baseHex: string, inkHex: string, isLit: boolean, isDark: boolean): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 140; i++) {
      ctx.fillStyle = isDark ? 'rgba(255,255,255,0.018)' : 'rgba(38,49,45,0.022)';
      ctx.fillRect(Math.random() * 128, Math.random() * 128, 12 + Math.random() * 16, 8 + Math.random() * 12);
    }
    ctx.fillStyle = isDark ? 'rgba(134,201,176,0.12)' : 'rgba(38,49,45,0.09)';
    ctx.fillRect(0, 0, 128, 7);
    ctx.fillRect(0, 114, 128, 14);
    const cols = [20, 56, 92];
    const rows = [24, 68];
    for (const x of cols) {
      for (const y of rows) {
        ctx.fillStyle = isLit ? (isDark ? '#ffe38f' : '#f2c15e') : isDark ? '#151d1a' : '#586760';
        ctx.fillRect(x, y, 16, 24);
        ctx.strokeStyle = inkHex;
        ctx.lineWidth = 2;
        ctx.strokeRect(x, y, 16, 24);
        ctx.beginPath();
        ctx.moveTo(x + 8, y);
        ctx.lineTo(x + 8, y + 24);
        ctx.moveTo(x, y + 12);
        ctx.lineTo(x + 16, y + 12);
        ctx.stroke();
      }
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeGlowTex(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
    g.addColorStop(0, 'rgba(235, 178, 88, 0.72)');
    g.addColorStop(0.45, 'rgba(222, 141, 107, 0.25)');
    g.addColorStop(1, 'rgba(222, 141, 107, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeProvinceDecal(name: string, subtext: string, titleColor: string, subColor: string): THREE.Mesh {
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 640, 128);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = titleColor;
    ctx.font = '600 28px ui-monospace, SF Mono, Menlo, monospace';
    const upper = name.toUpperCase();
    ctx.fillText(upper.length > 34 ? `${upper.slice(0, 32)}…` : upper, 320, 46);
    ctx.fillStyle = subColor;
    ctx.font = '500 20px ui-monospace, SF Mono, Menlo, monospace';
    ctx.fillText(subtext, 320, 84);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false });
  const geo = new THREE.PlaneGeometry(34, 6.8);
  geo.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.userData = { ownMat: true };
  return mesh;
}

function createWatercolorShader(T: (typeof PALETTES)[ThemeMode]): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uIsDark: { value: T.isDark },
      uMaxH: { value: MAX_HILL_H + 3.0 },
      uLightDir: { value: new THREE.Vector3(-0.62, 0.68, -0.38).normalize() },
      uWater: { value: new THREE.Color(T.cWater) },
      uShore: { value: new THREE.Color(T.cShore) },
      uMeadow: { value: new THREE.Color(T.cMeadow) },
      uMoss: { value: new THREE.Color(T.cMoss) },
      uCliff: { value: new THREE.Color(T.cCliff) },
      uSummit: { value: new THREE.Color(T.cSummit) },
      uInk: { value: new THREE.Color(T.cInk) },
      uCoastInk: { value: new THREE.Color(T.cCoastInk) },
      uMist: { value: new THREE.Color(T.cMist) },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying float vHeight;
      void main() {
        vHeight = position.y;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uIsDark;
      uniform float uMaxH;
      uniform vec3 uLightDir;
      uniform vec3 uWater, uShore, uMeadow, uMoss, uCliff, uSummit, uInk, uCoastInk, uMist;

      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying float vHeight;

      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
      float vnoise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }
      float fbm2(vec2 p) {
        return 0.55 * vnoise(p) + 0.30 * vnoise(p * 2.13 + vec2(4.1, 1.7)) + 0.15 * vnoise(p * 4.31 - vec2(2.3, 6.2));
      }

      void main() {
        vec3 n = normalize(vWorldNormal);
        if (n.y < 0.0) n = -n;
        float slope = 1.0 - n.y;
        float wash = fbm2(vWorldPos.xz * 0.055);
        float paperGrain = vnoise(vWorldPos.xz * 1.45) * 0.65 + vnoise(vWorldPos.xz * 3.8) * 0.35;
        float hWobble = vHeight + (wash - 0.5) * 0.65;

        vec3 col = mix(uWater, uShore, smoothstep(0.32, 0.85, hWobble));
        col = mix(col, uMeadow, smoothstep(0.85, 2.2, hWobble));
        col = mix(col, uMoss, smoothstep(2.4, 7.2, hWobble) * (0.65 + 0.35 * wash));
        col = mix(col, uSummit, smoothstep(7.8, 13.5, hWobble) * (0.68 + 0.32 * wash));

        float cliffMask = smoothstep(0.18, 0.42, slope) * smoothstep(1.2, 3.0, vHeight);
        col = mix(col, uCliff, cliffMask * 0.70);

        col *= (0.93 + 0.13 * wash);
        col += (paperGrain - 0.5) * (uIsDark > 0.5 ? 0.025 : 0.042);

        float ndotl = dot(n, uLightDir);
        col *= mix(0.76, 1.06, smoothstep(-0.35, 0.85, ndotl));

        // Fine pen-and-ink engraving hatching on shaded slopes
        float shadeZone = (1.0 - smoothstep(-0.18, 0.36, ndotl)) * smoothstep(0.95, 2.3, vHeight);
        if (shadeZone > 0.02) {
          float wob = (wash - 0.5) * 2.2;
          float stroke1 = smoothstep(0.76, 0.96, sin(((vWorldPos.x + vWorldPos.z) * 4.4 + wob) * 3.14159));
          float stroke2 = smoothstep(0.84, 0.98, sin(((vWorldPos.x * 0.35 - vWorldPos.z * 0.95) * 4.2 - wob) * 3.14159)) * smoothstep(0.58, 0.92, shadeZone);
          float toothBreak = smoothstep(0.22, 0.58, paperGrain);
          float inkAmt = clamp((stroke1 * 0.24 + stroke2 * 0.18) * shadeZone * toothBreak, 0.0, 0.38);
          col = mix(col, uInk, inkAmt * (uIsDark > 0.5 ? 0.34 : 0.62));
        }

        // Continuous ink contour lines + double shoreline
        if (vHeight > 0.18) {
          float shore1 = 1.0 - smoothstep(0.45, 1.35, abs(vHeight - 0.55) / max(fwidth(vHeight), 0.0001));
          float shore2 = 1.0 - smoothstep(0.45, 1.35, abs(vHeight - 0.28) / max(fwidth(vHeight), 0.0001));
          col = mix(col, uCoastInk, shore1 * 0.62 + shore2 * 0.24);

          float stepH = 1.45;
          float scaled = vHeight / stepH;
          float minorLine = 1.0 - smoothstep(0.45, 1.35, abs(fract(scaled - 0.5) - 0.5) / max(fwidth(scaled), 0.0001));
          float majorScaled = vHeight / (stepH * 4.0);
          float majorLine = 1.0 - smoothstep(0.60, 1.55, abs(fract(majorScaled - 0.5) - 0.5) / max(fwidth(majorScaled), 0.0001));

          float vis = smoothstep(0.75, 1.8, vHeight);
          col = mix(col, uInk, minorLine * (uIsDark > 0.5 ? 0.18 : 0.22) * vis);
          col = mix(col, uInk, majorLine * (uIsDark > 0.5 ? 0.42 : 0.52) * vis);
        }

        if (vHeight < 0.45) {
          float gx = abs(fract(vWorldPos.x / 28.0 - 0.5) - 0.5) / max(fwidth(vWorldPos.x / 28.0), 0.0001);
          float gz = abs(fract(vWorldPos.z / 28.0 - 0.5) - 0.5) / max(fwidth(vWorldPos.z / 28.0), 0.0001);
          float grid = 1.0 - smoothstep(0.4, 1.2, min(gx, gz));
          col = mix(col, uCoastInk, grid * 0.11 * (1.0 - smoothstep(0.15, 0.45, vHeight)));
        }

        float dist = length(cameraPosition - vWorldPos);
        float distFog = 1.0 - exp(-pow(dist * 0.00145, 2.0));
        float valleyMist = (1.0 - smoothstep(0.2, 3.2, vHeight)) * 0.16;
        col = mix(col, uMist, clamp(distFog + valleyMist * 0.5, 0.0, 1.0));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

export function AtlasTopography({
  graph,
  projects,
  sessions,
  tasks,
  memoryFacts,
  memoryEdges,
  constellations,
  relations,
  lens,
  entity,
  focus,
  hits,
  onEntity,
  onFocus,
  onMoveProjectRegion,
}: AtlasTopographyProps) {
  const [themeOverride, setThemeOverride] = useState<ThemeMode | null>(null);
  const [systemDark, setSystemDark] = useState<boolean>(() => detectDarkMode());
  const theme: ThemeMode = themeOverride ?? (systemDark ? 'noturno' : 'diorama');

  const [metric, setMetric] = useState<TopoMetric>('threads');
  const [viewMode, setViewMode] = useState<'3d' | 'top'>('3d');
  const [showArcs, setShowArcs] = useState(true);
  const [activeConceptId, setActiveConceptId] = useState<string | null>(null);
  const [navOpen, setNavOpen] = useState(true);
  const [navTab, setNavTab] = useState<'provinces' | 'concepts' | 'ranking'>('provinces');
  const [moveProjectId, setMoveProjectId] = useState<string | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [localOverrides, setLocalOverrides] = useState<Record<string, string>>(() => {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}') as Record<string, string>;
    } catch {
      return {};
    }
  });

  // Sync metric gently when Atlas lens changes
  useEffect(() => {
    if (lens === 'work') setMetric('tasks');
    else if (lens === 'theme') setMetric('memory');
    else setMetric('threads');
  }, [lens]);

  // Sync with Bordo global theme changes
  useEffect(() => {
    const obs = new MutationObserver(() => setSystemDark(detectDarkMode()));
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme'] });
    return () => obs.disconnect();
  }, []);

  // Build pure topographic scene data from live Bordo + Graphiti data
  const sceneData = useMemo(
    () =>
      buildTopographyScene({
        graph,
        projects,
        sessions,
        tasks,
        memoryFacts,
        memoryEdges,
        constellations,
        relations,
        regionOverrides: localOverrides,
      }),
    [graph, projects, sessions, tasks, memoryFacts, memoryEdges, constellations, relations, localOverrides],
  );

  const projectMap = useMemo(() => new Map(sceneData.projects.map((p) => [p.id, p])), [sceneData.projects]);
  const provinceMap = useMemo(() => new Map(sceneData.provinces.map((r) => [r.id, r])), [sceneData.provinces]);

  const activeConceptProjects = useMemo(() => {
    if (!activeConceptId) return null;
    const c = sceneData.concepts.find((x) => x.id === activeConceptId);
    if (!c) return null;
    return new Set(c.projects.map((p) => p.projectId));
  }, [activeConceptId, sceneData.concepts]);

  const triggerToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 2600);
  }, []);

  const handleMoveProject = useCallback(
    async (projectId: string, targetProvinceId: string) => {
      const p = projectMap.get(projectId);
      const target = provinceMap.get(targetProvinceId);
      if (!p || !target || p.regionId === targetProvinceId) return;
      setMoveProjectId(null);

      // Optimistic local override + persist via real Bordo API callback if provided
      setLocalOverrides((prev) => {
        const next = { ...prev, [projectId]: targetProvinceId };
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });

      if (onMoveProjectRegion) {
        try {
          await onMoveProjectRegion(p, target);
        } catch {
          // keep local override as fallback if offline
        }
      }
      onFocus(target.id);
      onEntity(p.id);
      triggerToast(`"${p.title}" movido para ${target.name}`);
    },
    [projectMap, provinceMap, onMoveProjectRegion, onFocus, onEntity, triggerToast],
  );

  // Refs for WebGL scene & interactive overlays
  const containerRef = useRef<HTMLDivElement>(null);
  const labelsRef = useRef<HTMLDivElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const minimapRef = useRef<HTMLCanvasElement>(null);

  const stateRef = useRef({
    entity,
    focus,
    moveProjectId,
    activeConceptProjects,
    hits,
    showArcs,
    metric,
    theme,
    viewMode,
    navOpen,
  });
  stateRef.current = {
    entity,
    focus,
    moveProjectId,
    activeConceptProjects,
    hits,
    showArcs,
    metric,
    theme,
    viewMode,
    navOpen,
  };

  const flyTargetRef = useRef<((x: number, y: number, z: number, radius: number) => void) | null>(null);
  const resetCamRef = useRef<(() => void) | null>(null);

  // Fly camera when entity or focus changes externally
  useEffect(() => {
    if (entity) {
      const p = projectMap.get(entity);
      if (p && flyTargetRef.current) {
        flyTargetRef.current(p.gx, (p.groundY || 4) + 1.2, p.gz, 48);
      }
    } else if (focus) {
      const r = provinceMap.get(focus);
      if (r && flyTargetRef.current) {
        flyTargetRef.current(r.rx, 4, r.rz, Math.max(72, Math.min(155, r.radius * 3.6)));
      }
    }
  }, [entity, focus, projectMap, provinceMap]);

  // Main Three.js lifecycle & scene builder
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    } catch {
      setWebglError('WebGL indisponível neste ambiente. Use as vistas Mapa ou Lista.');
      return;
    }

    const T = PALETTES[theme];
    const WORLD_SIZE = Math.max(290, sceneData.worldSpan + 36);
    const reducedMotion =
      typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(container.clientWidth || 800, container.clientHeight || 540);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.04;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglError('Contexto WebGL perdido. Recarregue a aba Topografia.');
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(T.bg);

    const camera = new THREE.PerspectiveCamera(
      36,
      (container.clientWidth || 800) / Math.max(1, container.clientHeight || 540),
      1,
      1200,
    );

    const hemiLight = new THREE.HemisphereLight(T.hemiSky, T.hemiGround, T.hemiInt);
    scene.add(hemiLight);
    const sunLight = new THREE.DirectionalLight(T.sunColor, T.sunInt);
    sunLight.position.set(-135, 165, -95);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.width = 2048;
    sunLight.shadow.mapSize.height = 2048;
    sunLight.shadow.camera.near = 40;
    sunLight.shadow.camera.far = 520;
    const dShadow = WORLD_SIZE * 0.56;
    sunLight.shadow.camera.left = -dShadow;
    sunLight.shadow.camera.right = dShadow;
    sunLight.shadow.camera.top = dShadow;
    sunLight.shadow.camera.bottom = -dShadow;
    sunLight.shadow.bias = -0.0005;
    sunLight.shadow.normalBias = 0.04;
    scene.add(sunLight);
    const rimLight = new THREE.DirectionalLight(T.rimColor, T.rimInt);
    rimLight.position.set(115, 65, 130);
    scene.add(rimLight);

    // Camera state
    const camState = {
      target: new THREE.Vector3(0, 2, 0),
      desiredTarget: new THREE.Vector3(0, 2, 0),
      theta: 0.42,
      desiredTheta: 0.42,
      phi: viewMode === 'top' ? 0.1 : 0.86,
      desiredPhi: viewMode === 'top' ? 0.1 : 0.86,
      radius: viewMode === 'top' ? 310 : 255,
      desiredRadius: viewMode === 'top' ? 310 : 255,
    };

    let needsRender = true;
    const wake = () => {
      needsRender = true;
    };

    flyTargetRef.current = (x, y, z, r) => {
      camState.desiredTarget.set(x, y, z);
      camState.desiredRadius = r;
      camState.desiredPhi = stateRef.current.viewMode === 'top' ? 0.1 : 0.76;
      wake();
    };
    resetCamRef.current = () => {
      camState.desiredTarget.set(0, 2, 0);
      camState.desiredTheta = stateRef.current.viewMode === 'top' ? 0 : 0.42;
      camState.desiredPhi = stateRef.current.viewMode === 'top' ? 0.1 : 0.86;
      camState.desiredRadius = stateRef.current.viewMode === 'top' ? 310 : 255;
      wake();
    };

    // Build shared geometries & textures
    const boxGeo = new THREE.BoxGeometry(1, 1, 1);
    const boxEdgesGeo = new THREE.EdgesGeometry(boxGeo);
    const gableGeo = makeGableRoofGeo();
    const gableEdgesGeo = new THREE.EdgesGeometry(gableGeo);
    const domeGeo = new THREE.SphereGeometry(0.54, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.5);
    const cylGeo = new THREE.CylinderGeometry(0.42, 0.48, 1, 10);
    const plinthGeo = new THREE.CylinderGeometry(1.0, 1.12, 0.72, 10);
    const plinthEdgesGeo = new THREE.EdgesGeometry(plinthGeo);
    const tuftGeo = new THREE.IcosahedronGeometry(0.46, 1);
    const trunkGeo = new THREE.CylinderGeometry(0.07, 0.11, 0.52, 5);
    const glowGeo = new THREE.PlaneGeometry(1, 1);
    glowGeo.rotateX(-Math.PI / 2);
    const beaconGeo = new THREE.OctahedronGeometry(0.32, 0);

    const glowTex = makeGlowTex();
    const isDark = T.isDark > 0.5;
    const litEmissive = isDark ? '#5a3b14' : '#2e1d08';
    const litEmissiveInt = isDark ? 0.65 : 0.14;

    const facadeTexs = [
      makeFacadeTexture(T.wallLight, T.inkEdge, true, isDark),
      makeFacadeTexture(T.wallMid, T.inkEdge, true, isDark),
      makeFacadeTexture(T.wallWarm, T.inkEdge, true, isDark),
      makeFacadeTexture(T.wallLight, T.inkEdge, false, isDark),
      makeFacadeTexture(T.wallMid, T.inkEdge, false, isDark),
      makeFacadeTexture(T.wallWarm, T.inkEdge, false, isDark),
    ];

    const mats = {
      wallsLit: [0, 1, 2].map(
        (i) =>
          new THREE.MeshStandardMaterial({
            map: facadeTexs[i],
            emissive: litEmissive,
            emissiveIntensity: litEmissiveInt,
            roughness: 0.86,
          }),
      ),
      wallsDim: [3, 4, 5].map(
        (i) => new THREE.MeshStandardMaterial({ map: facadeTexs[i], roughness: 0.9 }),
      ),
      plinth: new THREE.MeshStandardMaterial({ color: T.plinth, roughness: 0.92 }),
      roofs: {
        hot: new THREE.MeshStandardMaterial({ color: T.roofHot, roughness: 0.78 }),
        warm: new THREE.MeshStandardMaterial({ color: T.roofWarm, roughness: 0.82 }),
        cool: new THREE.MeshStandardMaterial({ color: T.roofCool, roughness: 0.86 }),
        dormant: new THREE.MeshStandardMaterial({ color: T.roofDormant, roughness: 0.92 }),
      },
      inkEdge: new THREE.LineBasicMaterial({ color: T.inkEdge, transparent: true, opacity: T.inkEdgeOpacity }),
      windowLit: new THREE.MeshStandardMaterial({
        color: T.windowLitColor,
        emissive: T.windowLitEmissive,
        emissiveIntensity: T.windowLitInt,
        roughness: 0.35,
      }),
      warnBeacon: new THREE.MeshStandardMaterial({
        color: '#e5b654',
        emissive: '#e5b654',
        emissiveIntensity: isDark ? 1.1 : 0.45,
        roughness: 0.3,
      }),
      trees: [T.treeA, T.treeB, T.treeC].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.9 })),
      trunk: new THREE.MeshStandardMaterial({ color: T.treeTrunk, roughness: 0.94 }),
      road: new THREE.LineBasicMaterial({ color: T.roadColor, transparent: true, opacity: 0.62 }),
      glow: new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, opacity: isDark ? 0.68 : 0.18, depthWrite: false }),
      selRing: new THREE.LineBasicMaterial({ color: T.trailDeclared, transparent: true, opacity: 0.85 }),
    };

    // Sculpt continuous organic watercolor terrain
    const regList = sceneData.provinces.map((r) => ({
      rx: r.rx,
      rz: r.rz,
      innerR: Math.max(4.5, r.radius - 2.2),
      outerR: r.radius + 5.6,
      outer2: (r.radius + 9.0) * (r.radius + 9.0),
      baseH: r.totalThreads > 0 ? 1.55 : 1.05,
      seed: hashSeed(r.id),
    }));

    const projList = sceneData.projects.map((p) => {
      const m = computeTopoMetric(p, metric);
      p.currentMetricVal = m;
      const dimmedByConcept = activeConceptProjects && !activeConceptProjects.has(p.id);
      const dimmedByHits = hits && !hits.has(p.id);
      const flatR = dimmedByConcept || dimmedByHits ? 1.2 : 2.1 + m * 2.1;
      const outerR = dimmedByConcept || dimmedByHits ? 3.2 : flatR + 4.8 + m * 4.4;
      const amp = dimmedByConcept || dimmedByHits ? 0.45 : 0.85 + Math.pow(m, 0.98) * (MAX_HILL_H - 0.9);
      return { gx: p.gx, gz: p.gz, flatR, outerR, outer2: (outerR * 1.32) ** 2, amp, seed: hashSeed(p.id) };
    });

    const stride = GRID_SEG + 1;
    const heightGrid = new Float32Array(stride * stride);
    const terrainGeo = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, GRID_SEG, GRID_SEG);
    terrainGeo.rotateX(-Math.PI / 2);
    const posAttr = terrainGeo.attributes.position;

    let maxH = 6.0;
    for (let iz = 0; iz <= GRID_SEG; iz++) {
      const wz = (iz / GRID_SEG) * WORLD_SIZE - WORLD_SIZE / 2;
      for (let ix = 0; ix <= GRID_SEG; ix++) {
        const wx = (ix / GRID_SEG) * WORLD_SIZE - WORLD_SIZE / 2;
        const warpX = wx + fbm(wx * 0.032 + 4.2, wz * 0.032 - 2.1) * 5.8;
        const warpZ = wz + fbm(wx * 0.032 - 7.5, wz * 0.032 + 3.8) * 5.8;

        let regH = 0;
        for (let i = 0; i < regList.length; i++) {
          const r = regList[i];
          const dx = warpX - r.rx;
          const dz = warpZ - r.rz;
          const d2 = dx * dx + dz * dz;
          if (d2 > r.outer2) continue;
          const t = 1 - smoothstep(r.innerR, r.outerR, Math.sqrt(d2));
          const undul = (fbm(wx * 0.065 + r.seed * 10, wz * 0.065) + 0.5) * 0.65;
          const h = (r.baseH + undul) * t;
          if (h > regH) regH = h;
        }

        let hillH = 0;
        for (let i = 0; i < projList.length; i++) {
          const pk = projList[i];
          const dx = wx - pk.gx;
          const dz = wz - pk.gz;
          const d2 = dx * dx + dz * dz;
          if (d2 > pk.outer2) continue;
          const ang = Math.atan2(dz, dx);
          const asym = 1 + 0.16 * Math.sin(ang + pk.seed * 6.28) + 0.09 * Math.cos(2 * ang - pk.seed * 11);
          const slopeT = 1 - smoothstep(pk.flatR, pk.outerR, Math.sqrt(d2) / asym);
          const h = pk.amp * Math.pow(slopeT, 1.15);
          hillH = Math.max(hillH, h) + Math.min(hillH, h) * 0.22;
        }

        const ex = Math.max(0, 1 - Math.pow(Math.abs(wx) / (WORLD_SIZE * 0.49), 8));
        const ez = Math.max(0, 1 - Math.pow(Math.abs(wz) / (WORLD_SIZE * 0.49), 8));
        const h = Math.max(0, (regH + hillH) * ex * ez);
        const idx = iz * stride + ix;
        heightGrid[idx] = h;
        posAttr.setY(idx, h);
        if (h > maxH) maxH = h;
      }
    }
    posAttr.needsUpdate = true;
    terrainGeo.computeVertexNormals();

    const terrainMat = createWatercolorShader(T);
    terrainMat.uniforms.uMaxH.value = maxH;
    const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
    terrainMesh.receiveShadow = true;
    scene.add(terrainMesh);

    const getHeightAt = (wx: number, wz: number) => {
      const u = (wx + WORLD_SIZE / 2) / WORLD_SIZE;
      const v = (wz + WORLD_SIZE / 2) / WORLD_SIZE;
      const gx = Math.max(0, Math.min(GRID_SEG - 0.001, u * GRID_SEG));
      const gz = Math.max(0, Math.min(GRID_SEG - 0.001, v * GRID_SEG));
      const ix = Math.floor(gx);
      const iz = Math.floor(gz);
      const fx = gx - ix;
      const fz = gz - iz;
      const h00 = heightGrid[iz * stride + ix];
      const h10 = heightGrid[iz * stride + ix + 1];
      const h01 = heightGrid[(iz + 1) * stride + ix];
      const h11 = heightGrid[(iz + 1) * stride + ix + 1];
      return (h00 + (h10 - h00) * fx) * (1 - fz) + (h01 + (h11 - h01) * fx) * fz;
    };

    const getSlopeAt = (wx: number, wz: number) => {
      const eps = 1.1;
      const hx = (getHeightAt(wx + eps, wz) - getHeightAt(wx - eps, wz)) / (2 * eps);
      const hz = (getHeightAt(wx, wz + eps) - getHeightAt(wx, wz - eps)) / (2 * eps);
      return Math.hypot(hx, hz);
    };

    // Province printed decals + selected province highlight ring
    const decalsGroup = new THREE.Group();
    scene.add(decalsGroup);
    for (const r of sceneData.provinces) {
      if (r.coast.length < 3) continue;
      const maxZ = Math.max(...r.coast.map((pt) => pt[1]));
      const decal = makeProvinceDecal(r.name, `${r.projectCount} proj · ${r.totalThreads} th`, T.decalTitle, T.decalSub);
      decal.position.set(r.rx, 0.16, maxZ + 4.8);
      decalsGroup.add(decal);

      if (focus && r.id === focus) {
        const pts = r.coast.map(([x, z]) => {
          const sx = r.rx + (x - r.rx) * 1.14;
          const sz = r.rz + (z - r.rz) * 1.14;
          return new THREE.Vector3(sx, getHeightAt(sx, sz) + 0.24, sz);
        });
        pts.push(pts[0].clone());
        decalsGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), mats.selRing));
      }
    }

    // Trees, roads & hand-inked architectural settlements
    const citiesGroup = new THREE.Group();
    scene.add(citiesGroup);
    const cityHitMeshes: THREE.Object3D[] = [];

    const addTree = (parent: THREE.Group, x: number, y: number, z: number, sc: number, seed: number) => {
      const g = new THREE.Group();
      g.position.set(x, y, z);
      const trunk = new THREE.Mesh(trunkGeo, mats.trunk);
      trunk.position.y = 0.24 * sc;
      trunk.scale.setScalar(sc);
      g.add(trunk);
      const c1 = new THREE.Mesh(tuftGeo, mats.trees[Math.floor(seededRand(seed, 1) * 3)]);
      c1.position.set(0, 0.72 * sc, 0);
      c1.scale.set(sc, 0.88 * sc, 0.95 * sc);
      c1.castShadow = true;
      g.add(c1);
      const c2 = new THREE.Mesh(tuftGeo, mats.trees[Math.floor(seededRand(seed, 2) * 3)]);
      c2.position.set(0.26 * sc, 0.56 * sc, 0.14 * sc);
      c2.scale.set(0.68 * sc, 0.62 * sc, 0.68 * sc);
      g.add(c2);
      parent.add(g);
    };

    const addBuilding = (
      parent: THREE.Group,
      x: number,
      y: number,
      z: number,
      w: number,
      h: number,
      d: number,
      roofMat: THREE.Material,
      wallMat: THREE.Material,
      roofType: 'gable' | 'dome' | 'cap',
      rotY: number,
      projectId: string,
    ) => {
      const b = new THREE.Group();
      b.position.set(x, y, z);
      b.rotation.y = rotY;
      const body = new THREE.Mesh(boxGeo, wallMat);
      body.scale.set(w, h + 0.35, d);
      body.position.y = (h - 0.35) / 2;
      body.castShadow = true;
      body.receiveShadow = true;
      body.userData = { projectId };
      b.add(body);

      const edges = new THREE.LineSegments(boxEdgesGeo, mats.inkEdge);
      edges.scale.copy(body.scale);
      edges.position.copy(body.position);
      b.add(edges);

      if (roofType === 'gable') {
        const roof = new THREE.Mesh(gableGeo, roofMat);
        roof.scale.set(w * 1.08, Math.max(0.46, Math.min(w, d) * 0.68), d * 1.04);
        roof.position.y = h;
        roof.castShadow = true;
        b.add(roof);
        const rEdge = new THREE.LineSegments(gableEdgesGeo, mats.inkEdge);
        rEdge.scale.copy(roof.scale);
        rEdge.position.copy(roof.position);
        b.add(rEdge);
      } else if (roofType === 'dome') {
        const dome = new THREE.Mesh(domeGeo, roofMat);
        dome.scale.set(w * 0.86, Math.min(w, d) * 0.85, d * 0.86);
        dome.position.y = h;
        dome.castShadow = true;
        b.add(dome);
      } else {
        const cap = new THREE.Mesh(boxGeo, roofMat);
        cap.scale.set(w * 1.1, 0.16, d * 1.1);
        cap.position.y = h + 0.08;
        cap.castShadow = true;
        b.add(cap);
      }
      parent.add(b);
      return body;
    };

    for (const p of sceneData.projects) {
      const gy = getHeightAt(p.gx, p.gz);
      p.groundY = gy;
      const g = new THREE.Group();
      const seed = hashSeed(p.id);
      const roofMat = mats.roofs[p.pulse];
      const isLit = p.pulse === 'hot' || (p.pulse === 'warm' && isDark);
      const wallSet = isLit ? mats.wallsLit : mats.wallsDim;
      const ev = p.threadsCount;
      let extraH = 1.2;

      if (p.pulse === 'hot' || (p.pulse === 'warm' && ev >= 8) || activeConceptProjects?.has(p.id)) {
        const halo = new THREE.Mesh(glowGeo, mats.glow);
        const haloS = 4.6 + p.currentMetricVal * 4.4;
        halo.position.set(p.gx, gy + 0.14, p.gz);
        halo.scale.set(haloS, 1, haloS);
        g.add(halo);
      }

      let baseY = gy;
      if (ev >= 6) {
        const plinthR = ev >= 36 ? 2.85 : ev >= 19 ? 2.35 : 1.85;
        const plinth = new THREE.Mesh(plinthGeo, mats.plinth);
        plinth.position.set(p.gx, gy - 0.12, p.gz);
        plinth.scale.set(plinthR, 1, plinthR);
        plinth.castShadow = true;
        plinth.receiveShadow = true;
        plinth.userData = { projectId: p.id };
        g.add(plinth);
        cityHitMeshes.push(plinth);
        const pe = new THREE.LineSegments(plinthEdgesGeo, mats.inkEdge);
        pe.position.copy(plinth.position);
        pe.scale.copy(plinth.scale);
        g.add(pe);
        baseY = gy + 0.24;
      }

      const placeB = (
        ox: number,
        oz: number,
        w: number,
        h: number,
        d: number,
        wi: number,
        rt: 'gable' | 'dome' | 'cap',
        rot: number,
      ) => {
        const wx = p.gx + ox;
        const wz = p.gz + oz;
        const by = ev >= 6 ? baseY : getHeightAt(wx, wz);
        const body = addBuilding(g, wx, by, wz, w, h, d, roofMat, wallSet[wi % 3], rt, rot, p.id);
        cityHitMeshes.push(body);
      };

      if (ev === 0) {
        placeB(0.1, 0.05, 0.72, 0.52, 0.56, 1, 'gable', seed * 6);
        addTree(g, p.gx - 0.75, getHeightAt(p.gx - 0.75, p.gz + 0.45), p.gz + 0.45, 0.72, seed + 0.1);
        extraH = 1.2;
      } else if (ev <= 5) {
        const a = seed * Math.PI;
        placeB(-0.55 * Math.cos(a), -0.55 * Math.sin(a), 0.95, 0.85, 0.72, 0, 'gable', a);
        placeB(0.65 * Math.cos(a), 0.52 * Math.sin(a), 0.78, 0.68, 0.64, 2, 'gable', a + 0.4);
        extraH = 1.6;
      } else if (ev <= 18) {
        const a = seed * Math.PI;
        const offs: Array<[number, number, number, number, number, 'gable' | 'cap', number]> = [
          [-0.85, -0.55, 0.92, 1.05, 0.72, 'gable', 0],
          [0.85, -0.42, 0.82, 1.25, 0.76, 'gable', 0.3],
          [-0.45, 0.88, 0.88, 0.88, 0.68, 'gable', -0.2],
          [0.72, 0.78, 0.76, 1.12, 0.72, 'cap', 0.5],
          [0.05, -0.05, 0.8, 1.45, 0.8, 'gable', 0.1],
        ];
        offs.forEach(([ox, oz, w, h, d, rt, dr], i) => {
          placeB(ox * Math.cos(a) - oz * Math.sin(a), ox * Math.sin(a) + oz * Math.cos(a), w, h, d, i, rt, a + dr);
        });
        extraH = 2.2;
      } else if (ev <= 35) {
        placeB(0, 0, 1.42, 2.2, 1.42, 0, 'dome', seed * 3);
        const a = seed * Math.PI;
        const offs: Array<[number, number, number, number, number, 'gable' | 'cap', number]> = [
          [-1.35, -0.45, 0.96, 1.35, 0.78, 'gable', 0.1],
          [1.32, -0.35, 0.88, 1.55, 0.82, 'cap', -0.2],
          [-0.75, 1.25, 0.92, 1.15, 0.74, 'gable', 0.4],
          [0.95, 1.15, 0.84, 1.4, 0.78, 'gable', -0.3],
          [0.12, -1.32, 1.05, 1.25, 0.76, 'gable', 0],
        ];
        offs.forEach(([ox, oz, w, h, d, rt, dr], i) => {
          placeB(ox * Math.cos(a) - oz * Math.sin(a), ox * Math.sin(a) + oz * Math.cos(a), w, h, d, i, rt, a + dr);
        });
        extraH = 3.2;
      } else {
        placeB(0, 0, 1.55, 3.3, 1.55, 0, 'cap', 0.2);
        const spire = new THREE.Mesh(cylGeo, wallSet[2]);
        spire.position.set(p.gx, baseY + 4.1, p.gz);
        spire.scale.set(0.95, 1.35, 0.95);
        spire.castShadow = true;
        g.add(spire);
        const lantern = new THREE.Mesh(domeGeo, isLit ? mats.windowLit : roofMat);
        lantern.position.set(p.gx, baseY + 4.78, p.gz);
        lantern.scale.set(0.95, 0.95, 0.95);
        g.add(lantern);
        const a = seed * Math.PI;
        const offs: Array<[number, number, number, number, number, 'gable' | 'cap', number]> = [
          [-1.55, -0.55, 1.05, 1.9, 0.85, 'gable', 0.1],
          [1.52, -0.45, 0.96, 2.2, 0.88, 'cap', -0.2],
          [-0.95, 1.45, 1.02, 1.65, 0.82, 'gable', 0.4],
          [1.15, 1.35, 0.92, 1.85, 0.84, 'gable', -0.3],
          [0.15, -1.55, 1.15, 1.75, 0.85, 'cap', 0],
        ];
        offs.forEach(([ox, oz, w, h, d, rt, dr], i) => {
          placeB(ox * Math.cos(a) - oz * Math.sin(a), ox * Math.sin(a) + oz * Math.cos(a), w, h, d, i, rt, a + dr);
        });
        extraH = 5.4;
      }

      // Graphiti memory revision / tension amber beacon
      if (p.revisedFactsCount > 0) {
        const beacon = new THREE.Mesh(beaconGeo, mats.warnBeacon);
        beacon.position.set(p.gx, baseY + extraH + 0.55, p.gz);
        g.add(beacon);
      }

      const hit = new THREE.Mesh(boxGeo, new THREE.MeshBasicMaterial({ visible: false }));
      hit.position.set(p.gx, gy + extraH * 0.45, p.gz);
      hit.scale.set(4.5, Math.max(3.0, extraH), 4.5);
      hit.userData = { projectId: p.id };
      g.add(hit);
      cityHitMeshes.push(hit);

      citiesGroup.add(g);
      p.topY = gy + extraH;
    }

    // Slope-gated organic trees + intra-province winding roads
    for (const r of sceneData.provinces) {
      const projs = r.projectIds.map((id) => projectMap.get(id)).filter((x): x is TopoProject => !!x);
      if (projs.length >= 2) {
        const hub = projs[0];
        for (let i = 1; i < projs.length; i++) {
          const p = projs[i];
          const pts: THREE.Vector3[] = [];
          const bendX = (seededRand(hashSeed(p.id), 1) - 0.5) * 3.0;
          const bendZ = (seededRand(hashSeed(p.id), 2) - 0.5) * 3.0;
          for (let s = 0; s <= 16; s++) {
            const t = s / 16;
            const u = 1 - t;
            const wx = u * u * hub.gx + 2 * u * t * ((hub.gx + p.gx) * 0.5 + bendX) + t * t * p.gx;
            const wz = u * u * hub.gz + 2 * u * t * ((hub.gz + p.gz) * 0.5 + bendZ) + t * t * p.gz;
            pts.push(new THREE.Vector3(wx, getHeightAt(wx, wz) + 0.14, wz));
          }
          citiesGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), mats.road));
        }
      }
      const seed = hashSeed(r.id);
      const attempts = Math.min(18, Math.max(6, Math.round(r.radius * 0.65)));
      for (let k = 0; k < attempts; k++) {
        const ang = seededRand(seed, k * 3) * Math.PI * 2;
        const rad = (0.35 + seededRand(seed, k * 3 + 1) * 0.52) * (r.radius - 2.0);
        const tx = r.rx + Math.cos(ang) * rad;
        const tz = r.rz + Math.sin(ang) * rad;
        const ty = getHeightAt(tx, tz);
        if (ty < 0.85 || getSlopeAt(tx, tz) > 0.34) continue;
        if (projs.every((p) => Math.hypot(tx - p.gx, tz - p.gz) > 3.6)) {
          addTree(citiesGroup, tx, ty, tz, 0.68 + seededRand(seed, k * 3 + 2) * 0.48, seed + k * 0.17);
        }
      }
    }

    // Atlas Relations + Graphiti Semantic Bridge Arcs
    const trailsGroup = new THREE.Group();
    trailsGroup.visible = showArcs;
    scene.add(trailsGroup);
    const trailLines: Array<{ line: THREE.Line; source: string; target: string; origin: string }> = [];

    for (const arc of sceneData.arcs) {
      const a = projectMap.get(arc.source);
      const b = projectMap.get(arc.target);
      if (!a || !b) continue;
      const p0 = new THREE.Vector3(a.gx, (a.topY || 3) + 0.4, a.gz);
      const p2 = new THREE.Vector3(b.gx, (b.topY || 3) + 0.4, b.gz);
      const dist = p0.distanceTo(p2);
      const mid = p0.clone().lerp(p2, 0.5);
      mid.y = Math.max(p0.y, p2.y) + Math.min(24, 4 + dist * 0.16);
      const pts = new THREE.QuadraticBezierCurve3(p0, mid, p2).getPoints(28);
      const color =
        arc.origin === 'declared'
          ? T.trailDeclared
          : arc.origin === 'graphiti'
            ? T.trailGraphiti
            : T.trailDerived;
      const mat = new THREE.LineBasicMaterial({
        color,
        transparent: true,
        opacity: arc.origin === 'declared' ? 0.52 : arc.origin === 'graphiti' ? 0.34 : 0.2,
      });
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), mat);
      trailsGroup.add(line);
      trailLines.push({ line, source: arc.source, target: arc.target, origin: arc.origin });
    }

    // Projected HTML Callout pool
    const labelsHost = labelsRef.current;
    const calloutEls = new Map<string, HTMLDivElement>();
    if (labelsHost) {
      labelsHost.innerHTML = '';
      for (const p of sceneData.projects) {
        const el = document.createElement('div');
        const isMajor = p.threadsCount >= 8 || p.elevationNorm >= 0.45;
        el.className = `topo-callout ${isMajor ? 'major' : 'minor'}`;
        el.innerHTML = `<div class="topo-pill"><span class="topo-dot ${p.pulse}"></span><span class="topo-name"></span><span class="topo-data"></span></div><div class="topo-stem"></div>`;
        const nameEl = el.querySelector('.topo-name');
        if (nameEl) nameEl.textContent = p.title;
        const dataEl = el.querySelector('.topo-data');
        if (dataEl) {
          dataEl.textContent =
            metric === 'tasks'
              ? `${p.tasksOpen} abertas`
              : metric === 'memory'
                ? `${p.factsCount} fatos`
                : p.threadsCount > 0
                  ? `${p.threadsCount} th · ${p.recencyLabel}`
                  : p.recencyLabel;
        }
        el.addEventListener('click', (ev) => {
          ev.stopPropagation();
          onEntity(p.id);
        });
        labelsHost.appendChild(el);
        calloutEls.set(p.id, el);
      }
    }

    // Pointer, Orbit, Pan, Zoom & Raycasting
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let isPointerDown = false;
    let isPanning = false;
    let dragDist = 0;
    let lastX = 0;
    let lastY = 0;
    let hoveredId: string | null = null;

    const findProvinceAt = (wx: number, wz: number): TopoProvince | null => {
      let best: TopoProvince | null = null;
      let bestD = Infinity;
      for (const r of sceneData.provinces) {
        const d = Math.hypot(wx - r.rx, wz - r.rz);
        if (d <= r.radius + 5.5 && d < bestD) {
          best = r;
          bestD = d;
        }
      }
      return best;
    };

    const refreshArcOpacity = () => {
      const focusId = hoveredId || stateRef.current.entity;
      const focusProv = stateRef.current.focus;
      for (const tr of trailLines) {
        const mat = tr.line.material as THREE.LineBasicMaterial;
        if (focusId) {
          if (tr.source === focusId || tr.target === focusId) {
            mat.opacity = 0.95;
            mat.color.set(T.trailActive);
          } else {
            mat.opacity = 0.04;
          }
        } else if (focusProv) {
          const sa = projectMap.get(tr.source);
          const sb = projectMap.get(tr.target);
          const inReg = sa?.regionId === focusProv || sb?.regionId === focusProv;
          mat.opacity = inReg ? 0.68 : 0.05;
        } else {
          mat.opacity = tr.origin === 'declared' ? 0.52 : tr.origin === 'graphiti' ? 0.34 : 0.2;
          mat.color.set(
            tr.origin === 'declared' ? T.trailDeclared : tr.origin === 'graphiti' ? T.trailGraphiti : T.trailDerived,
          );
        }
      }
    };

    const onContextMenu = (e: MouseEvent) => e.preventDefault();
    const onPointerDown = (e: PointerEvent) => {
      isPointerDown = true;
      isPanning = e.button === 2 || e.shiftKey;
      dragDist = 0;
      lastX = e.clientX;
      lastY = e.clientY;
      wake();
    };
    const onPointerMove = (e: PointerEvent) => {
      if (isPointerDown) {
        const dx = e.clientX - lastX;
        const dy = e.clientY - lastY;
        dragDist += Math.hypot(dx, dy);
        lastX = e.clientX;
        lastY = e.clientY;
        if (isPanning) {
          const panSpeed = camState.radius * 0.0014;
          const forward = new THREE.Vector3(-Math.sin(camState.theta), 0, -Math.cos(camState.theta));
          const right = new THREE.Vector3(Math.cos(camState.theta), 0, -Math.sin(camState.theta));
          camState.desiredTarget.addScaledVector(right, -dx * panSpeed);
          camState.desiredTarget.addScaledVector(forward, dy * panSpeed);
        } else {
          camState.desiredTheta -= dx * 0.006;
          camState.desiredPhi = Math.max(0.08, Math.min(1.36, camState.desiredPhi - dy * 0.005));
        }
        wake();
        return;
      }

      const tip = tooltipRef.current;
      if (e.target !== renderer.domElement) {
        if (tip) tip.style.display = 'none';
        return;
      }

      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);

      if (stateRef.current.moveProjectId) {
        const tHits = raycaster.intersectObject(terrainMesh, false);
        const r = tHits.length ? findProvinceAt(tHits[0].point.x, tHits[0].point.z) : null;
        if (r && tip) {
          tip.style.display = 'block';
          tip.style.left = `${Math.min(e.clientX - rect.left + 14, rect.width - 230)}px`;
          tip.style.top = `${Math.max(8, e.clientY - rect.top - 12)}px`;
          tip.innerHTML = `<div class="font-serif text-[12.5px]">Mover para ${r.name}</div><div class="font-mono text-[10px] opacity-75">Clique para realocar</div>`;
        } else if (tip) {
          tip.style.display = 'none';
        }
        return;
      }

      const pHits = raycaster.intersectObjects(cityHitMeshes, false);
      if (pHits.length > 0) {
        const pid = pHits[0].object.userData.projectId as string;
        const p = projectMap.get(pid);
        if (p) {
          if (hoveredId !== pid) {
            hoveredId = pid;
            refreshArcOpacity();
            wake();
          }
          renderer.domElement.style.cursor = 'pointer';
          if (tip) {
            tip.style.display = 'block';
            tip.style.left = `${Math.min(e.clientX - rect.left + 14, rect.width - 240)}px`;
            tip.style.top = `${Math.max(8, e.clientY - rect.top - 12)}px`;
            tip.innerHTML = `<div class="font-serif text-[12.5px]">${p.title}</div><div class="font-mono text-[10px] opacity-75">${settlementTierLabel(p.threadsCount)} · ${p.threadsCount} th · ${p.recencyLabel}${p.factsCount ? ` · ${p.factsCount} fatos` : ''}</div>`;
          }
          return;
        }
      }

      if (hoveredId !== null) {
        hoveredId = null;
        refreshArcOpacity();
        wake();
      }
      renderer.domElement.style.cursor = 'grab';
      if (tip) tip.style.display = 'none';
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!isPointerDown) return;
      isPointerDown = false;
      if (dragDist < 5 && e.target === renderer.domElement) {
        const rect = renderer.domElement.getBoundingClientRect();
        pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        raycaster.setFromCamera(pointer, camera);

        if (stateRef.current.moveProjectId) {
          const tHits = raycaster.intersectObject(terrainMesh, false);
          const r = tHits.length ? findProvinceAt(tHits[0].point.x, tHits[0].point.z) : null;
          if (r) void handleMoveProject(stateRef.current.moveProjectId, r.id);
          return;
        }

        const pHits = raycaster.intersectObjects(cityHitMeshes, false);
        if (pHits.length > 0) {
          const pid = pHits[0].object.userData.projectId as string;
          onEntity(pid);
          return;
        }
        const tHits = raycaster.intersectObject(terrainMesh, false);
        if (tHits.length > 0 && tHits[0].point.y > 0.5) {
          const r = findProvinceAt(tHits[0].point.x, tHits[0].point.z);
          if (r) onFocus(r.id);
        }
      }
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      camState.desiredRadius = Math.max(24, Math.min(430, camState.desiredRadius * (1 + Math.sign(e.deltaY) * 0.085)));
      wake();
    };

    renderer.domElement.addEventListener('contextmenu', onContextMenu);
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('wheel', onWheel, { passive: false });

    // ResizeObserver for Bordo desktop shell
    const ro = new ResizeObserver(() => {
      const w = container.clientWidth || 800;
      const h = Math.max(1, container.clientHeight || 540);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      wake();
    });
    ro.observe(container);

    // Projection + Minimap update
    const tmpVec = new THREE.Vector3();
    const updateOverlays = () => {
      const w = container.clientWidth || 800;
      const h = container.clientHeight || 540;
      const safeLeft = stateRef.current.navOpen ? 260 : 50;
      const safeRight = w - 60;
      const zoomFactor = Math.max(0, Math.min(1, (290 - camState.radius) / 210));
      const maxVisible = Math.round(9 + zoomFactor * 36);

      const ordered = [...sceneData.projects].sort((a, b) => {
        if (a.id === stateRef.current.entity) return -1;
        if (b.id === stateRef.current.entity) return 1;
        return b.currentMetricVal - a.currentMetricVal;
      });

      const placed: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
      let shown = 0;
      for (const p of ordered) {
        const el = calloutEls.get(p.id);
        if (!el) continue;
        const isPinned = p.id === stateRef.current.entity || p.id === hoveredId;
        const inConcept = stateRef.current.activeConceptProjects?.has(p.id);
        if (!isPinned && !inConcept && shown >= maxVisible) {
          el.style.display = 'none';
          continue;
        }
        if (!isPinned && !inConcept && p.threadsCount === 0 && zoomFactor < 0.55) {
          el.style.display = 'none';
          continue;
        }
        tmpVec.set(p.gx, (p.topY || 3) + 0.5, p.gz).project(camera);
        if (tmpVec.z > 1) {
          el.style.display = 'none';
          continue;
        }
        const sx = (tmpVec.x * 0.5 + 0.5) * w;
        const sy = (-tmpVec.y * 0.5 + 0.5) * h;
        if (sx < safeLeft || sx > safeRight || sy < 52 || sy > h - 56) {
          el.style.display = 'none';
          continue;
        }
        const estW = Math.min(220, p.title.length * 6.8 + 86);
        const box = { x1: sx - estW / 2 - 6, y1: sy - 44, x2: sx + estW / 2 + 6, y2: sy - 4 };
        if (!isPinned) {
          let overlaps = false;
          for (const b of placed) {
            if (!(box.x2 < b.x1 || box.x1 > b.x2 || box.y2 < b.y1 || box.y1 > b.y2)) {
              overlaps = true;
              break;
            }
          }
          if (overlaps) {
            el.style.display = 'none';
            continue;
          }
        }
        placed.push(box);
        shown++;
        el.style.display = 'flex';
        el.style.left = `${sx.toFixed(1)}px`;
        el.style.top = `${sy.toFixed(1)}px`;
        el.classList.toggle('active', p.id === stateRef.current.entity);
      }

      // Minimap
      const mm = minimapRef.current;
      const ctx = mm?.getContext('2d');
      if (mm && ctx) {
        const mw = mm.width;
        const mh = mm.height;
        ctx.clearRect(0, 0, mw, mh);
        const toMM = (wx: number, wz: number): [number, number] => [
          ((wx + WORLD_SIZE / 2) / WORLD_SIZE) * mw,
          ((wz + WORLD_SIZE / 2) / WORLD_SIZE) * mh,
        ];
        for (const r of sceneData.provinces) {
          if (r.coast.length < 3) continue;
          ctx.beginPath();
          r.coast.forEach(([x, z], i) => {
            const [mx, my] = toMM(x, z);
            if (i === 0) ctx.moveTo(mx, my);
            else ctx.lineTo(mx, my);
          });
          ctx.closePath();
          ctx.fillStyle = r.id === stateRef.current.focus ? T.mmProvinceSel : T.mmProvinceFill;
          ctx.fill();
          ctx.strokeStyle = r.id === stateRef.current.focus ? T.trailDeclared : T.mmProvinceStroke;
          ctx.lineWidth = r.id === stateRef.current.focus ? 2 : 1;
          ctx.stroke();
        }
        for (const p of sceneData.projects) {
          const [mx, my] = toMM(p.gx, p.gz);
          ctx.beginPath();
          ctx.arc(mx, my, p.id === stateRef.current.entity ? 4.2 : p.threadsCount > 0 ? 2.6 : 1.3, 0, Math.PI * 2);
          ctx.fillStyle = p.id === stateRef.current.entity ? T.mmDots.selected : T.mmDots[p.pulse];
          ctx.fill();
        }
        const [tx, ty] = toMM(camState.target.x, camState.target.z);
        const vr = Math.max(8, Math.min(62, (camState.radius / WORLD_SIZE) * mw * 0.42));
        ctx.strokeStyle = T.mmReticle;
        ctx.lineWidth = 1.5;
        ctx.strokeRect(tx - vr, ty - vr, vr * 2, vr * 2);
      }
    };

    // Energy-friendly render-on-demand loop
    let rafId = 0;
    const tick = () => {
      rafId = requestAnimationFrame(tick);
      const k = reducedMotion ? 1.0 : 0.12;
      const moving =
        camState.target.distanceToSquared(camState.desiredTarget) > 0.002 ||
        Math.abs(camState.theta - camState.desiredTheta) > 0.0005 ||
        Math.abs(camState.phi - camState.desiredPhi) > 0.0005 ||
        Math.abs(camState.radius - camState.desiredRadius) > 0.02;

      if (moving || needsRender) {
        camState.target.lerp(camState.desiredTarget, k);
        camState.theta += (camState.desiredTheta - camState.theta) * k;
        camState.phi += (camState.desiredPhi - camState.phi) * k;
        camState.radius += (camState.desiredRadius - camState.radius) * k;

        const sinPhi = Math.sin(camState.phi);
        camera.position.set(
          camState.target.x + camState.radius * sinPhi * Math.sin(camState.theta),
          camState.target.y + camState.radius * Math.cos(camState.phi),
          camState.target.z + camState.radius * sinPhi * Math.cos(camState.theta),
        );
        camera.lookAt(camState.target);
        renderer.render(scene, camera);
        updateOverlays();
        needsRender = false;
      }
    };
    refreshArcOpacity();
    tick();

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('contextmenu', onContextMenu);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('wheel', onWheel);

      // Complete WebGL cleanup
      scene.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.geometry) mesh.geometry.dispose();
        if (mesh.material) {
          const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          list.forEach((m) => {
            const sm = m as THREE.MeshStandardMaterial;
            if (sm.map) sm.map.dispose();
            m.dispose();
          });
        }
      });
      glowTex.dispose();
      facadeTexs.forEach((t) => t.dispose());
      renderer.dispose();
    };
  }, [sceneData, theme, metric, showArcs, viewMode, activeConceptProjects, hits, focus, projectMap, onEntity, onFocus, handleMoveProject]);

  const selectedProject = entity ? projectMap.get(entity) : null;
  const hasOverrides = Object.keys(localOverrides).length > 0;

  return (
    <div className="relative flex-1 min-h-[460px] w-full overflow-hidden select-none" data-topo-theme={theme}>
      <style>{`
        .topo-callout {
          position: absolute; transform: translate(-50%, -100%); pointer-events: auto; cursor: pointer;
          display: flex; flex-direction: column; align-items: center;
        }
        .topo-pill {
          display: flex; align-items: center; gap: 5px; padding: 2px 7px; border-radius: 3px;
          background: var(--bordo-surface); border: 1px solid var(--bordo-line);
          white-space: nowrap; box-shadow: 0 2px 8px rgba(0,0,0,0.12);
        }
        .topo-callout.active .topo-pill, .topo-callout:hover .topo-pill { border-color: var(--bordo-terracotta); }
        .topo-name { font-family: Georgia, serif; font-size: 11.5px; color: var(--bordo-ink); }
        .topo-callout.minor .topo-name { font-family: var(--font-sans, system-ui); font-size: 10.5px; color: var(--bordo-ink-soft); }
        .topo-data { font-family: ui-monospace, monospace; font-size: 9px; color: var(--bordo-ink-quiet); padding-left: 5px; border-left: 1px solid var(--bordo-line-soft); }
        .topo-dot { width: 5.5px; height: 5.5px; border-radius: 50%; flex-shrink: 0; }
        .topo-dot.hot { background: var(--bordo-terracotta); }
        .topo-dot.warm { background: var(--bordo-moss); }
        .topo-dot.cool { background: #687c74; }
        .topo-dot.dormant { background: #9aa59f; }
        .topo-stem { width: 1px; height: 12px; background: var(--bordo-ink-quiet); opacity: 0.45; }
      `}</style>

      {webglError ? (
        <div className="flex items-center justify-center h-full p-6 text-sm text-ink-soft">{webglError}</div>
      ) : (
        <div ref={containerRef} className="absolute inset-0" />
      )}

      <div ref={labelsRef} className="absolute inset-0 pointer-events-none overflow-hidden z-[4]" />
      <div
        ref={tooltipRef}
        className="absolute z-20 pointer-events-none hidden px-2.5 py-1.5 rounded-[5px] bg-[#18201d]/95 text-[#f4f5ef] border border-white/15 shadow-lg max-w-[240px]"
      />

      {moveProjectId && (
        <div className="absolute top-12 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2.5 px-3 py-1.5 rounded-[6px] bg-terracotta text-white text-xs font-medium shadow-lg">
          <span>Clique numa província no mapa 3D para mover &ldquo;{projectMap.get(moveProjectId)?.title}&rdquo;</span>
          <button
            type="button"
            className="px-2 py-0.5 rounded bg-black/20 hover:bg-black/30 cursor-pointer"
            onClick={() => setMoveProjectId(null)}
          >
            Cancelar
          </button>
        </div>
      )}

      {toast && (
        <div className="absolute bottom-14 left-1/2 -translate-x-1/2 z-30 px-3 py-1.5 rounded-[5px] bg-moss text-white text-xs font-medium shadow-lg">
          {toast}
        </div>
      )}

      {/* Compact Collapsible Left Province Navigator (with Drag & Drop) */}
      {!navOpen ? (
        <button
          type="button"
          onClick={() => setNavOpen(true)}
          className="absolute top-3 left-3 z-10 px-2.5 py-1.5 rounded-[5px] bg-card/92 border border-line text-xs font-mono text-ink shadow cursor-pointer"
        >
          ☰ Províncias ({sceneData.provinces.length})
        </button>
      ) : (
        <aside className="absolute top-3 left-3 bottom-12 w-[236px] z-10 flex flex-col rounded-[6px] bg-card/92 border border-line backdrop-blur-md shadow-md overflow-hidden">
          <div className="flex items-center justify-between px-2.5 py-2 border-b border-line-soft">
            <span className="font-mono text-[10px] uppercase tracking-wider text-moss-text">
              {sceneData.provinces.length} províncias · {sceneData.projects.length} cidades
            </span>
            <button
              type="button"
              onClick={() => setNavOpen(false)}
              className="px-1.5 py-0.5 text-xs text-ink-quiet hover:text-ink cursor-pointer"
              title="Recolher índice"
            >
              «
            </button>
          </div>
          <div className="grid grid-cols-3 border-b border-line-soft text-[11px] font-medium">
            <button
              type="button"
              onClick={() => setNavTab('provinces')}
              className={`py-1.5 cursor-pointer ${navTab === 'provinces' ? 'bg-moss text-white' : 'text-ink-soft hover:text-ink'}`}
            >
              Províncias
            </button>
            <button
              type="button"
              onClick={() => setNavTab('concepts')}
              className={`py-1.5 cursor-pointer border-x border-line-soft ${navTab === 'concepts' ? 'bg-moss text-white' : 'text-ink-soft hover:text-ink'}`}
            >
              Conceitos
            </button>
            <button
              type="button"
              onClick={() => setNavTab('ranking')}
              className={`py-1.5 cursor-pointer ${navTab === 'ranking' ? 'bg-moss text-white' : 'text-ink-soft hover:text-ink'}`}
            >
              Ranking
            </button>
          </div>
          <div className="flex-1 overflow-y-auto p-1.5 space-y-1">
            {navTab === 'provinces' ? (
              sceneData.provinces.map((r) => {
                  const isExp = r.id === focus || (selectedProject && selectedProject.regionId === r.id);
                  const projs = r.projectIds
                    .map((id) => projectMap.get(id))
                    .filter((x): x is TopoProject => !!x);
                  return (
                    <div
                      key={r.id}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => {
                        e.preventDefault();
                        const pid = e.dataTransfer.getData('text/plain');
                        if (pid) void handleMoveProject(pid, r.id);
                      }}
                      className={`rounded-[5px] border ${isExp ? 'border-line bg-paper-sunk/70' : 'border-transparent'}`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onEntity(null);
                          onFocus(r.id);
                        }}
                        className="w-full text-left px-2 py-1.5 hover:bg-paper-hover rounded-[4px] flex items-center justify-between gap-1 cursor-pointer"
                      >
                        <span className="text-[11.5px] font-medium text-ink truncate">{r.name}</span>
                        <span className="font-mono text-[9.5px] text-ink-quiet shrink-0">
                          {r.projectCount}p·{r.totalThreads}
                        </span>
                      </button>
                      {isExp && (
                        <div className="px-1.5 pb-1.5 space-y-0.5 border-t border-line-soft pt-1">
                          {projs.map((p) => (
                            <button
                              key={p.id}
                              type="button"
                              draggable
                              onDragStart={(e) => e.dataTransfer.setData('text/plain', p.id)}
                              onClick={() => onEntity(p.id)}
                              className={`w-full text-left px-1.5 py-1 rounded text-[11px] flex items-center justify-between gap-1 cursor-grab ${
                                p.id === entity ? 'bg-moss-wash text-moss-deep font-semibold' : 'text-ink-soft hover:bg-paper-hover'
                              }`}
                              title="Clique para voar · Arraste para outra província"
                            >
                              <span className="truncate flex items-center gap-1.5">
                                <span className={`topo-dot ${p.pulse}`} />
                                <span className="truncate">{p.title}</span>
                              </span>
                              <span className="font-mono text-[9.5px] text-ink-quiet shrink-0">{p.threadsCount}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })
            ) : navTab === 'concepts' ? (
              sceneData.concepts.length > 0 ? (
                sceneData.concepts.map((c) => {
                  const isExp = activeConceptId === c.id;
                  const cProjs = c.projects
                    .map((cp) => projectMap.get(cp.projectId))
                    .filter((x): x is TopoProject => !!x)
                    .sort((a, b) => b.threadsCount - a.threadsCount || b.currentMetricVal - a.currentMetricVal);
                  const totalTh = cProjs.reduce((s, p) => s + p.threadsCount, 0);
                  return (
                    <div
                      key={c.id}
                      className={`rounded-[5px] border ${isExp ? 'border-line bg-paper-sunk/70' : 'border-transparent'}`}
                    >
                      <button
                        type="button"
                        onClick={() => setActiveConceptId((cur) => (cur === c.id ? null : c.id))}
                        className="w-full text-left px-2 py-1.5 hover:bg-paper-hover rounded-[4px] flex items-center justify-between gap-1 cursor-pointer"
                      >
                        <span className="text-[11.5px] font-medium text-ink truncate">{c.name}</span>
                        <span className="font-mono text-[9.5px] text-ink-quiet shrink-0">
                          {cProjs.length}p·{totalTh}
                        </span>
                      </button>
                      {isExp && (
                        <div className="px-1.5 pb-1.5 space-y-0.5 border-t border-line-soft pt-1">
                          {cProjs.map((p) => (
                            <button
                              key={p.id}
                              type="button"
                              onClick={() => onEntity(p.id)}
                              className={`w-full text-left px-1.5 py-1 rounded text-[11px] flex items-center justify-between gap-1 cursor-pointer ${
                                p.id === entity ? 'bg-moss-wash text-moss-deep font-semibold' : 'text-ink-soft hover:bg-paper-hover'
                              }`}
                              title={`${p.title} (${p.regionName})`}
                            >
                              <span className="truncate flex items-center gap-1.5">
                                <span className={`topo-dot ${p.pulse}`} />
                                <span className="truncate">{p.title}</span>
                              </span>
                              <span className="font-mono text-[9.5px] text-ink-quiet shrink-0">{p.threadsCount}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })
              ) : (
                <div className="px-2 py-4 text-[11px] text-muted italic">
                  Nenhum conceito transversal encontrado entre províncias.
                </div>
              )
            ) : (
              [...sceneData.projects]
                  .sort((a, b) => b.currentMetricVal - a.currentMetricVal)
                  .map((p, idx) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => onEntity(p.id)}
                      className={`w-full text-left px-2 py-1 rounded text-[11px] flex items-center justify-between gap-1 cursor-pointer ${
                        p.id === entity ? 'bg-moss-wash text-moss-deep font-semibold' : 'text-ink-soft hover:bg-paper-hover'
                      }`}
                    >
                      <span className="truncate flex items-center gap-1.5">
                        <span className="font-mono text-[9px] text-muted">{String(idx + 1).padStart(2, '0')}</span>
                        <span className={`topo-dot ${p.pulse}`} />
                        <span className="truncate">{p.title}</span>
                      </span>
                      <span className="font-mono text-[9.5px] text-ink-quiet shrink-0">{p.threadsCount} th</span>
                    </button>
                  ))
            )}
          </div>
        </aside>
      )}

      {/* Top Floating Bar: Graphiti Concepts + Quick View Controls */}
      <div
        className={`absolute top-3 z-10 flex flex-wrap items-center gap-1.5 transition-all ${
          navOpen ? 'left-[260px]' : 'left-[148px]'
        } right-3`}
      >
        <div className="inline-flex items-center gap-1 px-1.5 py-1 rounded-[5px] bg-card/90 border border-line backdrop-blur-md shadow-sm">
          {(['diorama', 'noturno'] as const).map((tm) => (
            <button
              key={tm}
              type="button"
              onClick={() => setThemeOverride(tm)}
              className={`px-2 py-0.5 rounded text-[11px] cursor-pointer ${
                theme === tm ? 'bg-terracotta text-white' : 'text-ink-soft hover:text-ink'
              }`}
            >
              {tm === 'diorama' ? 'Aquarela' : 'Noturno'}
            </button>
          ))}
          <span className="w-px h-3.5 bg-line mx-0.5" />
          {(['3d', 'top'] as const).map((vm) => (
            <button
              key={vm}
              type="button"
              onClick={() => setViewMode(vm)}
              className={`px-2 py-0.5 rounded text-[11px] cursor-pointer ${
                viewMode === vm ? 'bg-moss text-white' : 'text-ink-soft hover:text-ink'
              }`}
            >
              {vm === '3d' ? '3D' : 'Planta'}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setShowArcs((v) => !v)}
            className={`px-2 py-0.5 rounded text-[11px] cursor-pointer ${
              showArcs ? 'bg-moss text-white' : 'text-ink-soft hover:text-ink'
            }`}
          >
            Arcos
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveConceptId(null);
              onEntity(null);
              onFocus(null);
              resetCamRef.current?.();
            }}
            className="px-2 py-0.5 rounded text-[11px] text-ink-soft hover:text-ink cursor-pointer"
          >
            Geral
          </button>
        </div>

        {/* Single clean active concept filter pill (only shown when a concept is selected) */}
        {activeConceptId && (() => {
          const activeConcept = sceneData.concepts.find((c) => c.id === activeConceptId);
          if (!activeConcept) return null;
          return (
            <button
              type="button"
              onClick={() => setActiveConceptId(null)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[5px] bg-terracotta text-white text-[11px] font-medium shadow-sm cursor-pointer hover:opacity-90"
              title="Limpar filtro de conceito"
            >
              <span>Conceito: {activeConcept.name} ({activeConcept.projects.length})</span>
              <span className="opacity-80">×</span>
            </button>
          );
        })()}

        {/* Quick Move Region Control when a project is selected */}
        {selectedProject && (
          <div className="inline-flex items-center gap-1.5 px-2 py-1 rounded-[5px] bg-card/94 border border-line backdrop-blur-md shadow-sm ml-auto">
            <span className="font-mono text-[9.5px] uppercase text-ink-quiet">Província:</span>
            <select
              value={selectedProject.regionId}
              onChange={(e) => void handleMoveProject(selectedProject.id, e.target.value)}
              className="h-6 max-w-[175px] rounded border border-line-input bg-paper px-1.5 text-[11px] text-ink"
            >
              {sceneData.provinces.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} ({r.projectCount})
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setMoveProjectId(selectedProject.id)}
              className="px-2 py-0.5 rounded text-[10.5px] border border-terracotta text-terracotta hover:bg-terracotta hover:text-white cursor-pointer"
            >
              No 3D
            </button>
          </div>
        )}
      </div>

      {/* Bottom Metric Bar */}
      <div className="absolute bottom-2.5 left-3 z-10 inline-flex items-center gap-2 px-2.5 py-1 rounded-[5px] bg-card/90 border border-line backdrop-blur-md shadow-sm text-[11px]">
        <span className="font-mono text-[9px] uppercase text-ink-quiet">Relevo</span>
        {(
          [
            ['threads', 'Threads'],
            ['recency', 'Recência'],
            ['tasks', 'Tarefas'],
            ['memory', 'Memória'],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setMetric(k)}
            className={`px-2 py-0.5 rounded cursor-pointer ${
              metric === k ? 'bg-moss text-white' : 'text-ink-soft hover:text-ink'
            }`}
          >
            {label}
          </button>
        ))}
        {hasOverrides && (
          <button
            type="button"
            onClick={() => {
              setLocalOverrides({});
              try {
                localStorage.removeItem(STORAGE_KEY);
              } catch {
                // ignore
              }
            }}
            className="px-2 py-0.5 rounded border border-terracotta text-terracotta text-[10.5px] cursor-pointer"
          >
            Desfazer edições
          </button>
        )}
      </div>

      {/* Live Minimap (Bottom Right) */}
      <div className="absolute bottom-2.5 right-3 z-10 p-1.5 rounded-[6px] bg-card/90 border border-line backdrop-blur-md shadow-sm">
        <canvas
          ref={minimapRef}
          width={216}
          height={216}
          className="w-[108px] h-[108px] rounded-[4px] block cursor-crosshair"
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const WORLD_SIZE = Math.max(290, sceneData.worldSpan + 36);
            const wx = ((e.clientX - rect.left) / rect.width - 0.5) * WORLD_SIZE;
            const wz = ((e.clientY - rect.top) / rect.height - 0.5) * WORLD_SIZE;
            flyTargetRef.current?.(wx, 3, wz, 110);
          }}
        />
      </div>
    </div>
  );
}
