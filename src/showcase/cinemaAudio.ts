import type { EnvironmentCondition, TelemetryFrame } from '../shared/types.ts';

export interface LiveAudioMixState {
  playing: boolean;
  chapterIndex: number;
  chapterId: string;
  elapsedSec: number;
  environment: EnvironmentCondition;
  telemetry: TelemetryFrame | null;
  scoreEnabled?: boolean;
  foleyEnabled?: boolean;
}

/**
 * Chord progression across the 8 showcase chapters (warm cinema film-score voicings in Hz).
 * D minor9 -> Bb maj7 -> F add9 -> C sus4 -> G minor9 -> Eb maj7 -> A sus4 -> D sus2 resolution
 */
const CHAPTER_CHORDS: number[][] = [
  [73.42, 146.83, 220.0, 261.63, 329.63], // 01 Thesis: Dm9
  [58.27, 116.54, 174.61, 220.0, 293.66], // 02 Connectome: Bbmaj7
  [87.31, 130.81, 174.61, 196.0, 261.63], // 03 RelayDN: Fadd9
  [65.41, 130.81, 174.61, 196.0, 293.66], // 04 Looming: Csus4 (tension)
  [49.0, 146.83, 174.61, 233.08, 293.66], // 05 Adverse: Gm9 (dark)
  [77.78, 116.54, 155.56, 196.0, 293.66], // 06 Spatial: Ebmaj7 (expansive)
  [55.0, 110.0, 164.81, 220.0, 293.66], // 07 Outcomes: Asus4 (triumphant lift)
  [73.42, 110.0, 146.83, 220.0, 329.63], // 08 Credits: Dsus2 (warm resolution)
];

const PULSE_NOTES: number[][] = [
  [293.66, 329.63, 440.0, 349.23],
  [293.66, 349.23, 440.0, 523.25],
  [349.23, 392.0, 523.25, 440.0],
  [392.0, 349.23, 293.66, 329.63],
  [293.66, 233.08, 349.23, 293.66],
  [311.13, 392.0, 466.16, 587.33],
  [440.0, 493.88, 587.33, 659.25],
  [440.0, 329.63, 293.66, 220.0],
];

/**
 * Generates a realistic 2.8-second stereo algorithmic convolution reverb impulse response
 * with gentle high-frequency air roll-off for wide IMAX/planetary canyon space.
 */
function createCinemaReverbIR(ctx: AudioContext, durationSec = 2.8): AudioBuffer {
  const rate = ctx.sampleRate;
  const length = Math.floor(rate * durationSec);
  const buffer = ctx.createBuffer(2, length, rate);

  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let lpState = 0;
    for (let i = 0; i < length; i++) {
      const t = i / length;
      const env = Math.pow(1 - t, 2.75) * (1 - Math.exp(-i / (rate * 0.018)));
      const white = Math.random() * 2 - 1;
      // Progressive high-frequency absorption
      const alpha = 0.24 * (1 - t * 0.65);
      lpState += alpha * (white - lpState);
      data[i] = lpState * env * 0.85;
    }
  }
  return buffer;
}

/**
 * Creates a seamless looping stereo pink/brown noise buffer for realistic wind & gravel crunch.
 */
function createPinkNoiseBuffer(ctx: AudioContext, durationSec = 4.0): AudioBuffer {
  const rate = ctx.sampleRate;
  const length = Math.floor(rate * durationSec);
  const buffer = ctx.createBuffer(2, length, rate);

  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let b4 = 0;
    let b5 = 0;
    let b6 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      const pink = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.085;
      b6 = white * 0.115926;
      data[i] = pink;
    }
    // Crossfade loop seam (last 0.1s into start) for click-free looping
    const fadeSamples = Math.floor(rate * 0.1);
    for (let i = 0; i < fadeSamples; i++) {
      const w = i / fadeSamples;
      data[i] = data[i] * w + data[length - fadeSamples + i] * (1 - w);
    }
  }
  return buffer;
}

interface PadVoice {
  oscA: OscillatorNode;
  oscB: OscillatorNode;
  gain: GainNode;
}

/**
 * Realistic multi-layer Web Audio cinema & rover foley engine.
 * - Broadcast dynamics mastering bus + stereo convolution canyon/hall reverb
 * - Layer 1: Realistic Martian canyon wind & dust gusts (reacts to Daylight/Night/Glare/Dust)
 * - Layer 2: Physics-driven 6-wheel rover hub motors, servo hum, and regolith gravel crunch
 * - Layer 3: Evolving 8-chapter cinematic film score (detuned warm strings, sub-bass, felt pulse)
 * - Layer 4: Event foley (cross-dissolve air whoosh + sub-drop, barrier thud, looming Doppler, radar)
 * - Exposes a live MediaStreamTrack for 4K UHD WebM mastering & stereo RMS level for NLE meters
 */
