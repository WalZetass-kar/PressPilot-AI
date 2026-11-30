import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type {
  AgentAnimationState,
  AgentId,
  OfficeRoomDefinition,
  RoomId,
  VirtualOfficeAgentState,
} from '../../types/presspilot';
import type { QualityMode } from '../../context/PressPilotContext';
import { createOfficeMaterialLibrary } from './officeMaterials';
import {
  buildAgentCharacter,
  buildOfficeArchitecture,
  buildWorkstation,
  type AgentRigHandle,
} from './officeModels';
import {
  createAgentMixerBundle,
  createOfficeAnimationClips,
  updateAgentMixerWeights,
  type AgentMixerBundle,
} from './officeAnimations';

interface VirtualOffice3DCanvasProps {
  rooms: OfficeRoomDefinition[];
  agents: VirtualOfficeAgentState[];
  selectedAgentId: AgentId | null;
  activeRoomId: RoomId | 'overview';
  quality: QualityMode;
  reducedMotion: boolean;
  nightMode: boolean;
  resetSignal: number;
  onSelectAgent: (id: AgentId) => void;
  onWebglFallback: () => void;
}

interface AgentLocomotion {
  mode: 'at_desk' | 'walking' | 'standing_pause';
  goalX: number;
  goalZ: number;
  goalFaceRotY: number;
  standBlend: number; // 0 = seated at desk, 1 = standing/walking
  walkPhase: number;
  nextSwitchAt: number;
  waypointIdx: number;
}

const _camGoal = new THREE.Vector3();
const _targetGoal = new THREE.Vector3();
const _raycaster = new THREE.Raycaster();
const _pointer = new THREE.Vector2();
const _colorTmp = new THREE.Color();

// Pre-allocated Day & Night lighting colors (zero GC inside tick loop)
const _daySky = new THREE.Color(0xe8eff7);
const _nightSky = new THREE.Color(0x0b1324);
const _dayHemiSky = new THREE.Color(0xfff8ed);
const _nightHemiSky = new THREE.Color(0x3a5285);
const _dayHemiGround = new THREE.Color(0xd6c7b2);
const _nightHemiGround = new THREE.Color(0x131926);
const _dayKeyColor = new THREE.Color(0xfff5e4);
const _nightKeyColor = new THREE.Color(0x8bb4eb);
const _dayRimColor = new THREE.Color(0xbfdbfe);
const _nightRimColor = new THREE.Color(0x6366f1);

const OVERVIEW_CAM = new THREE.Vector3(0, 18.5, 24.5);
const OVERVIEW_TARGET = new THREE.Vector3(1.5, 0.8, 0.5);

// Clear office corridor/meeting/reception patrol spots (avoiding desks, conference table, and glass dividers)
const OFFICE_PATROL_SPOTS: Array<{ x: number; z: number; faceY: number }> = [
  { x: -2.6, z: 0.5, faceY: -Math.PI / 2 },  // Meeting room left side
  { x: 2.6, z: 0.5, faceY: Math.PI / 2 },    // Meeting room right side
  { x: -1.1, z: -1.6, faceY: Math.PI },      // Meeting room north (clear of chairs)
  { x: 1.1, z: 2.6, faceY: 0 },              // Meeting room south (clear of chairs)
  { x: -2.5, z: 11.4, faceY: 0 },            // Main Lobby left
  { x: 2.5, z: 11.4, faceY: 0 },             // Main Lobby right
  { x: -5.5, z: -4.2, faceY: 0 },            // North walkway West
  { x: 5.5, z: -4.2, faceY: 0 },             // North walkway East
  { x: -5.5, z: 5.2, faceY: Math.PI },       // South walkway West
  { x: 5.5, z: 5.2, faceY: Math.PI },        // South walkway East
  { x: 14.3, z: -4.5, faceY: -Math.PI / 2 }, // Server Ops window check-in
];

