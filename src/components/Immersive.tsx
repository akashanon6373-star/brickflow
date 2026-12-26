"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { createSolanaLogo } from "./solanaLogo";

interface Chapter {
  id: string;
  label: string;
}

const CHAPTERS: Chapter[] = [
  { id: "build", label: "Build" },
  { id: "say", label: "Say it" },
  { id: "run", label: "See it run" },
  { id: "templates", label: "Templates" },
  { id: "bricks", label: "Bricks" },
  { id: "rules", label: "Rules" },
  { id: "start", label: "Start" },
];

const BRICK_COLORS = [0xffb020, 0x8b6bff, 0x2fb4ff, 0xff4fa3, 0x34d97b, 0xff6f3c];
const LAYERS = 12;
const PER_LAYER = 10;
const BRICK_HEIGHT = 1.2;
const LOADER_DOTS = 9;
// The middle of the tower; the camera always aims here, so the tower and the mark stay centred on every screen.
const CENTRE_Y = ((LAYERS - 1) * BRICK_HEIGHT) / 2;
// How far down the page (0 to 1) the tower has come fully apart.
const SPREAD_END = 0.4;
// The Solana mark is small enough to hide inside the closed tower and grows as the bricks clear.
const LOGO_CLOSED_WIDTH = 4.2;
const LOGO_OPEN_WIDTH = 15;

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
const ease = (t: number) => t * t * (3 - 2 * t);

/**
 * The site backdrop: a brick tower that comes apart as the page scrolls and reveals the Solana mark inside.
 * The home route also shows the loading screen, viewport frame, chapter index and bottom bar.
 */
