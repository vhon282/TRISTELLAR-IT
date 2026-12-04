import * as THREE from 'three';
import {
  type AgentOfficeConfig,
  createMonitorScreenTexture,
} from './officeConfig';

export interface AgentRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  headGroup: THREE.Group;
  leftLeg: THREE.Mesh;
  rightLeg: THREE.Mesh;
  leftArm: THREE.Mesh;
  rightArm: THREE.Mesh;
  statusHalo: THREE.Mesh;
  haloMaterial: THREE.MeshBasicMaterial;
}

export interface SyncCoreRig {
  root: THREE.Group;
  crystal: THREE.Mesh;
  innerRing: THREE.Mesh;
  outerRing: THREE.Mesh;
  crystalMat: THREE.MeshStandardMaterial;
  coreLight: THREE.PointLight;
}

export interface ServerRackRig {
  ledMeshes: THREE.Mesh[];
}

function enableShadows(obj: THREE.Object3D, cast = true, receive = true) {
  obj.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.castShadow = cast;
      child.receiveShadow = receive;
    }
  });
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

export function createWorkstationGroup(cfg: AgentOfficeConfig): THREE.Group {
  const group = new THREE.Group();
  group.userData = {
    draggableId: cfg.deskId,
    stationId: cfg.stationId,
  };

  const woodMat = new THREE.MeshStandardMaterial({
    color: '#b9895b',
    roughness: 0.62,
    metalness: 0.06,
  });
  const darkMetalMat = new THREE.MeshStandardMaterial({
    color: '#253042',
    roughness: 0.45,
    metalness: 0.6,
  });
  const screenTex = createMonitorScreenTexture(cfg.accentHex);
  const screenMat = new THREE.MeshStandardMaterial({
    map: screenTex,
    emissive: new THREE.Color(cfg.accentHex),
    emissiveIntensity: 0.35,
    roughness: 0.25,
  });

  // Tabletop
  const top = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.09, 1.05), woodMat);
  top.position.set(0, 0.74, 0);
  group.add(top);

  // Legs
  const legGeo = new THREE.BoxGeometry(0.08, 0.74, 0.08);
  const legOffsets: Array<[number, number]> = [
    [-0.95, -0.44],
    [0.95, -0.44],
    [-0.95, 0.44],
    [0.95, 0.44],
  ];
  for (const [lx, lz] of legOffsets) {
    const leg = new THREE.Mesh(legGeo, darkMetalMat);
    leg.position.set(lx, 0.37, lz);
    group.add(leg);
  }

  // Under-desk drawer pedestal
  const ped = new THREE.Mesh(
    new THREE.BoxGeometry(0.46, 0.54, 0.82),
    new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.55 })
  );
  ped.position.set(0.66, 0.27, 0);
  group.add(ped);

  // Monitor stand + primary display
  const standNeck = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.22, 0.08), darkMetalMat);
  standNeck.position.set(-0.08, 0.89, -0.26);
  group.add(standNeck);

  const monitorFrame = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.5, 0.06), darkMetalMat);
  monitorFrame.position.set(-0.08, 1.12, -0.25);
  group.add(monitorFrame);

  const monitorScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.78, 0.42), screenMat);
  monitorScreen.position.set(-0.08, 1.12, -0.215);
  group.add(monitorScreen);

  // Keyboard & mouse pad
  const keyboard = new THREE.Mesh(
    new THREE.BoxGeometry(0.56, 0.03, 0.2),
    new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.5 })
  );
  keyboard.position.set(-0.1, 0.8, 0.14);
  group.add(keyboard);

  const mouse = new THREE.Mesh(
    new THREE.BoxGeometry(0.08, 0.03, 0.12),
    new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.4 })
  );
  mouse.position.set(0.28, 0.8, 0.15);
  group.add(mouse);

  // Coffee mug
  const mug = new THREE.Mesh(
    new THREE.CylinderGeometry(0.05, 0.045, 0.1, 14),
    new THREE.MeshStandardMaterial({ color: cfg.accentHex, roughness: 0.35 })
  );
  mug.position.set(-0.74, 0.835, 0.18);
  group.add(mug);

  // Station-specific desk props
  if (cfg.propType === 'dual_monitor') {
    const sideFrame = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.42, 0.05), darkMetalMat);
    sideFrame.position.set(0.62, 1.08, -0.18);
    sideFrame.rotation.y = -0.34;
    group.add(sideFrame);
    const sideScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.36), screenMat);
    sideScreen.position.set(0.61, 1.08, -0.15);
    sideScreen.rotation.y = -0.34;
    group.add(sideScreen);
  } else if (cfg.propType === 'qa_bench') {
    const clipboard = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.03, 0.4),
      new THREE.MeshStandardMaterial({ color: '#f59e0b', roughness: 0.5 })
    );
    clipboard.position.set(0.6, 0.8, 0.14);
    clipboard.rotation.y = 0.15;
    group.add(clipboard);
  } else if (cfg.propType === 'headset') {
    const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.08, 0.3, 12), darkMetalMat);
    stand.position.set(0.65, 0.93, -0.1);
    group.add(stand);
    const arc = new THREE.Mesh(
      new THREE.TorusGeometry(0.09, 0.02, 8, 16, Math.PI),
      new THREE.MeshStandardMaterial({ color: '#10b981', roughness: 0.35 })
    );
    arc.position.set(0.65, 1.07, -0.1);
    group.add(arc);
  } else if (cfg.propType === 'parts_tray') {
    const bin = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 0.16, 0.34),
      new THREE.MeshStandardMaterial({ color: '#d97706', roughness: 0.55 })
    );
    bin.position.set(0.64, 0.86, 0.02);
    group.add(bin);
  } else if (cfg.propType === 'wifi_ap') {
    const router = new THREE.Mesh(
      new THREE.BoxGeometry(0.34, 0.06, 0.22),
      new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.4 })
    );
    router.position.set(0.62, 0.81, -0.12);
    group.add(router);
    const antMat = new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.4 });
    const ant1 = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.24, 8), antMat);
    ant1.position.set(0.5, 0.94, -0.18);
    ant1.rotation.z = 0.18;
    const ant2 = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.24, 8), antMat);
    ant2.position.set(0.74, 0.94, -0.18);
    ant2.rotation.z = -0.18;
    group.add(ant1, ant2);
  } else if (cfg.propType === 'comms_desk') {
    const radioBase = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 0.14, 0.2),
      new THREE.MeshStandardMaterial({ color: '#4c1d95', roughness: 0.45 })
    );
    radioBase.position.set(0.62, 0.85, -0.12);
    const micArm = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.28, 8), darkMetalMat);
    micArm.position.set(0.62, 1.02, -0.08);
    micArm.rotation.x = 0.3;
    group.add(radioBase, micArm);
  }

  // Ergonomic task chair tucked behind desk (+Z seat offset)
  const chairGroup = new THREE.Group();
  chairGroup.position.set(0, 0, 0.92);
  const chairMat = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.65 });
  const chairAccentMat = new THREE.MeshStandardMaterial({ color: cfg.accentHex, roughness: 0.55 });
  const chairPole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.42, 10), darkMetalMat);
  chairPole.position.y = 0.24;
  const chairBase = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.05, 16), darkMetalMat);
  chairBase.position.y = 0.04;
  const chairSeat = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.08, 0.48), chairMat);
  chairSeat.position.y = 0.46;
  const chairBack = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.52, 0.07), chairAccentMat);
  chairBack.position.set(0, 0.74, 0.21);
  chairGroup.add(chairPole, chairBase, chairSeat, chairBack);
  group.add(chairGroup);

  // Subtle floor accent indicator plate under desk
  const indicator = new THREE.Mesh(
    new THREE.BoxGeometry(2.2, 0.012, 1.2),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(cfg.accentHex),
      transparent: true,
      opacity: 0.16,
    })
  );
  indicator.position.set(0, 0.008, 0.05);
  group.add(indicator);

  group.add(createDraggableSelectionRing(1.22));
  enableShadows(group, true, true);
  return group;
}

