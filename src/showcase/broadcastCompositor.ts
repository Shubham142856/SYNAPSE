import type { TelemetryFrame, TelemetryHistoryPoint } from '../shared/types.ts';
import type { CinemaPlateSet } from './showcaseAssets.ts';
import {
  BENCHMARK_METRICS,
  PROJECT_TEAM,
  TECH_STACK,
  computeCinemaDirectorState,
  easeInOutCubic,
  easeOutExpo,
  type AspectFramingId,
  type ColorGradeId,
  type ShowcaseChapter,
} from './showcaseScript.ts';

export interface CinemaRenderInput {
  ctx: CanvasRenderingContext2D;
  /** Physical canvas pixel width (e.g. 3840 for 4K UHD, 1920 for 1080p) */
  pixelWidth: number;
  /** Physical canvas pixel height (e.g. 2160 for 4K UHD, 1080 for 1080p) */
  pixelHeight: number;
  webglCanvas: HTMLCanvasElement | null;
  cinemaPlates?: CinemaPlateSet | null;
  prevSnapshotCanvas: HTMLCanvasElement | null;
  /** 0..1 cross-dissolve transition progress (1 = fully settled on current chapter) */
  dissolveProgress: number;
  chapter: ShowcaseChapter;
  elapsedSec: number;
  telemetry: TelemetryFrame | null;
  history?: TelemetryHistoryPoint[];
  aspectFraming: AspectFramingId;
  colorGrade: ColorGradeId;
  showSubtitles?: boolean;
}

const LOGICAL_W = 1920;
const LOGICAL_H = 1080;

function isPlateReady(img: HTMLImageElement | undefined): img is HTMLImageElement {
  return Boolean(img && img.complete && img.naturalWidth > 0);
}

function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  src: HTMLCanvasElement | HTMLImageElement,
  dstW: number,
  dstH: number,
  zoom = 1,
  panX = 0,
  panY = 0,
) {
  const naturalW = src instanceof HTMLImageElement ? src.naturalWidth : src.width;
  const naturalH = src instanceof HTMLImageElement ? src.naturalHeight : src.height;
  if (naturalW <= 0 || naturalH <= 0) return;
  const srcAspect = naturalW / naturalH;
  const dstAspect = dstW / dstH;
  let sx = 0;
  let sy = 0;
  let sw = naturalW;
  let sh = naturalH;
  if (srcAspect > dstAspect) {
    sw = naturalH * dstAspect;
    sx = (naturalW - sw) * 0.5;
  } else {
    sh = naturalW / dstAspect;
    sy = (naturalH - sh) * 0.5;
  }
  const z = Math.max(1, zoom);
  const zoomedW = sw / z;
  const zoomedH = sh / z;
  const zSx = Math.max(0, Math.min(naturalW - zoomedW, sx + (sw - zoomedW) * (0.5 + panX)));
  const zSy = Math.max(0, Math.min(naturalH - zoomedH, sy + (sh - zoomedH) * (0.5 + panY)));
  try {
    ctx.drawImage(src, zSx, zSy, zoomedW, zoomedH, 0, 0, dstW, dstH);
  } catch {
    // Guard transient resize frame
  }
}

function drawKineticLine(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  reveal: number,
  fontSizePx: number,
  align: CanvasTextAlign = 'left',
) {
  const r = easeOutExpo(reveal);
  if (r <= 0.005) return;
  const offset = (1 - r) * (fontSizePx * 0.72);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, y - fontSizePx * 1.15, LOGICAL_W, fontSizePx * 1.55);
  ctx.clip();
  ctx.globalAlpha *= r;
  ctx.textAlign = align;
  ctx.fillText(text, x, y + offset);
  ctx.restore();
}

