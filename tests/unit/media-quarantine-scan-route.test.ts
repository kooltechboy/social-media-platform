import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { computeByteFingerprintHash, computeSha256Hex } from '../../packages/trust-safety/src/index';

type Row = Record<string, any>;

const USER_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_USER_ID = '22222222-2222-4222-8222-222222222222';
const BEARER_TOKEN = 'mobile-jwt-token-abc123';

const mockState = vi.hoisted(() => ({
  cookieUser: null as { id: string; email?: string; username?: string; displayName?: string } | null,
  bearerUsers: new Map<string, { id: string; email?: string }>(),
  storageBuckets: new Map<string, Map<string, Uint8Array>>(),
  storageOps: [] as Array<{ op: string; bucket: string; path?: string; paths?: string[]; opts?: any }>,
  tables: new Map<string, Row[]>(),
  tableCalls: [] as Array<{ table: string; op: string; values?: any }>,
  tableErrors: new Map<string, Error>(),
  authAdminCalls: [] as Array<{ op: string; arg: any; extra?: any }>,
  idCounter: 0,
}));

function nextUuid(): string {
  mockState.idCounter += 1;
  const suffix = String(mockState.idCounter).padStart(12, '0');
  return `aaaaaaaa-aaaa-4aaa-8aaa-${suffix}`;
}

function getBucketMap(bucket: string): Map<string, Uint8Array> {
  let map = mockState.storageBuckets.get(bucket);
  if (!map) {
    map = new Map<string, Uint8Array>();
    mockState.storageBuckets.set(bucket, map);
  }
  return map;
}

function getTable(table: string): Row[] {
  let rows = mockState.tables.get(table);
  if (!rows) {
    rows = [];
    mockState.tables.set(table, rows);
  }
  return rows;
}

class MockQueryBuilder {
  private readonly filters: Array<(row: Row) => boolean> = [];
  private op: 'select' | 'insert' | 'update' | 'upsert' = 'select';
  private payload: any = null;
  private upsertOnConflict: string | undefined;
  private maxRows: number | null = null;
  private rangeSlice: [number, number] | null = null;
  private orderBy: { col: string; ascending: boolean } | null = null;
  private expectSingle = false;
  private expectMaybeSingle = false;

  constructor(private readonly table: string) {}

  select(_cols?: string) {
    return this;
  }

  insert(values: Row | Row[]) {
    this.op = 'insert';
    this.payload = values;
    mockState.tableCalls.push({ table: this.table, op: 'insert', values });
    return this;
  }

  update(values: Row) {
    this.op = 'update';
    this.payload = values;
    mockState.tableCalls.push({ table: this.table, op: 'update', values });
    return this;
  }

  upsert(values: Row | Row[], options?: { onConflict?: string }) {
    this.op = 'upsert';
    this.payload = values;
    this.upsertOnConflict = options?.onConflict;
    mockState.tableCalls.push({ table: this.table, op: 'upsert', values });
    return this;
  }

  eq(col: string, val: unknown) {
    this.filters.push((row) => row[col] === val);
    return this;
  }

  not(col: string, operator: string, val: unknown) {
    if (operator === 'is' && val === null) {
      this.filters.push((row) => row[col] !== null && row[col] !== undefined);
    }
    return this;
  }

  or(expr: string) {
    const clauses = expr.split(',').map((c) => c.trim());
    this.filters.push((row) =>
      clauses.some((clause) => {
        const match = clause.match(/^([a-zA-Z0-9_]+)\.eq\.(.+)$/);
        if (!match) return false;
        return String(row[match[1]]) === match[2];
      })
    );
    return this;
  }

  limit(n: number) {
    this.maxRows = n;
    return this;
  }

  order(col: string, opts?: { ascending?: boolean }) {
    this.orderBy = { col, ascending: opts?.ascending !== false };
    return this;
  }

  range(from: number, to: number) {
    this.rangeSlice = [from, to];
    return this;
  }

  single() {
    this.expectSingle = true;
    return this.execute();
  }

  maybeSingle() {
    this.expectMaybeSingle = true;
    return this.execute();
  }

