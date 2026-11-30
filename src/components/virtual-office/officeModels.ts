import * as THREE from 'three';
import type { AgentAnimationState, AgentId, OfficeRoomDefinition } from '../../types/presspilot';
import type { OfficeMaterialLibrary } from './officeMaterials';

export interface LimbPivotHandle {
  hip: THREE.Bone;
  knee: THREE.Bone;
}

export interface ArmPivotHandle {
  shoulder: THREE.Bone;
  elbow: THREE.Bone;
}

export interface AgentRigHandle {
  agentId: AgentId;
  root: THREE.Group;
  bodyGroup: THREE.Bone;
  spineBone: THREE.Bone;
  headGroup: THREE.Bone;
  leftArm: ArmPivotHandle;
  rightArm: ArmPivotHandle;
  leftLeg: LimbPivotHandle;
  rightLeg: LimbPivotHandle;
  statusRingMat: THREE.MeshStandardMaterial;
  screenMesh: THREE.Mesh | null;
  homePos: THREE.Vector3;
  homeRotY: number;
  currentState: AgentAnimationState;
  hitProxy: THREE.Mesh;
}

const SKIN_TONES = [0xe8be9e, 0xd8a484, 0xc68e6b, 0xedd0b8, 0xd19b78];
const HAIR_COLORS = [0x1c1917, 0x292524, 0x3b2a20, 0x1e293b];
const TROUSER_COLORS = [0x1e293b, 0x334155, 0x44403c, 0x273549, 0x3b4252];

/**
 * Composite 12-part ergonomic workstation (beveled oak desk, steel frame,
 * department-colored swivel chair, ultrawide monitor, keyboard, mouse, colored lamp,
 * colorful coffee mug, editorial notebook, and terracotta potted plant).
 * Pivoted strictly at bottom-center (y = 0) flush with the floor.
 */