export function createAgentMesh(cfg: AgentOfficeConfig): AgentRig {
  const root = new THREE.Group();
  root.userData = { stationId: cfg.stationId };

  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const skinMat = new THREE.MeshStandardMaterial({ color: cfg.skinHex, roughness: 0.62 });
  const shirtMat = new THREE.MeshStandardMaterial({ color: cfg.shirtHex, roughness: 0.55 });
  const pantsMat = new THREE.MeshStandardMaterial({ color: cfg.pantsHex, roughness: 0.65 });
  const hairMat = new THREE.MeshStandardMaterial({ color: cfg.hairHex, roughness: 0.72 });
  const shoeMat = new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.7 });

  // Articulated legs (pivoted at hip y = 0.42)
  const legGeo = new THREE.BoxGeometry(0.14, 0.42, 0.14);
  legGeo.translate(0, -0.21, 0);

  const leftLeg = new THREE.Mesh(legGeo, pantsMat);
  leftLeg.position.set(-0.09, 0.42, 0);
  const leftShoe = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.08, 0.2), shoeMat);
  leftShoe.position.set(0, -0.38, 0.03);
  leftLeg.add(leftShoe);

  const rightLeg = new THREE.Mesh(legGeo, pantsMat);
  rightLeg.position.set(0.09, 0.42, 0);
  const rightShoe = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.08, 0.2), shoeMat);
  rightShoe.position.set(0, -0.38, 0.03);
  rightLeg.add(rightShoe);

  bodyGroup.add(leftLeg, rightLeg);

  // Torso
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.44, 0.24), shirtMat);
  torso.position.set(0, 0.64, 0);
  bodyGroup.add(torso);

  // Arms (pivoted at shoulder y = 0.82)
  const armGeo = new THREE.BoxGeometry(0.11, 0.34, 0.11);
  armGeo.translate(0, -0.15, 0);
  const leftArm = new THREE.Mesh(armGeo, shirtMat);
  leftArm.position.set(-0.26, 0.82, 0);
  const rightArm = new THREE.Mesh(armGeo, shirtMat);
  rightArm.position.set(0.26, 0.82, 0);
  bodyGroup.add(leftArm, rightArm);

  // Head group
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 1.05, 0);
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.32, 0.3), skinMat);
  headGroup.add(head);

  // Eyes
  const eyeMat = new THREE.MeshBasicMaterial({ color: '#0f172a' });
  const eyeL = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.045, 0.02), eyeMat);
  eyeL.position.set(-0.07, 0.02, 0.155);
  const eyeR = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.045, 0.02), eyeMat);
  eyeR.position.set(0.07, 0.02, 0.155);
  headGroup.add(eyeL, eyeR);

  // Hair or Cap
  if (cfg.hasCap) {
    const capDome = new THREE.Mesh(
      new THREE.BoxGeometry(0.34, 0.12, 0.32),
      new THREE.MeshStandardMaterial({ color: cfg.accentHex, roughness: 0.5 })
    );
    capDome.position.set(0, 0.16, 0);
    const capBrim = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.04, 0.18),
      new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.5 })
    );
    capBrim.position.set(0, 0.12, 0.18);
    headGroup.add(capDome, capBrim);
  } else {
    const hairTop = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.1, 0.32), hairMat);
    hairTop.position.set(0, 0.16, -0.01);
    const hairBack = new THREE.Mesh(new THREE.BoxGeometry(0.33, 0.2, 0.08), hairMat);
    hairBack.position.set(0, 0.05, -0.14);
    headGroup.add(hairTop, hairBack);
  }

  if (cfg.hasGlasses) {
    const glassMat = new THREE.MeshBasicMaterial({ color: '#38bdf8' });
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.02, 0.02), glassMat);
    bridge.position.set(0, 0.03, 0.162);
    headGroup.add(bridge);
  }

  if (cfg.hasHeadset) {
    const band = new THREE.Mesh(
      new THREE.TorusGeometry(0.19, 0.022, 8, 16, Math.PI),
      new THREE.MeshStandardMaterial({ color: '#10b981', roughness: 0.4 })
    );
    band.position.set(0, 0.04, 0);
    headGroup.add(band);
  }

  bodyGroup.add(headGroup);

  // Ground status halo
  const haloMaterial = new THREE.MeshBasicMaterial({
    color: new THREE.Color(cfg.accentHex),
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.55,
  });
  const statusHalo = new THREE.Mesh(new THREE.RingGeometry(0.32, 0.42, 28), haloMaterial);
  statusHalo.rotation.x = -Math.PI / 2;
  statusHalo.position.y = 0.02;
  root.add(statusHalo);

  enableShadows(bodyGroup, true, false);
  return {
    root,
    bodyGroup,
    headGroup,
    leftLeg,
    rightLeg,
    leftArm,
    rightArm,
    statusHalo,
    haloMaterial,
  };
}

