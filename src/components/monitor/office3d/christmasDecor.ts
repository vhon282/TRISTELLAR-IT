import * as THREE from 'three';

export interface ChristmasDecorAssembly {
  group: THREE.Group;
  attachAgentHats: (headGroups: THREE.Group[]) => void;
  setEnabled: (enabled: boolean) => void;
  animate: (nowMs: number, dt: number, isSoftwareGl?: boolean) => void;
  dispose: () => void;
}

interface TwinkleBulbRuntime {
  material: THREE.MeshBasicMaterial;
  baseHex: number;
  dimHex: number;
  phase: number;
  speed: number;
}

const TREE_POSITION: [number, number, number] = [2.3, 0, 3.85];
const SNOW_COUNT = 135;
const SNOW_BOUNDS = {
  minX: -10.2,
  maxX: 10.2,
  minY: 0.15,
  maxY: 6.3,
  minZ: -7.1,
  maxZ: 7.1,
} as const;

function createSnowflakeTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
    grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
    grad.addColorStop(0.35, 'rgba(224, 242, 254, 0.92)');
    grad.addColorStop(0.7, 'rgba(186, 230, 253, 0.35)');
    grad.addColorStop(1, 'rgba(186, 230, 253, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);

    // Subtle crisp 6-point crystal glint in the center
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    for (let i = 0; i < 3; i += 1) {
      const a = (i * Math.PI) / 3;
      const dx = Math.cos(a) * 14;
      const dy = Math.sin(a) * 14;
      ctx.beginPath();
      ctx.moveTo(32 - dx, 32 - dy);
      ctx.lineTo(32 + dx, 32 + dy);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createSantaHatGroup(
  sharedGeos: {
    brim: THREE.CylinderGeometry;
    cone: THREE.ConeGeometry;
    pom: THREE.SphereGeometry;
  },
  sharedMats: {
    whiteFur: THREE.MeshStandardMaterial;
    redFelt: THREE.MeshStandardMaterial;
  }
): THREE.Group {
  const hat = new THREE.Group();
  hat.name = 'santa-hat';
  // Positioned right on top of the agent's head/hair/cap
  hat.position.set(0, 0.17, -0.01);

  const brim = new THREE.Mesh(sharedGeos.brim, sharedMats.whiteFur);
  brim.position.set(0, 0.01, 0);
  hat.add(brim);

  const tiltGroup = new THREE.Group();
  tiltGroup.position.set(0, 0.04, 0);
  tiltGroup.rotation.set(-0.26, 0, 0.1);

  const cone = new THREE.Mesh(sharedGeos.cone, sharedMats.redFelt);
  cone.position.set(0, 0.145, 0);
  tiltGroup.add(cone);

  const pom = new THREE.Mesh(sharedGeos.pom, sharedMats.whiteFur);
  pom.position.set(0, 0.305, 0);
  tiltGroup.add(pom);

  hat.add(tiltGroup);
  hat.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.castShadow = true;
    }
  });
  return hat;
}

function buildHolidayRibbonBow(
  redMat: THREE.Material,
  goldMat: THREE.Material,
  loopGeo: THREE.TorusGeometry,
  knotGeo: THREE.SphereGeometry,
  tailGeo: THREE.BoxGeometry
): THREE.Group {
  const bow = new THREE.Group();

  const leftLoop = new THREE.Mesh(loopGeo, redMat);
  leftLoop.position.set(-0.075, 0.01, 0);
  leftLoop.rotation.set(0.25, 0, 0.42);

  const rightLoop = new THREE.Mesh(loopGeo, redMat);
  rightLoop.position.set(0.075, 0.01, 0);
  rightLoop.rotation.set(0.25, 0, -0.42);

  const knot = new THREE.Mesh(knotGeo, goldMat);
  knot.position.set(0, 0.005, 0.02);

  const leftTail = new THREE.Mesh(tailGeo, redMat);
  leftTail.position.set(-0.045, -0.1, 0.01);
  leftTail.rotation.z = -0.22;

  const rightTail = new THREE.Mesh(tailGeo, redMat);
  rightTail.position.set(0.045, -0.1, 0.01);
  rightTail.rotation.z = 0.22;

  bow.add(leftLoop, rightLoop, knot, leftTail, rightTail);
  return bow;
}

