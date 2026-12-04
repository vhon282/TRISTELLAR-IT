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

export interface WorkstationRig {
  stationId: string;
  accentHex: string;
  group: THREE.Group;
  screenMat: THREE.MeshStandardMaterial;
  lampBulbMat: THREE.MeshStandardMaterial;
  lampGlowMat: THREE.MeshBasicMaterial;
  wifiBeaconMat?: THREE.MeshBasicMaterial;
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

export function createWorkstationGroup(cfg: AgentOfficeConfig): WorkstationRig {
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

  // Desk Lamp (warm glow increases at night)
  const lampBase = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.03, 12), darkMetalMat);
  lampBase.position.set(-0.82, 0.8, -0.28);
  const lampPost = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.34, 8), darkMetalMat);
  lampPost.position.set(-0.82, 0.97, -0.28);
  lampPost.rotation.z = -0.18;
  const lampShade = new THREE.Mesh(
    new THREE.ConeGeometry(0.11, 0.12, 14),
    new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.4, metalness: 0.5 })
  );
  lampShade.position.set(-0.74, 1.12, -0.26);
  lampShade.rotation.z = -0.3;
  const lampBulbMat = new THREE.MeshStandardMaterial({
    color: '#fef3c7',
    emissive: new THREE.Color('#f59e0b'),
    emissiveIntensity: 0.4,
    roughness: 0.2,
  });
  const lampBulb = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 10), lampBulbMat);
  lampBulb.position.set(-0.73, 1.08, -0.26);
  const lampGlowMat = new THREE.MeshBasicMaterial({
    color: 0xfbbf24,
    transparent: true,
    opacity: 0.08,
  });
  const lampGlowDisc = new THREE.Mesh(new THREE.CircleGeometry(0.32, 20), lampGlowMat);
  lampGlowDisc.rotation.x = -Math.PI / 2;
  lampGlowDisc.position.set(-0.68, 0.789, -0.14);
  group.add(lampBase, lampPost, lampShade, lampBulb, lampGlowDisc);

  // Under-desk wastebasket bin
  const trashBin = new THREE.Mesh(
    new THREE.CylinderGeometry(0.14, 0.11, 0.3, 12),
    new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.65 })
  );
  trashBin.position.set(-0.86, 0.15, 0.25);
  group.add(trashBin);

  let wifiBeaconMat: THREE.MeshBasicMaterial | undefined;

  // Station-specific desk props
  if (cfg.propType === 'dual_monitor') {
    const sideFrame = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.42, 0.05), darkMetalMat);
    sideFrame.position.set(0.62, 1.08, -0.18);
    sideFrame.rotation.y = -0.34;
    group.add(sideFrame);
    const sideScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.36), screenMat);
    sideScreen.position.set(0.61, 1.08, -0.15);
    sideScreen.rotation.y = -0.34;
    // Barcode scanner & miniature blade stack
    const scanner = new THREE.Mesh(
      new THREE.BoxGeometry(0.12, 0.14, 0.08),
      new THREE.MeshStandardMaterial({ color: '#0ea5e9', roughness: 0.4 })
    );
    scanner.position.set(0.74, 0.85, 0.26);
    scanner.rotation.y = -0.4;
    group.add(sideScreen, scanner);
  } else if (cfg.propType === 'qa_bench') {
    const clipboard = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.03, 0.4),
      new THREE.MeshStandardMaterial({ color: '#f59e0b', roughness: 0.5 })
    );
    clipboard.position.set(0.58, 0.8, 0.15);
    clipboard.rotation.y = 0.15;
    const binder = new THREE.Mesh(
      new THREE.BoxGeometry(0.28, 0.1, 0.24),
      new THREE.MeshStandardMaterial({ color: '#ea580c', roughness: 0.6 })
    );
    binder.position.set(0.66, 0.84, -0.22);
    group.add(clipboard, binder);
  } else if (cfg.propType === 'headset') {
    const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.08, 0.3, 12), darkMetalMat);
    stand.position.set(0.65, 0.93, -0.1);
    const headsetMat = new THREE.MeshStandardMaterial({ color: '#10b981', roughness: 0.35 });
    const arc = new THREE.Mesh(
      new THREE.TorusGeometry(0.09, 0.02, 8, 16, Math.PI),
      headsetMat
    );
    arc.position.set(0.65, 1.07, -0.1);
    const earCupL = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.035, 12), headsetMat);
    earCupL.rotation.z = Math.PI / 2;
    earCupL.position.set(0.56, 1.03, -0.1);
    const earCupR = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.035, 12), headsetMat);
    earCupR.rotation.z = Math.PI / 2;
    earCupR.position.set(0.74, 1.03, -0.1);
    // Desk VoIP Phone + sticky note pad
    const phoneBase = new THREE.Mesh(
      new THREE.BoxGeometry(0.22, 0.06, 0.18),
      new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.45 })
    );
    phoneBase.position.set(0.56, 0.81, 0.22);
    const stickyNote = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.02, 0.14),
      new THREE.MeshStandardMaterial({ color: '#fde047', roughness: 0.8 })
    );
    stickyNote.position.set(-0.56, 0.795, 0.26);
    group.add(stand, arc, earCupL, earCupR, phoneBase, stickyNote);
  } else if (cfg.propType === 'parts_tray') {
    const bin = new THREE.Mesh(
      new THREE.BoxGeometry(0.4, 0.15, 0.3),
      new THREE.MeshStandardMaterial({ color: '#d97706', roughness: 0.55 })
    );
    bin.position.set(0.64, 0.86, -0.06);
    // Metallic Wrench with open C-jaw & screwdriver on tabletop
    const wrenchMat = new THREE.MeshStandardMaterial({ color: '#cbd5e1', metalness: 0.85, roughness: 0.25 });
    const wrenchShaft = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.025, 0.048), wrenchMat);
    wrenchShaft.position.set(0.58, 0.8, 0.24);
    wrenchShaft.rotation.y = 0.45;
    const wrenchHead = new THREE.Mesh(
      new THREE.TorusGeometry(0.048, 0.016, 6, 12, Math.PI * 1.45),
      wrenchMat
    );
    wrenchHead.rotation.x = Math.PI / 2;
    wrenchHead.position.set(0.46, 0.8, 0.3);
    const driverHandle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.022, 0.022, 0.14, 10),
      new THREE.MeshStandardMaterial({ color: '#ef4444', roughness: 0.5 })
    );
    driverHandle.rotation.z = Math.PI / 2;
    driverHandle.rotation.y = -0.3;
    driverHandle.position.set(0.76, 0.805, 0.24);
    // Spare PCB RAM board
    const pcb = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 0.018, 0.08),
      new THREE.MeshStandardMaterial({ color: '#16a34a', roughness: 0.45 })
    );
    pcb.position.set(0.68, 0.94, -0.06);
    group.add(bin, wrenchShaft, wrenchHead, driverHandle, pcb);
  } else if (cfg.propType === 'wifi_ap') {
    const router = new THREE.Mesh(
      new THREE.BoxGeometry(0.36, 0.07, 0.24),
      new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.4 })
    );
    router.position.set(0.62, 0.815, -0.1);
    const antMat = new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.4 });
    const ant1 = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.26, 8), antMat);
    ant1.position.set(0.49, 0.96, -0.18);
    ant1.rotation.z = 0.18;
    const ant2 = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.26, 8), antMat);
    ant2.position.set(0.75, 0.96, -0.18);
    ant2.rotation.z = -0.18;
    const towerMast = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.032, 0.42, 8), antMat);
    towerMast.position.set(0.62, 1.03, -0.2);
    wifiBeaconMat = new THREE.MeshBasicMaterial({ color: 0x22d3ee });
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.038, 10, 10), wifiBeaconMat);
    beacon.position.set(0.62, 1.25, -0.2);
    group.add(router, ant1, ant2, towerMast, beacon);
  } else if (cfg.propType === 'comms_desk') {
    const radioBase = new THREE.Mesh(
      new THREE.BoxGeometry(0.28, 0.14, 0.22),
      new THREE.MeshStandardMaterial({ color: '#4c1d95', roughness: 0.45 })
    );
    radioBase.position.set(0.62, 0.85, -0.12);
    const txLed = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, 0.025, 0.02),
      new THREE.MeshBasicMaterial({ color: 0xa78bfa })
    );
    txLed.position.set(0.62, 0.88, -0.005);
    const micArm = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.3, 8), darkMetalMat);
    micArm.position.set(0.62, 1.02, -0.06);
    micArm.rotation.x = 0.32;
    const handset = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, 0.18, 0.06),
      new THREE.MeshStandardMaterial({ color: '#1e1b4b', roughness: 0.4 })
    );
    handset.position.set(0.64, 0.87, 0.2);
    group.add(radioBase, txLed, micArm, handset);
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
  return {
    stationId: cfg.stationId,
    accentHex: cfg.accentHex,
    group,
    screenMat,
    lampBulbMat,
    lampGlowMat,
    wifiBeaconMat,
  };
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
  root.userData = { draggableId: 'prop-synccore', interactiveProp: 'synccore' };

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
  group.userData = { draggableId: 'prop-conference', interactiveProp: 'standup' };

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
  group.userData = { draggableId: 'prop-coffee-bar', interactiveProp: 'coffee' };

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

  // Stacked white mugs + glass carafe + espresso portafilter
  const cupMat = new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.25 });
  const cup1 = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.045, 0.09, 12), cupMat);
  cup1.position.set(0.28, 0.945, 0.08);
  const cup2 = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.045, 0.09, 12), cupMat);
  cup2.position.set(0.42, 0.945, -0.05);
  const carafe = new THREE.Mesh(
    new THREE.CylinderGeometry(0.08, 0.09, 0.16, 12),
    new THREE.MeshPhysicalMaterial({ color: '#78350f', transparent: true, opacity: 0.75, roughness: 0.15 })
  );
  carafe.position.set(0.28, 0.98, -0.14);
  const portafilter = new THREE.Mesh(
    new THREE.CylinderGeometry(0.018, 0.018, 0.18, 8),
    new THREE.MeshStandardMaterial({ color: '#cbd5e1', metalness: 0.85, roughness: 0.25 })
  );
  portafilter.rotation.x = Math.PI / 2;
  portafilter.position.set(-0.2, 1.04, 0.18);

  group.add(cabinet, counterTop, machine, accentStripe, cup1, cup2, carafe, portafilter);
  group.add(createDraggableSelectionRing(0.95));
  enableShadows(group, true, true);
  return group;
}