export function createServerRackGroup(x: number, z: number): {
  group: THREE.Group;
  rig: ServerRackRig;
} {
  const group = new THREE.Group();
  group.position.set(x, 0, z);

  const chassis = new THREE.Mesh(
    new THREE.BoxGeometry(1.05, 2.35, 0.92),
    new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.35, metalness: 0.72 })
  );
  chassis.position.y = 1.175;
  group.add(chassis);

  const ledMeshes: THREE.Mesh[] = [];
  for (let bay = 0; bay < 6; bay += 1) {
    const slot = new THREE.Mesh(
      new THREE.BoxGeometry(0.88, 0.16, 0.04),
      new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.45, metalness: 0.5 })
    );
    slot.position.set(0, 0.42 + bay * 0.32, 0.465);
    group.add(slot);

    const led = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, 0.05, 0.02),
      new THREE.MeshBasicMaterial({
        color: bay % 2 === 0 ? 0x22d3ee : 0x10b981,
      })
    );
    led.position.set(0.32, 0.42 + bay * 0.32, 0.49);
    group.add(led);
    ledMeshes.push(led);
  }

  enableShadows(group, true, true);
  return { group, rig: { ledMeshes } };
}

export function createSyncCoreGroup(): SyncCoreRig {
  const root = new THREE.Group();
  root.userData = { draggableId: 'prop-synccore' };

  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(0.72, 0.88, 0.32, 24),
    new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.35, metalness: 0.75 })
  );
  base.position.y = 0.16;
  root.add(base);

  const collar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.48, 0.58, 0.48, 20),
    new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.3, metalness: 0.8 })
  );
  collar.position.y = 0.56;
  root.add(collar);

  const crystalMat = new THREE.MeshStandardMaterial({
    color: '#38bdf8',
    emissive: new THREE.Color('#0ea5e9'),
    emissiveIntensity: 0.85,
    roughness: 0.18,
    metalness: 0.35,
  });
  const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.38, 0), crystalMat);
  crystal.position.y = 1.38;
  root.add(crystal);

  const ringMat = new THREE.MeshStandardMaterial({
    color: '#22d3ee',
    emissive: new THREE.Color('#0891b2'),
    emissiveIntensity: 0.4,
    metalness: 0.7,
    roughness: 0.2,
  });
  const innerRing = new THREE.Mesh(new THREE.TorusGeometry(0.56, 0.028, 10, 32), ringMat);
  innerRing.position.y = 1.38;
  const outerRing = new THREE.Mesh(new THREE.TorusGeometry(0.72, 0.025, 10, 32), ringMat);
  outerRing.position.y = 1.38;
  outerRing.rotation.x = Math.PI / 3;
  root.add(innerRing, outerRing);

  const coreLight = new THREE.PointLight('#38bdf8', 2.2, 7.5);
  coreLight.position.set(0, 1.55, 0);
  root.add(coreLight);

  root.add(createDraggableSelectionRing(1.02));
  enableShadows(root, true, true);

  return {
    root,
    crystal,
    innerRing,
    outerRing,
    crystalMat,
    coreLight,
  };
}

