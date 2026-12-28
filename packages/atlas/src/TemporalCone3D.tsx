import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import type { Project, SessionRecord } from '@bordo/domain';
import {
  PALETTE_DARK,
  PALETTE_LIGHT,
  fmtDate,
  trunc,
  type ConeItem,
} from './graphitiGraphModel';

type Props = {
  items: ConeItem[];
  projects: Project[];
  onExploreProject: (projectId: string) => void;
  onInspectDecision: (projectId: string, factId: string) => void;
  onOpenProject: (projectId: string) => void;
  onOpenSession?: (session: SessionRecord) => void;
};

type Preset = 'perspective' | 'top' | 'side';

function detectLightMode(): boolean {
  if (typeof document === 'undefined') return false;
  const el = document.documentElement;
  if (el.getAttribute('data-theme') === 'light') return true;
  if (el.classList.contains('dark')) return false;
  return !window.matchMedia?.('(prefers-color-scheme: dark)').matches;
}

function createNodeTexture(hex: string, isLight: boolean): THREE.CanvasTexture | null {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext?.('2d');
  if (!ctx) return null;
  if (isLight) {
    const aura = ctx.createRadialGradient(32, 32, 10, 32, 32, 30);
    aura.addColorStop(0, `${hex}55`);
    aura.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = aura;
    ctx.fillRect(0, 0, 64, 64);

    ctx.beginPath();
    ctx.arc(32, 32, 16, 0, Math.PI * 2);
    ctx.fillStyle = hex;
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = 'rgba(255,255,255,0.88)';
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(27, 27, 4, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.fill();
  } else {
    const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.28, hex);
    g.addColorStop(0.65, `${hex}44`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
  }
  return new THREE.CanvasTexture(c);
}

export default function TemporalCone3D({
  items,
  projects,
  onExploreProject,
  onInspectDecision,
  onOpenProject,
  onOpenSession,
}: Props) {
  const [onlyRevised, setOnlyRevised] = useState(false);
  const [focusCategory, setFocusCategory] = useState<string>('all');
  const [focusProjectId, setFocusProjectId] = useState<string>('all');
  const [activeBand, setActiveBand] = useState<number>(-1);
  const [timeDepth, setTimeDepth] = useState<number>(100);
  const [preset, setPreset] = useState<Preset>('perspective');
  const [autoRotate, setAutoRotate] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isLight, setIsLight] = useState<boolean>(() => detectLightMode());
  const [webglError, setWebglError] = useState<string | null>(null);

  const hostRef = useRef<HTMLDivElement>(null);
  const labelRef = useRef<HTMLDivElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);

  // Sync theme changes live
  useEffect(() => {
    const obs = new MutationObserver(() => setIsLight(detectLightMode()));
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme'] });
    return () => obs.disconnect();
  }, []);

  const filtered = useMemo(
    () => (onlyRevised ? items.filter((x) => x.revised) : items),
    [items, onlyRevised],
  );

  const categories = useMemo(() => {
    const pal = isLight ? PALETTE_LIGHT : PALETTE_DARK;
    const map = new Map<string, { name: string; count: number }>();
    filtered.forEach((it) => {
      const entry = map.get(it.category) || { name: it.category, count: 0 };
      entry.count += 1;
      map.set(it.category, entry);
    });
    return Array.from(map.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 8)
      .map((c, idx) => ({ ...c, color: pal[idx % pal.length] }));
  }, [filtered, isLight]);

  const activeProjects = useMemo(() => {
    const ids = new Set(filtered.map((x) => x.projectId));
    return projects.filter((p) => ids.has(p.id)).slice(0, 120);
  }, [filtered, projects]);

  const bandCounts = useMemo(
    () => [0, 1, 2, 3].map((b) => filtered.filter((x) => x.bandIdx === b).length),
    [filtered],
  );

  const scopedItems = useMemo(
    () =>
      filtered.filter((x) => {
        if (focusProjectId !== 'all' && x.projectId !== focusProjectId) return false;
        if (focusCategory !== 'all' && x.category !== focusCategory) return false;
        if (activeBand >= 0 && x.bandIdx !== activeBand) return false;
        return true;
      }),
    [filtered, focusProjectId, focusCategory, activeBand],
  );

  const selectedItem = useMemo(
    () => scopedItems.find((x) => x.id === selectedId) || scopedItems[0] || null,
    [scopedItems, selectedId],
  );

  // Refs to drive Three.js imperatively without tearing down WebGL on filter changes
  const apiRef = useRef<{
    applyFocus: (fly?: boolean) => void;
    zoomBy: (d: number) => void;
    setPreset: (p: Preset) => void;
    focusCategory: (cat: string) => void;
    focusProject: (pid: string) => void;
    focusBand: (b: number) => void;
    setDepth: (pct: number) => void;
    reset: () => void;
  } | null>(null);

  const liveState = useRef({
    focusCategory,
    focusProjectId,
    activeBand,
    timeDepth,
    selectedId,
    autoRotate,
  });
  liveState.current = {
    focusCategory,
    focusProjectId,
    activeBand,
    timeDepth,
    selectedId,
    autoRotate,
  };

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    setWebglError(null);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    } catch (err) {
      setWebglError(err instanceof Error ? err.message : 'WebGL indisponível');
      return;
    }

    const w0 = host.clientWidth || 860;
    const h0 = host.clientHeight || 500;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w0, h0);
    host.innerHTML = '';
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(isLight ? 0xeae4d7 : 0x0b0f0d, 0.032);

    const camera = new THREE.PerspectiveCamera(40, w0 / h0, 0.1, 100);
    const camTarget = new THREE.Vector3();
    const desiredTarget = new THREE.Vector3();
    const sph = { theta: 0.6, phi: 1.02, radius: 14.4 };
    const dSph = { ...sph };

    const group = new THREE.Group();
    scene.add(group);

    const Y_TOP = 4.2;
    const Y_BOT = -4.2;
    const R_TOP = 5.0;
    const R_BOT = 1.25;
    const rAt = (y: number) => R_BOT + (R_TOP - R_BOT) * Math.max(0, Math.min(1, (y - Y_BOT) / (Y_TOP - Y_BOT)));

    const catList = categories.length ? categories : [{ name: 'Geral', count: 1, color: isLight ? PALETTE_LIGHT[0] : PALETTE_DARK[0] }];
    const catAngles: Record<string, { startA: number; endA: number; midA: number; color: string }> = {};
    const sectorArcs: THREE.Line[] = [];

    catList.forEach((cat, idx) => {
      const sA = (idx / catList.length) * Math.PI * 2;
      const eA = ((idx + 1) / catList.length) * Math.PI * 2;
      const mA = (sA + eA) / 2;
      catAngles[cat.name] = { startA: sA, endA: eA, midA: mA, color: cat.color };

      group.add(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(Math.cos(sA) * R_BOT, Y_BOT, Math.sin(sA) * R_BOT),
            new THREE.Vector3(Math.cos(sA) * R_TOP, Y_TOP, Math.sin(sA) * R_TOP),
          ]),
          new THREE.LineBasicMaterial({ color: isLight ? 0x2b6b54 : 0x569d82, transparent: true, opacity: 0.14 }),
        ),
      );

      const arcPts: THREE.Vector3[] = [];
      for (let s = 0; s <= 18; s++) {
        const a = sA + 0.03 + (s / 18) * (eA - sA - 0.06);
        arcPts.push(new THREE.Vector3(Math.cos(a) * R_TOP, Y_TOP, Math.sin(a) * R_TOP));
      }
      const arc = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(arcPts),
        new THREE.LineBasicMaterial({ color: new THREE.Color(cat.color), transparent: true, opacity: 0.85 }),
      );
      arc.userData = { category: cat.name };
      group.add(arc);
      sectorArcs.push(arc);
    });

    const strataY = [3.4, 1.1, -1.3, -3.6];
    const strataCols = [0x569d82, 0x6aa7ce, 0xe4ac4e, 0xae96e6];
    const discs: THREE.Mesh[] = [];
    strataY.forEach((y, i) => {
      const r = rAt(y);
      const d = new THREE.Mesh(
        new THREE.CircleGeometry(r, 64),
        new THREE.MeshBasicMaterial({
          color: strataCols[i],
          transparent: true,
          opacity: isLight ? 0.045 : 0.03,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      d.rotation.x = -Math.PI / 2;
      d.position.y = y;
      group.add(d);
      discs.push(d);

      const pts: THREE.Vector3[] = [];
      for (let k = 0; k <= 72; k++) {
        const a = (k / 72) * Math.PI * 2;
        pts.push(new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r));
      }
      group.add(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(pts),
          new THREE.LineBasicMaterial({ color: strataCols[i], transparent: true, opacity: 0.28 }),
        ),
      );
    });

    const cutPts: THREE.Vector3[] = [];
    for (let k = 0; k <= 64; k++) {
      const a = (k / 64) * Math.PI * 2;
      cutPts.push(new THREE.Vector3(Math.cos(a), 0, Math.sin(a)));
    }
    const cutRing = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(cutPts),
      new THREE.LineBasicMaterial({ color: isLight ? 0x2b6b54 : 0x8ef0c8, transparent: true, opacity: 0.85 }),
    );
    group.add(cutRing);

    const texByCat: Record<string, THREE.CanvasTexture | null> = {};
    catList.forEach((c) => {
      texByCat[c.name] = createNodeTexture(c.color, isLight);
    });
    const texRev = createNodeTexture(isLight ? '#c23b1c' : '#ff6b42', isLight);

    const hitsList: THREE.Mesh[] = [];
    const threads: THREE.Line[] = [];
    const byProj: Record<string, { cat: string; pts: THREE.Vector3[] }> = {};
    const hitGeo = new THREE.SphereGeometry(0.26, 8, 8);
    const maxAge = Math.max(10, ...filtered.map((x) => Math.min(x.ageDays || 0, 60)));

    filtered.forEach((it, idx) => {
      const norm = Math.log1p(Math.min(it.ageDays || 0, 90)) / Math.log1p(Math.max(maxAge, 45));
      const y = Y_TOP - 0.35 - norm * (Y_TOP - Y_BOT - 0.7);
      const sec = catAngles[it.category] || catAngles[catList[0].name];
      const span = Math.max(0.2, (sec.endA - sec.startA) * 0.78);
      const ang = sec.midA + ((((it.pIdx * 29 + idx * 17) % 100) / 100) - 0.5) * span;
      const r = rAt(y) * (it.revised ? 0.9 : it.type === 'sessão' ? 0.76 : 0.46 + ((idx * 19) % 34) / 100);
      const pos = new THREE.Vector3(Math.cos(ang) * r, y, Math.sin(ang) * r);

      const sp = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: it.revised ? texRev : texByCat[it.category] || texByCat[catList[0].name],
          transparent: true,
          opacity: 0.94,
          blending: isLight ? THREE.NormalBlending : THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      const bs = it.revised ? 0.58 : 0.44;
      sp.scale.set(bs, bs, 1);
      sp.position.copy(pos);
      group.add(sp);

      const hm = new THREE.Mesh(hitGeo, new THREE.MeshBasicMaterial({ visible: false }));
      hm.position.copy(pos);
      hm.userData = { item: it, sp, bs, y };
      group.add(hm);
      hitsList.push(hm);

      if (!byProj[it.projectId]) byProj[it.projectId] = { cat: it.category, pts: [] };
      byProj[it.projectId].pts.push(pos);
    });

    Object.entries(byProj).forEach(([pid, b]) => {
      if (b.pts.length < 2) return;
      b.pts.sort((a, c) => c.y - a.y);
      const col = new THREE.Color((catAngles[b.cat] && catAngles[b.cat].color) || '#569d82');
      const l = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(new THREE.CatmullRomCurve3(b.pts.slice(0, 14)).getPoints(40)),
        new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: isLight ? 0.48 : 0.34 }),
      );
      l.userData = { projectId: pid, category: b.cat };
      group.add(l);
      threads.push(l);
    });

    const reticle = new THREE.Mesh(
      new THREE.RingGeometry(0.3, 0.36, 32),
      new THREE.MeshBasicMaterial({ color: isLight ? 0x141a16 : 0xffffff, transparent: true, opacity: 0.92, side: THREE.DoubleSide }),
    );
    reticle.visible = false;
    group.add(reticle);

    const selPos = new THREE.Vector3();

    function applyFocus(fly?: boolean) {
      const st = liveState.current;
      const cutY = Y_BOT + (st.timeDepth / 100) * (Y_TOP - Y_BOT);
      cutRing.position.y = cutY;
      cutRing.scale.set(rAt(cutY), 1, rAt(cutY));
      cutRing.visible = st.timeDepth < 99;

      let selM: THREE.Mesh | null = null;
      hitsList.forEach((m) => {
        const it = m.userData.item as ConeItem;
        const isSel = it.id === st.selectedId;
        if (isSel) selM = m;
        const vis =
          (st.focusProjectId === 'all' || it.projectId === st.focusProjectId) &&
          (st.focusCategory === 'all' || it.category === st.focusCategory) &&
          (st.activeBand < 0 || it.bandIdx === st.activeBand) &&
          (st.timeDepth >= 99 || m.userData.y <= cutY + 0.15);
        const sp = m.userData.sp as THREE.Sprite;
        sp.material.opacity = isSel ? 1 : vis ? 0.94 : 0.08;
        const s = isSel ? m.userData.bs * 1.45 : vis ? m.userData.bs : m.userData.bs * 0.55;
        sp.scale.set(s, s, 1);
      });

      threads.forEach((l) => {
        const mat = l.material as THREE.LineBasicMaterial;
        const match =
          (st.focusProjectId === 'all' || l.userData.projectId === st.focusProjectId) &&
          (st.focusCategory === 'all' || l.userData.category === st.focusCategory);
        mat.opacity = match ? (st.focusProjectId !== 'all' ? 0.78 : 0.36) : 0.04;
      });

      sectorArcs.forEach((a) => {
        const mat = a.material as THREE.LineBasicMaterial;
        mat.opacity = st.focusCategory === 'all' || a.userData.category === st.focusCategory ? 0.9 : 0.14;
      });

      discs.forEach((d, i) => {
        const mat = d.material as THREE.MeshBasicMaterial;
        mat.opacity = st.activeBand === i ? 0.14 : isLight ? 0.045 : 0.03;
      });

      const lbl = labelRef.current;
      if (selM) {
        const found = selM as THREE.Mesh;
        reticle.visible = true;
        reticle.position.copy(found.position);
        selPos.copy(found.position).add(new THREE.Vector3(0, 0.36, 0));
        if (lbl) {
          const it = found.userData.item as ConeItem;
          lbl.textContent = `${trunc(it.projectName, 14)} · ${trunc(it.title, 24)}`;
          lbl.style.display = 'block';
        }
        if (fly) {
          desiredTarget.set(0, found.position.y * 0.6, 0);
          dSph.theta = Math.atan2(found.position.x, found.position.z);
          dSph.radius = Math.min(dSph.radius, 11.4);
        }
      } else {
        reticle.visible = false;
        if (lbl) lbl.style.display = 'none';
      }
    }

    applyFocus(false);

    const ray = new THREE.Raycaster();
    const ptr = new THREE.Vector2(-99, -99);
    let dragging = false;
    let moved = false;
    let lx = 0;
    let ly = 0;
    const dom = renderer.domElement;

    const onDown = (e: PointerEvent) => {
      dragging = true;
      moved = false;
      lx = e.clientX;
      ly = e.clientY;
      setAutoRotate(false);
    };
    const onMove = (e: PointerEvent) => {
      const rect = dom.getBoundingClientRect();
      ptr.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      ptr.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      const tip = tooltipRef.current;
      if (dragging) {
        const dx = e.clientX - lx;
        const dy = e.clientY - ly;
        if (Math.abs(dx) + Math.abs(dy) > 3) moved = true;
        lx = e.clientX;
        ly = e.clientY;
        dSph.theta -= dx * 0.0065;
        dSph.phi = Math.max(0.38, Math.min(1.44, dSph.phi - dy * 0.005));
        if (tip) tip.style.display = 'none';
        return;
      }
      ray.setFromCamera(ptr, camera);
      const h = ray.intersectObjects(hitsList, false);
      if (h.length && tip) {
        const it = h[0].object.userData.item as ConeItem;
        dom.style.cursor = 'pointer';
        tip.style.display = 'block';
        tip.style.left = `${Math.min(rect.width - 280, Math.max(12, e.clientX - rect.left + 12))}px`;
        tip.style.top = `${Math.min(rect.height - 84, Math.max(12, e.clientY - rect.top - 10))}px`;
        tip.innerHTML = `<div style="font-family:var(--font-mono);font-size:10px;opacity:0.8;margin-bottom:2px">${it.revised ? 'REVISÃO · ' : ''}${it.projectName} · ${it.stratum}</div><div>${trunc(it.title, 82)}</div>`;
      } else {
        dom.style.cursor = 'grab';
        if (tip) tip.style.display = 'none';
      }
    };
    const onUp = (e: PointerEvent) => {
      if (!dragging) return;
      dragging = false;
      if (!moved) {
        const rect = dom.getBoundingClientRect();
        ptr.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        ptr.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        ray.setFromCamera(ptr, camera);
        const h = ray.intersectObjects(hitsList, false);
        if (h.length) {
          const it = h[0].object.userData.item as ConeItem;
          setSelectedId(it.id);
          setFocusProjectId(it.projectId);
        }
      }
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      dSph.radius = Math.max(7.2, Math.min(21, dSph.radius + Math.max(-24, Math.min(24, e.deltaY)) * 0.015));
    };
    const onResize = () => {
      const w = host.clientWidth || 860;
      const h = host.clientHeight || 500;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };

    dom.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    dom.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('resize', onResize);

    apiRef.current = {
      applyFocus,
      zoomBy(d) {
        dSph.radius = Math.max(7.2, Math.min(21, dSph.radius + d));
      },
      setPreset(p) {
        desiredTarget.set(0, 0, 0);
        dSph.phi = p === 'top' ? 0.22 : p === 'side' ? 1.42 : 1.02;
        dSph.radius = 14.4;
      },
      focusCategory(cat) {
        const s = catAngles[cat];
        if (cat !== 'all' && s) {
          dSph.theta = Math.atan2(Math.cos(s.midA), Math.sin(s.midA));
          dSph.radius = 12.4;
        } else {
          desiredTarget.set(0, 0, 0);
          dSph.radius = 14.4;
        }
      },
      focusProject(pid) {
        const p = projects.find((x) => x.id === pid);
        const s = p && catAngles[(p.category || 'Outros').trim()];
        if (pid !== 'all' && s) {
          dSph.theta = Math.atan2(Math.cos(s.midA), Math.sin(s.midA));
          dSph.radius = 11.8;
        } else {
          desiredTarget.set(0, 0, 0);
          dSph.radius = 14.4;
        }
      },
      focusBand(b) {
        desiredTarget.set(0, b >= 0 ? strataY[b] : 0, 0);
        dSph.radius = b >= 0 ? 11.4 : 14.4;
      },
      setDepth(pct) {
        desiredTarget.set(0, pct < 98 ? (Y_BOT + (pct / 100) * (Y_TOP - Y_BOT)) * 0.55 : 0, 0);
      },
      reset() {
        desiredTarget.set(0, 0, 0);
        dSph.theta = 0.6;
        dSph.phi = 1.02;
        dSph.radius = 14.4;
      },
    };

    const pv = new THREE.Vector3();
    let rafId = 0;
    const tick = () => {
      rafId = requestAnimationFrame(tick);
      if (liveState.current.autoRotate && !dragging) dSph.theta += 0.0025;
      sph.theta += (dSph.theta - sph.theta) * 0.09;
      sph.phi += (dSph.phi - sph.phi) * 0.09;
      sph.radius += (dSph.radius - sph.radius) * 0.09;
      camTarget.lerp(desiredTarget, 0.09);
      camera.position.set(
        camTarget.x + sph.radius * Math.sin(sph.phi) * Math.sin(sph.theta),
        camTarget.y + sph.radius * Math.cos(sph.phi),
        camTarget.z + sph.radius * Math.sin(sph.phi) * Math.cos(sph.theta),
      );
      camera.lookAt(camTarget);

      if (reticle.visible && labelRef.current) {
        reticle.lookAt(camera.position);
        pv.copy(selPos).project(camera);
        const w = host.clientWidth || 860;
        const h = host.clientHeight || 500;
        labelRef.current.style.opacity = pv.z <= 1 ? '1' : '0';
        labelRef.current.style.left = `${((pv.x * 0.5 + 0.5) * w).toFixed(1)}px`;
        labelRef.current.style.top = `${((-pv.y * 0.5 + 0.5) * h).toFixed(1)}px`;
      }
      renderer.render(scene, camera);
    };
    tick();

    return () => {
      cancelAnimationFrame(rafId);
      dom.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      dom.removeEventListener('wheel', onWheel);
      window.removeEventListener('resize', onResize);
      apiRef.current = null;
      renderer.dispose();
      if (dom.parentNode) dom.parentNode.removeChild(dom);
    };
  }, [filtered, categories, isLight, projects]);

  useEffect(() => {
    apiRef.current?.applyFocus(Boolean(selectedId));
  }, [focusCategory, focusProjectId, activeBand, timeDepth, selectedId]);

  const totalRev = useMemo(() => items.filter((x) => x.revised).length, [items]);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-lg border border-line bg-card p-0.5">
          <button
            type="button"
            className={`rounded-md px-2.5 py-1 text-xs ${!onlyRevised ? 'bg-accent text-white font-medium' : 'text-muted-foreground hover:text-foreground'}`}
            onClick={() => setOnlyRevised(false)}
          >
            Tudo ({items.length})
          </button>
          <button
            type="button"
            className={`rounded-md px-2.5 py-1 text-xs ${onlyRevised ? 'bg-accent text-white font-medium' : 'text-muted-foreground hover:text-foreground'}`}
            onClick={() => setOnlyRevised(true)}
          >
            Só revisões ({totalRev})
          </button>
        </div>

        <div className="inline-flex rounded-lg border border-line bg-card p-0.5">
          {(
            [
              ['perspective', 'Perspectiva'],
              ['top', 'Topo / Setores'],
              ['side', 'Corte Lateral'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={`rounded-md px-2.5 py-1 text-xs ${preset === id ? 'bg-secondary text-foreground font-medium' : 'text-muted-foreground hover:text-foreground'}`}
              onClick={() => {
                setPreset(id);
                apiRef.current?.setPreset(id);
              }}
            >
              {label}
            </button>
          ))}
        </div>

        <button
          type="button"
          className={`ml-auto rounded-lg border px-2.5 py-1 text-xs ${autoRotate ? 'border-accent bg-accent text-white' : 'border-line bg-card text-foreground'}`}
          onClick={() => setAutoRotate((v) => !v)}
        >
          ⟳ Girar
        </button>
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="overflow-hidden rounded-xl border border-line bg-card">
          {/* Scalable Category + Project picker */}
          <div className="flex flex-wrap items-center gap-1.5 border-b border-line bg-card/80 px-3 py-2">
            <select
              className="rounded-full border border-line bg-background px-2.5 py-1 text-xs text-foreground"
              value={focusProjectId}
              onChange={(e) => {
                const v = e.target.value;
                setFocusProjectId(v);
                apiRef.current?.focusProject(v);
              }}
            >
              <option value="all">Todos os projetos ({activeProjects.length})</option>
              {activeProjects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>

            <button
              type="button"
              className={`rounded-full border px-2.5 py-1 text-xs ${focusCategory === 'all' ? 'border-accent bg-accent/15 text-foreground font-medium' : 'border-line text-muted-foreground hover:text-foreground'}`}
              onClick={() => {
                setFocusCategory('all');
                setFocusProjectId('all');
                apiRef.current?.focusCategory('all');
              }}
            >
              Todas ({categories.length})
            </button>
            {categories.map((c) => (
              <button
                key={c.name}
                type="button"
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs ${focusCategory === c.name ? 'text-foreground font-medium' : 'border-line text-muted-foreground hover:text-foreground'}`}
                style={focusCategory === c.name ? { borderColor: c.color, backgroundColor: `${c.color}22` } : undefined}
                onClick={() => {
                  const next = focusCategory === c.name ? 'all' : c.name;
                  setFocusCategory(next);
                  setFocusProjectId('all');
                  apiRef.current?.focusCategory(next);
                }}
              >
                <span className="inline-block h-2 w-2 rounded-full" style={{ backgroundColor: c.color }} />
                {c.name}
              </button>
            ))}
          </div>

          <div
            className="relative h-[500px] w-full overflow-hidden"
            style={{
              background: isLight
                ? 'radial-gradient(ellipse at 50% 24%, rgba(43,107,84,0.08), transparent 58%), #eae4d7'
                : 'radial-gradient(ellipse at 50% 24%, rgba(86,157,130,0.11), transparent 58%), #0b0f0d',
            }}
          >
            {webglError ? (
              <div className="flex h-full items-center justify-center p-6 text-xs text-muted-foreground">
                WebGL indisponível neste ambiente ({webglError}). Use os modos Explorar, Conceitos ou Decisões.
              </div>
            ) : (
              <div ref={hostRef} className="absolute inset-0 h-full w-full cursor-grab active:cursor-grabbing" />
            )}

            <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
              <div
                ref={labelRef}
                className="absolute hidden -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded-full border border-white/60 bg-accent px-2.5 py-0.5 text-[11px] font-medium text-white shadow"
              />
            </div>

            <div className="absolute left-3 top-1/2 z-20 flex -translate-y-1/2 flex-col gap-1.5">
              {(
                [
                  [0, 'Superfície · 48h', '#569d82'],
                  [1, 'Recente · 2–7d', '#6aa7ce'],
                  [2, 'Intermed. · 7–30d', '#e4ac4e'],
                  [3, 'Subsolo · +30d', '#ae96e6'],
                ] as const
              ).map(([idx, label, col]) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => {
                    const next = activeBand === idx ? -1 : idx;
                    setActiveBand(next);
                    apiRef.current?.focusBand(next);
                  }}
                  className={`rounded-lg border px-2.5 py-1.5 text-left font-mono text-[10px] backdrop-blur ${
                    activeBand === idx
                      ? 'bg-card/95 text-foreground font-semibold'
                      : 'border-line bg-card/75 text-muted-foreground hover:text-foreground'
                  }`}
                  style={{ borderLeftWidth: 3, borderLeftColor: col }}
                >
                  <div>{label}</div>
                  <div className="opacity-75">{bandCounts[idx]} nós</div>
                </button>
              ))}
            </div>

            <div className="absolute bottom-9 right-3 z-20 flex flex-col gap-1">
              <button
                type="button"
                onClick={() => apiRef.current?.zoomBy(-2.2)}
                className="grid h-7 w-7 place-items-center rounded-md border border-line bg-card/85 font-mono text-sm text-foreground"
                title="Aproximar"
              >
                +
              </button>
              <button
                type="button"
                onClick={() => apiRef.current?.zoomBy(2.2)}
                className="grid h-7 w-7 place-items-center rounded-md border border-line bg-card/85 font-mono text-sm text-foreground"
                title="Afastar"
              >
                −
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveBand(-1);
                  setFocusCategory('all');
                  setFocusProjectId('all');
                  setTimeDepth(100);
                  apiRef.current?.reset();
                }}
                className="grid h-7 w-7 place-items-center rounded-md border border-line bg-card/85 font-mono text-sm text-foreground"
                title="Resetar vista"
              >
                ⌖
              </button>
            </div>

            <div
              ref={tooltipRef}
              className="pointer-events-none absolute z-30 hidden max-w-[260px] rounded-lg border border-accent/50 bg-[#0b100e]/95 px-2.5 py-2 text-[11px] text-[#eef5f1] shadow-lg"
            />
          </div>

          <div className="flex items-center gap-3 border-t border-line bg-card px-3.5 py-2">
            <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Corte temporal</span>
            <input
              type="range"
              min={15}
              max={100}
              value={timeDepth}
              onChange={(e) => {
                const v = Number(e.target.value) || 100;
                setTimeDepth(v);
                apiRef.current?.setDepth(v);
              }}
              className="flex-1 accent-[var(--accent)]"
            />
            <span className="rounded-full border border-line px-2 py-0.5 font-mono text-[10px] text-muted-foreground">
              {timeDepth >= 99 ? 'Todos os tempos' : `Profundidade ${timeDepth}%`}
            </span>
          </div>
        </div>

        {/* Right Inspector */}
        <aside className="flex max-h-[600px] flex-col gap-3 overflow-y-auto rounded-xl border border-line bg-card p-3.5">
          {selectedItem ? (
            <>
              <div className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                {selectedItem.category} · {selectedItem.stratum}
              </div>
              <h3 className="font-serif text-base font-medium leading-snug text-foreground">
                {selectedItem.title}
              </h3>
              <div className="flex flex-wrap gap-1.5">
                <span className="rounded-full bg-accent/15 px-2 py-0.5 font-mono text-[10px] text-accent">
                  {selectedItem.projectName}
                </span>
                <span className="rounded-full border border-line px-2 py-0.5 font-mono text-[10px] text-muted-foreground">
                  {selectedItem.revised ? 'Revisão de rumo' : selectedItem.type}
                </span>
                <span className="rounded-full border border-line px-2 py-0.5 font-mono text-[10px] text-muted-foreground">
                  {fmtDate(selectedItem.at)}
                </span>
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground">{selectedItem.detail}</p>
              <div className="flex flex-wrap gap-1.5">
                {selectedItem.factId && (
                  <button
                    type="button"
                    className="rounded-md bg-accent px-2.5 py-1 text-xs font-medium text-white"
                    onClick={() => onInspectDecision(selectedItem.projectId, selectedItem.factId!)}
                  >
                    Ver anatomia →
                  </button>
                )}
                <button
                  type="button"
                  className="rounded-md border border-line px-2.5 py-1 text-xs text-foreground hover:bg-secondary"
                  onClick={() => onExploreProject(selectedItem.projectId)}
                >
                  Explorar projeto
                </button>
                <button
                  type="button"
                  className="rounded-md border border-line px-2.5 py-1 text-xs text-foreground hover:bg-secondary"
                  onClick={() => onOpenProject(selectedItem.projectId)}
                >
                  Abrir ficha
                </button>
                {selectedItem.session && onOpenSession && (
                  <button
                    type="button"
                    className="rounded-md border border-line px-2.5 py-1 text-xs text-foreground hover:bg-secondary"
                    onClick={() => onOpenSession(selectedItem.session!)}
                  >
                    Abrir sessão ↗
                  </button>
                )}
              </div>
            </>
          ) : (
            <p className="text-xs text-muted-foreground">Nenhum registro neste recorte.</p>
          )}

          <div className="mt-1 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
            Linha do tempo ({scopedItems.length} nós)
          </div>
          <div className="flex flex-col gap-1.5">
            {scopedItems.slice(0, 10).map((it) => (
              <button
                key={it.id}
                type="button"
                onClick={() => setSelectedId(it.id)}
                className={`rounded-lg border p-2 text-left transition ${
                  selectedItem?.id === it.id
                    ? 'border-accent bg-accent/10'
                    : 'border-line bg-background/60 hover:border-foreground/20'
                }`}
              >
                <div className="text-xs font-medium text-foreground">{trunc(it.title, 62)}</div>
                <div className="mt-0.5 flex justify-between font-mono text-[10px] text-muted-foreground">
                  <span>{trunc(it.projectName, 18)}</span>
                  <span>{fmtDate(it.at)}</span>
                </div>
              </button>
            ))}
          </div>
        </aside>
      </div>
    </div>
  );
}