export function Immersive() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [loaded, setLoaded] = useState(0);
  const [active, setActive] = useState(CHAPTERS[0]?.id);
  const pathname = usePathname();
  const showHomeChrome = pathname === "/";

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
      scene.fog = new THREE.Fog(0x061033, 55, 130);
      const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 180);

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

      const logo = createSolanaLogo(THREE);
      scene.add(logo.group);

      // One 2×1 brick: a body with two studs, merged so every brick is a single instance.
      const body = new THREE.BoxGeometry(2, BRICK_HEIGHT, 1);
      const studs = [-0.5, 0.5].map((x) => new THREE.CylinderGeometry(0.28, 0.28, 0.22, 20).translate(x, BRICK_HEIGHT / 2 + 0.11, 0));
      const brick = mergeGeometries([body, ...studs]);
      const material = new THREE.MeshStandardMaterial({ roughness: 0.32, metalness: 0.05 });
      const count = LAYERS * PER_LAYER;
      const mesh = new THREE.InstancedMesh(brick, material, count);
      scene.add(mesh);

      // A soft round dot, drawn once, so stars and sparkles are glowing points instead of hard squares.
      const dot = document.createElement("canvas");
      dot.width = dot.height = 64;
      const pen = dot.getContext("2d")!;
      const glow = pen.createRadialGradient(32, 32, 0, 32, 32, 32);
      glow.addColorStop(0, "rgba(255,255,255,1)");
      glow.addColorStop(0.25, "rgba(255,255,255,0.75)");
      glow.addColorStop(1, "rgba(255,255,255,0)");
      pen.fillStyle = glow;
      pen.fillRect(0, 0, 64, 64);
      const glowTexture = new THREE.CanvasTexture(dot);
      const pointLook = { map: glowTexture, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true };

      // A slowly turning field of stars far behind everything.
      const STAR_COUNT = 1600;
      const starPositions = new Float32Array(STAR_COUNT * 3);
      let starSeed = 11;
      const starRandom = () => ((starSeed = (starSeed * 16807) % 2147483647) - 1) / 2147483646;
      for (let i = 0; i < STAR_COUNT; i++) {
        const direction = new THREE.Vector3(starRandom() - 0.5, starRandom() * 0.7 + 0.02, starRandom() - 0.5).normalize().multiplyScalar(70 + starRandom() * 25);
        starPositions.set([direction.x, direction.y, direction.z], i * 3);
      }
      const starGeometry = new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(starPositions, 3));
      const starMaterial = new THREE.PointsMaterial({ ...pointLook, color: 0xa9d0ff, size: 0.7, opacity: 0.95, fog: false });
      const stars = new THREE.Points(starGeometry, starMaterial);
      scene.add(stars);

      // A few larger stars that slowly twinkle.
      const brightPositions = new Float32Array(140 * 3);
      for (let i = 0; i < 140; i++) {
        const direction = new THREE.Vector3(starRandom() - 0.5, starRandom() * 0.6 + 0.05, starRandom() - 0.5).normalize().multiplyScalar(68);
        brightPositions.set([direction.x, direction.y, direction.z], i * 3);
      }
      const brightGeometry = new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(brightPositions, 3));
      const brightMaterial = new THREE.PointsMaterial({ ...pointLook, color: 0xffffff, size: 1.9, fog: false });
      const brightStars = new THREE.Points(brightGeometry, brightMaterial);
      scene.add(brightStars);

      // Sparkles that drift up from the water around the bricks.
      const SPARKLES = 320;
      const sparklePositions = new Float32Array(SPARKLES * 3);
      const sparkleSpeeds = new Float32Array(SPARKLES);
      for (let i = 0; i < SPARKLES; i++) {
        sparklePositions.set([(starRandom() - 0.5) * 70, starRandom() * 22, (starRandom() - 0.5) * 70], i * 3);
        sparkleSpeeds[i] = 0.25 + starRandom() * 0.9;
      }
      const sparkleAttribute = new THREE.BufferAttribute(sparklePositions, 3);
      const sparkleGeometry = new THREE.BufferGeometry().setAttribute("position", sparkleAttribute);
      const sparkleMaterial = new THREE.PointsMaterial({ ...pointLook, color: 0x66b6ff, size: 0.42, opacity: 0.9 });
      const sparkles = new THREE.Points(sparkleGeometry, sparkleMaterial);
      scene.add(sparkles);

      // Now and then a shooting star crosses the sky.
      const streakGeometry = new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(new Float32Array(6), 3));
      const streakMaterial = new THREE.LineBasicMaterial({ color: 0xdcecff, transparent: true, opacity: 0, fog: false, blending: THREE.AdditiveBlending });
      const streak = new THREE.Line(streakGeometry, streakMaterial);
      streak.frustumCulled = false;
      scene.add(streak);
      const shot = { start: new THREE.Vector3(), travel: new THREE.Vector3(), began: -100, next: 2.5 };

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
          position: direction.multiplyScalar(11 + random() * 16).add(new THREE.Vector3(0, CENTRE_Y, 0)),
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
      const target = new THREE.Vector3(0, CENTRE_Y, 0);
      let progress = 0;
      let frame = 0;
      let previousTime = 0;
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

        const opening = clamp01(progress / SPREAD_END);
        for (let i = 0; i < count; i++) {
          const layer = Math.floor(i / PER_LAYER);
          // The tower starts whole (t = 1) and comes apart from the top layer down.
          const fromTop = (LAYERS - 1 - layer) / (LAYERS - 1);
          const t = 1 - ease(clamp01((opening - fromTop * 0.6) / 0.4));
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

        look.x += (pointer.x - look.x) * 0.05;
        look.y += (pointer.y - look.y) * 0.05;
        // The scene leans toward the mouse: the camera swings sideways and rises or dips a little.
        const orbit = progress * Math.PI * 1.5 + time * 0.04 + 0.6 - look.x * 0.22;
        // A tall, narrow screen sees less to each side, so the camera backs away to keep everything in frame.
        const portrait = camera.aspect < 1 ? 1 + (1 - camera.aspect) * 1.1 : 1;
        // Stays outside the cloud of loose bricks so none of them fills the screen.
        const distance = (38 + 14 * ease(opening)) * portrait;
        camera.position.set(Math.cos(orbit) * distance, 9.5 + opening * 3 - look.y * 3, Math.sin(orbit) * distance);
        camera.lookAt(target);
        fill.position.copy(camera.position);
        core.position.set(0, 1 + (1 - opening) * LAYERS * BRICK_HEIGHT * 0.6, 0);

        stars.rotation.y = time * 0.006;
        brightStars.rotation.y = time * 0.006;
        brightMaterial.opacity = 0.6 + 0.4 * Math.sin(time * 1.6);

        const delta = Math.min(0.05, time - previousTime);
        previousTime = time;
        for (let i = 0; i < SPARKLES; i++) {
          const y = sparklePositions[i * 3 + 1] + sparkleSpeeds[i] * delta;
          sparklePositions[i * 3 + 1] = y > 22 ? 0 : y;
        }
        sparkleAttribute.needsUpdate = true;
        sparkleMaterial.opacity = 0.7 + 0.25 * Math.sin(time * 2.3);

        if (time > shot.next) {
          // Starts high on one side of the sky and falls across it.
          const side = Math.random() * Math.PI * 2;
          shot.start.set(Math.cos(side) * 55, 30 + Math.random() * 16, Math.sin(side) * 55);
          shot.travel.set(-Math.sin(side) * 34, -9 - Math.random() * 6, Math.cos(side) * 34);
          shot.began = time;
          shot.next = time + 4 + Math.random() * 5;
        }
        const flight = (time - shot.began) / 0.9;
        if (flight >= 0 && flight <= 1) {
          const points = streakGeometry.attributes.position as import("three").BufferAttribute;
          const head = shot.start.clone().addScaledVector(shot.travel, flight);
          const tail = shot.start.clone().addScaledVector(shot.travel, Math.max(0, flight - 0.22));
          points.setXYZ(0, head.x, head.y, head.z);
          points.setXYZ(1, tail.x, tail.y, tail.z);
          points.needsUpdate = true;
          streakMaterial.opacity = Math.sin(flight * Math.PI);
        } else {
          streakMaterial.opacity = 0;
        }
        water.material.uniforms.time.value = time * 0.35;

        // The Solana mark keeps facing the viewer, with a slow sway so its depth shows.
        const reveal = ease(opening);
        logo.group.scale.setScalar(LOGO_CLOSED_WIDTH + (LOGO_OPEN_WIDTH - LOGO_CLOSED_WIDTH) * reveal);
        logo.group.position.y = CENTRE_Y + Math.sin(time * 0.8) * 0.3 * reveal;
        logo.group.rotation.y = Math.atan2(camera.position.x, camera.position.z) + Math.sin(time * 0.6) * 0.4 * reveal;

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
        logo.dispose();
        brick.dispose();
        body.dispose();
        studs.forEach((stud) => stud.dispose());
        material.dispose();
        waterGeometry.dispose();
        water.material.dispose();
        waterNormals.dispose();
        starGeometry.dispose();
        starMaterial.dispose();
        brightGeometry.dispose();
        brightMaterial.dispose();
        sparkleGeometry.dispose();
        sparkleMaterial.dispose();
        streakGeometry.dispose();
        streakMaterial.dispose();
        glowTexture.dispose();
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
    if (!showHomeChrome) return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) if (entry.isIntersecting) setActive(entry.target.id);
      },
      { rootMargin: "-45% 0px -45% 0px" },
    );
    for (const chapter of CHAPTERS) {
      const section = document.getElementById(chapter.id);
      if (section) observer.observe(section);
    }
    return () => observer.disconnect();
  }, [showHomeChrome]);

  const done = loaded >= 100;
  const index = Math.max(0, CHAPTERS.findIndex((chapter) => chapter.id === active));

  return (
    <>
      <div className="stage" aria-hidden="true">
        <canvas ref={canvas} />
      </div>

      <div className="loader" data-done={done} aria-hidden={done} role="status">
        <p className="eyebrow">{loaded}%</p>
        <div className="loader-dots">
          {Array.from({ length: LOADER_DOTS }, (_, i) => (
            <span key={i} data-on={i < Math.round((loaded / 100) * LOADER_DOTS)} />
          ))}
        </div>
        <p className="eyebrow">{done ? "Ready to explore" : "Loading bricks"}</p>
      </div>

      {showHomeChrome && (
        <>
          <div className="frame" aria-hidden="true" />

          <nav aria-label="Chapters" className="fixed left-8 top-1/2 z-30 hidden -translate-y-1/2 flex-col gap-3 min-[1480px]:flex">
            {CHAPTERS.map((chapter) => (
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
            <span className="mx-auto">{index < CHAPTERS.length - 1 ? "⋮ Scroll to explore" : "End of tour"}</span>
            <span className="hidden border-l border-rule sm:block">
              {String(index + 1).padStart(2, "0")} / {String(CHAPTERS.length).padStart(2, "0")}
            </span>
          </div>
        </>
      )}
    </>
  );
}