export function createWaterCoolerGroup(): THREE.Group {
  const group = new THREE.Group();
  group.userData = { draggableId: 'prop-water-cooler', interactiveProp: 'water' };

  const body = new THREE.Mesh(
    new THREE.BoxGeometry(0.46, 0.95, 0.46),
    new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.4 })
  );
  body.position.y = 0.475;
  const tapPanel = new THREE.Mesh(
    new THREE.BoxGeometry(0.32, 0.22, 0.06),
    new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.45 })
  );
  tapPanel.position.set(0, 0.76, 0.22);

  const coldTap = new THREE.Mesh(
    new THREE.BoxGeometry(0.05, 0.05, 0.04),
    new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
  );
  coldTap.position.set(-0.07, 0.77, 0.26);
  const hotTap = new THREE.Mesh(
    new THREE.BoxGeometry(0.05, 0.05, 0.04),
    new THREE.MeshBasicMaterial({ color: 0xef4444 })
  );
  hotTap.position.set(0.07, 0.77, 0.26);
  const cupSleeve = new THREE.Mesh(
    new THREE.CylinderGeometry(0.045, 0.045, 0.34, 10),
    new THREE.MeshStandardMaterial({ color: '#94a3b8', roughness: 0.35 })
  );
  cupSleeve.position.set(0.26, 0.74, 0);

  const jug = new THREE.Mesh(
    new THREE.CylinderGeometry(0.18, 0.18, 0.48, 16),
    new THREE.MeshPhysicalMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.58,
      roughness: 0.12,
    })
  );
  jug.position.y = 1.19;
  const cap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.07, 0.07, 0.06, 12),
    new THREE.MeshStandardMaterial({ color: '#0284c7', roughness: 0.4 })
  );
  cap.position.y = 1.44;

  group.add(body, tapPanel, coldTap, hotTap, cupSleeve, jug, cap);
  group.add(createDraggableSelectionRing(0.62));
  enableShadows(group, true, true);
  return group;
}