export function createChristmasDecorAssembly(): ChristmasDecorAssembly {
  const group = new THREE.Group();
  group.name = 'christmas-decor';

  const disposableGeos: THREE.BufferGeometry[] = [];
  const disposableMats: THREE.Material[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposableGeos.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposableMats.push(m);
    return m;
  };

  // Shared festive materials
  const skirtMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#991b1b', roughness: 0.88 })
  );
  const goldMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#facc15',
      roughness: 0.25,
      metalness: 0.72,
    })
  );
  const starMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#fde047',
      emissive: '#f59e0b',
      emissiveIntensity: 1.05,
      roughness: 0.22,
      metalness: 0.55,
    })
  );
  const trunkMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#78350f', roughness: 0.85 })
  );
  const potMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#451a03', roughness: 0.7 })
  );
  const pineDeepMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#14532d', roughness: 0.82 })
  );
  const pineMidMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#166534', roughness: 0.8 })
  );
  const pineBrightMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#15803d', roughness: 0.78 })
  );
  const redRibbonMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#dc2626', roughness: 0.42, metalness: 0.12 })
  );
  const santaFurMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.94 })
  );
  const santaRedMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#dc2626', roughness: 0.65 })
  );

  // Ornament metallic materials
  const ornamentColors = ['#ef4444', '#facc15', '#38bdf8', '#34d399'];
  const ornamentMats = ornamentColors.map((hex) =>
    trackMat(
      new THREE.MeshStandardMaterial({
        color: hex,
        roughness: 0.18,
        metalness: 0.78,
      })
    )
  );

  const bowLoopGeo = trackGeo(new THREE.TorusGeometry(0.058, 0.018, 8, 14));
  const bowKnotGeo = trackGeo(new THREE.SphereGeometry(0.028, 10, 10));
  const bowTailGeo = trackGeo(new THREE.BoxGeometry(0.032, 0.16, 0.014));
  const bulbGeo = trackGeo(new THREE.SphereGeometry(0.034, 8, 8));
  const ornamentGeo = trackGeo(new THREE.SphereGeometry(0.055, 12, 12));
  const berryGeo = trackGeo(new THREE.SphereGeometry(0.026, 8, 8));

  const twinkleBulbs: TwinkleBulbRuntime[] = [];
  const bulbColorPairs: Array<[number, number]> = [
    [0xfef08a, 0x713f12], // warm gold
    [0xfb7185, 0x881337], // festive crimson
    [0x34d399, 0x064e3b], // emerald
    [0x38bdf8, 0x0c4a6e], // ice cyan
  ];

  const addTwinkleBulb = (
    parent: THREE.Object3D,
    x: number,
    y: number,
    z: number,
    colorIdx: number,
    phase: number
  ) => {
    const [baseHex, dimHex] = bulbColorPairs[colorIdx % bulbColorPairs.length];
    const mat = trackMat(new THREE.MeshBasicMaterial({ color: baseHex }));
    const mesh = new THREE.Mesh(bulbGeo, mat);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    twinkleBulbs.push({
      material: mat,
      baseHex,
      dimHex,
      phase,
      speed: 2.6 + (colorIdx % 3) * 0.8,
    });
  };

  // ---------------------------------------------------------------------------
  // 1. GRAND CHRISTMAS TREE + PRESENTS at [2.3, 0, 3.85]
  // ---------------------------------------------------------------------------
  const treeGroup = new THREE.Group();
  treeGroup.name = 'christmas-tree';
  treeGroup.position.set(...TREE_POSITION);

  // Red tree skirt + gold trim ring
  const skirt = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(1.06, 1.12, 0.026, 28)),
    skirtMat
  );
  skirt.position.y = 0.013;
  skirt.receiveShadow = true;
  treeGroup.add(skirt);

  const skirtTrim = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(1.08, 0.024, 8, 32)),
    goldMat
  );
  skirtTrim.rotation.x = Math.PI / 2;
  skirtTrim.position.y = 0.024;
  treeGroup.add(skirtTrim);

  // Planter pot + trunk
  const pot = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.28, 0.22, 0.34, 16)),
    potMat
  );
  pot.position.y = 0.18;
  pot.castShadow = true;
  pot.receiveShadow = true;
  treeGroup.add(pot);

  const trunk = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.11, 0.14, 0.72, 12)),
    trunkMat
  );
  trunk.position.y = 0.56;
  trunk.castShadow = true;
  treeGroup.add(trunk);

  // 4 layered evergreen pine cone tiers
  const tiers: Array<{
    radius: number;
    height: number;
    y: number;
    mat: THREE.Material;
    ornaments: number;
    bulbs: number;
  }> = [
    { radius: 0.94, height: 0.98, y: 0.95, mat: pineDeepMat, ornaments: 6, bulbs: 7 },
    { radius: 0.74, height: 0.86, y: 1.48, mat: pineMidMat, ornaments: 5, bulbs: 5 },
    { radius: 0.54, height: 0.74, y: 1.98, mat: pineBrightMat, ornaments: 4, bulbs: 4 },
    { radius: 0.34, height: 0.58, y: 2.42, mat: pineMidMat, ornaments: 3, bulbs: 3 },
  ];

  tiers.forEach((tier, tIdx) => {
    const cone = new THREE.Mesh(
      trackGeo(new THREE.ConeGeometry(tier.radius, tier.height, 11)),
      tier.mat
    );
    cone.position.y = tier.y;
    cone.rotation.y = tIdx * 0.42;
    cone.castShadow = true;
    cone.receiveShadow = true;
    treeGroup.add(cone);

    // Ornaments around lower skirt of this tier
    for (let o = 0; o < tier.ornaments; o += 1) {
      const ang = (o / tier.ornaments) * Math.PI * 2 + tIdx * 0.65;
      const r = tier.radius * 0.78;
      const ox = Math.cos(ang) * r;
      const oz = Math.sin(ang) * r;
      const oy = tier.y - tier.height * 0.28 + (o % 2) * 0.08;
      const ball = new THREE.Mesh(
        ornamentGeo,
        ornamentMats[(o + tIdx) % ornamentMats.length]
      );
      ball.position.set(ox, oy, oz);
      ball.castShadow = true;
      treeGroup.add(ball);
    }

    // Fairy bulbs spiraling up this tier
    for (let b = 0; b < tier.bulbs; b += 1) {
      const ang = (b / tier.bulbs) * Math.PI * 2 + tIdx * 1.1 + 0.3;
      const r = tier.radius * 0.72;
      const bx = Math.cos(ang) * r;
      const bz = Math.sin(ang) * r;
      const by = tier.y - tier.height * 0.1 + (b % 2) * 0.1;
      addTwinkleBulb(treeGroup, bx, by, bz, b + tIdx, b * 0.9 + tIdx * 1.3);
    }
  });

  // Glowing Golden Star Topper + Warm Tree Light
  const starGroup = new THREE.Group();
  starGroup.position.set(0, 2.86, 0);
  const starCore = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(0.16, 0)), starMat);
  const starCross = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(0.16, 0)), starMat);
  starCross.rotation.z = Math.PI / 4;
  starCross.rotation.y = Math.PI / 4;
  starCross.scale.set(0.78, 0.78, 0.78);
  starGroup.add(starCore, starCross);
  treeGroup.add(starGroup);

  const treeLight = new THREE.PointLight(0xfbbf24, 1.35, 7.5);
  treeLight.position.set(0, 2.45, 0.45);
  treeGroup.add(treeLight);

  // 5 Wrapped Gift Boxes beneath the tree
  const giftSpecs: Array<{
    pos: [number, number];
    size: [number, number, number];
    rotY: number;
    boxHex: string;
    ribbonHex: string;
  }> = [
    { pos: [-0.68, 0.42], size: [0.34, 0.24, 0.3], rotY: 0.35, boxHex: '#dc2626', ribbonHex: '#facc15' },
    { pos: [0.64, 0.48], size: [0.32, 0.28, 0.32], rotY: -0.4, boxHex: '#059669', ribbonHex: '#ef4444' },
    { pos: [0.18, 0.76], size: [0.28, 0.18, 0.26], rotY: 0.18, boxHex: '#2563eb', ribbonHex: '#f8fafc' },
    { pos: [-0.36, -0.64], size: [0.3, 0.22, 0.28], rotY: -0.25, boxHex: '#d97706', ribbonHex: '#dc2626' },
    { pos: [0.68, -0.36], size: [0.24, 0.2, 0.24], rotY: 0.62, boxHex: '#9333ea', ribbonHex: '#fde047' },
  ];

  for (const gift of giftSpecs) {
    const gGroup = new THREE.Group();
    gGroup.position.set(gift.pos[0], 0.025, gift.pos[1]);
    gGroup.rotation.y = gift.rotY;

    const [gw, gh, gd] = gift.size;
    const boxMat = trackMat(new THREE.MeshStandardMaterial({ color: gift.boxHex, roughness: 0.48 }));
    const ribMat = trackMat(
      new THREE.MeshStandardMaterial({ color: gift.ribbonHex, roughness: 0.3, metalness: 0.25 })
    );

    const box = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(gw, gh, gd)), boxMat);
    box.position.y = gh / 2;
    box.castShadow = true;
    box.receiveShadow = true;
    gGroup.add(box);

    const ribA = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(gw + 0.015, gh + 0.012, 0.045)),
      ribMat
    );
    ribA.position.y = gh / 2;
    const ribB = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.045, gh + 0.012, gd + 0.015)),
      ribMat
    );
    ribB.position.y = gh / 2;
    const bowDot = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.04, 8, 8)), ribMat);
    bowDot.position.y = gh + 0.025;
    gGroup.add(ribA, ribB, bowDot);

    treeGroup.add(gGroup);
  }

  group.add(treeGroup);

  // ---------------------------------------------------------------------------
  // 2. EVERGREEN WALL GARLANDS + TWINKLING FAIRY LIGHTS (North & West Walls)
  // ---------------------------------------------------------------------------
  const addGarlandSpan = (
    points: THREE.Vector3[],
    bowPositions: Array<{ pos: [number, number, number]; rotY: number }>,
    bulbCount: number
  ) => {
    const curve = new THREE.CatmullRomCurve3(points);
    const tubeGeo = trackGeo(new THREE.TubeGeometry(curve, 64, 0.058, 7, false));
    const mesh = new THREE.Mesh(tubeGeo, pineDeepMat);
    mesh.castShadow = true;
    group.add(mesh);

    for (let i = 0; i < bulbCount; i += 1) {
      const t = (i + 0.5) / bulbCount;
      const pt = curve.getPointAt(t);
      addTwinkleBulb(group, pt.x, pt.y - 0.055, pt.z + (pt.z < -6.8 ? 0.04 : 0), i, i * 0.65);
    }

    for (const bp of bowPositions) {
      const bow = buildHolidayRibbonBow(
        redRibbonMat,
        goldMat,
        bowLoopGeo,
        bowKnotGeo,
        bowTailGeo
      );
      bow.position.set(...bp.pos);
      bow.rotation.y = bp.rotY;
      group.add(bow);
    }
  };

  // North Wall Garland (safely at y = 3.44..3.60, above monitors and AC)
  const northPoints: THREE.Vector3[] = [];
  const northSwags = 6;
  for (let i = 0; i <= northSwags * 2; i += 1) {
    const t = i / (northSwags * 2);
    const x = -9.4 + t * 18.8;
    const isPeak = i % 2 === 0;
    northPoints.push(new THREE.Vector3(x, isPeak ? 3.58 : 3.36, -6.94));
  }
  const northBows = [0, 1, 2, 3, 4, 5, 6].map((idx) => ({
    pos: [-9.4 + (idx / 6) * 18.8, 3.58, -6.89] as [number, number, number],
    rotY: 0,
  }));
  addGarlandSpan(northPoints, northBows, 26);

  // West Wall Garland (safely at y = 3.44..3.60, above West monitors)
  const westPoints: THREE.Vector3[] = [];
  const westSwags = 4;
  for (let i = 0; i <= westSwags * 2; i += 1) {
    const t = i / (westSwags * 2);
    const z = -6.4 + t * 12.8;
    const isPeak = i % 2 === 0;
    westPoints.push(new THREE.Vector3(-9.94, isPeak ? 3.58 : 3.36, z));
  }
  const westBows = [0, 1, 2, 3, 4].map((idx) => ({
    pos: [-9.89, 3.58, -6.4 + (idx / 4) * 12.8] as [number, number, number],
    rotY: Math.PI / 2,
  }));
  addGarlandSpan(westPoints, westBows, 18);

  // ---------------------------------------------------------------------------
  // 3. TWO HOLIDAY WREATHS (Server Glass Door Header + West Wall Filing Area)
  // ---------------------------------------------------------------------------
  const wreathTorusGeo = trackGeo(new THREE.TorusGeometry(0.28, 0.085, 10, 20));
  const createWreath = (pos: [number, number, number], rotY: number) => {
    const wreath = new THREE.Group();
    wreath.position.set(...pos);
    wreath.rotation.y = rotY;

    const ring = new THREE.Mesh(wreathTorusGeo, pineMidMat);
    ring.castShadow = true;
    wreath.add(ring);

    for (let b = 0; b < 8; b += 1) {
      const ang = (b / 8) * Math.PI * 2 + 0.25;
      const berry = new THREE.Mesh(berryGeo, redRibbonMat);
      berry.position.set(Math.cos(ang) * 0.28, Math.sin(ang) * 0.28, 0.078);
      wreath.add(berry);
    }

    const bow = buildHolidayRibbonBow(
      redRibbonMat,
      goldMat,
      bowLoopGeo,
      bowKnotGeo,
      bowTailGeo
    );
    bow.position.set(0, -0.26, 0.08);
    wreath.add(bow);

    group.add(wreath);
  };

  // Server Glass Door Header + West Wall above Filing Cabinet
  createWreath([3.73, 2.66, -2.2], Math.PI / 2);
  createWreath([-9.93, 2.58, -4.35], Math.PI / 2);

  // ---------------------------------------------------------------------------
  // 4. GENTLE FALLING SNOW PARTICLES (100% Procedural CanvasTexture)
  // ---------------------------------------------------------------------------
  const snowTex = createSnowflakeTexture();
  const snowPositions = new Float32Array(SNOW_COUNT * 3);
  const snowSpeeds = new Float32Array(SNOW_COUNT);
  const snowPhases = new Float32Array(SNOW_COUNT);
  const snowSways = new Float32Array(SNOW_COUNT);

  const spanX = SNOW_BOUNDS.maxX - SNOW_BOUNDS.minX;
  const spanY = SNOW_BOUNDS.maxY - SNOW_BOUNDS.minY;
  const spanZ = SNOW_BOUNDS.maxZ - SNOW_BOUNDS.minZ;

  for (let i = 0; i < SNOW_COUNT; i += 1) {
    // Deterministic well-distributed pseudo-random placement
    const h1 = Math.sin(i * 12.9898 + 1.23) * 43758.5453;
    const h2 = Math.sin(i * 78.233 + 4.56) * 43758.5453;
    const h3 = Math.sin(i * 39.425 + 7.89) * 43758.5453;
    const r1 = h1 - Math.floor(h1);
    const r2 = h2 - Math.floor(h2);
    const r3 = h3 - Math.floor(h3);

    snowPositions[i * 3] = SNOW_BOUNDS.minX + r1 * spanX;
    snowPositions[i * 3 + 1] = SNOW_BOUNDS.minY + r2 * spanY;
    snowPositions[i * 3 + 2] = SNOW_BOUNDS.minZ + r3 * spanZ;
    snowSpeeds[i] = 0.42 + (i % 7) * 0.09;
    snowPhases[i] = r1 * Math.PI * 2;
    snowSways[i] = 0.14 + (i % 5) * 0.04;
  }

  const snowGeo = trackGeo(new THREE.BufferGeometry());
  const snowPosAttr = new THREE.BufferAttribute(snowPositions, 3);
  snowGeo.setAttribute('position', snowPosAttr);

  const snowMat = trackMat(
    new THREE.PointsMaterial({
      size: 0.2,
      map: snowTex,
      transparent: true,
      opacity: 0.76,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );

  const snowPoints = new THREE.Points(snowGeo, snowMat);
  snowPoints.name = 'christmas-snow';
  snowPoints.frustumCulled = false;
  group.add(snowPoints);

  // ---------------------------------------------------------------------------
  // 5. AGENT SANTA HATS (Attached to each AgentRig.headGroup)
  // ---------------------------------------------------------------------------
  const santaHatGeos = {
    brim: trackGeo(new THREE.CylinderGeometry(0.195, 0.212, 0.072, 16)),
    cone: trackGeo(new THREE.ConeGeometry(0.185, 0.31, 14)),
    pom: trackGeo(new THREE.SphereGeometry(0.056, 10, 10)),
  };
  const santaHatMats = {
    whiteFur: santaFurMat,
    redFelt: santaRedMat,
  };
  const attachedHats: THREE.Group[] = [];
  let isEnabled = true;

  return {
    group,
    attachAgentHats(headGroups: THREE.Group[]) {
      // Remove any prior attached hats safely
      for (const oldHat of attachedHats) {
        oldHat.parent?.remove(oldHat);
      }
      attachedHats.length = 0;

      for (const head of headGroups) {
        const hat = createSantaHatGroup(santaHatGeos, santaHatMats);
        hat.visible = isEnabled;
        head.add(hat);
        attachedHats.push(hat);
      }
    },
    setEnabled(enabled: boolean) {
      isEnabled = enabled;
      group.visible = enabled;
      treeLight.intensity = enabled ? 1.35 : 0;
      for (const hat of attachedHats) {
        hat.visible = enabled;
      }
    },
    animate(nowMs: number, dt: number, isSoftwareGl = false) {
      if (!isEnabled) return;
      const tSec = nowMs * 0.001;

      // Spin & gently pulse the golden star topper
      starGroup.rotation.y = tSec * 0.9;
      starMat.emissiveIntensity = 0.88 + Math.sin(tSec * 2.8) * 0.28;
      treeLight.intensity = 1.2 + Math.sin(tSec * 3.1) * 0.22;

      // Twinkle tree + garland fairy bulbs
      for (let i = 0; i < twinkleBulbs.length; i += 1) {
        const bulb = twinkleBulbs[i];
        const on = Math.sin(tSec * bulb.speed + bulb.phase) > -0.15;
        bulb.material.color.setHex(on ? bulb.baseHex : bulb.dimHex);
      }

      // Gentle falling snow (throttle lightly on software GL while keeping motion smooth)
      const snowDt = isSoftwareGl ? Math.min(0.12, dt * 1.15) : dt;
      for (let i = 0; i < SNOW_COUNT; i += 1) {
        const idx = i * 3;
        let y = snowPositions[idx + 1] - snowSpeeds[i] * snowDt;
        if (y < SNOW_BOUNDS.minY) {
          y = SNOW_BOUNDS.maxY;
        }
        snowPositions[idx + 1] = y;
        snowPositions[idx] +=
          Math.sin(tSec * 1.15 + snowPhases[i]) * snowSways[i] * snowDt;
        if (snowPositions[idx] > SNOW_BOUNDS.maxX) snowPositions[idx] = SNOW_BOUNDS.minX;
        if (snowPositions[idx] < SNOW_BOUNDS.minX) snowPositions[idx] = SNOW_BOUNDS.maxX;
      }
      snowPosAttr.needsUpdate = true;
    },
    dispose() {
      for (const hat of attachedHats) {
        hat.parent?.remove(hat);
      }
      attachedHats.length = 0;
      for (const geo of disposableGeos) {
        geo.dispose();
      }
      for (const mat of disposableMats) {
        mat.dispose();
      }
      snowTex.dispose();
      treeLight.dispose();
    },
  };
}
