/**
 * Chuyển soạn giai điệu & hòa âm Piano/Celesta cho 8 tác phẩm nhạc game kinh điển phát ngẫu nhiên tại Sảnh chờ:
 * 1. Sweden / Wet Hands (Minecraft)
 * 2. To Zanarkand (Final Fantasy X)
 * 3. Dearly Beloved (Kingdom Hearts)
 * 4. Secunda (The Elder Scrolls V: Skyrim)
 * 5. Weight of the World / Kainé Salvation (NieR: Automata / NieR)
 * 6. Dirtmouth (Hollow Knight)
 * 7. Light of Nibel (Ori and the Blind Forest)
 * 8. Dire, Dire Docks (Super Mario 64)
 */

export interface NoteEvent {
  /** Số thứ tự phách (0, 1, 2...) tính theo đơn vị stepMs của bản nhạc */
  step: number;
  /** Tên nốt chuẩn quốc tế, VD: 'E4', 'F#5', 'Bb3' */
  note: string;
  /** Độ ngân tính theo số bước */
  durSteps: number;
  /** Cường độ gõ phím (0.1 -> 1.0) */
  vel: number;
  /** Âm sắc: 'piano' | 'celesta' | 'epiano' | 'pad' */
  voice?: 'piano' | 'celesta' | 'epiano' | 'pad';
}

export interface LobbyTrack {
  id: string;
  title: string;
  game: string;
  stepMs: number;
  totalSteps: number;
  events: readonly NoteEvent[];
}

const NOTE_SEMITONES: Record<string, number> = {
  C: 0,
  'C#': 1,
  Db: 1,
  D: 2,
  'D#': 3,
  Eb: 3,
  E: 4,
  F: 5,
  'F#': 6,
  Gb: 6,
  G: 7,
  'G#': 8,
  Ab: 8,
  A: 9,
  'A#': 10,
  Bb: 10,
  B: 11,
};

