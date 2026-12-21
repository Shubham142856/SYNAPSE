import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  Film,
  Square,
  Download,
  Volume2,
  VolumeX,
  Copy,
  Check,
  Maximize2,
  Minimize2,
  X,
  Sliders,
  Mic,
  Subtitles,
} from 'lucide-react';
import type {
  MaleCnsPayload,
  TelemetryFrame,
  TelemetryHistoryPoint,
} from '../shared/types.ts';
import type { CinemaDirectorApi } from '../sim/RoverSimulationCanvas.tsx';
import {
  EXPORT_RESOLUTIONS,
  NARRATOR_VOICES,
  SHOWCASE_CHAPTERS,
  SHOWCASE_TOTAL_SEC,
  buildFullVoiceoverScript,
  computeCinemaDirectorState,
  easeInOutCubic,
  formatSpokenPronunciation,
  formatTimecode,
  getChapterAtTime,
  getPrebuiltVoiceoverUrl,
  type AspectFramingId,
  type ColorGradeId,
  type ExportResolutionId,
  type NarratorVoiceId,
} from '../showcase/showcaseScript.ts';
import { preloadCinemaPlates, type CinemaPlateSet } from '../showcase/showcaseAssets.ts';
import { renderCinemaFrame } from '../showcase/broadcastCompositor.ts';
import { CinemaAudioEngine } from '../showcase/cinemaAudio.ts';
import { SynapseLogo } from './SynapseLogo.tsx';

interface ShowcaseVideoStudioProps {
  webglCanvas: HTMLCanvasElement | null;
  directorApiRef: React.MutableRefObject<CinemaDirectorApi | null>;
  maleCns: MaleCnsPayload | null;
  telemetry: TelemetryFrame | null;
  history: TelemetryHistoryPoint[];
  onEnsureRunning: () => void;
  onClose: () => void;
}

const SHOT_LABELS: Record<string, string> = {
  thesis: 'Eye -> 3D Brain',
  connectome: '3D Brain -> Dive',
  relaydn: 'Mars Emergence',
  looming: 'Action Chase',
  adverse: 'Dust & Glare',
  spatial: 'Overhead Gimbal',
  outcomes: 'Hero Mars Plate',
  credits: 'Horizon Finale',
};

const FX_LABELS: Record<string, string> = {
  thesis: 'Optic Lobe Reveal',
  connectome: 'Neural Web Dive',
  relaydn: 'RelayDN 7.05×',
  looming: 'Barrier + Looming',
  adverse: 'Glare · Night · Dust',
  spatial: 'Spatial Memory',
  outcomes: '7 Benchmarks',
  credits: 'End Credits',
};