export function buildWorkstation(
  mats: OfficeMaterialLibrary,
  isExecutive: boolean,
  accentHex: string,
  potVariant: number,
  castShadow: boolean
): {
  group: THREE.Group;
  screenMesh: THREE.Mesh;
  lampBulbMat: THREE.MeshStandardMaterial;
  lampLocalPos: [number, number, number];
} {
  const group = new THREE.Group();
  const accentFabric = mats.getAccentFabricMat(accentHex);

  // Soft radial contact shadow under desk
  const shadowPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(2.6, 1.8),
    new THREE.MeshBasicMaterial({
      map: mats.contactShadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.36,
    })
  );
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.y = 0.025;
  group.add(shadowPlane);

  const deskW = isExecutive ? 2.1 : 1.7;
  const deskD = isExecutive ? 0.95 : 0.82;
  const deskH = 0.74;

  // 1. Chamfered wooden desk surface
  const topMesh = new THREE.Mesh(
    new THREE.BoxGeometry(deskW, 0.055, deskD),
    isExecutive ? mats.walnutMat : mats.woodDeskMat
  );
  topMesh.position.set(0, deskH, 0);
  topMesh.castShadow = castShadow;
  topMesh.receiveShadow = true;
  group.add(topMesh);

  // 2. Matte steel leg pairs + modesty crossbar
  const legGeo = new THREE.BoxGeometry(0.05, deskH - 0.03, 0.05);
  const legOffsets = [
    [-deskW / 2 + 0.1, -deskD / 2 + 0.09],
    [deskW / 2 - 0.1, -deskD / 2 + 0.09],
    [-deskW / 2 + 0.1, deskD / 2 - 0.09],
    [deskW / 2 - 0.1, deskD / 2 - 0.09],
  ];
  for (const [lx, lz] of legOffsets) {
    const leg = new THREE.Mesh(legGeo, mats.matteBlackMetalMat);
    leg.position.set(lx, (deskH - 0.03) / 2, lz);
    leg.castShadow = castShadow;
    group.add(leg);
  }
  const crossbar = new THREE.Mesh(
    new THREE.BoxGeometry(deskW - 0.22, 0.04, 0.04),
    mats.matteBlackMetalMat
  );
  crossbar.position.set(0, 0.24, -deskD / 2 + 0.12);
  group.add(crossbar);

  // 3. Monitor Stand + Ultrawide Display
  const standBase = new THREE.Mesh(
    new THREE.BoxGeometry(0.28, 0.02, 0.18),
    mats.brushedAluminumMat
  );
  standBase.position.set(0, deskH + 0.038, -0.18);
  group.add(standBase);

  const standNeck = new THREE.Mesh(
    new THREE.BoxGeometry(0.05, 0.24, 0.04),
    mats.brushedAluminumMat
  );
  standNeck.position.set(0, deskH + 0.16, -0.22);
  group.add(standNeck);

  const monitorBezel = new THREE.Mesh(
    new THREE.BoxGeometry(0.76, 0.42, 0.03),
    mats.matteBlackMetalMat
  );
  monitorBezel.position.set(0, deskH + 0.34, -0.2);
  monitorBezel.castShadow = castShadow;
  group.add(monitorBezel);

  const screenMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(0.71, 0.37),
    mats.screenIdleMat
  );
  screenMesh.position.set(0, deskH + 0.34, -0.183);
  group.add(screenMesh);

  // 4. Keyboard & Mouse accents
  const keyboard = new THREE.Mesh(
    new THREE.BoxGeometry(0.4, 0.016, 0.14),
    mats.matteBlackMetalMat
  );
  keyboard.position.set(-0.04, deskH + 0.036, 0.12);
  group.add(keyboard);

  const mouse = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.025, 0.04, 4, 8),
    mats.brushedAluminumMat
  );
  mouse.rotation.x = Math.PI / 2;
  mouse.position.set(0.26, deskH + 0.036, 0.13);
  group.add(mouse);

  // 5. Colored Architect Desk Lamp + Brass Stem + Warm Bulb (Right corner)
  const lampBase = new THREE.Mesh(
    new THREE.CylinderGeometry(0.07, 0.08, 0.02, 16),
    mats.brassMat
  );
  lampBase.position.set(deskW / 2 - 0.2, deskH + 0.038, -0.18);
  group.add(lampBase);

  const lampStem = new THREE.Mesh(
    new THREE.CylinderGeometry(0.012, 0.014, 0.34, 8),
    mats.brassMat
  );
  lampStem.position.set(deskW / 2 - 0.2, deskH + 0.21, -0.18);
  lampStem.rotation.z = 0.16;
  group.add(lampStem);

  const lampShade = new THREE.Mesh(
    new THREE.ConeGeometry(0.085, 0.12, 14),
    accentFabric
  );
  lampShade.position.set(deskW / 2 - 0.26, deskH + 0.37, -0.14);
  lampShade.rotation.z = 0.5;
  group.add(lampShade);

  const lampBulbMat = new THREE.MeshStandardMaterial({
    color: 0xfff5dc,
    emissive: 0xffb347,
    emissiveIntensity: 0.08,
    roughness: 0.2,
    metalness: 0.0,
  });
  const lampBulb = new THREE.Mesh(new THREE.SphereGeometry(0.036, 10, 8), lampBulbMat);
  const lampLocalPos: [number, number, number] = [deskW / 2 - 0.28, deskH + 0.32, -0.13];
  lampBulb.position.set(lampLocalPos[0], lampLocalPos[1], lampLocalPos[2]);
  group.add(lampBulb);

  // 6. Colorful Mug & Editorial Notebook on Desk
  const mug = new THREE.Mesh(
    new THREE.CylinderGeometry(0.038, 0.035, 0.085, 12),
    mats.potMats[(potVariant + 1) % mats.potMats.length]
  );
  mug.position.set(deskW / 2 - 0.24, deskH + 0.07, 0.16);
  group.add(mug);

  const notebook = new THREE.Mesh(
    new THREE.BoxGeometry(0.22, 0.026, 0.16),
    accentFabric
  );
  notebook.position.set(-deskW / 2 + 0.36, deskH + 0.041, 0.15);
  notebook.rotation.y = 0.14;
  group.add(notebook);

  // 7. Colorful Ceramic Potted Plant (Left corner)
  const pot = new THREE.Mesh(
    new THREE.CylinderGeometry(0.072, 0.052, 0.12, 14),
    mats.potMats[potVariant % mats.potMats.length]
  );
  pot.position.set(-deskW / 2 + 0.2, deskH + 0.088, -0.16);
  group.add(pot);

  for (let i = 0; i < 4; i++) {
    const leaf = new THREE.Mesh(
      new THREE.ConeGeometry(0.045, 0.14, 6),
      i % 2 === 0 ? mats.plantLeafMat : mats.plantLeafBrightMat
    );
    const angle = (i / 4) * Math.PI * 2;
    leaf.position.set(
      -deskW / 2 + 0.2 + Math.cos(angle) * 0.03,
      deskH + 0.18,
      -0.16 + Math.sin(angle) * 0.03
    );
    leaf.rotation.z = Math.cos(angle) * 0.35;
    leaf.rotation.x = Math.sin(angle) * 0.35;
    group.add(leaf);
  }

  // 8. Department-Colored Ergonomic Office Chair behind desk (facing -Z toward monitor)
  const chair = new THREE.Group();
  chair.position.set(0, 0, 0.68);
  const chairPedestal = new THREE.Mesh(
    new THREE.CylinderGeometry(0.035, 0.04, 0.42, 12),
    mats.brushedAluminumMat
  );
  chairPedestal.position.y = 0.23;
  chair.add(chairPedestal);

  for (let s = 0; s < 5; s++) {
    const spoke = new THREE.Mesh(
      new THREE.BoxGeometry(0.035, 0.03, 0.3),
      mats.matteBlackMetalMat
    );
    const a = (s / 5) * Math.PI * 2;
    spoke.position.set(Math.sin(a) * 0.14, 0.035, Math.cos(a) * 0.14);
    spoke.rotation.y = a;
    chair.add(spoke);
  }

  const seat = new THREE.Mesh(
    new THREE.BoxGeometry(0.5, 0.07, 0.48),
    accentFabric
  );
  seat.position.set(0, 0.46, 0);
  seat.castShadow = castShadow;
  chair.add(seat);

  const backrest = new THREE.Mesh(
    new THREE.BoxGeometry(0.46, 0.56, 0.065),
    accentFabric
  );
  backrest.position.set(0, 0.78, 0.22);
  backrest.rotation.x = -0.08;
  backrest.castShadow = castShadow;
  chair.add(backrest);

  group.add(chair);

  return { group, screenMesh, lampBulbMat, lampLocalPos };
}