export function noteToFreq(note: string): number {
  const match = /^([A-G](?:#|b)?)(-?\d)$/.exec(note.trim());
  if (!match) return 440;
  const semi = NOTE_SEMITONES[match[1]] ?? 9;
  const octave = Number.parseInt(match[2], 10);
  const midi = (octave + 1) * 12 + semi;
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function chordEvents(
  step: number,
  notes: readonly string[],
  durSteps: number,
  vel: number,
  voice: NoteEvent['voice'] = 'piano',
): NoteEvent[] {
  return notes.map((note) => ({ step, note, durSteps, vel, voice }));
}

function arpeggioEvents(
  startStep: number,
  notes: readonly string[],
  stepGap: number,
  durSteps: number,
  vel: number,
  voice: NoteEvent['voice'] = 'piano',
): NoteEvent[] {
  return notes.map((note, idx) => ({
    step: startStep + idx * stepGap,
    note,
    durSteps,
    vel,
    voice,
  }));
}

// 1. Sweden / Wet Hands — Minecraft
const TRACK_MINECRAFT: LobbyTrack = {
  id: 'sweden-wet-hands',
  title: 'Sweden / Wet Hands',
  game: 'Minecraft',
  stepMs: 420,
  totalSteps: 64,
  events: [
    // Sweden: Dmaj -> Gmaj7 -> Bm7 -> A6
    ...chordEvents(0, ['D3', 'A3', 'F#4'], 8, 0.42, 'piano'),
    ...chordEvents(0, ['D3', 'A3'], 8, 0.22, 'pad'),
    { step: 2, note: 'A4', durSteps: 3, vel: 0.56 },
    { step: 5, note: 'B4', durSteps: 3, vel: 0.52 },
    ...chordEvents(8, ['G2', 'D3', 'B3', 'F#4'], 8, 0.42, 'piano'),
    { step: 10, note: 'D5', durSteps: 3, vel: 0.6 },
    { step: 13, note: 'A4', durSteps: 3, vel: 0.5 },
    ...chordEvents(16, ['B2', 'F#3', 'D4', 'A4'], 8, 0.42, 'piano'),
    { step: 18, note: 'F#5', durSteps: 3, vel: 0.62 },
    { step: 21, note: 'E5', durSteps: 3, vel: 0.55 },
    ...chordEvents(24, ['A2', 'E3', 'C#4', 'F#4'], 8, 0.4, 'piano'),
    { step: 26, note: 'D5', durSteps: 3, vel: 0.54 },
    { step: 29, note: 'C#5', durSteps: 3, vel: 0.48 },
    // Wet Hands: rải nốt ấm áp A -> Dmaj7 -> F#m -> E
    ...arpeggioEvents(32, ['A2', 'E3', 'A3', 'C#4', 'E4', 'G#4', 'E4', 'C#4'], 1, 3, 0.5),
    { step: 36, note: 'B4', durSteps: 2, vel: 0.64 },
    { step: 38, note: 'C#5', durSteps: 2, vel: 0.64 },
    ...arpeggioEvents(40, ['D3', 'A3', 'D4', 'F#4', 'A4', 'C#5', 'A4', 'F#4'], 1, 3, 0.5),
    { step: 44, note: 'E5', durSteps: 4, vel: 0.66 },
    ...arpeggioEvents(48, ['F#2', 'C#3', 'F#3', 'A3', 'C#4', 'E4', 'C#4', 'A3'], 1, 3, 0.48),
    { step: 50, note: 'C#5', durSteps: 3, vel: 0.6 },
    { step: 53, note: 'B4', durSteps: 3, vel: 0.56 },
    ...arpeggioEvents(56, ['E2', 'B2', 'E3', 'G#3', 'B3', 'E4'], 1, 4, 0.46),
    { step: 58, note: 'A4', durSteps: 6, vel: 0.58 },
  ],
};

// 2. To Zanarkand — Final Fantasy X
const TRACK_ZANARKAND: LobbyTrack = {
  id: 'to-zanarkand',
  title: 'To Zanarkand',
  game: 'Final Fantasy X',
  stepMs: 360,
  totalSteps: 64,
  events: [
    // Câu 1 kinh điển giọng Mi thứ: E4-G4-B4-E5-F#5-G5
    ...arpeggioEvents(0, ['E3', 'B3', 'E4', 'G4', 'B4', 'E5'], 1, 5, 0.56),
    { step: 6, note: 'F#5', durSteps: 2, vel: 0.68 },
    { step: 8, note: 'G5', durSteps: 7, vel: 0.76 },
    ...chordEvents(8, ['C3', 'G3', 'E4'], 8, 0.36),
    // Câu 2: D4-G4-B4-D5-E5-F#5 -> D5
    ...arpeggioEvents(16, ['D3', 'A3', 'D4', 'G4', 'B4', 'D5'], 1, 5, 0.56),
    { step: 22, note: 'E5', durSteps: 2, vel: 0.68 },
    { step: 24, note: 'F#5', durSteps: 5, vel: 0.74 },
    { step: 29, note: 'D5', durSteps: 3, vel: 0.62 },
    // Câu 3: B3-F#4-B4-C#5-D5-E5-C#5-B4
    ...arpeggioEvents(32, ['B2', 'F#3', 'B3', 'D4', 'F#4', 'B4'], 1, 5, 0.54),
    { step: 38, note: 'C#5', durSteps: 2, vel: 0.66 },
    { step: 40, note: 'D5', durSteps: 4, vel: 0.72 },
    { step: 44, note: 'E5', durSteps: 2, vel: 0.68 },
    { step: 46, note: 'C#5', durSteps: 2, vel: 0.62 },
    // Câu 4: Kết lắng đọng Cmaj7 -> D -> Em9
    ...chordEvents(48, ['C3', 'G3', 'E4'], 6, 0.44),
    { step: 48, note: 'B4', durSteps: 4, vel: 0.68 },
    { step: 52, note: 'A4', durSteps: 2, vel: 0.6 },
    ...chordEvents(54, ['D3', 'A3', 'F#4'], 4, 0.44),
    { step: 54, note: 'G4', durSteps: 2, vel: 0.6 },
    { step: 56, note: 'F#4', durSteps: 2, vel: 0.62 },
    ...chordEvents(58, ['E2', 'B2', 'G3', 'B3'], 6, 0.45),
    { step: 58, note: 'E4', durSteps: 6, vel: 0.7 },
  ],
};

// 3. Dearly Beloved — Kingdom Hearts
const TRACK_DEARLY_BELOVED: LobbyTrack = {
  id: 'dearly-beloved',
  title: 'Dearly Beloved',
  game: 'Kingdom Hearts',
  stepMs: 340,
  totalSteps: 64,
  events: [
    // Mẫu rải giọt nước đặc trưng C5 - Bb4 - G4 - Eb4 trên nền Abmaj7 -> Gm7 -> Fm7 -> Bb6
    ...Array.from({ length: 16 }, (_, bar) => {
      const base = bar * 4;
      const bassMap = [
        ['Ab2', 'Eb3'],
        ['Ab2', 'Eb3'],
        ['G2', 'Eb3'],
        ['G2', 'Eb3'],
        ['F2', 'C3'],
        ['F2', 'C3'],
        ['Bb2', 'F3'],
        ['Bb2', 'F3'],
      ];
      const bass = bassMap[bar % bassMap.length];
      const ripple = arpeggioEvents(
        base,
        ['C5', 'Bb4', 'G4', 'Eb4'],
        1,
        2,
        0.46,
        'celesta',
      );
      const lh =
        bar % 2 === 0 ? chordEvents(base, bass, 8, 0.36, 'piano') : [];
      return [...lh, ...ripple];
    }).flat(),
    // Giai điệu cao vút xuất hiện ở nửa sau
    { step: 32, note: 'Eb5', durSteps: 6, vel: 0.7, voice: 'piano' },
    { step: 38, note: 'D5', durSteps: 2, vel: 0.62, voice: 'piano' },
    { step: 40, note: 'Bb4', durSteps: 6, vel: 0.68, voice: 'piano' },
    { step: 46, note: 'G4', durSteps: 2, vel: 0.58, voice: 'piano' },
    { step: 48, note: 'C5', durSteps: 4, vel: 0.68, voice: 'piano' },
    { step: 52, note: 'D5', durSteps: 4, vel: 0.7, voice: 'piano' },
    { step: 56, note: 'Eb5', durSteps: 4, vel: 0.72, voice: 'piano' },
    { step: 60, note: 'F5', durSteps: 4, vel: 0.68, voice: 'piano' },
  ],
};

// 4. Secunda — The Elder Scrolls V: Skyrim
const TRACK_SECUNDA: LobbyTrack = {
  id: 'secunda',
  title: 'Secunda',
  game: 'The Elder Scrolls V: Skyrim',
  stepMs: 480,
  totalSteps: 56,
  events: [
    ...chordEvents(0, ['C3', 'G3', 'Eb4'], 14, 0.28, 'pad'),
    ...arpeggioEvents(0, ['C3', 'G3', 'D4', 'Eb4'], 2, 6, 0.42, 'piano'),
    { step: 6, note: 'G4', durSteps: 4, vel: 0.62, voice: 'celesta' },
    { step: 10, note: 'C5', durSteps: 2, vel: 0.66, voice: 'celesta' },
    { step: 12, note: 'D5', durSteps: 2, vel: 0.64, voice: 'celesta' },

    ...chordEvents(14, ['Ab2', 'Eb3', 'C4'], 14, 0.28, 'pad'),
    { step: 14, note: 'Eb5', durSteps: 6, vel: 0.7, voice: 'celesta' },
    { step: 20, note: 'D5', durSteps: 4, vel: 0.62, voice: 'celesta' },
    { step: 24, note: 'C5', durSteps: 4, vel: 0.58, voice: 'celesta' },

    ...chordEvents(28, ['Eb2', 'Bb2', 'G3'], 14, 0.28, 'pad'),
    { step: 28, note: 'Bb4', durSteps: 6, vel: 0.64, voice: 'celesta' },
    { step: 34, note: 'G4', durSteps: 4, vel: 0.58, voice: 'celesta' },
    { step: 38, note: 'Ab4', durSteps: 4, vel: 0.6, voice: 'celesta' },

    ...chordEvents(42, ['Bb2', 'F3', 'D4'], 14, 0.26, 'pad'),
    { step: 42, note: 'G4', durSteps: 6, vel: 0.6, voice: 'piano' },
    { step: 48, note: 'F4', durSteps: 8, vel: 0.55, voice: 'piano' },
  ],
};

// 5. Weight of the World (Piano) / Kainé (Salvation) — NieR
const TRACK_NIER: LobbyTrack = {
  id: 'nier-piano',
  title: 'Weight of the World / Kainé (Salvation)',
  game: 'NieR: Automata / NieR',
  stepMs: 350,
  totalSteps: 64,
  events: [
    // Kainé (Salvation) 6/8 piano arpeggio trên Dm -> Bb -> F -> C
    ...arpeggioEvents(0, ['D3', 'A3', 'D4', 'F4', 'A4', 'F4', 'D4', 'A3'], 1, 3, 0.44),
    { step: 0, note: 'A4', durSteps: 3, vel: 0.66 },
    { step: 3, note: 'D5', durSteps: 3, vel: 0.7 },
    { step: 6, note: 'E5', durSteps: 2, vel: 0.68 },
    ...arpeggioEvents(8, ['Bb2', 'F3', 'Bb3', 'D4', 'F4', 'D4', 'Bb3', 'F3'], 1, 3, 0.44),
    { step: 8, note: 'F5', durSteps: 4, vel: 0.74 },
    { step: 12, note: 'E5', durSteps: 2, vel: 0.66 },
    { step: 14, note: 'D5', durSteps: 2, vel: 0.64 },
    ...arpeggioEvents(16, ['F2', 'C3', 'F3', 'A3', 'C4', 'A3', 'F3', 'C3'], 1, 3, 0.44),
    { step: 16, note: 'C5', durSteps: 5, vel: 0.7 },
    { step: 21, note: 'A4', durSteps: 3, vel: 0.62 },
    ...arpeggioEvents(24, ['C3', 'G3', 'C4', 'E4', 'G4', 'E4', 'C4', 'G3'], 1, 3, 0.44),
    { step: 24, note: 'C5', durSteps: 4, vel: 0.68 },
    { step: 28, note: 'D5', durSteps: 4, vel: 0.66 },

    // Weight of the World (Piano Chorus): Bb -> C -> Dm -> Am
    ...chordEvents(32, ['Bb2', 'F3', 'D4'], 8, 0.42),
    { step: 32, note: 'F5', durSteps: 3, vel: 0.74 },
    { step: 35, note: 'E5', durSteps: 3, vel: 0.7 },
    { step: 38, note: 'D5', durSteps: 2, vel: 0.68 },
    ...chordEvents(40, ['C3', 'G3', 'E4'], 8, 0.42),
    { step: 40, note: 'E5', durSteps: 4, vel: 0.72 },
    { step: 44, note: 'C5', durSteps: 4, vel: 0.64 },
    ...chordEvents(48, ['D3', 'A3', 'F4'], 8, 0.44),
    { step: 48, note: 'D5', durSteps: 4, vel: 0.72 },
    { step: 52, note: 'F5', durSteps: 2, vel: 0.72 },
    { step: 54, note: 'E5', durSteps: 2, vel: 0.68 },
    ...chordEvents(56, ['A2', 'E3', 'C4'], 8, 0.4),
    { step: 56, note: 'D5', durSteps: 8, vel: 0.68 },
  ],
};

// 6. Dirtmouth — Hollow Knight
const TRACK_DIRTMOUTH: LobbyTrack = {
  id: 'dirtmouth',
  title: 'Dirtmouth',
  game: 'Hollow Knight',
  stepMs: 460,
  totalSteps: 48,
  events: [
    ...chordEvents(0, ['C3', 'G3'], 12, 0.3, 'pad'),
    { step: 0, note: 'G4', durSteps: 4, vel: 0.62, voice: 'piano' },
    { step: 4, note: 'Ab4', durSteps: 2, vel: 0.58, voice: 'piano' },
    { step: 6, note: 'G4', durSteps: 3, vel: 0.6, voice: 'piano' },
    { step: 9, note: 'F4', durSteps: 3, vel: 0.55, voice: 'piano' },

    ...chordEvents(12, ['Ab2', 'Eb3', 'C4'], 12, 0.32, 'pad'),
    { step: 12, note: 'Eb4', durSteps: 6, vel: 0.62, voice: 'piano' },
    { step: 18, note: 'D4', durSteps: 3, vel: 0.54, voice: 'piano' },
    { step: 21, note: 'C4', durSteps: 3, vel: 0.52, voice: 'piano' },

    ...chordEvents(24, ['F2', 'C3', 'Ab3'], 12, 0.32, 'pad'),
    { step: 24, note: 'C5', durSteps: 4, vel: 0.66, voice: 'celesta' },
    { step: 28, note: 'Bb4', durSteps: 4, vel: 0.62, voice: 'celesta' },
    { step: 32, note: 'Ab4', durSteps: 4, vel: 0.6, voice: 'celesta' },

    ...chordEvents(36, ['G2', 'D3', 'B3'], 12, 0.3, 'pad'),
    { step: 36, note: 'G4', durSteps: 6, vel: 0.62, voice: 'piano' },
    { step: 42, note: 'D4', durSteps: 6, vel: 0.52, voice: 'piano' },
  ],
};

// 7. Light of Nibel — Ori and the Blind Forest
const TRACK_ORI: LobbyTrack = {
  id: 'light-of-nibel',
  title: 'Light of Nibel',
  game: 'Ori and the Blind Forest',
  stepMs: 320,
  totalSteps: 64,
  events: [
    // Nét nhạc bay bổng Gm -> Eb -> Bb -> F
    ...arpeggioEvents(0, ['G3', 'D4', 'G4', 'A4', 'Bb4', 'A4', 'G4', 'D4'], 1, 3, 0.45),
    { step: 0, note: 'D5', durSteps: 3, vel: 0.68 },
    { step: 3, note: 'G5', durSteps: 3, vel: 0.74 },
    { step: 6, note: 'A5', durSteps: 2, vel: 0.72 },
    ...arpeggioEvents(8, ['Eb3', 'Bb3', 'Eb4', 'G4', 'Bb4', 'G4', 'Eb4', 'Bb3'], 1, 3, 0.45),
    { step: 8, note: 'Bb5', durSteps: 4, vel: 0.76, voice: 'celesta' },
    { step: 12, note: 'A5', durSteps: 2, vel: 0.7, voice: 'celesta' },
    { step: 14, note: 'G5', durSteps: 2, vel: 0.68, voice: 'celesta' },
    ...arpeggioEvents(16, ['Bb2', 'F3', 'Bb3', 'D4', 'F4', 'D4', 'Bb3', 'F3'], 1, 3, 0.45),
    { step: 16, note: 'F5', durSteps: 5, vel: 0.72 },
    { step: 21, note: 'D5', durSteps: 3, vel: 0.66 },
    ...arpeggioEvents(24, ['F2', 'C3', 'F3', 'A3', 'C4', 'A3', 'F3', 'C3'], 1, 3, 0.45),
    { step: 24, note: 'C5', durSteps: 4, vel: 0.68 },
    { step: 28, note: 'A4', durSteps: 4, vel: 0.62 },

    // Lặp biến tấu ấm áp ở quãng giữa
    ...chordEvents(32, ['G2', 'D3', 'Bb3'], 8, 0.34, 'pad'),
    { step: 32, note: 'G4', durSteps: 3, vel: 0.66 },
    { step: 35, note: 'Bb4', durSteps: 3, vel: 0.7 },
    { step: 38, note: 'C5', durSteps: 2, vel: 0.68 },
    ...chordEvents(40, ['Eb2', 'Bb2', 'G3'], 8, 0.34, 'pad'),
    { step: 40, note: 'D5', durSteps: 4, vel: 0.74 },
    { step: 44, note: 'G5', durSteps: 4, vel: 0.76 },
    ...chordEvents(48, ['C3', 'G3', 'Eb4'], 8, 0.34, 'pad'),
    { step: 48, note: 'F5', durSteps: 4, vel: 0.72 },
    { step: 52, note: 'Eb5', durSteps: 4, vel: 0.68 },
    ...chordEvents(56, ['D3', 'A3', 'F#4'], 8, 0.34, 'pad'),
    { step: 56, note: 'D5', durSteps: 8, vel: 0.7 },
  ],
};

// 8. Dire, Dire Docks — Super Mario 64
const TRACK_DIRE_DOCKS: LobbyTrack = {
  id: 'dire-dire-docks',
  title: 'Dire, Dire Docks',
  game: 'Super Mario 64',
  stepMs: 260,
  totalSteps: 64,
  events: [
    // Mẫu rải Electric Piano DX7 huyền thoại dưới nước: Gmaj7 -> F/G -> Em7 -> Eb/F
    ...Array.from({ length: 4 }, (_, section) => {
      const base = section * 16;
      const chords: [string, string[]][] = [
        ['G2', ['A4', 'B4', 'D5', 'G5']],
        ['F2', ['A4', 'C5', 'F5', 'G5']],
        ['E2', ['G4', 'B4', 'E5', 'G5']],
        ['F2', ['A4', 'C5', 'Eb5', 'G5']],
      ];
      const [bass, arp] = chords[section];
      const pattern = [
        arp[0], arp[1], arp[2], arp[3],
        arp[2], arp[1], arp[2], arp[3],
        arp[0], arp[1], arp[2], arp[3],
        arp[2], arp[1], arp[0], arp[1],
      ];
      return [
        { step: base, note: bass, durSteps: 16, vel: 0.38, voice: 'pad' as const },
        ...arpeggioEvents(base, pattern, 1, 2.5, 0.52, 'epiano'),
      ];
    }).flat(),
  ],
};

export const LOBBY_TRACKS: readonly LobbyTrack[] = [
  TRACK_MINECRAFT,
  TRACK_ZANARKAND,
  TRACK_DEARLY_BELOVED,
  TRACK_SECUNDA,
  TRACK_NIER,
  TRACK_DIRTMOUTH,
  TRACK_ORI,
  TRACK_DIRE_DOCKS,
];