export const ShowcaseVideoStudio: React.FC<ShowcaseVideoStudioProps> = ({
  webglCanvas,
  directorApiRef,
  maleCns,
  telemetry,
  history,
  onEnsureRunning,
  onClose,
}) => {
  const monitorCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const timelineRef = useRef<HTMLDivElement | null>(null);

  // Editor settings
  const [playing, setPlaying] = useState(true);
  const [resolution, setResolution] = useState<ExportResolutionId>('4k');
  const [aspectFraming, setAspectFraming] = useState<AspectFramingId>('2.39:1');
  const [colorGrade, setColorGrade] = useState<ColorGradeId>('obsidian');
  const [audioEnabled, setAudioEnabled] = useState(true);
  const [voiceoverEnabled, setVoiceoverEnabled] = useState(true);
  const [narratorVoice, setNarratorVoice] = useState<NarratorVoiceId>('Kore');
  const [showSubtitles, setShowSubtitles] = useState(true);
  const [scoreLayerOn, setScoreLayerOn] = useState(true);
  const [foleyLayerOn, setFoleyLayerOn] = useState(true);
  const [masterVolume, setMasterVolume] = useState(0.88);
  const [theaterMode, setTheaterMode] = useState(false);
  const [copiedScript, setCopiedScript] = useState(false);

  // Studio Voiceover synthesis progress & availability
  const [voiceEngineMode, setVoiceEngineMode] = useState<'checking' | 'studio' | 'browser'>('checking');
  const [voiceProviderLabel, setVoiceProviderLabel] = useState<string>('Studio Voice');
  const [voiceReadyCount, setVoiceReadyCount] = useState(0);
  const [voiceSynthesizing, setVoiceSynthesizing] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [preparingExportVoice, setPreparingExportVoice] = useState(false);
  const [audioBlocked, setAudioBlocked] = useState(false);

  // Throttled UI readout (10 Hz max so 60fps canvas loop never triggers React lag)
  const [uiSec, setUiSec] = useState(0);
  const [vuLevel, setVuLevel] = useState(0);
  const [isExporting, setIsExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [lastExportUrl, setLastExportUrl] = useState<string | null>(null);
  const [lastExportName, setLastExportName] = useState<string>('SYNAPSE_4K_UHD_Showcase.webm');

  // High-frequency mutable refs for zero-GC 60fps playback & recording
  const elapsedRef = useRef(0);
  const playingRef = useRef(true);
  const forceMonitorDrawRef = useRef(true);
  const activeChapterIdRef = useRef<string | null>(null);
  const spokenChapterKeyRef = useRef<string | null>(null);
  const firedCuesRef = useRef<Set<string>>(new Set());
  const dissolveTimerRef = useRef(1.0); // 0..1 over 0.65s
  const prevSnapshotRef = useRef<HTMLCanvasElement | null>(null);
  const cinemaPlatesRef = useRef<CinemaPlateSet | null>(null);
  const exportCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const audioEngineRef = useRef<CinemaAudioEngine | null>(null);
  const voiceBuffersRef = useRef<Map<string, AudioBuffer>>(new Map());
  const voiceInflightRef = useRef<Map<string, Promise<AudioBuffer | null>>>(new Map());
  const activeUtteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const browserSpeakTimerRef = useRef<number | null>(null);

  const latestRef = useRef({
    webglCanvas,
    maleCns,
    telemetry,
    history,
    aspectFraming,
    colorGrade,
    audioEnabled,
    voiceoverEnabled,
    voiceEngineMode,
    narratorVoice,
    showSubtitles,
    scoreLayerOn,
    foleyLayerOn,
    masterVolume,
    resolution,
  });
  latestRef.current = {
    webglCanvas,
    maleCns,
    telemetry,
    history,
    aspectFraming,
    colorGrade,
    audioEnabled,
    voiceoverEnabled,
    voiceEngineMode,
    narratorVoice,
    showSubtitles,
    scoreLayerOn,
    foleyLayerOn,
    masterVolume,
    resolution,
  };
  playingRef.current = playing;

  const stopBrowserSpeech = useCallback(() => {
    if (browserSpeakTimerRef.current !== null) {
      window.clearTimeout(browserSpeakTimerRef.current);
      browserSpeakTimerRef.current = null;
    }
    activeUtteranceRef.current = null;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
          window.speechSynthesis.cancel();
        }
      } catch {
        // Ignore
      }
    }
    audioEngineRef.current?.setExternalVoiceSpeaking(false);
  }, []);

  const speakChapterInBrowser = useCallback((text: string, voiceId: NarratorVoiceId) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    if (browserSpeakTimerRef.current !== null) {
      window.clearTimeout(browserSpeakTimerRef.current);
      browserSpeakTimerRef.current = null;
    }

    const doSpeak = () => {
      try {
        const synth = window.speechSynthesis;
        if (synth.paused) synth.resume();
        const spoken = formatSpokenPronunciation(text);
        const utter = new SpeechSynthesisUtterance(spoken);
        // Retain utterance in ref so Chromium/Safari never garbage-collects it mid-sentence
        activeUtteranceRef.current = utter;
        const voices = synth.getVoices();
        const wantFemale = voiceId === 'Kore';
        const preferred =
          voices.find(
            (v) =>
              /en[-_]/i.test(v.lang) &&
              (wantFemale
                ? /ava|aria|samantha|google us english|natural|jenny|zira/i.test(v.name)
                : /andrew|guy|daniel|google uk english male|alex|david|natural/i.test(v.name)),
          ) ??
          voices.find((v) => /en[-_]/i.test(v.lang)) ??
          null;
        if (preferred) utter.voice = preferred;
        utter.rate = 1.07;
        utter.pitch = wantFemale ? 1.02 : 0.92;
        utter.volume = Math.min(1, latestRef.current.masterVolume);
        utter.onstart = () => audioEngineRef.current?.setExternalVoiceSpeaking(true);
        utter.onend = () => {
          if (activeUtteranceRef.current === utter) activeUtteranceRef.current = null;
          audioEngineRef.current?.setExternalVoiceSpeaking(false);
        };
        utter.onerror = () => {
          if (activeUtteranceRef.current === utter) activeUtteranceRef.current = null;
          audioEngineRef.current?.setExternalVoiceSpeaking(false);
        };
        synth.speak(utter);
      } catch {
        audioEngineRef.current?.setExternalVoiceSpeaking(false);
      }
    };

    try {
      const synth = window.speechSynthesis;
      if (synth.speaking || synth.pending) {
        synth.cancel();
        // Avoid Chromium's same-tick cancel()+speak() race condition
        browserSpeakTimerRef.current = window.setTimeout(doSpeak, 45);
      } else {
        doSpeak();
      }
    } catch {
      audioEngineRef.current?.setExternalVoiceSpeaking(false);
    }
  }, []);

  // Fetch & decode one chapter's studio voiceover WAV from server Gemini 3.8 TTS (cached per voice+chapter)
  const ensureChapterVoiceBuffer = useCallback(
    async (chapterId: string, voiceId: NarratorVoiceId): Promise<AudioBuffer | null> => {
      const key = `${voiceId}:${chapterId}`;
      const existing = voiceBuffersRef.current.get(key);
      if (existing) return existing;

      const inflight = voiceInflightRef.current.get(key);
      if (inflight) return inflight;

      const chapter = SHOWCASE_CHAPTERS.find((c) => c.id === chapterId);
      const voiceSpec = NARRATOR_VOICES.find((v) => v.id === voiceId) ?? NARRATOR_VOICES[0];
      if (!chapter) return null;

      const p = (async () => {
        try {
          const prebuiltUrl = getPrebuiltVoiceoverUrl(voiceSpec.id, chapter.id);
          let res: Response | null = null;
          if (prebuiltUrl) {
            const staticRes = await fetch(prebuiltUrl);
            if (staticRes.ok) {
              res = staticRes;
            }
          }
          if (!res) {
            res = await fetch('/api/voiceover/synthesize', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                text: formatSpokenPronunciation(chapter.voiceover),
                voiceName: voiceSpec.id,
                style: `${voiceSpec.style}. ${chapter.voiceStyleCue}`,
              }),
            });
          }
          if (!res.ok) {
            const errJson = (await res.json().catch(() => ({}))) as { error?: string };
            throw new Error(errJson.error || `HTTP ${res.status}`);
          }
          const audioBytes = await res.arrayBuffer();
          const decoded = await audioEngineRef.current?.decodeVoiceoverWav(audioBytes);
          if (!decoded) return null;

          voiceBuffersRef.current.set(key, decoded);
          // Count how many chapters are ready for the currently selected voice
          let ready = 0;
          for (const ch of SHOWCASE_CHAPTERS) {
            if (voiceBuffersRef.current.has(`${latestRef.current.narratorVoice}:${ch.id}`)) {
              ready += 1;
            }
          }
          setVoiceReadyCount(ready);
          setVoiceError(null);
          return decoded;
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Studio voiceover unavailable.';
          setVoiceError(msg);
          return null;
        } finally {
          voiceInflightRef.current.delete(key);
        }
      })();

      voiceInflightRef.current.set(key, p);
      return p;
    },
    [],
  );

  // Feed real MaleCNS v1.0 connectome payload into live 3D brain mesh whenever available
  useEffect(() => {
    if (maleCns) {
      directorApiRef.current?.setMaleCnsData(maleCns);
    }
  }, [directorApiRef, maleCns]);

  // Preload all 5 photorealistic Gemini cinema plates, snapshot canvas, & realistic cinema/foley audio engine
  useEffect(() => {
    onEnsureRunning();

    cinemaPlatesRef.current = preloadCinemaPlates();
    if (maleCns) {
      directorApiRef.current?.setMaleCnsData(maleCns);
    }

    const snap = document.createElement('canvas');
    snap.width = 1920;
    snap.height = 1080;
    prevSnapshotRef.current = snap;

    const audio = new CinemaAudioEngine();
    audioEngineRef.current = audio;
    audio.start({
      muted: false,
      scoreEnabled: true,
      foleyEnabled: true,
    });

    const unlockOnGesture = () => {
      audio.ensureUnlocked();
    };
    window.addEventListener('pointerdown', unlockOnGesture, { passive: true });
    window.addEventListener('keydown', unlockOnGesture, { passive: true });

    return () => {
      window.removeEventListener('pointerdown', unlockOnGesture);
      window.removeEventListener('keydown', unlockOnGesture);
      stopBrowserSpeech();
      directorApiRef.current?.setBrainScene(null);
      directorApiRef.current?.setCinemaRig(null);
      directorApiRef.current?.restoreViewportResolution();
      directorApiRef.current?.clearHurdles();
      directorApiRef.current?.setEnvironment('daylight');
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
      audio.dispose();
    };
  }, [directorApiRef, onEnsureRunning, stopBrowserSpeech]);

  // Detect server voiceover engine (Gemini Studio TTS or built-in Neural Studio Voice)
  useEffect(() => {
    let active = true;
    // Warm up browser speech voice list in background as secondary fallback
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.getVoices();
    }

    fetch('/api/voiceover/status')
      .then((r) =>
        r.ok
          ? (r.json() as Promise<{ available?: boolean; label?: string }>)
          : { available: false, label: 'Browser Voice' },
      )
      .then((data) => {
        if (!active) return;
        setVoiceEngineMode(data.available ? 'studio' : 'browser');
        if (data.label) setVoiceProviderLabel(data.label);
      })
      .catch(() => {
        if (active) {
          setVoiceEngineMode('browser');
          setVoiceProviderLabel('Browser Voice');
        }
      });
    return () => {
      active = false;
    };
  }, []);

  // Progressively synthesize & cache studio narration clips (active chapter first, then pairs)
  useEffect(() => {
    if (!voiceoverEnabled) {
      audioEngineRef.current?.stopVoiceover();
      stopBrowserSpeech();
      return;
    }
    if (voiceEngineMode !== 'studio') {
      spokenChapterKeyRef.current = null;
      return;
    }

    let cancelled = false;
    setVoiceError(null);
    let readyNow = 0;
    for (const ch of SHOWCASE_CHAPTERS) {
      if (voiceBuffersRef.current.has(`${narratorVoice}:${ch.id}`)) readyNow += 1;
    }
    setVoiceReadyCount(readyNow);
    spokenChapterKeyRef.current = null;

    const prefetchAll = async () => {
      setVoiceSynthesizing(true);
      const activeCh = getChapterAtTime(elapsedRef.current);
      // 1. Prioritize active chapter immediately so playback voice starts right away
      const firstBuf = await ensureChapterVoiceBuffer(activeCh.id, narratorVoice);
      if (cancelled) return;
      if (!firstBuf) {
        // Automatic fallback to live browser voice if server synthesis is unreachable
        setVoiceSynthesizing(false);
        setVoiceEngineMode('browser');
        setVoiceProviderLabel('Browser Voice');
        return;
      }

      // 2. Prefetch remaining chapters in pairs for fast full-sequence readiness
      const rest = SHOWCASE_CHAPTERS.filter((c) => c.id !== activeCh.id);
      for (let i = 0; i < rest.length; i += 2) {
        if (cancelled) break;
        const batch = rest.slice(i, i + 2);
        await Promise.all(batch.map((ch) => ensureChapterVoiceBuffer(ch.id, narratorVoice)));
      }
      if (!cancelled) setVoiceSynthesizing(false);
    };

    void prefetchAll();
    return () => {
      cancelled = true;
    };
  }, [ensureChapterVoiceBuffer, narratorVoice, stopBrowserSpeech, voiceEngineMode, voiceoverEnabled]);

  useEffect(() => {
    if (audioEngineRef.current) {
      audioEngineRef.current.setMuted(!audioEnabled);
    }
    if (!audioEnabled) {
      audioEngineRef.current?.stopVoiceover();
      stopBrowserSpeech();
    }
  }, [audioEnabled, stopBrowserSpeech]);

  useEffect(() => {
    if (!playing) {
      audioEngineRef.current?.stopVoiceover();
      stopBrowserSpeech();
      spokenChapterKeyRef.current = null;
    }
  }, [playing, stopBrowserSpeech]);

  useEffect(() => {
    if (audioEngineRef.current) {
      audioEngineRef.current.setLayerMix({
        scoreEnabled: scoreLayerOn,
        foleyEnabled: foleyLayerOn,
        masterVolume,
      });
    }
  }, [scoreLayerOn, foleyLayerOn, masterVolume]);

  useEffect(() => {
    return () => {
      if (lastExportUrl) URL.revokeObjectURL(lastExportUrl);
    };
  }, [lastExportUrl]);

  const captureCrossDissolveSnapshot = useCallback(() => {
    const snap = prevSnapshotRef.current;
    const monitor = monitorCanvasRef.current;
    if (!snap || !monitor || monitor.width === 0) return;
    const sctx = snap.getContext('2d');
    if (!sctx) return;
    try {
      sctx.drawImage(monitor, 0, 0, snap.width, snap.height);
      dissolveTimerRef.current = 0;
    } catch {
      // Ignore
    }
  }, []);

  const stopExport = useCallback(() => {
    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== 'inactive') {
      rec.stop();
    }
    mediaRecorderRef.current = null;
    exportCanvasRef.current = null;
    directorApiRef.current?.restoreViewportResolution();
    setIsExporting(false);
  }, [directorApiRef]);

  const seekTo = useCallback(
    (targetSec: number, withDissolve = true) => {
      const clamped = Math.max(0, Math.min(SHOWCASE_TOTAL_SEC - 0.05, targetSec));
      if (withDissolve) {
        captureCrossDissolveSnapshot();
      }
      elapsedRef.current = clamped;
      forceMonitorDrawRef.current = true;
      setUiSec(clamped);
      firedCuesRef.current.clear();
      spokenChapterKeyRef.current = null;
      audioEngineRef.current?.stopVoiceover();
      stopBrowserSpeech();

      const dir = computeCinemaDirectorState(clamped);
      const ch = dir.chapter;
      if (ch.cues) {
        for (const c of ch.cues) {
          if (c.atSec < clamped) firedCuesRef.current.add(c.id);
        }
      }
      activeChapterIdRef.current = ch.id;
      const api = directorApiRef.current;
      if (api) {
        if (latestRef.current.maleCns) {
          api.setMaleCnsData(latestRef.current.maleCns);
        }
        api.clearHurdles();
        api.setEnvironment(ch.environmentCondition);
        api.setBrainScene(dir.brainState);
        api.setCinemaRig({
          active: !dir.brainState.active,
          ...ch.camStart,
          dampRate: ch.dampRate,
          snapNext: true,
        });
      }
    },
    [captureCrossDissolveSnapshot, directorApiRef, stopBrowserSpeech],
  );

  // === MASTER 30FPS CINEMA RENDER & CHOREOGRAPHY LOOP (ZERO REACT RE-RENDERS) ===
  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();
    let lastUiSync = 0;
    let lastMonitorDrawTs = 0;
    const DISSOLVE_DURATION = 0.65;

    const tick = (ts: number) => {
      const rawDt = Math.max(0.001, (ts - lastTs) / 1000);
      const dt = Math.min(0.06, rawDt);
      lastTs = ts;

      if (playingRef.current) {
        let next = elapsedRef.current + dt;
        if (next >= SHOWCASE_TOTAL_SEC) {
          if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
            next = SHOWCASE_TOTAL_SEC;
            elapsedRef.current = next;
            setUiSec(next);
            setPlaying(false);
            stopExport();
          } else {
            next = 0;
            firedCuesRef.current.clear();
            activeChapterIdRef.current = null;
            spokenChapterKeyRef.current = null;
            dissolveTimerRef.current = 1;
            stopBrowserSpeech();
          }
        }
        elapsedRef.current = next;
      }

      const curSec = elapsedRef.current;
      const dir = computeCinemaDirectorState(curSec);
      const ch = dir.chapter;
      const api = directorApiRef.current;

      // Chapter transition trigger (smooth cross-dissolve between rover chapters; clean cut into/out of 3D brain)
      let chapterChanged = false;
      if (activeChapterIdRef.current !== ch.id) {
        chapterChanged = true;
        const prevChId = activeChapterIdRef.current;
        const isFirstInit = prevChId === null;
        if (!isFirstInit) {
          const prevWasBrain = prevChId === 'thesis' || prevChId === 'connectome';
          if (!prevWasBrain && !dir.brainState.active) {
            captureCrossDissolveSnapshot();
          } else {
            dissolveTimerRef.current = 1;
          }
          const chIdx = SHOWCASE_CHAPTERS.findIndex((c) => c.id === ch.id);
          audioEngineRef.current?.triggerTransitionSwell(Math.max(0, chIdx));
          if (ch.id === 'relaydn' || ch.id === 'outcomes') {
            audioEngineRef.current?.triggerCinematicBassImpact(0.32);
          }
        }
        activeChapterIdRef.current = ch.id;
        if (api && !dir.brainState.active) {
          api.setEnvironment(ch.environmentCondition);
        }
      }

      // Advance smooth cross-dissolve using real wall-clock delta so software WebGL never freezes a dissolve
      if (dissolveTimerRef.current < 1) {
        dissolveTimerRef.current = Math.min(1, dissolveTimerRef.current + Math.min(0.25, rawDt) / DISSOLVE_DURATION);
      }

      // Continuous eased 3D brain / rover camera choreography (zero React state!)
      if (api) {
        if (latestRef.current.maleCns) {
          api.setMaleCnsData(latestRef.current.maleCns);
        }
        api.setBrainScene(dir.brainState);
        if (!dir.brainState.active) {
          const e = easeInOutCubic(dir.chFrac);
          api.setCinemaRig({
            active: true,
            distance: ch.camStart.distance + (ch.camEnd.distance - ch.camStart.distance) * e,
            height: ch.camStart.height + (ch.camEnd.height - ch.camStart.height) * e,
            azimuthRad: ch.camStart.azimuthRad + (ch.camEnd.azimuthRad - ch.camStart.azimuthRad) * e,
            lookAhead: ch.camStart.lookAhead + (ch.camEnd.lookAhead - ch.camStart.lookAhead) * e,
            lookHeight: ch.camStart.lookHeight + (ch.camEnd.lookHeight - ch.camStart.lookHeight) * e,
            fov: ch.camStart.fov + (ch.camEnd.fov - ch.camStart.fov) * e,
            dampRate: ch.dampRate,
            snapNext: chapterChanged ? true : undefined,
          });
        } else {
          api.setCinemaRig(null);
        }

        // Fire live timed cues (barrier drop, looming drone, glare -> night -> dust) + realistic foley SFX
        if (ch.cues && playingRef.current) {
          for (const cue of ch.cues) {
            if (curSec >= cue.atSec && !firedCuesRef.current.has(cue.id)) {
              firedCuesRef.current.add(cue.id);
              if (cue.action === 'drop_barrier') {
                api.spawnHurdleAhead('drop_barrier');
                audioEngineRef.current?.triggerImpactThud();
              } else if (cue.action === 'spawn_looming') {
                api.spawnHurdleAhead('spawn_looming');
                audioEngineRef.current?.triggerLoomingWhoosh();
              } else if (cue.action === 'clear_hurdles') {
                api.clearHurdles();
              } else if (cue.action === 'set_env' && cue.envCondition) {
                captureCrossDissolveSnapshot();
                api.setEnvironment(cue.envCondition);
                audioEngineRef.current?.triggerEnvironmentShift(cue.envCondition);
              }
            }
          }
        }
      }

      const cur = latestRef.current;

      // Trigger synchronized Studio Voice or Browser Voice narration once per chapter
      if (playingRef.current && cur.audioEnabled && cur.voiceoverEnabled) {
        const voiceKey = `${cur.voiceEngineMode}:${cur.narratorVoice}:${ch.id}`;
        if (spokenChapterKeyRef.current !== voiceKey) {
          if (cur.voiceEngineMode === 'studio') {
            const buf = voiceBuffersRef.current.get(`${cur.narratorVoice}:${ch.id}`);
            if (buf) {
              const intoChapter = Math.max(0, curSec - ch.startSec);
              // On initial opening load, if Chapter 01 audio finishes arriving within 2s, lock back to 00:00 so word 1 is never clipped
              if (ch.id === 'thesis' && intoChapter > 0.15 && intoChapter < 2.2 && mediaRecorderRef.current?.state !== 'recording') {
                elapsedRef.current = 0;
              }
              const offsetSec = intoChapter < 1.8 ? 0 : Math.max(0, intoChapter - 0.15);
              spokenChapterKeyRef.current = voiceKey;
              if (offsetSec < buf.duration - 0.35) {
                audioEngineRef.current?.playVoiceoverBuffer(buf, offsetSec);
              }
            }
          } else if (cur.voiceEngineMode === 'browser') {
            spokenChapterKeyRef.current = voiceKey;
            speakChapterInBrowser(ch.voiceover, cur.narratorVoice);
          }
        }
      }

      // Update continuous physics-driven rover foley, Martian wind & evolving film score
      const chIdx = SHOWCASE_CHAPTERS.findIndex((c) => c.id === ch.id);
      const activeEnv = cur.telemetry?.environmentCondition ?? ch.environmentCondition;
      audioEngineRef.current?.updateLiveMix({
        playing: playingRef.current,
        chapterIndex: Math.max(0, chIdx),
        chapterId: ch.id,
        elapsedSec: curSec,
        environment: activeEnv,
        telemetry: cur.telemetry,
        scoreEnabled: cur.scoreLayerOn,
        foleyEnabled: cur.foleyLayerOn,
      });

      // 1. Render 1080p Live Program Monitor (30fps active, ~8fps while paused unless seeking/dissolving)
      const isActivelyRecording = mediaRecorderRef.current?.state === 'recording';
      const monIntervalMs = isActivelyRecording || playingRef.current || dissolveTimerRef.current < 1 ? 30 : 120;
      const shouldDrawMonitor = forceMonitorDrawRef.current || ts - lastMonitorDrawTs >= monIntervalMs;
      if ((shouldDrawMonitor || isActivelyRecording) && api) {
        api.renderNow();
      }
      const mon = monitorCanvasRef.current;
      if (mon && shouldDrawMonitor) {
        lastMonitorDrawTs = ts;
        forceMonitorDrawRef.current = false;
        if (mon.width !== 1920 || mon.height !== 1080) {
          mon.width = 1920;
          mon.height = 1080;
        }
        const mctx = mon.getContext('2d');
        if (mctx) {
          renderCinemaFrame({
            ctx: mctx,
            pixelWidth: 1920,
            pixelHeight: 1080,
            webglCanvas: cur.webglCanvas,
            cinemaPlates: cinemaPlatesRef.current,
            prevSnapshotCanvas: prevSnapshotRef.current,
            dissolveProgress: dissolveTimerRef.current,
            chapter: ch,
            elapsedSec: curSec,
            telemetry: cur.telemetry,
            history: cur.history,
            aspectFraming: cur.aspectFraming,
            colorGrade: cur.colorGrade,
            showSubtitles: cur.showSubtitles,
          });
        }
      }

      // 2. If exporting 4K UHD / 2K / 1080p master, render true native target pixels directly to export canvas!
      const exp = exportCanvasRef.current;
      if (exp && isActivelyRecording) {
        const ectx = exp.getContext('2d');
        if (ectx) {
          renderCinemaFrame({
            ctx: ectx,
            pixelWidth: exp.width,
            pixelHeight: exp.height,
            webglCanvas: cur.webglCanvas,
            cinemaPlates: cinemaPlatesRef.current,
            prevSnapshotCanvas: prevSnapshotRef.current,
            dissolveProgress: dissolveTimerRef.current,
            chapter: ch,
            elapsedSec: curSec,
            telemetry: cur.telemetry,
            history: cur.history,
            aspectFraming: cur.aspectFraming,
            colorGrade: cur.colorGrade,
            showSubtitles: cur.showSubtitles,
          });
        }
      }

      // 3. Throttled UI timeline/timecode & live audio meter update (~10 Hz)
      if (ts - lastUiSync > 95) {
        lastUiSync = ts;
        setUiSec(curSec);
        setVuLevel(audioEngineRef.current?.getMeterLevel() ?? 0);
        setAudioBlocked(audioEngineRef.current?.getState() === 'suspended');
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [captureCrossDissolveSnapshot, directorApiRef, speakChapterInBrowser, stopExport]);

  const handleEnableAudioAndSpeak = useCallback(async () => {
    setAudioEnabled(true);
    setVoiceoverEnabled(true);
    audioEngineRef.current?.start({
      muted: false,
      scoreEnabled: scoreLayerOn,
      foleyEnabled: foleyLayerOn,
    });
    audioEngineRef.current?.ensureUnlocked();
    setAudioBlocked(false);

    const ch = getChapterAtTime(elapsedRef.current);
    const voiceKey = `${voiceEngineMode}:${narratorVoice}:${ch.id}`;
    if (voiceEngineMode === 'studio') {
      const buf =
        voiceBuffersRef.current.get(`${narratorVoice}:${ch.id}`) ??
        (await ensureChapterVoiceBuffer(ch.id, narratorVoice));
      if (buf) {
        spokenChapterKeyRef.current = voiceKey;
        audioEngineRef.current?.playVoiceoverBuffer(buf, 0);
        return;
      }
    }
    spokenChapterKeyRef.current = `browser:${narratorVoice}:${ch.id}`;
    speakChapterInBrowser(ch.voiceover, narratorVoice);
  }, [
    ensureChapterVoiceBuffer,
    foleyLayerOn,
    narratorVoice,
    scoreLayerOn,
    speakChapterInBrowser,
    voiceEngineMode,
  ]);

  const handleTogglePlay = useCallback(() => {
    if (audioEnabled) {
      audioEngineRef.current?.start({
        muted: !audioEnabled,
        scoreEnabled: scoreLayerOn,
        foleyEnabled: foleyLayerOn,
      });
      audioEngineRef.current?.ensureUnlocked();
    }
    setPlaying((p) => !p);
  }, [audioEnabled, scoreLayerOn, foleyLayerOn]);

  const handleStart4KExport = useCallback(async () => {
    setExportError(null);
    if (typeof MediaRecorder === 'undefined') {
      setExportError('MediaRecorder is unavailable in this browser.');
      return;
    }

    // Ensure all 8 studio voiceover clips are decoded before rolling 4K master recording
    if (audioEnabled && voiceoverEnabled && voiceEngineMode === 'studio') {
      setPreparingExportVoice(true);
      for (const ch of SHOWCASE_CHAPTERS) {
        const ok = await ensureChapterVoiceBuffer(ch.id, narratorVoice);
        if (!ok) break;
      }
      setPreparingExportVoice(false);
    }

    const spec = EXPORT_RESOLUTIONS[resolution];
    const expCanvas = document.createElement('canvas');
    expCanvas.width = spec.width;
    expCanvas.height = spec.height;
    exportCanvasRef.current = expCanvas;

    // Boost WebGL canvas capture resolution cleanly for razor-sharp 4K / 2K mastering
    directorApiRef.current?.setExportResolution(spec.width, spec.height);

    // Ensure realistic cinema score + rover foley audio is running for synchronized 4K muxing
    let audioTrack: MediaStreamTrack | null = null;
    if (audioEnabled && audioEngineRef.current) {
      audioEngineRef.current.start({
        muted: false,
        scoreEnabled: scoreLayerOn,
        foleyEnabled: foleyLayerOn,
      });
      audioTrack = audioEngineRef.current.getAudioTrack();
    }

    let videoStream: MediaStream;
    try {
      videoStream = expCanvas.captureStream(30);
    } catch {
      directorApiRef.current?.restoreViewportResolution();
      setExportError('Canvas stream capture is restricted in this browser.');
      return;
    }

    const combinedStream = new MediaStream([
      ...videoStream.getVideoTracks(),
      ...(audioTrack ? [audioTrack] : []),
    ]);

    const mimeCandidates = audioTrack
      ? ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']
      : ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
    const mimeType = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) ?? '';

    recordedChunksRef.current = [];
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(
        combinedStream,
        mimeType
          ? { mimeType, videoBitsPerSecond: spec.bitrate }
          : { videoBitsPerSecond: spec.bitrate },
      );
    } catch {
      directorApiRef.current?.restoreViewportResolution();
      setExportError('Failed to start 4K WebM encoder in this browser.');
      return;
    }

    const filename = `SYNAPSE_${resolution.toUpperCase()}_Showcase.webm`;
    setLastExportName(filename);

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) recordedChunksRef.current.push(ev.data);
    };
    recorder.onstop = () => {
      videoStream.getTracks().forEach((t) => t.stop());
      directorApiRef.current?.restoreViewportResolution();
      if (recordedChunksRef.current.length === 0) return;
      const blob = new Blob(recordedChunksRef.current, { type: mimeType || 'video/webm' });
      const url = URL.createObjectURL(blob);
      setLastExportUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return url;
      });
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    };

    seekTo(0, false);
    dissolveTimerRef.current = 1;
    setPlaying(true);
    mediaRecorderRef.current = recorder;
    setIsExporting(true);
    recorder.start(250);
  }, [
    audioEnabled,
    directorApiRef,
    ensureChapterVoiceBuffer,
    foleyLayerOn,
    narratorVoice,
    resolution,
    scoreLayerOn,
    seekTo,
    voiceEngineMode,
    voiceoverEnabled,
  ]);

  const handleTimelineScrub = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!timelineRef.current || isExporting) return;
    audioEngineRef.current?.ensureUnlocked();
    const rect = timelineRef.current.getBoundingClientRect();
    const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    seekTo(frac * SHOWCASE_TOTAL_SEC, false);
  };

  const handleCopyScript = () => {
    navigator.clipboard?.writeText(buildFullVoiceoverScript()).then(() => {
      setCopiedScript(true);
      window.setTimeout(() => setCopiedScript(false), 2000);
    });
  };

  const curChapter = getChapterAtTime(uiSec);
  const playheadPct = Math.min(100, (uiSec / SHOWCASE_TOTAL_SEC) * 100);
  const resSpec = EXPORT_RESOLUTIONS[resolution];

  return (
    <div
      className="fixed inset-0 z-40 flex flex-col bg-[#070A12] text-slate-100 select-none"
      aria-label="SYNAPSE 4K Cinema Editor"
    >
      {/* === TOP EDITOR BAR (DaVinci / Pro NLE Discipline) === */}
      {!theaterMode && (
        <header className="flex h-12 shrink-0 items-center justify-between border-b border-white/[0.08] bg-[#0C111C]/90 px-4 backdrop-blur-md shadow-[0_1px_0_rgba(255,255,255,0.04)]">
          <div className="flex items-center gap-4 min-w-0">
            <SynapseLogo />
            <span className="text-xs font-mono-tabular text-slate-400 truncate">
              Master Sequence · {resSpec.label} ({resSpec.badge}) · 30 fps
            </span>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {isExporting && (
              <span className="inline-flex items-center gap-1.5 rounded-md border border-rose-500/60 bg-rose-950/75 px-2.5 py-1 font-mono-tabular text-[11px] font-semibold text-rose-200 shadow-[0_0_14px_rgba(244,63,94,0.2)]">
                MASTERING {resSpec.label} · {Math.round(playheadPct)}%
              </span>
            )}
            <span className="font-mono-tabular text-xs text-sky-300">
              {formatTimecode(uiSec, true)} / {formatTimecode(SHOWCASE_TOTAL_SEC, true)}
            </span>
            <button
              type="button"
              onClick={() => setTheaterMode(true)}
              title="Fullscreen Clean Program Monitor"
              className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.08] bg-white/[0.04] px-2.5 py-1 text-[11px] text-slate-300 hover:border-white/[0.16] hover:text-white transition-all"
            >
              <Maximize2 className="h-3.5 w-3.5" />
              Theater
            </button>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.08] bg-white/[0.04] px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-white/[0.16] hover:text-white transition-all"
            >
              <X className="h-3.5 w-3.5" />
              Exit
            </button>
          </div>
        </header>
      )}

      {/* === MAIN EDITOR STAGE: 4K PROGRAM MONITOR + MASTER INSPECTOR === */}
      <div className="flex flex-1 min-h-0 overflow-hidden">
        {/* Center Live Graded Cinema Monitor */}
        <div
          className="relative flex flex-1 items-center justify-center bg-[#05070E] p-3 min-w-0"
          style={{
            backgroundImage:
              'radial-gradient(ellipse 70% 45% at 50% 0%, rgba(56, 189, 248, 0.06), transparent 72%)',
          }}
        >
          <div
            className="relative flex max-h-full max-w-full items-center justify-center overflow-hidden rounded-lg border border-white/[0.1] bg-black shadow-[0_24px_80px_rgba(0,0,0,0.85)]"
            style={{ aspectRatio: '16 / 9', width: theaterMode ? '100%' : 'min(100%, 100vh * 1.38)' }}
          >
            <canvas
              ref={monitorCanvasRef}
              data-testid="showcase-monitor-canvas"
              onClick={handleTogglePlay}
              className="block h-full w-full cursor-pointer"
              aria-label="SYNAPSE 4K Master Program Monitor"
            />
            {audioBlocked && audioEnabled && playing && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  void handleEnableAudioAndSpeak();
                }}
                className="absolute inset-0 m-auto flex h-12 w-fit items-center gap-2.5 rounded-lg border border-amber-400/60 bg-[#0C111C]/95 px-5 text-xs font-semibold text-slate-100 shadow-[0_0_24px_rgba(245,158,11,0.2)] hover:bg-[#141C2E] hover:text-white transition-all"
              >
                <Volume2 className="h-4 w-4 text-amber-400" />
                Click to Enable Voiceover &amp; Sound
              </button>
            )}
          </div>

          {theaterMode && (
            <button
              type="button"
              onClick={() => setTheaterMode(false)}
              className="absolute top-3 right-3 inline-flex items-center gap-1.5 rounded-md border border-white/[0.1] bg-[#0C111C]/90 px-2.5 py-1 text-[11px] text-slate-200 backdrop-blur-md hover:text-white"
            >
              <Minimize2 className="h-3.5 w-3.5" />
              Show Editor
            </button>
          )}
        </div>

        {/* Right Master Grade & 4K Export Inspector */}
        {!theaterMode && (
          <aside className="flex w-[274px] shrink-0 flex-col gap-2 border-l border-white/[0.08] bg-[#0C111C]/90 p-2.5 backdrop-blur-md overflow-y-auto">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-200 border-b border-white/[0.08] pb-1.5">
              <Sliders className="h-3.5 w-3.5 text-sky-400" />
              <span>Master Inspector</span>
            </div>

            {/* Export Resolution Selector */}
            <div>
              <div className="mb-1 text-[10.5px] font-medium text-slate-400">
                Export Resolution
              </div>
              <div className="space-y-1">
                {(['4k', '2k', '1080p'] as const).map((id) => {
                  const s = EXPORT_RESOLUTIONS[id];
                  const active = resolution === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      disabled={isExporting}
                      onClick={() => setResolution(id)}
                      className={`flex w-full items-center justify-between rounded-md border px-2 py-1 text-left text-[11px] transition-all ${
                        active
                          ? 'border-sky-400/50 bg-sky-500/15 text-sky-100 shadow-[0_0_12px_rgba(56,189,248,0.14)]'
                          : 'border-white/[0.07] bg-[#080C16]/90 text-slate-300 hover:border-white/[0.16]'
                      } disabled:opacity-50`}
                    >
                      <span className="font-semibold">{s.label}</span>
                      <span className="font-mono-tabular text-[10px] text-slate-400">
                        {s.badge}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Aspect Framing & Color Grade LUT */}
            <div className="grid grid-cols-2 gap-1.5">
              <div>
                <div className="mb-1 text-[10.5px] font-medium text-slate-400">Framing</div>
                <div className="grid grid-cols-2 gap-1 text-[10px]">
                  {(
                    [
                      { id: '2.39:1', label: '2.39' },
                      { id: '16:9', label: '16:9' },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => {
                        forceMonitorDrawRef.current = true;
                        setAspectFraming(f.id);
                      }}
                      className={`rounded-md border py-1 font-medium transition-all ${
                        aspectFraming === f.id
                          ? 'border-sky-400/50 bg-sky-500/15 text-sky-100'
                          : 'border-white/[0.07] bg-[#080C16]/90 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <div className="mb-1 text-[10.5px] font-medium text-slate-400">Grade LUT</div>
                <div className="grid grid-cols-3 gap-0.5 text-[10px]">
                  {(
                    [
                      { id: 'obsidian', label: 'Obs' },
                      { id: 'mars_filmic', label: 'Film' },
                      { id: 'neutral', label: 'Raw' },
                    ] as const
                  ).map((g) => (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => {
                        forceMonitorDrawRef.current = true;
                        setColorGrade(g.id);
                      }}
                      className={`rounded-md border py-1 font-medium transition-all ${
                        colorGrade === g.id
                          ? 'border-sky-400/50 bg-sky-500/15 text-sky-100'
                          : 'border-white/[0.07] bg-[#080C16]/90 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {g.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Studio Documentary Voiceover & Subtitles */}
            <div className="space-y-1.5 rounded-lg border border-white/[0.08] bg-[#101624]/85 p-2 text-xs shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-200">
                  <Mic className="h-3.5 w-3.5 text-amber-400" />
                  <span>Studio Voiceover</span>
                </span>
                <button
                  type="button"
                  onClick={() => setVoiceoverEnabled((v) => !v)}
                  className={`rounded border px-2 py-0.5 text-[10px] font-medium ${
                    voiceoverEnabled
                      ? 'border-sky-400/50 bg-sky-500/15 text-sky-100'
                      : 'border-white/[0.08] bg-[#080C16] text-slate-400'
                  }`}
                >
                  {voiceoverEnabled ? 'On' : 'Off'}
                </button>
              </div>

              <select
                aria-label="Narrator Voice Persona"
                disabled={!voiceoverEnabled || isExporting}
                value={narratorVoice}
                onChange={(e) => setNarratorVoice(e.target.value as NarratorVoiceId)}
                className="w-full rounded-md border border-white/[0.09] bg-[#080C16] px-2 py-1 text-[11px] text-slate-100 focus:border-sky-400 focus:outline-none disabled:opacity-50"
              >
                {NARRATOR_VOICES.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.label} — {v.role}
                  </option>
                ))}
              </select>

              <div className="flex items-center justify-between text-[10px]">
                <span className="font-mono-tabular text-slate-400 truncate pr-2">
                  {voiceEngineMode === 'browser'
                    ? 'Browser Voice (Live)'
                    : voiceEngineMode === 'checking'
                      ? 'Initializing voice...'
                      : voiceSynthesizing
                        ? `${voiceProviderLabel} ${voiceReadyCount}/${SHOWCASE_CHAPTERS.length}...`
                        : `${voiceProviderLabel} ${voiceReadyCount}/${SHOWCASE_CHAPTERS.length} ready`}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    forceMonitorDrawRef.current = true;
                    setShowSubtitles((s) => !s);
                  }}
                  className={`inline-flex shrink-0 items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium ${
                    showSubtitles
                      ? 'border-sky-400/50 bg-sky-500/15 text-sky-100'
                      : 'border-white/[0.07] bg-[#080C16] text-slate-500'
                  }`}
                >
                  <Subtitles className="h-3 w-3" />
                  {showSubtitles ? 'CC On' : 'CC Off'}
                </button>
              </div>
              <button
                type="button"
                disabled={!voiceoverEnabled || isExporting}
                onClick={() => void handleEnableAudioAndSpeak()}
                className="flex w-full items-center justify-center gap-1.5 rounded-md border border-white/[0.08] bg-[#080C16]/90 py-1 text-[10.5px] font-medium text-slate-200 hover:border-sky-400/50 hover:text-white disabled:opacity-40 transition-all"
              >
                <Volume2 className="h-3 w-3" />
                Speak Current Scene Now
              </button>
              {voiceError && voiceEngineMode === 'studio' && (
                <div className="text-[10px] text-amber-300 leading-snug">{voiceError}</div>
              )}
            </div>

            {/* Realistic Cinema Sound Design & Rover Foley Mixer */}
            <div className="space-y-1.5 rounded-lg border border-white/[0.08] bg-[#101624]/85 p-2 text-xs shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-slate-200">Cinema Sound Design</span>
                <button
                  type="button"
                  onClick={() => {
                    const next = !audioEnabled;
                    setAudioEnabled(next);
                    if (next) {
                      audioEngineRef.current?.start({
                        muted: false,
                        scoreEnabled: scoreLayerOn,
                        foleyEnabled: foleyLayerOn,
                      });
                    }
                  }}
                  className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-medium ${
                    audioEnabled
                      ? 'border-sky-400/50 bg-sky-500/15 text-sky-100'
                      : 'border-white/[0.08] bg-[#080C16] text-slate-400'
                  }`}
                >
                  {audioEnabled ? <Volume2 className="h-3 w-3" /> : <VolumeX className="h-3 w-3" />}
                  {audioEnabled ? 'On' : 'Muted'}
                </button>
              </div>

              <div className="grid grid-cols-2 gap-1 text-[10.5px]">
                <button
                  type="button"
                  onClick={() => setFoleyLayerOn((v) => !v)}
                  className={`rounded-md border py-1 font-medium transition-all ${
                    foleyLayerOn && audioEnabled
                      ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-300'
                      : 'border-white/[0.07] bg-[#080C16]/90 text-slate-500'
                  }`}
                >
                  Rover &amp; Wind
                </button>
                <button
                  type="button"
                  onClick={() => setScoreLayerOn((v) => !v)}
                  className={`rounded-md border py-1 font-medium transition-all ${
                    scoreLayerOn && audioEnabled
                      ? 'border-sky-400/50 bg-sky-500/15 text-sky-200'
                      : 'border-white/[0.07] bg-[#080C16]/90 text-slate-500'
                  }`}
                >
                  Film Score
                </button>
              </div>

              <div>
                <div className="flex items-center justify-between text-[10px] text-slate-400">
                  <span>Master Gain</span>
                  <span className="font-mono-tabular text-slate-300">
                    {Math.round(masterVolume * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.15}
                  max={1}
                  step={0.05}
                  value={masterVolume}
                  onChange={(e) => setMasterVolume(Number(e.target.value))}
                  className="mt-0.5 w-full accent-sky-400 cursor-pointer"
                />
              </div>
            </div>

            {/* Active Shot Summary */}
            <div className="border-t border-white/[0.08] pt-1.5 text-[10.5px]">
              <div className="font-mono-tabular text-sky-300">
                Shot {curChapter.indexLabel} · {SHOT_LABELS[curChapter.id]}
              </div>
              <div className="mt-0.5 font-medium text-slate-100 truncate">{curChapter.headline}</div>
            </div>

            {exportError && (
              <div className="rounded-md border border-amber-400/50 bg-amber-500/12 p-2 text-[11px] text-amber-200">
                {exportError}
              </div>
            )}

            {/* Primary 4K Master Render CTA */}
            <div className="mt-auto space-y-1.5 border-t border-white/[0.08] pt-2">
              {isExporting ? (
                <div className="space-y-1.5">
                  <div className="h-1.5 w-full rounded-full bg-white/[0.08] overflow-hidden">
                    <div
                      className="h-full bg-rose-500 transition-[width] duration-100"
                      style={{ width: `${playheadPct}%` }}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={stopExport}
                    className="flex w-full items-center justify-center gap-1.5 rounded-md bg-rose-500 py-1.5 text-xs font-semibold text-white shadow-[0_0_16px_rgba(244,63,94,0.35)] hover:bg-rose-400 transition-colors"
                  >
                    <Square className="h-3.5 w-3.5" />
                    Stop &amp; Save ({Math.round(playheadPct)}%)
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={preparingExportVoice}
                  onClick={() => void handleStart4KExport()}
                  className="flex w-full items-center justify-center gap-1.5 rounded-md bg-gradient-to-b from-sky-400 to-blue-500 py-2 text-xs font-semibold text-slate-950 shadow-[0_0_22px_rgba(56,189,248,0.32),inset_0_1px_0_rgba(255,255,255,0.45)] hover:from-sky-300 hover:to-blue-400 transition-all disabled:opacity-60"
                >
                  <Film className="h-3.5 w-3.5" />
                  {preparingExportVoice
                    ? `Preparing Voice (${voiceReadyCount}/${SHOWCASE_CHAPTERS.length})...`
                    : `Export ${resSpec.label} Video (.webm)`}
                </button>
              )}

              {lastExportUrl && !isExporting && (
                <a
                  href={lastExportUrl}
                  download={lastExportName}
                  className="flex w-full items-center justify-center gap-1.5 rounded-md border border-emerald-400/50 bg-emerald-500/15 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-500/25"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download {lastExportName}
                </a>
              )}

              <button
                type="button"
                onClick={handleCopyScript}
                className="flex w-full items-center justify-center gap-1.5 rounded-md border border-white/[0.08] bg-white/[0.04] py-1 text-[11px] text-slate-300 hover:border-white/[0.16] hover:text-white transition-all"
              >
                {copiedScript ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                    Voiceover Script Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copy Narration Script
                  </>
                )}
              </button>
            </div>
          </aside>
        )}
      </div>

      {/* === BOTTOM MULTI-TRACK NLE TIMELINE === */}
      {!theaterMode && (
        <section className="flex h-[154px] shrink-0 flex-col border-t border-white/[0.08] bg-[#0C111C]/95 backdrop-blur-md">
          {/* Transport Strip */}
          <div className="flex h-9 shrink-0 items-center justify-between border-b border-white/[0.08] px-4">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleTogglePlay}
                className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.1] bg-white/[0.05] px-3 py-1 text-xs font-medium text-slate-100 hover:border-sky-400/50"
              >
                {playing ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                {playing ? 'Pause' : 'Play'}
              </button>
              <button
                type="button"
                disabled={isExporting}
                onClick={() => {
                  audioEngineRef.current?.ensureUnlocked();
                  seekTo(0, true);
                  setPlaying(true);
                }}
                className="inline-flex items-center gap-1 rounded-md border border-white/[0.08] bg-white/[0.04] px-2.5 py-1 text-xs text-slate-300 hover:border-white/[0.16] hover:text-white disabled:opacity-50"
              >
                <RotateCcw className="h-3 w-3" />
                00:00
              </button>
            </div>
            <div className="font-mono-tabular text-[11px] text-slate-400">
              Cross-Dissolve 0.65s · {resSpec.badge} @ {(resSpec.bitrate / 1_000_000).toFixed(0)} Mbps
            </div>
          </div>

          {/* Multi-Track Scrubbable Timeline */}
          <div className="flex flex-1 min-h-0 overflow-hidden">
            {/* Track Headers */}
            <div className="flex w-28 shrink-0 flex-col border-r border-white/[0.08] bg-[#080C16] text-[10px] font-mono-tabular text-slate-400">
              <div className="flex h-5 items-center px-2.5 border-b border-white/[0.07] text-slate-500">
                TIMECODE
              </div>
              <div className="flex flex-1 items-center px-2.5 border-b border-white/[0.07] text-sky-300">
                V1 · CAMERA
              </div>
              <div className="flex flex-1 items-center px-2.5 border-b border-white/[0.07] text-amber-300">
                V2 · GFX / FX
              </div>
              <div className="flex h-6 items-center px-2.5 text-emerald-400">
                A1 · VOICE + FX
              </div>
            </div>

            {/* Clips & Playhead */}
            <div
              ref={timelineRef}
              data-testid="showcase-timeline"
              onClick={handleTimelineScrub}
              className="relative flex flex-1 flex-col cursor-pointer overflow-hidden bg-[#070A12]"
            >
              {/* Timecode Ruler */}
              <div className="relative h-5 border-b border-white/[0.07] bg-[#080C16] font-mono-tabular text-[9.5px] text-slate-500">
                {SHOWCASE_CHAPTERS.map((ch) => (
                  <span
                    key={ch.id}
                    className="absolute top-0.5 pl-1 border-l border-white/[0.1]"
                    style={{ left: `${(ch.startSec / SHOWCASE_TOTAL_SEC) * 100}%` }}
                  >
                    {formatTimecode(ch.startSec)}
                  </span>
                ))}
              </div>

              {/* V1: 3D Camera Clips */}
              <div className="relative flex flex-1 border-b border-white/[0.07] p-0.5 gap-0.5">
                {SHOWCASE_CHAPTERS.map((ch) => {
                  const wPct = ((ch.endSec - ch.startSec) / SHOWCASE_TOTAL_SEC) * 100;
                  const active = ch.id === curChapter.id;
                  return (
                    <div
                      key={ch.id}
                      style={{ width: `${wPct}%` }}
                      className={`flex flex-col justify-center overflow-hidden rounded-sm border px-1.5 transition-all ${
                        active
                          ? 'border-sky-400/70 bg-sky-500/20 text-sky-50 shadow-[0_0_12px_rgba(56,189,248,0.16)]'
                          : 'border-white/[0.07] bg-[#101624]/85 text-slate-300 hover:border-white/[0.16]'
                      }`}
                    >
                      <div className="truncate text-[10px] font-semibold">
                        {ch.indexLabel} · {SHOT_LABELS[ch.id]}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* V2: Motion Graphics & Timed FX Clips */}
              <div className="relative flex flex-1 border-b border-white/[0.07] p-0.5 gap-0.5">
                {SHOWCASE_CHAPTERS.map((ch) => {
                  const wPct = ((ch.endSec - ch.startSec) / SHOWCASE_TOTAL_SEC) * 100;
                  const active = ch.id === curChapter.id;
                  return (
                    <div
                      key={ch.id}
                      style={{ width: `${wPct}%` }}
                      className={`flex items-center overflow-hidden rounded-sm border px-1.5 transition-all ${
                        active
                          ? 'border-amber-400/60 bg-amber-500/18 text-amber-200'
                          : 'border-white/[0.07] bg-[#0B101B]/85 text-slate-400 hover:border-white/[0.16]'
                      }`}
                    >
                      <span className="truncate text-[10px]">{FX_LABELS[ch.id]}</span>
                    </div>
                  );
                })}
              </div>

              {/* A1: Live Stereo Cinema Score + Rover Foley Bed */}
              <div className="relative flex h-6 items-center gap-2 px-2 bg-[#080C16]">
                <div className="flex h-3 flex-1 items-center gap-[2px] opacity-75">
                  {Array.from({ length: 96 }).map((_, i) => {
                    const base = 20 + Math.abs(Math.sin(i * 0.42) * 52 + Math.cos(i * 0.17) * 18);
                    const liveBoost = audioEnabled && playing ? vuLevel * 30 : 0;
                    return (
                      <div
                        key={i}
                        className={`flex-1 ${audioEnabled ? 'bg-emerald-400/80' : 'bg-slate-700'}`}
                        style={{ height: `${Math.min(100, base + liveBoost)}%` }}
                      />
                    );
                  })}
                </div>
                <div className="hidden sm:flex h-2 w-16 shrink-0 items-center rounded-sm bg-[#101624] border border-white/[0.08] overflow-hidden">
                  <div
                    className="h-full bg-emerald-400 transition-[width] duration-75"
                    style={{ width: `${Math.min(100, Math.round(vuLevel * 100))}%` }}
                  />
                </div>
              </div>

              {/* Live Red Precision Playhead */}
              <div
                className="pointer-events-none absolute inset-y-0 z-20 w-[2px] bg-rose-500 shadow-[0_0_10px_rgba(244,63,94,0.6)]"
                style={{ left: `${playheadPct}%` }}
              >
                <div className="absolute -top-0.5 -left-[5px] h-2.5 w-3 bg-rose-500" />
              </div>
            </div>
          </div>
        </section>
      )}
    </div>
  );
};