/**
 * Articulated Humanoid Virtual Employee Rig built on named THREE.Bone joints
 * so THREE.AnimationMixer drives smooth skeletal work & walk animation clips.
 */
export function buildAgentCharacter(
  agentId: AgentId,
  accentHex: string,
  index: number,
  mats: OfficeMaterialLibrary,
  castShadow: boolean
): AgentRigHandle {
  const root = new THREE.Group();
  root.userData.agentId = agentId;

  const skinMat = new THREE.MeshStandardMaterial({
    color: SKIN_TONES[index % SKIN_TONES.length],
    roughness: 0.65,
    metalness: 0.02,
  });
  const hairMat = new THREE.MeshStandardMaterial({
    color: HAIR_COLORS[index % HAIR_COLORS.length],
    roughness: 0.82,
    metalness: 0.04,
  });
  const blazerMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(accentHex),
    roughness: 0.74,
    metalness: 0.06,
  });
  const shirtMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.85,
    metalness: 0.0,
  });
  const badgeMat = new THREE.MeshStandardMaterial({
    color: 0xfbbf24,
    roughness: 0.35,
    metalness: 0.3,
  });
  const trouserMat = new THREE.MeshStandardMaterial({
    color: TROUSER_COLORS[index % TROUSER_COLORS.length],
    roughness: 0.86,
    metalness: 0.02,
  });
  const shoeMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.35,
    metalness: 0.18,
  });

  // Ground contact shadow + subtle status indicator ring flush on floor
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(0.85, 0.85),
    new THREE.MeshBasicMaterial({
      map: mats.contactShadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.42,
    })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.026;
  root.add(shadow);

  const statusRingMat = new THREE.MeshStandardMaterial({
    color: 0x64748b,
    emissive: 0x334155,
    emissiveIntensity: 0.25,
    roughness: 0.3,
    metalness: 0.6,
  });
  const statusRing = new THREE.Mesh(
    new THREE.RingGeometry(0.42, 0.48, 32),
    statusRingMat
  );
  statusRing.rotation.x = -Math.PI / 2;
  statusRing.position.y = 0.03;
  root.add(statusRing);

  // Root skeletal Hips bone (y = 0.48 seated, 0.74 standing)
  const bodyGroup = new THREE.Bone();
  bodyGroup.name = 'Hips';
  bodyGroup.position.set(0, 0.48, 0);
  root.add(bodyGroup);

  const hips = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.14, 0.22), trouserMat);
  hips.position.y = 0.06;
  hips.castShadow = castShadow;
  bodyGroup.add(hips);

  const spineBone = new THREE.Bone();
  spineBone.name = 'Spine';
  spineBone.position.set(0, 0.14, 0);
  bodyGroup.add(spineBone);

  // Tapered Torso (Blazer) + Collar Shirt + Crisp Lanyard Badge
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.15, 0.46, 12), blazerMat);
  torso.scale.set(1.08, 1, 0.68);
  torso.position.y = 0.21;
  torso.castShadow = castShadow;
  spineBone.add(torso);

  const shirtFront = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.32, 0.04), shirtMat);
  shirtFront.position.set(0, 0.24, -0.105);
  spineBone.add(shirtFront);

  const badge = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.065, 0.015), badgeMat);
  badge.position.set(0.08, 0.28, -0.12);
  spineBone.add(badge);

  // Head bone + Neck + Sculpted Head + Hair + Eyeglass accent
  const headGroup = new THREE.Bone();
  headGroup.name = 'Head';
  headGroup.position.set(0, 0.46, 0);
  spineBone.add(headGroup);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 0.09, 10), skinMat);
  neck.position.y = 0.03;
  headGroup.add(neck);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.125, 16, 14), skinMat);
  head.scale.set(0.92, 1.05, 0.96);
  head.position.y = 0.17;
  head.castShadow = castShadow;
  headGroup.add(head);

  const hairCap = new THREE.Mesh(
    new THREE.SphereGeometry(0.132, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.56),
    hairMat
  );
  hairCap.scale.set(0.94, 1.05, 0.98);
  hairCap.position.set(0, 0.185, 0.012);
  headGroup.add(hairCap);

  if (index % 2 === 0) {
    const glasses = new THREE.Mesh(
      new THREE.BoxGeometry(0.16, 0.028, 0.025),
      mats.matteBlackMetalMat
    );
    glasses.position.set(0, 0.175, -0.115);
    headGroup.add(glasses);
  }

  // Articulated Arm Bones
  const makeArm = (side: -1 | 1): ArmPivotHandle => {
    const prefix = side === -1 ? 'Left' : 'Right';
    const shoulder = new THREE.Bone();
    shoulder.name = `${prefix}Shoulder`;
    shoulder.position.set(side * 0.22, 0.39, 0);

    const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.048, 0.2, 4, 8), blazerMat);
    upper.position.set(0, -0.12, 0);
    upper.castShadow = castShadow;
    shoulder.add(upper);

    const elbow = new THREE.Bone();
    elbow.name = `${prefix}Elbow`;
    elbow.position.set(0, -0.24, 0);
    shoulder.add(elbow);

    const forearm = new THREE.Mesh(new THREE.CapsuleGeometry(0.04, 0.19, 4, 8), blazerMat);
    forearm.position.set(0, -0.11, 0);
    forearm.castShadow = castShadow;
    elbow.add(forearm);

    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.038, 10, 8), skinMat);
    hand.position.set(0, -0.23, 0);
    elbow.add(hand);

    return { shoulder, elbow };
  };

  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);
  spineBone.add(leftArm.shoulder, rightArm.shoulder);

  // Articulated Leg Bones
  const makeLeg = (side: -1 | 1): LimbPivotHandle => {
    const prefix = side === -1 ? 'Left' : 'Right';
    const hip = new THREE.Bone();
    hip.name = `${prefix}Hip`;
    hip.position.set(side * 0.095, 0.02, 0);

    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.24, 4, 8), trouserMat);
    thigh.position.set(0, -0.17, 0);
    thigh.castShadow = castShadow;
    hip.add(thigh);

    const knee = new THREE.Bone();
    knee.name = `${prefix}Knee`;
    knee.position.set(0, -0.34, 0);
    hip.add(knee);

    const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.052, 0.25, 4, 8), trouserMat);
    shin.position.set(0, -0.17, 0);
    shin.castShadow = castShadow;
    knee.add(shin);

    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.06, 0.18), shoeMat);
    shoe.position.set(0, -0.37, -0.04);
    shoe.castShadow = castShadow;
    knee.add(shoe);

    return { hip, knee };
  };

  const leftLeg = makeLeg(-1);
  const rightLeg = makeLeg(1);
  bodyGroup.add(leftLeg.hip, rightLeg.hip);

  // Default seated posture
  leftLeg.hip.rotation.x = Math.PI / 2;
  leftLeg.knee.rotation.x = -Math.PI / 2;
  rightLeg.hip.rotation.x = Math.PI / 2;
  rightLeg.knee.rotation.x = -Math.PI / 2;
  leftArm.elbow.rotation.x = Math.PI * 0.44;
  rightArm.elbow.rotation.x = Math.PI * 0.44;

  // Invisible simplified collision box on layer 1 for crisp zero-drop raycasting
  const hitProxy = new THREE.Mesh(
    new THREE.BoxGeometry(0.95, 1.65, 0.95),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  hitProxy.position.set(0, 0.82, 0);
  hitProxy.layers.set(1);
  hitProxy.userData.agentId = agentId;
  root.add(hitProxy);

  return {
    agentId,
    root,
    bodyGroup,
    spineBone,
    headGroup,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    statusRingMat,
    screenMesh: null,
    homePos: new THREE.Vector3(),
    homeRotY: 0,
    currentState: 'idle',
    hitProxy,
  };
}