export function createHardwareCratesGroup(): THREE.Group {
  const group = new THREE.Group();
  group.userData = { draggableId: 'prop-parts-crates', stationId: 'parts-disposal' };

  const crateMat = new THREE.MeshStandardMaterial({ color: '#b48a5a', roughness: 0.75 });
  const esdMat = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.5, metalness: 0.4 });
  const labelMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b });
  const tapeMat = new THREE.MeshStandardMaterial({ color: '#d97706', roughness: 0.65 });

  // Bottom cardboard & ESD crate stack
  const boxA = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.44, 0.54), crateMat);
  boxA.position.set(-0.22, 0.22, 0.08);
  const boxB = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.36, 0.46), esdMat);
  boxB.position.set(-0.2, 0.62, 0.06);
  boxB.rotation.y = 0.12;
  const tapeStrip = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.02, 0.08), tapeMat);
  tapeStrip.position.set(-0.2, 0.805, 0.06);
  tapeStrip.rotation.y = 0.12;
  const chassisC = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.56, 0.46), esdMat);
  chassisC.position.set(0.36, 0.28, -0.08);
  const chassisLed = new THREE.Mesh(
    new THREE.BoxGeometry(0.14, 0.03, 0.02),
    new THREE.MeshBasicMaterial({ color: 0x10b981 })
  );
  chassisLed.position.set(0.36, 0.44, 0.155);
  const tagSticker = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.08, 0.02), labelMat);
  tagSticker.position.set(-0.22, 0.24, 0.36);

  group.add(boxA, boxB, tapeStrip, chassisC, chassisLed, tagSticker);
  group.add(createDraggableSelectionRing(0.95));
  enableShadows(group, true, true);
  return group;
}

