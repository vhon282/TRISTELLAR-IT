import * as THREE from 'three';

const VITE_BASE = import.meta.env.BASE_URL || '/';
const normalizedBase = VITE_BASE.endsWith('/') ? VITE_BASE : `${VITE_BASE}/`;

export const MASCOT_VIDEO_URL = `${normalizedBase}assets/aistudio/gemini_generated_video_8ad2406d_95d58903.mp4`;
export const MASCOT_PHOTO_URL = `${normalizedBase}assets/aistudio/Gemini_Generated_Image_aal5qoaal5qoaal5_964886d6.jfif`;

export interface MascotStageAssembly {
  group: THREE.Group;
  triggerWave: (durationMs?: number) => void;
  setActiveAssisting: (assisting: boolean) => void;
  setChristmasMode: (enabled: boolean) => void;
  setGlowIntensity: (intensity: number) => void;
  animate: (nowMs: number, dt: number, cameraPos: THREE.Vector3) => void;
  getWorldPosition: (out: THREE.Vector3) => THREE.Vector3;
  isWaving: (nowMs: number) => boolean;
  dispose: () => void;
}

function createStarBodyTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Diagonal 3-band palette matching the Tristellar Star Mascot (yellow -> orange -> red)
    const grad = ctx.createLinearGradient(0, 0, 512, 512);
    grad.addColorStop(0.0, '#fde047');
    grad.addColorStop(0.36, '#facc15');
    grad.addColorStop(0.37, '#f97316');
    grad.addColorStop(0.62, '#ea580c');
    grad.addColorStop(0.63, '#dc2626');
    grad.addColorStop(1.0, '#b91c1c');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);

    // Subtle warm felt highlight
    const sheen = ctx.createRadialGradient(230, 210, 20, 256, 256, 260);
    sheen.addColorStop(0, 'rgba(255, 255, 255, 0.16)');
    sheen.addColorStop(1, 'rgba(0, 0, 0, 0.12)');
    ctx.fillStyle = sheen;
    ctx.fillRect(0, 0, 512, 512);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, maxAnisotropy);
  return tex;
}

function createStarFaceTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 256, 256);

    // Expressive eyebrows
    ctx.strokeStyle = '#1f2937';
    ctx.lineWidth = 8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(64, 72);
    ctx.quadraticCurveTo(84, 58, 102, 70);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(154, 70);
    ctx.quadraticCurveTo(172, 58, 192, 72);
    ctx.stroke();

    // Eyes with specular catchlights
    const drawEye = (cx: number, cy: number) => {
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.ellipse(cx, cy, 16, 20, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(cx - 5, cy - 6, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(cx + 5, cy + 5, 2.5, 0, Math.PI * 2);
      ctx.fill();
    };
    drawEye(84, 102);
    drawEye(172, 102);

    // Rosy cheeks
    ctx.fillStyle = 'rgba(251, 113, 133, 0.45)';
    ctx.beginPath();
    ctx.ellipse(54, 128, 16, 10, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(202, 128, 16, 10, 0, 0, Math.PI * 2);
    ctx.fill();

    // Cheerful open smile + tongue
    ctx.fillStyle = '#3f0d12';
    ctx.beginPath();
    ctx.moveTo(92, 136);
    ctx.quadraticCurveTo(128, 144, 164, 136);
    ctx.quadraticCurveTo(156, 192, 128, 192);
    ctx.quadraticCurveTo(100, 192, 92, 136);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#fb7185';
    ctx.beginPath();
    ctx.ellipse(128, 174, 22, 13, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, maxAnisotropy);
  return tex;
}

function createKioskPlaqueTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, 512, 128);

    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 4;
    ctx.strokeRect(6, 6, 500, 116);

    ctx.fillStyle = '#fde047';
    ctx.font = 'bold 34px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('TRISTELLAR STAR', 256, 56);

    ctx.fillStyle = '#38bdf8';
    ctx.font = 'bold 20px monospace';
    ctx.fillText('AI OFFICE OPS MASCOT · LIVE STAGE', 256, 94);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, maxAnisotropy);
  return tex;
}

