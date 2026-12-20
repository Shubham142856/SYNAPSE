import type { EnvironmentCondition } from '../shared/types.ts';

export interface CameraKeyframe {
  distance: number;
  height: number;
  azimuthRad: number;
  lookAhead: number;
  lookHeight: number;
  fov: number;
}

export interface ShowcaseTimedCue {
  atSec: number;
  id: string;
  action: 'drop_barrier' | 'spawn_looming' | 'set_env' | 'clear_hurdles';
  envCondition?: EnvironmentCondition;
}

export interface ShowcaseChapter {
  id: string;
  indexLabel: string;
  shortTitle: string;
  eyebrow: string;
  headline: string;
  subline: string;
  /** Exact spoken scene-wise narration (clean text, no timestamps or stage directions) */
  voiceover: string;
  /** Scene-specific vocal energy / pacing guidance for Studio TTS */
  voiceStyleCue: string;
  /** Two concise timed cinema subtitle lines (first half / second half of chapter) */
  subtitles: [string, string];
  startSec: number;
  endSec: number;
  environmentCondition: EnvironmentCondition;
  camStart: CameraKeyframe;
  camEnd: CameraKeyframe;
  dampRate: number;
  cues?: ShowcaseTimedCue[];
}

export type ExportResolutionId = '4k' | '2k' | '1080p';
export type AspectFramingId = '16:9' | '2.39:1';
export type ColorGradeId = 'obsidian' | 'mars_filmic' | 'neutral';
export type NarratorVoiceId = 'Charon' | 'Fenrir' | 'Kore' | 'Zephyr';

export const HERO_OPENING_IMAGE_SRC = '/assets/aistudio/image_b2a03f64.png';

export const NARRATOR_VOICES: Array<{
  id: NarratorVoiceId;
  label: string;
  role: string;
  style: string;
}> = [
  {
    id: 'Kore',
    label: 'Kore',
    role: 'Clear Science Launch Female (Default)',
    style:
      'Articulate, confident, energetic adult female technology launch and scientific documentary narrator at 175 WPM, clear international English pronunciation',
  },
  {
    id: 'Charon',
    label: 'Charon',
    role: 'Tech Launch Deep Male',
    style:
      'Deep, confident, energetic, intelligent adult male voice, clear international English pronunciation, premium technology launch documentary narrator at 175 WPM with natural pauses and controlled emphasis, no robotic tone',
  },
  {
    id: 'Fenrir',
    label: 'Fenrir',
    role: 'Cinematic Trailer Male',
    style:
      'Rich, commanding adult male keynote and science documentary narrator at 175 WPM, crisp technical enunciation, suspenseful opening building into confident energy',
  },
  {
    id: 'Zephyr',
    label: 'Zephyr',
    role: 'Modern Research Keynote',
    style:
      'Smooth, energetic, modern technology keynote narrator at 175 WPM, crisp scientific clarity and controlled emphasis',
  },
];

export const EXPORT_RESOLUTIONS: Record<
  ExportResolutionId,
  { label: string; badge: string; width: number; height: number; bitrate: number }
> = {
  '4k': {
    label: '4K UHD',
    badge: '3840 × 2160',
    width: 3840,
    height: 2160,
    bitrate: 24_000_000,
  },
  '2k': {
    label: '2K QHD',
    badge: '2560 × 1440',
    width: 2560,
    height: 1440,
    bitrate: 16_000_000,
  },
  '1080p': {
    label: '1080p HD',
    badge: '1920 × 1080',
    width: 1920,
    height: 1080,
    bitrate: 10_000_000,
  },
};

export const SHOWCASE_TOTAL_SEC = 77;

export function getPrebuiltVoiceoverUrl(
  voiceId: NarratorVoiceId,
  chapterId: string,
): string | null {
  if (voiceId === 'Kore') {
    return `/assets/voiceover/kore/${chapterId}.mp3`;
  }
  if (voiceId === 'Charon') {
    return `/assets/voiceover/charon/${chapterId}.mp3`;
  }
  return null;
}

