import type {
  DetectedObject,
  EnvironmentCondition,
  FootprintCandidateDiagnostic,
  LidarRaySample,
} from '../shared/types.ts';

function computeOpticalMetrics(
  sunElevationDeg: number,
  occFrac: number,
  rangeStd: number,
  env: EnvironmentCondition,
) {
  const solarSin = Math.max(0.15, Math.min(1.0, Math.sin((sunElevationDeg * Math.PI) / 180)));
  let brightness = Math.max(0.18, Math.min(0.92, 0.25 + solarSin * 0.58 - occFrac * 0.12));
  let contrast = Math.max(0.08, Math.min(0.85, rangeStd / 14.0));
  let cameraHealthy = 1.0;
  let opticalUncertaintyBoost = 0.0;

  if (env === 'night') {
    brightness = Math.max(0.06, brightness * 0.22);
    contrast = Math.max(0.07, contrast * 0.45);
    cameraHealthy = 0.55;
    opticalUncertaintyBoost = 0.32;
  } else if (env === 'glare') {
    brightness = Math.min(0.99, 0.91 + occFrac * 0.05);
    contrast = Math.max(0.05, contrast * 0.28);
    cameraHealthy = 0.48;
    opticalUncertaintyBoost = 0.38;
  } else if (env === 'dust') {
    brightness = Math.max(0.24, brightness * 0.58);
    contrast = Math.max(0.06, contrast * 0.34);
    cameraHealthy = 0.52;
    opticalUncertaintyBoost = 0.35;
  }

  return { brightness, contrast, cameraHealthy, opticalUncertaintyBoost };
}

/**
 * Constructs the exact 24-dim `feat_v3` sensor observation vector expected by
 * `runs/p710-gpu/p710_weights.npz` (BioModularCUDA 316-neuron FAFB-v783 RNN)
 * strictly from live 3D rover sensors, lighting/adverse visibility conditions, and frame timing.
 */
