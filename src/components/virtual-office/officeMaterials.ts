import * as THREE from 'three';

export interface OfficeMaterialLibrary {
  floorMat: THREE.MeshStandardMaterial;
  carpetNeutralMat: THREE.MeshStandardMaterial;
  carpetExecMat: THREE.MeshStandardMaterial;
  wallMat: THREE.MeshStandardMaterial;
  navyAccentWallMat: THREE.MeshStandardMaterial;
  mullionMat: THREE.MeshStandardMaterial;
  glassMat: THREE.MeshPhysicalMaterial;
  woodDeskMat: THREE.MeshStandardMaterial;
  walnutMat: THREE.MeshStandardMaterial;
  matteBlackMetalMat: THREE.MeshStandardMaterial;
  brushedAluminumMat: THREE.MeshStandardMaterial;
  brassMat: THREE.MeshStandardMaterial;
  chairFabricMat: THREE.MeshStandardMaterial;
  terracottaFabricMat: THREE.MeshStandardMaterial;
  tealFabricMat: THREE.MeshStandardMaterial;
  cobaltFabricMat: THREE.MeshStandardMaterial;
  amberFabricMat: THREE.MeshStandardMaterial;
  violetFabricMat: THREE.MeshStandardMaterial;
  screenActiveMat: THREE.MeshStandardMaterial;
  screenIdleMat: THREE.MeshStandardMaterial;
  wallBoardMat: THREE.MeshStandardMaterial;
  artPosterMats: THREE.MeshStandardMaterial[];
  serverRackMat: THREE.MeshStandardMaterial;
  plantLeafMat: THREE.MeshStandardMaterial;
  plantLeafBrightMat: THREE.MeshStandardMaterial;
  potMats: THREE.MeshStandardMaterial[];
  contactShadowTex: THREE.CanvasTexture;
  getRoomCarpetMat: (accentHex: string) => THREE.MeshStandardMaterial;
  getAccentFabricMat: (accentHex: string) => THREE.MeshStandardMaterial;
  dispose: () => void;
}

function createFloorTileTexture(maxAniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#EFE9DF';
  ctx.fillRect(0, 0, 512, 512);

  // Warm architectural terrazzo-limestone tile grid
  const step = 128;
  for (let y = 0; y < 512; y += step) {
    for (let x = 0; x < 512; x += step) {
      const parity = (x / step + y / step) % 2;
      ctx.fillStyle = parity === 0 ? '#F4EFE6' : '#EAE3D6';
      ctx.fillRect(x + 2, y + 2, step - 4, step - 4);
    }
  }

  // Fine mineral & warm colorful terrazzo flecks
  const terrazzoColors = [
    'rgba(200, 106, 75, 0.22)',
    'rgba(15, 118, 110, 0.2)',
    'rgba(37, 99, 235, 0.18)',
    'rgba(217, 119, 6, 0.2)',
    'rgba(255, 255, 255, 0.35)',
    'rgba(120, 113, 108, 0.14)',
  ];
  for (let i = 0; i < 2200; i++) {
    const gx = Math.random() * 512;
    const gy = Math.random() * 512;
    ctx.fillStyle = terrazzoColors[i % terrazzoColors.length];
    const sz = i % 5 === 0 ? 3 : 2;
    ctx.fillRect(gx, gy, sz, sz);
  }

  ctx.strokeStyle = 'rgba(180, 168, 152, 0.38)';
  ctx.lineWidth = 2;
  for (let i = 0; i <= 512; i += step) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 512);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(512, i);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(14, 10);
  tex.anisotropy = maxAniso;
  return tex;
}

function createWoodGrainTexture(
  baseHex: string,
  streakHex: string,
  maxAniso: number
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 512, 256);

  ctx.strokeStyle = streakHex;
  for (let i = 0; i < 65; i++) {
    ctx.globalAlpha = 0.08 + Math.random() * 0.14;
    ctx.lineWidth = 1 + Math.random() * 3;
    const y = Math.random() * 256;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(
      170,
      y + (Math.random() - 0.5) * 14,
      340,
      y + (Math.random() - 0.5) * 14,
      512,
      y
    );
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAniso;
  return tex;
}