export const SHOWCASE_CHAPTERS: ShowcaseChapter[] = [
  {
    id: 'thesis',
    indexLabel: '01',
    shortTitle: 'Brand Reveal',
    eyebrow: 'SYNAPSE · CONNECTOME-INFORMED AUTONOMOUS INTELLIGENCE',
    headline: 'Where Biological Intelligence Meets Autonomous Robotics',
    subline: 'Inspired by nature · engineered through computation · evaluated through science',
    voiceover:
      "What if the future of autonomous intelligence begins with one of nature's smallest nervous systems? Introducing SYNAPSE — where biological intelligence meets autonomous robotics.",
    voiceStyleCue:
      'Begin with quiet curiosity and suspense, pause subtly before Introducing SYNAPSE, then build confident launch energy.',
    subtitles: [
      "What if the future of autonomous intelligence begins with one of nature's smallest nervous systems?",
      'Introducing SYNAPSE — where biological intelligence meets autonomous robotics.',
    ],
    startSec: 0,
    endSec: 10,
    environmentCondition: 'daylight',
    camStart: { distance: 9.8, height: 1.9, azimuthRad: 2.55, lookAhead: 0.4, lookHeight: 1.25, fov: 34 },
    camEnd: { distance: 6.9, height: 2.45, azimuthRad: 3.12, lookAhead: 0.2, lookHeight: 1.3, fov: 36 },
    dampRate: 3.2,
  },
  {
    id: 'connectome',
    indexLabel: '02',
    shortTitle: 'Connectome',
    eyebrow: 'MALECNS v1.0 · FAFB-v783',
    headline: 'Anatomical Connectivity',
    subline: '165,122 neurons · 25.56M directed connections · 124M biological synapses',
    voiceover:
      'Inspired by Drosophila, our research incorporates anatomical connectivity spanning 165,000 neurons, 25 million directed connections, and 124 million biological synapses.',
    voiceStyleCue:
      'Deliver Drosophila (droh-SOF-ih-luh) and numerical scale clearly with controlled scientific authority at 175 WPM.',
    subtitles: [
      'Inspired by Drosophila — incorporating real MaleCNS v1.0 & FAFB-v783 anatomical connectivity.',
      'Spanning 165,122 neurons, 25.56M directed connections, and 124M biological synapses.',
    ],
    startSec: 10,
    endSec: 22,
    environmentCondition: 'daylight',
    camStart: { distance: 8.4, height: 3.0, azimuthRad: -0.78, lookAhead: 2.0, lookHeight: 1.35, fov: 40 },
    camEnd: { distance: 10.6, height: 5.2, azimuthRad: 0.62, lookAhead: 2.8, lookHeight: 1.3, fov: 42 },
    dampRate: 2.6,
  },
  {
    id: 'relaydn',
    indexLabel: '03',
    shortTitle: 'RelayDN 7.05×',
    eyebrow: 'ARCHITECTURAL BREAKTHROUGH',
    headline: 'RelayDN Pathway Restoration',
    subline: '3,303 neurons · 52,401 directed edges · 7.05× motion-signal transmission',
    voiceover:
      'Our RelayDN architecture restores critical biological motion pathways, achieving a remarkable 7.05-fold improvement in frozen-network motion-signal transmission.',
    voiceStyleCue:
      'Pronounce RelayDN as Relay D-N clearly; emphasize 7.05-fold improvement with crisp confidence.',
    subtitles: [
      'RelayDN restores critical biological motion pathways across 3,303 neurons & 52,401 edges.',
      'Achieving a remarkable 7.05-fold improvement in frozen-network motion-signal transmission.',
    ],
    startSec: 22,
    endSec: 32,
    environmentCondition: 'daylight',
    camStart: { distance: 16.0, height: 13.8, azimuthRad: 0.55, lookAhead: 3.5, lookHeight: 0.8, fov: 42 },
    camEnd: { distance: 11.4, height: 8.6, azimuthRad: 1.38, lookAhead: 3.2, lookHeight: 1.0, fov: 40 },
    dampRate: 2.4,
  },
  {
    id: 'looming',
    indexLabel: '04',
    shortTitle: 'Predictive Safety',
    eyebrow: 'PREDICTIVE THREAT AVOIDANCE & ARBITRATION',
    headline: 'Safety-Aware Navigation',
    subline: 'Maneuver-conditioned collision risk · swept-footprint analysis · safety arbitration',
    voiceover:
      'Sense the environment. Predict the threat. Evaluate alternative trajectories. Navigate intelligently through biologically informed prediction and independent safety arbitration.',
    voiceStyleCue:
      'Crisp, rhythmic, energetic keynote cadence on the four short action phrases, steady confident finish.',
    subtitles: [
      'Sense the environment. Predict the threat. Evaluate alternative trajectories.',
      'Navigate intelligently through biologically informed prediction and independent safety arbitration.',
    ],
    startSec: 32,
    endSec: 42,
    environmentCondition: 'daylight',
    camStart: { distance: 7.6, height: 2.55, azimuthRad: 0.24, lookAhead: 4.2, lookHeight: 1.25, fov: 46 },
    camEnd: { distance: 9.2, height: 3.6, azimuthRad: -0.26, lookAhead: 4.8, lookHeight: 1.3, fov: 48 },
    dampRate: 3.6,
    cues: [
      { atSec: 33.2, id: 'cue-barrier', action: 'drop_barrier' },
      { atSec: 36.8, id: 'cue-looming', action: 'spawn_looming' },
    ],
  },
  {
    id: 'adverse',
    indexLabel: '05',
    shortTitle: 'Visibility Stress',
    eyebrow: 'ADAPTIVE ENVIRONMENTAL NAVIGATION',
    headline: 'Challenging Visibility Conditions',
    subline: 'Solar glare · night operations · planetary dust storms',
    voiceover:
      'From solar glare to darkness and planetary dust storms, SYNAPSE explores adaptive navigation under challenging environmental conditions.',
    voiceStyleCue:
      'Measured, cinematic documentary authority with vivid clarity across solar glare, darkness, and planetary dust storms.',
    subtitles: [
      'From solar glare to darkness and planetary dust storms — adaptive visibility testing.',
      'SYNAPSE explores adaptive navigation under challenging environmental conditions.',
    ],
    startSec: 42,
    endSec: 51,
    environmentCondition: 'glare',
    camStart: { distance: 8.8, height: 2.2, azimuthRad: -1.12, lookAhead: 3.6, lookHeight: 1.25, fov: 38 },
    camEnd: { distance: 7.5, height: 3.1, azimuthRad: -0.35, lookAhead: 4.2, lookHeight: 1.35, fov: 42 },
    dampRate: 2.8,
    cues: [
      { atSec: 42.1, id: 'cue-clear-adv', action: 'clear_hurdles' },
      { atSec: 45.0, id: 'cue-night', action: 'set_env', envCondition: 'night' },
      { atSec: 48.0, id: 'cue-dust', action: 'set_env', envCondition: 'dust' },
    ],
  },
  {
    id: 'spatial',
    indexLabel: '06',
    shortTitle: 'Spatial Memory',
    eyebrow: 'PERSISTENT COGNITIVE MAPPING',
    headline: 'Spatial Memory & Live Circuits',
    subline: '360° LiDAR · dynamic obstacle tracking · real-time 4-circuit visualization',
    voiceover:
      'Persistent spatial memory, predictive tracking, and real-time circuit visualization bring biological computation and robotic intelligence together.',
    voiceStyleCue:
      'Smooth, elevated forward momentum, clear diction and warm inspiring tone.',
    subtitles: [
      'Persistent spatial memory, predictive tracking & real-time circuit visualization.',
      'Bringing biological computation and robotic intelligence together.',
    ],
    startSec: 51,
    endSec: 59,
    environmentCondition: 'daylight',
    camStart: { distance: 13.5, height: 17.5, azimuthRad: 0.0, lookAhead: 2.5, lookHeight: 0.5, fov: 44 },
    camEnd: { distance: 25.0, height: 34.0, azimuthRad: 0.88, lookAhead: 2.0, lookHeight: 0.3, fov: 44 },
    dampRate: 2.2,
  },
  {
    id: 'outcomes',
    indexLabel: '07',
    shortTitle: 'Benchmarks',
    eyebrow: 'CONTROLLED EMPIRICAL EVALUATION',
    headline: 'Experimental Outcomes',
    subline: 'Protected hybrid configuration vs. reference planner & baseline evaluations',
    voiceover:
      'Controlled experiments demonstrated 33.7 percent higher prediction Average Precision, 38.5 percent lower prediction error, and 69.2 percent fewer collision events against the reference planner.',
    voiceStyleCue:
      'Confident, crisp, rhythmic emphasis on each numerical benchmark — 33.7 percent, 38.5 percent, and 69.2 percent.',
    subtitles: [
      '+33.73% prediction Average Precision · -38.50% Brier prediction error.',
      '-69.23% collision events in protected hybrid configuration against reference planner.',
    ],
    startSec: 59,
    endSec: 70,
    environmentCondition: 'daylight',
    camStart: { distance: 12.2, height: 4.2, azimuthRad: 0.78, lookAhead: 3.2, lookHeight: 1.3, fov: 36 },
    camEnd: { distance: 15.2, height: 5.8, azimuthRad: 1.35, lookAhead: 2.8, lookHeight: 1.3, fov: 38 },
    dampRate: 2.2,
  },
  {
    id: 'credits',
    indexLabel: '08',
    shortTitle: 'Closing',
    eyebrow: 'PIEMR INDORE · CSE RESEARCH',
    headline: 'SYNAPSE',
    subline: 'Inspired by nature. Engineered through computation. Evaluated through science.',
    voiceover:
      'SYNAPSE. Inspired by nature. Engineered through computation. Evaluated through science.',
    voiceStyleCue:
      'Powerful, memorable product-launch closing statement with deliberate brief pauses after SYNAPSE and each phrase.',
    subtitles: [
      'SYNAPSE. Inspired by nature. Engineered through computation.',
      'Evaluated through science.',
    ],
    startSec: 70,
    endSec: 77,
    environmentCondition: 'daylight',
    camStart: { distance: 15.0, height: 5.6, azimuthRad: 0.32, lookAhead: 2.5, lookHeight: 1.4, fov: 40 },
    camEnd: { distance: 31.0, height: 13.8, azimuthRad: 0.92, lookAhead: 1.5, lookHeight: 1.1, fov: 44 },
    dampRate: 1.9,
  },
];