  then<TResult1 = any, TResult2 = never>(
    onfulfilled?: ((value: any) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null
  ) {
    return this.execute().then(onfulfilled, onrejected);
  }

  private async execute(): Promise<{ data: any; error: any }> {
    const simulatedErr = mockState.tableErrors.get(`${this.table}:${this.op}`);
    if (simulatedErr) {
      return { data: null, error: simulatedErr };
    }

    const rows = getTable(this.table);
    const matches = (row: Row) => this.filters.every((fn) => fn(row));

    if (this.op === 'insert') {
      const items = Array.isArray(this.payload) ? this.payload : [this.payload];
      const inserted = items.map((item) => {
        const record: Row = {
          id: item.id || nextUuid(),
          created_at: new Date().toISOString(),
          ...item,
        };
        rows.push(record);
        return record;
      });
      if (this.expectSingle || this.expectMaybeSingle) {
        return { data: inserted[0] ?? null, error: null };
      }
      return { data: inserted, error: null };
    }

    if (this.op === 'upsert') {
      const items = Array.isArray(this.payload) ? this.payload : [this.payload];
      const results: Row[] = [];
      for (const item of items) {
        const conflictKey = this.upsertOnConflict || 'id';
        const existingIdx = rows.findIndex(
          (r) => item[conflictKey] !== undefined && r[conflictKey] === item[conflictKey]
        );
        if (existingIdx >= 0) {
          rows[existingIdx] = { ...rows[existingIdx], ...item };
          results.push(rows[existingIdx]);
        } else {
          const record: Row = {
            id: item.id || nextUuid(),
            created_at: new Date().toISOString(),
            ...item,
          };
          rows.push(record);
          results.push(record);
        }
      }
      if (this.expectSingle || this.expectMaybeSingle) {
        return { data: results[0] ?? null, error: null };
      }
      return { data: results, error: null };
    }

    if (this.op === 'update') {
      const updated: Row[] = [];
      for (let i = 0; i < rows.length; i++) {
        if (matches(rows[i])) {
          rows[i] = { ...rows[i], ...this.payload };
          updated.push(rows[i]);
        }
      }
      if (this.expectSingle) {
        return { data: updated[0] ?? null, error: updated.length === 0 ? new Error('Not found') : null };
      }
      if (this.expectMaybeSingle) {
        return { data: updated[0] ?? null, error: null };
      }
      return { data: updated, error: null };
    }

    let matched = rows.filter(matches);
    if (this.orderBy) {
      const { col, ascending } = this.orderBy;
      matched = [...matched].sort((a, b) => {
        const av = String(a[col] ?? '');
        const bv = String(b[col] ?? '');
        return ascending ? av.localeCompare(bv) : bv.localeCompare(av);
      });
    }
    if (this.rangeSlice) {
      const [from, to] = this.rangeSlice;
      matched = matched.slice(from, to + 1);
    }
    if (this.maxRows !== null) {
      matched = matched.slice(0, this.maxRows);
    }

    if (this.expectSingle) {
      return { data: matched[0] ?? null, error: matched.length === 0 ? new Error('Not found') : null };
    }
    if (this.expectMaybeSingle) {
      if (matched.length > 1) {
        return {
          data: null,
          error: { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' },
        };
      }
      return { data: matched[0] ?? null, error: null };
    }
    return { data: matched, error: null };
  }
}

async function toBytes(input: any): Promise<Uint8Array> {
  if (input instanceof Uint8Array) return input;
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  if (typeof input?.arrayBuffer === 'function') {
    return new Uint8Array(await input.arrayBuffer());
  }
  return new Uint8Array(await new Response(input).arrayBuffer());
}

const mockServiceClient = {
  auth: {
    getUser: vi.fn(async (token?: string) => {
      if (token) {
        const user = mockState.bearerUsers.get(token) ?? null;
        return {
          data: { user },
          error: user ? null : new Error('Invalid bearer token'),
        };
      }
      return { data: { user: mockState.cookieUser }, error: null };
    }),
    admin: {
      signOut: vi.fn(async (jwtOrId: string, scope?: string) => {
        mockState.authAdminCalls.push({ op: 'signOut', arg: jwtOrId, extra: scope });
        return { data: null, error: null };
      }),
      updateUserById: vi.fn(async (userId: string, attrs: any) => {
        mockState.authAdminCalls.push({ op: 'updateUserById', arg: userId, extra: attrs });
        return { data: { user: { id: userId } }, error: null };
      }),
    },
    updateUser: vi.fn(async () => ({ data: { user: mockState.cookieUser }, error: null })),
  },
  from: (table: string) => new MockQueryBuilder(table),
  storage: {
    from: (bucket: string) => ({
      upload: vi.fn(async (path: string, body: any, opts?: any) => {
        mockState.storageOps.push({ op: 'upload', bucket, path, opts });
        const bytes = await toBytes(body);
        getBucketMap(bucket).set(path, bytes);
        return { data: { path }, error: null };
      }),
      download: vi.fn(async (path: string) => {
        mockState.storageOps.push({ op: 'download', bucket, path });
        const bytes = getBucketMap(bucket).get(path);
        if (!bytes) {
          return { data: null, error: new Error(`Object not found: ${bucket}/${path}`) };
        }
        return { data: new Blob([bytes]), error: null };
      }),
      remove: vi.fn(async (paths: string[]) => {
        mockState.storageOps.push({ op: 'remove', bucket, paths });
        const map = getBucketMap(bucket);
        for (const p of paths) {
          map.delete(p);
        }
        return { data: paths.map((name) => ({ name })), error: null };
      }),
      getPublicUrl: vi.fn((path: string) => ({
        data: {
          publicUrl: `https://cdn.tukubi.test/storage/v1/object/public/${bucket}/${path}`,
        },
      })),
      createSignedUrl: vi.fn(async (path: string, expiresIn: number) => ({
        data: {
          signedUrl: `https://cdn.tukubi.test/storage/v1/object/sign/${bucket}/${path}?expiresIn=${expiresIn}`,
        },
        error: null,
      })),
    }),
  },
};

vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
}));

vi.mock('next/server', () => {
  const attachCookies = (res: any) => {
    const cookieJar = new Map<string, string>();
    res.cookies = {
      set: (name: string, value: string) => cookieJar.set(name, value),
      get: (name: string) => (cookieJar.has(name) ? { name, value: cookieJar.get(name) } : undefined),
    };
    return res;
  };
  return {
    NextResponse: {
      json: (body: unknown, init?: ResponseInit) => attachCookies(Response.json(body, init)),
      next: () => attachCookies(new Response(null, { status: 200 })),
      redirect: (url: string | URL) =>
        attachCookies(
          new Response(null, {
            status: 307,
            headers: { location: url instanceof URL ? url.toString() : String(url) },
          })
        ),
    },
  };
});

vi.mock('@supabase/ssr', () => ({
  createServerClient: vi.fn(() => ({
    auth: {
      getUser: vi.fn(async () => ({
        data: { user: mockState.cookieUser },
        error: null,
      })),
    },
  })),
}));

vi.mock('@/lib/supabase/server', () => ({
  getCurrentUser: vi.fn(async () => mockState.cookieUser),
  createServiceSupabaseClient: vi.fn(async () => mockServiceClient),
  createSupabaseServerClient: vi.fn(async () => mockServiceClient),
}));

vi.mock('../../apps/mobile/src/lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: {
    auth: {
      getSession: vi.fn(async () => ({
        data: {
          session: mockState.cookieUser
            ? {
                access_token: BEARER_TOKEN,
                user: { id: mockState.cookieUser.id },
              }
            : null,
        },
        error: null,
      })),
      getUser: vi.fn(async () => ({
        data: { user: mockState.cookieUser ? { id: mockState.cookieUser.id } : null },
        error: null,
      })),
    },
    storage: mockServiceClient.storage,
  },
}));

const JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
const MP4_BYTES = new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32]);
const HTML_DISGUISED_BYTES = new TextEncoder().encode('<!doctype html><script>alert(1)</script>');

