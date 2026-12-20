import * as THREE from "three";

/**
 * One deliberately restrained Three.js scene shared by every route.
 * It is an atmospheric layer, not a full-screen game loop: capped DPR,
 * pausable visibility handling, reduced-motion support, and a CSS fallback.
 */
export function mountImmersiveStage(host) {
  if (!host || host.dataset.threeMounted === "true") return () => {};
  host.dataset.threeMounted = "true";

  let renderer;
  let frameLoop = 0;
  let disposed = false;
  let inView = true;
  let pageVisible = document.visibilityState !== "hidden";
  let width = Math.max(1, host.clientWidth || window.innerWidth);
  let height = Math.max(1, host.clientHeight || window.innerHeight);
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const pointer = new THREE.Vector2();
  const pointerTarget = new THREE.Vector2();
  const scrollTarget = { value: 0 };
  const scrollCurrent = { value: 0 };

  try {
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 80);
    camera.position.set(0, 0, 11);

    renderer = new THREE.WebGLRenderer({
      alpha: true,
      antialias: Math.min(window.devicePixelRatio || 1, 1.5) > 1,
      powerPreference: "low-power",
      stencil: false,
      depth: true
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.35));
    renderer.setSize(width, height, false);
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.domElement.className = "archive-world-canvas";
    renderer.domElement.setAttribute("aria-hidden", "true");
    host.appendChild(renderer.domElement);

    const world = new THREE.Group();
    scene.add(world);

    const gold = new THREE.MeshStandardMaterial({
      color: 0xb89a6b,
      metalness: 0.68,
      roughness: 0.32
    });
    const rose = new THREE.MeshStandardMaterial({
      color: 0xb97884,
      metalness: 0.16,
      roughness: 0.45,
      transparent: true,
      opacity: 0.72
    });
    const paper = new THREE.MeshStandardMaterial({
      color: 0xfffbf4,
      metalness: 0.06,
      roughness: 0.7
    });
    const ink = new THREE.MeshStandardMaterial({
      color: 0x55434b,
      metalness: 0.22,
      roughness: 0.46
    });

    const archive = new THREE.Group();
    const compactStage = width < 700;
    archive.position.set(compactStage ? 0.22 : 2.25, 0.12, 0);
    archive.scale.setScalar(compactStage ? 0.34 : (width < 1050 ? 0.78 : 1));
    world.add(archive);

    const frameSpecs = [
      { x: -1.18, y: 0.12, z: 0.15, rz: -0.13, ry: -0.17, scale: 1.0 },
      { x: 0.42, y: 0.82, z: -0.75, rz: 0.11, ry: 0.18, scale: 0.76 },
      { x: 1.46, y: -0.72, z: -1.15, rz: -0.1, ry: -0.22, scale: 0.66 }
    ];

    const cards = [];
    frameSpecs.forEach((spec, index) => {
      const card = new THREE.Group();
      card.position.set(spec.x, spec.y, spec.z);
      card.rotation.set(-0.04 + index * 0.03, spec.ry, spec.rz);
      card.scale.setScalar(spec.scale);

      const outer = new THREE.Mesh(new THREE.BoxGeometry(2.24, 1.55, 0.1), gold);
      const inner = new THREE.Mesh(new THREE.BoxGeometry(2.14, 1.45, 0.055), paper);
      inner.position.z = 0.067;
      const inset = new THREE.Mesh(new THREE.PlaneGeometry(1.82, 0.97), index === 1 ? ink : rose);
      inset.position.set(0, 0.12, 0.101);
      const lowerRule = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.035, 0.012), gold);
      lowerRule.position.set(-0.15, -0.55, 0.112);
      const littleMark = new THREE.Mesh(new THREE.CircleGeometry(0.075, 20), gold);
      littleMark.position.set(0.77, -0.55, 0.12);

      card.add(outer, inner, inset, lowerRule, littleMark);
      archive.add(card);
      cards.push(card);
    });

    const orbitMaterial = new THREE.MeshBasicMaterial({
      color: 0xb58c78,
      transparent: true,
      opacity: 0.26,
      wireframe: true
    });
    const orbit = new THREE.Mesh(new THREE.TorusGeometry(2.36, 0.006, 4, 180), orbitMaterial);
    orbit.rotation.set(0.88, 0.2, -0.32);
    archive.add(orbit);

    const orbit2 = new THREE.Mesh(
      new THREE.TorusGeometry(2.7, 0.004, 4, 180),
      new THREE.MeshBasicMaterial({ color: 0xc9aa7d, transparent: true, opacity: 0.2 })
    );
    orbit2.rotation.set(1.16, -0.3, 0.42);
    archive.add(orbit2);

    const beadGeometry = new THREE.SphereGeometry(0.045, 12, 10);
    const beadMaterial = new THREE.MeshStandardMaterial({
      color: 0xd5b16f,
      emissive: 0x6d4a28,
      emissiveIntensity: 0.28,
      metalness: 0.55,
      roughness: 0.3
    });
    const beads = [];
    for (let i = 0; i < 16; i += 1) {
      const bead = new THREE.Mesh(beadGeometry, beadMaterial);
      const angle = (i / 16) * Math.PI * 2;
      bead.position.set(Math.cos(angle) * 2.42, Math.sin(angle) * 1.48, -0.25);
      archive.add(bead);
      beads.push(bead);
    }

    const starPositions = new Float32Array(150 * 3);
    for (let i = 0; i < 150; i += 1) {
      starPositions[i * 3] = (Math.random() - 0.5) * 17;
      starPositions[i * 3 + 1] = (Math.random() - 0.5) * 10;
      starPositions[i * 3 + 2] = -2.4 - Math.random() * 3;
    }
    const starsGeometry = new THREE.BufferGeometry();
    starsGeometry.setAttribute("position", new THREE.BufferAttribute(starPositions, 3));
    const stars = new THREE.Points(
      starsGeometry,
      new THREE.PointsMaterial({ color: 0xb69a82, size: 0.025, transparent: true, opacity: 0.54 })
    );
    scene.add(stars);

    const ambient = new THREE.AmbientLight(0xffffff, 1.65);
    const keyLight = new THREE.DirectionalLight(0xffffff, 2.2);
    keyLight.position.set(-3, 5, 7);
    const warmLight = new THREE.PointLight(0xd5a1a6, 8, 18);
    warmLight.position.set(4, -2, 5);
    scene.add(ambient, keyLight, warmLight);

    const resize = () => {
      if (disposed) return;
      width = Math.max(1, host.clientWidth || window.innerWidth);
      height = Math.max(1, host.clientHeight || window.innerHeight);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      const compact = width < 700;
      archive.position.x = compact ? 0.22 : 2.25;
      archive.scale.setScalar(compact ? 0.34 : (width < 1050 ? 0.78 : 1));
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.35));
      renderer.setSize(width, height, false);
      draw(0);
    };

    const onPointer = (event) => {
      pointerTarget.x = (event.clientX / Math.max(1, window.innerWidth) - 0.5) * 2;
      pointerTarget.y = (event.clientY / Math.max(1, window.innerHeight) - 0.5) * -2;
    };
    const onScroll = () => {
      scrollTarget.value = Math.min(1, Math.max(0, window.scrollY / Math.max(1, document.documentElement.scrollHeight - window.innerHeight)));
    };
    const onVisibility = () => {
      pageVisible = document.visibilityState !== "hidden";
      syncLoop();
    };

    const clock = new THREE.Clock();
    const draw = (elapsed) => {
      if (disposed) return;
      const time = reduceMotion ? 0 : elapsed;
      const blend = reduceMotion ? 1 : 0.035;
      pointer.lerp(pointerTarget, blend);
      scrollCurrent.value += (scrollTarget.value - scrollCurrent.value) * (reduceMotion ? 1 : 0.04);
      archive.rotation.y = pointer.x * 0.055 + scrollCurrent.value * 0.11;
      archive.rotation.x = -pointer.y * 0.035 + Math.sin(time * 0.22) * (reduceMotion ? 0 : 0.018);
      archive.position.y = 0.12 + pointer.y * 0.06 - scrollCurrent.value * 0.16;
      cards.forEach((card, index) => {
        if (!reduceMotion) {
          card.position.y = frameSpecs[index].y + Math.sin(time * 0.45 + index * 1.7) * (index === 0 ? 0.055 : 0.085);
          card.rotation.z = frameSpecs[index].rz + Math.sin(time * 0.23 + index) * 0.012;
        }
      });
      if (!reduceMotion) {
        orbit.rotation.z += 0.0007;
        orbit2.rotation.y -= 0.00045;
        beads.forEach((bead, index) => {
          const angle = (index / beads.length) * Math.PI * 2 + time * 0.045;
          bead.position.set(Math.cos(angle) * 2.42, Math.sin(angle) * 1.48, -0.25 + Math.sin(angle * 2) * 0.12);
        });
      }
      renderer.render(scene, camera);
    };

    const animate = () => {
      if (disposed || !inView || !pageVisible || reduceMotion) return;
      frameLoop = requestAnimationFrame(animate);
      draw(clock.getElapsedTime());
    };
    const syncLoop = () => {
      if (disposed) return;
      if (reduceMotion || !inView || !pageVisible) {
        if (frameLoop) cancelAnimationFrame(frameLoop);
        frameLoop = 0;
        draw(0);
        return;
      }
      if (!frameLoop) {
        clock.start();
        frameLoop = requestAnimationFrame(animate);
      }
    };

    const observer = "IntersectionObserver" in window
      ? new IntersectionObserver((entries) => {
          inView = entries.some((entry) => entry.isIntersecting);
          syncLoop();
        }, { threshold: 0 })
      : null;
    observer?.observe(host);
    window.addEventListener("resize", resize, { passive: true });
    window.addEventListener("pointermove", onPointer, { passive: true });
    window.addEventListener("scroll", onScroll, { passive: true });
    document.addEventListener("visibilitychange", onVisibility);
    onScroll();
    draw(0);
    syncLoop();

    host._unmountImmersive = () => {
      disposed = true;
      if (frameLoop) cancelAnimationFrame(frameLoop);
      observer?.disconnect();
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointermove", onPointer);
      window.removeEventListener("scroll", onScroll);
      document.removeEventListener("visibilitychange", onVisibility);
      scene.traverse((object) => {
        if (object.geometry) object.geometry.dispose();
        if (object.material) {
          const materials = Array.isArray(object.material) ? object.material : [object.material];
          materials.forEach((material) => material.dispose());
        }
      });
      renderer.dispose();
      renderer.domElement.remove();
    };
    return host._unmountImmersive;
  } catch (error) {
    console.warn("[UNVI] Three.js layer fell back to the lightweight CSS atmosphere.", error);
    host.classList.add("archive-world--fallback");
    return () => {};
  }
}