export const BENCHMARK_METRICS = [
  { num: 33.73, prefix: '+', suffix: '%', decimals: 2, label: 'Average Precision', sub: 'vs. Conventional MLP', color: '#22d3ee' },
  { num: 38.50, prefix: '-', suffix: '%', decimals: 2, label: 'Brier Risk Error', sub: 'Probabilistic calibration', color: '#34d399' },
  { num: 69.23, prefix: '-', suffix: '%', decimals: 2, label: 'Physical Collisions', sub: 'Protected hybrid vs. ref', color: '#38bdf8' },
  { num: 73.8, prefix: '-', suffix: '%', decimals: 1, label: 'Heading Conflict', sub: 'vs. GRU baseline', color: '#a78bfa' },
  { num: 25.6, prefix: '+', suffix: ' pp', decimals: 1, label: 'Causal Motion Gain', sub: 'Decision benchmark', color: '#fbbf24' },
  { num: 16, prefix: '', suffix: ' / 16', decimals: 0, label: 'Chicane Episodes', sub: 'Zero collisions held-out', color: '#34d399' },
  { num: 0, prefix: '', suffix: ' / 1,760', decimals: 0, label: 'Missed Deadlines', sub: 'Real-time control ticks', color: '#22d3ee' },
] as const;

export const TECH_STACK = [
  'Python',
  'PyTorch',
  'NumPy',
  'SciPy',
  'PyBullet',
  'CUDA',
  'React',
  'TypeScript',
  'Three.js',
  'Node.js',
] as const;

