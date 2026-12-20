import * as THREE from 'three';
import type { MaleCnsPayload } from '../shared/types.ts';

export interface BrainSceneState {
  active: boolean;
  /** 0..1 overall visibility opacity of the 3D connectome brain web */
  visibility: number;
  /** 0..1 camera dive warp intensity for brain -> rover transition */
  diveProgress: number;
  /** Horizontal orbit angle in radians */
  orbitAngleRad: number;
  /** Elevation offset in radians */
  pitchRad: number;
  /** Distance from brain center */
  distance: number;
  /** Continuous elapsed time for traveling action-potential pulses */
  timeSec: number;
}

export interface BrainConnectome3DRig {
  group: THREE.Group;
  setMaleCnsData: (payload: MaleCnsPayload | null) => void;
  update: (state: BrainSceneState, dt: number) => void;
  dispose: () => void;
}

const GROUP_RGB: Record<string, [number, number, number]> = {
  t4t5_directional_motion: [0.18, 0.88, 0.96],
  lobula_plate_relay: [0.25, 0.76, 0.98],
  lc4_lplc2_looming: [0.98, 0.68, 0.18],
  central_complex_heading: [0.78, 0.54, 0.98],
  recurrent_temporal_memory: [0.54, 0.62, 0.98],
  dynamic_predictive_belief: [0.42, 0.72, 0.98],
  causal_active_perception: [0.22, 0.86, 0.64],
  descending_command_circuitry: [0.18, 0.84, 0.78],
  vnc_ascending_feedback: [0.96, 0.44, 0.58],
};

function createSoftGlowSpriteTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
    grad.addColorStop(0.28, 'rgba(220, 245, 255, 0.78)');
    grad.addColorStop(0.65, 'rgba(80, 195, 255, 0.18)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

interface PulseTract {
  p0: THREE.Vector3;
  ctrl: THREE.Vector3;
  p1: THREE.Vector3;
  color: [number, number, number];
  speed: number;
  phase: number;
}

/**
 * Real-time Three.js 3D Volumetric Drosophila Connectome Brain & Neural Web
 * inspired by Google Research FlyWire / MaleCNS visualizations.
 * Positioned in deep dark space well away from planetary terrain so the cinema camera
 * can orbit the whole 3D brain and dive directly through its axonal web into Mars.
 */
export function createBrainConnectome3DRig(anchorCenter = new THREE.Vector3(0, 420, 0)): BrainConnectome3DRig {
  const group = new THREE.Group();
  group.position.copy(anchorCenter);
  group.visible = false;

  const glowSprite = createSoftGlowSpriteTexture();

  // Deep pitch-black volumetric backdrop shell so brain sits in pure obsidian space
  const backdropGeo = new THREE.SphereGeometry(48, 24, 16);
  const backdropMat = new THREE.MeshBasicMaterial({
    color: 0x020408,
    side: THREE.BackSide,
    depthWrite: false,
  });
  const backdropSphere = new THREE.Mesh(backdropGeo, backdropMat);
  group.add(backdropSphere);

  const brainMeshGroup = new THREE.Group();
  group.add(brainMeshGroup);

  // Subtle translucent anatomical neuropil shell silhouettes (left & right optic lobes + central brain)
  const lobeMat = new THREE.MeshPhysicalMaterial({
    color: 0x1e3a5f,
    emissive: 0x071526,
    emissiveIntensity: 0.45,
    roughness: 0.35,
    metalness: 0.1,
    transparent: true,
    opacity: 0.08,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const centralGeo = new THREE.SphereGeometry(4.4, 24, 18);
  centralGeo.scale(1.18, 0.86, 0.78);
  const centralShell = new THREE.Mesh(centralGeo, lobeMat);
  brainMeshGroup.add(centralShell);

  const opticGeo = new THREE.SphereGeometry(2.9, 20, 14);
  opticGeo.scale(1.22, 0.92, 0.82);
  const leftOptic = new THREE.Mesh(opticGeo, lobeMat);
  leftOptic.position.set(-5.6, 0.3, 0.2);
  leftOptic.rotation.z = 0.25;
  brainMeshGroup.add(leftOptic);

  const rightOptic = new THREE.Mesh(opticGeo, lobeMat);
  rightOptic.position.set(5.6, 0.3, 0.2);
  rightOptic.rotation.z = -0.25;
  brainMeshGroup.add(rightOptic);

  // Dynamic point/line/pulse buffers populated from real MaleCNS v1.0 data (or deterministic bio fallback before fetch completes)
  let somaPoints: THREE.Points | null = null;
  let somaGeo: THREE.BufferGeometry | null = null;
  let somaMat: THREE.PointsMaterial | null = null;

  let webLines: THREE.LineSegments | null = null;
  let webGeo: THREE.BufferGeometry | null = null;
  let webMat: THREE.LineBasicMaterial | null = null;

  let pulsePoints: THREE.Points | null = null;
  let pulseGeo: THREE.BufferGeometry | null = null;
  let pulseMat: THREE.PointsMaterial | null = null;
  let pulseTracts: PulseTract[] = [];
  const PULSE_COUNT = 240;
  let hasBuiltRealData = false;

  const rebuildGeometry = (payload: MaleCnsPayload | null) => {
    if (somaPoints) {
      brainMeshGroup.remove(somaPoints);
      somaGeo?.dispose();
      somaMat?.dispose();
    }
    if (webLines) {
      brainMeshGroup.remove(webLines);
      webGeo?.dispose();
      webMat?.dispose();
    }
    if (pulsePoints) {
      brainMeshGroup.remove(pulsePoints);
      pulseGeo?.dispose();
      pulseMat?.dispose();
    }

    const variant = payload?.mode3;
    const nodePositions: THREE.Vector3[] = [];
    const nodeColors: [number, number, number][] = [];

    if (variant && variant.nodes.length > 0) {
      hasBuiltRealData = true;
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;
      for (let i = 0; i < variant.nodes.length; i++) {
        const [px, py, pz] = variant.nodes[i].p;
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        if (py < minY) minY = py;
        if (py > maxY) maxY = py;
        if (pz < minZ) minZ = pz;
        if (pz > maxZ) maxZ = pz;
      }
      const span = Math.max(0.1, maxX - minX, maxY - minY, maxZ - minZ);
      const midX = (minX + maxX) * 0.5;
      const midY = (minY + maxY) * 0.5;
      const midZ = (minZ + maxZ) * 0.5;

      for (let i = 0; i < variant.nodes.length; i++) {
        const n = variant.nodes[i];
        const sx = ((n.p[0] - midX) / span) * 16.5;
        const sy = ((n.p[1] - midY) / span) * 10.5;
        const sz = ((n.p[2] - midZ) / span) * 10.5;
        nodePositions.push(new THREE.Vector3(sx, sy, sz));
        nodeColors.push(GROUP_RGB[n.g] ?? [0.25, 0.82, 0.98]);
      }

      // Build curved multi-segment axonal fiber web from genuine MaleCNS synaptic edges
      const maxEdges = Math.min(variant.edges_sampled.length, 760);
      const SUBDIVS = 5;
      const linePositions = new Float32Array(maxEdges * SUBDIVS * 2 * 3);
      const lineColors = new Float32Array(maxEdges * SUBDIVS * 2 * 3);
      pulseTracts = [];

      let ptr = 0;
      const _pA = new THREE.Vector3();
      const _pB = new THREE.Vector3();
      const _ctrl = new THREE.Vector3();

      for (let eIdx = 0; eIdx < maxEdges; eIdx++) {
        const [u, v, sign] = variant.edges_sampled[eIdx];
        const a = nodePositions[u];
        const b = nodePositions[v];
        if (!a || !b) continue;

        // Bow tract gracefully through central neuropil
        _ctrl.addVectors(a, b).multiplyScalar(0.5);
        _ctrl.multiplyScalar(0.72);
        _ctrl.y += Math.sin(eIdx * 1.7) * 0.65;

        const baseCol = sign < 0 ? [0.95, 0.42, 0.55] : nodeColors[u];
        for (let s = 0; s < SUBDIVS; s++) {
          const t0 = s / SUBDIVS;
          const t1 = (s + 1) / SUBDIVS;
          const omt0 = 1 - t0;
          const omt1 = 1 - t1;

          _pA.set(
            omt0 * omt0 * a.x + 2 * omt0 * t0 * _ctrl.x + t0 * t0 * b.x,
            omt0 * omt0 * a.y + 2 * omt0 * t0 * _ctrl.y + t0 * t0 * b.y,
            omt0 * omt0 * a.z + 2 * omt0 * t0 * _ctrl.z + t0 * t0 * b.z,
          );
          _pB.set(
            omt1 * omt1 * a.x + 2 * omt1 * t1 * _ctrl.x + t1 * t1 * b.x,
            omt1 * omt1 * a.y + 2 * omt1 * t1 * _ctrl.y + t1 * t1 * b.y,
            omt1 * omt1 * a.z + 2 * omt1 * t1 * _ctrl.z + t1 * t1 * b.z,
          );

          linePositions[ptr * 3] = _pA.x;
          linePositions[ptr * 3 + 1] = _pA.y;
          linePositions[ptr * 3 + 2] = _pA.z;
          lineColors[ptr * 3] = baseCol[0];
          lineColors[ptr * 3 + 1] = baseCol[1];
          lineColors[ptr * 3 + 2] = baseCol[2];
          ptr++;

          linePositions[ptr * 3] = _pB.x;
          linePositions[ptr * 3 + 1] = _pB.y;
          linePositions[ptr * 3 + 2] = _pB.z;
          lineColors[ptr * 3] = baseCol[0];
          lineColors[ptr * 3 + 1] = baseCol[1];
          lineColors[ptr * 3 + 2] = baseCol[2];
          ptr++;
        }

        if (pulseTracts.length < PULSE_COUNT) {
          pulseTracts.push({
            p0: a.clone(),
            ctrl: _ctrl.clone(),
            p1: b.clone(),
            color: [baseCol[0], baseCol[1], baseCol[2]],
            speed: 0.35 + (eIdx % 7) * 0.09,
            phase: (eIdx * 0.137) % 1,
          });
        }
      }

      webGeo = new THREE.BufferGeometry();
      webGeo.setAttribute('position', new THREE.BufferAttribute(linePositions.subarray(0, ptr * 3), 3));
      webGeo.setAttribute('color', new THREE.BufferAttribute(lineColors.subarray(0, ptr * 3), 3));
      webMat = new THREE.LineBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: 0.19,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      webLines = new THREE.LineSegments(webGeo, webMat);
      brainMeshGroup.add(webLines);
    } else {
      // Lightweight anatomical bilateral placeholder while /api/neuroai/malecns arrives (~50ms)
      const fallbackCount = 420;
      for (let i = 0; i < fallbackCount; i++) {
        const side = i % 2 === 0 ? 1 : -1;
        const theta = i * 2.39996;
        const r = Math.pow((i % 97) / 97, 0.55) * 4.2;
        const x = side * (3.2 + Math.cos(theta) * r * 1.15);
        const y = Math.sin(theta * 1.3) * r * 0.72;
        const z = Math.sin(theta) * r * 0.85;
        nodePositions.push(new THREE.Vector3(x, y, z));
        nodeColors.push(i % 3 === 0 ? [0.22, 0.86, 0.96] : i % 3 === 1 ? [0.98, 0.68, 0.22] : [0.78, 0.54, 0.98]);
      }
      pulseTracts = [];
      for (let i = 0; i < Math.min(PULSE_COUNT, fallbackCount - 1); i++) {
        const a = nodePositions[i];
        const b = nodePositions[(i * 7 + 13) % fallbackCount];
        const ctrl = a.clone().add(b).multiplyScalar(0.38);
        pulseTracts.push({
          p0: a,
          ctrl,
          p1: b,
          color: nodeColors[i],
          speed: 0.45,
          phase: (i * 0.11) % 1,
        });
      }
    }

    // Soma bioluminescent cloud
    const somaPosArr = new Float32Array(nodePositions.length * 3);
    const somaColArr = new Float32Array(nodePositions.length * 3);
    for (let i = 0; i < nodePositions.length; i++) {
      somaPosArr[i * 3] = nodePositions[i].x;
      somaPosArr[i * 3 + 1] = nodePositions[i].y;
      somaPosArr[i * 3 + 2] = nodePositions[i].z;
      somaColArr[i * 3] = nodeColors[i][0];
      somaColArr[i * 3 + 1] = nodeColors[i][1];
      somaColArr[i * 3 + 2] = nodeColors[i][2];
    }
    somaGeo = new THREE.BufferGeometry();
    somaGeo.setAttribute('position', new THREE.BufferAttribute(somaPosArr, 3));
    somaGeo.setAttribute('color', new THREE.BufferAttribute(somaColArr, 3));
    somaMat = new THREE.PointsMaterial({
      size: 0.25,
      map: glowSprite,
      vertexColors: true,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    });
    somaPoints = new THREE.Points(somaGeo, somaMat);
    brainMeshGroup.add(somaPoints);

    // Traveling Action-Potential Photon Pulses
    const pulsePosArr = new Float32Array(pulseTracts.length * 3);
    const pulseColArr = new Float32Array(pulseTracts.length * 3);
    for (let i = 0; i < pulseTracts.length; i++) {
      pulseColArr[i * 3] = Math.min(1, pulseTracts[i].color[0] * 1.15 + 0.15);
      pulseColArr[i * 3 + 1] = Math.min(1, pulseTracts[i].color[1] * 1.15 + 0.15);
      pulseColArr[i * 3 + 2] = Math.min(1, pulseTracts[i].color[2] * 1.15 + 0.15);
    }
    pulseGeo = new THREE.BufferGeometry();
    pulseGeo.setAttribute('position', new THREE.BufferAttribute(pulsePosArr, 3));
    pulseGeo.setAttribute('color', new THREE.BufferAttribute(pulseColArr, 3));
    pulseMat = new THREE.PointsMaterial({
      size: 0.42,
      map: glowSprite,
      vertexColors: true,
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    });
    pulsePoints = new THREE.Points(pulseGeo, pulseMat);
    brainMeshGroup.add(pulsePoints);
  };

  rebuildGeometry(null);

  return {
    group,
    setMaleCnsData: (payload) => {
      if (payload?.mode3?.nodes?.length && !hasBuiltRealData) {
        rebuildGeometry(payload);
      }
    },
    update: (state, _dt) => {
      group.visible = state.active && state.visibility > 0.01;
      if (!group.visible) return;

      const vis = THREE.MathUtils.clamp(state.visibility, 0, 1);
      const dive = THREE.MathUtils.clamp(state.diveProgress, 0, 1);

      // Gentle slow organic rotation + dive surge
      brainMeshGroup.rotation.y = state.orbitAngleRad * 0.22 + state.timeSec * 0.11;
      brainMeshGroup.rotation.x = Math.sin(state.timeSec * 0.25) * 0.07 + state.pitchRad * 0.18;
      const scaleSurge = 1 + dive * dive * 2.2;
      brainMeshGroup.scale.setScalar(scaleSurge);

      lobeMat.opacity = 0.07 * vis * (1 - dive * 0.65);
      if (webMat) webMat.opacity = (0.19 + dive * 0.28) * vis;
      if (somaMat) somaMat.opacity = 0.72 * vis;
      if (pulseMat) {
        pulseMat.opacity = 0.88 * vis;
        pulseMat.size = 0.42 + dive * 0.68;
      }

      // Advance traveling action potentials along directed axonal curves
      if (pulseGeo && pulseTracts.length > 0) {
        const attr = pulseGeo.getAttribute('position') as THREE.BufferAttribute;
        const arr = attr.array as Float32Array;
        const speedBoost = 1 + dive * 2.8;
        for (let i = 0; i < pulseTracts.length; i++) {
          const tr = pulseTracts[i];
          const t = (state.timeSec * tr.speed * speedBoost + tr.phase) % 1;
          const omt = 1 - t;
          arr[i * 3] = omt * omt * tr.p0.x + 2 * omt * t * tr.ctrl.x + t * t * tr.p1.x;
          arr[i * 3 + 1] = omt * omt * tr.p0.y + 2 * omt * t * tr.ctrl.y + t * t * tr.p1.y;
          arr[i * 3 + 2] = omt * omt * tr.p0.z + 2 * omt * t * tr.ctrl.z + t * t * tr.p1.z;
        }
        attr.needsUpdate = true;
      }
    },
    dispose: () => {
      glowSprite.dispose();
      backdropGeo.dispose();
      backdropMat.dispose();
      centralGeo.dispose();
      opticGeo.dispose();
      lobeMat.dispose();
      somaGeo?.dispose();
      somaMat?.dispose();
      webGeo?.dispose();
      webMat?.dispose();
      pulseGeo?.dispose();
      pulseMat?.dispose();
    },
  };
}