function buildScanRequest(body: Record<string, unknown>, headers: Record<string, string> = {}) {
  return new Request('http://localhost:3000/api/v1/media/scan', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

describe('POST /api/v1/media/scan & Quarantine Upload Pipeline', () => {
  const originalStrict = process.env.STRICT_MEDIA_MODERATION;
  const originalHive = process.env.HIVE_API_KEY;
  const originalThorn = process.env.THORN_SAFER_API_KEY;
  const originalSupabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const originalSupabaseAnon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
    mockState.cookieUser = {
      id: USER_ID,
      email: 'creator@tukubi.test',
      username: 'caribbean_creator',
      displayName: 'Caribbean Creator',
    };
    mockState.bearerUsers = new Map([[BEARER_TOKEN, { id: USER_ID, email: 'mobile@tukubi.test' }]]);
    mockState.storageBuckets = new Map();
    mockState.storageOps = [];
    mockState.tables = new Map();
    mockState.tableCalls = [];
    mockState.tableErrors = new Map();
    mockState.authAdminCalls = [];
    mockState.idCounter = 0;
    getTable('accounts').push({
      id: 'acc-1',
      profile_id: USER_ID,
      role: 'user',
      status: 'active',
    });
    process.env.STRICT_MEDIA_MODERATION = 'false';
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://tukubi.supabase.co';
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon-test-key';
    delete process.env.HIVE_API_KEY;
    delete process.env.THORN_SAFER_API_KEY;
  });

  afterEach(() => {
    process.env.STRICT_MEDIA_MODERATION = originalStrict;
    if (originalHive !== undefined) process.env.HIVE_API_KEY = originalHive;
    else delete process.env.HIVE_API_KEY;
    if (originalThorn !== undefined) process.env.THORN_SAFER_API_KEY = originalThorn;
    else delete process.env.THORN_SAFER_API_KEY;
    if (originalSupabaseUrl !== undefined) process.env.NEXT_PUBLIC_SUPABASE_URL = originalSupabaseUrl;
    else delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    if (originalSupabaseAnon !== undefined) process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = originalSupabaseAnon;
    else delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    globalThis.fetch = originalFetch;
  });

  it('returns 401 when request has neither cookie session nor Bearer token', async () => {
    mockState.cookieUser = null;
    const { POST } = await import('@/app/api/v1/media/scan/route');

    const res = await POST(
      buildScanRequest({
        quarantinePath: `${USER_ID}/photo.jpg`,
        targetBucket: 'post-media',
        surface: 'post',
        mediaKind: 'image',
        mimeType: 'image/jpeg',
      }) as never
    );

    expect(res.status).toBe(401);
  });

  it('returns 403 for cross-user or path-traversal quarantinePath and posterQuarantinePath', async () => {
    const { POST } = await import('@/app/api/v1/media/scan/route');

    const crossTenant = await POST(
      buildScanRequest({
        quarantinePath: `${OTHER_USER_ID}/stolen.jpg`,
        targetBucket: 'post-media',
        surface: 'post',
        mediaKind: 'image',
        mimeType: 'image/jpeg',
      }) as never
    );
    expect(crossTenant.status).toBe(403);

    const dotDotTraversal = await POST(
      buildScanRequest({
        quarantinePath: `${USER_ID}/../${OTHER_USER_ID}/stolen.jpg`,
        targetBucket: 'post-media',
        surface: 'post',
        mediaKind: 'image',
        mimeType: 'image/jpeg',
      }) as never
    );
    expect(dotDotTraversal.status).toBe(403);

    const encodedTraversal = await POST(
      buildScanRequest({
        quarantinePath: `${USER_ID}/%2e%2e/${OTHER_USER_ID}/stolen.jpg`,
        targetBucket: 'post-media',
        surface: 'post',
        mediaKind: 'image',
        mimeType: 'image/jpeg',
      }) as never
    );
    expect(encodedTraversal.status).toBe(403);

    const badPosterPath = await POST(
      buildScanRequest({
        quarantinePath: `${USER_ID}/clip.mp4`,
        posterQuarantinePath: `${OTHER_USER_ID}/poster.jpg`,
        targetBucket: 'post-media',
        surface: 'reel',
        mediaKind: 'video',
        mimeType: 'video/mp4',
      }) as never
    );
    expect(badPosterPath.status).toBe(403);
  });

  it('rejects non-allowlisted targetBucket with 400', async () => {
    const { POST } = await import('@/app/api/v1/media/scan/route');
    const path = `${USER_ID}/photo.jpg`;
    getBucketMap('media-quarantine').set(path, JPEG_BYTES);

    const res = await POST(
      buildScanRequest({
        quarantinePath: path,
        targetBucket: 'media-quarantine',
        surface: 'post',
        mediaKind: 'image',
        mimeType: 'image/jpeg',
      }) as never
    );

    expect(res.status).toBe(400);
  });

  it('promotes clean JPEG from media-quarantine to post-media, deletes quarantine object, and sets media_assets.stage = ready', async () => {
    const { POST } = await import('@/app/api/v1/media/scan/route');
    const path = `${USER_ID}/sunset.jpg`;
    getBucketMap('media-quarantine').set(path, JPEG_BYTES);

    const res = await POST(
      buildScanRequest({
        quarantinePath: path,
        targetBucket: 'post-media',
        surface: 'post',
        mediaKind: 'image',
        mimeType: 'image/jpeg',
        originalFileName: 'sunset.jpg',
      }) as never
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe('ready');
    expect(body.url).toBe(`https://cdn.tukubi.test/storage/v1/object/public/post-media/${path}`);
    expect(body.path).toBe(path);
    expect(body.assetId).toBeTruthy();

    expect(getBucketMap('post-media').has(path)).toBe(true);
    expect(getBucketMap('media-quarantine').has(path)).toBe(false);

    const assets = getTable('media_assets');
    expect(assets).toHaveLength(1);
    expect(assets[0].stage).toBe('ready');
    expect(assets[0].sha256_hex).toBe(computeSha256Hex(JPEG_BYTES));
    expect(assets[0].promoted_storage_path).toBe(path);
    expect(assets[0].public_url).toBe(body.url);
    expect(assets[0].metadata.degraded_reason).toBe('degraded_unconfigured_visual_provider');
  });

  it('authenticates mobile Bearer token callers identically to web cookies', async () => {
    mockState.cookieUser = null;
    const { POST } = await import('@/app/api/v1/media/scan/route');
    const path = `${USER_ID}/posts/mobile_upload.jpg`;
    getBucketMap('media-quarantine').set(path, JPEG_BYTES);

    const res = await POST(
      buildScanRequest(
        {
          quarantinePath: path,
          targetBucket: 'post-media',
          surface: 'post',
          mediaKind: 'image',
          mimeType: 'image/jpeg',
          originalFileName: 'mobile_upload.jpg',
        },
        { Authorization: `Bearer ${BEARER_TOKEN}` }
      ) as never
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe('ready');
    expect(getBucketMap('post-media').has(path)).toBe(true);
    expect(getBucketMap('media-quarantine').has(path)).toBe(false);
  });

  it('scans video posterQuarantinePath too and only promotes both when allow; holds both when poster triggers review', async () => {
    const { POST } = await import('@/app/api/v1/media/scan/route');
    const videoPath = `${USER_ID}/clip.mp4`;
    const posterPath = `${USER_ID}/clip_poster.jpg`;
    getBucketMap('media-quarantine').set(videoPath, MP4_BYTES);
    getBucketMap('media-quarantine').set(posterPath, JPEG_BYTES);

    const cleanRes = await POST(
      buildScanRequest({
        quarantinePath: videoPath,
        posterQuarantinePath: posterPath,
        targetBucket: 'post-media',
        surface: 'reel',
        mediaKind: 'video',
        mimeType: 'video/mp4',
      }) as never
    );

    expect(cleanRes.status).toBe(200);
    const cleanBody = await cleanRes.json();
    expect(cleanBody.status).toBe('ready');
    expect(cleanBody.posterUrl).toBe(
      `https://cdn.tukubi.test/storage/v1/object/public/post-media/${posterPath}`
    );
    expect(getBucketMap('post-media').has(videoPath)).toBe(true);
    expect(getBucketMap('post-media').has(posterPath)).toBe(true);
    expect(getBucketMap('media-quarantine').has(videoPath)).toBe(false);
    expect(getBucketMap('media-quarantine').has(posterPath)).toBe(false);

    // Now test disguised HTML inside posterQuarantinePath while primary video is valid MP4
    const videoPath2 = `${USER_ID}/clip2.mp4`;
    const badPosterPath = `${USER_ID}/clip2_poster.jpg`;
    getBucketMap('media-quarantine').set(videoPath2, MP4_BYTES);
    getBucketMap('media-quarantine').set(badPosterPath, HTML_DISGUISED_BYTES);

    const badPosterRes = await POST(
      buildScanRequest({
        quarantinePath: videoPath2,
        posterQuarantinePath: badPosterPath,
        targetBucket: 'post-media',
        surface: 'reel',
        mediaKind: 'video',
        mimeType: 'video/mp4',
      }) as never
    );

    expect(badPosterRes.status).toBe(422);
    expect(getBucketMap('post-media').has(videoPath2)).toBe(false);
    expect(getBucketMap('post-media').has(badPosterPath)).toBe(false);
    expect(getBucketMap('media-quarantine').has(videoPath2)).toBe(true);
    expect(getBucketMap('media-quarantine').has(badPosterPath)).toBe(true);
  });

  it('holds media in quarantine and creates moderation_cases when strict mode triggers review', async () => {
    process.env.STRICT_MEDIA_MODERATION = 'true';
    const { POST } = await import('@/app/api/v1/media/scan/route');
    const path = `${USER_ID}/strict_hold.jpg`;
    getBucketMap('media-quarantine').set(path, JPEG_BYTES);

    const res = await POST(
      buildScanRequest({
        quarantinePath: path,
        targetBucket: 'post-media',
        surface: 'post',
        mediaKind: 'image',
        mimeType: 'image/jpeg',
      }) as never
    );

    expect(res.status).toBe(202);
    const body = await res.json();
    expect(body.status).toBe('quarantined_review');
    expect(body.assetId).toBeTruthy();

    expect(getBucketMap('post-media').has(path)).toBe(false);
    expect(getBucketMap('media-quarantine').has(path)).toBe(true);

    const assets = getTable('media_assets');
    expect(assets[0].stage).toBe('quarantined');

    const cases = getTable('moderation_cases');
    expect(cases).toHaveLength(1);
    expect(cases[0].target_type).toBe('media_asset');
    expect(cases[0].target_id).toBe(assets[0].id);
    expect(cases[0].source).toBe('automated_scan');
    expect(cases[0].status).toBe('queued');
    expect(cases[0].is_csam_redacted).toBe(false);
  });

  it('rejects disguised HTML uploaded as image/jpeg with 422 and never promotes', async () => {
    const { POST } = await import('@/app/api/v1/media/scan/route');
    const path = `${USER_ID}/xss_payload.jpg`;
    getBucketMap('media-quarantine').set(path, HTML_DISGUISED_BYTES);

    const res = await POST(
      buildScanRequest({
        quarantinePath: path,
        targetBucket: 'post-media',
        surface: 'post',
        mediaKind: 'image',
        mimeType: 'image/jpeg',
      }) as never
    );

    expect(res.status).toBe(422);
    const body = await res.json();
    expect(body.status).toBe('rejected');
    expect(getBucketMap('post-media').has(path)).toBe(false);
    expect(getBucketMap('media-quarantine').has(path)).toBe(true);
    expect(getTable('csam_incident_reports')).toHaveLength(0);
  });

  it('executes 90-day legal hold, incident dossier, redacted case, account suspension, and generic 422 on CSAM hash match', async () => {
    const { POST } = await import('@/app/api/v1/media/scan/route');
    const csamBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xdb, 0xaa, 0xbb, 0xcc, 0xdd]);
    const sha256 = computeSha256Hex(csamBytes);
    const dhash = computeByteFingerprintHash(csamBytes);
    const path = `${USER_ID}/flagged.jpg`;

    getBucketMap('media-quarantine').set(path, csamBytes);
    getTable('blocked_media_hashes').push({
      id: 'hash-1',
      sha256_hex: sha256,
      perceptual_hash: dhash,
      category: 'csam',
      source: 'ncmec_hash',
    });

    const beforeMs = Date.now();
    const res = await POST(
      buildScanRequest(
        {
          quarantinePath: path,
          targetBucket: 'post-media',
          surface: 'post',
          mediaKind: 'image',
          mimeType: 'image/jpeg',
          originalFileName: 'flagged.jpg',
        },
        { 'x-forwarded-for': '203.0.113.42', 'user-agent': 'TukubiTestAgent/1.0' }
      ) as never
    );

    expect(res.status).toBe(422);
    const body = await res.json();
    expect(body.status).toBe('rejected');
    expect(JSON.stringify(body).toLowerCase()).not.toContain('csam');
    expect(JSON.stringify(body).toLowerCase()).not.toContain('ncmec');

    // Evidence must stay locked in media-quarantine and never reach public bucket
    expect(getBucketMap('post-media').has(path)).toBe(false);
    expect(getBucketMap('media-quarantine').has(path)).toBe(true);

    const assets = getTable('media_assets');
    expect(assets).toHaveLength(1);
    expect(assets[0].stage).toBe('quarantined');
    const assetHoldMs = new Date(assets[0].legal_hold_until).getTime();
    expect(assetHoldMs).toBeGreaterThanOrEqual(beforeMs + 89 * 24 * 60 * 60 * 1000);

    const cases = getTable('moderation_cases');
    expect(cases).toHaveLength(1);
    expect(cases[0].target_type).toBe('media_asset');
    expect(cases[0].target_id).toBe(assets[0].id);
    expect(cases[0].source).toBe('automated_scan');
    expect(cases[0].priority).toBe('critical');
    expect(cases[0].is_csam_redacted).toBe(true);

    const incidents = getTable('csam_incident_reports');
    expect(incidents).toHaveLength(1);
    expect(incidents[0].media_asset_id).toBe(assets[0].id);
    expect(incidents[0].moderation_case_id).toBe(cases[0].id);
    expect(incidents[0].subject_profile_id).toBe(USER_ID);
    expect(incidents[0].incident_metadata.subject_profile_id).toBe(USER_ID);
    expect(incidents[0].quarantine_bucket).toBe('media-quarantine');
    expect(incidents[0].quarantine_path).toBe(path);
    expect(incidents[0].sha256_hex).toBe(sha256);
    expect(incidents[0].ncmec_status).toBe('pending_submission');

    const hashes = getTable('blocked_media_hashes');
    expect(hashes.some((h) => h.sha256_hex === sha256 && h.category === 'csam')).toBe(true);

    const accounts = getTable('accounts');
    expect(accounts[0].status).toBe('suspended');
    expect(mockState.authAdminCalls.length).toBeGreaterThan(0);

    const audits = getTable('audit_logs');
    expect(audits).toHaveLength(1);
    expect(audits[0].actor_id).toBe(USER_ID);
    expect(audits[0].entity_type).toBe('media_asset');
    expect(audits[0].entity_id).toBe(assets[0].id);
  });

  it('matches CSAM via perceptual_hash within Hamming distance <= 4 even when SHA-256 differs', async () => {
    const { POST } = await import('@/app/api/v1/media/scan/route');
    const variantBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0x10, 0x20, 0x30, 0x40, 0x50, 0x60]);
    const variantDhash = computeByteFingerprintHash(variantBytes);
    // Flip 1 bit in the hex digest -> Hamming distance 1 (<= 4)
    const lastNibble = parseInt(variantDhash.slice(-1), 16) ^ 1;
    const nearMatchDhash = `${variantDhash.slice(0, -1)}${lastNibble.toString(16)}`;
    const path = `${USER_ID}/variant.jpg`;

    getBucketMap('media-quarantine').set(path, variantBytes);
    getTable('blocked_media_hashes').push({
      id: 'hash-fuzzy',
      sha256_hex: '0'.repeat(64),
      perceptual_hash: nearMatchDhash,
      category: 'csam',
      source: 'thorn_safer',
    });

    const res = await POST(
      buildScanRequest({
        quarantinePath: path,
        targetBucket: 'post-media',
        surface: 'post',
        mediaKind: 'image',
        mimeType: 'image/jpeg',
      }) as never
    );

    expect(res.status).toBe(422);
    expect(getTable('csam_incident_reports')).toHaveLength(1);
    expect(getBucketMap('media-quarantine').has(path)).toBe(true);
    expect(getBucketMap('post-media').has(path)).toBe(false);
  });

  it('routes web uploadViaQuarantine through media-quarantine and fails closed on review/rejected', async () => {
    const { uploadViaQuarantine, QuarantineUploadError } = await import('@/lib/media/quarantine-upload');

    globalThis.fetch = vi.fn(async () =>
      Response.json(
        { status: 'ready', assetId: 'asset-1', url: 'https://cdn.tukubi.test/post-media/ok.jpg', path: `${USER_ID}/ok.jpg` },
        { status: 200 }
      )
    ) as any;

    const okResult = await uploadViaQuarantine(
      mockServiceClient as any,
      new File([JPEG_BYTES], 'ok.jpg', { type: 'image/jpeg' }),
      { targetBucket: 'post-media', surface: 'post', mediaKind: 'image' }
    );
    expect(okResult.status).toBe('ready');
    expect(okResult.url).toContain('post-media/ok.jpg');
    expect(
      mockState.storageOps.some((op) => op.op === 'upload' && op.bucket === 'media-quarantine')
    ).toBe(true);
    expect(
      mockState.storageOps.some((op) => op.op === 'upload' && op.bucket === 'post-media')
    ).toBe(false);

    globalThis.fetch = vi.fn(async () =>
      Response.json(
        { status: 'quarantined_review', assetId: 'asset-2', message: 'Held for safety review.' },
        { status: 202 }
      )
    ) as any;

    await expect(
      uploadViaQuarantine(
        mockServiceClient as any,
        new File([JPEG_BYTES], 'hold.jpg', { type: 'image/jpeg' }),
        { targetBucket: 'post-media', surface: 'post', mediaKind: 'image' }
      )
    ).rejects.toBeInstanceOf(QuarantineUploadError);
  });

  it('routes mobile uploadMedia through media-quarantine + /api/v1/media/scan and fails closed on rejected/quarantined/error', async () => {
    const { uploadMedia } = await import('../../apps/mobile/src/lib/mediaUpload');

    // 1. Ready path sends Bearer token
    const fetchMock = vi.fn(async () =>
      Response.json(
        { status: 'ready', assetId: 'mob-1', url: 'https://cdn.tukubi.test/post-media/mob.jpg', path: `${USER_ID}/posts/mob.jpg` },
        { status: 200 }
      )
    );
    globalThis.fetch = fetchMock as any;

    const readyRes = await uploadMedia(new Blob([JPEG_BYTES], { type: 'image/jpeg' }), 'mob.jpg', {
      bucket: 'post-media',
      folder: 'posts',
      contentType: 'image/jpeg',
      apiBaseUrl: 'https://api.tukubi.test',
    });

    expect(readyRes.error).toBeNull();
    expect(readyRes.url).toBe('https://cdn.tukubi.test/post-media/mob.jpg');
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.tukubi.test/api/v1/media/scan',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          Authorization: `Bearer ${BEARER_TOKEN}`,
        }),
      })
    );
    expect(
      mockState.storageOps.some((op) => op.op === 'upload' && op.bucket === 'post-media')
    ).toBe(false);

    // 2. Rejected (422) fails closed
    globalThis.fetch = vi.fn(async () =>
      Response.json({ status: 'rejected', error: 'Upload violates Tukubi Safety Policies.' }, { status: 422 })
    ) as any;

    const rejectedRes = await uploadMedia(new Blob([JPEG_BYTES], { type: 'image/jpeg' }), 'bad.jpg', {
      bucket: 'post-media',
      contentType: 'image/jpeg',
      apiBaseUrl: 'https://api.tukubi.test',
    });
    expect(rejectedRes.url).toBe('');
    expect(rejectedRes.path).toBe('');
    expect(rejectedRes.error).toBeTruthy();

    // 3. Quarantined review (202) fails closed
    globalThis.fetch = vi.fn(async () =>
      Response.json({ status: 'quarantined_review', message: 'Held for safety review.' }, { status: 202 })
    ) as any;

    const heldRes202 = await uploadMedia(new Blob([JPEG_BYTES], { type: 'image/jpeg' }), 'hold.jpg', {
      bucket: 'post-media',
      contentType: 'image/jpeg',
      apiBaseUrl: 'https://api.tukubi.test',
    });
    expect(heldRes202.url).toBe('');
    expect(heldRes202.path).toBe('');
    expect(heldRes202.error).toBeTruthy();

    // 4. Quarantined review (200 with status: 'quarantined_review') fails closed
    globalThis.fetch = vi.fn(async () =>
      Response.json({ status: 'quarantined_review', message: 'Held for safety review.' }, { status: 200 })
    ) as any;

    const heldRes200 = await uploadMedia(new Blob([JPEG_BYTES], { type: 'image/jpeg' }), 'hold2.jpg', {
      bucket: 'post-media',
      contentType: 'image/jpeg',
      apiBaseUrl: 'https://api.tukubi.test',
    });
    expect(heldRes200.url).toBe('');
    expect(heldRes200.path).toBe('');
    expect(heldRes200.error).toBeTruthy();

    // 5. Scan network exception fails closed without falling back to post-media
    globalThis.fetch = vi.fn(async () => {
      throw new Error('Network unreachable');
    }) as any;

    const netErrRes = await uploadMedia(new Blob([JPEG_BYTES], { type: 'image/jpeg' }), 'err.jpg', {
      bucket: 'post-media',
      contentType: 'image/jpeg',
      apiBaseUrl: 'https://api.tukubi.test',
    });
    expect(netErrRes.url).toBe('');
    expect(netErrRes.path).toBe('');
    expect(netErrRes.error).toContain('Network unreachable');
    expect(
      mockState.storageOps.some((op) => op.op === 'upload' && op.bucket === 'post-media')
    ).toBe(false);
  });

  it('wires all 5 web composers through uploadViaQuarantine without direct public bucket uploads', () => {
    const webFiles = [
      'apps/web/src/components/universal-composer.tsx',
      'apps/web/src/components/moments/story-creator-modal.tsx',
      'apps/web/src/components/shorts/create-short-modal.tsx',
      'apps/web/src/components/reels/create-reel-modal.tsx',
      'apps/web/src/components/message-thread.tsx',
    ];

    for (const relPath of webFiles) {
      const content = readFileSync(resolve(process.cwd(), relPath), 'utf8');
      expect(content, `${relPath} must use uploadViaQuarantine`).toContain('uploadViaQuarantine');
      expect(content, `${relPath} must not upload directly to post-media`).not.toMatch(
        /\.from\(\s*['"]post-media['"]\s*\)\s*\.upload/
      );
      expect(content, `${relPath} must not upload directly to story-media`).not.toMatch(
        /\.from\(\s*['"]story-media['"]\s*\)\s*\.upload/
      );
    }
  });

  it('middleware passes Bearer requests to /api/v1/media/scan through while returning 401 without cookies or Bearer header', async () => {
    mockState.cookieUser = null;
    const { middleware } = await import('@/middleware');

    const makeNextReq = (headers: Record<string, string> = {}) => {
      const url = new URL('http://localhost:3000/api/v1/media/scan');
      return {
        url: url.toString(),
        nextUrl: url,
        method: 'POST',
        headers: new Headers(headers),
        cookies: {
          getAll: () => [],
          get: () => undefined,
          set: vi.fn(),
        },
      } as any;
    };

    const unauthRes = await middleware(makeNextReq());
    expect(unauthRes.status).toBe(401);

    const bearerRes = await middleware(makeNextReq({ Authorization: `Bearer ${BEARER_TOKEN}` }));
    expect(bearerRes.status).toBe(200);
  });

  it('handles duplicate perceptual_hash rows without PGRST116 and paginates fuzzy blocklist matches beyond page 1', async () => {
    const { POST } = await import('@/app/api/v1/media/scan/route');
    const targetBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0x22, 0x33, 0x44, 0x55, 0x66, 0x77]);
    const targetDhash = computeByteFingerprintHash(targetBytes);

    // 1. Duplicate exact perceptual_hash rows
    getBucketMap('media-quarantine').set(`${USER_ID}/dup.jpg`, targetBytes);
    getTable('blocked_media_hashes').push(
      { id: 'dup-1', sha256_hex: 'a'.repeat(64), perceptual_hash: targetDhash, category: 'csam', source: 'ncmec_hash' },
      { id: 'dup-2', sha256_hex: 'b'.repeat(64), perceptual_hash: targetDhash, category: 'csam', source: 'thorn_safer' }
    );

    const dupRes = await POST(
      buildScanRequest({
        quarantinePath: `${USER_ID}/dup.jpg`,
        targetBucket: 'post-media',
        surface: 'post',
        mediaKind: 'image',
        mimeType: 'image/jpeg',
      }) as never
    );
    expect(dupRes.status).toBe(422);
    expect(getTable('csam_incident_reports')).toHaveLength(1);

    // 2. Paginated fuzzy match beyond 1000 rows (index 1050)
    mockState.tables = new Map();
    getTable('accounts').push({ id: 'acc-1', profile_id: USER_ID, role: 'user', status: 'active' });
    const fuzzyBytes = new Uint8Array([
      0xff, 0xd8, 0xff, 0xe2, 0x10, 0x90, 0x20, 0x80, 0x30, 0x70, 0x40, 0x60, 0x50, 0x55, 0x45, 0x65,
      0x35, 0x75, 0x25, 0x85, 0x15, 0x95, 0x05, 0xa5, 0x11, 0xb1, 0x21, 0xc1, 0x31, 0xd1, 0x41, 0xe1,
    ]);
    const fuzzyDhash = computeByteFingerprintHash(fuzzyBytes);
    const flippedNibble = parseInt(fuzzyDhash.slice(-1), 16) ^ 1;
    const nearDhash = `${fuzzyDhash.slice(0, -1)}${flippedNibble.toString(16)}`;
    const hashesTable = getTable('blocked_media_hashes');
    for (let i = 0; i < 1050; i++) {
      hashesTable.push({
        id: `pad-${String(i).padStart(4, '0')}`,
        sha256_hex: `${String(i).padStart(64, '0')}`,
        perceptual_hash: '5555555555555555',
        category: 'csam',
        source: 'ncmec_hash',
      });
    }
    hashesTable.push({
      id: 'zzzz-page-target',
      sha256_hex: 'f'.repeat(64),
      perceptual_hash: nearDhash,
      category: 'csam',
      source: 'thorn_safer',
    });

    getBucketMap('media-quarantine').set(`${USER_ID}/paged.jpg`, fuzzyBytes);
    const pagedRes = await POST(
      buildScanRequest({
        quarantinePath: `${USER_ID}/paged.jpg`,
        targetBucket: 'post-media',
        surface: 'post',
        mediaKind: 'image',
        mimeType: 'image/jpeg',
      }) as never
    );
    expect(pagedRes.status).toBe(422);
    expect(getTable('csam_incident_reports')).toHaveLength(1);
  });

  it('returns 500 if review moderation_cases write fails and still returns 422 on restrict secondary log failure', async () => {
    const { POST } = await import('@/app/api/v1/media/scan/route');

    // 1. Review branch fails closed with 500 if moderation_cases insert fails
    process.env.STRICT_MEDIA_MODERATION = 'true';
    getBucketMap('media-quarantine').set(`${USER_ID}/review_err.jpg`, JPEG_BYTES);
    mockState.tableErrors.set('moderation_cases:insert', new Error('moderation queue write failed'));

    const reviewErrRes = await POST(
      buildScanRequest({
        quarantinePath: `${USER_ID}/review_err.jpg`,
        targetBucket: 'post-media',
        surface: 'post',
        mediaKind: 'image',
        mimeType: 'image/jpeg',
      }) as never
    );
    expect(reviewErrRes.status).toBe(500);
    expect(getBucketMap('post-media').has(`${USER_ID}/review_err.jpg`)).toBe(false);

    // 2. Restrict branch still returns 422 even if secondary audit_logs write fails, and upserts missing account row
    process.env.STRICT_MEDIA_MODERATION = 'false';
    mockState.tableErrors.clear();
    mockState.tableErrors.set('audit_logs:insert', new Error('audit write failed'));
    mockState.tables.set('accounts', []);
    const csamBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xdb, 0x19, 0x28, 0x37, 0x46]);
    getBucketMap('media-quarantine').set(`${USER_ID}/restrict_err.jpg`, csamBytes);
    getTable('blocked_media_hashes').push({
      id: 'h-err',
      sha256_hex: computeSha256Hex(csamBytes),
      perceptual_hash: computeByteFingerprintHash(csamBytes),
      category: 'csam',
      source: 'ncmec_hash',
    });

    const restrictRes = await POST(
      buildScanRequest({
        quarantinePath: `${USER_ID}/restrict_err.jpg`,
        targetBucket: 'post-media',
        surface: 'post',
        mediaKind: 'image',
        mimeType: 'image/jpeg',
      }) as never
    );
    expect(restrictRes.status).toBe(422);
    expect(getTable('accounts')[0]?.status).toBe('suspended');
    expect(
      mockState.tableCalls.some((c) => c.table === 'accounts' && c.op === 'upsert')
    ).toBe(true);
  });

  it('sanitizes consecutive dots in mobile filenames so my..photo.jpg does not trigger 403', async () => {
    const { uploadMedia } = await import('../../apps/mobile/src/lib/mediaUpload');
    const seenPaths: string[] = [];
    globalThis.fetch = vi.fn(async (_url, init: any) => {
      const body = JSON.parse(init.body);
      seenPaths.push(body.quarantinePath);
      expect(body.quarantinePath).not.toContain('..');
      return Response.json(
        { status: 'ready', assetId: 'mob-dot', url: 'https://cdn.tukubi.test/post-media/clean.jpg', path: body.quarantinePath },
        { status: 200 }
      );
    }) as any;

    const res = await uploadMedia(new Blob([JPEG_BYTES], { type: 'image/jpeg' }), 'my..photo.jpg', {
      bucket: 'post-media',
      contentType: 'image/jpeg',
      apiBaseUrl: 'https://api.tukubi.test',
    });
    expect(res.error).toBeNull();
    expect(res.path).not.toContain('..');
    expect(seenPaths[0]).toMatch(new RegExp(`^${USER_ID}/uploads/\\d+_my_photo\\.jpg$`));

    const traversalRes = await uploadMedia(new Blob([JPEG_BYTES], { type: 'image/png' }), '../../evil..name.png', {
      bucket: 'post-media',
      contentType: 'image/png',
      apiBaseUrl: 'https://api.tukubi.test',
    });
    expect(traversalRes.error).toBeNull();
    expect(traversalRes.path).not.toContain('..');
    expect(seenPaths[1]).toMatch(new RegExp(`^${USER_ID}/uploads/\\d+_evil_name\\.png$`));
  });

  it('wires @caribbean/trust-safety in apps/web next.config.js transpilePackages and tsconfig.json paths', () => {
    const nextCfg = readFileSync(resolve(process.cwd(), 'apps/web/next.config.js'), 'utf8');
    const tsCfg = readFileSync(resolve(process.cwd(), 'apps/web/tsconfig.json'), 'utf8');
    expect(nextCfg).toContain('"@caribbean/trust-safety"');
    expect(tsCfg).toContain('"@caribbean/trust-safety"');
  });

  it('rejects re-scanning an asset with an active legal_hold_until (423) and ensures profile on Bearer auth', async () => {
    mockState.cookieUser = null;
    const { POST } = await import('@/app/api/v1/media/scan/route');

    // 1. Clean Bearer upload bootstraps missing profile via ensureUserProfile
    const cleanPath = `${USER_ID}/posts/bearer_profile_sync.jpg`;
    getBucketMap('media-quarantine').set(cleanPath, JPEG_BYTES);
    const cleanRes = await POST(
      buildScanRequest(
        {
          quarantinePath: cleanPath,
          targetBucket: 'post-media',
          surface: 'post',
          mediaKind: 'image',
          mimeType: 'image/jpeg',
        },
        { Authorization: `Bearer ${BEARER_TOKEN}` }
      ) as never
    );
    expect(cleanRes.status).toBe(200);
    expect(getTable('profiles').some((p) => p.id === USER_ID)).toBe(true);

    // 2. Asset under active legal_hold_until returns 423 and never promotes
    const heldPath = `${USER_ID}/posts/legal_hold_locked.jpg`;
    getBucketMap('media-quarantine').set(heldPath, JPEG_BYTES);
    getTable('media_assets').push({
      id: 'held-asset-423',
      owner_id: USER_ID,
      storage_path: heldPath,
      stage: 'ready',
      legal_hold_until: new Date(Date.now() + 30 * 86400_000).toISOString(),
    });
    const heldRes = await POST(
      buildScanRequest(
        {
          quarantinePath: heldPath,
          targetBucket: 'post-media',
          surface: 'post',
          mediaKind: 'image',
          mimeType: 'image/jpeg',
        },
        { Authorization: `Bearer ${BEARER_TOKEN}` }
      ) as never
    );
    expect(heldRes.status).toBe(423);
    expect(getBucketMap('post-media').has(heldPath)).toBe(false);
  });

  it('routes uploadAvatarAction and uploadCoverAction through media-quarantine and fails closed when quarantined or rejected', async () => {
    const { uploadAvatarAction, uploadCoverAction } = await import('@/lib/profile/profile-actions');
    getTable('profiles').push({
      id: USER_ID,
      username: 'carib_creator',
      display_name: 'Carib Creator',
      avatar_url: null,
      cover_url: null,
      banner_url: null,
    });

    // 1. Disguised HTML in avatar -> rejected, never uploaded to public avatars, profile unchanged
    const badAvatarFile = new File([HTML_DISGUISED_BYTES], 'evil.jpg', { type: 'image/jpeg' });
    const badFd = new FormData();
    badFd.set('file', badAvatarFile);
    const badAvatarRes = await uploadAvatarAction(badFd);
    expect(badAvatarRes.success).toBe(false);
    expect(getBucketMap('avatars').size).toBe(0);
    expect(getTable('profiles')[0].avatar_url).toBeNull();

    // 2. STRICT_MEDIA_MODERATION=true -> held in review, fails closed without saving avatar_url
    process.env.STRICT_MEDIA_MODERATION = 'true';
    const heldAvatarFile = new File([JPEG_BYTES], 'hold.jpg', { type: 'image/jpeg' });
    const heldFd = new FormData();
    heldFd.set('file', heldAvatarFile);
    const heldAvatarRes = await uploadAvatarAction(heldFd);
    expect(heldAvatarRes.success).toBe(false);
    expect(getBucketMap('avatars').size).toBe(0);
    expect(getTable('profiles')[0].avatar_url).toBeNull();
    expect(getTable('moderation_cases').length).toBeGreaterThanOrEqual(1);

    // 3. Clean avatar + cover when allowed -> uploaded to media-quarantine first, then promoted to avatars
    process.env.STRICT_MEDIA_MODERATION = 'false';
    const goodAvatarFile = new File([JPEG_BYTES], 'avatar.jpg', { type: 'image/jpeg' });
    const goodAvatarFd = new FormData();
    goodAvatarFd.set('file', goodAvatarFile);
    const goodAvatarRes = await uploadAvatarAction(goodAvatarFd);
    expect(goodAvatarRes.success).toBe(true);
    expect(goodAvatarRes.data?.url).toContain('/avatars/');
    expect(getTable('profiles')[0].avatar_url).toBe(goodAvatarRes.data?.url);
    expect(
      mockState.storageOps.some((op) => op.op === 'upload' && op.bucket === 'media-quarantine')
    ).toBe(true);

    const goodCoverFile = new File([JPEG_BYTES], 'banner.jpg', { type: 'image/jpeg' });
    const goodCoverFd = new FormData();
    goodCoverFd.set('file', goodCoverFile);
    const goodCoverRes = await uploadCoverAction(goodCoverFd);
    expect(goodCoverRes.success).toBe(true);
    expect(goodCoverRes.data?.url).toContain('/avatars/');
    expect(getTable('profiles')[0].cover_url).toBe(goodCoverRes.data?.url);
    expect(getTable('profiles')[0].banner_url).toBe(goodCoverRes.data?.url);
  });
});