export const PROJECT_TEAM = [
  'Shivam Sharma',
  'Shreya Sah',
  'Shubham Raikwar',
  'Tanishka Choudhary',
] as const;

/** Normalizes technical terms for natural spoken pronunciation in TTS / Browser Speech */
export function formatSpokenPronunciation(text: string): string {
  return text
    .replace(/\bRelayDN\b/g, 'Relay D-N')
    .replace(/\bMaleCNS\b/g, 'Male C-N-S')
    .replace(/\bFAFB\b/g, 'F-A-F-B')
    .replace(/\bT4\/T5\b/g, 'T-four, T-five')
    .replace(/\bLC4\/LPLC2\b/g, 'L-C-four, L-P-L-C-two')
    .replace(/\bLiDAR\b/g, 'Lye-dar');
}

export function getChapterAtTime(sec: number): ShowcaseChapter {
  const clamped = Math.max(0, Math.min(SHOWCASE_TOTAL_SEC - 0.001, sec));
  for (let i = 0; i < SHOWCASE_CHAPTERS.length; i++) {
    const ch = SHOWCASE_CHAPTERS[i];
    if (clamped >= ch.startSec && clamped < ch.endSec) return ch;
  }
  return SHOWCASE_CHAPTERS[SHOWCASE_CHAPTERS.length - 1];
}

export function easeOutExpo(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return x === 1 ? 1 : 1 - Math.pow(2, -10 * x);
}