export function buildFeatV3(params: {
  speedMps: number;
  yawRateRad: number;
  pitchRateRad: number;
  minClearanceM: number;
  lplc2Peak: number;
  sunElevationDeg: number;
  environmentCondition?: EnvironmentCondition;
  detections: DetectedObject[];
  lidarSamples: LidarRaySample[];
  dt: number;
  frameAgeSec: number;
}): number[] {
  const {
    speedMps,
    yawRateRad,
    pitchRateRad,
    minClearanceM,
    lplc2Peak,
    sunElevationDeg,
    environmentCondition = 'daylight',
    detections,
    lidarSamples,
    dt,
    frameAgeSec,
  } = params;

  let occupiedCount = 0;
  let freeCount = 0;
  let frontObstacle = 0;
  let leftWhisker = 0;
  let rightWhisker = 0;
  let lateralLeft = 0;
  let lateralRight = 0;
  let rangeVarianceAcc = 0;
  let meanRange = 0;

  for (const ray of lidarSamples) {
    meanRange += ray.distanceM;
  }
  const total = Math.max(1, lidarSamples.length);
  meanRange /= total;

  for (const ray of lidarSamples) {
    const diff = ray.distanceM - meanRange;
    rangeVarianceAcc += diff * diff;

    let rel = ray.angleRad;
    if (rel > Math.PI) rel -= Math.PI * 2;
    const isFront = Math.abs(rel) < 0.72;
    if (ray.hit && ray.distanceM < 6.0) {
      occupiedCount++;
      if (isFront) {
        frontObstacle = Math.max(frontObstacle, Math.max(0, 1 - ray.distanceM / 6.0));
      }
      if (rel > 0.15 && rel < 1.1 && ray.distanceM < 1.6) leftWhisker = 1;
      if (rel < -0.15 && rel > -1.1 && ray.distanceM < 1.6) rightWhisker = 1;
      if (rel > 0 && rel < 1.2) lateralLeft += 1 / Math.max(1, ray.distanceM);
      if (rel < 0 && rel > -1.2) lateralRight += 1 / Math.max(1, ray.distanceM);
    } else {
      freeCount++;
    }
  }

  const freeFrac = freeCount / total;
  const occFrac = occupiedCount / total;
  // Outer-sector depth horizon & PyBullet corridor scaling
  const effectiveFreeFrac = Math.min(0.86, freeFrac * 0.84);
  const effectiveUnknownFrac = Math.max(
    0.05,
    Math.min(1.0, 1.0 - effectiveFreeFrac - occFrac + occFrac * 0.25),
  );

  // Derive scene brightness, depth contrast & optical health from live condition (Daylight / Night / Glare / Dust)
  const rangeStd = Math.max(1.2, Math.sqrt(rangeVarianceAcc / total));
  const { brightness, contrast, cameraHealthy, opticalUncertaintyBoost } = computeOpticalMetrics(
    sunElevationDeg,
    occFrac,
    rangeStd,
    environmentCondition,
  );

  // Scale world rover clearance & speed into PyBullet corridor kinematics scale
  const scaledClearance = Math.min(2.8, Math.max(0.05, minClearanceM * 0.28));
  const scaledSpeed = Math.max(-0.5, Math.min(0.55, speedMps * 0.095));

  // LC4 angular velocity proxy computed from closing & crossing detections
  let lc4Drive = 0;
  for (const d of detections) {
    if (d.distanceM < 16 && d.closingSpeedMps > 0) {
      lc4Drive = Math.max(lc4Drive, Math.min(1, (d.closingSpeedMps / Math.max(1.5, d.distanceM)) * 0.8));
    }
  }

  const residualLplc2 = Math.max(0, lplc2Peak - Math.abs(scaledSpeed) * 0.25);
  const residualLc4 = Math.max(0, lc4Drive - Math.abs(yawRateRad) * 0.15);
  const taskUncertainty = Math.min(
    1.5,
    Math.max(
      0.12,
      effectiveUnknownFrac * 0.75 +
        opticalUncertaintyBoost +
        Math.abs(lateralLeft - lateralRight) * 0.08 +
        Math.min(0.35, Math.abs(yawRateRad) * 0.15),
    ),
  );

  // Exact 24 indices from `scale_dataset.py:extract_features` + `pilot_dataset_v3.py:extract_features_v3`
  return [
    1.0, // 0: frame_valid
    Math.max(0.008, Math.min(0.25, frameAgeSec)), // 1: frame_age_s (measured real frame delta)
    brightness, // 2: brightness (live environment lighting / glare / night)
    contrast, // 3: contrast (live depth spread degraded by glare/dust/night)
    frontObstacle, // 4: obstacle_center
    lplc2Peak, // 5: looming_center
    leftWhisker, // 6: whisker_left
    rightWhisker, // 7: whisker_right
    lplc2Peak, // 8: lplc2_d
    lc4Drive, // 9: lc4_d
    cameraHealthy, // 10: camera_healthy
    effectiveFreeFrac, // 11: free_fraction
    effectiveUnknownFrac, // 12: unknown_or_stale_fraction
    occFrac, // 13: occupied_sector_fraction
    0.0, // 14: time_s (explicitly zeroed in p710_collect_bio_dataset.py: f_v3[14] = 0.0)
    Math.max(0.016, Math.min(0.15, dt)), // 15: dt
    lplc2Peak, // 16: raw_lplc2
    residualLplc2, // 17: residual_lplc2
    residualLc4, // 18: residual_lc4
    yawRateRad, // 19: imu_gyro_z
    pitchRateRad, // 20: imu_gyro_y
    scaledSpeed, // 21: encoder_speed_m_s
    scaledClearance, // 22: estimated_clearance_m (clamped <= 4.0)
    taskUncertainty, // 23: task_uncertainty
  ];
}

/**
 * Constructs the exact 73-dim relational sensorimotor state `[O_t(19), M_t(40), H_t(6), D_t(8)]`
 * and 11-dim candidate action vectors expected by `weights_e3_relational.npz` / `weights_e3_conv.npz` / `weights_e3_rand_enc.npz`.
 */
