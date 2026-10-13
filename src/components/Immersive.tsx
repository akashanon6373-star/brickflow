"use client";

import { useEffect, useRef, useState } from "react";

export interface Chapter {
  id: string;
  label: string;
}

const BRICK_COLORS = [0xffb020, 0x8b6bff, 0x2fb4ff, 0xff4fa3, 0x34d97b, 0xff6f3c];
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
      const { Water } = await import("three/addons/objects/Water.js");
      if (disposed) return;
      setLoaded(40);

      let renderer: import("three").WebGLRenderer;
      try {
        renderer = new THREE.WebGLRenderer({ canvas: node, antialias: true, alpha: true });
      } catch {
        setLoaded(100);
        return;
      }
      // Phones have dense screens and weaker GPUs, so they render at a lower pixel ratio.
      const small = window.matchMedia("(max-width: 1023px)").matches;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, small ? 1.5 : 2));

      const scene = new THREE.Scene();
      scene.fog = new THREE.Fog(0x061033, 42, 110);
      const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 120);

      scene.add(new THREE.HemisphereLight(0xeaf2ff, 0x0b2a8a, 1.9));
      const sun = new THREE.DirectionalLight(0xffffff, 3);
      sun.position.set(8, 14, 6);
      scene.add(sun);
      const core = new THREE.PointLight(0x3d8bff, 140, 38);
      scene.add(core);
      // Two blue rim lights give the bricks an electric edge against the dark sky.
      const rimCool = new THREE.PointLight(0x22b8ff, 900, 80);
      rimCool.position.set(-22, 10, -14);
      const rimWarm = new THREE.PointLight(0x2f6bff, 800, 80);
      rimWarm.position.set(24, 4, 12);
      // A light that travels with the camera, so the side facing the viewer is never in shadow.
      const fill = new THREE.DirectionalLight(0xffffff, 1.6);
      scene.add(rimCool, rimWarm, fill);

      // The floor is a sheet of water that mirrors the bricks. Its ripples come from a small tileable
      // normal map built here from a few sine waves, so no image file has to be downloaded.
      const NORMAL_SIZE = 256;
      const waves = [
        [1, 2, 0.5, 0.0],
        [3, 1, 0.3, 1.3],
        [2, 5, 0.22, 2.1],
        [7, 3, 0.14, 0.7],
        [5, 8, 0.1, 4.2],
        [11, 6, 0.07, 3.3],
      ];
      const normalPixels = new Uint8Array(NORMAL_SIZE * NORMAL_SIZE * 4);
      for (let y = 0; y < NORMAL_SIZE; y++) {
        for (let x = 0; x < NORMAL_SIZE; x++) {
          let dx = 0;
          let dy = 0;
          for (const [kx, ky, amplitude, phase] of waves) {
            const slope = amplitude * Math.cos(2 * Math.PI * ((kx * x + ky * y) / NORMAL_SIZE) + phase);
            dx += slope * kx;
            dy += slope * ky;
          }
          const length = Math.hypot(dx * 0.35, dy * 0.35, 1);
          const at = (y * NORMAL_SIZE + x) * 4;
          normalPixels[at] = ((-dx * 0.35) / length) * 127 + 128;
          normalPixels[at + 1] = ((-dy * 0.35) / length) * 127 + 128;
          normalPixels[at + 2] = (1 / length) * 127 + 128;
          normalPixels[at + 3] = 255;
        }
      }
      const waterNormals = new THREE.DataTexture(normalPixels, NORMAL_SIZE, NORMAL_SIZE, THREE.RGBAFormat);
      waterNormals.wrapS = waterNormals.wrapT = THREE.RepeatWrapping;
      // Smooth sampling; without it the ripples break the reflection into blocks.
      waterNormals.magFilter = THREE.LinearFilter;
      waterNormals.minFilter = THREE.LinearMipmapLinearFilter;
      waterNormals.generateMipmaps = true;
      waterNormals.needsUpdate = true;

      const waterGeometry = new THREE.PlaneGeometry(600, 600);
      const water = new Water(waterGeometry, {
        textureWidth: small ? 256 : 512,
        textureHeight: small ? 256 : 512,
        waterNormals,
        sunDirection: sun.position.clone().normalize(),
        sunColor: 0x5f8fd6,
        waterColor: 0x03102e,
        distortionScale: 1.6,
        fog: true,
      });
      // Dark water: the mirrored bricks are dimmed until they read as soft shadows on the surface.
      water.material.fragmentShader = water.material.fragmentShader.replace(
        "vec3 albedo = mix(",
        "reflectionSample *= 0.28; vec3 albedo = mix(",
      );
      water.rotation.x = -Math.PI / 2;
      water.position.y = -0.62;
      scene.add(water);

      // One 2×1 brick: a body with two studs, merged so every brick is a single instance.
      const body = new THREE.BoxGeometry(2, BRICK_HEIGHT, 1);
      const studs = [-0.5, 0.5].map((x) => new THREE.CylinderGeometry(0.28, 0.28, 0.22, 20).translate(x, BRICK_HEIGHT / 2 + 0.11, 0));
      const brick = mergeGeometries([body, ...studs]);
      const material = new THREE.MeshStandardMaterial({ roughness: 0.32, metalness: 0.05 });
      const count = LAYERS * PER_LAYER;
      const mesh = new THREE.InstancedMesh(brick, material, count);
      scene.add(mesh);

      // A slowly turning field of stars far behind everything.
      const starPositions = new Float32Array(900 * 3);
      let starSeed = 11;
      const starRandom = () => ((starSeed = (starSeed * 16807) % 2147483647) - 1) / 2147483646;
      for (let i = 0; i < 900; i++) {
        const direction = new THREE.Vector3(starRandom() - 0.5, starRandom() * 0.7 + 0.02, starRandom() - 0.5).normalize().multiplyScalar(70 + starRandom() * 25);
        starPositions.set([direction.x, direction.y, direction.z], i * 3);
      }
      const starGeometry = new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(starPositions, 3));
      const starMaterial = new THREE.PointsMaterial({ color: 0x8fc2ff, size: 0.34, sizeAttenuation: true, transparent: true, opacity: 0.9, fog: false });
      const stars = new THREE.Points(starGeometry, starMaterial);
      scene.add(stars);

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
      // Where the mouse is, from -1 to 1 on each axis, and a smoothed copy the camera follows.
      const pointer = { x: 0, y: 0 };
      const look = { x: 0, y: 0 };
      const onPointer = (event: PointerEvent) => {
        if (event.pointerType !== "mouse") return;
        pointer.x = (event.clientX / window.innerWidth) * 2 - 1;
        pointer.y = (event.clientY / window.innerHeight) * 2 - 1;
      };
      if (!reduceMotion) window.addEventListener("pointermove", onPointer);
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
        look.x += (pointer.x - look.x) * 0.05;
        look.y += (pointer.y - look.y) * 0.05;
        // The scene leans toward the mouse: the camera swings sideways and rises or dips a little.
        const orbit = progress * Math.PI * 1.5 + time * 0.04 + 0.6 - look.x * 0.22;
        // Stays outside the cloud of loose bricks so none of them fills the screen.
        // A tall, narrow screen sees less to each side, so the camera backs away to keep everything in frame.
        const portrait = camera.aspect < 1 ? 1 + (1 - camera.aspect) * 1.1 : 1;
        const distance = (34 - 7 * Math.sin(progress * Math.PI)) * portrait;
        camera.position.set(Math.cos(orbit) * distance, 9.5 + built * 4.5 - look.y * 3, Math.sin(orbit) * distance);
        // In portrait the camera aims lower, which lifts the bricks into the upper part of the screen, clear of the text.
        // Aim at the middle of the bricks: the loose cloud floats around y = 8.5 and the finished tower is centred near y = 8.
        target.set(0, 8.5 - built * 0.45 - (portrait - 1) * 11, 0);
        camera.lookAt(target);
        fill.position.copy(camera.position);
        core.position.set(0, 1 + built * LAYERS * BRICK_HEIGHT * 0.6, 0);

        stars.rotation.y = time * 0.006;
        water.material.uniforms.time.value = time * 0.35;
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
        window.removeEventListener("pointermove", onPointer);
        brick.dispose();
        body.dispose();
        studs.forEach((stud) => stud.dispose());
        material.dispose();
        waterGeometry.dispose();
        water.material.dispose();
        waterNormals.dispose();
        starGeometry.dispose();
        starMaterial.dispose();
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
