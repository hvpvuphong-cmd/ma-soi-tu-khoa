import { afterEach, describe, expect, it, vi } from 'vitest';
import worker, {
  handleGeneratePair,
  sanitizeExcludePairs,
  type Env,
} from '../index';

function createMockEnv(overrides?: Partial<Env>): Env {
  return {
    ASSETS: {
      fetch: vi
        .fn()
        .mockResolvedValue(new Response('STATIC_ASSET_OK', { status: 200 })),
    } as unknown as Fetcher,
    GEMINI_API_KEY: 'test-fake-key-for-unit-test',
    GEMINI_MODEL: 'gemini-3.5-flash-lite',
    ...overrides,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Cloudflare Worker: /api/generate-pair và hậu kiểm Gemini', () => {
  it('chuyển mọi đường dẫn khác /api/generate-pair về env.ASSETS.fetch', async () => {
    const env = createMockEnv();
    const res = await worker.fetch(
      new Request('https://masoi.example/discuss'),
      env,
    );
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('STATIC_ASSET_OK');
  });

  it('trả 204 cho OPTIONS và 405 cho phương thức khác POST', async () => {
    const env = createMockEnv();
    const optRes = await worker.fetch(
      new Request('https://masoi.example/api/generate-pair', {
        method: 'OPTIONS',
      }),
      env,
    );
    expect(optRes.status).toBe(204);

    const getRes = await worker.fetch(
      new Request('https://masoi.example/api/generate-pair', {
        method: 'GET',
      }),
      env,
    );
    expect(getRes.status).toBe(405);
  });

  it('trả HTTP 503 MISSING_KEY khi thiếu GEMINI_API_KEY', async () => {
    const env = createMockEnv({ GEMINI_API_KEY: '' });
    const res = await worker.fetch(
      new Request('https://masoi.example/api/generate-pair', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          theme: 'Ẩm thực',
          difficulty: 'de',
          excludePairs: [],
        }),
      }),
      env,
    );
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({
      source: 'fallback',
      pairs: [],
      reason: 'MISSING_KEY',
    });
  });

  it('trả HTTP 429 RATE_LIMIT khi Gemini trả về 429', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response('Quota exceeded', { status: 429 })),
    );

    const env = createMockEnv();
    const res = await worker.fetch(
      new Request('https://masoi.example/api/generate-pair', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          theme: 'Ẩm thực',
          difficulty: 'de',
          excludePairs: [],
        }),
      }),
      env,
    );

    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({
      source: 'fallback',
      pairs: [],
      reason: 'RATE_LIMIT',
    });
  });

  it('trả HTTP 504 TIMEOUT khi Gemini phản hồi chậm quá ngưỡng AbortController', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
        return new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const abortErr = new Error('The operation was aborted');
            abortErr.name = 'AbortError';
            reject(abortErr);
          });
        });
      }),
    );

    const env = createMockEnv();
    const res = await handleGeneratePair(
      new Request('https://masoi.example/api/generate-pair', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          theme: 'Du lịch',
          difficulty: 'kho',
          excludePairs: [],
        }),
      }),
      env,
      30,
    );

    expect(res.status).toBe(504);
    expect(await res.json()).toEqual({
      source: 'fallback',
      pairs: [],
      reason: 'TIMEOUT',
    });
  });

  it('trả HTTP 502 INVALID_OUTPUT khi Gemini trả JSON rác', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            candidates: [
              { content: { parts: [{ text: '<<<not-valid-json>>>' }] } },
            ],
          }),
          { status: 200 },
        ),
      ),
    );

    const env = createMockEnv();
    const res = await worker.fetch(
      new Request('https://masoi.example/api/generate-pair', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          theme: 'Công sở',
          difficulty: 'trung_binh',
          excludePairs: [],
        }),
      }),
      env,
    );

    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({
      source: 'fallback',
      pairs: [],
      reason: 'INVALID_OUTPUT',
    });
  });

  it('cắt tối đa 40 mục cuối của excludePairs và hậu kiểm lọc sạch từ rỗng, >28 ký tự, từ trùng nhau hoặc trùng excludePairs', async () => {
    const fiftyItems = Array.from({ length: 50 }, (_, i) => `a${i}|b${i}`);
    const trimmed = sanitizeExcludePairs(fiftyItems);
    expect(trimmed).toHaveLength(40);
    expect(trimmed[0]).toBe('a10|b10');
    expect(trimmed[39]).toBe('a49|b49');

    const mockFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      pairs: [
                        {
                          wordA: 'Bún riêu cua',
                          wordB: 'Canh bún',
                          category: 'Ẩm thực',
                          difficulty: 'trung_binh',
                          hintWhyClose: 'Món bún nước cà chua riêu cua dân dã.',
                        },
                        {
                          wordA: 'Phở bò',
                          wordB: '  phở   BÒ ',
                          category: 'Ẩm thực',
                          difficulty: 'de',
                          hintWhyClose: 'Trùng nhau',
                        },
                        {
                          wordA:
                            'Một cụm từ khóa tiếng Việt dài vượt quá hai mươi tám ký tự cho phép',
                          wordB: 'Bánh cuốn',
                          category: 'Ẩm thực',
                          difficulty: 'de',
                          hintWhyClose: 'Quá dài',
                        },
                        {
                          wordA: '   ',
                          wordB: 'Chả cá',
                          category: 'Ẩm thực',
                          difficulty: 'de',
                          hintWhyClose: 'Rỗng',
                        },
                        {
                          wordA: 'Nước mía',
                          wordB: 'Trà đá',
                          category: 'Ẩm thực',
                          difficulty: 'de',
                          hintWhyClose: 'Đã chơi',
                        },
                      ],
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200 },
      ),
    );
    vi.stubGlobal('fetch', mockFetch);

    const env = createMockEnv();
    const res = await worker.fetch(
      new Request('https://masoi.example/api/generate-pair', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          theme: 'Ẩm thực',
          difficulty: 'trung_binh',
          excludePairs: ['trà đá|nước mía'],
        }),
      }),
      env,
    );

    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      source: string;
      pairs: Array<{ wordA: string; wordB: string }>;
    };
    expect(body.source).toBe('ai');
    expect(body.pairs).toHaveLength(1);
    expect(body.pairs[0].wordA).toBe('Bún riêu cua');
    expect(body.pairs[0].wordB).toBe('Canh bún');

    const [calledUrl, calledInit] = mockFetch.mock.calls[0] as [
      string,
      RequestInit,
    ];
    expect(calledUrl).toContain('gemini-3.5-flash-lite:generateContent');
    expect(calledUrl).not.toContain('test-fake-key');
    const sentPayload = JSON.parse(calledInit.body as string) as {
      generationConfig: { thinkingConfig: { thinkingLevel: string } };
    };
    expect(sentPayload.generationConfig.thinkingConfig.thinkingLevel).toBe(
      'MINIMAL',
    );
  });

  it('trả thông tin phiên bản tại GET /api/version kèm header CORS cho bản APK Android (https://localhost)', async () => {
    const env = createMockEnv({
      APP_LATEST_VERSION: '1.3.0',
      APP_VERSION_CODE: '4',
      APP_CHANGELOG: 'Cập nhật giao diện Android mới.',
      APK_DOWNLOAD_URL: 'https://example.com/MaSoi-v1.3.0.apk',
    });

    const res = await worker.fetch(
      new Request('https://masoi.example/api/version', {
        method: 'GET',
        headers: {
          Origin: 'https://localhost',
        },
      }),
      env,
    );

    expect(res.status).toBe(200);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(
      'https://localhost',
    );
    expect(await res.json()).toEqual({
      version: '1.3.0',
      versionCode: 4,
      changelog: 'Cập nhật giao diện Android mới.',
      apkDownloadUrl: 'https://example.com/MaSoi-v1.3.0.apk',
    });
  });

  it('khởi tạo phòng chơi Online 6 chữ số tại POST /api/rooms/create', async () => {
    const stubFetch = vi
      .fn()
      .mockResolvedValueOnce(new Response('{}', { status: 404 }))
      .mockResolvedValueOnce(new Response('{"ok":true}', { status: 200 }));

    const env = createMockEnv({
      GAME_ROOMS: {
        idFromName: vi.fn().mockReturnValue('mock-do-id'),
        get: vi.fn().mockReturnValue({ fetch: stubFetch }),
      } as unknown as DurableObjectNamespace,
    });

    const res = await worker.fetch(
      new Request('https://masoi.example/api/rooms/create', {
        method: 'POST',
        headers: { Origin: 'https://localhost' },
      }),
      env,
    );

    expect(res.status).toBe(200);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(
      'https://localhost',
    );
    const data = (await res.json()) as { roomId: string };
    expect(data.roomId).toMatch(/^\d{6}$/);
    expect(stubFetch).toHaveBeenCalledTimes(2);
  });
});
