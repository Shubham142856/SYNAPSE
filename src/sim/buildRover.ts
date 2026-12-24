import * as THREE from 'three';
import type { ProceduralTextureSet } from './textures.ts';
import type { EnvironmentCondition } from '../shared/types.ts';

export interface RoverRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  wheels: THREE.Object3D[];
  frontSteerPivots: THREE.Object3D[];
  rearSteerPivots: THREE.Object3D[];
  lidarTurret: THREE.Object3D;
  mastHead: THREE.Object3D;
  mastCameraAnchor: THREE.Object3D;
  statusBeaconMat: THREE.MeshStandardMaterial;
  headlightConeMat: THREE.MeshBasicMaterial;
  update: (params: {
    dt: number;
    speedMps: number;
    steeringRad: number;
    targetYawLocalRad: number;
    threatLevel: number;
    isEvading: boolean;
    whiskerLeft?: boolean;
    whiskerRight?: boolean;
    showWhiskers?: boolean;
    showVisionCone?: boolean;
    environmentCondition?: EnvironmentCondition;
    accelMps2?: number;
    yawRateRad?: number;
    isBraking?: boolean;
    sampleGroundHeight?: (worldX: number, worldZ: number) => number;
  }) => void;
  dispose: () => void;
}

// Pre-allocated module-scope math helpers (zero GC in per-frame update)
const _wheelWorldA = new THREE.Vector3();
const _wheelWorldB = new THREE.Vector3();
const _wheelWorldC = new THREE.Vector3();
const _dustSpawnLocal = new THREE.Vector3();
const _tempMatrix = new THREE.Matrix4();
const _tempVec = new THREE.Vector3();

/**
 * Builds the next-generation composite 6-wheel Rocker-Bogie SYNAPSE Mars Rover.
 * >85 articulated & layered aerospace sub-components with real-time rocker-bogie
 * terrain articulation, differential bar kinematics, robotic science arm,
 * spiral-spoke titanium chevron wheels, dynamic chassis squat/roll, whip sway,
 * rear brake lightbar, and speed-driven wheel dust wake.
 * Grounded with bottom-center pivot at y = 0 (wheel contact plane).
 * Local +Z is forward, +Y is up, +X is rover-left.
 */
