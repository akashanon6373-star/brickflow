"use client";

import { useEffect, useRef, useState } from "react";

export interface Chapter {
  id: string;
  label: string;
}

const BRICK_COLORS = [0xfdbe45, 0xb9a8ff, 0x8fd3ff, 0xffa8cf, 0x9be7a8, 0xffad8a];
const LAYERS = 12;
const PER_LAYER = 10;
const BRICK_HEIGHT = 1.2;
const LOADER_DOTS = 9;

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
const ease = (t: number) => t * t * (3 - 2 * t);

/**
 * The home page backdrop: loose 3D bricks that fly in and build a tower as the page scrolls,
 * plus the loading screen, the viewport frame, the chapter index and the bottom bar.
 */
export function Immersive({ chapters }: { chapters: Chapter[] }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [loaded, setLoaded] = useState(0);
  const [active, setActive] = useState(chapters[0]?.id);

  useEffect(() => {
    const node = canvas.current;
    if (!node) return;
    let disposed = false;
    let cleanup = () => {};
    // Never leave the loading screen up if WebGL is slow or unavailable.
    const giveUp = setTimeout(() => setLoaded(100), 6000);

    (async () => {
      const THREE = await import("three");
      const { mergeGeometries } = await import("three/addons/utils/BufferGeometryUtils.js");
      if (disposed) return;
      setLoaded(40);

      let renderer: import("three").WebGLRenderer;
      try {
        renderer = new THREE.WebGLRenderer({ canvas: node, antialias: true, alpha: true });
      } catch {
        setLoaded(100);
        return;
      }
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

      const scene = new THREE.Scene();
      scene.fog = new THREE.Fog(0x020a18, 22, 62);
      const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 120);

      scene.add(new THREE.HemisphereLight(0xcfd8ff, 0x05102a, 1.1));
      const sun = new THREE.DirectionalLight(0xffffff, 2.2);
      sun.position.set(8, 14, 6);
      scene.add(sun);
      const core = new THREE.PointLight(0x8fa4ff, 60, 30);
      scene.add(core);

      const grid = new THREE.GridHelper(120, 120, 0x40528f, 0x14204a);
      grid.position.y = -0.62;
      scene.add(grid);

      // One 2×1 brick: a body with two studs, merged so every brick is a single instance.
      const body = new THREE.BoxGeometry(2, BRICK_HEIGHT, 1);
      const studs = [-0.5, 0.5].map((x) => new THREE.CylinderGeometry(0.28, 0.28, 0.22, 20).translate(x, BRICK_HEIGHT / 2 + 0.11, 0));
      const brick = mergeGeometries([body, ...studs]);
      const material = new THREE.MeshStandardMaterial({ roughness: 0.42, metalness: 0.08 });
      const count = LAYERS * PER_LAYER;
      const mesh = new THREE.InstancedMesh(brick, material, count);
      scene.add(mesh);

      const radius = (PER_LAYER * 2.06) / (2 * Math.PI);
      const home: { position: import("three").Vector3; rotation: import("three").Quaternion }[] = [];
      const away: { position: import("three").Vector3; rotation: import("three").Quaternion; spin: import("three").Vector3 }[] = [];
      const color = new THREE.Color();
      // Seeded so the scatter looks the same on every visit.
      let seed = 7;
      const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

      for (let i = 0; i < count; i++) {
        const layer = Math.floor(i / PER_LAYER);
        // Alternate layers are offset by half a brick, like a real wall.
        const angle = ((i % PER_LAYER) + (layer % 2) * 0.5) * ((2 * Math.PI) / PER_LAYER);
        home.push({
          position: new THREE.Vector3(Math.cos(angle) * radius, layer * BRICK_HEIGHT, Math.sin(angle) * radius),
          rotation: new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -angle + Math.PI / 2, 0)),
        });
        const direction = new THREE.Vector3(random() - 0.5, random() - 0.3, random() - 0.5).normalize();
        away.push({
          position: direction.multiplyScalar(5 + random() * 9).add(new THREE.Vector3(0, 6, 0)),
          rotation: new THREE.Quaternion().setFromEuler(new THREE.Euler(random() * 6.3, random() * 6.3, random() * 6.3)),
          spin: new THREE.Vector3(random() - 0.5, random() - 0.5, random() - 0.5),
        });
        mesh.setColorAt(i, color.setHex(BRICK_COLORS[(i * 7 + layer) % BRICK_COLORS.length]));
      }
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      setLoaded(80);

      const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const dummy = new THREE.Object3D();
      const drift = new THREE.Quaternion();
      const euler = new THREE.Euler();
      const target = new THREE.Vector3();
      let progress = 0;
      let frame = 0;
      let first = true;

      const resize = () => {
        const { clientWidth: width, clientHeight: height } = node;
        if (width === 0 || height === 0) return;
        renderer.setSize(width, height, false);
        camera.aspect = width / height;
        camera.updateProjectionMatrix();
      };
      resize();
      window.addEventListener("resize", resize);

      const render = (now: number) => {
        frame = requestAnimationFrame(render);
        if (document.hidden) return;
        const time = reduceMotion ? 0 : now / 1000;
        const scrollable = document.documentElement.scrollHeight - window.innerHeight;
        const wanted = scrollable > 0 ? clamp01(window.scrollY / scrollable) : 0;
        progress = reduceMotion ? wanted : progress + (wanted - progress) * 0.07;

        for (let i = 0; i < count; i++) {
          const layer = Math.floor(i / PER_LAYER);
          // The tower builds from the bottom up between the first and the last chapter.
          const t = ease(clamp01((progress * 1.3 - (layer / LAYERS) * 0.85) / 0.3));
          const from = away[i];
          dummy.position.lerpVectors(from.position, home[i].position, t);
          dummy.position.y += Math.sin(time * 0.6 + i) * 0.5 * (1 - t);
          euler.set(from.spin.x * time * 0.4, from.spin.y * time * 0.4, from.spin.z * time * 0.4);
          drift.setFromEuler(euler).premultiply(from.rotation);
          dummy.quaternion.slerpQuaternions(drift, home[i].rotation, t);
          dummy.updateMatrix();
          mesh.setMatrixAt(i, dummy.matrix);
        }
        mesh.instanceMatrix.needsUpdate = true;

        const built = clamp01(progress * 1.3);
        const orbit = progress * Math.PI * 1.5 + time * 0.04 + 0.6;
        // Stays outside the cloud of loose bricks so none of them fills the screen.
        const distance = 34 - 7 * Math.sin(progress * Math.PI);
        camera.position.set(Math.cos(orbit) * distance, 6 + built * 8, Math.sin(orbit) * distance);
        target.set(0, 2 + built * LAYERS * BRICK_HEIGHT * 0.42, 0);
        camera.lookAt(target);
        core.position.set(0, 1 + built * LAYERS * BRICK_HEIGHT * 0.6, 0);

        renderer.render(scene, camera);
        if (first) {
          first = false;
          setLoaded(100);
        }
      };
      frame = requestAnimationFrame(render);

      cleanup = () => {
        cancelAnimationFrame(frame);
        window.removeEventListener("resize", resize);
        brick.dispose();
        body.dispose();
        studs.forEach((stud) => stud.dispose());
        material.dispose();
        grid.dispose();
        renderer.dispose();
      };
      if (disposed) cleanup();
    })().catch(() => setLoaded(100));

    return () => {
      disposed = true;
      clearTimeout(giveUp);
      cleanup();
    };
  }, []);

  // Highlights the chapter that currently fills the middle of the screen.
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) if (entry.isIntersecting) setActive(entry.target.id);
      },
      { rootMargin: "-45% 0px -45% 0px" },
    );
    for (const chapter of chapters) {
      const section = document.getElementById(chapter.id);
      if (section) observer.observe(section);
    }
    return () => observer.disconnect();
  }, [chapters]);

  const done = loaded >= 100;
  const index = Math.max(0, chapters.findIndex((chapter) => chapter.id === active));

  return (
    <>
      <div className="stage" aria-hidden="true">
        <canvas ref={canvas} />
      </div>
      <div className="frame" aria-hidden="true" />

      <div className="loader" data-done={done} aria-hidden={done} role="status">
        <p className="eyebrow">{loaded}%</p>
        <div className="loader-dots">
          {Array.from({ length: LOADER_DOTS }, (_, i) => (
            <span key={i} data-on={i < Math.round((loaded / 100) * LOADER_DOTS)} />
          ))}
        </div>
        <p className="eyebrow">{done ? "Ready to explore" : "Loading bricks"}</p>
      </div>

      <nav aria-label="Chapters" className="fixed left-8 top-1/2 z-30 hidden -translate-y-1/2 flex-col gap-3 min-[1480px]:flex">
        {chapters.map((chapter) => (
          <a
            key={chapter.id}
            href={`#${chapter.id}`}
            aria-current={chapter.id === active ? "true" : undefined}
            className={`eyebrow flex items-center gap-2 transition-colors hover:text-ink ${chapter.id === active ? "!text-ink" : ""}`}
          >
            <span className={`h-1.5 w-1.5 ${chapter.id === active ? "bg-ink" : "bg-transparent"}`} />
            {chapter.label}
          </a>
        ))}
      </nav>

      <div className="hud-bar eyebrow" aria-hidden="true">
        <span className="hidden border-r border-rule sm:block">Test mode · simulated events</span>
        <span className="mx-auto">{index < chapters.length - 1 ? "⋮ Scroll to explore" : "End of tour"}</span>
        <span className="hidden border-l border-rule sm:block">
          {String(index + 1).padStart(2, "0")} / {String(chapters.length).padStart(2, "0")}
        </span>
      </div>
    </>
  );
}