export function createConferenceTableGroup(): THREE.Group {
  const group = new THREE.Group();
  group.userData = { draggableId: 'prop-conference' };

  const tableTop = new THREE.Mesh(
    new THREE.BoxGeometry(2.55, 0.1, 1.45),
    new THREE.MeshStandardMaterial({ color: '#d4a373', roughness: 0.55, metalness: 0.05 })
  );
  tableTop.position.y = 0.76;
  group.add(tableTop);

  const legMat = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.4, metalness: 0.65 });
  const legA = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.24, 0.74, 14), legMat);
  legA.position.set(-0.7, 0.37, 0);
  const legB = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.24, 0.74, 14), legMat);
  legB.position.set(0.7, 0.37, 0);
  group.add(legA, legB);

  // Center holographic hub + mugs + notepad
  const hub = new THREE.Mesh(
    new THREE.CylinderGeometry(0.24, 0.28, 0.08, 16),
    new THREE.MeshStandardMaterial({
      color: '#0f172a',
      emissive: new THREE.Color('#0284c7'),
      emissiveIntensity: 0.35,
      metalness: 0.6,
    })
  );
  hub.position.y = 0.85;
  group.add(hub);

  const pad = new THREE.Mesh(
    new THREE.BoxGeometry(0.32, 0.02, 0.24),
    new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.8 })
  );
  pad.position.set(-0.75, 0.82, 0.25);
  pad.rotation.y = 0.25;
  group.add(pad);

  const mug = new THREE.Mesh(
    new THREE.CylinderGeometry(0.05, 0.045, 0.1, 12),
    new THREE.MeshStandardMaterial({ color: '#ea580c', roughness: 0.35 })
  );
  mug.position.set(0.78, 0.86, -0.2);
  group.add(mug);

  group.add(createDraggableSelectionRing(1.5));
  enableShadows(group, true, true);
  return group;
}

export function createLoungeCoffeeTableGroup(): THREE.Group {
  const group = new THREE.Group();
  group.userData = { draggableId: 'prop-lounge-table' };

  const top = new THREE.Mesh(
    new THREE.CylinderGeometry(0.72, 0.72, 0.08, 24),
    new THREE.MeshStandardMaterial({ color: '#c89b6e', roughness: 0.5 })
  );
  top.position.y = 0.42;
  const stem = new THREE.Mesh(
    new THREE.CylinderGeometry(0.1, 0.26, 0.42, 16),
    new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.45, metalness: 0.6 })
  );
  stem.position.y = 0.21;
  const cup = new THREE.Mesh(
    new THREE.CylinderGeometry(0.055, 0.05, 0.09, 12),
    new THREE.MeshStandardMaterial({ color: '#f97316', roughness: 0.35 })
  );
  cup.position.set(0.18, 0.505, 0.1);
  group.add(top, stem, cup);
  group.add(createDraggableSelectionRing(0.95));
  enableShadows(group, true, true);
  return group;
}