export function buildPhaseE3Inputs(params: {
  speedMps: number;
  yawRateRad: number;
  minClearanceM: number;
  lplc2Peak: number;
  sunElevationDeg: number;
  environmentCondition?: EnvironmentCondition;
  goalBearingRelRad: number;
  goalDistanceM: number;
  detections: DetectedObject[];
  lidarSamples: LidarRaySample[];
  candidates: FootprintCandidateDiagnostic[];
}): {
  state73: number[];
  candidates11: Array<{ action: string; features: number[] }>;
} {
  const {
    speedMps,
    yawRateRad,
    minClearanceM,
    lplc2Peak,
    sunElevationDeg,
    environmentCondition = 'daylight',
    goalBearingRelRad,
    goalDistanceM,
    detections,
    lidarSamples,
    candidates,
  } = params;

  // 1. O_t (19) = spatial_bio_13 (T4/T5 directional + looming across L/C/R sectors) + vis6
  const bio13 = new Array<number>(13).fill(0);
  for (const d of detections) {
    if (d.distanceM > 16) continue;
    const w = Math.max(0, 1 - d.distanceM / 16);
    const sector = d.bearingDeg > 14 ? 0 : d.bearingDeg < -14 ? 2 : 1; // L=0, C=1, R=2
    const dirSign = d.bearingDeg >= 0 ? 1 : -1;
    // Apparent optic flow from rover yaw + closing motion
    const opticShift = dirSign * w * 0.45 - yawRateRad * 0.12;
    bio13[sector] += opticShift;
    bio13[3 + sector] += w * 0.65;
    bio13[6 + sector] += d.lplc2Threat * 0.85;
    bio13[9 + sector] += dirSign * d.closingSpeedMps * 0.18;
  }
  bio13[12] = lplc2Peak;

  // Dynamic brightness & contrast for vis6
  let meanRange = 0;
  let occRays = 0;
  for (const ray of lidarSamples) {
    meanRange += ray.distanceM;
    if (ray.hit && ray.distanceM < 6.0) occRays++;
  }
  const totalRays = Math.max(1, lidarSamples.length);
  meanRange /= totalRays;
  let varAcc = 0;
  for (const ray of lidarSamples) {
    const df = ray.distanceM - meanRange;
    varAcc += df * df;
  }
  const rangeStd = Math.sqrt(varAcc / totalRays);
  const { brightness, contrast, cameraHealthy } = computeOpticalMetrics(
    sunElevationDeg,
    occRays / totalRays,
    rangeStd,
    environmentCondition,
  );

  const freeRayFrac = 1 - occRays / totalRays;
  const frontBlocked = minClearanceM < 2.2 ? Math.max(0, 1 - minClearanceM / 2.2) : 0;
  // Exact vis6 ordering calibrated to weights_e3_relational.npz state statistics:
  // [free_frac_vis, lplc2_peak, camera_healthy, front_blocked_or_occ, brightness, contrast]
  const vis6 = [
    Math.max(0.05, Math.min(0.95, freeRayFrac * 0.72)),
    lplc2Peak,
    cameraHealthy,
    Math.max(frontBlocked * 0.65, (occRays / totalRays) * 0.6 + 0.08),
    brightness,
    Math.max(0.18, contrast),
  ];

  // 2. M_t (40) = 2 channels (p_occ, known_conf) x 4 ranges x 5 bearings (+0.64.. -0.64 rad)
  const rangesScaled = [2.4, 5.2, 8.8, 13.5];
  const bearings = [0.64, 0.3, 0.0, -0.3, -0.64];
  const pOcc: number[] = [];
  const knownConf: number[] = [];

  for (let rIdx = 0; rIdx < rangesScaled.length; rIdx++) {
    const rng = rangesScaled[rIdx];
    const farAtten = Math.max(0.15, 1.0 - rIdx * 0.24);
    for (const ang of bearings) {
      let bestRay: LidarRaySample | null = null;
      let bestDiff = 99;
      for (const ray of lidarSamples) {
        let rel = ray.angleRad;
        if (rel > Math.PI) rel -= Math.PI * 2;
        const diff = Math.abs(rel - ang);
        if (diff < bestDiff) {
          bestDiff = diff;
          bestRay = ray;
        }
      }
      if (!bestRay) {
        pOcc.push(0.5);
        knownConf.push(0.0);
      } else if (bestRay.hit && Math.abs(bestRay.distanceM - rng) < 1.65) {
        pOcc.push(0.9);
        knownConf.push(0.92 * farAtten + 0.08);
      } else if (bestRay.distanceM > rng + 0.6) {
        const conf = Math.max(0.08, farAtten * 0.85);
        pOcc.push(0.5 - 0.36 * conf);
        knownConf.push(conf);
      } else {
        pOcc.push(0.5);
        knownConf.push(0.05);
      }
    }
  }

  // 3. H_t (6) = [cos(alpha), sin(alpha), norm_goal_dist, norm_clearance, speed_norm, cam_ok]
  const goalNormDist = Math.min(1.0, goalDistanceM / 45.0);
  const clearHealth = Math.min(0.95, Math.max(0.05, minClearanceM / 12.0));
  const h_t = [
    Math.cos(goalBearingRelRad),
    Math.sin(goalBearingRelRad),
    goalNormDist,
    clearHealth,
    Math.max(-0.5, Math.min(1.0, speedMps / 4.2)),
    cameraHealthy,
  ];

  // 4. D_t (8) = dynamic tracker summary calibrated to [1-threat, norm_clearance, sin, cos, closing, lplc2, has_mover, no_mover]
  const mover = detections.find((d) => d.kind === 'moving_hazard' && d.distanceM < 16);
  const d_t = mover
    ? [
        Math.max(0.05, 1.0 - mover.lplc2Threat),
        Math.min(1.0, mover.distanceM / 16.0),
        Math.sin((mover.bearingDeg * Math.PI) / 180),
        Math.cos((mover.bearingDeg * Math.PI) / 180),
        Math.max(-1, Math.min(1, mover.closingSpeedMps / 4)),
        mover.lplc2Threat,
        1.0,
        0.0,
      ]
    : [1.0, Math.min(0.85, Math.max(0.15, minClearanceM / 14.0)), 0, 0, 0, 0.06, 0.0, 1.0];

  const state73 = [...bio13, ...vis6, ...pOcc, ...knownConf, ...h_t, ...d_t];

  // 5. 11-dim candidate features per maneuver (computed from live LiDAR occlusion & footprint clearance)
  const candidates11 = candidates.map((c) => {
    const turnDir =
      c.action === 'arc_left' || c.action === 'pivot_left'
        ? 1.0
        : c.action === 'arc_right' || c.action === 'pivot_right'
          ? -1.0
          : 0.0;
    const isPivot = c.action === 'pivot_left' || c.action === 'pivot_right';
    const isReverse = c.action === 'reverse';
    const dyaw = goalBearingRelRad - turnDir * (isPivot ? 0.85 : 0.42);
    const cosDyaw = Math.cos(dyaw);
    const estProg = !c.sweptFree
      ? -0.14
      : isReverse
        ? -0.18
        : isPivot
          ? 0.04 + 0.06 * cosDyaw
          : Math.max(-0.15, Math.min(0.42, (c.action === 'forward' ? 0.34 : 0.28) * cosDyaw));
    const crossEnd = turnDir * (isPivot ? 0.08 : 0.14);
    const normClear = Math.min(0.95, Math.max(0.02, c.estimatedClearanceM / 14.0));

    // Measure actual unknown/occluded fraction along candidate sector from M_t known_conf
    const sectorCol = turnDir > 0 ? 0 : turnDir < 0 ? 4 : 2;
    let unknownCells = 0;
    for (let r = 0; r < 4; r++) {
      if (knownConf[r * 5 + sectorCol] < 0.5) unknownCells++;
    }
    const unkFrac = unknownCells / 4;
    const freeFracCand = c.sweptFree ? Math.max(0, 1.0 - unkFrac) : 0.0;
    const turnFrac = turnDir === 0 ? 0.0 : isPivot ? 0.85 : 0.48;
    const meanTurn = turnDir * turnFrac;
    const seqLenNorm = isPivot ? 0.45 : 0.6;

    return {
      action: c.action,
      features: [
        c.sweptFree ? 1.0 : 0.0,
        estProg,
        crossEnd,
        Math.sin(dyaw),
        cosDyaw,
        normClear,
        unkFrac,
        freeFracCand,
        turnFrac,
        meanTurn,
        seqLenNorm,
      ],
    };
  });

  return { state73, candidates11 };
}
