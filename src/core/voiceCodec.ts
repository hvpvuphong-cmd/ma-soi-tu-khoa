/**
 * Bộ mã hóa / giải mã âm thanh thoại thời gian thực chuẩn G.711 µ-law (8-bit, 12 kHz)
 * thuần TypeScript (không phụ thuộc DOM hay thư viện ngoài), dùng cho kênh chuyển tiếp
 * giọng nói dự phòng xuyên mọi tường lửa / mạng 4G Symmetric NAT.
 */

export const VOICE_RELAY_SAMPLE_RATE = 12000;
export const VOICE_RELAY_FRAME_SAMPLES = 1200; // 100ms / gói ở 12 kHz

const MULAW_BIAS = 0x84;
const MULAW_CLIP = 32635;

const BASE64_CHARS =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

const EXP_LUT = [0, 132, 396, 924, 1980, 4092, 8316, 16764] as const;

export function linearSampleToMuLaw(sampleFloat: number): number {
  const clamped = Math.max(-1, Math.min(1, sampleFloat));
  let pcm = Math.round(clamped * 32767);

  let sign = 0;
  if (pcm < 0) {
    sign = 0x80;
    pcm = -pcm;
  }
  if (pcm > MULAW_CLIP) {
    pcm = MULAW_CLIP;
  }
  pcm += MULAW_BIAS;

  let exponent = 7;
  for (let expMask = 0x4000; (pcm & expMask) === 0 && exponent > 0; exponent--, expMask >>= 1) {
    // Tìm bậc số mũ
  }

  const mantissa = (pcm >> (exponent + 3)) & 0x0f;
  const ulawByte = ~(sign | (exponent << 4) | mantissa) & 0xff;
  return ulawByte;
}

export function muLawToLinearSample(ulawByte: number): number {
  const u = ~ulawByte & 0xff;
  const sign = u & 0x80;
  const exponent = (u >> 4) & 0x07;
  const mantissa = u & 0x0f;
  let sample = EXP_LUT[exponent] + (mantissa << (exponent + 3));
  if (sign !== 0) {
    sample = -sample;
  }
  return sample / 32768;
}

export function uint8ToBase64(bytes: Uint8Array): string {
  let out = '';
  const len = bytes.length;
  for (let i = 0; i < len; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < len ? bytes[i + 1] : 0;
    const b2 = i + 2 < len ? bytes[i + 2] : 0;

    out += BASE64_CHARS[b0 >> 2];
    out += BASE64_CHARS[((b0 & 0x03) << 4) | (b1 >> 4)];
    out += i + 1 < len ? BASE64_CHARS[((b1 & 0x0f) << 2) | (b2 >> 6)] : '=';
    out += i + 2 < len ? BASE64_CHARS[b2 & 0x3f] : '=';
  }
  return out;
}

export function base64ToUint8(b64: string): Uint8Array {
  const clean = b64.replace(/[^A-Za-z0-9+/=]/g, '');
  if (clean.length === 0) return new Uint8Array(0);

  const padding = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
  const byteLen = Math.max(0, Math.floor((clean.length * 3) / 4) - padding);
  const out = new Uint8Array(byteLen);

  let outIdx = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const c0 = BASE64_CHARS.indexOf(clean[i]);
    const c1 = BASE64_CHARS.indexOf(clean[i + 1]);
    const c2 = clean[i + 2] === '=' ? 0 : BASE64_CHARS.indexOf(clean[i + 2]);
    const c3 = clean[i + 3] === '=' ? 0 : BASE64_CHARS.indexOf(clean[i + 3]);
    if (c0 < 0 || c1 < 0 || c2 < 0 || c3 < 0) break;

    const triple = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3;
    if (outIdx < byteLen) out[outIdx++] = (triple >> 16) & 0xff;
    if (outIdx < byteLen) out[outIdx++] = (triple >> 8) & 0xff;
    if (outIdx < byteLen) out[outIdx++] = triple & 0xff;
  }
  return out;
}

export function encodeMuLawBase64(samples: Float32Array): string {
  const bytes = new Uint8Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    bytes[i] = linearSampleToMuLaw(samples[i]);
  }
  return uint8ToBase64(bytes);
}

export function decodeMuLawBase64(b64: string): Float32Array {
  const bytes = base64ToUint8(b64);
  const samples = new Float32Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) {
    samples[i] = muLawToLinearSample(bytes[i]);
  }
  return samples;
}

/**
 * Hạ tần số lấy mẫu kèm lọc trung bình chống răng cưa (VD: 48000 Hz -> 12000 Hz).
 */
export function downsampleFloat32(
  input: Float32Array,
  inputRate: number,
  targetRate = VOICE_RELAY_SAMPLE_RATE,
): Float32Array {
  if (input.length === 0) return new Float32Array(0);
  if (inputRate <= targetRate) {
    return new Float32Array(input);
  }
  const ratio = inputRate / targetRate;
  const outLength = Math.floor(input.length / ratio);
  if (outLength <= 0) return new Float32Array(0);

  const result = new Float32Array(outLength);
  let offsetBuffer = 0;
  for (let i = 0; i < outLength; i++) {
    const nextOffsetBuffer = Math.min(
      input.length,
      Math.round((i + 1) * ratio),
    );
    let accum = 0;
    let count = 0;
    for (let j = offsetBuffer; j < nextOffsetBuffer; j++) {
      accum += input[j];
      count++;
    }
    result[i] = count > 0 ? accum / count : input[Math.min(input.length - 1, offsetBuffer)];
    offsetBuffer = nextOffsetBuffer;
  }
  return result;
}

export function computeRmsEnergy(samples: Float32Array): number {
  if (samples.length === 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    sumSq += s * s;
  }
  return Math.sqrt(sumSq / samples.length);
}