export function createEspressoCounterGroup(): THREE.Group {
  const group = new THREE.Group();
  group.userData = { draggableId: 'prop-coffee-bar' };

  const cabinet = new THREE.Mesh(
    new THREE.BoxGeometry(1.15, 0.84, 0.64),
    new THREE.MeshStandardMaterial({ color: '#475569', roughness: 0.55 })
  );
  cabinet.position.y = 0.42;
  const counterTop = new THREE.Mesh(
    new THREE.BoxGeometry(1.22, 0.06, 0.7),
    new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.3 })
  );
  counterTop.position.y = 0.87;
  const machine = new THREE.Mesh(
    new THREE.BoxGeometry(0.44, 0.44, 0.36),
    new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.3, metalness: 0.7 })
  );
  machine.position.set(-0.2, 1.12, -0.05);
  const accentStripe = new THREE.Mesh(
    new THREE.BoxGeometry(0.45, 0.06, 0.04),
    new THREE.MeshBasicMaterial({ color: 0xf97316 })
  );
  accentStripe.position.set(-0.2, 1.24, 0.14);
  group.add(cabinet, counterTop, machine, accentStripe);
  group.add(createDraggableSelectionRing(0.95));
  enableShadows(group, true, true);
  return group;
}

export function createPlantGroup(id: string): THREE.Group {
  const group = new THREE.Group();
  group.userData = { draggableId: id };

  const pot = new THREE.Mesh(
    new THREE.CylinderGeometry(0.32, 0.24, 0.46, 14),
    new THREE.MeshStandardMaterial({ color: '#b45309', roughness: 0.75 })
  );
  pot.position.y = 0.23;
  const soil = new THREE.Mesh(
    new THREE.CylinderGeometry(0.29, 0.29, 0.06, 14),
    new THREE.MeshStandardMaterial({ color: '#3f2e21', roughness: 0.9 })
  );
  soil.position.y = 0.44;
  group.add(pot, soil);

  const leafMatA = new THREE.MeshStandardMaterial({ color: '#15803d', roughness: 0.68 });
  const leafMatB = new THREE.MeshStandardMaterial({ color: '#16a34a', roughness: 0.65 });
  const stem = new THREE.Mesh(
    new THREE.CylinderGeometry(0.04, 0.05, 0.55, 8),
    new THREE.MeshStandardMaterial({ color: '#166534', roughness: 0.75 })
  );
  stem.position.y = 0.68;
  group.add(stem);

  const crown = new THREE.Mesh(new THREE.DodecahedronGeometry(0.34, 0), leafMatA);
  crown.position.set(0, 1.04, 0);
  const leafL = new THREE.Mesh(new THREE.DodecahedronGeometry(0.24, 0), leafMatB);
  leafL.position.set(-0.22, 0.88, 0.12);
  const leafR = new THREE.Mesh(new THREE.DodecahedronGeometry(0.22, 0), leafMatB);
  leafR.position.set(0.22, 0.9, -0.1);
  group.add(crown, leafL, leafR);

  group.add(createDraggableSelectionRing(0.62));
  enableShadows(group, true, true);
  return group;
}

export function createSofaGroup(x: number, z: number, rotY = 0): THREE.Group {
  const group = new THREE.Group();
  group.position.set(x, 0, z);
  group.rotation.y = rotY;

  const fabric = new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.8 });
  const seat = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.34, 0.85), fabric);
  seat.position.y = 0.22;
  const back = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.56, 0.22), fabric);
  back.position.set(0, 0.52, -0.32);
  const armL = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.44, 0.85), fabric);
  armL.position.set(-0.95, 0.42, 0);
  const armR = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.44, 0.85), fabric);
  armR.position.set(0.95, 0.42, 0);
  const cushion = new THREE.Mesh(
    new THREE.BoxGeometry(0.36, 0.26, 0.14),
    new THREE.MeshStandardMaterial({ color: '#ea580c', roughness: 0.7 })
  );
  cushion.position.set(-0.55, 0.48, -0.1);
  cushion.rotation.x = -0.25;
  group.add(seat, back, armL, armR, cushion);
  enableShadows(group, true, true);
  return group;
}
