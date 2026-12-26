import { GameRoomDO } from './gameRoomDO';

export { GameRoomDO };

export interface Env {
  ASSETS: Fetcher;
  GAME_ROOMS?: DurableObjectNamespace;
  GEMINI_API_KEY?: string;
  GEMINI_MODEL?: string;
  APP_LATEST_VERSION?: string;
  APP_VERSION_CODE?: string;
  APP_CHANGELOG?: string;
  APK_DOWNLOAD_URL?: string;
}

export type WorkerDifficulty = 'de' | 'trung_binh' | 'kho';

export interface WorkerWordPair {
  wordA: string;
  wordB: string;
  category: string;
  difficulty: WorkerDifficulty;
  hintWhyClose: string;
}

export interface GeneratePairRequestBody {
  theme?: unknown;
  difficulty?: unknown;
  excludePairs?: unknown;
}

const DEFAULT_MODEL = 'gemini-3.5-flash-lite';
const UPSTREAM_TIMEOUT_MS = 6000;
const MAX_WORD_LENGTH = 28;
const MAX_EXCLUDE_PAIRS = 40;

const VALID_DIFFICULTIES: readonly WorkerDifficulty[] = [
  'de',
  'trung_binh',
  'kho',
];

const DIFFICULTY_GUIDANCE: Record<WorkerDifficulty, string> = {
  de: 'Mức DỄ (de): hai từ rất quen thuộc hằng ngày, cùng nhóm lớn, dễ tìm 3 ý chung và có điểm khác biệt rõ ràng.',
  trung_binh:
    'Mức TRUNG BÌNH (trung_binh): hai từ gần gũi, chia sẻ nhiều đặc điểm sử dụng/bối cảnh khiến mô tả dễ chồng lấn, đòi hỏi tinh ý mới phân biệt được.',
  kho: 'Mức KHÓ (kho): hai từ cực kỳ sát nghĩa trong cùng tiểu mục, có thể mô tả chung từ 3–4 câu rất tự nhiên nhưng vẫn có ít nhất 2 điểm phân biệt dứt khoát (tuyệt đối không đồng nghĩa hoàn toàn).',
};

export function normalizeWorkerWord(word: string): string {
  return word.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function canonicalWorkerPairKey(wordA: string, wordB: string): string {
  const a = normalizeWorkerWord(wordA);
  const b = normalizeWorkerWord(wordB);
  return a <= b ? `${a}|${b}` : `${b}|${a}`;
}

function buildExcludeSet(excludePairs: readonly string[]): Set<string> {
  const set = new Set<string>();
  for (const entry of excludePairs) {
    const parts = entry.split('|');
    if (parts.length === 2) {
      const a = normalizeWorkerWord(parts[0]);
      const b = normalizeWorkerWord(parts[1]);
      if (a && b) {
        set.add(a <= b ? `${a}|${b}` : `${b}|${a}`);
      }
    }
  }
  return set;
}

export function sanitizeExcludePairs(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const strings = raw
    .filter((item): item is string => typeof item === 'string')
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && s.length <= 80);
  return strings.slice(-MAX_EXCLUDE_PAIRS);
}

