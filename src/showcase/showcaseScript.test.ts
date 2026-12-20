import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  SHOWCASE_CHAPTERS,
  SHOWCASE_TOTAL_SEC,
  computeCinemaDirectorState,
  formatSpokenPronunciation,
  getChapterAtTime,
  getPrebuiltVoiceoverUrl,
} from './showcaseScript.ts';

describe('Showcase Video Choreography & Script', () => {
  it('covers the exact 77s timeline across 8 contiguous chapters', () => {
    assert.equal(SHOWCASE_TOTAL_SEC, 77);
    assert.equal(SHOWCASE_CHAPTERS.length, 8);
    assert.equal(SHOWCASE_CHAPTERS[0].startSec, 0);
    for (let i = 1; i < SHOWCASE_CHAPTERS.length; i++) {
      assert.equal(
        SHOWCASE_CHAPTERS[i].startSec,
        SHOWCASE_CHAPTERS[i - 1].endSec,
        `Chapter ${SHOWCASE_CHAPTERS[i].id} startSec must match previous endSec`,
      );
    }
    assert.equal(SHOWCASE_CHAPTERS[SHOWCASE_CHAPTERS.length - 1].endSec, SHOWCASE_TOTAL_SEC);
  });

  it('defaults to prebuilt Kore female and Charon male MP3 voiceover tracks', () => {
    for (const ch of SHOWCASE_CHAPTERS) {
      assert.equal(getPrebuiltVoiceoverUrl('Kore', ch.id), `/assets/voiceover/kore/${ch.id}.mp3`);
      assert.equal(getPrebuiltVoiceoverUrl('Charon', ch.id), `/assets/voiceover/charon/${ch.id}.mp3`);
    }
    assert.equal(getPrebuiltVoiceoverUrl('Fenrir', 'thesis'), null);
  });

  it('normalizes neuroscientific acronyms for crisp narration synthesis', () => {
    const out = formatSpokenPronunciation('RelayDN restores MaleCNS and T4/T5 with LiDAR.');
    assert.ok(out.includes('Relay D-N'));
    assert.ok(out.includes('Male C-N-S'));
    assert.ok(out.includes('T-four, T-five'));
    assert.ok(out.includes('Lye-dar'));
  });

  it('transitions from macro eye -> 3D connectome brain -> neural dive -> live Mars rover cleanly', () => {
    // 00:01 -> Macro Drosophila eye opening, brain warming up
    const s1 = computeCinemaDirectorState(1.0);
    assert.equal(s1.chapter.id, 'thesis');
    assert.equal(s1.brainState.active, true);
    assert.ok(s1.plateWeights.flyEyeMacro > 0.9);
    assert.equal(s1.brainState.diveProgress, 0);

    // 00:14 -> Full volumetric 3D Drosophila Brain orbit, macro eye dissolved away
    const s14 = computeCinemaDirectorState(14.0);
    assert.equal(s14.chapter.id, 'connectome');
    assert.equal(s14.brainState.active, true);
    assert.equal(s14.plateWeights.flyEyeMacro, 0);
    assert.ok(s14.brainState.visibility > 0.99);
    assert.ok(s14.brainState.distance > 10);

    // 00:21.5 -> Deep inside neural-web dive transition toward Mars
    const s21 = computeCinemaDirectorState(21.5);
    assert.equal(s21.chapter.id, 'connectome');
    assert.equal(s21.brainState.active, true);
    assert.ok(s21.brainState.diveProgress > 0.75);
    assert.ok(s21.plateWeights.neuralDiveWarp > 0.85);
    assert.ok(s21.brainState.distance < 4.5);

    // 00:22.4 -> Emerged onto Martian terrain & rover for RelayDN
    const s22 = computeCinemaDirectorState(22.4);
    assert.equal(s22.chapter.id, 'relaydn');
    assert.equal(s22.brainState.active, false);
    assert.ok(s22.plateWeights.marsEmergenceFlare > 0.5);

    // 00:36 -> Action chase (no static backdrop plates overriding live 3D physics)
    const s36 = computeCinemaDirectorState(36.0);
    assert.equal(s36.chapter.id, 'looming');
    assert.equal(s36.brainState.active, false);
    assert.equal(s36.plateWeights.roverDustStorm, 0);
    assert.equal(s36.plateWeights.marsRoverHero, 0);

    // 00:49.5 -> Dust Storm photorealistic IMAX sequence
    const s49 = computeCinemaDirectorState(49.5);
    assert.equal(s49.chapter.id, 'adverse');
    assert.ok(s49.plateWeights.roverDustStorm > 0.8);

    // 01:05 -> Outcomes Mars Hero Plate
    const s65 = computeCinemaDirectorState(65.0);
    assert.equal(s65.chapter.id, 'outcomes');
    assert.ok(s65.plateWeights.marsRoverHero > 0.8);

    // 01:13 -> Horizon Finale Plate
    const s73 = computeCinemaDirectorState(73.0);
    assert.equal(s73.chapter.id, 'credits');
    assert.ok(s73.plateWeights.roverHorizonFinale > 0.85);
    assert.equal(getChapterAtTime(73).id, 'credits');
  });
});