export function buildRoverRig(textures: ProceduralTextureSet): RoverRig {
  const root = new THREE.Group();
  root.name = 'synapse-rover-root';

  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  // === Calibrated Aerospace PBR Material Palette (distinct roughness & metalness contrast) ===
  const ceramicDeckMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      map: textures.roverHullAlbedo,
      bumpMap: textures.roverHullBump,
      bumpScale: 0.025,
      color: 0xeaf0f6,
      roughness: 0.46,
      metalness: 0.14,
      clearcoat: 0.35,
      clearcoatRoughness: 0.28,
    }),
  );
  const ceramicTrimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xdbe2ea,
      roughness: 0.52,
      metalness: 0.14,
    }),
  );
  const kaptonFoilMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.kaptonAlbedo,
      bumpMap: textures.kaptonBump,
      bumpScale: 0.055,
      color: 0xf5c54d,
      roughness: 0.24,
      metalness: 0.92,
    }),
  );
  const darkCarbonMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.roverCarbonAlbedo,
      bumpMap: textures.roverCarbonBump,
      bumpScale: 0.02,
      color: 0x262f3d,
      roughness: 0.62,
      metalness: 0.32,
    }),
  );
  const titaniumMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xb2becb,
      roughness: 0.24,
      metalness: 0.92,
      clearcoat: 0.22,
      anisotropy: 0.6,
    }),
  );
  const darkAnodizedMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x3b4656,
      roughness: 0.38,
      metalness: 0.78,
    }),
  );
  const copperMotorMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xb86f3e,
      roughness: 0.28,
      metalness: 0.88,
    }),
  );
  const wheelTitaniumMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x262b33,
      bumpMap: textures.wheelTreadBump,
      bumpScale: 0.045,
      roughness: 0.58,
      metalness: 0.62,
    }),
  );
  const wheelRimAlloyMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x8f9bad,
      roughness: 0.26,
      metalness: 0.88,
    }),
  );
  const accentOrangeMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xef6c20,
      roughness: 0.36,
      metalness: 0.24,
      clearcoat: 0.5,
      clearcoatRoughness: 0.25,
    }),
  );
  const opticGlassMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x0e4f68,
      roughness: 0.06,
      metalness: 0.12,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      emissive: 0x073b4f,
      emissiveIntensity: 0.65,
    }),
  );
  const laserOpticMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x1e1b4b,
      roughness: 0.05,
      metalness: 0.15,
      clearcoat: 1.0,
      emissive: 0x0891b2,
      emissiveIntensity: 0.95,
    }),
  );
  const smokedGlassMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x0a1929,
      roughness: 0.08,
      metalness: 0.25,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
      clearcoat: 1.0,
    }),
  );
  const lidarRingMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x22d3ee,
      emissive: 0x06b6d4,
      emissiveIntensity: 2.1,
      roughness: 0.18,
      metalness: 0.2,
    }),
  );
  const statusBeaconMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x10b981,
      emissive: 0x10b981,
      emissiveIntensity: 1.8,
      roughness: 0.2,
    }),
  );
  const headlightLensMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xfffbeb,
      emissive: 0xfef3c7,
      emissiveIntensity: 2.4,
      roughness: 0.08,
    }),
  );
  const tailLightMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xdc2626,
      emissiveIntensity: 0.9,
      roughness: 0.2,
    }),
  );
  const rtgGlowMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xd97706,
      emissiveIntensity: 1.25,
      roughness: 0.38,
      metalness: 0.45,
    }),
  );
  const auxSolarMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      map: textures.solarPanelAlbedo,
      color: 0x1e3a5f,
      roughness: 0.18,
      metalness: 0.65,
      clearcoat: 0.85,
      clearcoatRoughness: 0.12,
    }),
  );

  // Soft Ground Contact Shadow Plane (prevents floating appearance)
  const shadowPlane = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(2.85, 3.35)),
    trackMat(
      new THREE.MeshBasicMaterial({
        map: textures.contactShadowAlpha,
        transparent: true,
        depthWrite: false,
        opacity: 0.56,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      }),
    ),
  );
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.y = 0.03;
  root.add(shadowPlane);

  // === 1. SCULPTED AEROSPACE CHASSIS (Beveled Warm Electronics Box + Thermal Deck) ===
  const chassisGroup = new THREE.Group();
  chassisGroup.name = 'rover-chassis-body';
  bodyGroup.add(chassisGroup);

  // Tapered beveled profile for main Warm Electronics Box (extruded along X)
  const webShape = new THREE.Shape();
  webShape.moveTo(-0.86, -0.22); // rear bottom
  webShape.lineTo(0.76, -0.22);  // front bottom
  webShape.lineTo(0.94, -0.06);  // angled belly bow
  webShape.lineTo(0.92, 0.18);   // nose upper face
  webShape.lineTo(0.72, 0.25);   // front deck chamfer
  webShape.lineTo(-0.76, 0.25);  // rear deck chamfer
  webShape.lineTo(-0.92, 0.14);  // rear slope
  webShape.lineTo(-0.94, -0.08); // rear apron
  webShape.closePath();

  const webGeo = trackGeo(
    new THREE.ExtrudeGeometry(webShape, {
      depth: 1.04,
      bevelEnabled: true,
      bevelThickness: 0.035,
      bevelSize: 0.03,
      bevelSegments: 2,
    }),
  );
  // Rotate so profile X aligns with +Z forward and extrusion depth centers on X=0
  webGeo.translate(0, 0, -0.52);
  webGeo.rotateY(-Math.PI / 2);

  const webHull = new THREE.Mesh(webGeo, kaptonFoilMat);
  webHull.position.set(0, 0.82, 0.02);
  webHull.castShadow = true;
  webHull.receiveShadow = true;
  chassisGroup.add(webHull);

  // Heavy Carbon-Fiber Armored Belly Skid Plate with Cross Ribs
  const skidShape = new THREE.Shape();
  skidShape.moveTo(-0.84, -0.055);
  skidShape.lineTo(0.78, -0.055);
  skidShape.lineTo(0.95, 0.065);
  skidShape.lineTo(-0.92, 0.065);
  skidShape.closePath();
  const skidGeo = trackGeo(
    new THREE.ExtrudeGeometry(skidShape, {
      depth: 1.12,
      bevelEnabled: true,
      bevelThickness: 0.02,
      bevelSize: 0.02,
      bevelSegments: 1,
    }),
  );
  skidGeo.translate(0, 0, -0.56);
  skidGeo.rotateY(-Math.PI / 2);
  const skidMesh = new THREE.Mesh(skidGeo, darkCarbonMat);
  skidMesh.position.set(0, 0.56, 0.02);
  skidMesh.castShadow = true;
  skidMesh.receiveShadow = true;
  chassisGroup.add(skidMesh);

  // Side Titanium Frame Spars + Protective Structural Side Pods (Heat-Exchanger Louvers)
  for (const side of [-1, 1]) {
    // Upper anodized chassis bumper rail
    const railCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.61, 1.07, -0.82),
      new THREE.Vector3(side * 0.63, 1.08, -0.35),
      new THREE.Vector3(side * 0.63, 1.08, 0.45),
      new THREE.Vector3(side * 0.58, 1.01, 0.88),
    ]);
    const railTube = new THREE.Mesh(trackGeo(new THREE.TubeGeometry(railCurve, 18, 0.028, 8, false)), accentOrangeMat);
    railTube.castShadow = true;
    chassisGroup.add(railTube);

    // Side structural armor cheek plate
    const cheek = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.08, 0.24, 1.24)), darkAnodizedMat);
    cheek.position.set(side * 0.58, 0.78, -0.02);
    cheek.castShadow = true;
    chassisGroup.add(cheek);

    // 6 Angled thermal radiator louver fins recessed on each flank
    const louverGeo = trackGeo(new THREE.BoxGeometry(0.04, 0.018, 0.14));
    for (let li = 0; li < 6; li++) {
      const fin = new THREE.Mesh(louverGeo, titaniumMat);
      fin.position.set(side * 0.625, 0.78, -0.44 + li * 0.17);
      fin.rotation.y = side * 0.35;
      chassisGroup.add(fin);
    }

    // Rear recovery / skycrane bridle lug rings
    const lug = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.048, 0.014, 8, 14)), accentOrangeMat);
    lug.position.set(side * 0.56, 1.13, -0.78);
    lug.rotation.y = Math.PI / 2;
    chassisGroup.add(lug);

    // Front skycrane bridle lug rings
    const fLug = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.045, 0.013, 8, 14)), accentOrangeMat);
    fLug.position.set(side * 0.53, 1.08, 0.76);
    fLug.rotation.y = Math.PI / 2;
    chassisGroup.add(fLug);
  }

  // Sculpted White Ceramic Thermal Top Deck (UV-mapped with SYNAPSE stencil, seams & rivets)
  const topDeck = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.22, 0.085, 1.62)), ceramicDeckMat);
  topDeck.position.set(0, 1.105, -0.01);
  topDeck.castShadow = true;
  topDeck.receiveShadow = true;
  chassisGroup.add(topDeck);

  // Raised Front Avionics Deck Wing & Recessed Side Solar Trickle Wings
  const frontAvionicsPlate = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.06, 0.055, 0.44)), ceramicTrimMat);
  frontAvionicsPlate.position.set(0, 1.16, 0.52);
  frontAvionicsPlate.castShadow = true;
  chassisGroup.add(frontAvionicsPlate);

  for (const side of [-1, 1]) {
    const trickleFrame = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.28, 0.025, 0.78)), darkAnodizedMat);
    trickleFrame.position.set(side * 0.43, 1.158, -0.18);
    trickleFrame.rotation.z = -side * 0.08;
    chassisGroup.add(trickleFrame);

    const trickleCell = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.24, 0.72)), auxSolarMat);
    trickleCell.rotation.x = -Math.PI / 2;
    trickleCell.rotation.y = side * 0.08;
    trickleCell.position.set(side * 0.43, 1.174, -0.18);
    chassisGroup.add(trickleCell);
  }

  // Sloped Sculpted Nose Cowling + Titanium Skid Guard Bumper
  const noseCowl = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.02, 0.19, 0.34)), ceramicTrimMat);
  noseCowl.position.set(0, 0.94, 0.92);
  noseCowl.rotation.x = 0.38;
  noseCowl.castShadow = true;
  chassisGroup.add(noseCowl);

  const bumperCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.56, 0.76, 0.94),
    new THREE.Vector3(-0.42, 0.69, 1.12),
    new THREE.Vector3(0.42, 0.69, 1.12),
    new THREE.Vector3(0.56, 0.76, 0.94),
  ]);
  const frontBumper = new THREE.Mesh(trackGeo(new THREE.TubeGeometry(bumperCurve, 16, 0.024, 8, false)), titaniumMat);
  frontBumper.castShadow = true;
  chassisGroup.add(frontBumper);

  // Instanced Stainless Fastener Bolts across Top Deck & Front Cowl (20 bolts, 1 draw call!)
  const boltGeo = trackGeo(new THREE.CylinderGeometry(0.014, 0.014, 0.02, 6));
  const boltPositions: Array<[number, number, number]> = [];
  for (const sx of [-0.56, 0.56]) {
    for (let bz = -0.72; bz <= 0.68; bz += 0.35) {
      boltPositions.push([sx, 1.15, bz]);
    }
  }
  for (const bx of [-0.36, -0.18, 0, 0.18, 0.36]) {
    boltPositions.push([bx, 1.15, -0.76]);
    boltPositions.push([bx, 1.19, 0.68]);
  }
  const boltInst = new THREE.InstancedMesh(boltGeo, titaniumMat, boltPositions.length);
  boltPositions.forEach(([bx, by, bz], idx) => {
    _tempMatrix.makeTranslation(bx, by, bz);
    boltInst.setMatrixAt(idx, _tempMatrix);
  });
  boltInst.instanceMatrix.needsUpdate = true;
  boltInst.computeBoundingSphere();
  chassisGroup.add(boltInst);

  // Dual Forward Projector Headlights + Central LED Flood Lightbar + Stereo Hazcams
  const lightBarLens = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.32, 0.032, 0.04)), headlightLensMat);
  lightBarLens.position.set(0, 1.03, 1.02);
  chassisGroup.add(lightBarLens);

  const lightBarHousing = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.36, 0.056, 0.06)), darkAnodizedMat);
  lightBarHousing.position.set(0, 1.03, 0.995);
  chassisGroup.add(lightBarHousing);

  for (const side of [-1, 1]) {
    const lampPod = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.18, 0.11, 0.15)), darkCarbonMat);
    lampPod.position.set(side * 0.39, 0.91, 1.01);
    lampPod.castShadow = true;
    chassisGroup.add(lampPod);

    const lampRing = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.052, 0.052, 0.035, 16)), titaniumMat);
    lampRing.rotation.x = Math.PI / 2;
    lampRing.position.set(side * 0.39, 0.91, 1.08);
    chassisGroup.add(lampRing);

    const lens = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.041, 0.041, 0.038, 16)), headlightLensMat);
    lens.rotation.x = Math.PI / 2;
    lens.position.set(side * 0.39, 0.91, 1.086);
    chassisGroup.add(lens);

    // Front Hazcam Optic Barrel
    const hazBezel = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.042, 0.048, 0.06, 12)), darkAnodizedMat);
    hazBezel.rotation.x = Math.PI / 2;
    hazBezel.position.set(side * 0.16, 0.85, 1.02);
    chassisGroup.add(hazBezel);

    const hazcam = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.03, 0.034, 0.068, 12)), opticGlassMat);
    hazcam.rotation.x = Math.PI / 2;
    hazcam.position.set(side * 0.16, 0.85, 1.026);
    chassisGroup.add(hazcam);
  }

  // Rear Brake / Hazard Telemetry Lightbar (brightens crimson on brake/reverse/evasion!)
  const rearLightHousing = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.84, 0.075, 0.07)), darkAnodizedMat);
  rearLightHousing.position.set(0, 1.03, -0.84);
  chassisGroup.add(rearLightHousing);

  const rearLightStrip = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.76, 0.038, 0.04)), tailLightMat);
  rearLightStrip.position.set(0, 1.03, -0.865);
  chassisGroup.add(rearLightStrip);

  // Real Forward SpotLights + Volumetric Headlight Cones (adaptive for Night / Dust / Glare)
  const headlightConeMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xfef3c7,
      transparent: true,
      opacity: 0.055,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    }),
  );
  const coneGeo = trackGeo(new THREE.ConeGeometry(1.22, 6.6, 16, 1, true));
  const headSpotLights: THREE.SpotLight[] = [];
  for (const side of [-1, 1]) {
    const cone = new THREE.Mesh(coneGeo, headlightConeMat);
    cone.rotation.x = -Math.PI / 2 + 0.16;
    cone.position.set(side * 0.39, 0.46, 4.28);
    chassisGroup.add(cone);

    const spot = new THREE.SpotLight(0xfff5d6, 1.2, 32, Math.PI * 0.25, 0.45, 1.35);
    spot.position.set(side * 0.39, 0.92, 1.15);
    spot.castShadow = false;
    const spotTarget = new THREE.Object3D();
    spotTarget.position.set(side * 0.55, -0.35, 13.5);
    chassisGroup.add(spotTarget);
    spot.target = spotTarget;
    chassisGroup.add(spot);
    headSpotLights.push(spot);
  }

  // === 1B. DYNAMIC 3-AXIS ROBOTIC INSTRUMENT ARM (Front Bow Turret) ===
  const armMount = new THREE.Group();
  armMount.position.set(-0.28, 0.78, 1.04);
  chassisGroup.add(armMount);

  const armBaseDrum = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.085, 0.095, 0.09, 14)), darkAnodizedMat);
  armBaseDrum.rotation.x = Math.PI / 2;
  armMount.add(armBaseDrum);

  const armShoulder = new THREE.Group();
  armShoulder.position.set(0, 0, 0.07);
  armMount.add(armShoulder);

  const shoulderJoint = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.06, 0.06, 0.1, 12)), copperMotorMat);
  shoulderJoint.rotation.z = Math.PI / 2;
  armShoulder.add(shoulderJoint);

  // Upper boom (twin side rails forming aerospace truss)
  const upperBoomGroup = new THREE.Group();
  armShoulder.add(upperBoomGroup);
  for (const sx of [-0.032, 0.032]) {
    const rail = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.02, 0.048, 0.48)), ceramicTrimMat);
    rail.position.set(sx, 0, 0.24);
    rail.castShadow = true;
    upperBoomGroup.add(rail);
  }
  const elbowJointGroup = new THREE.Group();
  elbowJointGroup.position.set(0, 0, 0.48);
  upperBoomGroup.add(elbowJointGroup);

  const elbowDrum = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.052, 0.052, 0.095, 12)), darkAnodizedMat);
  elbowDrum.rotation.z = Math.PI / 2;
  elbowJointGroup.add(elbowDrum);

  const elbowCap = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.032, 0.032, 0.105, 12)), accentOrangeMat);
  elbowCap.rotation.z = Math.PI / 2;
  elbowJointGroup.add(elbowCap);

  // Forearm boom + flexible dark umbilical cable
  const forearm = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.052, 0.045, 0.42)), titaniumMat);
  forearm.position.set(0, 0, 0.21);
  forearm.castShadow = true;
  elbowJointGroup.add(forearm);

  const armCableCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.035, 0.035, 0.02),
    new THREE.Vector3(0.045, 0.068, 0.22),
    new THREE.Vector3(0.032, 0.03, 0.42),
  ]);
  const armCable = new THREE.Mesh(trackGeo(new THREE.TubeGeometry(armCableCurve, 12, 0.009, 6, false)), darkCarbonMat);
  elbowJointGroup.add(armCable);

  // Science Turret Head (3-axis rotary drum with macro lens, percussive drill, prongs)
  const turretGroup = new THREE.Group();
  turretGroup.position.set(0, 0, 0.44);
  elbowJointGroup.add(turretGroup);

  const turretCore = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.088, 0.072, 0.11, 8)), darkAnodizedMat);
  turretCore.rotation.x = Math.PI / 2;
  turretGroup.add(turretCore);

  const drillBarrel = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.024, 0.03, 0.13, 10)), titaniumMat);
  drillBarrel.position.set(0.05, 0.02, 0.07);
  drillBarrel.rotation.x = Math.PI / 2;
  turretGroup.add(drillBarrel);

  const macroLens = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.028, 0.028, 0.06, 12)), opticGlassMat);
  macroLens.position.set(-0.048, 0.02, 0.065);
  macroLens.rotation.x = Math.PI / 2;
  turretGroup.add(macroLens);

  const turretTipLed = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.016, 8, 8)), lidarRingMat);
  turretTipLed.position.set(0, -0.05, 0.068);
  turretGroup.add(turretTipLed);

  // === 1C. DUAL TACTILE / OPTICAL WHISKERS (Preserved Bio-Inspired Sensors) ===
  const whiskerLeftTipMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x22d3ee,
      emissive: 0x22d3ee,
      emissiveIntensity: 1.9,
      roughness: 0.2,
    }),
  );
  const whiskerRightTipMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x22d3ee,
      emissive: 0x22d3ee,
      emissiveIntensity: 1.9,
      roughness: 0.2,
    }),
  );
  const whiskerLeftBeamMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.68,
    }),
  );
  const whiskerRightBeamMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.68,
    }),
  );

  const buildWhisker = (
    side: 1 | -1,
    tipMat: THREE.MeshStandardMaterial,
    beamMat: THREE.MeshBasicMaterial,
  ): THREE.Group => {
    const wg = new THREE.Group();
    wg.position.set(side * 0.56, 0.66, 0.94);

    const hub = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.04, 0.048, 0.08, 10)), titaniumMat);
    hub.rotation.z = Math.PI / 2;
    wg.add(hub);

    const rod = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.01, 0.018, 1.15, 8)), darkCarbonMat);
    rod.rotation.x = Math.PI / 2;
    rod.rotation.z = -side * 0.38;
    rod.position.set(side * 0.21, -0.06, 0.52);
    wg.add(rod);

    const rod2 = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.008, 0.013, 0.88, 8)), beamMat);
    rod2.rotation.x = Math.PI / 2;
    rod2.rotation.z = -side * 0.54;
    rod2.position.set(side * 0.23, -0.14, 0.37);
    wg.add(rod2);

    const tip = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.036, 10, 10)), tipMat);
    tip.position.set(side * 0.42, -0.09, 1.04);
    wg.add(tip);

    return wg;
  };

  const whiskerLeftGroup = buildWhisker(1, whiskerLeftTipMat, whiskerLeftBeamMat);
  const whiskerRightGroup = buildWhisker(-1, whiskerRightTipMat, whiskerRightBeamMat);
  chassisGroup.add(whiskerLeftGroup);
  chassisGroup.add(whiskerRightGroup);

  // === 1D. STEREO / LPLC2 LOOMING VISION FRUSTUM CONE ===
  const visionConeMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x06b6d4,
      transparent: true,
      opacity: 0.13,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    }),
  );
  const visionConeWireMat = trackMat(
    new THREE.LineBasicMaterial({
      color: 0x22d3ee,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    }),
  );
  const visionFrustumGeo = trackGeo(new THREE.ConeGeometry(3.4, 8.2, 4, 1, true));
  visionFrustumGeo.rotateY(Math.PI / 4);
  const visionConeGroup = new THREE.Group();
  visionConeGroup.position.set(0, 1.48, 0.72);
  const visionConeMesh = new THREE.Mesh(visionFrustumGeo, visionConeMat);
  visionConeMesh.rotation.x = -Math.PI / 2 + 0.18;
  visionConeMesh.scale.set(1.25, 1.0, 0.48);
  visionConeMesh.position.set(0, -0.45, 4.1);
  visionConeGroup.add(visionConeMesh);

  const visionEdgesGeo = trackGeo(new THREE.EdgesGeometry(visionFrustumGeo));
  const visionWire = new THREE.LineSegments(visionEdgesGeo, visionConeWireMat);
  visionWire.rotation.copy(visionConeMesh.rotation);
  visionWire.scale.copy(visionConeMesh.scale);
  visionWire.position.copy(visionConeMesh.position);
  visionConeGroup.add(visionWire);
  chassisGroup.add(visionConeGroup);

  // === 2. REAR MMRTG RADIOISOTOPE GENERATOR + ROLL-CAGE + UMBILICAL CABLES ===
  const rtgGroup = new THREE.Group();
  rtgGroup.position.set(0, 1.0, -1.08);
  rtgGroup.rotation.x = -0.38;
  chassisGroup.add(rtgGroup);

  const rtgCore = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.185, 0.225, 0.76, 18)), darkAnodizedMat);
  rtgCore.rotation.x = Math.PI / 2;
  rtgCore.castShadow = true;
  rtgGroup.add(rtgCore);

  const rtgCap = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.13, 0.19, 0.08, 16)), titaniumMat);
  rtgCap.rotation.x = Math.PI / 2;
  rtgCap.position.z = -0.4;
  rtgGroup.add(rtgCap);

  // Glowing thermal radiator ceramic rings
  for (const rz of [-0.22, 0.02, 0.22]) {
    const ring = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.205, 0.215, 0.048, 16)), rtgGlowMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.z = rz;
    rtgGroup.add(ring);
  }

  // 8 Tapered Radial Cooling Fins on MMRTG
  const finGeo = trackGeo(new THREE.BoxGeometry(0.028, 0.19, 0.68));
  for (let i = 0; i < 8; i++) {
    const fin = new THREE.Mesh(finGeo, titaniumMat);
    const angle = (i / 8) * Math.PI * 2;
    fin.position.set(Math.cos(angle) * 0.25, Math.sin(angle) * 0.25, 0);
    fin.rotation.z = angle + Math.PI / 2;
    fin.castShadow = true;
    rtgGroup.add(fin);
  }

  // Tubular titanium protective guard cage around MMRTG
  const cageLoop = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.34, -0.06, 0.34),
    new THREE.Vector3(-0.36, 0.28, -0.26),
    new THREE.Vector3(0, 0.36, -0.46),
    new THREE.Vector3(0.36, 0.28, -0.26),
    new THREE.Vector3(0.34, -0.06, 0.34),
  ]);
  const rtgCage = new THREE.Mesh(trackGeo(new THREE.TubeGeometry(cageLoop, 24, 0.018, 8, false)), titaniumMat);
  rtgCage.castShadow = true;
  rtgGroup.add(rtgCage);

  // Braided Gold Power Umbilical Cables connecting MMRTG -> Warm Electronics Box
  for (const side of [-1, 1]) {
    const cableCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.22, 0.9, -0.96),
      new THREE.Vector3(side * 0.36, 0.94, -0.88),
      new THREE.Vector3(side * 0.34, 1.06, -0.74),
    ]);
    const cable = new THREE.Mesh(trackGeo(new THREE.TubeGeometry(cableCurve, 12, 0.016, 8, false)), kaptonFoilMat);
    chassisGroup.add(cable);
  }

  // === 3. STEERABLE 2-AXIS HIGH-GAIN PARABOLIC DISH + UHF HELIX + DYNAMIC WHIP ===
  const dishPoints = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.11, 0.016),
    new THREE.Vector2(0.24, 0.062),
    new THREE.Vector2(0.35, 0.135),
    new THREE.Vector2(0.36, 0.14),
    new THREE.Vector2(0.24, 0.072),
    new THREE.Vector2(0.0, 0.016),
  ];
  const dishGeo = trackGeo(new THREE.LatheGeometry(dishPoints, 24));
  const dishStem = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.032, 0.048, 0.28, 12)), darkAnodizedMat);
  dishStem.position.set(-0.37, 1.24, -0.46);
  chassisGroup.add(dishStem);

  const dishGimbal = new THREE.Group();
  dishGimbal.position.set(-0.37, 1.38, -0.46);
  chassisGroup.add(dishGimbal);

  const dishGroup = new THREE.Group();
  dishGroup.rotation.x = -0.46;
  dishGroup.rotation.z = 0.22;
  dishGimbal.add(dishGroup);

  const dishMesh = new THREE.Mesh(dishGeo, ceramicTrimMat);
  dishMesh.castShadow = true;
  dishGroup.add(dishMesh);

  // Orange edge trim ring on high-gain antenna
  const dishRim = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.352, 0.012, 8, 24)), accentOrangeMat);
  dishRim.rotation.x = Math.PI / 2;
  dishRim.position.y = 0.136;
  dishGroup.add(dishRim);

  // Tripod feed struts converging on feedhorn
  for (let s = 0; s < 3; s++) {
    const a = (s / 3) * Math.PI * 2;
    const strutCurve = new THREE.LineCurve3(
      new THREE.Vector3(Math.cos(a) * 0.28, 0.09, Math.sin(a) * 0.28),
      new THREE.Vector3(0, 0.24, 0),
    );
    const strut = new THREE.Mesh(trackGeo(new THREE.TubeGeometry(strutCurve, 4, 0.008, 6, false)), titaniumMat);
    dishGroup.add(strut);
  }
  const feedhorn = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.028, 0.018, 0.06, 10)), copperMotorMat);
  feedhorn.position.y = 0.245;
  dishGroup.add(feedhorn);

  // UHF Helical Antenna on rear-left
  const uhfHelixBase = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.048, 0.06, 0.08, 12)), darkAnodizedMat);
  uhfHelixBase.position.set(0.36, 1.19, -0.58);
  chassisGroup.add(uhfHelixBase);

  const uhfHelixBody = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.036, 0.038, 0.34, 12)), ceramicTrimMat);
  uhfHelixBody.position.set(0.36, 1.38, -0.58);
  uhfHelixBody.castShadow = true;
  chassisGroup.add(uhfHelixBody);

  // Dynamic Swaying Telemetry Whip + Static Status Beacon
  const whipPivot = new THREE.Group();
  whipPivot.position.set(0.47, 1.16, -0.68);
  chassisGroup.add(whipPivot);

  const whipSpring = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.028, 0.032, 0.08, 10)), darkAnodizedMat);
  whipSpring.position.y = 0.04;
  whipPivot.add(whipSpring);

  const uhfWhip = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.009, 0.015, 0.86, 8)), titaniumMat);
  uhfWhip.position.y = 0.48;
  whipPivot.add(uhfWhip);

  const statusBeacon = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.048, 12, 12)), statusBeaconMat);
  statusBeacon.position.y = 0.92;
  whipPivot.add(statusBeacon);

  // === 4. SCULPTED SUPERCAM REMOTE SENSING MAST (RSM) & 360° COOLING-FINNED LIDAR ===
  const mastBaseCollar = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.11, 0.145, 0.11, 16)), darkAnodizedMat);
  mastBaseCollar.position.set(0.24, 1.22, 0.44);
  chassisGroup.add(mastBaseCollar);

  const mastPost = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.048, 0.062, 0.72, 14)), titaniumMat);
  mastPost.position.set(0.24, 1.6, 0.44);
  mastPost.castShadow = true;
  chassisGroup.add(mastPost);

  // Helical ribbed cable harness spiraling up the sensor mast
  const mastCablePts: THREE.Vector3[] = [];
  for (let i = 0; i <= 16; i++) {
    const t = i / 16;
    const ang = t * Math.PI * 3.2;
    mastCablePts.push(new THREE.Vector3(0.24 + Math.cos(ang) * 0.064, 1.28 + t * 0.62, 0.44 + Math.sin(ang) * 0.064));
  }
  const mastCable = new THREE.Mesh(
    trackGeo(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(mastCablePts), 24, 0.012, 6, false)),
    darkCarbonMat,
  );
  chassisGroup.add(mastCable);

  // Environmental Wind & Temperature Boom (MEDA-style sensor fin on mid mast)
  const medaBoom = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.18, 0.032, 0.05)), accentOrangeMat);
  medaBoom.position.set(0.36, 1.56, 0.44);
  chassisGroup.add(medaBoom);

  const medaPod = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.022, 0.022, 0.12, 10)), ceramicTrimMat);
  medaPod.position.set(0.45, 1.56, 0.44);
  chassisGroup.add(medaPod);

  // Articulated Pan-Tilt SuperCam Vision Head
  const mastHead = new THREE.Group();
  mastHead.position.set(0.24, 1.98, 0.44);
  chassisGroup.add(mastHead);

  // Pan-tilt yoke base
  const mastYoke = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.088, 0.072, 0.09, 14)), darkAnodizedMat);
  mastYoke.position.y = -0.1;
  mastHead.add(mastYoke);

  const headTiltGroup = new THREE.Group();
  mastHead.add(headTiltGroup);

  // Sculpted beveled housing for SuperCam optical head
  const headShape = new THREE.Shape();
  headShape.moveTo(-0.24, -0.09);
  headShape.lineTo(0.24, -0.09);
  headShape.lineTo(0.28, 0.0);
  headShape.lineTo(0.22, 0.095);
  headShape.lineTo(-0.22, 0.095);
  headShape.lineTo(-0.28, 0.0);
  headShape.closePath();

  const headGeo = trackGeo(
    new THREE.ExtrudeGeometry(headShape, {
      depth: 0.24,
      bevelEnabled: true,
      bevelThickness: 0.022,
      bevelSize: 0.018,
      bevelSegments: 2,
    }),
  );
  headGeo.translate(0, 0, -0.12);
  const headHousing = new THREE.Mesh(headGeo, ceramicTrimMat);
  headHousing.castShadow = true;
  headTiltGroup.add(headHousing);

  // Dark optical visor recess across front face
  const headVisor = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.46, 0.12, 0.045)), darkCarbonMat);
  headVisor.position.set(0, 0.0, 0.13);
  headTiltGroup.add(headVisor);

  // Orange top crown accent brow
  const headBrow = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.44, 0.024, 0.12)), accentOrangeMat);
  headBrow.position.set(0, 0.112, 0.08);
  headTiltGroup.add(headBrow);

  // Dual Stereo NavCam Lenses + Central Oversized SuperCam Laser Optic
  for (const side of [-1, 1]) {
    const bezel = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.052, 0.056, 0.06, 16)), titaniumMat);
    bezel.rotation.x = Math.PI / 2;
    bezel.position.set(side * 0.155, 0.0, 0.15);
    headTiltGroup.add(bezel);

    const glass = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.038, 0.038, 0.068, 16)), opticGlassMat);
    glass.rotation.x = Math.PI / 2;
    glass.position.set(side * 0.155, 0.0, 0.154);
    headTiltGroup.add(glass);
  }

  const laserBezel = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.064, 0.068, 0.075, 18)), darkAnodizedMat);
  laserBezel.rotation.x = Math.PI / 2;
  laserBezel.position.set(0, 0.005, 0.158);
  headTiltGroup.add(laserBezel);

  const laserGlass = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.046, 0.046, 0.082, 18)), laserOpticMat);
  laserGlass.rotation.x = Math.PI / 2;
  laserGlass.position.set(0, 0.005, 0.162);
  headTiltGroup.add(laserGlass);

  // First-person mast camera anchor
  const mastCameraAnchor = new THREE.Object3D();
  mastCameraAnchor.position.set(0, 0.06, 0.24);
  headTiltGroup.add(mastCameraAnchor);

  // Elevated Spinning 360° Solid-State/Mechanical LiDAR Puck with Cooling Fins & Inner Mirror Drum
  const lidarNeck = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.052, 0.062, 0.07, 14)), darkAnodizedMat);
  lidarNeck.position.set(0, 0.14, 0);
  headTiltGroup.add(lidarNeck);

  const lidarPuckBase = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.105, 0.112, 0.036, 20)), titaniumMat);
  lidarPuckBase.position.set(0, 0.185, 0);
  headTiltGroup.add(lidarPuckBase);

  // Smoked translucent outer optical shroud
  const lidarShroud = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.102, 0.102, 0.075, 20)), smokedGlassMat);
  lidarShroud.position.set(0, 0.24, 0);
  lidarShroud.renderOrder = 2;
  headTiltGroup.add(lidarShroud);

  // Spinning inner LiDAR turret + cyan scan ring
  const lidarTurret = new THREE.Group();
  lidarTurret.position.set(0, 0.24, 0);
  headTiltGroup.add(lidarTurret);

  const mirrorDrum = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.11, 0.052, 0.035)), titaniumMat);
  lidarTurret.add(mirrorDrum);

  const lidarBeamGlow = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.088, 0.088, 0.022, 18)), lidarRingMat);
  lidarTurret.add(lidarBeamGlow);

  const lidarCap = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.098, 0.106, 0.036, 20)), darkCarbonMat);
  lidarCap.position.set(0, 0.295, 0);
  headTiltGroup.add(lidarCap);

  // === 5. ARTICULATED 6-WHEEL ROCKER-BOGIE SUSPENSION & DIFFERENTIAL BAR ===
  const wheels: THREE.Object3D[] = [];
  const frontSteerPivots: THREE.Object3D[] = [];
  const rearSteerPivots: THREE.Object3D[] = [];

  const wheelRadius = 0.295;
  const wheelWidth = 0.24;
  const axleX = 0.87;
  const frontZ = 0.86;
  const midZ = 0.02;
  const rearZ = -0.86;

  // Main Rocker Pivot coordinates (attached directly to bodyGroup chassis flanks)
  const rockerPivotX = 0.65;
  const rockerPivotY = 0.68;
  const rockerPivotZ = 0.08;

  // Bogie Pivot relative to Rocker Pivot
  const bogieLocalY = -0.14;
  const bogieLocalZ = -0.5;

  // Working Overhead Differential Bar on Top Deck (links left & right rockers mechanically!)
  const diffPivot = new THREE.Group();
  diffPivot.position.set(0, 1.18, -0.05);
  bodyGroup.add(diffPivot);

  const diffMountHub = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.055, 0.068, 0.08, 12)), darkAnodizedMat);
  diffPivot.add(diffMountHub);

  const diffCrossBar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.18, 0.036, 0.058)), titaniumMat);
  diffCrossBar.position.y = 0.035;
  diffCrossBar.castShadow = true;
  diffPivot.add(diffCrossBar);

  const diffCenterCap = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.042, 0.042, 0.06, 12)), accentOrangeMat);
  diffCenterCap.position.y = 0.048;
  diffPivot.add(diffCenterCap);

  // Shared Wheel Geometries (milled titanium tire + spiral spokes + grouser cleats)
  const wheelTireGeo = trackGeo(new THREE.CylinderGeometry(wheelRadius, wheelRadius, wheelWidth, 24));
  const wheelInnerRimGeo = trackGeo(new THREE.CylinderGeometry(wheelRadius * 0.82, wheelRadius * 0.82, wheelWidth * 0.62, 20));
  const wheelHubGeo = trackGeo(new THREE.CylinderGeometry(wheelRadius * 0.34, wheelRadius * 0.34, wheelWidth + 0.03, 16));
  const wheelEndCapGeo = trackGeo(new THREE.CylinderGeometry(wheelRadius * 0.22, wheelRadius * 0.24, wheelWidth + 0.06, 12));
  const spokeGeo = trackGeo(new THREE.BoxGeometry(wheelWidth * 0.32, wheelRadius * 0.56, 0.028));
  const grouserGeo = trackGeo(new THREE.BoxGeometry(0.024, wheelWidth * 0.48, 0.038));

  const createWheelAssembly = (): THREE.Group => {
    const wheelGroup = new THREE.Group();

    const tire = new THREE.Mesh(wheelTireGeo, wheelTitaniumMat);
    tire.rotation.z = Math.PI / 2;
    tire.castShadow = true;
    tire.receiveShadow = true;
    wheelGroup.add(tire);

    const innerRim = new THREE.Mesh(wheelInnerRimGeo, wheelRimAlloyMat);
    innerRim.rotation.z = Math.PI / 2;
    wheelGroup.add(innerRim);

    const hub = new THREE.Mesh(wheelHubGeo, darkAnodizedMat);
    hub.rotation.z = Math.PI / 2;
    wheelGroup.add(hub);

    const endCap = new THREE.Mesh(wheelEndCapGeo, kaptonFoilMat);
    endCap.rotation.z = Math.PI / 2;
    wheelGroup.add(endCap);

    // 6 Angled Titanium Flex Spokes (signature NASA Perseverance silhouette)
    for (let s = 0; s < 6; s++) {
      const a = (s / 6) * Math.PI * 2;
      const spoke = new THREE.Mesh(spokeGeo, titaniumMat);
      const rMid = wheelRadius * 0.54;
      spoke.position.set(0, Math.sin(a) * rMid, Math.cos(a) * rMid);
      spoke.rotation.x = -(a + 0.32);
      wheelGroup.add(spoke);
    }

    // 14 Alternating Chevron Aluminum Grouser Cleats around tire circumference
    const grouserCount = 14;
    const grouserInst = new THREE.InstancedMesh(grouserGeo, titaniumMat, grouserCount * 2);
    let idx = 0;
    const qX = new THREE.Quaternion();
    const qYaw = new THREE.Quaternion();
    const qZ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2);
    for (let g = 0; g < grouserCount; g++) {
      const a = (g / grouserCount) * Math.PI * 2;
      const gy = Math.sin(a) * (wheelRadius + 0.004);
      const gz = Math.cos(a) * (wheelRadius + 0.004);
      for (const half of [-1, 1]) {
        qX.setFromAxisAngle(new THREE.Vector3(1, 0, 0), -a);
        qYaw.setFromAxisAngle(new THREE.Vector3(0, 1, 0), half * 0.35);
        _tempVec.set(half * wheelWidth * 0.24, gy, gz);
        qX.multiply(qZ).multiply(qYaw);
        _tempMatrix.compose(_tempVec, qX, new THREE.Vector3(1, 1, 1));
        grouserInst.setMatrixAt(idx++, _tempMatrix);
      }
    }
    grouserInst.instanceMatrix.needsUpdate = true;
    grouserInst.computeBoundingSphere();
    wheelGroup.add(grouserInst);

    return wheelGroup;
  };

  const makeLinkTube = (p1: THREE.Vector3, p2: THREE.Vector3, radius: number, mat: THREE.Material) => {
    const curve = new THREE.LineCurve3(p1, p2);
    const mesh = new THREE.Mesh(trackGeo(new THREE.TubeGeometry(curve, 2, radius, 8, false)), mat);
    mesh.castShadow = true;
    return mesh;
  };

  const buildWheelStation = (
    parent: THREE.Object3D,
    side: 1 | -1,
    localPos: THREE.Vector3,
    steerable: boolean,
  ): { steerPivot: THREE.Object3D; wheel: THREE.Object3D } => {
    const steerPivot = new THREE.Group();
    steerPivot.position.copy(localPos);
    parent.add(steerPivot);

    // Steering actuator motor canister perched cleanly above knuckle
    if (steerable) {
      const motorCan = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.056, 0.06, 0.14, 12)), darkAnodizedMat);
      motorCan.position.set(-side * 0.11, 0.25, 0);
      motorCan.castShadow = true;
      steerPivot.add(motorCan);

      const motorCap = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.044, 0.044, 0.04, 12)), copperMotorMat);
      motorCap.position.set(-side * 0.11, 0.33, 0);
      steerPivot.add(motorCap);
    }

    // Bent Yoke Knuckle Fork connecting strut -> wheel hub
    const knuckleLeg = makeLinkTube(
      new THREE.Vector3(-side * 0.11, 0.21, 0),
      new THREE.Vector3(-side * 0.14, 0.06, 0),
      0.032,
      titaniumMat,
    );
    steerPivot.add(knuckleLeg);

    const axleStub = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.032, 0.036, 0.2, 12)), darkAnodizedMat);
    axleStub.rotation.z = Math.PI / 2;
    axleStub.position.set(-side * 0.07, 0, 0);
    steerPivot.add(axleStub);

    // Braided wheel power flex conduit loop
    const conduitCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-side * 0.12, 0.22, -0.02),
      new THREE.Vector3(-side * 0.2, 0.12, -0.09),
      new THREE.Vector3(-side * 0.14, 0.02, -0.03),
    ]);
    const conduit = new THREE.Mesh(trackGeo(new THREE.TubeGeometry(conduitCurve, 10, 0.011, 6, false)), darkCarbonMat);
    steerPivot.add(conduit);

    const wheel = createWheelAssembly();
    steerPivot.add(wheel);
    return { steerPivot, wheel };
  };

  interface SuspensionSide {
    side: 1 | -1;
    rockerGroup: THREE.Group;
    bogieGroup: THREE.Group;
    frontStation: THREE.Object3D;
    midStation: THREE.Object3D;
    rearStation: THREE.Object3D;
  }

  const suspensionSides: SuspensionSide[] = [];

  for (const side of [-1, 1] as const) {
    // Chassis Rocker Pivot Bearing Hub
    const pivotBearing = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.075, 0.082, 0.11, 14)), darkAnodizedMat);
    pivotBearing.rotation.z = Math.PI / 2;
    pivotBearing.position.set(side * rockerPivotX, rockerPivotY, rockerPivotZ);
    bodyGroup.add(pivotBearing);

    const bearingCap = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.044, 0.044, 0.125, 12)), accentOrangeMat);
    bearingCap.rotation.z = Math.PI / 2;
    bearingCap.position.set(side * rockerPivotX, rockerPivotY, rockerPivotZ);
    bodyGroup.add(bearingCap);

    // Articulated Rocker Arm Group (pivots around X at rockerPivot)
    const rockerGroup = new THREE.Group();
    rockerGroup.position.set(side * rockerPivotX, rockerPivotY, rockerPivotZ);
    bodyGroup.add(rockerGroup);

    const frontWheelRel = new THREE.Vector3(
      side * (axleX - rockerPivotX),
      wheelRadius - rockerPivotY,
      frontZ - rockerPivotZ,
    );
    const bogieRel = new THREE.Vector3(side * 0.06, bogieLocalY, bogieLocalZ);

    // Front heavy curved/angled titanium rocker strut + upper gusset
    const fTop = new THREE.Vector3(side * 0.04, 0.02, 0);
    const fKnee = new THREE.Vector3(side * 0.1, -0.04, 0.44);
    const fEnd = new THREE.Vector3(frontWheelRel.x - side * 0.11, frontWheelRel.y + 0.21, frontWheelRel.z);
    rockerGroup.add(makeLinkTube(fTop, fKnee, 0.036, titaniumMat));
    rockerGroup.add(makeLinkTube(fKnee, fEnd, 0.034, titaniumMat));

    // Rear main rocker arm descending to bogie pivot joint
    rockerGroup.add(makeLinkTube(new THREE.Vector3(side * 0.04, 0.02, 0), bogieRel, 0.036, titaniumMat));

    // Differential linkage vertical strut stub rising from rocker toward differential bar
    const diffTie = makeLinkTube(
      new THREE.Vector3(side * 0.01, 0.04, -0.13),
      new THREE.Vector3(-side * 0.07, 0.5, -0.13),
      0.018,
      darkAnodizedMat,
    );
    rockerGroup.add(diffTie);

    // Bogie Joint Bearing
    const bogieHub = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.056, 0.056, 0.09, 12)), darkAnodizedMat);
    bogieHub.rotation.z = Math.PI / 2;
    bogieHub.position.copy(bogieRel);
    rockerGroup.add(bogieHub);

    // Articulated Rear Bogie Group (pivots around X at bogieRel)
    const bogieGroup = new THREE.Group();
    bogieGroup.position.copy(bogieRel);
    rockerGroup.add(bogieGroup);

    const midWheelRel = new THREE.Vector3(
      side * (axleX - rockerPivotX) - bogieRel.x,
      wheelRadius - (rockerPivotY + bogieLocalY),
      midZ - (rockerPivotZ + bogieLocalZ),
    );
    const rearWheelRel = new THREE.Vector3(
      side * (axleX - rockerPivotX) - bogieRel.x,
      wheelRadius - (rockerPivotY + bogieLocalY),
      rearZ - (rockerPivotZ + bogieLocalZ),
    );

    // Bogie wishbone struts to mid & rear wheel stations
    bogieGroup.add(
      makeLinkTube(
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(midWheelRel.x - side * 0.11, midWheelRel.y + 0.21, midWheelRel.z),
        0.03,
        titaniumMat,
      ),
    );
    bogieGroup.add(
      makeLinkTube(
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(rearWheelRel.x - side * 0.11, rearWheelRel.y + 0.21, rearWheelRel.z),
        0.03,
        titaniumMat,
      ),
    );
    // Horizontal cross-brace strengthening the bogie triangle
    bogieGroup.add(
      makeLinkTube(
        new THREE.Vector3(midWheelRel.x - side * 0.11, midWheelRel.y + 0.12, midWheelRel.z),
        new THREE.Vector3(rearWheelRel.x - side * 0.11, rearWheelRel.y + 0.12, rearWheelRel.z),
        0.02,
        darkAnodizedMat,
      ),
    );

    const fSt = buildWheelStation(rockerGroup, side, frontWheelRel, true);
    const mSt = buildWheelStation(bogieGroup, side, midWheelRel, false);
    const rSt = buildWheelStation(bogieGroup, side, rearWheelRel, true);

    wheels.push(fSt.wheel, mSt.wheel, rSt.wheel);
    frontSteerPivots.push(fSt.steerPivot);
    rearSteerPivots.push(rSt.steerPivot);

    suspensionSides.push({
      side,
      rockerGroup,
      bogieGroup,
      frontStation: fSt.steerPivot,
      midStation: mSt.steerPivot,
      rearStation: rSt.steerPivot,
    });
  }

  // === 6. DYNAMIC WHEEL REGOLITH DUST WAKE (Zero-GC Pooled Points) ===
  const dustCount = 48;
  const dustPositions = new Float32Array(dustCount * 3);
  const dustVelocities = new Float32Array(dustCount * 3);
  const dustLife = new Float32Array(dustCount); // 0 = dead/ready, >0 = remaining sec
  for (let i = 0; i < dustCount; i++) {
    dustPositions[i * 3 + 1] = -999; // hidden below terrain initially
    dustLife[i] = 0;
  }
  const dustGeo = trackGeo(new THREE.BufferGeometry());
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPositions, 3));
  const dustMat = trackMat(
    new THREE.PointsMaterial({
      color: 0xc98a5f,
      size: 0.42,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    }),
  );
  const dustWake = new THREE.Points(dustGeo, dustMat);
  dustWake.frustumCulled = false;
  root.add(dustWake);

  let dustCursor = 0;
  let dustSpawnAccum = 0;

  // Dynamic smoothing state
  let currentMastYaw = 0;
  let currentMastPitch = 0;
  let currentBodyPitch = 0;
  let currentBodyRoll = 0;
  let currentDishYaw = 0;
  let currentWhipX = 0;
  let currentWhipZ = 0;
  let prevSpeedMps = 0;
  let currentArmDeploy = 0;

  return {
    root,
    bodyGroup,
    wheels,
    frontSteerPivots,
    rearSteerPivots,
    lidarTurret,
    mastHead,
    mastCameraAnchor,
    statusBeaconMat,
    headlightConeMat,
    update({
      dt,
      speedMps,
      steeringRad,
      targetYawLocalRad,
      threatLevel,
      isEvading,
      whiskerLeft = false,
      whiskerRight = false,
      showWhiskers = true,
      showVisionCone = true,
      environmentCondition = 'daylight',
      accelMps2,
      yawRateRad = 0,
      isBraking = false,
      sampleGroundHeight,
    }) {
      const safeDt = Math.max(0.001, Math.min(0.06, dt));
      const estAccel =
        accelMps2 !== undefined ? accelMps2 : (speedMps - prevSpeedMps) / safeDt;
      prevSpeedMps = speedMps;

      // 1. Spin all 6 wheels accurately by linear displacement / wheelRadius
      const dAngle = (speedMps * dt) / wheelRadius;
      for (let i = 0; i < wheels.length; i++) {
        wheels[i].rotation.x += dAngle;
      }

      // 2. True Ackermann Counter-Steering on front and rear axles
      const clampedSteer = THREE.MathUtils.clamp(steeringRad, -0.58, 0.58);
      for (let i = 0; i < frontSteerPivots.length; i++) {
        const innerBoost = (i === 0 && clampedSteer > 0) || (i === 1 && clampedSteer < 0) ? 1.12 : 0.94;
        frontSteerPivots[i].rotation.y = THREE.MathUtils.damp(
          frontSteerPivots[i].rotation.y,
          clampedSteer * innerBoost,
          10,
          dt,
        );
      }
      for (let i = 0; i < rearSteerPivots.length; i++) {
        const innerBoost = (i === 0 && clampedSteer > 0) || (i === 1 && clampedSteer < 0) ? 1.08 : 0.94;
        rearSteerPivots[i].rotation.y = THREE.MathUtils.damp(
          rearSteerPivots[i].rotation.y,
          -clampedSteer * 0.72 * innerBoost,
          10,
          dt,
        );
      }

      // 3. Real-Time Rocker-Bogie Differential Suspension Articulation over Mars Terrain!
      let leftRockerAngle = 0;
      let rightRockerAngle = 0;
      if (sampleGroundHeight) {
        for (let i = 0; i < suspensionSides.length; i++) {
          const s = suspensionSides[i];
          const wx = s.side * axleX;

          // Transform unarticulated wheel-ground contact points (y=0 in root frame) to world space
          // so uniform slopes already matched by root.quaternion produce zero residual double-tilt.
          _wheelWorldA.set(wx, 0, frontZ).applyQuaternion(root.quaternion).add(root.position);
          _wheelWorldB.set(wx, 0, midZ).applyQuaternion(root.quaternion).add(root.position);
          _wheelWorldC.set(wx, 0, rearZ).applyQuaternion(root.quaternion).add(root.position);

          const hF = sampleGroundHeight(_wheelWorldA.x, _wheelWorldA.z) - _wheelWorldA.y;
          const hM = sampleGroundHeight(_wheelWorldB.x, _wheelWorldB.z) - _wheelWorldB.y;
          const hR = sampleGroundHeight(_wheelWorldC.x, _wheelWorldC.z) - _wheelWorldC.y;

          // Bogie rocks to match mid vs rear wheel elevation difference
          const targetBogiePitch = THREE.MathUtils.clamp(
            Math.atan2(hR - hM, midZ - rearZ),
            -0.28,
            0.28,
          );
          s.bogieGroup.rotation.x = THREE.MathUtils.damp(
            s.bogieGroup.rotation.x,
            targetBogiePitch,
            8.5,
            dt,
          );

          // Rocker rocks to match front wheel vs bogie average height
          const hBogieAvg = (hM + hR) * 0.5;
          const targetRockerPitch = THREE.MathUtils.clamp(
            Math.atan2(hBogieAvg - hF, frontZ - (midZ + rearZ) * 0.5),
            -0.22,
            0.22,
          );
          s.rockerGroup.rotation.x = THREE.MathUtils.damp(
            s.rockerGroup.rotation.x,
            targetRockerPitch,
            8.5,
            dt,
          );

          if (s.side === 1) leftRockerAngle = s.rockerGroup.rotation.x;
          else rightRockerAngle = s.rockerGroup.rotation.x;
        }
      } else {
        // Subtle kinematic vibration when stationary or no sampler supplied
        const vib = Math.sin(performance.now() * 0.007) * Math.min(0.015, Math.abs(speedMps) * 0.004);
        leftRockerAngle = vib;
        rightRockerAngle = -vib;
        suspensionSides[0].rockerGroup.rotation.x = THREE.MathUtils.damp(suspensionSides[0].rockerGroup.rotation.x, leftRockerAngle, 8, dt);
        suspensionSides[1].rockerGroup.rotation.x = THREE.MathUtils.damp(suspensionSides[1].rockerGroup.rotation.x, rightRockerAngle, 8, dt);
      }
      // Mechanical overhead differential bar pivots proportionally to L/R rocker opposition!
      const targetDiffYaw = THREE.MathUtils.clamp((leftRockerAngle - rightRockerAngle) * 1.15, -0.35, 0.35);
      diffPivot.rotation.y = THREE.MathUtils.damp(diffPivot.rotation.y, targetDiffYaw, 10, dt);

      // 4. Chassis Inertia Dynamics: Squat/Dive under Accel/Brake + Cornering Body Roll + Micro Heave
      const brakingNow = isBraking || estAccel < -0.6 || isEvading;
      const targetBodyPitch = THREE.MathUtils.clamp(-estAccel * 0.022 + (brakingNow ? 0.028 : 0), -0.055, 0.065);
      const targetBodyRoll = THREE.MathUtils.clamp(yawRateRad * speedMps * 0.012, -0.05, 0.05);
      currentBodyPitch = THREE.MathUtils.damp(currentBodyPitch, targetBodyPitch, 7, dt);
      currentBodyRoll = THREE.MathUtils.damp(currentBodyRoll, targetBodyRoll, 7, dt);
      chassisGroup.rotation.x = currentBodyPitch;
      chassisGroup.rotation.z = currentBodyRoll;

      const microHeave = Math.sin(performance.now() * 0.012) * Math.min(0.012, Math.abs(speedMps) * 0.0032);
      chassisGroup.position.y = THREE.MathUtils.damp(chassisGroup.position.y, microHeave, 12, dt);

      // 5. Spinning 360° LiDAR Mirror Drum (5.2 Hz)
      lidarTurret.rotation.y += dt * Math.PI * 5.2;

      // 6. SuperCam Pan-Tilt Head Tracking (pans to waypoint/threat, tilts down when inspecting/evading)
      const clampedMastTarget = THREE.MathUtils.clamp(targetYawLocalRad, -1.25, 1.25);
      currentMastYaw = THREE.MathUtils.damp(currentMastYaw, clampedMastTarget, 5.8, dt);
      mastHead.rotation.y = currentMastYaw;

      const targetMastPitch = isEvading || threatLevel >= 0.45 ? 0.14 : Math.abs(speedMps) < 0.8 ? 0.08 : 0.02;
      currentMastPitch = THREE.MathUtils.damp(currentMastPitch, targetMastPitch, 5.0, dt);
      headTiltGroup.rotation.x = currentMastPitch;

      // 7. Dynamic Robotic Instrument Arm (tucked while cruising; gently deploys to scan at slow/stop)
      const tSec = performance.now() * 0.001;
      const wantDeploy = Math.abs(speedMps) < 0.85 && !isEvading ? 1 : 0;
      currentArmDeploy = THREE.MathUtils.damp(currentArmDeploy, wantDeploy, 2.2, dt);
      armShoulder.rotation.y = THREE.MathUtils.lerp(0.28, Math.sin(tSec * 0.7) * 0.35, currentArmDeploy);
      upperBoomGroup.rotation.x = THREE.MathUtils.lerp(-1.18, -0.35 + Math.sin(tSec * 1.1) * 0.08, currentArmDeploy);
      elbowJointGroup.rotation.x = THREE.MathUtils.lerp(2.25, 0.92 + Math.cos(tSec * 1.1) * 0.12, currentArmDeploy);
      turretGroup.rotation.z = currentArmDeploy > 0.25 ? tSec * 0.65 * currentArmDeploy : 0;

      // 8. High-Gain Dish Slow Relay Tracking & Dynamic Whip G-Force Sway
      currentDishYaw = THREE.MathUtils.damp(currentDishYaw, Math.sin(tSec * 0.18) * 0.45 - currentMastYaw * 0.22, 1.8, dt);
      dishGimbal.rotation.y = currentDishYaw;

      const targetWhipX = THREE.MathUtils.clamp(-estAccel * 0.085, -0.26, 0.26) + Math.sin(tSec * 5.2) * Math.min(0.06, Math.abs(speedMps) * 0.015);
      const targetWhipZ = THREE.MathUtils.clamp(-yawRateRad * speedMps * 0.04, -0.22, 0.22);
      currentWhipX = THREE.MathUtils.damp(currentWhipX, targetWhipX, 6.5, dt);
      currentWhipZ = THREE.MathUtils.damp(currentWhipZ, targetWhipZ, 6.5, dt);
      whipPivot.rotation.x = currentWhipX;
      whipPivot.rotation.z = currentWhipZ;

      // 9. Rear Brake & Hazard Lightbar State
      if (brakingNow || speedMps < -0.1) {
        tailLightMat.color.setHex(0xff3b3b);
        tailLightMat.emissive.setHex(0xef4444);
        tailLightMat.emissiveIntensity = 3.2;
      } else if (threatLevel >= 0.35) {
        tailLightMat.color.setHex(0xf59e0b);
        tailLightMat.emissive.setHex(0xd97706);
        tailLightMat.emissiveIntensity = 2.0;
      } else {
        tailLightMat.color.setHex(0xdc2626);
        tailLightMat.emissive.setHex(0x991b1b);
        tailLightMat.emissiveIntensity = environmentCondition === 'night' ? 1.8 : 0.75;
      }

      // 10. Dynamic Wheel Regolith Dust Wake Particles (transformed into root-local frame)
      const absSpeed = Math.abs(speedMps);
      const posAttr = dustGeo.attributes.position as THREE.BufferAttribute;
      const posArr = posAttr.array as Float32Array;
      const spawnRate = absSpeed > 0.35 ? absSpeed * (environmentCondition === 'dust' ? 14 : 7.5) : 0;
      dustSpawnAccum += spawnRate * dt;

      while (dustSpawnAccum >= 1.0 && spawnRate > 0) {
        dustSpawnAccum -= 1.0;
        const side = dustCursor % 2 === 0 ? 1 : -1;
        const backZ = speedMps >= 0 ? rearZ - 0.14 : frontZ + 0.14;
        _dustSpawnLocal.set(
          side * (axleX + (Math.random() - 0.5) * 0.16),
          0.08 + Math.random() * 0.08,
          backZ + (Math.random() - 0.5) * 0.12,
        );
        // Keep in root-local coordinates while fading backward opposite velocity
        posArr[dustCursor * 3] = _dustSpawnLocal.x;
        posArr[dustCursor * 3 + 1] = _dustSpawnLocal.y;
        posArr[dustCursor * 3 + 2] = _dustSpawnLocal.z;
        dustVelocities[dustCursor * 3] = side * (0.25 + Math.random() * 0.45);
        dustVelocities[dustCursor * 3 + 1] = 0.55 + Math.random() * 0.65 * Math.min(2, absSpeed * 0.5);
        dustVelocities[dustCursor * 3 + 2] = (speedMps >= 0 ? -1 : 1) * (absSpeed * 0.45 + 0.4);
        dustLife[dustCursor] = 0.45 + Math.random() * 0.35;
        dustCursor = (dustCursor + 1) % dustCount;
      }

      for (let i = 0; i < dustCount; i++) {
        if (dustLife[i] > 0) {
          dustLife[i] -= dt;
          if (dustLife[i] <= 0) {
            posArr[i * 3 + 1] = -999;
          } else {
            posArr[i * 3] += dustVelocities[i * 3] * dt;
            posArr[i * 3 + 1] += dustVelocities[i * 3 + 1] * dt;
            posArr[i * 3 + 2] += dustVelocities[i * 3 + 2] * dt;
            dustVelocities[i * 3 + 1] *= Math.max(0.2, 1 - 1.8 * dt);
          }
        }
      }
      posAttr.needsUpdate = true;
      dustMat.opacity = environmentCondition === 'dust' ? 0.48 : environmentCondition === 'night' ? 0.16 : 0.32;

      // 11. Animate Tactile Whiskers (flex backward & shift glow crimson on contact)
      whiskerLeftGroup.visible = showWhiskers;
      whiskerRightGroup.visible = showWhiskers;
      const targetLeftFlex = whiskerLeft ? 0.42 : Math.sin(tSec * 6.0) * 0.03;
      const targetRightFlex = whiskerRight ? -0.42 : -Math.sin(tSec * 6.0) * 0.03;
      whiskerLeftGroup.rotation.y = THREE.MathUtils.damp(whiskerLeftGroup.rotation.y, targetLeftFlex, 14, dt);
      whiskerRightGroup.rotation.y = THREE.MathUtils.damp(whiskerRightGroup.rotation.y, targetRightFlex, 14, dt);

      const leftHex = whiskerLeft ? 0xef4444 : 0x22d3ee;
      const rightHex = whiskerRight ? 0xef4444 : 0x22d3ee;
      whiskerLeftTipMat.color.setHex(leftHex);
      whiskerLeftTipMat.emissive.setHex(leftHex);
      whiskerLeftBeamMat.color.setHex(leftHex);
      whiskerRightTipMat.color.setHex(rightHex);
      whiskerRightTipMat.emissive.setHex(rightHex);
      whiskerRightBeamMat.color.setHex(rightHex);

      // 12. Looming Vision Cone tracks mast yaw slightly & shifts color with live neural looming threat
      visionConeGroup.visible = showVisionCone;
      visionConeGroup.rotation.y = currentMastYaw * 0.35;
      if (isEvading || threatLevel >= 0.55) {
        visionConeMat.color.setHex(0xef4444);
        visionConeMat.opacity = 0.2;
        visionConeWireMat.color.setHex(0xf87171);
      } else if (threatLevel >= 0.28) {
        visionConeMat.color.setHex(0xf59e0b);
        visionConeMat.opacity = 0.16;
        visionConeWireMat.color.setHex(0xfbbf24);
      } else {
        visionConeMat.color.setHex(0x06b6d4);
        visionConeMat.opacity = 0.13;
        visionConeWireMat.color.setHex(0x22d3ee);
      }

      // 13. Adapt real SpotLight headlight intensity & volumetric cone opacity to lighting condition
      const targetSpotIntensity =
        environmentCondition === 'night'
          ? 28.0
          : environmentCondition === 'dust'
            ? 15.0
            : environmentCondition === 'glare'
              ? 3.2
              : 1.5;
      const targetConeOpacity =
        environmentCondition === 'night'
          ? 0.24
          : environmentCondition === 'dust'
            ? 0.18
            : 0.055;
      headlightConeMat.opacity = THREE.MathUtils.damp(headlightConeMat.opacity, targetConeOpacity, 6, dt);
      headlightLensMat.emissiveIntensity = environmentCondition === 'night' ? 4.4 : 2.6;
      for (let i = 0; i < headSpotLights.length; i++) {
        headSpotLights[i].intensity = THREE.MathUtils.damp(
          headSpotLights[i].intensity,
          targetSpotIntensity,
          6,
          dt,
        );
      }

      // 14. Static Solid Telemetry Beacon Color (emerald nominal, amber caution, crimson evading)
      if (isEvading || threatLevel >= 0.65) {
        statusBeaconMat.color.setHex(0xef4444);
        statusBeaconMat.emissive.setHex(0xef4444);
      } else if (threatLevel >= 0.35) {
        statusBeaconMat.color.setHex(0xf59e0b);
        statusBeaconMat.emissive.setHex(0xf59e0b);
      } else {
        statusBeaconMat.color.setHex(0x10b981);
        statusBeaconMat.emissive.setHex(0x10b981);
      }
    },
    dispose() {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}