export function postFilterGeneratedPairs(
  rawPairs: unknown,
  fallbackCategory: string,
  fallbackDifficulty: WorkerDifficulty,
  excludePairs: readonly string[],
): WorkerWordPair[] {
  if (!Array.isArray(rawPairs)) return [];

  const excludedCanonical = buildExcludeSet(excludePairs);
  const batchSeenCanonical = new Set<string>();
  const valid: WorkerWordPair[] = [];

  for (const item of rawPairs) {
    if (typeof item !== 'object' || item === null) continue;
    const rec = item as Record<string, unknown>;
    if (typeof rec.wordA !== 'string' || typeof rec.wordB !== 'string') {
      continue;
    }

    const wordA = rec.wordA.trim().replace(/\s+/g, ' ');
    const wordB = rec.wordB.trim().replace(/\s+/g, ' ');

    if (
      wordA.length === 0 ||
      wordB.length === 0 ||
      wordA.length > MAX_WORD_LENGTH ||
      wordB.length > MAX_WORD_LENGTH
    ) {
      continue;
    }

    const normA = normalizeWorkerWord(wordA);
    const normB = normalizeWorkerWord(wordB);
    if (normA === normB) continue;

    const canonical = canonicalWorkerPairKey(wordA, wordB);
    if (excludedCanonical.has(canonical) || batchSeenCanonical.has(canonical)) {
      continue;
    }

    batchSeenCanonical.add(canonical);

    const category =
      typeof rec.category === 'string' && rec.category.trim().length > 0
        ? rec.category.trim()
        : fallbackCategory;

    const difficulty: WorkerDifficulty = VALID_DIFFICULTIES.includes(
      rec.difficulty as WorkerDifficulty,
    )
      ? (rec.difficulty as WorkerDifficulty)
      : fallbackDifficulty;

    const hintWhyClose =
      typeof rec.hintWhyClose === 'string' && rec.hintWhyClose.trim().length > 0
        ? rec.hintWhyClose.trim()
        : 'Cùng nhóm ngữ nghĩa quen thuộc nhưng khác đặc điểm nhận diện cốt lõi.';

    valid.push({
      wordA,
      wordB,
      category,
      difficulty,
      hintWhyClose,
    });

    if (valid.length >= 5) break;
  }

  return valid;
}

const ALLOWED_APP_ORIGINS = new Set([
  'https://localhost',
  'http://localhost',
  'capacitor://localhost',
]);

function isAllowedCorsOrigin(origin: string): boolean {
  if (!origin) return false;
  if (ALLOWED_APP_ORIGINS.has(origin)) return true;
  return (
    origin.startsWith('https://') ||
    origin.startsWith('http://localhost:') ||
    origin.startsWith('http://127.0.0.1:') ||
    origin.startsWith('http://192.168.') ||
    origin.startsWith('http://10.') ||
    origin.startsWith('http://172.')
  );
}

function buildCorsHeaders(request: Request): Record<string, string> {
  const origin = request.headers.get('Origin') ?? '';
  if (isAllowedCorsOrigin(origin)) {
    return {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      Vary: 'Origin',
    };
  }
  return {};
}

function jsonResponse(
  body: unknown,
  status: number,
  extraHeaders?: Record<string, string>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });
}

function fallbackResponse(
  status: number,
  reason: string,
  corsHeaders?: Record<string, string>,
): Response {
  return jsonResponse(
    {
      source: 'fallback',
      pairs: [],
      reason,
    },
    status,
    corsHeaders,
  );
}

const SYSTEM_PROMPT = `Bạn là chuyên gia thiết kế cặp từ khóa tiếng Việt cho trò chơi suy luận xã hội "Ma Sói Từ Khóa" (tương tự Undercover) dành cho nhóm bạn trẻ Việt Nam.
Bắt buộc tuân thủ nghiêm ngặt 5 tiêu chí sau:
1. Cùng trường nghĩa: Hai từ (wordA và wordB) phải đủ gần nhau để người chơi có thể mô tả chung ít nhất 3 câu hợp lý mà chưa lộ ngay, nhưng PHẢI có ít nhất 2 điểm phân biệt dứt khoát (TUYỆT ĐỐI CẤM cặp từ đồng nghĩa hoàn toàn như "Ô tô / Xe hơi", "Bắp / Ngô", "Heo / Lợn" và cấm hai từ quá xa nhau).
2. Tự nhiên & gọn gàng: Mỗi từ gồm 1 đến 4 tiếng tiếng Việt tự nhiên, quen thuộc trong đời sống người trẻ Việt Nam, dài tối đa 28 ký tự, không viết tắt, không dùng tiếng Anh khi đã có từ Việt phổ thông.
3. Đúng chủ đề và độ khó được yêu cầu.
4. Không trùng lặp: Tuyệt đối không dùng lại bất kỳ cặp từ nào nằm trong danh sách loại trừ được cung cấp.
5. Số lượng: Sinh ĐÚNG 5 cặp từ chất lượng cao kèm trường hintWhyClose ngắn gọn giải thích điểm chung và điểm khác biệt chính.`;

