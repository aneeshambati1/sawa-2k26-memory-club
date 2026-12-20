import * as THREE from "three";

/*
 * UNVI Living Archive — visible 3D memory world.
 * The scene is intentionally mounted inside the hero, not hidden behind the
 * page. It is interactive, self-contained, low-DPR, pause-aware and disposable.
 */

function makeMemoryTexture(index, reverse = false) {
  const width = 900;
  const height = 1120;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return new THREE.Texture();

  const palettes = [
    { base: "#f7eee2", accent: "#b97e86", deep: "#4a3544", field: "#d6bda9" },
    { base: "#f2e9dc", accent: "#9caa99", deep: "#263d37", field: "#c8d0bf" },
    { base: "#f6ede1", accent: "#c39b64", deep: "#3c3541", field: "#dfc9a9" }
  ];
  const p = palettes[index % palettes.length];

  ctx.fillStyle = reverse ? "#221b2a" : p.base;
  ctx.fillRect(0, 0, width, height);

  if (reverse) {
    ctx.strokeStyle = "rgba(222,190,145,.34)";
    ctx.lineWidth = 3;
    for (let i = 0; i < 5; i += 1) {
      ctx.beginPath();
      ctx.arc(width / 2, 390, 150 + i * 52, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.fillStyle = "#e6cba0";
    ctx.font = "700 25px Arial";
    ctx.textAlign = "center";
    ctx.fillText("UNVI 2K26  /  THE LIVING ARCHIVE", width / 2, 160);
    ctx.fillStyle = "#fff7eb";
    ctx.font = "500 64px Georgia";
    ctx.fillText("A place in", width / 2, 710);
    ctx.fillText("our story.", width / 2, 792);
    ctx.fillStyle = "rgba(255,247,235,.65)";
    ctx.font = "500 22px Arial";
    ctx.fillText("FOUR CAMPUSES  ·  ONE SHARED STORY", width / 2, 920);
    return new THREE.CanvasTexture(canvas);
  }

  // Fine archival paper texture.
  ctx.fillStyle = "rgba(75,52,50,.035)";
  for (let i = 0; i < 1900; i += 1) {
    const x = Math.random() * width;
    const y = Math.random() * height;
    ctx.fillRect(x, y, 2, 2);
  }

  ctx.fillStyle = p.deep;
  ctx.font = "700 22px Arial";
  ctx.textAlign = "left";
  ctx.fillText("UNVI  /  2K26", 68, 92);
  ctx.fillStyle = p.accent;
  ctx.font = "700 18px Arial";
  ctx.textAlign = "right";
  ctx.fillText("MEMORY CLUB", width - 68, 92);

  const photoX = 66, photoY = 150, photoW = width - 132, photoH = 620;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(photoX, photoY, photoW, photoH, 22);
  ctx.clip();

  const sky = ctx.createLinearGradient(0, photoY, 0, photoY + photoH);
  sky.addColorStop(0, index === 1 ? "#d9e2d2" : "#e7c9c4");
  sky.addColorStop(.58, index === 2 ? "#e8d8bd" : "#e9d9c9");
  sky.addColorStop(1, "#b5a99a");
  ctx.fillStyle = sky;
  ctx.fillRect(photoX, photoY, photoW, photoH);

  const sunX = index === 1 ? photoX + photoW * .7 : photoX + photoW * .73;
  const sunY = photoY + photoH * .27;
  const sun = ctx.createRadialGradient(sunX, sunY, 12, sunX, sunY, 115);
  sun.addColorStop(0, "rgba(255,244,213,.95)");
  sun.addColorStop(1, "rgba(255,244,213,0)");
  ctx.fillStyle = sun;
  ctx.fillRect(sunX - 120, sunY - 120, 240, 240);
  ctx.fillStyle = "#f8e6bd";
  ctx.beginPath();
  ctx.arc(sunX, sunY, 49, 0, Math.PI * 2);
  ctx.fill();

  // Layered campus-inspired silhouettes; each card has its own visual world.
  ctx.fillStyle = index === 1 ? "#899d8d" : "#8c8a78";
  ctx.beginPath();
  ctx.moveTo(photoX, photoY + photoH * .68);
  ctx.lineTo(photoX + photoW * .28, photoY + photoH * .43);
  ctx.lineTo(photoX + photoW * .5, photoY + photoH * .68);
  ctx.lineTo(photoX + photoW * .75, photoY + photoH * .47);
  ctx.lineTo(photoX + photoW, photoY + photoH * .68);
  ctx.lineTo(photoX + photoW, photoY + photoH);
  ctx.lineTo(photoX, photoY + photoH);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = index === 2 ? "#5d5660" : "#53695e";
  ctx.beginPath();
  ctx.moveTo(photoX, photoY + photoH * .8);
  ctx.quadraticCurveTo(photoX + photoW * .4, photoY + photoH * .57, photoX + photoW, photoY + photoH * .79);
  ctx.lineTo(photoX + photoW, photoY + photoH);
  ctx.lineTo(photoX, photoY + photoH);
  ctx.closePath();
  ctx.fill();

  // Warm lit windows / little points of memory.
  for (let i = 0; i < 12; i += 1) {
    const wx = photoX + 45 + (i % 6) * ((photoW - 90) / 5);
    const wy = photoY + photoH * (.72 + Math.random() * .12);
    ctx.fillStyle = i % 3 === 0 ? "#f5e1ae" : "rgba(244,226,190,.64)";
    ctx.fillRect(wx, wy, 12, 21);
  }
  ctx.restore();

  ctx.fillStyle = p.accent;
  ctx.fillRect(68, 824, 48, 5);
  ctx.fillStyle = p.deep;
  ctx.font = "500 66px Georgia";
  ctx.textAlign = "left";
  const titles = ["OUR PEOPLE", "OUR PLACES", "OUR MOMENTS"];
  ctx.fillText(titles[index % titles.length], 68, 930);
  ctx.fillStyle = "#7a6968";
  ctx.font = "500 23px Arial";
  const sub = ["The faces that made it feel like home.", "The corners that became our world.", "The ordinary days we kept forever."];
  ctx.fillText(sub[index % sub.length], 70, 985);
  ctx.fillStyle = p.accent;
  ctx.font = "700 17px Arial";
  ctx.textAlign = "right";
  ctx.fillText(`0${index + 1}  /  03`, width - 68, 1050);

  return new THREE.CanvasTexture(canvas);
}

function makeCard(index, z = 0) {
  const group = new THREE.Group();
  const width = 2.62;
  const height = 3.72;
  const depth = .12;
  const edge = new THREE.MeshPhysicalMaterial({
    color: index === 1 ? 0xc7ad7b : 0xb88d75,
    metalness: .76,
    roughness: .24,
    clearcoat: .8,
    clearcoatRoughness: .22
  });
  const body = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), edge);
  group.add(body);

  const frontTexture = makeMemoryTexture(index);
  frontTexture.colorSpace = THREE.SRGBColorSpace;
  frontTexture.anisotropy = 4;
  const backTexture = makeMemoryTexture(index, true);
  backTexture.colorSpace = THREE.SRGBColorSpace;
  const front = new THREE.Mesh(
    new THREE.PlaneGeometry(width - .13, height - .13),
    new THREE.MeshBasicMaterial({ map: frontTexture, toneMapped: false })
  );
  front.position.z = depth / 2 + .002;
  const back = new THREE.Mesh(
    new THREE.PlaneGeometry(width - .13, height - .13),
    new THREE.MeshBasicMaterial({ map: backTexture, toneMapped: false })
  );
  back.position.z = -depth / 2 - .002;
  back.rotation.y = Math.PI;
  group.add(front, back);

  const edges = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(width, height, depth)),
    new THREE.LineBasicMaterial({ color: 0xe7cfaa, transparent: true, opacity: .8 })
  );
  group.add(edges);
  group.position.z = z;
  group.userData.front = front;
  group.userData.texture = frontTexture;
  group.userData.backTexture = backTexture;
  return group;
}