export function easeInOutCubic(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

export function formatTimecode(sec: number, showFrames = false): string {
  const clamped = Math.max(0, sec);
  const mins = Math.floor(clamped / 60);
  const rem = Math.floor(clamped % 60);
  if (!showFrames) {
    return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }
  const frames = Math.floor((clamped - Math.floor(clamped)) * 30);
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}:${String(frames).padStart(2, '0')}`;
}

export function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

export function smoothStep01(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / Math.max(1e-5, edge1 - edge0));
  return t * t * (3 - 2 * t);
}

export interface CinemaDirectorState {
  chapter: ShowcaseChapter;
  chLocal: number;
  chDur: number;
  chFrac: number;
  brainState: {
    active: boolean;
    visibility: number;
    diveProgress: number;
    orbitAngleRad: number;
    pitchRad: number;
    distance: number;
    timeSec: number;
  };
  plateWeights: {
    flyEyeMacro: number;
    connectomeBrain: number;
    neuralDiveWarp: number;
    marsEmergenceFlare: number;
    roverDustStorm: number;
    marsRoverHero: number;
    roverHorizonFinale: number;
  };
}

/**
 * Pure deterministic visual choreography shared by the 60fps cinema compositor
 * and unit tests. Sequences:
 *   00:00–00:10 : Macro Drosophila Eye -> Volumetric 3D Connectome Brain reveal
 *   00:10–00:22 : Google-Research style 3D Neural Web orbit -> high-speed axonal dive
 *   00:22–01:17 : Seamless emergence onto live 3D Martian Rover & photorealistic plates
 */
export function computeCinemaDirectorState(elapsedSec: number): CinemaDirectorState {
  const t = Math.max(0, Math.min(SHOWCASE_TOTAL_SEC, elapsedSec));
  const chapter = getChapterAtTime(t);
  const chLocal = Math.max(0, t - chapter.startSec);
  const chDur = Math.max(0.1, chapter.endSec - chapter.startSec);
  const chFrac = clamp01(chLocal / chDur);

  const brainEndSec = 22.0;
  const brainActive = t < brainEndSec;

  // Macro eye opens film cleanly (0..4.2s), dissolving smoothly into live 3D brain (2.8..5.0s)
  const flyEyeMacro = brainActive ? 1 - smoothStep01(2.8, 5.0, t) : 0;

  // 3D brain fades up cleanly inside obsidian space, peaks across connectome, then dives inward
  const brainFadeIn = smoothStep01(2.5, 4.8, t);
  const diveProgress = brainActive ? easeInOutCubic(clamp01((t - 18.8) / (brainEndSec - 18.8))) : 0;

  const brainVisibility = brainActive ? brainFadeIn : 0;
  const orbitAngleRad = 0.15 + t * 0.11 + diveProgress * 0.55;
  const pitchRad = 0.14 + Math.sin(t * 0.24) * 0.09 - diveProgress * 0.08;
  const baseDist =
    t < 10
      ? 24.5 - smoothStep01(2.5, 10.0, t) * 4.5
      : 20.0 - smoothStep01(10.0, 18.8, t) * 2.5;
  const distance = Math.max(1.2, baseDist * (1 - diveProgress * 0.92));

  // Subtle microscopy plate enrichment during 3D brain hold (never covers pitch-black void cleanly)
  const connectomeBrain = brainActive
    ? smoothStep01(3.8, 6.2, t) * (1 - smoothStep01(18.8, 21.4, t)) * 0.28
    : 0;

  const neuralDiveWarp = brainActive ? smoothStep01(18.8, 21.9, t) : 0;
  const marsEmergenceFlare = !brainActive && t < 23.8 ? 1 - smoothStep01(22.0, 23.8, t) : 0;

  // Photorealistic IMAX plates in second half of Adverse Visibility, Benchmarks, and Closing Credits
  const roverDustStorm =
    chapter.id === 'adverse' ? smoothStep01(47.4, 48.9, t) * 0.88 : 0;
  const marsRoverHero =
    chapter.id === 'outcomes'
      ? smoothStep01(59.0, 60.2, t) * 0.86
      : 0;
  const roverHorizonFinale =
    chapter.id === 'credits'
      ? smoothStep01(70.0, 71.2, t) * 0.92
      : 0;

  return {
    chapter,
    chLocal,
    chDur,
    chFrac,
    brainState: {
      active: brainActive,
      visibility: brainVisibility,
      diveProgress,
      orbitAngleRad,
      pitchRad,
      distance,
      timeSec: t,
    },
    plateWeights: {
      flyEyeMacro,
      connectomeBrain,
      neuralDiveWarp,
      marsEmergenceFlare,
      roverDustStorm,
      marsRoverHero,
      roverHorizonFinale,
    },
  };
}

export function buildFullVoiceoverScript(): string {
  return SHOWCASE_CHAPTERS.map(
    (ch) =>
      `[${formatTimecode(ch.startSec)} – ${formatTimecode(ch.endSec)}] ${ch.indexLabel} · ${ch.shortTitle}\n${ch.voiceover}`,
  ).join('\n\n');
}
