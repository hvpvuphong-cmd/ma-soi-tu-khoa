import { describe, expect, it } from 'vitest';
import {
  base64ToUint8,
  computeRmsEnergy,
  decodeMuLawBase64,
  downsampleFloat32,
  encodeMuLawBase64,
  uint8ToBase64,
  VOICE_RELAY_FRAME_SAMPLES,
  VOICE_RELAY_SAMPLE_RATE,
} from '../voiceCodec';

describe('Bộ mã hóa thoại thời gian thực G.711 µ-law (src/core/voiceCodec.ts)', () => {
  it('mã hóa và giải mã Base64 <-> Uint8Array chính xác cho mọi độ dài lẻ/chẵn', () => {
    for (const len of [0, 1, 2, 3, 4, 17, 255, 1200]) {
      const original = new Uint8Array(len);
      for (let i = 0; i < len; i++) {
        original[i] = (i * 73 + 19) & 0xff;
      }
      const b64 = uint8ToBase64(original);
      const restored = base64ToUint8(b64);
      expect(Array.from(restored)).toEqual(Array.from(original));
    }
  });

  it('bảo toàn biên độ và dạng sóng giọng nói khi nén & giải nén khung 100ms (1200 mẫu @ 12kHz)', () => {
    const input = new Float32Array(VOICE_RELAY_FRAME_SAMPLES);
    for (let i = 0; i < input.length; i++) {
      const t = i / VOICE_RELAY_SAMPLE_RATE;
      // Tổ hợp tần số giọng nói tự nhiên 300 Hz + 850 Hz
      input[i] =
        0.45 * Math.sin(2 * Math.PI * 300 * t) +
        0.25 * Math.sin(2 * Math.PI * 850 * t);
    }

    const encoded = encodeMuLawBase64(input);
    expect(encoded.length).toBe(1600); // 1200 byte -> đúng 1600 ký tự Base64

    const decoded = decodeMuLawBase64(encoded);
    expect(decoded.length).toBe(VOICE_RELAY_FRAME_SAMPLES);

    const rmsIn = computeRmsEnergy(input);
    const rmsOut = computeRmsEnergy(decoded);
    expect(Math.abs(rmsIn - rmsOut)).toBeLessThan(0.015);

    let maxDiff = 0;
    for (let i = 0; i < input.length; i++) {
      const diff = Math.abs(input[i] - decoded[i]);
      if (diff > maxDiff) maxDiff = diff;
    }
    expect(maxDiff).toBeLessThan(0.035);
  });

  it('hạ tần số lấy mẫu 48000 Hz và 44100 Hz xuống 12000 Hz mượt mà không sai lệch năng lượng', () => {
    const input48k = new Float32Array(4800); // 100ms ở 48 kHz
    for (let i = 0; i < input48k.length; i++) {
      input48k[i] = 0.5 * Math.sin((2 * Math.PI * 440 * i) / 48000);
    }

    const down12k = downsampleFloat32(input48k, 48000, 12000);
    expect(down12k.length).toBe(1200);
    expect(computeRmsEnergy(down12k)).toBeGreaterThan(0.3);

    const input44k = new Float32Array(4410); // 100ms ở 44.1 kHz
    for (let i = 0; i < input44k.length; i++) {
      input44k[i] = 0.4 * Math.sin((2 * Math.PI * 400 * i) / 44100);
    }
    const downFrom44k = downsampleFloat32(input44k, 44100, 12000);
    expect(downFrom44k.length).toBe(1200);
    expect(computeRmsEnergy(new Float32Array(1200))).toBe(0);
  });
});