export function mountImmersiveStage(host) {
  if (!host || host.dataset.threeMounted === "true") return () => {};
  host.dataset.threeMounted = "true";

  let renderer;
  let raf = 0;
  let disposed = false;
  let visible = true;
  let pageVisible = document.visibilityState !== "hidden";
  let dragging = false;
  let dragMoved = false;
  let lastPointer = { x: 0, y: 0 };
  let pointer = { x: 0, y: 0 };
  let tilt = { x: 0, y: 0 };
  let flipTarget = 0;
  let flipCurrent = 0;
  let activeIndex = 0;
  let lastFrame = 0;
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const nextButton = host.querySelector("[data-scene-next]");
  const width = () => Math.max(1, host.clientWidth);
  const height = () => Math.max(1, host.clientHeight);

  const fallback = () => {
    host.classList.add("archive-scene--fallback");
    host.dataset.threeMounted = "fallback";
  };

  try {
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(34, width() / height(), .1, 60);
    camera.position.set(0, 0, 8.8);

    renderer = new THREE.WebGLRenderer({
      alpha: true,
      antialias: true,
      powerPreference: "low-power",
      stencil: false,
      depth: true
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.25));
    renderer.setSize(width(), height(), false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setClearColor(0x000000, 0);
    renderer.domElement.className = "archive-scene-canvas";
    renderer.domElement.setAttribute("aria-hidden", "true");
    host.prepend(renderer.domElement);

    const ambient = new THREE.AmbientLight(0xffffff, 1.75);
    const key = new THREE.DirectionalLight(0xffead1, 2.6);
    key.position.set(-3, 5, 6);
    const roseLight = new THREE.PointLight(0xd58d9e, 22, 16);
    roseLight.position.set(3, -1.6, 2.5);
    const goldLight = new THREE.PointLight(0xd8b47d, 15, 12);
    goldLight.position.set(-3, 1, 1);
    scene.add(ambient, key, roseLight, goldLight);

    const world = new THREE.Group();
    scene.add(world);

    const rearLeft = makeCard(1, -1.7);
    rearLeft.position.set(-1.8, .08, -1.4);
    rearLeft.rotation.set(.08, .3, -.2);
    rearLeft.scale.setScalar(.78);
    world.add(rearLeft);

    const rearRight = makeCard(2, -2.15);
    rearRight.position.set(1.8, -.18, -2);
    rearRight.rotation.set(-.1, -.32, .16);
    rearRight.scale.setScalar(.66);
    world.add(rearRight);

    const heroCard = makeCard(0, 0);
    heroCard.position.set(0, 0, .6);
    heroCard.rotation.set(.02, -.12, -.045);
    world.add(heroCard);

    const ringMaterial = new THREE.MeshBasicMaterial({
      color: 0xc6a57a,
      transparent: true,
      opacity: .52,
      wireframe: true
    });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(2.8, .012, 5, 180), ringMaterial);
    ring.rotation.set(1.07, .15, -.34);
    ring.position.z = -1.4;
    world.add(ring);

    const ring2 = new THREE.Mesh(
      new THREE.TorusGeometry(3.05, .006, 4, 180),
      new THREE.MeshBasicMaterial({ color: 0xd48d9e, transparent: true, opacity: .3 })
    );
    ring2.rotation.set(.82, -.5, .3);
    ring2.position.z = -1.7;
    world.add(ring2);

    const sparkGeometry = new THREE.BufferGeometry();
    const sparkPositions = new Float32Array(220 * 3);
    for (let i = 0; i < 220; i += 1) {
      sparkPositions[i * 3] = (Math.random() - .5) * 10;
      sparkPositions[i * 3 + 1] = (Math.random() - .5) * 7;
      sparkPositions[i * 3 + 2] = -3.5 + Math.random() * 2.5;
    }
    sparkGeometry.setAttribute("position", new THREE.BufferAttribute(sparkPositions, 3));
    const sparks = new THREE.Points(
      sparkGeometry,
      new THREE.PointsMaterial({
        color: 0xf0d7b1,
        size: .025,
        transparent: true,
        opacity: .8,
        sizeAttenuation: true
      })
    );
    scene.add(sparks);

    const orbitDots = [];
    const dotGeo = new THREE.SphereGeometry(.045, 10, 8);
    const dotMat = new THREE.MeshBasicMaterial({ color: 0xf4d9a7 });
    for (let i = 0; i < 10; i += 1) {
      const dot = new THREE.Mesh(dotGeo, dotMat);
      dot.userData.angle = i / 10 * Math.PI * 2;
      world.add(dot);
      orbitDots.push(dot);
    }

    const resize = () => {
      if (disposed) return;
      const w = width(), h = height();
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, w < 480 ? 1.05 : 1.25));
      renderer.setSize(w, h, false);
      draw(performance.now(), true);
    };

    const onPointerDown = (event) => {
      dragging = true;
      dragMoved = false;
      lastPointer = { x: event.clientX, y: event.clientY };
      renderer.domElement.setPointerCapture?.(event.pointerId);
      renderer.domElement.classList.add("is-dragging");
    };
    const onPointerMove = (event) => {
      const rect = host.getBoundingClientRect();
      pointer.x = ((event.clientX - rect.left) / Math.max(1, rect.width) - .5) * 2;
      pointer.y = ((event.clientY - rect.top) / Math.max(1, rect.height) - .5) * -2;
      if (!dragging) return;
      const dx = event.clientX - lastPointer.x;
      const dy = event.clientY - lastPointer.y;
      if (Math.abs(dx) + Math.abs(dy) > 3) dragMoved = true;
      tilt.y += dx * .006;
      tilt.x += dy * .004;
      lastPointer = { x: event.clientX, y: event.clientY };
    };
    const onPointerUp = (event) => {
      if (!dragging) return;
      dragging = false;
      renderer.domElement.classList.remove("is-dragging");
      renderer.domElement.releasePointerCapture?.(event.pointerId);
      if (!dragMoved) cycleMemory();
    };
    const onPointerCancel = () => {
      dragging = false;
      renderer.domElement.classList.remove("is-dragging");
    };
    const onVisibility = () => {
      pageVisible = document.visibilityState !== "hidden";
      syncLoop();
    };
    const onResize = () => resize();

    function cycleMemory() {
      activeIndex = (activeIndex + 1) % 3;
      const texture = makeMemoryTexture(activeIndex);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = 4;
      heroCard.userData.front.material.map?.dispose?.();
      heroCard.userData.front.material.map = texture;
      heroCard.userData.front.material.needsUpdate = true;
      flipTarget += Math.PI * 2;
      nextButton?.classList.remove("is-pulsing");
      void nextButton?.offsetWidth;
      nextButton?.classList.add("is-pulsing");
      const captions = ["OUR PEOPLE", "OUR PLACES", "OUR MOMENTS"];
      const label = nextButton?.querySelector("span");
      if (label) label.textContent = `Explore ${captions[activeIndex]}`;
      draw(performance.now(), true);
    }

    const clock = new THREE.Clock();
    function draw(now, force = false) {
      if (disposed) return;
      if (!force && now - lastFrame < 1000 / 40) return;
      lastFrame = now;

      const elapsed = reduceMotion ? 0 : clock.getElapsedTime();
      const smoothing = reduceMotion ? 1 : .055;
      world.rotation.y += ((pointer.x * .12 + tilt.y) - world.rotation.y) * smoothing;
      world.rotation.x += ((-pointer.y * .07 + tilt.x) - world.rotation.x) * smoothing;
      heroCard.rotation.y += (flipTarget - flipCurrent) * (reduceMotion ? 1 : .1);
      if (Math.abs(flipTarget - flipCurrent) < .002) flipCurrent = flipTarget;
      else flipCurrent = heroCard.rotation.y;

      if (!reduceMotion) {
        heroCard.position.y = Math.sin(elapsed * .8) * .09;
        rearLeft.position.y = .08 + Math.sin(elapsed * .54 + 1.3) * .13;
        rearRight.position.y = -.18 + Math.sin(elapsed * .66 + 2.4) * .11;
        ring.rotation.z += .0008;
        ring2.rotation.y -= .00055;
        orbitDots.forEach((dot) => {
          const angle = dot.userData.angle + elapsed * .26;
          dot.position.set(Math.cos(angle) * 2.95, Math.sin(angle) * 1.8, -.35 + Math.sin(angle * 2) * .18);
        });
        sparks.rotation.y = Math.sin(elapsed * .06) * .03;
      }
      renderer.render(scene, camera);
    }

    const animate = (time) => {
      raf = 0;
      if (disposed || !visible || !pageVisible) return;
      draw(time);
      if (!reduceMotion) raf = requestAnimationFrame(animate);
    };
    function syncLoop() {
      if (disposed) return;
      if (reduceMotion || !visible || !pageVisible) {
        if (raf) cancelAnimationFrame(raf);
        raf = 0;
        draw(performance.now(), true);
      } else if (!raf) {
        clock.start();
        raf = requestAnimationFrame(animate);
      }
    }

    const observer = typeof IntersectionObserver !== "undefined"
      ? new IntersectionObserver((entries) => {
          visible = entries.some((entry) => entry.isIntersecting);
          syncLoop();
        }, { threshold: .02 })
      : null;
    observer?.observe(host);
    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    renderer.domElement.addEventListener("pointermove", onPointerMove);
    renderer.domElement.addEventListener("pointerup", onPointerUp);
    renderer.domElement.addEventListener("pointercancel", onPointerCancel);
    nextButton?.addEventListener("click", cycleMemory);
    window.addEventListener("resize", onResize, { passive: true });
    document.addEventListener("visibilitychange", onVisibility);

    host.classList.add("archive-scene--ready");
    resize();
    syncLoop();

    return () => {
      disposed = true;
      if (raf) cancelAnimationFrame(raf);
      observer?.disconnect();
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      renderer.domElement.removeEventListener("pointermove", onPointerMove);
      renderer.domElement.removeEventListener("pointerup", onPointerUp);
      renderer.domElement.removeEventListener("pointercancel", onPointerCancel);
      nextButton?.removeEventListener("click", cycleMemory);
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", onVisibility);
      scene.traverse((object) => {
        object.geometry?.dispose?.();
        if (object.material) {
          const materials = Array.isArray(object.material) ? object.material : [object.material];
          materials.forEach((material) => material.dispose?.());
        }
      });
      renderer.dispose();
      renderer.domElement.remove();
      host.dataset.threeMounted = "";
    };
  } catch (error) {
    console.warn("[UNVI] Interactive memory world fell back to CSS.", error);
    renderer?.dispose?.();
    fallback();
    return () => {};
  }
}