function drawSynapseVectorEmblem(ctx: CanvasRenderingContext2D, x: number, y: number, size: number) {
  ctx.save();
  ctx.translate(x, y);
  const s = size / 32;
  ctx.scale(s, s);

  ctx.strokeStyle = 'rgba(226, 232, 240, 0.85)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(16, 2);
  ctx.lineTo(29, 9.5);
  ctx.lineTo(29, 22.5);
  ctx.lineTo(16, 30);
  ctx.lineTo(3, 22.5);
  ctx.lineTo(3, 9.5);
  ctx.closePath();
  ctx.stroke();

  ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(9, 12);
  ctx.lineTo(16, 16);
  ctx.lineTo(23, 12);
  ctx.moveTo(16, 16);
  ctx.lineTo(16, 24);
  ctx.stroke();

  const nodes: Array<[number, number, string]> = [
    [9, 12, '#38bdf8'],
    [23, 12, '#a78bfa'],
    [16, 16, '#f8fafc'],
    [16, 24, '#e2c89d'],
  ];
  for (const [nx, ny, c] of nodes) {
    ctx.fillStyle = c;
    ctx.beginPath();
    ctx.arc(nx, ny, 2.0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/**
 * High-speed optical neural-filament dive streaks bridging the 3D Drosophila brain
 * directly into the Martian canyon terrain (18.8s -> 22.0s).
 */
function drawNeuralDiveTransitionFX(
  ctx: CanvasRenderingContext2D,
  warpWeight: number,
  flareWeight: number,
  elapsedSec: number,
) {
  const cx = LOGICAL_W * 0.5;
  const cy = LOGICAL_H * 0.5;

  if (warpWeight > 0.01) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const count = 64;
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + Math.sin(i * 1.7) * 0.12;
      const travel = (warpWeight * 1.45 + (i % 7) * 0.11) % 1.25;
      const r0 = 70 + travel * 680 * warpWeight;
      const len = 90 + 420 * warpWeight;
      const r1 = r0 + len;

      const x0 = cx + Math.cos(ang) * r0;
      const y0 = cy + Math.sin(ang) * r0;
      const x1 = cx + Math.cos(ang) * r1;
      const y1 = cy + Math.sin(ang) * r1;

      const grad = ctx.createLinearGradient(x0, y0, x1, y1);
      grad.addColorStop(0, 'rgba(56, 189, 248, 0)');
      grad.addColorStop(0.65, i % 3 === 0 ? 'rgba(251, 191, 36, 0.45)' : 'rgba(56, 189, 248, 0.55)');
      grad.addColorStop(1, 'rgba(255, 255, 255, 0.82)');

      ctx.strokeStyle = grad;
      ctx.lineWidth = 1.2 + (i % 3) * 0.8;
      ctx.globalAlpha = warpWeight * 0.65;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
    }

    // Center optical aperture iris bloom peaking right at 22.0s handoff
    const irisAlpha = Math.pow(warpWeight, 2.2) * 0.85;
    if (irisAlpha > 0.01) {
      const rad = 180 + warpWeight * 860;
      const bloom = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
      bloom.addColorStop(0, `rgba(255, 248, 232, ${irisAlpha.toFixed(3)})`);
      bloom.addColorStop(0.35, `rgba(125, 211, 252, ${(irisAlpha * 0.55).toFixed(3)})`);
      bloom.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.globalAlpha = 1;
      ctx.fillStyle = bloom;
      ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);
    }
    ctx.restore();
  }

  if (flareWeight > 0.01) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const r = 420 + (1 - flareWeight) * 780;
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, `rgba(255, 244, 224, ${(flareWeight * 0.72).toFixed(3)})`);
    g.addColorStop(0.32, `rgba(56, 189, 248, ${(flareWeight * 0.25).toFixed(3)})`);
    g.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);

    // Whisper of biological dust motes settling onto Mars
    for (let i = 0; i < 18; i++) {
      const ang = i * 0.349 + elapsedSec * 0.4;
      const dist = 160 + ((i * 53) % 520);
      ctx.globalAlpha = flareWeight * 0.45;
      ctx.fillStyle = i % 2 === 0 ? '#7dd3fc' : '#fde68a';
      ctx.beginPath();
      ctx.arc(cx + Math.cos(ang) * dist, cy + Math.sin(ang) * dist * 0.6, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}

/**
 * Ultra-minimalist optical camera target reticles (thin hairline ticks + clean distance, zero filled HUD boxes).
 */
function drawOpticalRangeReticles(
  ctx: CanvasRenderingContext2D,
  telemetry: TelemetryFrame | null,
  safeTop: number,
  safeBottom: number,
) {
  if (!telemetry) return;
  ctx.save();

  const visible = telemetry.detections
    .filter(
      (d): d is typeof d & { screenX: number; screenY: number } =>
        d.inCameraFov &&
        typeof d.screenX === 'number' &&
        typeof d.screenY === 'number' &&
        d.screenX > 0.08 &&
        d.screenX < 0.92 &&
        d.screenY > 0.16 &&
        d.screenY < 0.82,
    )
    .sort((a, b) => a.distanceM - b.distanceM)
    .slice(0, 4);

  for (const det of visible) {
    const px = det.screenX * LOGICAL_W;
    const py = det.screenY * LOGICAL_H;
    if (py < safeTop + 24 || py > safeBottom - 36) continue;

    const isWaypoint = det.kind === 'waypoint_beacon';
    const isMoving = det.kind === 'moving_hazard' || Math.abs(det.closingSpeedMps) > 0.35;
    const isCritical = !isWaypoint && (det.threatLevel === 'critical' || isMoving);

    const strokeCol = isCritical
      ? 'rgba(248, 113, 113, 0.92)'
      : isWaypoint
        ? 'rgba(103, 232, 249, 0.88)'
        : 'rgba(226, 232, 240, 0.72)';

    const prefix = isWaypoint
      ? 'WAYPOINT'
      : isMoving
        ? 'MOVING HAZARD'
        : det.kind === 'cargo_module'
          ? 'BARRIER'
          : det.kind === 'boulder'
            ? 'ROCK'
            : det.label.toUpperCase().slice(0, 14);
    const label = `${prefix}  ${det.distanceM.toFixed(1)}m`;

    const half =
      typeof det.screenW === 'number' && det.screenW > 0
        ? Math.max(20, Math.min(62, det.screenW * LOGICAL_W * 0.45))
        : Math.max(22, Math.min(52, 160 / Math.max(3, det.distanceM)));
    const arm = Math.max(7, half * 0.28);

    // Whisper-thin camera lens focus brackets
    ctx.strokeStyle = strokeCol;
    ctx.lineWidth = isCritical ? 1.8 : 1.25;
    ctx.beginPath();
    ctx.moveTo(px - half, py - half + arm);
    ctx.lineTo(px - half, py - half);
    ctx.lineTo(px - half + arm, py - half);

    ctx.moveTo(px + half - arm, py - half);
    ctx.lineTo(px + half, py - half);
    ctx.lineTo(px + half, py - half + arm);

    ctx.moveTo(px - half, py + half - arm);
    ctx.lineTo(px - half, py + half);
    ctx.lineTo(px - half + arm, py + half);

    ctx.moveTo(px + half - arm, py + half);
    ctx.lineTo(px + half, py + half);
    ctx.lineTo(px + half, py + half - arm);
    ctx.stroke();

    // Clean bare typography with subtle shadow — zero boxes!
    ctx.font = '500 13px "JetBrains Mono", monospace';
    ctx.fillStyle = strokeCol;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.shadowColor = 'rgba(0, 0, 0, 0.92)';
    ctx.shadowBlur = 8;
    ctx.fillText(label, px, Math.max(safeTop + 18, py - half - 8));
    ctx.shadowBlur = 0;
  }

  ctx.restore();
}

function applyFilmColorGrade(ctx: CanvasRenderingContext2D, colorGrade: ColorGradeId) {
  if (colorGrade === 'neutral') return;
  ctx.save();
  if (colorGrade === 'obsidian') {
    ctx.globalCompositeOperation = 'multiply';
    const g = ctx.createRadialGradient(
      LOGICAL_W * 0.5,
      LOGICAL_H * 0.48,
      LOGICAL_W * 0.26,
      LOGICAL_W * 0.5,
      LOGICAL_H * 0.5,
      LOGICAL_W * 0.74,
    );
    g.addColorStop(0, 'rgba(255, 255, 255, 1)');
    g.addColorStop(1, 'rgba(138, 154, 178, 0.82)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);
  } else if (colorGrade === 'mars_filmic') {
    ctx.globalCompositeOperation = 'soft-light';
    const g = ctx.createLinearGradient(0, 0, LOGICAL_W, LOGICAL_H);
    g.addColorStop(0, 'rgba(245, 165, 108, 0.2)');
    g.addColorStop(0.55, 'rgba(15, 23, 42, 0.1)');
    g.addColorStop(1, 'rgba(14, 116, 144, 0.2)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);
  }
  ctx.restore();
}

/**
 * Master 4K-ready IMAX Documentary Compositor.
 * Visual architecture:
 *   - 00:00–00:10 : Macro Drosophila eye -> live 3D Volumetric Drosophila Brain awakening
 *   - 00:10–00:22 : Google-Research style 3D Neural Web orbit -> dynamic axonal dive transition
 *   - 00:22–00:59 : Live 3D Martian Rover autonomy, RelayDN, looming avoidance, solar glare / night / dust storm, spatial memory
 *   - 00:59–01:17 : Photorealistic Mars Rover Hero outcomes + Wide Horizon finale & credits
 */
export function renderCinemaFrame(input: CinemaRenderInput) {
  const {
    ctx,
    pixelWidth,
    pixelHeight,
    webglCanvas,
    cinemaPlates,
    prevSnapshotCanvas,
    dissolveProgress,
    chapter,
    elapsedSec,
    telemetry,
    aspectFraming,
    colorGrade,
    showSubtitles = true,
  } = input;

  const dir = computeCinemaDirectorState(elapsedSec);
  const { chLocal, chDur, plateWeights, brainState } = dir;

  const scaleX = pixelWidth / LOGICAL_W;
  const scaleY = pixelHeight / LOGICAL_H;

  ctx.save();
  ctx.scale(scaleX, scaleY);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  // 1. Deep Obsidian Base
  ctx.fillStyle = '#030508';
  ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);

  // 2. Live 3D Layer (3D Drosophila Connectome Web for 0..22s OR Live 3D Martian Rover for 22..77s)
  if (webglCanvas) {
    drawCoverImage(ctx, webglCanvas, LOGICAL_W, LOGICAL_H);
  }

  // 3. Google Research Drosophila Microscopy / Brain Depth Enrichment (during 3D brain showcase)
  if (plateWeights.connectomeBrain > 0.01 && isPlateReady(cinemaPlates?.connectomeBrain)) {
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = plateWeights.connectomeBrain;
    const zoom = 1.04 + (elapsedSec - 3.5) * 0.008;
    drawCoverImage(ctx, cinemaPlates.connectomeBrain, LOGICAL_W, LOGICAL_H, Math.max(1, zoom), 0.02, 0);
    ctx.restore();
  }

  // 4. Opening Macro Drosophila Compound Eye Plate (00:00 -> 00:04.8 smooth Ken Burns dissolving directly into 3D Brain)
  if (plateWeights.flyEyeMacro > 0.01 && isPlateReady(cinemaPlates?.flyEyeMacro)) {
    ctx.save();
    ctx.globalAlpha = plateWeights.flyEyeMacro;
    const zoom = 1.0 + Math.min(1, elapsedSec / 4.8) * 0.085;
    drawCoverImage(ctx, cinemaPlates.flyEyeMacro, LOGICAL_W, LOGICAL_H, zoom, -0.02, 0);

    // Subtle optic-lobe bioluminescent nerve filaments waking along eye -> central brain
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 12; i++) {
      const t = (elapsedSec * 0.55 + i * 0.14) % 1;
      const sx = LOGICAL_W * 0.42 + t * (LOGICAL_W * 0.34);
      const sy = LOGICAL_H * (0.44 + Math.sin(i * 1.1) * 0.08) + Math.sin(t * Math.PI * 2 + i) * 28;
      const glow = ctx.createRadialGradient(sx, sy, 0, sx, sy, 14);
      glow.addColorStop(0, 'rgba(255, 255, 255, 0.9)');
      glow.addColorStop(0.4, i % 2 === 0 ? 'rgba(56, 189, 248, 0.6)' : 'rgba(251, 191, 36, 0.55)');
      glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.globalAlpha = plateWeights.flyEyeMacro * Math.sin(t * Math.PI) * 0.72;
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(sx, sy, 14, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // 5. Photorealistic Gemini Cinema Plates (Dust Storm, Mars Hero Outcomes, Horizon Finale)
  if (plateWeights.roverDustStorm > 0.01 && isPlateReady(cinemaPlates?.roverDustStorm)) {
    ctx.save();
    ctx.globalAlpha = plateWeights.roverDustStorm;
    const stormProg = Math.max(0, Math.min(1, (elapsedSec - 47.4) / 3.6));
    drawCoverImage(ctx, cinemaPlates.roverDustStorm, LOGICAL_W, LOGICAL_H, 1.02 + stormProg * 0.06, -0.02 + stormProg * 0.04, 0);

    // Subtle atmospheric backlit dust drift + optical headlight shimmer
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 24; i++) {
      const mx = ((i * 137 + elapsedSec * (110 + (i % 4) * 35)) % (LOGICAL_W + 120)) - 60;
      const my = ((i * 89 + Math.sin(elapsedSec * 1.4 + i) * 18) % LOGICAL_H + LOGICAL_H) % LOGICAL_H;
      ctx.globalAlpha = plateWeights.roverDustStorm * 0.16;
      ctx.fillStyle = '#fed7aa';
      ctx.beginPath();
      ctx.arc(mx, my, 1.4 + (i % 3) * 0.7, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  if (plateWeights.marsRoverHero > 0.01 && isPlateReady(cinemaPlates?.marsRoverHero)) {
    ctx.save();
    ctx.globalAlpha = plateWeights.marsRoverHero;
    const outProg = Math.max(0, Math.min(1, chLocal / chDur));
    drawCoverImage(ctx, cinemaPlates.marsRoverHero, LOGICAL_W, LOGICAL_H, 1.0 + easeInOutCubic(outProg) * 0.065, 0.02 * (1 - outProg), 0);
    ctx.restore();
  }

  if (plateWeights.roverHorizonFinale > 0.01 && isPlateReady(cinemaPlates?.roverHorizonFinale)) {
    ctx.save();
    ctx.globalAlpha = plateWeights.roverHorizonFinale;
    const finProg = Math.max(0, Math.min(1, chLocal / chDur));
    drawCoverImage(ctx, cinemaPlates.roverHorizonFinale, LOGICAL_W, LOGICAL_H, 1.06 - easeInOutCubic(finProg) * 0.055, -0.02 + finProg * 0.03, 0);
    ctx.restore();
  }

  // 6. Neural-Web Dive Transition Warp & Mars Emergence Bloom (18.8s -> 23.8s)
  drawNeuralDiveTransitionFX(ctx, plateWeights.neuralDiveWarp, plateWeights.marsEmergenceFlare, elapsedSec);

  // 7. Subtle Film Grade & Cross-Dissolve between Rover Chapters (never blurs over brain dive)
  if (!brainState.active) {
    applyFilmColorGrade(ctx, colorGrade);
  }
  const dissolve = easeInOutCubic(dissolveProgress);
  if (prevSnapshotCanvas && dissolve < 0.995 && !(chapter.id === 'relaydn' && chLocal < 1.2)) {
    ctx.save();
    ctx.globalAlpha = 1 - dissolve;
    drawCoverImage(ctx, prevSnapshotCanvas, LOGICAL_W, LOGICAL_H);
    ctx.restore();
  }

  // 8. Clean Framing Bounds & Directional Optical Scrims (zero UI panels!)
  const outFade = Math.min(1, Math.max(0, (chDur - chLocal) / 0.55));
  const barH = aspectFraming === '2.39:1' ? 108 : 0;
  const safeTop = barH + 46;
  const safeBottom = LOGICAL_H - barH - 46;

  if (chapter.id === 'connectome' || chapter.id === 'relaydn' || chapter.id === 'adverse') {
    const sideScrim = ctx.createLinearGradient(0, 0, LOGICAL_W * 0.52, 0);
    sideScrim.addColorStop(0, 'rgba(3, 5, 9, 0.84)');
    sideScrim.addColorStop(0.7, 'rgba(3, 5, 9, 0.36)');
    sideScrim.addColorStop(1, 'rgba(3, 5, 9, 0)');
    ctx.fillStyle = sideScrim;
    ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);
  } else if (chapter.id === 'outcomes' || chapter.id === 'credits') {
    const fullScrim = ctx.createLinearGradient(0, 0, 0, LOGICAL_H);
    fullScrim.addColorStop(0, 'rgba(3, 5, 9, 0.74)');
    fullScrim.addColorStop(0.5, 'rgba(3, 5, 9, 0.80)');
    fullScrim.addColorStop(1, 'rgba(3, 5, 9, 0.92)');
    ctx.fillStyle = fullScrim;
    ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);
  } else if (chapter.id === 'looming' || chapter.id === 'spatial') {
    const botScrim = ctx.createLinearGradient(0, safeBottom - 200, 0, LOGICAL_H);
    botScrim.addColorStop(0, 'rgba(3, 5, 9, 0)');
    botScrim.addColorStop(1, 'rgba(3, 5, 9, 0.82)');
    ctx.fillStyle = botScrim;
    ctx.fillRect(0, safeBottom - 200, LOGICAL_W, LOGICAL_H - (safeBottom - 200));
  }

  // === 9. FILM-GRADE DOCUMENTARY TYPOGRAPHY (NO AI HUD BOXES OR CLUTTER) ===
  ctx.save();
  ctx.globalAlpha = outFade;

  if (chapter.id === 'thesis') {
    // 0..3.4s: clean breathing macro eye -> 3.4..9.5s: 3D brain rises behind restrained title card
    const titleStart = 3.2;
    const tReveal = (chLocal - titleStart) / 1.4;
    if (tReveal > 0) {
      const ruleW = 280 * easeOutExpo((chLocal - 3.6) / 1.2);
      ctx.textBaseline = 'alphabetic';
      ctx.shadowColor = 'rgba(0, 0, 0, 0.9)';
      ctx.shadowBlur = 24;

      ctx.font = '700 84px "Chakra Petch", sans-serif';
      ctx.fillStyle = '#f8fafc';
      drawKineticLine(ctx, 'S Y N A P S E', LOGICAL_W * 0.5, LOGICAL_H * 0.5 + 8, tReveal, 86, 'center');

      ctx.shadowBlur = 0;
      ctx.fillStyle = 'rgba(226, 200, 157, 0.72)';
      ctx.fillRect(LOGICAL_W * 0.5 - ruleW * 0.5, LOGICAL_H * 0.5 + 34, ruleW, 1.5);

      ctx.font = '400 21px "Plus Jakarta Sans", sans-serif';
      ctx.fillStyle = 'rgba(226, 232, 240, 0.9)';
      drawKineticLine(
        ctx,
        'Connectome-Informed Autonomous Intelligence',
        LOGICAL_W * 0.5,
        LOGICAL_H * 0.5 + 78,
        (chLocal - 3.9) / 1.2,
        24,
        'center',
      );
    }
  } else if (chapter.id === 'connectome') {
    // Fade typography softly out during neural-web dive transition (18.8s+) so warp fills screen cleanly
    const diveFade = Math.max(0, 1 - easeInOutCubic(brainState.diveProgress * 1.4));
    ctx.save();
    ctx.globalAlpha *= diveFade;

    const lx = 96;
    const baseY = safeTop + 128;
    const cnt = easeOutExpo(chLocal / 2.2);

    ctx.textBaseline = 'alphabetic';
    ctx.font = '500 13px "JetBrains Mono", monospace';
    ctx.fillStyle = '#e2c89d';
    drawKineticLine(ctx, 'DROSOPHILA CONNECTOME  ·  MALECNS v1.0 & FAFB-v783', lx, baseY, chLocal / 0.8, 16);

    ctx.font = '600 46px "Chakra Petch", sans-serif';
    ctx.fillStyle = '#f8fafc';
    drawKineticLine(ctx, 'Biological Neural Architecture', lx, baseY + 54, (chLocal - 0.15) / 0.9, 50);

    const metrics = [
      { v: Math.round(165122 * cnt).toLocaleString(), l: 'Biological Neurons', col: '#f8fafc' },
      { v: `${(25.56 * cnt).toFixed(2)}M`, l: 'Directed Connections', col: '#7dd3fc' },
      { v: `${Math.round(124 * cnt)}M`, l: 'Individual Synapses', col: '#e2c89d' },
    ];
    metrics.forEach((m, i) => {
      const my = baseY + 148 + i * 102;
      const rev = easeOutExpo((chLocal - 0.35 - i * 0.2) / 1.0);
      ctx.save();
      ctx.globalAlpha *= rev;
      ctx.fillStyle = 'rgba(226, 232, 240, 0.18)';
      ctx.fillRect(lx, my - 52, 300 * rev, 1);
      ctx.font = '600 50px "JetBrains Mono", monospace';
      ctx.fillStyle = m.col;
      ctx.fillText(m.v, lx, my);
      ctx.font = '400 16px "Plus Jakarta Sans", sans-serif';
      ctx.fillStyle = '#94a3b8';
      ctx.fillText(m.l, lx, my + 24);
      ctx.restore();
    });

    // Subtle 4-circuit row in clean silver text along bottom margin
    const circuits = ['T4 / T5 Motion', 'LC4 / LPLC2 Looming', 'Central Complex', 'Descending Readout'];
    const cy = safeBottom - (showSubtitles ? 82 : 34);
    const crev = easeOutExpo((chLocal - 1.1) / 1.0);
    ctx.save();
    ctx.globalAlpha *= crev * 0.85;
    ctx.font = '500 13px "JetBrains Mono", monospace';
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText(circuits.join('    ·    '), lx, cy);
    ctx.restore();

    ctx.restore();
  } else if (chapter.id === 'relaydn') {
    const lx = 96;
    const baseY = safeTop + 140;
    const gainAnim = easeOutExpo((chLocal - 0.45) / 2.2);
    const liveGain = 1 + 6.05 * gainAnim;

    ctx.textBaseline = 'alphabetic';
    ctx.font = '500 13px "JetBrains Mono", monospace';
    ctx.fillStyle = '#e2c89d';
    drawKineticLine(ctx, 'ARCHITECTURAL INNOVATION  ·  RELAYDN', lx, baseY, (chLocal - 0.2) / 0.8, 16);

    ctx.font = '600 46px "Chakra Petch", sans-serif';
    ctx.fillStyle = '#f8fafc';
    drawKineticLine(ctx, 'Restored Motion Pathways', lx, baseY + 54, (chLocal - 0.35) / 0.9, 50);

    ctx.save();
    ctx.globalAlpha *= easeOutExpo((chLocal - 0.5) / 1.0);
    ctx.font = '700 112px "JetBrains Mono", monospace';
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(`${liveGain.toFixed(2)}×`, lx, baseY + 190);

    ctx.font = '400 20px "Plus Jakarta Sans", sans-serif';
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText('Frozen-network motion-signal transmission gain', lx, baseY + 230);

    ctx.font = '500 14px "JetBrains Mono", monospace';
    ctx.fillStyle = '#94a3b8';
    ctx.fillText('3,303 neurons   ·   52,401 directed connections', lx, baseY + 262);

    // Clean minimal rising trace (no box, hairlines only)
    const gx = lx;
    const gy = baseY + 320;
    const gw = 460;
    const gh = 112;
    const baseLineY = gy + gh - 14;

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 6]);
    ctx.beginPath();
    ctx.moveTo(gx, baseLineY);
    ctx.lineTo(gx + gw * gainAnim, baseLineY);
    ctx.stroke();
    ctx.setLineDash([]);

    const steps = 42;
    const maxStep = Math.max(1, Math.floor(steps * gainAnim));
    ctx.beginPath();
    for (let s = 0; s <= maxStep; s++) {
      const f = s / steps;
      const px = gx + f * gw;
      const py = baseLineY - easeInOutCubic(f) * (gh - 22);
      if (s === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    const curveGrad = ctx.createLinearGradient(gx, baseLineY, gx + gw, gy);
    curveGrad.addColorStop(0, '#7dd3fc');
    curveGrad.addColorStop(1, '#e2c89d');
    ctx.strokeStyle = curveGrad;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.restore();
  } else if (chapter.id === 'looming') {
    drawOpticalRangeReticles(ctx, telemetry, safeTop, safeBottom);

    const risk = telemetry?.lplc2PeakThreat ?? 0;
    const isHot = risk >= 0.42;
    ctx.save();
    ctx.globalAlpha *= easeOutExpo(chLocal / 0.8);
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.font = '500 13px "JetBrains Mono", monospace';
    ctx.fillStyle = isHot ? '#f87171' : '#94a3b8';
    ctx.shadowColor = 'rgba(0, 0, 0, 0.9)';
    ctx.shadowBlur = 8;
    ctx.fillText(
      `LC4 / LPLC2 LOOMING INDEX   ${risk.toFixed(2)}   ·   CLR ${(telemetry?.minClearanceM ?? 0).toFixed(1)}m`,
      LOGICAL_W - 84,
      safeTop + 10,
    );
    ctx.restore();
  } else if (chapter.id === 'adverse') {
    const lx = 96;
    const baseY = safeTop + 150;
    const cond = telemetry?.environmentCondition ?? 'glare';
    const condTitle =
      elapsedSec >= 47.6 || cond === 'dust'
        ? 'PLANETARY DUST STORM'
        : cond === 'night'
          ? 'LOW-LIGHT NIGHT OPERATIONS'
          : 'SOLAR GLARE WASHOUT';
    const optPct = Math.round((telemetry?.opticalConfidence ?? 0.38) * 100);

    ctx.textBaseline = 'alphabetic';
    ctx.font = '500 13px "JetBrains Mono", monospace';
    ctx.fillStyle = '#e2c89d';
    drawKineticLine(ctx, `OPTICAL STRESS   ·   ${condTitle}`, lx, baseY, chLocal / 0.7, 16);

    ctx.font = '600 46px "Chakra Petch", sans-serif';
    ctx.fillStyle = '#f8fafc';
    drawKineticLine(ctx, 'Adaptive Environmental Autonomy', lx, baseY + 54, (chLocal - 0.15) / 0.8, 50);

    const pillars = [
      '360° LiDAR & Tactile Whisker Fusion',
      'Bayesian Spatial Memory Under Uncertainty',
      'Independent Safety Arbitration',
    ];
    pillars.forEach((txt, i) => {
      const py = baseY + 132 + i * 44;
      const rev = easeOutExpo((chLocal - 0.35 - i * 0.16) / 0.8);
      ctx.save();
      ctx.globalAlpha *= rev;
      ctx.font = '400 20px "Plus Jakarta Sans", sans-serif';
      ctx.fillStyle = '#e2e8f0';
      ctx.fillText(txt, lx, py);
      ctx.restore();
    });

    const gy = baseY + 292;
    ctx.save();
    ctx.globalAlpha *= easeOutExpo((chLocal - 0.65) / 0.9);
    ctx.font = '500 13px "JetBrains Mono", monospace';
    ctx.fillStyle = '#94a3b8';
    ctx.fillText(`OPTICAL CAMERA  ${optPct}%   ·   MULTI-MODAL FUSION  94%`, lx, gy);
    ctx.fillStyle = 'rgba(148, 163, 184, 0.25)';
    ctx.fillRect(lx, gy + 14, 320, 2);
    ctx.fillStyle = '#e2c89d';
    ctx.fillRect(lx, gy + 14, 320 * (optPct / 100), 2);
    ctx.fillStyle = '#7dd3fc';
    ctx.fillRect(lx, gy + 24, 300, 2);
    ctx.restore();
  } else if (chapter.id === 'spatial') {
    drawOpticalRangeReticles(ctx, telemetry, safeTop, safeBottom);
  } else if (chapter.id === 'outcomes') {
    const lx = 96;
    const topY = safeTop + 108;

    ctx.textBaseline = 'alphabetic';
    ctx.font = '500 13px "JetBrains Mono", monospace';
    ctx.fillStyle = '#e2c89d';
    drawKineticLine(ctx, 'EMPIRICAL BENCHMARK VALIDATION', lx, topY, chLocal / 0.7, 16);

    ctx.font = '600 48px "Chakra Petch", sans-serif';
    ctx.fillStyle = '#f8fafc';
    drawKineticLine(ctx, 'Experimental Outcomes', lx, topY + 56, (chLocal - 0.12) / 0.8, 52);

    const colW = 432;
    const rowH = 192;
    BENCHMARK_METRICS.forEach((m, idx) => {
      const col = idx % 4;
      const row = Math.floor(idx / 4);
      const cx = lx + col * colW;
      const cy = topY + 160 + row * rowH;
      const rev = easeOutExpo((chLocal - 0.25 - idx * 0.1) / 1.15);

      ctx.save();
      ctx.globalAlpha *= rev;
      ctx.fillStyle = 'rgba(226, 232, 240, 0.2)';
      ctx.fillRect(cx, cy - 60, 320 * rev, 1);

      const curNum = m.num * rev;
      const formatted = m.decimals > 0 ? curNum.toFixed(m.decimals) : String(Math.round(curNum));
      ctx.font = '700 58px "JetBrains Mono", monospace';
      ctx.fillStyle = idx < 3 ? '#f8fafc' : idx % 2 === 0 ? '#e2c89d' : '#7dd3fc';
      ctx.fillText(`${m.prefix}${formatted}${m.suffix}`, cx, cy);

      ctx.font = '600 19px "Plus Jakarta Sans", sans-serif';
      ctx.fillStyle = '#f1f5f9';
      ctx.fillText(m.label, cx, cy + 32);

      ctx.font = '400 14px "Plus Jakarta Sans", sans-serif';
      ctx.fillStyle = '#94a3b8';
      ctx.fillText(m.sub, cx, cy + 56);
      ctx.restore();
    });
  } else if (chapter.id === 'credits') {
    const rev1 = easeOutExpo((chLocal - 0.15) / 1.0);
    const rev2 = easeOutExpo((chLocal - 0.55) / 1.0);
    const rev3 = easeOutExpo((chLocal - 0.95) / 1.0);

    ctx.save();
    ctx.globalAlpha *= rev1;
    drawSynapseVectorEmblem(ctx, LOGICAL_W * 0.5 - 22, 242, 44);
    ctx.restore();

    ctx.textBaseline = 'alphabetic';
    ctx.font = '700 66px "Chakra Petch", sans-serif';
    ctx.fillStyle = '#f8fafc';
    drawKineticLine(ctx, 'S Y N A P S E', LOGICAL_W * 0.5, 366, (chLocal - 0.2) / 1.0, 70, 'center');

    ctx.font = '400 22px "Plus Jakarta Sans", sans-serif';
    ctx.fillStyle = '#e2e8f0';
    drawKineticLine(
      ctx,
      'Inspired by nature. Engineered through computation. Evaluated through science.',
      LOGICAL_W * 0.5,
      414,
      (chLocal - 0.4) / 1.0,
      26,
      'center',
    );

    ctx.save();
    ctx.globalAlpha *= rev2;
    ctx.fillStyle = 'rgba(226, 200, 157, 0.45)';
    ctx.fillRect(LOGICAL_W * 0.5 - 220 * rev2, 454, 440 * rev2, 1);

    ctx.textAlign = 'center';
    ctx.font = '500 13px "JetBrains Mono", monospace';
    ctx.fillStyle = '#94a3b8';
    ctx.fillText('RESEARCH TEAM', LOGICAL_W * 0.5, 506);

    ctx.font = '600 26px "Plus Jakarta Sans", sans-serif';
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(PROJECT_TEAM.join('   ·   '), LOGICAL_W * 0.5, 548);

    ctx.font = '500 13px "JetBrains Mono", monospace';
    ctx.fillStyle = '#94a3b8';
    ctx.fillText('GUIDED BY', LOGICAL_W * 0.5, 610);

    ctx.font = '600 23px "Plus Jakarta Sans", sans-serif';
    ctx.fillStyle = '#e2c89d';
    ctx.fillText('Dr. Preeti Gupta', LOGICAL_W * 0.5, 646);

    ctx.font = '400 17px "Plus Jakarta Sans", sans-serif';
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText('Department of Computer Science & Engineering  ·  PIEMR, Indore', LOGICAL_W * 0.5, 680);
    ctx.restore();

    ctx.save();
    ctx.globalAlpha *= rev3;
    ctx.textAlign = 'center';
    ctx.font = '500 14px "JetBrains Mono", monospace';
    ctx.fillStyle = '#7dd3fc';
    ctx.fillText(TECH_STACK.join('  ·  '), LOGICAL_W * 0.5, 748);
    ctx.restore();
  }

  // Minimal Documentary Lower-Third ONLY on action chapters (04 & 06 — clean 2 lines)
  if (chapter.id === 'looming' || chapter.id === 'spatial') {
    const lx = 96;
    const ly = safeBottom - (showSubtitles ? 96 : 54);
    ctx.textBaseline = 'alphabetic';
    ctx.shadowColor = 'rgba(0, 0, 0, 0.9)';
    ctx.shadowBlur = 12;
    ctx.font = '500 13px "JetBrains Mono", monospace';
    ctx.fillStyle = '#e2c89d';
    drawKineticLine(ctx, chapter.eyebrow, lx, ly - 38, chLocal / 0.7, 15);

    ctx.font = '600 38px "Chakra Petch", sans-serif';
    ctx.fillStyle = '#f8fafc';
    drawKineticLine(ctx, chapter.headline, lx, ly + 6, (chLocal - 0.12) / 0.8, 42);
    ctx.shadowBlur = 0;
  }

  ctx.restore(); // end chapter alpha

  // 10. Clean Anamorphic Letterbox Bars (no UI watermark/timeline rail clutter!)
  if (barH > 0) {
    ctx.fillStyle = '#020306';
    ctx.fillRect(0, 0, LOGICAL_W, barH);
    ctx.fillRect(0, LOGICAL_H - barH, LOGICAL_W, barH);
  }

  // 11. Cinema Documentary Subtitles (clean centered silver-white text in lower letterbox/safe area)
  if (showSubtitles && chapter.subtitles && chapter.subtitles.length > 0) {
    const subIdx = chLocal < chDur * 0.5 ? 0 : 1;
    const line = chapter.subtitles[subIdx];
    const halfDur = chDur * 0.5;
    const subLocal = subIdx === 0 ? chLocal : chLocal - halfDur;
    const fadeIn = Math.min(1, subLocal / 0.35);
    const fadeOut = Math.min(1, Math.max(0, (halfDur - subLocal) / 0.35));
    const subAlpha = Math.min(fadeIn, fadeOut, outFade);

    if (subAlpha > 0.02) {
      const subY = barH > 0 ? LOGICAL_H - barH * 0.5 + 2 : LOGICAL_H - 42;
      ctx.save();
      ctx.globalAlpha = subAlpha;
      ctx.font = '500 22px "Plus Jakarta Sans", sans-serif';
      const tw = ctx.measureText(line).width;
      if (barH === 0) {
        ctx.fillStyle = 'rgba(2, 4, 8, 0.74)';
        ctx.fillRect(LOGICAL_W * 0.5 - tw * 0.5 - 24, subY - 22, tw + 48, 38);
      }
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#f8fafc';
      ctx.shadowColor = 'rgba(0, 0, 0, 0.95)';
      ctx.shadowBlur = 10;
      ctx.fillText(line, LOGICAL_W * 0.5, subY);
      ctx.restore();
    }
  }

  ctx.restore();
}