export class CinemaAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private monitorGain: GainNode | null = null;
  private streamDest: MediaStreamAudioDestinationNode | null = null;
  private analyser: AnalyserNode | null = null;
  private analyserBuf: Float32Array<ArrayBuffer> | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  // Bus Gains
  private scoreBus: GainNode | null = null;
  private foleyBus: GainNode | null = null;
  private voiceoverBus: GainNode | null = null;
  private activeVoiceoverSource: AudioBufferSourceNode | null = null;
  private voiceoverSpeaking = false;

  // Layer 1: Martian Wind
  private windLowFilter: BiquadFilterNode | null = null;
  private windLowGain: GainNode | null = null;
  private windHighFilter: BiquadFilterNode | null = null;
  private windHighGain: GainNode | null = null;

  // Layer 2: Rover Mechanical Drive & Regolith Crunch
  private motorOscMain: OscillatorNode | null = null;
  private motorOscHarm: OscillatorNode | null = null;
  private motorFilter: BiquadFilterNode | null = null;
  private motorGain: GainNode | null = null;
  private gravelFilter: BiquadFilterNode | null = null;
  private gravelGain: GainNode | null = null;
  private gravelPulseOsc: OscillatorNode | null = null;
  private gravelPulseGain: GainNode | null = null;
  private servoOsc: OscillatorNode | null = null;
  private servoGain: GainNode | null = null;

  // Layer 3: Evolving Cinema Pad & Sub
  private padVoices: PadVoice[] = [];
  private padFilter: BiquadFilterNode | null = null;
  private subOsc: OscillatorNode | null = null;
  private subGain: GainNode | null = null;

  private activeSources: AudioScheduledSourceNode[] = [];
  private running = false;
  private muted = false;
  private scoreEnabled = true;
  private foleyEnabled = true;
  private currentChordIdx = -1;
  private lastPulseTime = 0;
  private pulseStep = 0;
  private lastBeatStepTime = 0;
  private beatStepIdx = 0;
  private lastElapsedSec = -1;
  private brandDropFired = false;
  private closingImpactFired = false;
  private lastThreatPingTime = 0;
  private lastSynapseClickTime = 0;
  private masterVolume = 0.88;

  start(options?: { muted?: boolean; scoreEnabled?: boolean; foleyEnabled?: boolean }) {
    const muted = options?.muted ?? this.muted;
    this.muted = muted;
    if (options?.scoreEnabled !== undefined) this.scoreEnabled = options.scoreEnabled;
    if (options?.foleyEnabled !== undefined) this.foleyEnabled = options.foleyEnabled;

    if (this.running && this.ctx) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      this.setMuted(muted);
      return;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    this.ctx = ctx;
    const now = ctx.currentTime;

    // Master broadcast limiter/compressor + analyser
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.setValueAtTime(-12, now);
    compressor.knee.setValueAtTime(18, now);
    compressor.ratio.setValueAtTime(3.2, now);
    compressor.attack.setValueAtTime(0.008, now);
    compressor.release.setValueAtTime(0.22, now);

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.0001, now);
    masterGain.gain.exponentialRampToValueAtTime(this.masterVolume, now + 0.85);
    this.masterGain = masterGain;

    // Stereo Convolution Reverb
    const convolver = ctx.createConvolver();
    convolver.buffer = createCinemaReverbIR(ctx, 2.7);
    const reverbSend = ctx.createGain();
    reverbSend.gain.setValueAtTime(0.42, now);
    reverbSend.connect(convolver);
    convolver.connect(compressor);

    // Score Bus & Foley Bus
    const scoreBus = ctx.createGain();
    scoreBus.gain.setValueAtTime(this.scoreEnabled ? 0.56 : 0.0001, now);
    scoreBus.connect(compressor);
    scoreBus.connect(reverbSend);
    this.scoreBus = scoreBus;

    const foleyBus = ctx.createGain();
    foleyBus.gain.setValueAtTime(this.foleyEnabled ? 0.72 : 0.0001, now);
    foleyBus.connect(compressor);
    this.foleyBus = foleyBus;

    const foleyVerb = ctx.createGain();
    foleyVerb.gain.setValueAtTime(0.22, now);
    foleyBus.connect(foleyVerb);
    foleyVerb.connect(reverbSend);

    // Dedicated Studio Voiceover Bus (clear broadcast presence + subtle room glue)
    const voiceoverBus = ctx.createGain();
    voiceoverBus.gain.setValueAtTime(1.42, now);
    voiceoverBus.connect(compressor);
    this.voiceoverBus = voiceoverBus;

    const voiceVerb = ctx.createGain();
    voiceVerb.gain.setValueAtTime(0.04, now);
    voiceoverBus.connect(voiceVerb);
    voiceVerb.connect(reverbSend);

    compressor.connect(masterGain);

    // Live stereo meter analyser
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    masterGain.connect(analyser);
    this.analyser = analyser;
    this.analyserBuf = new Float32Array(new ArrayBuffer(analyser.fftSize * 4));

    // Dual output: live speaker monitor + MediaStreamDestination for 4K video export
    const monitorGain = ctx.createGain();
    monitorGain.gain.setValueAtTime(muted ? 0 : 1, now);
    masterGain.connect(monitorGain);
    monitorGain.connect(ctx.destination);
    this.monitorGain = monitorGain;

    const dest = ctx.createMediaStreamDestination();
    masterGain.connect(dest);
    this.streamDest = dest;

    // Shared seamless pink noise buffer
    const noiseBuf = createPinkNoiseBuffer(ctx, 4.0);
    this.noiseBuffer = noiseBuf;

    // === LAYER 1: REALISTIC MARTIAN CANYON WIND & ATMOSPHERE ===
    const windLowSrc = ctx.createBufferSource();
    windLowSrc.buffer = noiseBuf;
    windLowSrc.loop = true;

    const windLowFilter = ctx.createBiquadFilter();
    windLowFilter.type = 'bandpass';
    windLowFilter.frequency.setValueAtTime(140, now);
    windLowFilter.Q.setValueAtTime(1.2, now);

    const windLowGain = ctx.createGain();
    windLowGain.gain.setValueAtTime(0.22, now);

    const windGustLfo = ctx.createOscillator();
    const windGustDepth = ctx.createGain();
    windGustLfo.type = 'sine';
    windGustLfo.frequency.setValueAtTime(0.13, now);
    windGustDepth.gain.setValueAtTime(55, now);
    windGustLfo.connect(windGustDepth);
    windGustDepth.connect(windLowFilter.frequency);

    windLowSrc.connect(windLowFilter);
    windLowFilter.connect(windLowGain);
    windLowGain.connect(foleyBus);
    windLowSrc.start(now);
    windGustLfo.start(now);
    this.activeSources.push(windLowSrc, windGustLfo);
    this.windLowFilter = windLowFilter;
    this.windLowGain = windLowGain;

    // High airy desert sand hiss
    const windHighSrc = ctx.createBufferSource();
    windHighSrc.buffer = noiseBuf;
    windHighSrc.loop = true;
    windHighSrc.playbackRate.setValueAtTime(1.18, now);

    const windHighFilter = ctx.createBiquadFilter();
    windHighFilter.type = 'bandpass';
    windHighFilter.frequency.setValueAtTime(920, now);
    windHighFilter.Q.setValueAtTime(2.6, now);

    const windHighGain = ctx.createGain();
    windHighGain.gain.setValueAtTime(0.055, now);

    const windAirLfo = ctx.createOscillator();
    const windAirDepth = ctx.createGain();
    windAirLfo.type = 'sine';
    windAirLfo.frequency.setValueAtTime(0.085, now);
    windAirDepth.gain.setValueAtTime(320, now);
    windAirLfo.connect(windAirDepth);
    windAirDepth.connect(windHighFilter.frequency);

    windHighSrc.connect(windHighFilter);
    windHighFilter.connect(windHighGain);
    windHighGain.connect(foleyBus);
    windHighSrc.start(now);
    windAirLfo.start(now);
    this.activeSources.push(windHighSrc, windAirLfo);
    this.windHighFilter = windHighFilter;
    this.windHighGain = windHighGain;

    // === LAYER 2: REALISTIC 6-WHEEL ROVER DRIVE MOTORS, SERVO & REGOLITH GRAVEL ===
    const motorFilter = ctx.createBiquadFilter();
    motorFilter.type = 'bandpass';
    motorFilter.frequency.setValueAtTime(360, now);
    motorFilter.Q.setValueAtTime(2.2, now);

    const motorGain = ctx.createGain();
    motorGain.gain.setValueAtTime(0.001, now);

    const motorOscMain = ctx.createOscillator();
    motorOscMain.type = 'triangle';
    motorOscMain.frequency.setValueAtTime(150, now);

    const motorOscHarm = ctx.createOscillator();
    motorOscHarm.type = 'sine';
    motorOscHarm.frequency.setValueAtTime(450, now);
    const motorHarmGain = ctx.createGain();
    motorHarmGain.gain.setValueAtTime(0.32, now);

    motorOscMain.connect(motorFilter);
    motorOscHarm.connect(motorHarmGain);
    motorHarmGain.connect(motorFilter);
    motorFilter.connect(motorGain);
    motorGain.connect(foleyBus);
    motorOscMain.start(now);
    motorOscHarm.start(now);
    this.activeSources.push(motorOscMain, motorOscHarm);
    this.motorOscMain = motorOscMain;
    this.motorOscHarm = motorOscHarm;
    this.motorFilter = motorFilter;
    this.motorGain = motorGain;

    // Steering rocker-bogie servo actuator hum
    const servoOsc = ctx.createOscillator();
    servoOsc.type = 'sine';
    servoOsc.frequency.setValueAtTime(610, now);
    const servoGain = ctx.createGain();
    servoGain.gain.setValueAtTime(0.0001, now);
    servoOsc.connect(servoGain);
    servoGain.connect(foleyBus);
    servoOsc.start(now);
    this.activeSources.push(servoOsc);
    this.servoOsc = servoOsc;
    this.servoGain = servoGain;

    // Titanium mesh wheel crunch on Martian gravel/regolith (amplitude-modulated filtered noise)
    const gravelSrc = ctx.createBufferSource();
    gravelSrc.buffer = noiseBuf;
    gravelSrc.loop = true;
    gravelSrc.playbackRate.setValueAtTime(1.35, now);

    const gravelFilter = ctx.createBiquadFilter();
    gravelFilter.type = 'bandpass';
    gravelFilter.frequency.setValueAtTime(1450, now);
    gravelFilter.Q.setValueAtTime(1.1, now);

    const gravelGain = ctx.createGain();
    gravelGain.gain.setValueAtTime(0.001, now);

    // Subtle wheel-tread rolling pulsation
    const gravelPulseOsc = ctx.createOscillator();
    gravelPulseOsc.type = 'sine';
    gravelPulseOsc.frequency.setValueAtTime(6.0, now);
    const gravelPulseGain = ctx.createGain();
    gravelPulseGain.gain.setValueAtTime(0.02, now);
    gravelPulseOsc.connect(gravelPulseGain);
    gravelPulseGain.connect(gravelGain.gain);

    gravelSrc.connect(gravelFilter);
    gravelFilter.connect(gravelGain);
    gravelGain.connect(foleyBus);
    gravelSrc.start(now);
    gravelPulseOsc.start(now);
    this.activeSources.push(gravelSrc, gravelPulseOsc);
    this.gravelFilter = gravelFilter;
    this.gravelGain = gravelGain;
    this.gravelPulseOsc = gravelPulseOsc;
    this.gravelPulseGain = gravelPulseGain;

    // === LAYER 3: WARM EVOLVING CINEMA FILM SCORE (ANALOG STRINGS + SUB CELLO) ===
    const padFilter = ctx.createBiquadFilter();
    padFilter.type = 'lowpass';
    padFilter.frequency.setValueAtTime(680, now);
    padFilter.Q.setValueAtTime(0.85, now);

    const padBreathLfo = ctx.createOscillator();
    const padBreathDepth = ctx.createGain();
    padBreathLfo.type = 'sine';
    padBreathLfo.frequency.setValueAtTime(0.14, now);
    padBreathDepth.gain.setValueAtTime(160, now);
    padBreathLfo.connect(padBreathDepth);
    padBreathDepth.connect(padFilter.frequency);
    padBreathLfo.start(now);
    this.activeSources.push(padBreathLfo);

    padFilter.connect(scoreBus);
    this.padFilter = padFilter;

    const initChord = CHAPTER_CHORDS[0];
    const voiceWeights = [0.22, 0.16, 0.13, 0.1, 0.085];
    this.padVoices = initChord.map((hz, idx) => {
      const oscA = ctx.createOscillator();
      const oscB = ctx.createOscillator();
      const g = ctx.createGain();
      const panner = typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null;

      oscA.type = idx === 0 ? 'triangle' : 'sawtooth';
      oscB.type = 'sawtooth';
      oscA.frequency.setValueAtTime(hz, now);
      oscB.frequency.setValueAtTime(hz * 1.0038, now); // Rich warm analog chorus detune

      g.gain.setValueAtTime(voiceWeights[idx] ?? 0.08, now);

      oscA.connect(g);
      oscB.connect(g);
      if (panner) {
        panner.pan.setValueAtTime((idx - 2) * 0.28, now);
        g.connect(panner);
        panner.connect(padFilter);
      } else {
        g.connect(padFilter);
      }
      oscA.start(now);
      oscB.start(now);
      this.activeSources.push(oscA, oscB);
      return { oscA, oscB, gain: g };
    });

    // Warm Cinema Sub-Bass Foundation
    const subOsc = ctx.createOscillator();
    subOsc.type = 'sine';
    subOsc.frequency.setValueAtTime(36.71, now); // D1
    const subGain = ctx.createGain();
    subGain.gain.setValueAtTime(0.28, now);
    subOsc.connect(subGain);
    subGain.connect(scoreBus);
    subOsc.start(now);
    this.activeSources.push(subOsc);
    this.subOsc = subOsc;
    this.subGain = subGain;

    this.currentChordIdx = 0;
    this.running = true;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
  }

  /** Resumes Web Audio context cleanly on any user pointer/key gesture */
  ensureUnlocked() {
    if (!this.running) {
      this.start({ muted: this.muted, scoreEnabled: this.scoreEnabled, foleyEnabled: this.foleyEnabled });
      return;
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  isUnlocked(): boolean {
    return Boolean(this.ctx && this.ctx.state === 'running');
  }

  getState(): AudioContextState | 'uninitialized' {
    return this.ctx ? this.ctx.state : 'uninitialized';
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    if (this.ctx && this.monitorGain) {
      this.monitorGain.gain.setTargetAtTime(muted ? 0 : 1, this.ctx.currentTime, 0.06);
    }
  }

  setLayerMix(opts: { scoreEnabled?: boolean; foleyEnabled?: boolean; masterVolume?: number }) {
    if (opts.scoreEnabled !== undefined) this.scoreEnabled = opts.scoreEnabled;
    if (opts.foleyEnabled !== undefined) this.foleyEnabled = opts.foleyEnabled;
    if (opts.masterVolume !== undefined) {
      this.masterVolume = Math.max(0.05, Math.min(1.0, opts.masterVolume));
    }
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const scoreDuck = this.voiceoverSpeaking ? 0.34 : 1.0;
    const foleyDuck = this.voiceoverSpeaking ? 0.45 : 1.0;
    if (this.scoreBus) {
      this.scoreBus.gain.setTargetAtTime(this.scoreEnabled ? 0.56 * scoreDuck : 0.0001, now, 0.14);
    }
    if (this.foleyBus) {
      this.foleyBus.gain.setTargetAtTime(this.foleyEnabled ? 0.68 * foleyDuck : 0.0001, now, 0.14);
    }
    if (this.masterGain) {
      this.masterGain.gain.setTargetAtTime(this.masterVolume, now, 0.1);
    }
  }

  /** Decodes a WAV/MP3 ArrayBuffer into an AudioBuffer ready for sample-accurate playback & 4K export muxing */
  async decodeVoiceoverWav(arrayBuffer: ArrayBuffer): Promise<AudioBuffer | null> {
    if (!this.ctx) {
      this.start({ muted: this.muted, scoreEnabled: this.scoreEnabled, foleyEnabled: this.foleyEnabled });
    }
    if (!this.ctx) return null;
    try {
      return await this.ctx.decodeAudioData(arrayBuffer.slice(0));
    } catch {
      return null;
    }
  }

  /** Plays a decoded voiceover clip through the mastered cinema bus & auto-ducks score/wind */
  playVoiceoverBuffer(buffer: AudioBuffer, offsetSec = 0) {
    if (!this.ctx || !this.voiceoverBus || !this.running) return;
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    this.stopVoiceover();

    const safeOffset = Math.max(0, Math.min(buffer.duration - 0.05, offsetSec));
    if (safeOffset >= buffer.duration - 0.08) return;

    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(this.voiceoverBus);
    this.activeVoiceoverSource = src;
    this.voiceoverSpeaking = true;
    this.applyDucking();

    src.onended = () => {
      if (this.activeVoiceoverSource === src) {
        this.activeVoiceoverSource = null;
        this.voiceoverSpeaking = false;
        this.applyDucking();
      }
    };

    try {
      src.start(this.ctx.currentTime, safeOffset);
    } catch {
      this.activeVoiceoverSource = null;
      this.voiceoverSpeaking = false;
      this.applyDucking();
    }
  }

  stopVoiceover() {
    if (this.activeVoiceoverSource) {
      try {
        this.activeVoiceoverSource.onended = null;
        this.activeVoiceoverSource.stop();
      } catch {
        // Already ended
      }
      this.activeVoiceoverSource = null;
    }
    if (this.voiceoverSpeaking) {
      this.voiceoverSpeaking = false;
      this.applyDucking();
    }
  }

  isVoiceoverSpeaking(): boolean {
    return this.voiceoverSpeaking;
  }

  /** Allows live browser speech preview to smoothly duck background score & wind */
  setExternalVoiceSpeaking(speaking: boolean) {
    if (this.activeVoiceoverSource) return;
    if (this.voiceoverSpeaking !== speaking) {
      this.voiceoverSpeaking = speaking;
      this.applyDucking();
    }
  }

  private applyDucking() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const scoreDuck = this.voiceoverSpeaking ? 0.34 : 1.0;
    const foleyDuck = this.voiceoverSpeaking ? 0.45 : 1.0;
    if (this.scoreBus) {
      this.scoreBus.gain.setTargetAtTime(this.scoreEnabled ? 0.56 * scoreDuck : 0.0001, now, 0.14);
    }
    if (this.foleyBus) {
      this.foleyBus.gain.setTargetAtTime(this.foleyEnabled ? 0.68 * foleyDuck : 0.0001, now, 0.14);
    }
  }

  /**
   * 60fps real-time physics & cinema sound modulation (zero GC allocations on hot path).
   */
  updateLiveMix(state: LiveAudioMixState) {
    if (!this.ctx || !this.running) return;
    const now = this.ctx.currentTime;

    if (state.scoreEnabled !== undefined && state.scoreEnabled !== this.scoreEnabled) {
      this.setLayerMix({ scoreEnabled: state.scoreEnabled });
    }
    if (state.foleyEnabled !== undefined && state.foleyEnabled !== this.foleyEnabled) {
      this.setLayerMix({ foleyEnabled: state.foleyEnabled });
    }

    // Smoothly fade master down when timeline is paused
    if (this.masterGain) {
      const targetMaster = state.playing ? this.masterVolume : 0.0001;
      this.masterGain.gain.setTargetAtTime(targetMaster, now, 0.12);
    }
    if (!state.playing) return;

    // 1. Evolve film-score chord smoothly with chapter index
    const chIdx = Math.max(0, Math.min(CHAPTER_CHORDS.length - 1, state.chapterIndex));
    if (chIdx !== this.currentChordIdx) {
      this.currentChordIdx = chIdx;
      const chord = CHAPTER_CHORDS[chIdx];
      this.padVoices.forEach((v, i) => {
        const hz = chord[i % chord.length];
        v.oscA.frequency.setTargetAtTime(hz, now, 0.42);
        v.oscB.frequency.setTargetAtTime(hz * 1.0038, now, 0.42);
      });
      if (this.subOsc) {
        this.subOsc.frequency.setTargetAtTime(chord[0] * 0.5, now, 0.45);
      }
    }

    // Open pad brightness & warm sub weight gently on hero / tension / outcomes chapters
    if (this.padFilter) {
      const targetCutoff =
        state.chapterId === 'adverse'
          ? 430
          : state.chapterId === 'outcomes' || state.chapterId === 'thesis'
            ? 920
            : 680;
      this.padFilter.frequency.setTargetAtTime(targetCutoff, now, 0.5);
    }
    if (this.subGain) {
      const targetSub =
        state.chapterId === 'looming' || state.chapterId === 'adverse'
          ? 0.34
          : state.chapterId === 'credits'
            ? 0.22
            : 0.28;
      this.subGain.gain.setTargetAtTime(targetSub, now, 0.45);
    }

    // 2. Martian Wind reacts realistically to Daylight / Night / Glare / Dust Storm
    if (this.windLowGain && this.windLowFilter && this.windHighGain && this.windHighFilter) {
      const env = state.environment;
      const lowGain = env === 'dust' ? 0.44 : env === 'glare' ? 0.25 : env === 'night' ? 0.14 : 0.20;
      const lowHz = env === 'dust' ? 240 : env === 'night' ? 95 : 145;
      const highGain = env === 'dust' ? 0.19 : env === 'glare' ? 0.095 : env === 'night' ? 0.025 : 0.05;
      const highHz = env === 'dust' ? 1280 : env === 'glare' ? 1480 : 880;
      this.windLowGain.gain.setTargetAtTime(lowGain, now, 0.45);
      this.windLowFilter.frequency.setTargetAtTime(lowHz, now, 0.45);
      this.windHighGain.gain.setTargetAtTime(highGain, now, 0.45);
      this.windHighFilter.frequency.setTargetAtTime(highHz, now, 0.45);
    }

    // 3. Physics-coupled 6-wheel rover hub motor whine, steering servo & regolith gravel crunch
    const speed = Math.abs(state.telemetry?.speedMps ?? 2.2);
    const speedNorm = Math.min(1, speed / 4.2);
    const steerNorm = Math.min(1, Math.abs(state.telemetry?.steeringDeg ?? 0) / 28);

    if (this.motorOscMain && this.motorOscHarm && this.motorFilter && this.motorGain) {
      const baseMotorHz = 135 + speedNorm * 165;
      this.motorOscMain.frequency.setTargetAtTime(baseMotorHz, now, 0.08);
      this.motorOscHarm.frequency.setTargetAtTime(baseMotorHz * 2.98, now, 0.08);
      this.motorFilter.frequency.setTargetAtTime(280 + speedNorm * 520, now, 0.08);
      this.motorGain.gain.setTargetAtTime(0.015 + speedNorm * 0.075, now, 0.1);
    }

    if (this.servoOsc && this.servoGain) {
      this.servoOsc.frequency.setTargetAtTime(560 + steerNorm * 220, now, 0.07);
      this.servoGain.gain.setTargetAtTime(steerNorm > 0.12 ? steerNorm * 0.028 : 0.0001, now, 0.08);
    }

    if (this.gravelGain && this.gravelFilter && this.gravelPulseOsc && this.gravelPulseGain) {
      this.gravelFilter.frequency.setTargetAtTime(1150 + speedNorm * 950, now, 0.1);
      this.gravelGain.gain.setTargetAtTime(speedNorm > 0.04 ? 0.03 + speedNorm * 0.13 : 0.0001, now, 0.09);
      this.gravelPulseOsc.frequency.setTargetAtTime(2.5 + speed * 2.8, now, 0.1);
      this.gravelPulseGain.gain.setTargetAtTime(speedNorm * 0.032, now, 0.1);
    }

    // 4. 128 BPM Futuristic Electronic Cinematic Sequencer (eighth-note grid = 0.234375s)
    // Reset one-shot timeline triggers cleanly when scrubbing back to start
    if (state.elapsedSec < this.lastElapsedSec - 1.0) {
      this.brandDropFired = state.elapsedSec > 5.3;
      this.closingImpactFired = state.elapsedSec > 70.5;
    }
    this.lastElapsedSec = state.elapsedSec;

    if (this.scoreEnabled && state.chapterId !== 'live_sim') {
      // Brand reveal powerful beat drop at ~00:05.0 inside Chapter 01
      if (!this.brandDropFired && state.chapterId === 'thesis' && state.elapsedSec >= 4.95) {
        this.brandDropFired = true;
        this.triggerCinematicBassImpact(0.36);
        this.triggerFeltPulseNote(587.33, 0.11);
      }
      // Closing echoing logo impact at 01:04.0
      if (!this.closingImpactFired && state.chapterId === 'credits') {
        this.closingImpactFired = true;
        this.triggerCinematicBassImpact(0.42);
        this.triggerFeltPulseNote(587.33, 0.12);
        this.triggerFeltPulseNote(880.0, 0.075);
      }

      const EIGHTH_SEC = 60 / 128 / 2; // 0.234375s exact 128 BPM 8th-note pulse
      if (now - this.lastBeatStepTime >= EIGHTH_SEC) {
        this.lastBeatStepTime = now;
        const step = this.beatStepIdx % 8;
        this.beatStepIdx += 1;

        const chord = CHAPTER_CHORDS[chIdx] ?? CHAPTER_CHORDS[0];
        const scale = PULSE_NOTES[chIdx] ?? PULSE_NOTES[0];
        const isSuspenseIntro = state.chapterId === 'thesis' && state.elapsedSec < 4.95;
        const isClosing = state.chapterId === 'credits';
        const isHighEnergy =
          state.chapterId === 'looming' ||
          state.chapterId === 'outcomes' ||
          state.chapterId === 'relaydn';

        if (!isClosing) {
          // Futuristic electronic kick drum (4-on-the-floor in energetic scenes, half-time in atmospheric scenes)
          if (!isSuspenseIntro && (step % 2 === 0) && (isHighEnergy || step === 0 || step === 4)) {
            this.triggerElectronicKick(isHighEnergy ? 0.24 : 0.17);
          }

          // Crisp offbeat hi-hat pulse for kinetic momentum
          if (!isSuspenseIntro && step % 2 === 1) {
            this.triggerElectronicHat(isHighEnergy ? 0.048 : 0.03);
          }

          // Progressive pulsing synth bassline on eighth notes
          if (!isSuspenseIntro) {
            const bassRoot = chord[0];
            const bassHz = step === 6 ? bassRoot * 1.5 : step === 7 ? bassRoot * 1.122 : bassRoot;
            this.triggerSynthBassPulse(bassHz, step % 2 === 0 ? 0.13 : 0.095);
          }

          // Suspenseful digital neural arpeggio pulses (syncopated)
          if (step === 0 || step === 3 || step === 5 || (isHighEnergy && step === 7)) {
            const noteHz = scale[this.pulseStep % scale.length];
            this.pulseStep += 1;
            const arpGain = isSuspenseIntro ? 0.055 : isHighEnergy ? 0.052 : 0.04;
            this.triggerFeltPulseNote(noteHz, arpGain);
          }
        } else if (step === 0 && now - this.lastPulseTime > 1.2) {
          // Echoing gentle closing shimmer
          this.lastPulseTime = now;
          this.triggerFeltPulseNote(scale[this.pulseStep % scale.length], 0.048);
          this.pulseStep += 1;
        }
      }
    }

    // 5. Delicate synaptic micro-pulses during Opening, Connectome & RelayDN chapters
    if (
      this.foleyEnabled &&
      (state.chapterId === 'thesis' ||
        state.chapterId === 'connectome' ||
        state.chapterId === 'relaydn') &&
      now - this.lastSynapseClickTime > 0.36
    ) {
      this.lastSynapseClickTime = now;
      this.triggerSynapticSpark();
    }

    // 6. Realistic LC4/LPLC2 looming proximity radar ping when live threat rises
    const threat = state.telemetry?.lplc2PeakThreat ?? 0;
    if (this.foleyEnabled && threat > 0.36) {
      const interval = Math.max(0.24, 0.95 - threat * 0.68);
      if (now - this.lastThreatPingTime > interval) {
        this.lastThreatPingTime = now;
        this.triggerProximityPing(threat);
      }
    }
  }

  /** Cinematic cross-dissolve air whoosh + warm sub-boom + harmonic bloom */
  triggerTransitionSwell(chapterIndex: number) {
    if (!this.ctx || !this.scoreBus || !this.running) return;
    const now = this.ctx.currentTime;

    // 1. Deep cinematic sub-drop (78Hz -> 36Hz)
    const sub = this.ctx.createOscillator();
    const subG = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(78, now);
    sub.frequency.exponentialRampToValueAtTime(36.7, now + 0.65);
    subG.gain.setValueAtTime(0.0001, now);
    subG.gain.exponentialRampToValueAtTime(0.26, now + 0.07);
    subG.gain.exponentialRampToValueAtTime(0.0001, now + 1.15);
    sub.connect(subG);
    subG.connect(this.scoreBus);
    sub.start(now);
    sub.stop(now + 1.2);

    // 2. Smooth stereo air-sweep whoosh across the 0.65s cross-dissolve
    if (this.noiseBuffer && this.foleyBus) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.setValueAtTime(1.8, now);
      bp.frequency.setValueAtTime(180, now);
      bp.frequency.exponentialRampToValueAtTime(1350, now + 0.32);
      bp.frequency.exponentialRampToValueAtTime(220, now + 0.72);

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(0.22, now + 0.28);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.76);

      src.connect(bp);
      bp.connect(g);
      g.connect(this.foleyBus);
      src.start(now);
      src.stop(now + 0.8);
    }

    // 3. Soft warm brass/bell harmonic bloom matching the incoming chord
    const chord = CHAPTER_CHORDS[chapterIndex % CHAPTER_CHORDS.length];
    const hz = chord[chord.length - 1] * 2;
    this.triggerFeltPulseNote(hz, 0.085);
  }

  /** Realistic physical thud & gravel scatter when a barrier/boulder drops ahead */
  triggerImpactThud() {
    if (!this.ctx || !this.foleyBus || !this.running) return;
    const now = this.ctx.currentTime;

    // Low earth impact thump
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(118, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.28);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.42, now + 0.014);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.42);
    osc.connect(g);
    g.connect(this.foleyBus);
    osc.start(now);
    osc.stop(now + 0.45);

    // Debris & gravel burst
    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(1600, now);
      lp.frequency.exponentialRampToValueAtTime(280, now + 0.35);
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.0001, now);
      ng.gain.exponentialRampToValueAtTime(0.32, now + 0.02);
      ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.4);
      src.connect(lp);
      lp.connect(ng);
      ng.connect(this.foleyBus);
      src.start(now);
      src.stop(now + 0.42);
    }
  }

  /** Realistic Doppler drone approach whoosh when a looming threat launches */
  triggerLoomingWhoosh() {
    if (!this.ctx || !this.foleyBus || !this.running) return;
    const now = this.ctx.currentTime;

    // Turbine/propeller Doppler pitch sweep
    const osc = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const bp = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();

    osc.type = 'sawtooth';
    osc2.type = 'triangle';
    osc.frequency.setValueAtTime(260, now);
    osc.frequency.exponentialRampToValueAtTime(340, now + 0.45);
    osc.frequency.exponentialRampToValueAtTime(135, now + 1.35);
    osc2.frequency.setValueAtTime(130, now);
    osc2.frequency.exponentialRampToValueAtTime(170, now + 0.45);
    osc2.frequency.exponentialRampToValueAtTime(68, now + 1.35);

    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(540, now);
    bp.Q.setValueAtTime(2.4, now);

    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.18, now + 0.42);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 1.4);

    osc.connect(bp);
    osc2.connect(bp);
    bp.connect(g);
    g.connect(this.foleyBus);
    osc.start(now);
    osc2.start(now);
    osc.stop(now + 1.45);
    osc2.stop(now + 1.45);

    // Accompanying LC4/LPLC2 urgent alert ping
    this.triggerProximityPing(0.88);
  }

  /** Atmospheric swell on optical stress environment shift (Glare / Night / Dust) */
  triggerEnvironmentShift(cond: EnvironmentCondition) {
    if (!this.ctx || !this.foleyBus || !this.running || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.setValueAtTime(2.0, now);
    const startHz = cond === 'night' ? 900 : cond === 'dust' ? 220 : 480;
    const endHz = cond === 'night' ? 160 : cond === 'dust' ? 1400 : 1800;
    filter.frequency.setValueAtTime(startHz, now);
    filter.frequency.exponentialRampToValueAtTime(endHz, now + 0.75);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.24, now + 0.25);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.95);

    src.connect(filter);
    filter.connect(g);
    g.connect(this.foleyBus);
    src.start(now);
    src.stop(now + 1.0);
  }

  /** Soft muted felt-piano / digital synth pulse in the cinema reverb */
  private triggerFeltPulseNote(hz: number, peakGain: number) {
    if (!this.ctx || !this.scoreBus) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const lp = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(hz, now);
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(hz * 3.1, now);
    lp.frequency.exponentialRampToValueAtTime(hz * 1.2, now + 0.55);

    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(peakGain, now + 0.018);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.92);

    osc.connect(lp);
    lp.connect(g);
    g.connect(this.scoreBus);
    osc.start(now);
    osc.stop(now + 0.96);
  }

  /** Punchy 128 BPM futuristic electronic kick drum */
  private triggerElectronicKick(peakGain: number) {
    if (!this.ctx || !this.scoreBus) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(132, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.095);

    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(peakGain, now + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.19);

    osc.connect(g);
    g.connect(this.scoreBus);
    osc.start(now);
    osc.stop(now + 0.21);
  }

  /** Crisp metallic high-passed electronic offbeat hat */
  private triggerElectronicHat(peakGain: number) {
    if (!this.ctx || !this.scoreBus || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(6800, now);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(peakGain, now + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);
    src.connect(hp);
    hp.connect(g);
    g.connect(this.scoreBus);
    src.start(now, Math.random() * 2.5);
    src.stop(now + 0.065);
  }

  /** Progressive rhythmic electronic bass pulse */
  private triggerSynthBassPulse(hz: number, peakGain: number) {
    if (!this.ctx || !this.scoreBus) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const lp = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(hz, now);
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(420, now);
    lp.frequency.exponentialRampToValueAtTime(140, now + 0.18);
    lp.Q.setValueAtTime(2.2, now);

    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(peakGain, now + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.21);

    osc.connect(lp);
    lp.connect(g);
    g.connect(this.scoreBus);
    osc.start(now);
    osc.stop(now + 0.22);
  }

  /** Deep cinema bass impact for brand reveal, 7.05x reveal, benchmark hits & closing logo */
  triggerCinematicBassImpact(peakGain = 0.34) {
    if (!this.ctx || !this.scoreBus || !this.running) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(92, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.72);

    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(peakGain, now + 0.016);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 1.35);

    osc.connect(g);
    g.connect(this.scoreBus);
    osc.start(now);
    osc.stop(now + 1.4);
  }

  /** Ultra-delicate spatialized synaptic action-potential tick for Connectome visualization */
  private triggerSynapticSpark() {
    if (!this.ctx || !this.foleyBus) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    const hz = 1280 + Math.random() * 1100;
    osc.type = 'sine';
    osc.frequency.setValueAtTime(hz, now);
    osc.frequency.exponentialRampToValueAtTime(hz * 0.62, now + 0.045);

    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.024, now + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.06);

    if (typeof this.ctx.createStereoPanner === 'function') {
      const pan = this.ctx.createStereoPanner();
      pan.pan.setValueAtTime(Math.random() * 1.2 - 0.6, now);
      osc.connect(g);
      g.connect(pan);
      pan.connect(this.foleyBus);
    } else {
      osc.connect(g);
      g.connect(this.foleyBus);
    }
    osc.start(now);
    osc.stop(now + 0.07);
  }

  /** Crisp scientific radar/bio-looming proximity pulse */
  private triggerProximityPing(threat: number) {
    if (!this.ctx || !this.foleyBus) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    const baseHz = 720 + Math.min(1, threat) * 440;
    osc.type = 'sine';
    osc.frequency.setValueAtTime(baseHz, now);
    osc.frequency.exponentialRampToValueAtTime(baseHz * 0.92, now + 0.14);

    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.045 + threat * 0.04, now + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);

    osc.connect(g);
    g.connect(this.foleyBus);
    osc.start(now);
    osc.stop(now + 0.2);
  }

  /** Returns live normalized RMS audio level (0..1) for NLE audio track meter */
  getMeterLevel(): number {
    if (!this.analyser || !this.analyserBuf || !this.running || this.muted) return 0;
    this.analyser.getFloatTimeDomainData(this.analyserBuf);
    let sum = 0;
    for (let i = 0; i < this.analyserBuf.length; i++) {
      const s = this.analyserBuf[i];
      sum += s * s;
    }
    const rms = Math.sqrt(sum / this.analyserBuf.length);
    return Math.min(1, rms * 3.8);
  }

  getAudioTrack(): MediaStreamTrack | null {
    if (!this.streamDest) return null;
    const tracks = this.streamDest.stream.getAudioTracks();
    return tracks[0] ?? null;
  }

  isMuted(): boolean {
    return this.muted;
  }

  dispose() {
    this.stopVoiceover();
    this.running = false;
    for (const s of this.activeSources) {
      try {
        s.stop();
      } catch {
        // Already stopped
      }
    }
    this.activeSources = [];
    this.padVoices = [];
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.masterGain = null;
    this.monitorGain = null;
    this.streamDest = null;
    this.scoreBus = null;
    this.foleyBus = null;
    this.voiceoverBus = null;
    this.subGain = null;
    this.analyser = null;
  }
}
