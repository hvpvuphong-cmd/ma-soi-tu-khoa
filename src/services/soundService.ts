import {
  LOBBY_TRACKS,
  noteToFreq,
  type LobbyTrack,
  type NoteEvent,
} from './lobbyTracks';

export type SoundScene = 'lobby' | 'silent' | 'voting' | 'reveal';

export type SfxKind =
  | 'tap'
  | 'reveal_card'
  | 'turn_start'
  | 'vote_cast'
  | 'role_boom'
  | 'tie'
  | 'victory';

export interface SoundStateSnapshot {
  enabled: boolean;
  scene: SoundScene;
  currentTrackTitle: string | null;
}

const SOUND_STORAGE_KEY = 'masoi_sound_enabled_v1';

// Ostinato trầm kịch tính ở Phòng Bình Chọn (C minor thriller, 124 BPM)
const VOTING_BASS_STEPS: readonly number[] = [
  65.41, 65.41, 77.78, 65.41, 87.31, 65.41, 92.5, 98.0,
];

const VOTING_CHORD_PADS: readonly (readonly number[])[] = [
  [261.63, 311.13, 392.0, 493.88],
  [261.63, 349.23, 415.3, 523.25],
  [246.94, 293.66, 369.99, 415.3],
  [246.94, 311.13, 392.0, 466.16],
];

type SoundListener = (snap: SoundStateSnapshot) => void;

function readInitialEnabled(): boolean {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const saved = window.localStorage.getItem(SOUND_STORAGE_KEY);
      if (saved === 'false') return false;
    }
  } catch {
    // Bỏ qua
  }
  return true;
}

function shuffleTracks(excludeId?: string): LobbyTrack[] {
  const arr = [...LOBBY_TRACKS];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  if (excludeId && arr.length > 1 && arr[0].id === excludeId) {
    const swap = arr[1];
    arr[1] = arr[0];
    arr[0] = swap;
  }
  return arr;
}

class CinematicSoundEngine {
  private ctx: AudioContext | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private reverbNode: ConvolverNode | null = null;
  private reverbWetGain: GainNode | null = null;
  private bgmGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private enabled: boolean = readInitialEnabled();
  private scene: SoundScene = 'lobby';
  private voiceDucked = false;
  private loopTimer: number | null = null;
  private stepIdx = 0;

  // Hàng đợi phát ngẫu nhiên 8 bản nhạc Sảnh chờ
  private playlist: LobbyTrack[] = shuffleTracks();
  private playlistCursor = 0;
  private lobbyStepCursor = 0;

  private listeners = new Set<SoundListener>();
  private unlockBound = false;