// Lược đồ JSON phẳng và gọn, KHÔNG dùng minItems/maxItems cứng để tránh phình grammar
const RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    pairs: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          wordA: { type: 'STRING' },
          wordB: { type: 'STRING' },
          category: { type: 'STRING' },
          difficulty: { type: 'STRING' },
          hintWhyClose: { type: 'STRING' },
        },
        required: ['wordA', 'wordB', 'category', 'difficulty', 'hintWhyClose'],
      },
    },
  },
  required: ['pairs'],
};

export function handleGetVersion(request: Request, env: Env): Response {
  const cors = buildCorsHeaders(request);
  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        Allow: 'GET, OPTIONS',
        ...cors,
      },
    });
  }

  if (request.method !== 'GET') {
    return jsonResponse(
      { error: 'Method Not Allowed' },
      405,
      { Allow: 'GET, OPTIONS', ...cors },
    );
  }

  const version = (env.APP_LATEST_VERSION || '1.0.0').trim();
  const versionCode = Number(env.APP_VERSION_CODE || '1') || 1;
  const changelog =
    env.APP_CHANGELOG?.trim() ||
    'Cập nhật tối ưu trải nghiệm trên thiết bị Android.';
  const apkDownloadUrl =
    env.APK_DOWNLOAD_URL?.trim() || '/downloads/MaSoiTuKhoa-latest.apk';

  return jsonResponse(
    {
      version,
      versionCode,
      changelog,
      apkDownloadUrl,
    },
    200,
    cors,
  );
}

export async function handleGeneratePair(
  request: Request,
  env: Env,
  timeoutMs = UPSTREAM_TIMEOUT_MS,
): Promise<Response> {
  const cors = buildCorsHeaders(request);

  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        Allow: 'POST, OPTIONS',
        ...cors,
      },
    });
  }

  if (request.method !== 'POST') {
    return jsonResponse(
      { error: 'Method Not Allowed' },
      405,
      { Allow: 'POST, OPTIONS', ...cors },
    );
  }

  const apiKey = env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return fallbackResponse(503, 'MISSING_KEY', cors);
  }

  let parsedBody: GeneratePairRequestBody;
  try {
    parsedBody = (await request.json()) as GeneratePairRequestBody;
  } catch {
    return fallbackResponse(400, 'INVALID_BODY', cors);
  }

  if (typeof parsedBody !== 'object' || parsedBody === null) {
    return fallbackResponse(400, 'INVALID_BODY', cors);
  }

  const theme =
    typeof parsedBody.theme === 'string' && parsedBody.theme.trim().length > 0
      ? parsedBody.theme.trim().slice(0, 60)
      : 'Đời sống Việt Nam';

  const difficulty: WorkerDifficulty = VALID_DIFFICULTIES.includes(
    parsedBody.difficulty as WorkerDifficulty,
  )
    ? (parsedBody.difficulty as WorkerDifficulty)
    : 'trung_binh';

  const excludePairs = sanitizeExcludePairs(parsedBody.excludePairs);

  const model = (env.GEMINI_MODEL || DEFAULT_MODEL).trim();
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model,
  )}:generateContent`;

  const excludeNote =
    excludePairs.length > 0
      ? `\nDanh sách cặp từ đã chơi cần TRÁNH TUYỆT ĐỐI:\n- ${excludePairs.join('\n- ')}`
      : '';

  const userPrompt = `Hãy sinh ĐÚNG 5 cặp từ tiếng Việt cho chủ đề "${theme}".