function createMonitorScreenTexture(active: boolean, maxAniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 144;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = active ? '#0F172A' : '#1E293B';
  ctx.fillRect(0, 0, 256, 144);

  // Top bar
  ctx.fillStyle = active ? '#1D4ED8' : '#334155';
  ctx.fillRect(0, 0, 256, 18);

  // Left colorful nav sidebar
  ctx.fillStyle = '#1E293B';
  ctx.fillRect(0, 18, 52, 126);
  const navColors = ['#38BDF8', '#10B981', '#F59E0B', '#A78BFA'];
  for (let n = 0; n < 4; n++) {
    ctx.fillStyle = active ? navColors[n] : '#475569';
    ctx.fillRect(8, 28 + n * 16, 36, 7);
  }

  for (let i = 0; i < 7; i++) {
    ctx.fillStyle = active
      ? i === 0
        ? '#38BDF8'
        : i % 3 === 0
        ? '#FBBF24'
        : '#E2E8F0'
      : '#475569';
    const w = i === 0 ? 114 : 56 + ((i * 37) % 106);
    ctx.fillRect(62, 28 + i * 14, w, 6);
  }

  if (active) {
    // Active colorful metric cards on right
    ctx.fillStyle = '#10B981';
    ctx.fillRect(190, 26, 54, 28);
    ctx.fillStyle = '#F59E0B';
    ctx.fillRect(190, 60, 54, 28);
    ctx.fillStyle = '#6366F1';
    ctx.fillRect(190, 94, 54, 34);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

function createWallBoardTexture(maxAniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#0F172A';
  ctx.fillRect(0, 0, 512, 256);

  // Top editorial banner strip
  ctx.fillStyle = '#1E3A5F';
  ctx.fillRect(0, 0, 512, 34);
  ctx.fillStyle = '#38BDF8';
  ctx.fillRect(18, 12, 120, 10);
  ctx.fillStyle = '#10B981';
  ctx.fillRect(420, 10, 72, 14);

  // 4 Colorful Kanban editorial workflow columns
  const cols = [
    { color: '#0D9488', card: '#14B8A6' },
    { color: '#2563EB', card: '#3B82F6' },
    { color: '#D97706', card: '#F59E0B' },
    { color: '#7C3AED', card: '#8B5CF6' },
  ];
  cols.forEach((col, ci) => {
    const x = 18 + ci * 122;
    ctx.fillStyle = '#1E293B';
    ctx.fillRect(x, 48, 110, 192);
    ctx.fillStyle = col.color;
    ctx.fillRect(x, 48, 110, 16);

    for (let r = 0; r < 3; r++) {
      const y = 74 + r * 52;
      ctx.fillStyle = '#293548';
      ctx.fillRect(x + 8, y, 94, 42);
      ctx.fillStyle = col.card;
      ctx.fillRect(x + 14, y + 8, 54, 6);
      ctx.fillStyle = '#CBD5E1';
      ctx.fillRect(x + 14, y + 20, 76, 5);
      ctx.fillRect(x + 14, y + 29, 48, 5);
    }
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

function createArtPosterTexture(
  bgHex: string,
  shapeHexA: string,
  shapeHexB: string,
  shapeHexC: string,
  maxAniso: number
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 320;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, 256, 320);

  // Mid-century editorial geometric composition
  ctx.fillStyle = shapeHexA;
  ctx.beginPath();
  ctx.arc(128, 128, 72, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = shapeHexB;
  ctx.fillRect(36, 178, 184, 96);

  ctx.fillStyle = shapeHexC;
  ctx.beginPath();
  ctx.arc(178, 92, 34, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(48, 28, 92, 10);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

function createServerRackTexture(maxAniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#111827';
  ctx.fillRect(0, 0, 128, 256);

  for (let row = 0; row < 12; row++) {
    const y = 10 + row * 20;
    ctx.fillStyle = '#1F2937';
    ctx.fillRect(10, y, 108, 14);
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(16, y + 4, 64, 6);
    ctx.fillStyle = row % 3 === 0 ? '#38BDF8' : row % 3 === 1 ? '#10B981' : '#F59E0B';
    ctx.fillRect(90, y + 5, 8, 4);
    ctx.fillStyle = '#60A5FA';
    ctx.fillRect(103, y + 5, 6, 4);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 60);
  grad.addColorStop(0, 'rgba(15, 23, 42, 0.36)');
  grad.addColorStop(0.55, 'rgba(15, 23, 42, 0.14)');
  grad.addColorStop(1, 'rgba(15, 23, 42, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);

  return new THREE.CanvasTexture(canvas);
}

export function createOfficeMaterialLibrary(
  renderer: THREE.WebGLRenderer,
  isSoftwareGl: boolean
): OfficeMaterialLibrary {
  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const floorTex = createFloorTileTexture(maxAniso);
  const oakTex = createWoodGrainTexture('#D7B284', '#A7794B', maxAniso);
  const walnutTex = createWoodGrainTexture('#785035', '#462A18', maxAniso);
  const screenActiveTex = createMonitorScreenTexture(true, maxAniso);
  const screenIdleTex = createMonitorScreenTexture(false, maxAniso);
  const wallBoardTex = createWallBoardTexture(maxAniso);
  const artPosterTex1 = createArtPosterTexture('#FBF5EB', '#E07A5F', '#1E3A5F', '#F2CC8F', maxAniso);
  const artPosterTex2 = createArtPosterTexture('#EDF6F4', '#0F766E', '#F59E0B', '#38BDF8', maxAniso);
  const artPosterTex3 = createArtPosterTexture('#EEF2FF', '#4F46E5', '#EC4899', '#FBBF24', maxAniso);
  const serverTex = createServerRackTexture(maxAniso);
  const contactShadowTex = createContactShadowTexture();

  const floorMat = new THREE.MeshStandardMaterial({
    map: floorTex,
    roughness: 0.68,
    metalness: 0.05,
  });

  const carpetNeutralMat = new THREE.MeshStandardMaterial({
    color: 0xe6dfd3,
    roughness: 0.92,
    metalness: 0.0,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  const carpetExecMat = new THREE.MeshStandardMaterial({
    color: 0xcbd9ea,
    roughness: 0.9,
    metalness: 0.02,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  const wallMat = new THREE.MeshStandardMaterial({
    color: 0xfaf7f2,
    roughness: 0.84,
    metalness: 0.02,
  });

  const navyAccentWallMat = new THREE.MeshStandardMaterial({
    color: 0x1e3a5f,
    roughness: 0.72,
    metalness: 0.08,
  });

  const mullionMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.34,
    metalness: 0.82,
  });

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0xdbeafe,
    roughness: 0.08,
    metalness: 0.05,
    transmission: isSoftwareGl ? 0 : 0.65,
    transparent: true,
    opacity: isSoftwareGl ? 0.25 : 0.38,
    ior: 1.5,
    thickness: 0.12,
    depthWrite: false,
  });

  const woodDeskMat = new THREE.MeshStandardMaterial({
    map: oakTex,
    roughness: 0.54,
    metalness: 0.04,
  });

  const walnutMat = new THREE.MeshStandardMaterial({
    map: walnutTex,
    roughness: 0.44,
    metalness: 0.08,
  });

  const matteBlackMetalMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.42,
    metalness: 0.78,
  });

  const brushedAluminumMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    roughness: 0.24,
    metalness: 0.88,
  });

  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xd9a441,
    roughness: 0.24,
    metalness: 0.88,
  });

  const chairFabricMat = new THREE.MeshStandardMaterial({
    color: 0x2563eb,
    roughness: 0.88,
    metalness: 0.0,
  });

  const terracottaFabricMat = new THREE.MeshStandardMaterial({
    color: 0xd96b43,
    roughness: 0.86,
    metalness: 0.02,
  });
  const tealFabricMat = new THREE.MeshStandardMaterial({
    color: 0x0f766e,
    roughness: 0.86,
    metalness: 0.02,
  });
  const cobaltFabricMat = new THREE.MeshStandardMaterial({
    color: 0x2563eb,
    roughness: 0.86,
    metalness: 0.02,
  });
  const amberFabricMat = new THREE.MeshStandardMaterial({
    color: 0xd97706,
    roughness: 0.86,
    metalness: 0.02,
  });
  const violetFabricMat = new THREE.MeshStandardMaterial({
    color: 0x7c3aed,
    roughness: 0.86,
    metalness: 0.02,
  });

  const screenActiveMat = new THREE.MeshStandardMaterial({
    map: screenActiveTex,
    emissive: new THREE.Color(0x38bdf8),
    emissiveMap: screenActiveTex,
    emissiveIntensity: 0.52,
    roughness: 0.18,
    metalness: 0.1,
  });

  const screenIdleMat = new THREE.MeshStandardMaterial({
    map: screenIdleTex,
    emissive: new THREE.Color(0x1e293b),
    emissiveIntensity: 0.2,
    roughness: 0.22,
    metalness: 0.12,
  });

  const wallBoardMat = new THREE.MeshStandardMaterial({
    map: wallBoardTex,
    emissive: new THREE.Color(0x60a5fa),
    emissiveMap: wallBoardTex,
    emissiveIntensity: 0.36,
    roughness: 0.22,
    metalness: 0.1,
  });

  const artPosterMats = [artPosterTex1, artPosterTex2, artPosterTex3].map(
    (tex) =>
      new THREE.MeshStandardMaterial({
        map: tex,
        roughness: 0.55,
        metalness: 0.02,
      })
  );

  const serverRackMat = new THREE.MeshStandardMaterial({
    map: serverTex,
    roughness: 0.36,
    metalness: 0.72,
  });

  const plantLeafMat = new THREE.MeshStandardMaterial({
    color: 0x2d7a4f,
    roughness: 0.72,
    metalness: 0.02,
  });

  const plantLeafBrightMat = new THREE.MeshStandardMaterial({
    color: 0x4ba366,
    roughness: 0.68,
    metalness: 0.02,
  });

  const potMats = [0xc96b4b, 0x5c8a72, 0xd49a3a, 0x3b6cb7].map(
    (hex) =>
      new THREE.MeshStandardMaterial({
        color: hex,
        roughness: 0.4,
        metalness: 0.05,
      })
  );

  const dynamicCarpetCache = new Map<string, THREE.MeshStandardMaterial>();
  const dynamicFabricCache = new Map<string, THREE.MeshStandardMaterial>();

  const getRoomCarpetMat = (accentHex: string): THREE.MeshStandardMaterial => {
    const existing = dynamicCarpetCache.get(accentHex);
    if (existing) return existing;
    const base = new THREE.Color(0xf4efe6);
    const tint = new THREE.Color(accentHex);
    base.lerp(tint, 0.28);
    const mat = new THREE.MeshStandardMaterial({
      color: base,
      roughness: 0.92,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    dynamicCarpetCache.set(accentHex, mat);
    return mat;
  };

  const getAccentFabricMat = (accentHex: string): THREE.MeshStandardMaterial => {
    const existing = dynamicFabricCache.get(accentHex);
    if (existing) return existing;
    const mat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(accentHex),
      roughness: 0.84,
      metalness: 0.04,
    });
    dynamicFabricCache.set(accentHex, mat);
    return mat;
  };

  const allMaterials: THREE.Material[] = [
    floorMat,
    carpetNeutralMat,
    carpetExecMat,
    wallMat,
    navyAccentWallMat,
    mullionMat,
    glassMat,
    woodDeskMat,
    walnutMat,
    matteBlackMetalMat,
    brushedAluminumMat,
    brassMat,
    chairFabricMat,
    terracottaFabricMat,
    tealFabricMat,
    cobaltFabricMat,
    amberFabricMat,
    violetFabricMat,
    screenActiveMat,
    screenIdleMat,
    wallBoardMat,
    ...artPosterMats,
    serverRackMat,
    plantLeafMat,
    plantLeafBrightMat,
    ...potMats,
  ];
  const allTextures: THREE.Texture[] = [
    floorTex,
    oakTex,
    walnutTex,
    screenActiveTex,
    screenIdleTex,
    wallBoardTex,
    artPosterTex1,
    artPosterTex2,
    artPosterTex3,
    serverTex,
    contactShadowTex,
  ];

  return {
    floorMat,
    carpetNeutralMat,
    carpetExecMat,
    wallMat,
    navyAccentWallMat,
    mullionMat,
    glassMat,
    woodDeskMat,
    walnutMat,
    matteBlackMetalMat,
    brushedAluminumMat,
    brassMat,
    chairFabricMat,
    terracottaFabricMat,
    tealFabricMat,
    cobaltFabricMat,
    amberFabricMat,
    violetFabricMat,
    screenActiveMat,
    screenIdleMat,
    wallBoardMat,
    artPosterMats,
    serverRackMat,
    plantLeafMat,
    plantLeafBrightMat,
    potMats,
    contactShadowTex,
    getRoomCarpetMat,
    getAccentFabricMat,
    dispose: () => {
      allMaterials.forEach((m) => m.dispose());
      dynamicCarpetCache.forEach((m) => m.dispose());
      dynamicFabricCache.forEach((m) => m.dispose());
      allTextures.forEach((t) => t.dispose());
    },
  };
}