  constructor() {
    if (typeof window !== 'undefined') {
      this.bindAutoUnlock();
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
          this.stopScheduler();
          void this.ctx?.suspend().catch(() => {});
        } else if (this.enabled && this.scene !== 'silent') {
          void this.resumeAndSchedule();
        }
      });
    }
  }

  private getActiveLobbyTrack(): LobbyTrack {
    if (this.playlist.length === 0) {
      this.playlist = shuffleTracks();
      this.playlistCursor = 0;
    }
    return this.playlist[this.playlistCursor % this.playlist.length];
  }

  public pickNextRandomLobbyTrack(): void {
    const currentId = this.getActiveLobbyTrack().id;
    this.playlistCursor += 1;
    if (this.playlistCursor >= this.playlist.length) {
      this.playlist = shuffleTracks(currentId);
      this.playlistCursor = 0;
    }
    this.lobbyStepCursor = 0;
    this.emit();
  }

  private bindAutoUnlock(): void {
    if (this.unlockBound || typeof window === 'undefined') return;
    this.unlockBound = true;

    const unlock = () => {
      if (this.enabled) {
        void this.resumeAndSchedule();
      }
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return null;

      this.ctx = new AudioCtx();

      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -15;
      this.compressor.knee.value = 18;
      this.compressor.ratio.value = 3.8;
      this.compressor.attack.value = 0.005;
      this.compressor.release.value = 0.2;
      this.compressor.connect(this.ctx.destination);

      this.bgmGain = this.ctx.createGain();
      this.bgmGain.gain.value = this.targetBgmVolume();
      this.bgmGain.connect(this.compressor);

      // Tạo vang phòng hòa nhạc (Concert Hall Stereo Reverb 2.4 giây) cho tiếng đàn Piano mềm và sâu
      this.reverbNode = this.ctx.createConvolver();
      this.reverbNode.buffer = this.buildHallImpulseBuffer(this.ctx, 2.4, 2.6);
      this.reverbWetGain = this.ctx.createGain();
      this.reverbWetGain.gain.value = 0.42;
      this.reverbNode.connect(this.reverbWetGain);
      this.reverbWetGain.connect(this.bgmGain);

      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = 0.42;
      this.sfxGain.connect(this.compressor);

      const sampleRate = this.ctx.sampleRate;
      const length = Math.floor(sampleRate * 0.4);
      const buf = this.ctx.createBuffer(1, length, sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < length; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = buf;
    }
    return this.ctx;
  }

  private buildHallImpulseBuffer(
    ctx: AudioContext,
    durationSec: number,
    decayRate: number,
  ): AudioBuffer {
    const rate = ctx.sampleRate;
    const len = Math.floor(rate * durationSec);
    const impulse = ctx.createBuffer(2, len, rate);
    for (let ch = 0; ch < 2; ch++) {
      const channel = impulse.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        const t = i / len;
        const env = Math.pow(1 - t, decayRate);
        channel[i] = (Math.random() * 2 - 1) * env * 0.5;
      }
    }
    return impulse;
  }

  private targetBgmVolume(): number {
    if (!this.enabled || this.scene === 'silent') return 0;
    if (this.scene === 'reveal') {
      return this.voiceDucked ? 0.22 : 0.36;
    }
    if (this.scene === 'voting') {
      return this.voiceDucked ? 0.14 : 0.28;
    }
    // Hạ nhạc nền sảnh xuống êm dịu khi phòng đang bật đàm thoại Mic để nghe rõ giọng bạn bè
    return this.voiceDucked ? 0.06 : 0.24;
  }

  private syncVolume(): void {
    if (!this.ctx || !this.bgmGain) return;
    const now = this.ctx.currentTime;
    this.bgmGain.gain.cancelScheduledValues(now);
    this.bgmGain.gain.setTargetAtTime(this.targetBgmVolume(), now, 0.14);
  }

  private async resumeAndSchedule(): Promise<void> {
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        return;
      }
    }
    this.syncVolume();
    if (this.enabled && this.scene !== 'silent' && this.loopTimer === null) {
      this.runStep();
    }
  }

  private stopScheduler(): void {
    if (this.loopTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.loopTimer);
      this.loopTimer = null;
    }
  }

  private runStep(): void {
    this.stopScheduler();
    if (!this.enabled || this.scene === 'silent' || document.hidden) return;
    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== 'running' || !this.bgmGain) return;

    if (this.scene === 'voting') {
      this.playVotingThrillerStep(ctx, this.bgmGain);
      this.loopTimer = window.setTimeout(() => this.runStep(), 242);
      return;
    }

    if (this.scene === 'reveal') {
      this.playRevealClimaxStep(ctx, this.bgmGain);
      this.loopTimer = window.setTimeout(() => this.runStep(), 210);
      return;
    }

    if (this.scene === 'lobby') {
      const track = this.getActiveLobbyTrack();
      this.playLobbyTrackStep(ctx, track);
      this.loopTimer = window.setTimeout(() => this.runStep(), track.stepMs);
    }
  }

  /**
   * Phát từng phách của 8 bản nhạc Sảnh chờ với tiếng đàn Felt Piano + Celesta + Reverb hòa nhạc
   */
  private playLobbyTrackStep(ctx: AudioContext, track: LobbyTrack): void {
    if (!this.bgmGain) return;
    const currentStep = this.lobbyStepCursor;
    const matchingEvents = track.events.filter((e) => e.step === currentStep);

    for (const ev of matchingEvents) {
      this.triggerAcousticVoice(ctx, ev, track.stepMs / 1000);
    }

    this.lobbyStepCursor += 1;
    if (this.lobbyStepCursor >= track.totalSteps) {
      // Hết 1 bản nhạc -> tự động chuyển ngẫu nhiên sang bản tiếp theo trong danh sách 8 bài!
      this.pickNextRandomLobbyTrack();
    }
  }

  private triggerAcousticVoice(
    ctx: AudioContext,
    ev: NoteEvent,
    stepSec: number,
  ): void {
    if (!this.bgmGain) return;
    const now = ctx.currentTime;
    const freq = noteToFreq(ev.note);
    const dur = Math.max(0.25, ev.durSteps * stepSec * 1.12);
    const voice = ev.voice ?? 'piano';

    const voiceOut = ctx.createGain();
    voiceOut.connect(this.bgmGain);
    if (this.reverbNode) {
      voiceOut.connect(this.reverbNode);
    }

    if (voice === 'pad') {
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 650;
      filter.connect(voiceOut);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.001, now);
      env.gain.linearRampToValueAtTime(ev.vel * 0.22, now + Math.min(0.6, dur * 0.3));
      env.gain.exponentialRampToValueAtTime(0.001, now + dur);
      env.connect(filter);

      for (const det of [-6, 6]) {
        const osc = ctx.createOscillator();
        osc.type = 'triangle';
        osc.frequency.value = freq;
        osc.detune.value = det;
        osc.connect(env);
        osc.start(now);
        osc.stop(now + dur + 0.05);
      }
      return;
    }

    // Tổng hợp tiếng búa đàn Felt Grand Piano / Celesta / Rhodes ấm, tự nhiên
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    const brightPeak =
      voice === 'celesta' ? 3800 : voice === 'epiano' ? 2400 : 2100;
    filter.frequency.setValueAtTime(brightPeak, now);
    filter.frequency.exponentialRampToValueAtTime(
      voice === 'celesta' ? 1200 : 540,
      now + Math.min(1.4, dur),
    );
    filter.connect(voiceOut);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.001, now);
    env.gain.linearRampToValueAtTime(ev.vel * 0.34, now + 0.014);
    env.gain.exponentialRampToValueAtTime(
      Math.max(0.002, ev.vel * 0.11),
      now + Math.min(0.45, dur * 0.35),
    );
    env.gain.exponentialRampToValueAtTime(0.0008, now + dur);
    env.connect(filter);

    // Sóng cơ bản ấm (triangle/sine) + họa âm bậc 2 tạo âm sắc gỗ của đàn piano thật
    const mainOsc = ctx.createOscillator();
    mainOsc.type = voice === 'epiano' ? 'sine' : 'triangle';
    mainOsc.frequency.value = freq;
    mainOsc.connect(env);
    mainOsc.start(now);
    mainOsc.stop(now + dur + 0.04);

    const overtoneGain = ctx.createGain();
    overtoneGain.gain.value = voice === 'celesta' ? 0.24 : 0.16;
    overtoneGain.connect(env);

    const overtoneOsc = ctx.createOscillator();
    overtoneOsc.type = 'sine';
    overtoneOsc.frequency.value = voice === 'celesta' ? freq * 3 : freq * 2;
    overtoneOsc.detune.value = 2.5;
    overtoneOsc.connect(overtoneGain);
    overtoneOsc.start(now);
    overtoneOsc.stop(now + dur + 0.04);
  }

  private playVotingThrillerStep(ctx: AudioContext, dest: AudioNode): void {
    const now = ctx.currentTime;
    const step = this.stepIdx++;
    const subStep = step % 8;

    const bassFreq = VOTING_BASS_STEPS[subStep];
    const bassFilter = ctx.createBiquadFilter();
    bassFilter.type = 'lowpass';
    bassFilter.Q.value = 4.2;
    bassFilter.frequency.setValueAtTime(160, now);
    bassFilter.frequency.exponentialRampToValueAtTime(
      subStep === 0 || subStep === 4 ? 920 : 620,
      now + 0.03,
    );
    bassFilter.frequency.exponentialRampToValueAtTime(150, now + 0.21);
    bassFilter.connect(dest);

    const bassEnv = ctx.createGain();
    bassEnv.gain.setValueAtTime(0.001, now);
    bassEnv.gain.linearRampToValueAtTime(0.38, now + 0.015);
    bassEnv.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    bassEnv.connect(bassFilter);

    for (const detune of [-7, 7]) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = bassFreq;
      osc.detune.value = detune;
      osc.connect(bassEnv);
      osc.start(now);
      osc.stop(now + 0.23);
    }

    if (subStep === 0 || subStep === 3 || subStep === 4 || subStep === 6) {
      const isHeavy = subStep === 0 || subStep === 4;
      this.triggerWarDrum(
        ctx,
        dest,
        now,
        isHeavy ? 96 : 78,
        isHeavy ? 0.65 : 0.42,
      );
    }

    if (subStep % 2 === 1) {
      this.triggerNoiseTick(ctx, dest, now, 3200, 0.05, 0.14);
    }

    if (subStep === 0) {
      const chord =
        VOTING_CHORD_PADS[Math.floor(step / 8) % VOTING_CHORD_PADS.length];
      const padFilter = ctx.createBiquadFilter();
      padFilter.type = 'lowpass';
      padFilter.frequency.value = 1150;
      padFilter.connect(dest);

      for (const freq of chord) {
        const osc = ctx.createOscillator();
        const env = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.value = freq;
        osc.detune.value = (Math.random() - 0.5) * 10;
        env.gain.setValueAtTime(0.001, now);
        env.gain.linearRampToValueAtTime(0.11, now + 0.55);
        env.gain.exponentialRampToValueAtTime(0.001, now + 1.9);
        osc.connect(env);
        env.connect(padFilter);
        osc.start(now);
        osc.stop(now + 1.95);
      }
    }
  }

  private playRevealClimaxStep(ctx: AudioContext, dest: AudioNode): void {
    const now = ctx.currentTime;
    const step = this.stepIdx++;
    const sub = step % 8;

    if (sub === 0 || sub === 2 || sub === 5) {
      this.triggerWarDrum(
        ctx,
        dest,
        now,
        sub === 0 ? 110 : 84,
        sub === 0 ? 0.72 : 0.48,
      );
    }
    this.triggerNoiseTick(ctx, dest, now, 1800 + sub * 180, 0.06, 0.16);

    const suspenseCluster = [261.63, 311.13, 369.99, 440.0, 493.88];
    const note = suspenseCluster[step % suspenseCluster.length];
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 900;
    filter.Q.value = 1.8;
    filter.connect(dest);

    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.value = note;
    env.gain.setValueAtTime(0.001, now);
    env.gain.linearRampToValueAtTime(0.24, now + 0.02);
    env.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
    osc.connect(env);
    env.connect(filter);
    osc.start(now);
    osc.stop(now + 0.2);
  }

  private triggerWarDrum(
    ctx: AudioContext,
    dest: AudioNode,
    startTime: number,
    startFreq: number,
    peakGain: number,
  ): void {
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(startFreq, startTime);
    osc.frequency.exponentialRampToValueAtTime(28, startTime + 0.2);

    env.gain.setValueAtTime(0.001, startTime);
    env.gain.linearRampToValueAtTime(peakGain, startTime + 0.008);
    env.gain.exponentialRampToValueAtTime(0.001, startTime + 0.22);

    osc.connect(env);
    env.connect(dest);
    osc.start(startTime);
    osc.stop(startTime + 0.24);

    this.triggerNoiseTick(ctx, dest, startTime, 380, 0.045, peakGain * 0.35);
  }

  private triggerNoiseTick(
    ctx: AudioContext,
    dest: AudioNode,
    startTime: number,
    centerFreq: number,
    duration: number,
    peak: number,
  ): void {
    if (!this.noiseBuffer) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = centerFreq;
    filter.Q.value = 1.6;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.001, startTime);
    env.gain.linearRampToValueAtTime(peak, startTime + 0.004);
    env.gain.exponentialRampToValueAtTime(0.001, startTime + duration);

    src.connect(filter);
    filter.connect(env);
    env.connect(dest);
    src.start(startTime);
    src.stop(startTime + duration + 0.01);
  }

  private emit(): void {
    const snap = this.getSnapshot();
    for (const fn of this.listeners) {
      fn(snap);
    }
  }

  public getSnapshot(): SoundStateSnapshot {
    const track = this.getActiveLobbyTrack();
    return {
      enabled: this.enabled,
      scene: this.scene,
      currentTrackTitle:
        this.scene === 'lobby' ? `${track.title} (${track.game})` : null,
    };
  }

  public subscribe(listener: SoundListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public setEnabled(next: boolean): void {
    this.enabled = next;
    try {
      window.localStorage?.setItem(SOUND_STORAGE_KEY, String(next));
    } catch {
      // Bỏ qua
    }
    if (!next) {
      this.stopScheduler();
      this.syncVolume();
    } else {
      void this.resumeAndSchedule();
    }
    this.emit();
  }

  public toggleEnabled(): void {
    this.setEnabled(!this.enabled);
  }

  public setScene(nextScene: SoundScene): void {
    if (this.scene === nextScene) return;
    if (nextScene === 'lobby') {
      // Mỗi lần quay về Sảnh chờ -> bốc ngẫu nhiên 1 bản nhạc mới trong 8 bài!
      this.pickNextRandomLobbyTrack();
    }
    this.scene = nextScene;
    this.stepIdx = 0;
    this.stopScheduler();
    this.syncVolume();
    if (this.enabled && nextScene !== 'silent') {
      void this.resumeAndSchedule();
    }
    this.emit();
  }

  public setVoiceDucking(active: boolean): void {
    if (this.voiceDucked === active) return;
    this.voiceDucked = active;
    this.syncVolume();
  }

  public playCountdownSecond(secondsRemaining: number): void {
    if (!this.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    const now = ctx.currentTime;
    const out = this.sfxGain;

    if (secondsRemaining <= 0) {
      this.quickTone(ctx, out, now, 392, 196, 0.35, 'sawtooth', 0.45, 900);
      return;
    }

    if (secondsRemaining <= 3) {
      const urgentFreq =
        secondsRemaining === 3
          ? 987.77
          : secondsRemaining === 2
            ? 1174.66
            : 1318.51;
      this.quickTone(
        ctx,
        out,
        now,
        urgentFreq,
        urgentFreq,
        0.085,
        'triangle',
        0.55,
      );
      this.quickTone(
        ctx,
        out,
        now + 0.11,
        urgentFreq * 1.12,
        urgentFreq * 1.12,
        0.09,
        'triangle',
        0.5,
      );
      return;
    }

    if (secondsRemaining <= 10) {
      this.quickTone(ctx, out, now, 880, 660, 0.09, 'triangle', 0.48);
      this.triggerNoiseTick(ctx, out, now, 2400, 0.03, 0.18);
    }
  }

  public playSfx(kind: SfxKind): void {
    if (!this.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    const now = ctx.currentTime;
    const out = this.sfxGain;

    switch (kind) {
      case 'tap': {
        this.quickTone(ctx, out, now, 560, 680, 0.05, 'sine', 0.25);
        break;
      }
      case 'reveal_card': {
        this.quickTone(ctx, out, now, 392, 587.33, 0.18, 'triangle', 0.36);
        break;
      }
      case 'turn_start': {
        this.quickTone(ctx, out, now, 523.25, 659.25, 0.14, 'triangle', 0.35);
        break;
      }
      case 'vote_cast': {
        this.quickTone(ctx, out, now, 330, 493.88, 0.15, 'triangle', 0.42);
        break;
      }
      case 'role_boom': {
        this.triggerWarDrum(ctx, out, now, 130, 0.95);
        this.quickTone(ctx, out, now, 196, 55, 0.85, 'sawtooth', 0.55, 680);
        this.quickTone(
          ctx,
          out,
          now + 0.04,
          311.13,
          293.66,
          0.75,
          'sawtooth',
          0.32,
          950,
        );
        break;
      }
      case 'tie': {
        this.quickTone(ctx, out, now, 440, 440, 0.14, 'triangle', 0.35);
        this.quickTone(
          ctx,
          out,
          now + 0.16,
          349.23,
          349.23,
          0.24,
          'triangle',
          0.35,
        );
        break;
      }
      case 'victory': {
        const notes = [261.63, 329.63, 392.0, 523.25, 659.25];
        notes.forEach((f, idx) => {
          this.quickTone(
            ctx,
            out,
            now + idx * 0.085,
            f,
            f,
            0.42,
            'triangle',
            0.4,
          );
        });
        break;
      }
    }
  }

  private quickTone(
    ctx: AudioContext,
    dest: AudioNode,
    startTime: number,
    freqStart: number,
    freqEnd: number,
    duration: number,
    type: OscillatorType,
    peak: number,
    lowpassHz?: number,
  ): void {
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, startTime);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(24, freqEnd),
        startTime + duration,
      );
    }

    env.gain.setValueAtTime(0.001, startTime);
    env.gain.linearRampToValueAtTime(peak, startTime + 0.012);
    env.gain.exponentialRampToValueAtTime(0.001, startTime + duration);

    if (lowpassHz) {
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = lowpassHz;
      osc.connect(filter);
      filter.connect(env);
    } else {
      osc.connect(env);
    }

    env.connect(dest);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }
}

export const soundEngine = new CinematicSoundEngine();