export function createPlantGroup(id: string): THREE.Group {
  const group = new THREE.Group();
  group.userData = { draggableId: id };

  const isTallPalm = id.endsWith('-mid') || id.endsWith('-se');
  const pot = new THREE.Mesh(
    new THREE.CylinderGeometry(isTallPalm ? 0.28 : 0.32, 0.23, 0.46, 14),
    new THREE.MeshStandardMaterial({ color: isTallPalm ? '#334155' : '#b45309', roughness: 0.7 })
  );
  pot.position.y = 0.23;
  const soil = new THREE.Mesh(
    new THREE.CylinderGeometry(isTallPalm ? 0.25 : 0.29, 0.25, 0.06, 14),
    new THREE.MeshStandardMaterial({ color: '#3f2e21', roughness: 0.9 })
  );
  soil.position.y = 0.44;
  group.add(pot, soil);

  const leafMatA = new THREE.MeshStandardMaterial({ color: '#15803d', roughness: 0.68 });
  const leafMatB = new THREE.MeshStandardMaterial({ color: '#16a34a', roughness: 0.65 });
  const stem = new THREE.Mesh(
    new THREE.CylinderGeometry(0.04, 0.05, isTallPalm ? 0.85 : 0.55, 8),
    new THREE.MeshStandardMaterial({ color: '#166534', roughness: 0.75 })
  );
  stem.position.y = isTallPalm ? 0.82 : 0.68;
  group.add(stem);

  if (isTallPalm) {
    for (let f = 0; f < 5; f += 1) {
      const ang = (f / 5) * Math.PI * 2;
      const frond = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.04, 0.58), leafMatB);
      frond.position.set(Math.sin(ang) * 0.26, 1.24, Math.cos(ang) * 0.26);
      frond.rotation.y = ang;
      frond.rotation.x = 0.28;
      group.add(frond);
    }
  } else {
    const crown = new THREE.Mesh(new THREE.DodecahedronGeometry(0.34, 0), leafMatA);
    crown.position.set(0, 1.04, 0);
    const leafL = new THREE.Mesh(new THREE.DodecahedronGeometry(0.24, 0), leafMatB);
    leafL.position.set(-0.22, 0.88, 0.12);
    const leafR = new THREE.Mesh(new THREE.DodecahedronGeometry(0.22, 0), leafMatB);
    leafR.position.set(0.22, 0.9, -0.1);
    group.add(crown, leafL, leafR);
  }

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