${DIFFICULTY_GUIDANCE[difficulty]}
Đặt trường category = "${theme}" và trường difficulty = "${difficulty}".${excludeNote}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let upstreamRes: Response;
  try {
    upstreamRes = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: SYSTEM_PROMPT }],
        },
        contents: [
          {
            role: 'user',
            parts: [{ text: userPrompt }],
          },
        ],
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema: RESPONSE_SCHEMA,
          thinkingConfig: {
            thinkingLevel: 'MINIMAL',
          },
        },
      }),
      signal: controller.signal,
    });
  } catch (err) {
    clearTimeout(timer);
    const isAbort =
      err instanceof Error &&
      (err.name === 'AbortError' ||
        err.message.toLowerCase().includes('abort'));
    if (isAbort) {
      return fallbackResponse(504, 'TIMEOUT', cors);
    }
    return fallbackResponse(502, 'UPSTREAM_ERROR', cors);
  } finally {
    clearTimeout(timer);
  }

  if (upstreamRes.status === 429) {
    return fallbackResponse(429, 'RATE_LIMIT', cors);
  }

  if (!upstreamRes.ok) {
    return fallbackResponse(502, 'UPSTREAM_ERROR', cors);
  }

  try {
    const geminiPayload = (await upstreamRes.json()) as {
      candidates?: Array<{
        content?: {
          parts?: Array<{ text?: string }>;
        };
      }>;
    };

    const rawText =
      geminiPayload?.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
    if (!rawText) {
      return fallbackResponse(502, 'INVALID_OUTPUT', cors);
    }

    const structured = JSON.parse(rawText) as { pairs?: unknown };
    const cleanPairs = postFilterGeneratedPairs(
      structured?.pairs,
      theme,
      difficulty,
      excludePairs,
    );

    if (cleanPairs.length === 0) {
      return fallbackResponse(502, 'INVALID_OUTPUT', cors);
    }

    return jsonResponse(
      {
        source: 'ai',
        pairs: cleanPairs,
      },
      200,
      cors,
    );
  } catch {
    return fallbackResponse(502, 'INVALID_OUTPUT', cors);
  }
}

function generateSixDigitRoomId(): string {
  const num = Math.floor(100000 + Math.random() * 900000);
  return String(num);
}

export async function handleCreateRoom(
  request: Request,
  env: Env,
): Promise<Response> {
  const cors = buildCorsHeaders(request);
  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: { Allow: 'POST, OPTIONS', ...cors },
    });
  }
  if (request.method !== 'POST') {
    return jsonResponse(
      { error: 'Method Not Allowed' },
      405,
      { Allow: 'POST, OPTIONS', ...cors },
    );
  }
  if (!env.GAME_ROOMS) {
    return jsonResponse(
      { error: 'Chế độ Phòng Online chưa được bật trên máy chủ này.' },
      503,
      cors,
    );
  }

  // Thử tối đa 5 mã ngẫu nhiên để tránh trùng phòng đang hoạt động
  for (let i = 0; i < 5; i++) {
    const candidateId = generateSixDigitRoomId();
    const stub = env.GAME_ROOMS.get(env.GAME_ROOMS.idFromName(candidateId));
    const checkRes = await stub.fetch('https://room.internal/exists');
    if (checkRes.status === 404) {
      await stub.fetch('https://room.internal/init', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roomId: candidateId }),
      });
      return jsonResponse({ roomId: candidateId }, 200, cors);
    }
  }

  const fallbackId = generateSixDigitRoomId();
  const stub = env.GAME_ROOMS.get(env.GAME_ROOMS.idFromName(fallbackId));
  await stub.fetch('https://room.internal/init', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ roomId: fallbackId }),
  });
  return jsonResponse({ roomId: fallbackId }, 200, cors);
}

export async function handleRoomWebSocket(
  request: Request,
  env: Env,
  roomId: string,
): Promise<Response> {
  const cors = buildCorsHeaders(request);
  if (!/^\d{6}$/.test(roomId)) {
    return jsonResponse({ error: 'Mã phòng gồm đúng 6 chữ số.' }, 400, cors);
  }
  if (!env.GAME_ROOMS) {
    return jsonResponse(
      { error: 'Máy chủ chưa cấu hình Durable Objects cho phòng chơi.' },
      503,
      cors,
    );
  }

  const stub = env.GAME_ROOMS.get(env.GAME_ROOMS.idFromName(roomId));
  const targetUrl = new URL(request.url);
  targetUrl.searchParams.set('roomId', roomId);
  return stub.fetch(new Request(targetUrl.toString(), request));
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/api/version') {
      return handleGetVersion(request, env);
    }
    if (url.pathname === '/api/generate-pair') {
      return handleGeneratePair(request, env);
    }
    if (url.pathname === '/api/rooms/create') {
      return handleCreateRoom(request, env);
    }
    const roomMatch = /^\/api\/rooms\/(\d{6})\/ws$/.exec(url.pathname);
    if (roomMatch) {
      return handleRoomWebSocket(request, env, roomMatch[1]);
    }
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