function lerpAngle(current: number, target: number, alpha: number): number {
  let diff = ((target - current + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * alpha;
}

function statusRingColor(state: AgentAnimationState): number {
  switch (state) {
    case 'typing':
    case 'reading':
    case 'thinking':
    case 'collaborating':
    case 'meeting':
      return 0x16a34a;
    case 'waiting_approval':
      return 0xd97706;
    case 'error':
      return 0xdc2626;
    default:
      return 0x94a3b8;
  }
}

export const VirtualOffice3DCanvas: React.FC<VirtualOffice3DCanvasProps> = ({
  rooms,
  agents,
  selectedAgentId,
  activeRoomId,
  quality,
  reducedMotion,
  nightMode,
  resetSignal,
  onSelectAgent,
  onWebglFallback,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [contextLost, setContextLost] = useState(false);

  const agentsRef = useRef(agents);
  agentsRef.current = agents;
  const selectedRef = useRef(selectedAgentId);
  selectedRef.current = selectedAgentId;
  const onSelectRef = useRef(onSelectAgent);
  onSelectRef.current = onSelectAgent;
  const reducedMotionRef = useRef(reducedMotion);
  reducedMotionRef.current = reducedMotion;
  const nightModeRef = useRef(nightMode);
  nightModeRef.current = nightMode;

  const cameraTransitionRef = useRef<{
    active: boolean;
    pos: THREE.Vector3;
    target: THREE.Vector3;
  }>({
    active: false,
    pos: OVERVIEW_CAM.clone(),
    target: OVERVIEW_TARGET.clone(),
  });

  useEffect(() => {
    if (activeRoomId === 'overview') {
      cameraTransitionRef.current = {
        active: true,
        pos: OVERVIEW_CAM.clone(),
        target: OVERVIEW_TARGET.clone(),
      };
    } else {
      const room = rooms.find((r) => r.id === activeRoomId);
      if (room) {
        cameraTransitionRef.current = {
          active: true,
          pos: new THREE.Vector3(...room.cameraPos),
          target: new THREE.Vector3(...room.cameraTarget),
        };
      }
    }
  }, [activeRoomId, rooms, resetSignal]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container || rooms.length === 0) return;

    const probeCanvas = document.createElement('canvas');
    const probeGl = probeCanvas.getContext('webgl2') || probeCanvas.getContext('webgl');
    if (!probeGl) {
      onWebglFallback();
      return;
    }
    const debugExt = probeGl.getExtension('WEBGL_debug_renderer_info');
    const rendererStr = String(
      probeGl.getParameter(debugExt ? debugExt.UNMASKED_RENDERER_WEBGL : probeGl.RENDERER)
    );
    probeGl.getExtension('WEBGL_lose_context')?.loseContext();
    const isSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(rendererStr);

    const width = container.clientWidth || 1200;
    const height = container.clientHeight || 720;

    const sceneFog = new THREE.Fog(0xe8eff7, 34, 76);
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xe8eff7);
    scene.fog = sceneFog;

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.2, 140);
    camera.position.copy(OVERVIEW_CAM);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl && quality !== 'low',
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    const maxDpr = quality === 'low' ? 1 : quality === 'medium' ? 1.5 : 2;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, maxDpr));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl && quality !== 'low';
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    pmremGenerator.dispose();

    const hemiLight = new THREE.HemisphereLight(0xfff8ed, 0xd6c7b2, 0.92);
    hemiLight.position.set(0, 22, 0);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff5e4, 1.32);
    keyLight.position.set(16, 24, 14);
    keyLight.castShadow = !isSoftwareGl && quality !== 'low';
    keyLight.shadow.mapSize.width = quality === 'high' ? 2048 : 1024;
    keyLight.shadow.mapSize.height = quality === 'high' ? 2048 : 1024;
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 65;
    keyLight.shadow.camera.left = -22;
    keyLight.shadow.camera.right = 22;
    keyLight.shadow.camera.top = 18;
    keyLight.shadow.camera.bottom = -18;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xbfdbfe, 0.5);
    rimLight.position.set(-18, 14, -14);
    scene.add(rimLight);

    // Warm desk lamp & cozy zone PointLights (non-shadow casting, activated smoothly in Night Mode)
    const warmDeskLights: THREE.PointLight[] = [];
    const warmLightAnchors: Array<[number, number, number]> = [
      [-9.5, 1.7, -9.2],  // CEO Office
      [0.4, 1.7, -9.2],   // Research Dept
      [10.4, 1.7, -9.2],  // Newsroom
      [-9.6, 1.7, 0.2],   // Editorial & Fact-Check
      [10.4, 1.7, 0.2],   // Media Relations
      [0.0, 2.0, 8.8],    // Lobby & South Studios
    ];
    for (const [lx, ly, lz] of warmLightAnchors) {
      const pLight = new THREE.PointLight(0xffb566, 0, 12.5, 1.6);
      pLight.position.set(lx, ly, lz);
      pLight.castShadow = false;
      scene.add(pLight);
      warmDeskLights.push(pLight);
    }

    const mats = createOfficeMaterialLibrary(renderer, isSoftwareGl);
    const castShadows = !isSoftwareGl && quality !== 'low';

    const architecture = buildOfficeArchitecture(rooms, mats, castShadows);
    scene.add(architecture);

    const rigs = new Map<AgentId, AgentRigHandle>();
    const locoMap = new Map<AgentId, AgentLocomotion>();
    const mixerMap = new Map<AgentId, AgentMixerBundle>();
    const deskLampBulbMats: THREE.MeshStandardMaterial[] = [];
    const sharedClips = createOfficeAnimationClips();
    const raycastTargets: THREE.Object3D[] = [];
    const roomOccupancy = new Map<string, number>();

    const initialAgents = agentsRef.current;
    initialAgents.forEach((agent, idx) => {
      const room = rooms.find((r) => r.id === agent.roomId);
      if (!room) return;
      const slot = roomOccupancy.get(room.id) || 0;
      roomOccupancy.set(room.id, slot + 1);

      const xOffset =
        slot === 0
          ? room.id === 'editorial_room' || room.id === 'analytics_room' || room.id === 'media_relations'
            ? -1.45
            : 0
          : 1.45;
      const wx = room.center[0] + xOffset;
      const wz = room.center[2] - 0.4;

      const { group: deskGroup, screenMesh, lampBulbMat } = buildWorkstation(
        mats,
        agent.id === 'ceo',
        room.accentHex,
        idx,
        castShadows
      );
      deskGroup.position.set(wx, 0, wz);
      scene.add(deskGroup);
      deskLampBulbMats.push(lampBulbMat);

      const rig = buildAgentCharacter(agent.id, agent.accentColor, idx, mats, castShadows);
      rig.homePos.set(wx, 0, wz + 0.68);
      rig.homeRotY = 0;

      // Start staggered agents already walking so the office immediately feels alive
      const startWalking = idx % 3 === 1;
      const startSpot = OFFICE_PATROL_SPOTS[(idx * 2) % OFFICE_PATROL_SPOTS.length];
      rig.root.position.set(
        rig.homePos.x,
        0,
        startWalking ? rig.homePos.z + 0.85 : rig.homePos.z
      );
      rig.screenMesh = screenMesh;
      scene.add(rig.root);

      rigs.set(agent.id, rig);
      mixerMap.set(agent.id, createAgentMixerBundle(rig.root, sharedClips, idx));
      locoMap.set(agent.id, {
        mode: startWalking ? 'walking' : 'at_desk',
        goalX: startWalking ? startSpot.x : rig.homePos.x,
        goalZ: startWalking ? startSpot.z : rig.homePos.z,
        goalFaceRotY: startWalking ? startSpot.faceY : 0,
        standBlend: startWalking ? 1 : 0,
        walkPhase: idx * 1.1,
        nextSwitchAt: 2.5 + idx * 1.9,
        waypointIdx: (idx * 2) % OFFICE_PATROL_SPOTS.length,
      });
      raycastTargets.push(rig.hitProxy);
    });

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.copy(OVERVIEW_TARGET);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.maxPolarAngle = Math.PI / 2.18;
    controls.minDistance = 4.5;
    controls.maxDistance = 42;
    controls.addEventListener('start', () => {
      cameraTransitionRef.current.active = false;
    });

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    _raycaster.layers.set(1);
    let pointerDownPos = { x: 0, y: 0 };
    let lastHoverTs = 0;

    const handlePointerDown = (e: PointerEvent) => {
      pointerDownPos = { x: e.clientX, y: e.clientY };
    };

    const handlePointerUp = (e: PointerEvent) => {
      const dist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
      if (dist > 6) return;
      const rect = renderer.domElement.getBoundingClientRect();
      _pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      _pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      _raycaster.setFromCamera(_pointer, camera);
      const hits = _raycaster.intersectObjects(raycastTargets, false);
      if (hits.length > 0) {
        const hitAgentId = hits[0].object.userData.agentId as AgentId | undefined;
        if (hitAgentId) onSelectRef.current(hitAgentId);
      }
    };

    const handlePointerMove = (e: PointerEvent) => {
      const now = performance.now();
      if (now - lastHoverTs < 60) return;
      lastHoverTs = now;
      const rect = renderer.domElement.getBoundingClientRect();
      _pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      _pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      _raycaster.setFromCamera(_pointer, camera);
      const hits = _raycaster.intersectObjects(raycastTargets, false);
      renderer.domElement.style.cursor = hits.length > 0 ? 'pointer' : 'grab';
    };

    renderer.domElement.addEventListener('pointerdown', handlePointerDown);
    renderer.domElement.addEventListener('pointerup', handlePointerUp);
    renderer.domElement.addEventListener('pointermove', handlePointerMove);

    const onContextLost = (ev: Event) => {
      ev.preventDefault();
      setContextLost(true);
    };
    const onContextRestored = () => {
      setContextLost(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    const resizeObserver = new ResizeObserver(() => {
      if (!container) return;
      const w = container.clientWidth || 800;
      const h = container.clientHeight || 500;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    resizeObserver.observe(container);

    let frameId = 0;
    let disposed = false;
    let lastTime = performance.now();
    const startTime = lastTime;
    let nightBlend = nightModeRef.current ? 1 : 0;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (typeof gl.fenceSync === 'function') {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (disposed) return;
          const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
          if (state === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 80);
          }
        };
        frameId = window.setTimeout(poll, 5);
      } else {
        frameId = window.setTimeout(cb, 80);
      }
    }

    function computeCorridorStep(
      cx: number,
      cz: number,
      gx: number,
      gz: number
    ): { tx: number; tz: number } {
      const distDirect = Math.hypot(gx - cx, gz - cz);
      if (distDirect < 2.4) {
        return { tx: gx, tz: gz };
      }

      // Avoid clipping through center Meeting Room table (|x| < 2.2, z in [-0.8, 1.8])
      if (
        Math.abs(cx) < 2.2 &&
        Math.abs(gx) < 2.2 &&
        ((cz < -0.8 && gz > 1.8) || (cz > 1.8 && gz < -0.8))
      ) {
        const sideX = cx >= 0 ? 2.6 : -2.6;
        return { tx: sideX, tz: cz < -0.8 ? -4.2 : 5.2 };
      }

      if (Math.abs(gx - cx) < 1.8) {
        return { tx: gx, tz: gz };
      }

      const corridorZ =
        Math.abs(gz - -4.2) + Math.abs(cz - -4.2) < Math.abs(gz - 5.2) + Math.abs(cz - 5.2)
          ? -4.2
          : 5.2;
      if (Math.abs(cz - corridorZ) > 0.45 && Math.abs(gx - cx) > 2.2) {
        return { tx: cx, tz: corridorZ };
      }
      if (Math.abs(gx - cx) > 0.6 && Math.abs(cz - corridorZ) <= 0.6) {
        return { tx: gx, tz: corridorZ };
      }
      return { tx: gx, tz: gz };
    }

    function tick() {
      if (disposed) return;

      const now = performance.now();
      const dt = Math.min(0.08, (now - lastTime) / 1000);
      lastTime = now;
      const elapsed = (now - startTime) / 1000;

      if (!document.hidden) {
        // Smooth Day/Night lighting & desk lamp transition
        const targetNight = nightModeRef.current ? 1 : 0;
        const nightAlpha = reducedMotionRef.current ? 1 : 1 - Math.exp(-4.5 * dt);
        nightBlend = THREE.MathUtils.lerp(nightBlend, targetNight, nightAlpha);

        (scene.background as THREE.Color).copy(_daySky).lerp(_nightSky, nightBlend);
        sceneFog.color.copy(_daySky).lerp(_nightSky, nightBlend);
        scene.environmentIntensity = THREE.MathUtils.lerp(1.0, 0.3, nightBlend);
        renderer.toneMappingExposure = THREE.MathUtils.lerp(1.08, 0.88, nightBlend);

        hemiLight.color.copy(_dayHemiSky).lerp(_nightHemiSky, nightBlend);
        hemiLight.groundColor.copy(_dayHemiGround).lerp(_nightHemiGround, nightBlend);
        hemiLight.intensity = THREE.MathUtils.lerp(0.92, 0.34, nightBlend);

        keyLight.color.copy(_dayKeyColor).lerp(_nightKeyColor, nightBlend);
        keyLight.intensity = THREE.MathUtils.lerp(1.32, 0.3, nightBlend);

        rimLight.color.copy(_dayRimColor).lerp(_nightRimColor, nightBlend);
        rimLight.intensity = THREE.MathUtils.lerp(0.5, 0.28, nightBlend);

        const warmIntensity = THREE.MathUtils.lerp(0, 3.1, nightBlend);
        for (let l = 0; l < warmDeskLights.length; l++) {
          warmDeskLights[l].intensity = warmIntensity;
        }
        const bulbIntensity = THREE.MathUtils.lerp(0.08, 2.4, nightBlend);
        for (let b = 0; b < deskLampBulbMats.length; b++) {
          deskLampBulbMats[b].emissiveIntensity = bulbIntensity;
        }
        mats.screenActiveMat.emissiveIntensity = THREE.MathUtils.lerp(0.52, 0.96, nightBlend);
        mats.screenIdleMat.emissiveIntensity = THREE.MathUtils.lerp(0.2, 0.44, nightBlend);
        mats.wallBoardMat.emissiveIntensity = THREE.MathUtils.lerp(0.36, 0.82, nightBlend);

        if (cameraTransitionRef.current.active) {
          _camGoal.copy(cameraTransitionRef.current.pos);
          _targetGoal.copy(cameraTransitionRef.current.target);
          const alpha = reducedMotionRef.current ? 1 : 1 - Math.exp(-5.5 * dt);
          camera.position.lerp(_camGoal, alpha);
          controls.target.lerp(_targetGoal, alpha);
          if (
            camera.position.distanceTo(_camGoal) < 0.08 &&
            controls.target.distanceTo(_targetGoal) < 0.08
          ) {
            cameraTransitionRef.current.active = false;
          }
        }

        const latestAgents = agentsRef.current;
        const selectedId = selectedRef.current;

        for (let i = 0; i < latestAgents.length; i++) {
          const agent = latestAgents[i];
          const rig = rigs.get(agent.id);
          const loco = locoMap.get(agent.id);
          const mixerBundle = mixerMap.get(agent.id);
          if (!rig || !loco || !mixerBundle) continue;

          const state = agent.status;
          const isSelected = agent.id === selectedId;
          const isDeskWork = state === 'typing' || state === 'reading' || state === 'thinking';
          const isTeamWork = state === 'meeting' || state === 'collaborating';
          const isWorking = isDeskWork || isTeamWork;

          if (rig.screenMesh) {
            rig.screenMesh.material = isWorking ? mats.screenActiveMat : mats.screenIdleMat;
          }

          const targetHex = isSelected ? 0x1d4ed8 : statusRingColor(state);
          _colorTmp.setHex(targetHex);
          rig.statusRingMat.color.lerp(_colorTmp, 0.15);
          rig.statusRingMat.emissive.lerp(_colorTmp, 0.15);
          rig.statusRingMat.emissiveIntensity = isSelected ? 0.65 : isWorking ? 0.42 : 0.2;

          if (reducedMotionRef.current) {
            rig.root.position.set(rig.homePos.x, 0, rig.homePos.z);
            rig.root.rotation.y = 0;
            rig.bodyGroup.position.set(0, 0.48, 0);
            rig.spineBone.rotation.set(0, 0, 0);
            rig.leftLeg.hip.rotation.set(Math.PI / 2, 0, 0);
            rig.leftLeg.knee.rotation.set(-Math.PI / 2, 0, 0);
            rig.rightLeg.hip.rotation.set(Math.PI / 2, 0, 0);
            rig.rightLeg.knee.rotation.set(-Math.PI / 2, 0, 0);
            rig.leftArm.shoulder.rotation.set(0, 0, 0);
            rig.rightArm.shoulder.rotation.set(0, 0, 0);
            rig.leftArm.elbow.rotation.set(Math.PI * 0.44, 0, 0);
            rig.rightArm.elbow.rotation.set(Math.PI * 0.44, 0, 0);
            rig.headGroup.rotation.set(0, 0, 0);
            continue;
          }

          // Determine locomotion goal from real backend state + lively office patrol when idle
          if (state === 'meeting') {
            const spot = OFFICE_PATROL_SPOTS[i % 4];
            loco.goalX = spot.x;
            loco.goalZ = spot.z;
            loco.goalFaceRotY = spot.faceY;
            loco.mode = 'walking';
          } else if (state === 'collaborating') {
            const spot = OFFICE_PATROL_SPOTS[(i + 6) % OFFICE_PATROL_SPOTS.length];
            loco.goalX = spot.x;
            loco.goalZ = spot.z;
            loco.goalFaceRotY = spot.faceY;
            loco.mode = 'walking';
          } else if (isDeskWork) {
            loco.goalX = rig.homePos.x;
            loco.goalZ = rig.homePos.z;
            loco.goalFaceRotY = 0;
            if (Math.hypot(rig.root.position.x - rig.homePos.x, rig.root.position.z - rig.homePos.z) > 0.18) {
              loco.mode = 'walking';
            } else {
              loco.mode = 'at_desk';
            }
          } else if (elapsed >= loco.nextSwitchAt) {
            // Idle/Completed daily rhythm: alternate between desk work & walking around office
            if (loco.mode === 'at_desk') {
              loco.waypointIdx = (loco.waypointIdx + 3 + (i % 2)) % OFFICE_PATROL_SPOTS.length;
              const spot = OFFICE_PATROL_SPOTS[loco.waypointIdx];
              loco.goalX = spot.x;
              loco.goalZ = spot.z;
              loco.goalFaceRotY = spot.faceY;
              loco.mode = 'walking';
              loco.nextSwitchAt = elapsed + 12 + (i % 4) * 2;
            } else if (loco.mode === 'standing_pause') {
              loco.goalX = rig.homePos.x;
              loco.goalZ = rig.homePos.z;
              loco.goalFaceRotY = 0;
              loco.mode = 'walking';
              loco.nextSwitchAt = elapsed + 14 + (i % 3) * 3;
            } else {
              loco.nextSwitchAt = elapsed + 6;
            }
          }

          const distToGoal = Math.hypot(
            loco.goalX - rig.root.position.x,
            loco.goalZ - rig.root.position.z
          );
          const isAtHome =
            Math.hypot(rig.homePos.x - loco.goalX, rig.homePos.z - loco.goalZ) < 0.15;

          const wantsStanding = distToGoal > 0.15 || !isAtHome || isTeamWork;
          loco.standBlend = THREE.MathUtils.lerp(
            loco.standBlend,
            wantsStanding ? 1 : 0,
            1 - Math.exp(-7 * dt)
          );

          const isMoving = distToGoal > 0.14 && loco.standBlend > 0.72;
          if (isMoving) {
            const { tx, tz } = computeCorridorStep(
              rig.root.position.x,
              rig.root.position.z,
              loco.goalX,
              loco.goalZ
            );
            const dx = tx - rig.root.position.x;
            const dz = tz - rig.root.position.z;
            const stepDist = Math.hypot(dx, dz);
            const speed = isWorking ? 2.55 : 1.75;
            if (stepDist > 0.01) {
              const move = Math.min(stepDist, speed * dt);
              rig.root.position.x += (dx / stepDist) * move;
              rig.root.position.z += (dz / stepDist) * move;
              const moveYaw = Math.atan2(-dx, -dz);
              rig.root.rotation.y = lerpAngle(rig.root.rotation.y, moveYaw, 1 - Math.exp(-10 * dt));
            }
          } else if (distToGoal <= 0.14) {
            rig.root.position.x = THREE.MathUtils.lerp(rig.root.position.x, loco.goalX, 0.2);
            rig.root.position.z = THREE.MathUtils.lerp(rig.root.position.z, loco.goalZ, 0.2);
            rig.root.rotation.y = lerpAngle(
              rig.root.rotation.y,
              loco.goalFaceRotY,
              1 - Math.exp(-7 * dt)
            );
            if (loco.mode === 'walking') {
              if (isAtHome) {
                loco.mode = 'at_desk';
                loco.nextSwitchAt = elapsed + 8 + (i % 5) * 2.5;
              } else {
                loco.mode = 'standing_pause';
                loco.nextSwitchAt = elapsed + 4.5 + (i % 3) * 1.5;
              }
            }
          }

          // Drive THREE.AnimationMixer skeletal animation cycle blending
          const targetPose: 'walk' | 'work_typing' | 'stand_converse' | 'sit_idle' = isMoving
            ? 'walk'
            : loco.standBlend > 0.5
            ? 'stand_converse'
            : isDeskWork || i % 2 === 0
            ? 'work_typing'
            : 'sit_idle';

          updateAgentMixerWeights(
            mixerBundle,
            targetPose,
            dt,
            isWorking ? 1.45 : 1.05
          );
        }

        controls.update();
        renderer.render(scene, camera);
      }

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      resizeObserver.disconnect();
      controls.dispose();
      renderer.domElement.removeEventListener('pointerdown', handlePointerDown);
      renderer.domElement.removeEventListener('pointerup', handlePointerUp);
      renderer.domElement.removeEventListener('pointermove', handlePointerMove);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      mixerMap.forEach((bundle) => bundle.mixer.stopAllAction());
      envTarget.dispose();
      const uniqueMats = new Set<THREE.Material>();
      scene.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          m.geometry?.dispose();
          if (Array.isArray(m.material)) {
            m.material.forEach((mat) => uniqueMats.add(mat));
          } else if (m.material) {
            uniqueMats.add(m.material);
          }
        }
      });
      uniqueMats.forEach((mat) => mat.dispose());
      mats.dispose();
      renderer.dispose();
    };
  }, [rooms, quality, onWebglFallback]);

  return (
    <div className="relative w-full h-full">
      <div ref={mountRef} className="w-full h-full" />
      {contextLost && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#0F172A] text-white p-6 text-center">
          <div className="max-w-md space-y-2">
            <p className="font-display font-semibold text-base">Konteks WebGL terputus sementara</p>
            <p className="text-sm text-slate-300">
              Beralih ke mode 2D melalui panel kontrol bawah untuk tetap memantau seluruh agent.
            </p>
          </div>
        </div>
      )}
    </div>
  );
};
