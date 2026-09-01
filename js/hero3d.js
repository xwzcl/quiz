// Quizzy — hero uchun 3D savol belgisi (Three.js)
import * as THREE from 'three';

const canvas = document.getElementById('heroCanvas');
if (canvas) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 100);
  camera.position.set(0, 0, 9);

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

  const palette = { accent: 0x14b8a6, solid: 0x0b1f22, faint: 0xdce7e7 };
  function readTheme() {
    const css = getComputedStyle(document.documentElement);
    const hex = (name, fb) => {
      const v = css.getPropertyValue(name).trim();
      return v ? new THREE.Color(v).getHex() : fb;
    };
    palette.accent = hex('--accent', 0x14b8a6);
    palette.solid = hex('--text', 0x0b1f22);
    palette.faint = hex('--border', 0xdce7e7);
  }
  readTheme();

  // ---- lights
  scene.add(new THREE.AmbientLight(0xffffff, 0.55));
  const key = new THREE.DirectionalLight(0xffffff, 1.5);
  key.position.set(4, 6, 6);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xffffff, 0.6);
  rim.position.set(-5, -2, 3);
  scene.add(rim);

  // ---- materials
  const matAccent = new THREE.MeshStandardMaterial({
    color: palette.accent,
    roughness: 0.28,
    metalness: 0.15
  });
  const matWire = new THREE.MeshBasicMaterial({
    color: palette.faint,
    wireframe: true,
    transparent: true,
    opacity: 0.9
  });
  const matSolid = new THREE.MeshStandardMaterial({
    color: palette.solid,
    roughness: 0.45,
    metalness: 0.05
  });

  // ---- 3D question mark
  const mark = new THREE.Group();
  const hook = new THREE.Mesh(
    new THREE.TorusGeometry(1.05, 0.34, 28, 60, Math.PI * 1.35),
    matAccent
  );
  hook.rotation.z = -Math.PI * 0.28;
  hook.position.y = 1.15;
  mark.add(hook);

  const stem = new THREE.Mesh(new THREE.CapsuleGeometry(0.34, 0.72, 12, 24), matAccent);
  stem.position.set(0.36, -0.15, 0);
  mark.add(stem);

  const dot = new THREE.Mesh(new THREE.SphereGeometry(0.4, 32, 24), matAccent);
  dot.position.set(0.36, -1.5, 0);
  mark.add(dot);
  scene.add(mark);

  // ---- floating accents
  const floaters = [];
  const geos = [
    new THREE.IcosahedronGeometry(0.55, 0),
    new THREE.BoxGeometry(0.72, 0.72, 0.72),
    new THREE.OctahedronGeometry(0.6, 0),
    new THREE.TorusGeometry(0.42, 0.15, 16, 32),
    new THREE.TetrahedronGeometry(0.62, 0),
    new THREE.DodecahedronGeometry(0.5, 0)
  ];
  const spots = [
    [-3.2, 1.9, -1],
    [3.3, 1.4, -1.6],
    [-2.9, -1.8, 0.4],
    [3.0, -2.0, 0.2],
    [-1.6, 2.7, -2.4],
    [2.0, 2.9, -2.8]
  ];
  spots.forEach((p, i) => {
    const m = new THREE.Mesh(geos[i], i % 2 === 0 ? matWire : matSolid);
    m.position.set(p[0], p[1], p[2]);
    m.rotation.set(Math.random() * 3, Math.random() * 3, 0);
    m.userData = { base: p.slice(), sp: 0.25 + Math.random() * 0.4, ph: Math.random() * 6 };
    floaters.push(m);
    scene.add(m);
  });

  // ---- pointer
  const pointer = { x: 0, y: 0, tx: 0, ty: 0 };
  window.addEventListener('pointermove', (e) => {
    pointer.tx = (e.clientX / window.innerWidth) * 2 - 1;
    pointer.ty = (e.clientY / window.innerHeight) * 2 - 1;
  });
  window.addEventListener('deviceorientation', (e) => {
    if (e.gamma != null) pointer.tx = Math.max(-1, Math.min(1, e.gamma / 30));
    if (e.beta != null) pointer.ty = Math.max(-1, Math.min(1, (e.beta - 45) / 40));
  });

  document.addEventListener('themechange', () => {
    readTheme();
    matAccent.color.setHex(palette.accent);
    matWire.color.setHex(palette.faint);
    matSolid.color.setHex(palette.solid);
  });

  function resize() {
    const r = canvas.getBoundingClientRect();
    const w = Math.max(1, r.width);
    const h = Math.max(1, r.height);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.fov = w < 520 ? 52 : 42;
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(canvas);
  resize();

  // THREE.Clock yangi versiyalarda "deprecated" (konsolda ogohlantirish
  // chiqarardi). Bizga faqat boshlanishdan beri o'tgan sekund kerak —
  // performance.now() bilan hisoblanadi, hech qanday qo'shimcha modul kerak emas.
  const startedAt = performance.now();
  let visible = true;
  document.addEventListener('visibilitychange', () => (visible = !document.hidden));

  function frame() {
    requestAnimationFrame(frame);
    if (!visible) return;
    const t = (performance.now() - startedAt) / 1000;
    pointer.x += (pointer.tx - pointer.x) * 0.06;
    pointer.y += (pointer.ty - pointer.y) * 0.06;

    mark.rotation.y = pointer.x * 0.75 + Math.sin(t * 0.35) * 0.25;
    mark.rotation.x = pointer.y * 0.4 + Math.sin(t * 0.5) * 0.06;
    mark.position.y = Math.sin(t * 0.8) * 0.16;

    floaters.forEach((m, i) => {
      const d = m.userData;
      m.rotation.x += 0.0035 * (i % 2 ? 1 : -1);
      m.rotation.y += 0.005;
      m.position.y = d.base[1] + Math.sin(t * d.sp + d.ph) * 0.4;
      m.position.x = d.base[0] + pointer.x * (0.5 + i * 0.08);
      m.position.z = d.base[2] + pointer.y * 0.35;
    });

    camera.position.x = pointer.x * 0.5;
    camera.position.y = -pointer.y * 0.4;
    camera.lookAt(0, 0, 0);
    renderer.render(scene, camera);
  }
  frame();
}