function createStarShape(outerR: number, innerR: number): THREE.Shape {
  const shape = new THREE.Shape();
  const points = 5;
  for (let i = 0; i < points * 2; i += 1) {
    const r = i % 2 === 0 ? outerR : innerR;
    // Start top point pointing straight up (+Y)
    const angle = (i * Math.PI) / points + Math.PI / 2;
    const x = Math.cos(angle) * r;
    const y = Math.sin(angle) * r;
    if (i === 0) {
      shape.moveTo(x, y);
    } else {
      shape.lineTo(x, y);
    }
  }
  shape.closePath();
  return shape;
}

function createDraggableSelectionRing(radius: number): THREE.Mesh {
  const geo = new THREE.RingGeometry(radius * 0.88, radius * 1.02, 40);
  const mat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.72,
    visible: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.025;
  mesh.name = 'selection-ring';
  return mesh;
}

export function createMascotStageAssembly(maxAnisotropy: number): MascotStageAssembly {
  const group = new THREE.Group();
  group.name = 'mascot-stage';
  group.userData = {
    draggableId: 'prop-mascot-stage',
    interactiveProp: 'mascot',
  };

  const disposableGeos: THREE.BufferGeometry[] = [];
  const disposableMats: THREE.Material[] = [];
  const disposableTexs: THREE.Texture[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposableGeos.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposableMats.push(m);
    return m;
  };
  const trackTex = <T extends THREE.Texture>(t: T): T => {
    disposableTexs.push(t);
    return t;
  };

  // ===========================================================================
  // PART 1: TRISTELLAR MASCOT LIVE VIDEO DISPLAY KIOSK (angled toward camera)
  // ===========================================================================
  const kioskGroup = new THREE.Group();
  kioskGroup.position.set(-0.48, 0, -0.2);
  kioskGroup.rotation.y = 0.44;
  group.add(kioskGroup);

  const brushedMetalMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#1e293b',
      roughness: 0.35,
      metalness: 0.78,
    })
  );
  const darkTrimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#0f172a',
      roughness: 0.45,
      metalness: 0.55,
    })
  );
  const goldAccentMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#f59e0b',
      emissive: new THREE.Color('#d97706'),
      emissiveIntensity: 0.45,
      roughness: 0.25,
      metalness: 0.72,
    })
  );

  // Stage plinth & pedestal base
  const plinth = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.78, 0.14, 0.88)),
    darkTrimMat
  );
  plinth.position.set(0, 0.07, 0);
  kioskGroup.add(plinth);

  const plinthGoldRim = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.82, 0.035, 0.92)),
    goldAccentMat
  );
  plinthGoldRim.position.set(0, 0.14, 0);
  kioskGroup.add(plinthGoldRim);

  // Front plaque
  const plaqueTex = trackTex(createKioskPlaqueTexture(maxAnisotropy));
  const plaqueMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: plaqueTex,
      roughness: 0.35,
      emissive: new THREE.Color('#ffffff'),
      emissiveMap: plaqueTex,
      emissiveIntensity: 0.22,
    })
  );
  const plaque = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(1.22, 0.26)), plaqueMat);
  plaque.position.set(0, 0.36, 0.18);
  plaque.rotation.x = -0.35;
  kioskGroup.add(plaque);

  // Dual stanchion uprights
  const stanchionGeo = trackGeo(new THREE.CylinderGeometry(0.045, 0.055, 0.94, 12));
  const stanchionL = new THREE.Mesh(stanchionGeo, brushedMetalMat);
  stanchionL.position.set(-0.46, 0.62, -0.06);
  const stanchionR = new THREE.Mesh(stanchionGeo, brushedMetalMat);
  stanchionR.position.set(0.46, 0.62, -0.06);
  kioskGroup.add(stanchionL, stanchionR);

  // 16:9 Screen housing
  const bezel = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.66, 0.98, 0.09)),
    darkTrimMat
  );
  bezel.position.set(0, 1.38, -0.04);
  kioskGroup.add(bezel);

  const bezelAccentTop = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.68, 0.03, 0.1)),
    goldAccentMat
  );
  bezelAccentTop.position.set(0, 1.88, -0.04);
  kioskGroup.add(bezelAccentTop);

  // Initial still photo texture so frame 0 is immediately rich before MP4 decodes
  const photoLoader = new THREE.TextureLoader();
  const photoTex = trackTex(photoLoader.load(MASCOT_PHOTO_URL));
  photoTex.colorSpace = THREE.SRGBColorSpace;
  photoTex.anisotropy = Math.min(8, maxAnisotropy);

  const screenMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: photoTex,
      emissive: new THREE.Color('#ffffff'),
      emissiveMap: photoTex,
      emissiveIntensity: 0.52,
      roughness: 0.22,
      metalness: 0.05,
    })
  );

  const screenMesh = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(1.52, 0.855)), screenMat);
  screenMesh.position.set(0, 1.38, 0.01);
  kioskGroup.add(screenMesh);

  // Off-DOM HTMLVideoElement feeding Three.js VideoTexture
  const videoEl = document.createElement('video');
  videoEl.src = MASCOT_VIDEO_URL;
  videoEl.loop = true;
  videoEl.muted = true;
  videoEl.defaultMuted = true;
  videoEl.playsInline = true;
  videoEl.autoplay = true;
  videoEl.preload = 'auto';
  videoEl.crossOrigin = 'anonymous';
  videoEl.setAttribute('playsinline', '');
  videoEl.setAttribute('muted', '');

  let videoTexture: THREE.VideoTexture | null = null;
  let videoTextureActive = false;
  let isDisposed = false;

  const activateVideoTexture = () => {
    if (isDisposed || videoTextureActive) return;
    if (videoEl.readyState < 2) return;
    videoTexture = new THREE.VideoTexture(videoEl);
    videoTexture.colorSpace = THREE.SRGBColorSpace;
    videoTexture.minFilter = THREE.LinearFilter;
    videoTexture.magFilter = THREE.LinearFilter;
    videoTexture.generateMipmaps = false;
    trackTex(videoTexture);
    screenMat.map = videoTexture;
    screenMat.emissiveMap = videoTexture;
    screenMat.needsUpdate = true;
    videoTextureActive = true;
  };

  const tryPlayVideo = () => {
    if (isDisposed) return;
    if (videoEl.paused) {
      void videoEl.play().catch(() => {
        // Browser autoplay policy may wait for first user gesture
      });
    }
  };

  const onVideoReady = () => {
    activateVideoTexture();
    tryPlayVideo();
  };

  const onFirstGestureRetry = () => {
    tryPlayVideo();
  };

  videoEl.addEventListener('loadeddata', onVideoReady);
  videoEl.addEventListener('canplay', onVideoReady);
  videoEl.addEventListener('playing', activateVideoTexture);
  window.addEventListener('pointerdown', onFirstGestureRetry, { passive: true });
  tryPlayVideo();

  // ===========================================================================
  // PART 2: 3D TRISTELLAR STAR MASCOT CHARACTER (standing beside kiosk)
  // ===========================================================================
  const mascotRoot = new THREE.Group();
  mascotRoot.position.set(0.68, 0, 0.24);
  group.add(mascotRoot);

  // Ground contact halo under mascot
  const mascotHaloMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xfacc15,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.42,
    })
  );
  const mascotHalo = new THREE.Mesh(
    trackGeo(new THREE.RingGeometry(0.32, 0.44, 28)),
    mascotHaloMat
  );
  mascotHalo.rotation.x = -Math.PI / 2;
  mascotHalo.position.y = 0.02;
  mascotRoot.add(mascotHalo);

  const characterPivot = new THREE.Group();
  mascotRoot.add(characterPivot);

  const skinMat = trackMat(new THREE.MeshStandardMaterial({ color: '#f3d2b3', roughness: 0.65 }));
  const denimMat = trackMat(new THREE.MeshStandardMaterial({ color: '#1d4ed8', roughness: 0.72 }));
  const sandalMat = trackMat(new THREE.MeshStandardMaterial({ color: '#292524', roughness: 0.78 }));
  const sandalSoleMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#e7e5e4', roughness: 0.8 })
  );
  const orangeArmMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#ea580c', roughness: 0.55 })
  );
  const yellowArmMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#facc15', roughness: 0.55 })
  );
  const gloveMat = trackMat(new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.42 }));
  const strawMat = trackMat(new THREE.MeshStandardMaterial({ color: '#d6a662', roughness: 0.86 }));
  const strawBandMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#78350f', roughness: 0.72 })
  );

  // Legs + Denim Shorts cuffs + Flip-Flops (bottom sits at y = 0)
  const buildMascotLeg = (xOffset: number) => {
    const legPivot = new THREE.Group();
    legPivot.position.set(xOffset, 0.34, 0);

    const shortsCuff = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.085, 0.09, 0.14, 14)),
      denimMat
    );
    shortsCuff.position.set(0, -0.05, 0);
    legPivot.add(shortsCuff);

    const calf = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.058, 0.05, 0.18, 12)),
      skinMat
    );
    calf.position.set(0, -0.2, 0);
    legPivot.add(calf);

    const footSole = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.11, 0.035, 0.19)),
      sandalSoleMat
    );
    footSole.position.set(0, -0.322, 0.03);
    legPivot.add(footSole);

    const strap = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.112, 0.025, 0.06)),
      sandalMat
    );
    strap.position.set(0, -0.295, 0.05);
    legPivot.add(strap);

    characterPivot.add(legPivot);
    return legPivot;
  };

  const leftLeg = buildMascotLeg(-0.11);
  const rightLeg = buildMascotLeg(0.11);

  // Denim Shorts pelvis
  const shortsWaist = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.38, 0.14, 0.24)),
    denimMat
  );
  shortsWaist.position.set(0, 0.38, 0);
  characterPivot.add(shortsWaist);

  // 5-Point Beveled Star Torso
  const starBodyGroup = new THREE.Group();
  starBodyGroup.position.set(0, 0.79, 0);
  characterPivot.add(starBodyGroup);

  const starShape = createStarShape(0.46, 0.25);
  const starGeo = trackGeo(
    new THREE.ExtrudeGeometry(starShape, {
      depth: 0.14,
      bevelEnabled: true,
      bevelThickness: 0.085,
      bevelSize: 0.05,
      bevelSegments: 4,
    })
  );
  starGeo.center();

  // Compute planar UVs matching [-0.5..0.5] so diagonal stripe texture maps cleanly across the star
  const posAttr = starGeo.attributes.position;
  const uvArr = new Float32Array(posAttr.count * 2);
  for (let i = 0; i < posAttr.count; i += 1) {
    const px = posAttr.getX(i);
    const py = posAttr.getY(i);
    uvArr[i * 2] = Math.min(1, Math.max(0, px + 0.5));
    uvArr[i * 2 + 1] = Math.min(1, Math.max(0, py + 0.5));
  }
  starGeo.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));

  const starBodyTex = trackTex(createStarBodyTexture(maxAnisotropy));
  const starBodyMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: starBodyTex,
      roughness: 0.5,
      metalness: 0.06,
    })
  );
  const starMesh = new THREE.Mesh(starGeo, starBodyMat);
  starBodyGroup.add(starMesh);

  // Face decal plane cleanly mounted onto front face of the star
  const faceTex = trackTex(createStarFaceTexture(maxAnisotropy));
  const faceMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: faceTex,
      transparent: true,
      alphaTest: 0.05,
    })
  );
  const facePlane = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.42, 0.42)), faceMat);
  facePlane.position.set(0, 0.03, 0.162);
  starBodyGroup.add(facePlane);

  // Straw Sun Hat perched jauntily on the top star tip
  const hatGroup = new THREE.Group();
  hatGroup.position.set(0, 0.41, 0);
  hatGroup.rotation.set(-0.08, 0, -0.1);
  starBodyGroup.add(hatGroup);

  const hatBrim = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.32, 0.34, 0.028, 22)),
    strawMat
  );
  hatBrim.position.set(0, 0, 0);
  hatGroup.add(hatBrim);

  const hatCrown = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.14, 0.18, 0.15, 18)),
    strawMat
  );
  hatCrown.position.set(0, 0.08, 0);
  hatGroup.add(hatCrown);

  const hatRibbon = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.168, 0.175, 0.035, 18)),
    strawBandMat
  );
  hatRibbon.position.set(0, 0.03, 0);
  hatGroup.add(hatRibbon);

  // Optional Christmas Hat accent nestled on the straw hat when holiday mode is active
  const festiveAccents = new THREE.Group();
  const hollyMat = trackMat(new THREE.MeshStandardMaterial({ color: '#15803d', roughness: 0.6 }));
  const berryMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#ef4444',
      emissive: '#991b1b',
      emissiveIntensity: 0.35,
      roughness: 0.3,
    })
  );
  const leafA = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.09, 0.025, 0.045)), hollyMat);
  leafA.position.set(0.15, 0.04, 0.11);
  leafA.rotation.y = 0.4;
  const leafB = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.09, 0.025, 0.045)), hollyMat);
  leafB.position.set(0.18, 0.045, 0.06);
  leafB.rotation.y = -0.35;
  const berry1 = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.024, 8, 8)), berryMat);
  berry1.position.set(0.16, 0.055, 0.09);
  const berry2 = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.02, 8, 8)), berryMat);
  berry2.position.set(0.185, 0.05, 0.11);
  festiveAccents.add(leafA, leafB, berry1, berry2);
  hatGroup.add(festiveAccents);

  // Articulated Arms with White Cartoon Gloves
  const buildMascotArm = (side: -1 | 1) => {
    const armPivot = new THREE.Group();
    armPivot.position.set(side * 0.32, 0.02, 0.02);

    const upperArm = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.045, 0.042, 0.22, 10)),
      side < 0 ? yellowArmMat : orangeArmMat
    );
    upperArm.position.set(0, -0.1, 0);
    armPivot.add(upperArm);

    const cuff = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.058, 0.052, 0.045, 12)),
      gloveMat
    );
    cuff.position.set(0, -0.21, 0);
    armPivot.add(cuff);

    const glove = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.072, 12, 12)), gloveMat);
    glove.position.set(0, -0.27, 0);
    armPivot.add(glove);

    starBodyGroup.add(armPivot);
    return armPivot;
  };

  // Note: Character's +X is viewer's right when facing forward (+Z)
  const leftArm = buildMascotArm(-1);
  const rightArm = buildMascotArm(1);

  // Subtle spotlight / accent light illuminating the Mascot Stage
  const stageLight = new THREE.PointLight('#fbbf24', 0.85, 5.5);
  stageLight.position.set(0.15, 2.25, 0.85);
  group.add(stageLight);

  group.add(createDraggableSelectionRing(1.38));

  group.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.castShadow = true;
      child.receiveShadow = true;
    }
  });
  // Keep halo and screen unaffected by self-shadow artifacts
  mascotHalo.castShadow = false;
  screenMesh.castShadow = false;

  let waveUntil = performance.now() + 2600;
  let activeAssisting = false;
  const _worldPos = new THREE.Vector3();

  return {
    group,
    triggerWave(durationMs = 3200) {
      waveUntil = Math.max(waveUntil, performance.now() + durationMs);
      try {
        videoEl.currentTime = 0;
      } catch {
        // Ignore seek if metadata is still loading
      }
      tryPlayVideo();
    },
    setActiveAssisting(assisting: boolean) {
      activeAssisting = assisting;
      if (assisting) {
        waveUntil = Math.max(waveUntil, performance.now() + 2400);
      }
    },
    setChristmasMode(enabled: boolean) {
      festiveAccents.visible = enabled;
    },
    setGlowIntensity(intensity: number) {
      screenMat.emissiveIntensity = THREE.MathUtils.clamp(intensity, 0.35, 0.85);
      goldAccentMat.emissiveIntensity = 0.28 + intensity * 0.35;
      stageLight.intensity = 0.5 + intensity * 0.75;
    },
    animate(nowMs: number, dt: number, cameraPos: THREE.Vector3) {
      // Gently rotate character toward camera while keeping kiosk fixed at its plinth angle
      mascotRoot.getWorldPosition(_worldPos);
      const dx = cameraPos.x - _worldPos.x;
      const dz = cameraPos.z - _worldPos.z;
      const desiredRotY = Math.atan2(dx, dz) - group.rotation.y;
      const angleDiff = Math.atan2(
        Math.sin(desiredRotY - mascotRoot.rotation.y),
        Math.cos(desiredRotY - mascotRoot.rotation.y)
      );
      mascotRoot.rotation.y += angleDiff * Math.min(1, dt * 3.5);

      const wavingNow = activeAssisting || nowMs < waveUntil;
      if (wavingNow) {
        // Cheerful bounce + enthusiastic wave
        const hop = Math.abs(Math.sin(nowMs * 0.0085)) * 0.065;
        characterPivot.position.y = hop;
        starBodyGroup.rotation.z = Math.sin(nowMs * 0.0065) * 0.08;
        // Raise & wave right arm (stage left from camera)
        rightArm.rotation.z = 2.15 + Math.sin(nowMs * 0.016) * 0.38;
        rightArm.rotation.x = -0.25;
        leftArm.rotation.z = -0.35 + Math.sin(nowMs * 0.008) * 0.14;
        leftArm.rotation.x = Math.sin(nowMs * 0.008) * 0.15;
        leftLeg.rotation.x = Math.sin(nowMs * 0.0085) * 0.18;
        rightLeg.rotation.x = -Math.sin(nowMs * 0.0085) * 0.18;
        mascotHaloMat.opacity = 0.78;
        mascotHalo.scale.setScalar(1.12 + Math.sin(nowMs * 0.01) * 0.06);
      } else {
        // Gentle idle breathing + occasional friendly mini-wave
        const periodicWave = Math.sin(nowMs * 0.0012) > 0.72;
        characterPivot.position.y = Math.sin(nowMs * 0.0035) * 0.022;
        starBodyGroup.rotation.z = Math.sin(nowMs * 0.0022) * 0.035;
        if (periodicWave) {
          rightArm.rotation.z = 1.9 + Math.sin(nowMs * 0.012) * 0.28;
          rightArm.rotation.x = -0.18;
        } else {
          rightArm.rotation.z = THREE.MathUtils.damp(rightArm.rotation.z, 0.28, 6, dt);
          rightArm.rotation.x = THREE.MathUtils.damp(rightArm.rotation.x, 0, 6, dt);
        }
        leftArm.rotation.z = -0.24 + Math.sin(nowMs * 0.003) * 0.06;
        leftArm.rotation.x = 0;
        leftLeg.rotation.x = 0;
        rightLeg.rotation.x = 0;
        mascotHaloMat.opacity = 0.42;
        mascotHalo.scale.setScalar(1.0);
      }
    },
    getWorldPosition(out: THREE.Vector3): THREE.Vector3 {
      return mascotRoot.getWorldPosition(out);
    },
    isWaving(nowMs: number): boolean {
      return activeAssisting || nowMs < waveUntil;
    },
    dispose() {
      isDisposed = true;
      videoEl.removeEventListener('loadeddata', onVideoReady);
      videoEl.removeEventListener('canplay', onVideoReady);
      videoEl.removeEventListener('playing', activateVideoTexture);
      window.removeEventListener('pointerdown', onFirstGestureRetry);
      videoEl.pause();
      videoEl.removeAttribute('src');
      videoEl.load();

      for (const tex of disposableTexs) tex.dispose();
      for (const mat of disposableMats) mat.dispose();
      for (const geo of disposableGeos) geo.dispose();
    },
  };
}