/**
 * Build the vibrant editorial-tech office floorplan with all 10 rooms,
 * colorful zone carpets, architectural glass partitions, Kanban wall display,
 * acoustic wall panels, art posters, conference chairs, lobby lounge, and greenery.
 */
export function buildOfficeArchitecture(
  rooms: OfficeRoomDefinition[],
  mats: OfficeMaterialLibrary,
  castShadow: boolean
): THREE.Group {
  const office = new THREE.Group();

  const floor = new THREE.Mesh(new THREE.PlaneGeometry(52, 36), mats.floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(2, 0, 1);
  floor.receiveShadow = true;
  office.add(floor);

  const backWall = new THREE.Mesh(new THREE.BoxGeometry(44, 3.3, 0.28), mats.wallMat);
  backWall.position.set(1, 1.65, -13.2);
  backWall.receiveShadow = true;
  office.add(backWall);

  const leftWall = new THREE.Mesh(new THREE.BoxGeometry(0.28, 3.3, 27), mats.wallMat);
  leftWall.position.set(-14.8, 1.65, 0.2);
  leftWall.receiveShadow = true;
  office.add(leftWall);

  // Back Wall Editorial Kanban Board Display (centered above Research Dept)
  const boardFrame = new THREE.Mesh(new THREE.BoxGeometry(4.6, 2.05, 0.08), mats.walnutMat);
  boardFrame.position.set(0, 1.85, -13.02);
  office.add(boardFrame);
  const boardScreen = new THREE.Mesh(new THREE.PlaneGeometry(4.35, 1.82), mats.wallBoardMat);
  boardScreen.position.set(0, 1.85, -12.97);
  office.add(boardScreen);

  // Back Wall Vertical Acoustic Felt & Wood Slat Panels (left & right flanks)
  const panelColors = [
    mats.terracottaFabricMat,
    mats.tealFabricMat,
    mats.cobaltFabricMat,
    mats.amberFabricMat,
    mats.violetFabricMat,
  ];
  for (let p = 0; p < 5; p++) {
    const lx = -12.8 + p * 1.45;
    const panelLeft = new THREE.Mesh(
      new THREE.BoxGeometry(1.15, 2.1, 0.07),
      panelColors[p % panelColors.length]
    );
    panelLeft.position.set(lx, 1.8, -13.02);
    office.add(panelLeft);

    const rx = 6.6 + p * 1.45;
    const panelRight = new THREE.Mesh(
      new THREE.BoxGeometry(1.15, 2.1, 0.07),
      panelColors[(p + 2) % panelColors.length]
    );
    panelRight.position.set(rx, 1.8, -13.02);
    office.add(panelRight);
  }

  // Left Wall Framed Editorial Art Posters
  const posterZPositions = [-9.0, 0.5, 9.5];
  posterZPositions.forEach((pz, idx) => {
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.75, 1.35), mats.walnutMat);
    frame.position.set(-14.62, 1.85, pz);
    office.add(frame);

    const art = new THREE.Mesh(
      new THREE.PlaneGeometry(1.18, 1.56),
      mats.artPosterMats[idx % mats.artPosterMats.length]
    );
    art.rotation.y = Math.PI / 2;
    art.position.set(-14.57, 1.85, pz);
    office.add(art);
  });

  // 10 Rooms: Color-tinted carpets, bold accent border trims, and glass partitions
  for (const room of rooms) {
    const [cx, , cz] = room.center;
    const [w, d] = room.size;

    const rug = new THREE.Mesh(
      new THREE.PlaneGeometry(w - 0.6, d - 0.6),
      mats.getRoomCarpetMat(room.accentHex)
    );
    rug.rotation.x = -Math.PI / 2;
    rug.position.set(cx, 0.02, cz);
    rug.receiveShadow = true;
    office.add(rug);

    const trimMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(room.accentHex),
      roughness: 0.42,
      metalness: 0.2,
    });
    const frontTrim = new THREE.Mesh(new THREE.BoxGeometry(w - 0.6, 0.026, 0.14), trimMat);
    frontTrim.position.set(cx, 0.026, cz + d / 2 - 0.37);
    office.add(frontTrim);

    const backTrim = new THREE.Mesh(new THREE.BoxGeometry(w - 0.6, 0.026, 0.1), trimMat);
    backTrim.position.set(cx, 0.026, cz - d / 2 + 0.35);
    office.add(backTrim);

    if (room.id !== 'lobby') {
      const glassPane = new THREE.Mesh(
        new THREE.BoxGeometry(0.06, 2.2, d - 1.2),
        mats.glassMat
      );
      glassPane.position.set(cx - w / 2, 1.12, cz);
      glassPane.renderOrder = 2;
      office.add(glassPane);

      const railTop = new THREE.Mesh(
        new THREE.BoxGeometry(0.09, 0.06, d - 1.2),
        mats.mullionMat
      );
      railTop.position.set(cx - w / 2, 2.24, cz);
      office.add(railTop);
    }
  }

  // Meeting Room: Walnut Conference Table + 6 Colorful Chairs + Centerpiece Plant
  const meetingCenter = rooms.find((r) => r.id === 'meeting_room')?.center || [0, 0, 0.5];
  const confTable = new THREE.Group();
  confTable.position.set(meetingCenter[0], 0, meetingCenter[2]);
  const confTop = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.08, 1.6), mats.walnutMat);
  confTop.position.y = 0.74;
  confTop.castShadow = castShadow;
  confTop.receiveShadow = true;
  confTable.add(confTop);

  for (const xOff of [-1.2, 1.2]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.14, 0.72, 12), mats.brassMat);
    leg.position.set(xOff, 0.36, 0);
    confTable.add(leg);
  }
  const puck = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.04, 16), mats.brushedAluminumMat);
  puck.position.set(0, 0.8, 0);
  confTable.add(puck);

  // Small terracotta centerpiece planter on table
  const tablePot = new THREE.Mesh(
    new THREE.CylinderGeometry(0.11, 0.08, 0.14, 12),
    mats.potMats[0]
  );
  tablePot.position.set(0.75, 0.85, 0);
  confTable.add(tablePot);
  for (let l = 0; l < 4; l++) {
    const lf = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.16, 6), mats.plantLeafBrightMat);
    const ang = (l / 4) * Math.PI * 2;
    lf.position.set(0.75 + Math.cos(ang) * 0.04, 0.96, Math.sin(ang) * 0.04);
    lf.rotation.z = Math.cos(ang) * 0.35;
    lf.rotation.x = Math.sin(ang) * 0.35;
    confTable.add(lf);
  }

  // 6 Colorful Conference Chairs tucked cleanly around table (north & south sides)
  const confChairColors = [
    mats.tealFabricMat,
    mats.cobaltFabricMat,
    mats.amberFabricMat,
    mats.terracottaFabricMat,
    mats.violetFabricMat,
    mats.tealFabricMat,
  ];
  const confSlots: Array<{ x: number; z: number; rotY: number }> = [
    { x: -1.15, z: -1.02, rotY: Math.PI },
    { x: 0, z: -1.02, rotY: Math.PI },
    { x: 1.15, z: -1.02, rotY: Math.PI },
    { x: -1.15, z: 1.02, rotY: 0 },
    { x: 0, z: 1.02, rotY: 0 },
    { x: 1.15, z: 1.02, rotY: 0 },
  ];
  confSlots.forEach((slot, ci) => {
    const ch = new THREE.Group();
    ch.position.set(slot.x, 0, slot.z);
    ch.rotation.y = slot.rotY;
    const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 0.42, 10), mats.brushedAluminumMat);
    ped.position.y = 0.21;
    ch.add(ped);
    const st = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.065, 0.44), confChairColors[ci]);
    st.position.y = 0.44;
    st.castShadow = castShadow;
    ch.add(st);
    const bk = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.48, 0.06), confChairColors[ci]);
    bk.position.set(0, 0.72, 0.19);
    bk.castShadow = castShadow;
    ch.add(bk);
    confTable.add(ch);
  });
  office.add(confTable);

  // Reception Counter & Brand Feature Backdrop + Lounge Chairs in Lobby
  const lobbyCenter = rooms.find((r) => r.id === 'lobby')?.center || [0, 0, 10];
  const reception = new THREE.Group();
  reception.position.set(lobbyCenter[0], 0, lobbyCenter[2] - 0.8);
  const counterBase = new THREE.Mesh(new THREE.BoxGeometry(3.6, 1.02, 0.75), mats.navyAccentWallMat);
  counterBase.position.y = 0.51;
  counterBase.castShadow = castShadow;
  reception.add(counterBase);
  const counterBrassStrip = new THREE.Mesh(new THREE.BoxGeometry(3.62, 0.08, 0.77), mats.brassMat);
  counterBrassStrip.position.y = 0.86;
  reception.add(counterBrassStrip);
  const counterTop = new THREE.Mesh(new THREE.BoxGeometry(3.7, 0.06, 0.82), mats.walnutMat);
  counterTop.position.y = 1.05;
  reception.add(counterTop);
  office.add(reception);

  // Two Colorful Lounge Corner Sets in Lobby (left & right wings, clear of patrol points x = ±2.5)
  const loungeConfigs = [
    { x: lobbyCenter[0] - 4.7, z: lobbyCenter[2] + 1.2, rotY: 0.45, mat: mats.terracottaFabricMat },
    { x: lobbyCenter[0] + 4.7, z: lobbyCenter[2] + 1.2, rotY: -0.45, mat: mats.tealFabricMat },
  ];
  for (const lc of loungeConfigs) {
    const chair = new THREE.Group();
    chair.position.set(lc.x, 0, lc.z);
    chair.rotation.y = lc.rotY;
    const cushion = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.34, 0.82), lc.mat);
    cushion.position.y = 0.24;
    cushion.castShadow = castShadow;
    chair.add(cushion);
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.54, 0.18), lc.mat);
    back.position.set(0, 0.54, 0.32);
    back.castShadow = castShadow;
    chair.add(back);
    for (const sx of [-0.42, 0.42]) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.42, 0.76), lc.mat);
      arm.position.set(sx, 0.36, 0.02);
      chair.add(arm);
    }
    office.add(chair);
  }

  // Server & Operations Room: 4 Server Racks with colorful LED faceplates
  const serverCenter = rooms.find((r) => r.id === 'server_ops')?.center || [18, 0, -4.5];
  for (let i = 0; i < 4; i++) {
    const rack = new THREE.Mesh(new THREE.BoxGeometry(0.95, 2.2, 0.85), mats.serverRackMat);
    rack.position.set(serverCenter[0], 1.1, serverCenter[2] - 3.0 + i * 1.9);
    rack.castShadow = castShadow;
    office.add(rack);
  }

  // Vibrant Indoor Planters in Terracotta, Sage, Ochre, and Cobalt Ceramic Pots
  const planterCoords: [number, number][] = [
    [-13.5, -12.0],
    [13.8, -12.0],
    [-6.0, 12.2],
    [6.0, 12.2],
    [-13.6, 5.5],
    [13.8, 5.5],
  ];
  planterCoords.forEach(([px, pz], idx) => {
    const planter = new THREE.Group();
    planter.position.set(px, 0, pz);
    const pot = new THREE.Mesh(
      new THREE.CylinderGeometry(0.32, 0.24, 0.52, 14),
      mats.potMats[idx % mats.potMats.length]
    );
    pot.position.y = 0.26;
    pot.castShadow = castShadow;
    planter.add(pot);
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.055, 0.85, 8), mats.walnutMat);
    trunk.position.y = 0.88;
    planter.add(trunk);
    for (let f = 0; f < 5; f++) {
      const canopy = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.28 + (f % 2) * 0.06, 0),
        f % 2 === 0 ? mats.plantLeafMat : mats.plantLeafBrightMat
      );
      const ang = (f / 5) * Math.PI * 2;
      canopy.position.set(Math.cos(ang) * 0.16, 1.32 + (f % 3) * 0.12, Math.sin(ang) * 0.16);
      canopy.castShadow = castShadow;
      planter.add(canopy);
    }
    office.add(planter);
  });

  return office;
}
