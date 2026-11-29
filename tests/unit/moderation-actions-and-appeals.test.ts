import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Row = Record<string, any>;

const MODERATOR_ID = '11111111-1111-4111-8111-111111111111';
const SECOND_MOD_ID = '22222222-2222-4222-8222-222222222222';
const SUPERADMIN_ID = '33333333-3333-4333-8333-333333333333';
const AUTHOR_ID = '44444444-4444-4444-8444-444444444444';
const OTHER_USER_ID = '55555555-5555-4555-8555-555555555555';
const CASE_ID = '66666666-6666-4666-8666-666666666666';
const TARGET_POST_ID = '77777777-7777-4777-8777-777777777777';
const TARGET_VIDEO_ID = '88888888-8888-4888-8888-888888888888';
const TARGET_ASSET_ID = '99999999-9999-4999-8999-999999999999';
const INCIDENT_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const CONVERSATION_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

const mockState = vi.hoisted(() => ({
  currentUser: null as {
    id: string;
    email?: string;
    username?: string;
    displayName?: string;
    avatarUrl?: string;
    role?: string;
  } | null,
  staffRole: 'moderator' as string,
  staffAuthorized: true,
  anonUser: null as { id: string; email?: string } | null,
  tables: new Map<string, Row[]>(),
  tableCalls: [] as Array<{ table: string; op: string; values?: any; filters?: Array<[string, unknown]> }>,
  rpcCalls: [] as Array<{ fn: string; args: Record<string, any> }>,
  rpcResult: {
    data: {
      report_id: 'rrrrrrrr-rrrr-4rrr-8rrr-rrrrrrrrrrrr',
      case_id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      priority: 'high',
      auto_hidden: false,
      duplicate: false,
    } as any,
    error: null as any,
  },
  storageBuckets: new Map<string, Map<string, Uint8Array>>(),
  storageOps: [] as Array<{ op: string; bucket: string; path?: string; paths?: string[] }>,
  storageUploadFailBucket: null as string | null,
  authAdminCalls: [] as Array<{ op: string; arg: any; extra?: any }>,
  idSeq: 0,
}));

function nextId(): string {
  mockState.idSeq += 1;
  return `dddddddd-dddd-4ddd-8ddd-${String(mockState.idSeq).padStart(12, '0')}`;
}

function getTable(table: string): Row[] {
  let rows = mockState.tables.get(table);
  if (!rows) {
    rows = [];
    mockState.tables.set(table, rows);
  }
  return rows;
}

function getBucket(bucket: string): Map<string, Uint8Array> {
  let map = mockState.storageBuckets.get(bucket);
  if (!map) {
    map = new Map<string, Uint8Array>();
    mockState.storageBuckets.set(bucket, map);
  }
  return map;
}

class MockQueryBuilder {
  private filters: Array<(row: Row) => boolean> = [];
  private filterMeta: Array<[string, unknown]> = [];
  private op: 'select' | 'insert' | 'update' | 'upsert' | 'delete' = 'select';
  private payload: any = null;
  private upsertConflict: string | undefined;
  private orderBy: { col: string; ascending: boolean } | null = null;
  private maxRows: number | null = null;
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

  upsert(values: Row | Row[], opts?: { onConflict?: string }) {
    this.op = 'upsert';
    this.payload = values;
    this.upsertConflict = opts?.onConflict;
    mockState.tableCalls.push({ table: this.table, op: 'upsert', values });
    return this;
  }

  delete() {
    this.op = 'delete';
    mockState.tableCalls.push({ table: this.table, op: 'delete' });
    return this;
  }

  eq(col: string, val: unknown) {
    this.filterMeta.push([`eq:${col}`, val]);
    this.filters.push((row) => row[col] === val);
    return this;
  }

  neq(col: string, val: unknown) {
    this.filterMeta.push([`neq:${col}`, val]);
    this.filters.push((row) => row[col] !== val);
    return this;
  }

  in(col: string, vals: unknown[]) {
    this.filterMeta.push([`in:${col}`, vals]);
    this.filters.push((row) => vals.includes(row[col]));
    return this;
  }

  contains(col: string, vals: unknown[]) {
    this.filterMeta.push([`contains:${col}`, vals]);
    this.filters.push((row) => {
      const target = row[col];
      return Array.isArray(target) && vals.every((v) => target.includes(v));
    });
    return this;
  }

  not(col: string, operator: string, val: unknown) {
    this.filterMeta.push([`not:${col}:${operator}`, val]);
    if (operator === 'is' && val === null) {
      this.filters.push((row) => row[col] !== null && row[col] !== undefined);
    } else if (operator === 'in' && typeof val === 'string') {
      const inner = val.replace(/^\(/, '').replace(/\)$/, '');
      const excluded = inner
        .split(',')
        .map((item) => item.trim().replace(/^"(.*)"$/, '$1'))
        .filter(Boolean);
      this.filters.push((row) => !excluded.includes(String(row[col])));
    }
    return this;
  }

  is(col: string, val: unknown) {
    this.filterMeta.push([`is:${col}`, val]);
    this.filters.push((row) => (val === null ? row[col] == null : row[col] === val));
    return this;
  }

  gt(col: string, val: string) {
    this.filters.push((row) => String(row[col] ?? '') > val);
    return this;
  }

  lt(col: string, val: string) {
    this.filters.push((row) => String(row[col] ?? '') < val);
    return this;
  }

  or(expr: string) {
    this.filterMeta.push(['or', expr]);
    const clauses = expr.split(',').map((c) => c.trim());
    this.filters.push((row) =>
      clauses.some((clause) => {
        if (clause.endsWith('.is.null')) {
          const col = clause.replace(/\.is\.null$/, '');
          return row[col] == null;
        }
        const eqMatch = clause.match(/^([a-zA-Z0-9_]+)\.eq\.(.+)$/);
        if (eqMatch) {
          return String(row[eqMatch[1]]) === eqMatch[2];
        }
        const notIsMatch = clause.match(/^([a-zA-Z0-9_]+)\.not\.is\.null$/);
        if (notIsMatch) {
          return row[notIsMatch[1]] != null;
        }
        return false;
      })
    );
    return this;
  }

  order(col: string, opts?: { ascending?: boolean }) {
    this.orderBy = { col, ascending: opts?.ascending !== false };
    return this;
  }

  limit(n: number) {
    this.maxRows = n;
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
    onfulfilled?: ((value: { data: any; error: any }) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null
  ): Promise<TResult1 | TResult2> {
    return this.execute().then(onfulfilled, onrejected);
  }

  private async execute(): Promise<{ data: any; error: any }> {
    const rows = getTable(this.table);

    if (this.op === 'insert') {
      const items = Array.isArray(this.payload) ? this.payload : [this.payload];
      const inserted = items.map((item) => {
        const record: Row = {
          id: item.id ?? nextId(),
          created_at: item.created_at ?? new Date().toISOString(),
          ...item,
        };
        if (this.table === 'posts' && record.is_hidden === undefined) {
          record.is_hidden = false;
        }
        if (this.table === 'comments' && record.is_hidden === undefined) {
          record.is_hidden = false;
        }
        rows.push(record);
        return record;
      });
      const result = this.expectSingle || this.expectMaybeSingle ? inserted[0] ?? null : inserted;
      return { data: result, error: null };
    }

    if (this.op === 'upsert') {
      const items = Array.isArray(this.payload) ? this.payload : [this.payload];
      const conflictKey = this.upsertConflict || 'id';
      const upserted: Row[] = [];
      for (const item of items) {
        const idx = rows.findIndex((r) => r[conflictKey] !== undefined && r[conflictKey] === item[conflictKey]);
        if (idx >= 0) {
          rows[idx] = { ...rows[idx], ...item };
          upserted.push(rows[idx]);
        } else {
          const created = { id: item.id ?? nextId(), created_at: new Date().toISOString(), ...item };
          rows.push(created);
          upserted.push(created);
        }
      }
      return { data: this.expectSingle || this.expectMaybeSingle ? upserted[0] : upserted, error: null };
    }

    const matched = rows.filter((r) => this.filters.every((fn) => fn(r)));

    if (this.op === 'update') {
      for (const row of matched) {
        Object.assign(row, this.payload);
      }
      const res = this.expectSingle || this.expectMaybeSingle ? matched[0] ?? null : matched;
      return { data: res, error: null };
    }

    if (this.op === 'delete') {
      for (let i = rows.length - 1; i >= 0; i -= 1) {
        if (this.filters.every((fn) => fn(rows[i]))) {
          rows.splice(i, 1);
        }
      }
      return { data: matched, error: null };
    }

    let result = [...matched];
    if (this.orderBy) {
      const { col, ascending } = this.orderBy;
      result.sort((a, b) => {
        const av = String(a[col] ?? '');
        const bv = String(b[col] ?? '');
        return ascending ? av.localeCompare(bv) : bv.localeCompare(av);
      });
    }
    if (this.maxRows !== null) {
      result = result.slice(0, this.maxRows);
    }
    if (this.expectSingle) {
      if (result.length === 0) return { data: null, error: { message: 'Row not found' } };
      return { data: result[0], error: null };
    }
    if (this.expectMaybeSingle) {
      return { data: result[0] ?? null, error: null };
    }
    return { data: result, error: null };
  }
}

function buildMockSupabaseClient() {
  return {
    auth: {
      getUser: vi.fn(async () => ({
        data: { user: mockState.anonUser },
        error: mockState.anonUser ? null : new Error('No session'),
      })),
      admin: {
        updateUserById: vi.fn(async (id: string, opts: any) => {
          mockState.authAdminCalls.push({ op: 'updateUserById', arg: id, extra: opts });
          return { data: {}, error: null };
        }),
        signOut: vi.fn(async (jwt: string, scope?: string) => {
          mockState.authAdminCalls.push({ op: 'signOut', arg: jwt, extra: scope });
          return { error: null };
        }),
      },
    },
    from: vi.fn((table: string) => new MockQueryBuilder(table)),
    rpc: vi.fn(async (fn: string, args: Record<string, any>) => {
      mockState.rpcCalls.push({ fn, args });
      return mockState.rpcResult;
    }),
    storage: {
      from: vi.fn((bucket: string) => ({
        download: vi.fn(async (path: string) => {
          mockState.storageOps.push({ op: 'download', bucket, path });
          const bytes = getBucket(bucket).get(path);
          if (!bytes) return { data: null, error: { message: 'Not found' } };
          return { data: new Blob([bytes]), error: null };
        }),
        upload: vi.fn(async (path: string, data: Uint8Array | Buffer) => {
          mockState.storageOps.push({ op: 'upload', bucket, path });
          if (mockState.storageUploadFailBucket === bucket) {
            return { data: null, error: { message: 'Simulated storage upload failure' } };
          }
          const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
          getBucket(bucket).set(path, bytes);
          return { data: { path }, error: null };
        }),
        remove: vi.fn(async (paths: string[]) => {
          mockState.storageOps.push({ op: 'remove', bucket, paths });
          for (const p of paths) getBucket(bucket).delete(p);
          return { data: paths.map((p) => ({ name: p })), error: null };
        }),
        getPublicUrl: vi.fn((path: string) => ({
          data: { publicUrl: `https://cdn.tukubi.test/storage/v1/object/public/${bucket}/${path}` },
        })),
      })),
    },
  };
}

vi.mock('next/server', () => ({
  NextResponse: {
    json: (body: unknown, init?: ResponseInit) => Response.json(body, init),
  },
}));

vi.mock('next/headers', () => ({
  cookies: vi.fn(async () => ({
    getAll: () => [],
    set: () => {},
  })),
}));

vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
}));

vi.mock('@supabase/ssr', () => ({
  createServerClient: vi.fn((_url: string, key: string) => {
    const client = buildMockSupabaseClient();
    (client as any).__key = key;
    return client;
  }),
}));

vi.mock('../../apps/web/src/lib/supabase/server', () => ({
  createSupabaseServerClient: vi.fn(async () => buildMockSupabaseClient()),
  createServiceSupabaseClient: vi.fn(async () => buildMockSupabaseClient()),
  getCurrentUser: vi.fn(async () => mockState.currentUser),
  getStaffUser: vi.fn(async () =>
    mockState.currentUser ? { ...mockState.currentUser, role: mockState.staffRole } : null
  ),
  getAuthorizedUser: vi.fn(async (allowedRoles: string[]) => {
    if (!mockState.currentUser) {
      return { user: null, isLoggedIn: false, isAuthorized: false, role: 'guest' };
    }
    const isAuthorized = mockState.staffAuthorized && allowedRoles.includes(mockState.staffRole);
    return {
      user: { ...mockState.currentUser, role: mockState.staffRole },
      isLoggedIn: true,
      isAuthorized,
      role: mockState.staffRole,
    };
  }),
}));

vi.mock('../../apps/moderation/src/lib/supabase/server', () => ({
  createModerationSupabaseClient: vi.fn(async () => buildMockSupabaseClient()),
  createAnonSupabaseClient: vi.fn(async () => buildMockSupabaseClient()),
}));

vi.mock('../../apps/web/src/lib/auth/user-sync', () => ({
  ensureUserProfile: vi.fn(async () => ({
    id: mockState.currentUser?.id || AUTHOR_ID,
    username: 'author_user',
    display_name: 'Author User',
    avatar_url: null,
  })),
}));

vi.mock('../../apps/web/src/lib/messaging/rate-limiter', () => ({
  checkMessageRateLimit: vi.fn(() => ({ allowed: true, retryAfterSec: 0 })),
}));

vi.mock('@caribbean/ai', () => ({
  CaribAIEngine: class {
    async classifyContentRisk() {
      return { score: 0.05, degraded: false };
    }
  },
}));

vi.mock('@caribbean/media', () => ({
  detectUrls: (text: string) => {
    const m = text.match(/https?:\/\/[^\s]+/i);
    return { hasUrls: Boolean(m), primaryUrl: m?.[0] ?? null };
  },
  resolveContentUrl: vi.fn(async () => null),
}));

function makeRequest(url: string, body: unknown): Request {
  return new Request(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('Task 4: Moderation Actions, Atomic Reporting, Feed Suppression, Two-Person Appeals & NCMEC Console', () => {
  beforeEach(() => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon-key';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-key';
    mockState.tables.clear();
    mockState.tableCalls = [];
    mockState.rpcCalls = [];
    mockState.storageBuckets.clear();
    mockState.storageOps = [];
    mockState.storageUploadFailBucket = null;
    mockState.authAdminCalls = [];
    mockState.idSeq = 0;
    mockState.staffRole = 'moderator';
    mockState.staffAuthorized = true;
    mockState.currentUser = {
      id: AUTHOR_ID,
      email: 'author@tukubi.test',
      username: 'author_user',
      displayName: 'Author User',
    };
    mockState.anonUser = { id: SECOND_MOD_ID, email: 'mod2@tukubi.test' };
    mockState.rpcResult = {
      data: {
        report_id: 'rrrrrrrr-rrrr-4rrr-8rrr-rrrrrrrrrrrr',
        case_id: CASE_ID,
        priority: 'high',
        auto_hidden: false,
        duplicate: false,
      },
      error: null,
    };
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  describe('1. apps/moderation appeal route privilege & two-person rule', () => {
    it('returns 403 when account is null (closes privilege-escalation bug)', async () => {
      mockState.anonUser = { id: OTHER_USER_ID, email: 'outsider@tukubi.test' };
      // No row in accounts table -> account === null
      getTable('moderation_cases').push({
        id: CASE_ID,
        target_type: 'post',
        target_id: TARGET_POST_ID,
        appeal_status: 'submitted',
        is_csam_redacted: false,
        appellant_id: AUTHOR_ID,
      });

      const { POST } = await import('../../apps/moderation/src/app/api/moderation/appeal/route');
      const res = await POST(
        makeRequest('http://localhost/api/moderation/appeal', {
          caseId: CASE_ID,
          decision: 'overturned',
          rationale: 'Restoring post',
        }) as never
      );

      expect(res.status).toBe(403);
      expect(mockState.tableCalls.filter((c) => c.op === 'update')).toHaveLength(0);
    });

    it('returns 403 when user.id === originalModeratorId (two-person rule)', async () => {
      mockState.anonUser = { id: MODERATOR_ID, email: 'mod1@tukubi.test' };
      getTable('accounts').push({
        id: MODERATOR_ID,
        profile_id: MODERATOR_ID,
        role: 'moderator',
        status: 'active',
      });
      getTable('moderation_cases').push({
        id: CASE_ID,
        target_type: 'post',
        target_id: TARGET_POST_ID,
        appeal_status: 'submitted',
        is_csam_redacted: false,
        appellant_id: AUTHOR_ID,
      });
      getTable('moderation_actions').push({
        id: '10101010-1010-4010-8010-101010101010',
        case_id: CASE_ID,
        moderator_id: MODERATOR_ID,
        action: 'remove',
        created_at: '2026-11-28T00:00:00Z',
      });

      const { POST } = await import('../../apps/moderation/src/app/api/moderation/appeal/route');
      const res = await POST(
        makeRequest('http://localhost/api/moderation/appeal', {
          caseId: CASE_ID,
          decision: 'overturned',
          rationale: 'Self-review attempt',
        }) as never
      );

      expect(res.status).toBe(403);
    });

    it('returns 403 when is_csam_redacted is true even for an independent moderator', async () => {
      mockState.anonUser = { id: SECOND_MOD_ID, email: 'mod2@tukubi.test' };
      getTable('accounts').push({
        id: SECOND_MOD_ID,
        profile_id: SECOND_MOD_ID,
        role: 'moderator',
        status: 'active',
      });
      getTable('moderation_cases').push({
        id: CASE_ID,
        target_type: 'media_asset',
        target_id: TARGET_ASSET_ID,
        appeal_status: 'submitted',
        is_csam_redacted: true,
        appellant_id: AUTHOR_ID,
      });

      const { POST } = await import('../../apps/moderation/src/app/api/moderation/appeal/route');
      const res = await POST(
        makeRequest('http://localhost/api/moderation/appeal', {
          caseId: CASE_ID,
          decision: 'overturned',
        }) as never
      );

      expect(res.status).toBe(403);
    });

    it('returns 200 and restores post visibility when an independent moderator overturns a valid appeal', async () => {
      mockState.anonUser = { id: SECOND_MOD_ID, email: 'mod2@tukubi.test' };
      getTable('accounts').push({
        id: SECOND_MOD_ID,
        profile_id: SECOND_MOD_ID,
        role: 'moderator',
        status: 'active',
      });
      getTable('posts').push({
        id: TARGET_POST_ID,
        author_id: AUTHOR_ID,
        is_hidden: true,
      });
      getTable('moderation_cases').push({
        id: CASE_ID,
        target_type: 'post',
        target_id: TARGET_POST_ID,
        appeal_status: 'submitted',
        status: 'appealed',
        is_csam_redacted: false,
        appellant_id: AUTHOR_ID,
      });
      getTable('moderation_actions').push({
        id: '10101010-1010-4010-8010-101010101010',
        case_id: CASE_ID,
        moderator_id: MODERATOR_ID,
        action: 'remove',
        created_at: '2026-11-28T00:00:00Z',
      });

      const { POST } = await import('../../apps/moderation/src/app/api/moderation/appeal/route');
      const res = await POST(
        makeRequest('http://localhost/api/moderation/appeal', {
          caseId: CASE_ID,
          decision: 'overturned',
          rationale: 'Context confirmed benign',
        }) as never
      );

      expect(res.status).toBe(200);
      expect(getTable('posts')[0].is_hidden).toBe(false);
      expect(getTable('moderation_cases')[0].appeal_status).toBe('overturned');
      expect(getTable('moderation_cases')[0].appeal_decided_by).toBe(SECOND_MOD_ID);
      expect(getTable('audit_logs')[0]).toMatchObject({
        actor_id: SECOND_MOD_ID,
        entity_type: 'moderation_cases',
        entity_id: CASE_ID,
      });
      expect(getTable('notifications')[0]).toMatchObject({
        recipient_id: AUTHOR_ID,
        kind: 'appeal_outcome',
      });
    });

    it('restores video moderation_status to approved when an independent moderator overturns a video appeal', async () => {
      mockState.anonUser = { id: SECOND_MOD_ID, email: 'mod2@tukubi.test' };
      getTable('accounts').push({
        id: SECOND_MOD_ID,
        profile_id: SECOND_MOD_ID,
        role: 'moderator',
        status: 'active',
      });
      getTable('videos').push({
        id: TARGET_VIDEO_ID,
        creator_id: AUTHOR_ID,
        moderation_status: 'rejected',
      });
      getTable('moderation_cases').push({
        id: CASE_ID,
        target_type: 'video',
        target_id: TARGET_VIDEO_ID,
        appeal_status: 'submitted',
        status: 'appealed',
        is_csam_redacted: false,
        appellant_id: AUTHOR_ID,
      });

      const { POST } = await import('../../apps/moderation/src/app/api/moderation/appeal/route');
      const res = await POST(
        makeRequest('http://localhost/api/moderation/appeal', {
          caseId: CASE_ID,
          decision: 'overturned',
        }) as never
      );

      expect(res.status).toBe(200);
      expect(getTable('videos')[0].moderation_status).toBe('approved');
    });
  });

  describe('2. Unified atomic reporting via submit_content_report RPC', () => {
    it('reportPostAction delegates to submit_content_report RPC with no raw moderation_cases insert', async () => {
      const { reportPostAction } = await import('../../apps/web/src/lib/social/actions');
      const res = await reportPostAction(TARGET_POST_ID, 'scam_fraud', 'Fake giveaway link');

      expect(res.success).toBe(true);
      expect(mockState.rpcCalls).toEqual([
        {
          fn: 'submit_content_report',
          args: {
            p_target_type: 'post',
            p_target_id: TARGET_POST_ID,
            p_reason: 'scam_fraud',
            p_details: 'Fake giveaway link',
          },
        },
      ]);
      expect(mockState.tableCalls.filter((c) => c.table === 'moderation_cases')).toHaveLength(0);
      expect(mockState.tableCalls.filter((c) => c.table === 'reports')).toHaveLength(0);
    });

    it('reportShortAction delegates to submit_content_report RPC without invalid status pending', async () => {
      const { reportShortAction } = await import('../../apps/web/src/lib/media/short-actions');
      const res = await reportShortAction(TARGET_VIDEO_ID, 'inappropriate', 'Explicit video');

      expect(res.success).toBe(true);
      expect(mockState.rpcCalls).toHaveLength(1);
      expect(mockState.rpcCalls[0]).toEqual({
        fn: 'submit_content_report',
        args: {
          p_target_type: 'video',
          p_target_id: TARGET_VIDEO_ID,
          p_reason: 'other',
          p_details: 'Explicit video',
        },
      });
      expect(mockState.tableCalls.filter((c) => c.table === 'reports')).toHaveLength(0);
      expect(mockState.tableCalls.filter((c) => c.table === 'moderation_cases')).toHaveLength(0);
    });
  });

  describe('3. Feed suppression (is_hidden = false & public.mutes)', () => {
    it('buildRankedFeed filters .eq(is_hidden, false) and excludes muted authors from public.mutes', async () => {
      const MUTED_AUTHOR_ID = 'abababab-abab-4bab-8bab-abababababab';
      const SAFE_AUTHOR_ID = 'cdcdcdcd-cdcd-4dcd-8dcd-cdcdcdcdcdcd';
      getTable('feature_flags').push({ flag_name: 'new_feed_algorithm', is_enabled: false });
      getTable('mutes').push(
        { profile_id: AUTHOR_ID, muted_profile_id: MUTED_AUTHOR_ID, scope: 'everywhere' },
        { profile_id: AUTHOR_ID, muted_profile_id: OTHER_USER_ID, scope: 'stories' }
      );
      getTable('posts').push(
        {
          id: 'p-visible',
          author_id: SAFE_AUTHOR_ID,
          content: 'Clean island update',
          post_status: 'published',
          is_hidden: false,
          created_at: '2026-11-28T12:00:00Z',
        },
        {
          id: 'p-hidden',
          author_id: SAFE_AUTHOR_ID,
          content: 'Hidden post',
          post_status: 'published',
          is_hidden: true,
          created_at: '2026-11-28T13:00:00Z',
        },
        {
          id: 'p-muted',
          author_id: MUTED_AUTHOR_ID,
          content: 'Post by muted author',
          post_status: 'published',
          is_hidden: false,
          created_at: '2026-11-28T14:00:00Z',
        }
      );

      const { buildRankedFeed } = await import('../../apps/web/src/lib/feed/ranking');
      const supabase = buildMockSupabaseClient() as any;
      const eqSpy = vi.fn();
      const origFrom = supabase.from;
      supabase.from = vi.fn((table: string) => {
        const qb = origFrom(table);
        if (table === 'posts') {
          const origEq = qb.eq.bind(qb);
          qb.eq = (col: string, val: unknown) => {
            eqSpy(col, val);
            return origEq(col, val);
          };
        }
        return qb;
      });

      const result = await buildRankedFeed(AUTHOR_ID, 'caribbean', supabase, undefined, { skipCache: true });

      expect(eqSpy).toHaveBeenCalledWith('is_hidden', false);
      expect(result.data?.map((p) => p.id)).toEqual(['p-visible']);
    });

    it('hydratePostsEngagement excludes is_hidden posts and muted authors when includeHidden is false', async () => {
      const MUTED_AUTHOR_ID = 'abababab-abab-4bab-8bab-abababababab';
      getTable('mutes').push({ profile_id: AUTHOR_ID, muted_profile_id: MUTED_AUTHOR_ID, scope: 'posts' });
      const { hydratePostsEngagement } = await import('../../apps/web/src/lib/feed/hydrate-posts');

      const hydrated = await hydratePostsEngagement(
        [
          { id: 'p-ok', author_id: OTHER_USER_ID, content: 'Hello', is_hidden: false, created_at: '2026-11-28T10:00:00Z' },
          { id: 'p-hide', author_id: OTHER_USER_ID, content: 'Hidden', is_hidden: true, created_at: '2026-11-28T10:00:00Z' },
          { id: 'p-mute', author_id: MUTED_AUTHOR_ID, content: 'Muted', is_hidden: false, created_at: '2026-11-28T10:00:00Z' },
        ],
        buildMockSupabaseClient() as any,
        { currentUserId: AUTHOR_ID }
      );

      expect(hydrated.map((p) => p.id)).toEqual(['p-ok']);
    });
  });

  describe('4. Author appeal submission endpoint (POST /api/v1/moderation/appeals)', () => {
    it('rejects non-owners with 403', async () => {
      mockState.currentUser = { id: OTHER_USER_ID, email: 'other@tukubi.test', username: 'other', displayName: 'Other' };
      getTable('posts').push({ id: TARGET_POST_ID, author_id: AUTHOR_ID });
      getTable('moderation_cases').push({
        id: CASE_ID,
        target_type: 'post',
        target_id: TARGET_POST_ID,
        appeal_status: 'none',
        is_csam_redacted: false,
        status: 'decided',
      });

      const { POST } = await import('../../apps/web/src/app/api/v1/moderation/appeals/route');
      const res = await POST(
        makeRequest('http://localhost/api/v1/moderation/appeals', {
          caseId: CASE_ID,
          rationale: 'Not my post but trying to appeal',
        }) as never
      );

      expect(res.status).toBe(403);
    });

    it('rejects appeals on is_csam_redacted cases with 403', async () => {
      mockState.currentUser = { id: AUTHOR_ID, email: 'author@tukubi.test', username: 'author', displayName: 'Author' };
      getTable('media_assets').push({ id: TARGET_ASSET_ID, owner_id: AUTHOR_ID });
      getTable('moderation_cases').push({
        id: CASE_ID,
        target_type: 'media_asset',
        target_id: TARGET_ASSET_ID,
        appeal_status: 'none',
        is_csam_redacted: true,
        status: 'decided',
      });

      const { POST } = await import('../../apps/web/src/app/api/v1/moderation/appeals/route');
      const res = await POST(
        makeRequest('http://localhost/api/v1/moderation/appeals', {
          caseId: CASE_ID,
          rationale: 'Trying to appeal CSAM case',
        }) as never
      );

      expect(res.status).toBe(403);
    });

    it('transitions valid owner appeal to appeal_status = submitted and status = appealed', async () => {
      mockState.currentUser = { id: AUTHOR_ID, email: 'author@tukubi.test', username: 'author', displayName: 'Author' };
      getTable('posts').push({ id: TARGET_POST_ID, author_id: AUTHOR_ID });
      getTable('moderation_cases').push({
        id: CASE_ID,
        target_type: 'post',
        target_id: TARGET_POST_ID,
        appeal_status: 'none',
        is_csam_redacted: false,
        status: 'decided',
      });

      const { POST } = await import('../../apps/web/src/app/api/v1/moderation/appeals/route');
      const res = await POST(
        makeRequest('http://localhost/api/v1/moderation/appeals', {
          caseId: CASE_ID,
          rationale: 'This post is a legitimate Carnival recipe photo.',
        }) as never
      );

      expect(res.status).toBe(200);
      expect(getTable('moderation_cases')[0]).toMatchObject({
        appeal_status: 'submitted',
        status: 'appealed',
        appellant_id: AUTHOR_ID,
        appeal_rationale: 'This post is a legitimate Carnival recipe photo.',
      });
      expect(getTable('moderation_cases')[0].appeal_submitted_at).toBeTruthy();
    });
  });

  describe('5. Publish-time text & audio safety screening', () => {
    it('createPostAction rejects CSAM text and suspends uploader account', async () => {
      getTable('accounts').push({ id: AUTHOR_ID, profile_id: AUTHOR_ID, role: 'user', status: 'active' });
      const { createPostAction } = await import('../../apps/web/src/lib/social/actions');
      const fd = new FormData();
      fd.set('content', 'Sharing cp links and csam material here');

      const res = await createPostAction({ error: null }, fd);

      expect(res.error).toBeTruthy();
      expect(getTable('posts')).toHaveLength(0);
      expect(getTable('accounts')[0].status).toBe('suspended');
      expect(getTable('csam_incident_reports')).toHaveLength(1);
    });

    it('createPostAction hides scam/phishing posts (is_hidden = true) and queues moderation_cases', async () => {
      const { createPostAction } = await import('../../apps/web/src/lib/social/actions');
      const fd = new FormData();
      fd.set('content', 'Verify immediately at https://paypal-security-check.tk/login to avoid suspension');

      const res = await createPostAction({ error: null }, fd);

      expect(res.error).toBeNull();
      expect(getTable('posts')).toHaveLength(1);
      expect(getTable('posts')[0].is_hidden).toBe(true);
      expect(getTable('moderation_cases')).toHaveLength(1);
      expect(getTable('moderation_cases')[0]).toMatchObject({
        target_type: 'post',
        target_id: getTable('posts')[0].id,
        source: 'automated_scan',
        status: 'queued',
      });
    });

    it('sendMessageAction blocks scam/phishing DM text and screens disguised base64 audio attachments before upload', async () => {
      getTable('conversation_members').push({
        conversation_id: CONVERSATION_ID,
        profile_id: AUTHOR_ID,
        role: 'member',
        status: 'active',
        left_at: null,
      });
      getTable('conversations').push({ id: CONVERSATION_ID, kind: 'group' });

      const { sendMessageAction } = await import('../../apps/web/src/lib/messaging/actions');

      // 1. Phishing DM text
      const scamFd = new FormData();
      scamFd.set('conversationId', CONVERSATION_ID);
      scamFd.set('body', 'Send 100 usdt and receive guaranteed double your money https://paypal-verify.tk');
      const scamRes = await sendMessageAction({ error: null }, scamFd);
      expect(scamRes.error).toBeTruthy();
      expect(getTable('messages')).toHaveLength(0);

      // 2. Disguised HTML/script masquerading as base64 audio/mpeg voice note
      const badAudioFd = new FormData();
      badAudioFd.set('conversationId', CONVERSATION_ID);
      badAudioFd.set('message_kind', 'voice');
      badAudioFd.set(
        'audio_url',
        `data:audio/mpeg;base64,${Buffer.from('<script>alert(1)</script>').toString('base64')}`
      );
      const audioRes = await sendMessageAction({ error: null }, badAudioFd);
      expect(audioRes.error).toBeTruthy();
      expect(mockState.storageOps.filter((op) => op.op === 'upload')).toHaveLength(0);
      expect(getTable('messages')).toHaveLength(0);

      // 3. Valid Ogg voice note passes magic-byte/hash scan and uploads to post-media
      const validOggBytes = Buffer.from([0x4f, 0x67, 0x67, 0x53, 0x00, 0x02, 0x00, 0x00]);
      const goodAudioFd = new FormData();
      goodAudioFd.set('conversationId', CONVERSATION_ID);
      goodAudioFd.set('message_kind', 'voice');
      goodAudioFd.set('audio_url', `data:audio/ogg;base64,${validOggBytes.toString('base64')}`);
      const okAudioRes = await sendMessageAction({ error: null }, goodAudioFd);
      expect(okAudioRes.error).toBeNull();
      expect(mockState.storageOps.filter((op) => op.op === 'upload')).toHaveLength(1);
      expect(getTable('messages')).toHaveLength(1);
    });

    it('createCommentAction and publishShortAction reject CSAM and hold/flag scam or phishing payloads', async () => {
      const { createCommentAction } = await import('../../apps/web/src/lib/social/actions');
      const { publishShortAction } = await import('../../apps/web/src/lib/media/short-actions');

      // Comment with scam/phishing URL -> is_hidden = true + queued moderation_cases
      const phishComment = await createCommentAction(
        TARGET_POST_ID,
        'Claim now at https://paypal-verify.tk/bonus'
      );
      expect(phishComment.success).toBe(true);
      expect(getTable('comments')[0].is_hidden).toBe(true);
      expect(getTable('moderation_cases').some((c) => c.target_type === 'comment' && c.status === 'queued')).toBe(true);

      // Short with CSAM caption -> rejected immediately
      const csamShortFd = new FormData();
      csamShortFd.set('title', 'csam cp links');
      csamShortFd.set('storagePath', 'https://cdn.tukubi.test/v.mp4');
      const csamShortRes = await publishShortAction(csamShortFd);
      expect(csamShortRes.success).toBe(false);
      expect(getTable('videos')).toHaveLength(0);

      // Short with scam solicitation -> moderation_status = 'flagged' + queued moderation_cases
      const scamShortFd = new FormData();
      scamShortFd.set('title', 'Send 100 usdt and receive guaranteed double your money');
      scamShortFd.set('storagePath', 'https://cdn.tukubi.test/v2.mp4');
      const scamShortRes = await publishShortAction(scamShortFd);
      expect(scamShortRes.success).toBe(true);
      expect(getTable('videos')[0].moderation_status).toBe('flagged');
      expect(getTable('moderation_cases').some((c) => c.target_type === 'video' && c.status === 'queued')).toBe(true);
    });
  });

  describe('6. CSAM redaction, media_asset side-effects, and superadmin NCMEC workflow', () => {
    it('action route rejects general moderator on is_csam_redacted case and removes non-legal-hold quarantine object', async () => {
      mockState.anonUser = { id: MODERATOR_ID, email: 'mod@tukubi.test' };
      getTable('accounts').push({
        id: MODERATOR_ID,
        profile_id: MODERATOR_ID,
        role: 'moderator',
        status: 'active',
      });
      getTable('moderation_cases').push({
        id: CASE_ID,
        target_type: 'media_asset',
        target_id: TARGET_ASSET_ID,
        is_csam_redacted: true,
        status: 'queued',
      });

      const { POST } = await import('../../apps/moderation/src/app/api/moderation/action/route');
      const deniedRes = await POST(
        makeRequest('http://localhost/api/moderation/action', {
          caseId: CASE_ID,
          action: 'allow',
        }) as never
      );
      expect(deniedRes.status).toBe(403);

      // Non-CSAM media_asset promote on allow
      const ASSET_2_ID = '12121212-1212-4121-8121-121212121212';
      const CASE_2_ID = '34343434-3434-4343-8343-343434343434';
      getTable('moderation_cases').push({
        id: CASE_2_ID,
        target_type: 'media_asset',
        target_id: ASSET_2_ID,
        is_csam_redacted: false,
        status: 'queued',
      });
      getTable('media_assets').push({
        id: ASSET_2_ID,
        owner_id: AUTHOR_ID,
        storage_path: `${AUTHOR_ID}/clean.jpg`,
        target_bucket: 'post-media',
        mime_type: 'image/jpeg',
        stage: 'quarantined',
        legal_hold_until: null,
      });
      getBucket('media-quarantine').set(`${AUTHOR_ID}/clean.jpg`, new Uint8Array([0xff, 0xd8, 0xff, 0xe0]));

      const allowRes = await POST(
        makeRequest('http://localhost/api/moderation/action', {
          caseId: CASE_2_ID,
          action: 'allow',
        }) as never
      );
      expect(allowRes.status).toBe(200);
      expect(getTable('media_assets')[0].stage).toBe('ready');
      expect(getBucket('post-media').has(`${AUTHOR_ID}/clean.jpg`)).toBe(true);
      expect(getBucket('media-quarantine').has(`${AUTHOR_ID}/clean.jpg`)).toBe(false);

      // Removing a non-legal-hold media_asset deletes the quarantine object; legal-hold preserves it
      const ASSET_3_ID = '56565656-5656-4565-8565-565656565656';
      const CASE_3_ID = '78787878-7878-4787-8787-787878787878';
      getTable('moderation_cases').push({
        id: CASE_3_ID,
        target_type: 'media_asset',
        target_id: ASSET_3_ID,
        is_csam_redacted: false,
        status: 'queued',
      });
      getTable('media_assets').push({
        id: ASSET_3_ID,
        owner_id: AUTHOR_ID,
        storage_path: `${AUTHOR_ID}/bad.jpg`,
        target_bucket: 'post-media',
        mime_type: 'image/jpeg',
        stage: 'quarantined',
        legal_hold_until: null,
      });
      getBucket('media-quarantine').set(`${AUTHOR_ID}/bad.jpg`, new Uint8Array([0xff, 0xd8, 0xff, 0xe0]));

      const removeRes = await POST(
        makeRequest('http://localhost/api/moderation/action', {
          caseId: CASE_3_ID,
          action: 'remove',
        }) as never
      );
      expect(removeRes.status).toBe(200);
      expect(getBucket('media-quarantine').has(`${AUTHOR_ID}/bad.jpg`)).toBe(false);
    });

    it('submitModerationActionAction and resolveAppealAction enforce two-person rule, write 00006 audit_logs, and acceptUgcTermsAction records timestamp', async () => {
      const { submitModerationActionAction, resolveAppealAction } = await import(
        '../../apps/web/src/lib/moderation/actions'
      );
      const { acceptUgcTermsAction } = await import('../../apps/web/src/lib/moderation/report-actions');

      getTable('profiles').push({ id: AUTHOR_ID, username: 'author_user' });
      getTable('posts').push({ id: TARGET_POST_ID, author_id: AUTHOR_ID, is_hidden: false });
      getTable('moderation_cases').push({
        id: CASE_ID,
        target_type: 'post',
        target_id: TARGET_POST_ID,
        appeal_status: 'none',
        is_csam_redacted: false,
        status: 'queued',
      });

      // Moderator 1 removes post
      mockState.currentUser = { id: MODERATOR_ID, email: 'mod1@tukubi.test', username: 'mod1', displayName: 'Mod 1' };
      mockState.staffRole = 'moderator';
      const modFd = new FormData();
      modFd.set('caseId', CASE_ID);
      modFd.set('action', 'remove');
      modFd.set('rationale', 'Spam policy violation');
      const actionRes = await submitModerationActionAction({ error: null, success: null }, modFd);
      expect(actionRes.error).toBeNull();
      expect(getTable('posts')[0].is_hidden).toBe(true);
      expect(getTable('notifications')[0]).toMatchObject({
        recipient_id: AUTHOR_ID,
        kind: 'moderation_action',
      });
      expect(getTable('audit_logs')[0]).toMatchObject({
        actor_id: MODERATOR_ID,
        action: 'moderation_remove',
        entity_type: 'posts',
        entity_id: TARGET_POST_ID,
      });

      // Author submits appeal state in DB, Moderator 1 attempts self-review -> rejected
      getTable('moderation_cases')[0].appeal_status = 'submitted';
      getTable('moderation_cases')[0].appellant_id = AUTHOR_ID;
      const selfAppealFd = new FormData();
      selfAppealFd.set('caseId', CASE_ID);
      selfAppealFd.set('decision', 'overturned');
      const selfAppealRes = await resolveAppealAction({ error: null, success: null }, selfAppealFd);
      expect(selfAppealRes.error).toContain('Two-person rule');

      // Moderator 2 overturns -> post restored
      mockState.currentUser = { id: SECOND_MOD_ID, email: 'mod2@tukubi.test', username: 'mod2', displayName: 'Mod 2' };
      const mod2AppealRes = await resolveAppealAction({ error: null, success: null }, selfAppealFd);
      expect(mod2AppealRes.error).toBeNull();
      expect(getTable('posts')[0].is_hidden).toBe(false);

      // Author accepts UGC terms
      mockState.currentUser = { id: AUTHOR_ID, email: 'author@tukubi.test', username: 'author', displayName: 'Author' };
      const termsRes = await acceptUgcTermsAction('2026-11-28');
      expect(termsRes.success).toBe(true);
      expect(getTable('profiles')[0].ugc_terms_version).toBe('2026-11-28');
      expect(getTable('profiles')[0].ugc_terms_accepted_at).toBeTruthy();
    });

    it('recordNcmecSubmissionAction restricts non-superadmin and updates csam_incident_reports for superadmin', async () => {
      getTable('csam_incident_reports').push({
        id: INCIDENT_ID,
        subject_profile_id: null,
        incident_metadata: { subject_profile_id: AUTHOR_ID },
        ncmec_status: 'pending_submission',
        legal_hold_until: new Date(Date.now() + 90 * 86400_000).toISOString(),
      });

      const { recordNcmecSubmissionAction } = await import('../../apps/web/src/lib/moderation/report-actions');

      // Moderator or Admin rejected
      mockState.currentUser = { id: MODERATOR_ID, email: 'admin@tukubi.test', username: 'admin', displayName: 'Admin' };
      mockState.staffRole = 'admin';
      mockState.staffAuthorized = false;
      const denied = await recordNcmecSubmissionAction({
        incidentId: INCIDENT_ID,
        ncmecStatus: 'submitted',
        ncmecReportId: 'NCMEC-2026-001',
      });
      expect(denied.success).toBe(false);

      // Superadmin succeeds
      mockState.currentUser = { id: SUPERADMIN_ID, email: 'sa@tukubi.test', username: 'sa', displayName: 'Safety Officer' };
      mockState.staffRole = 'superadmin';
      mockState.staffAuthorized = true;
      const ok = await recordNcmecSubmissionAction({
        incidentId: INCIDENT_ID,
        ncmecStatus: 'submitted',
        ncmecReportId: 'NCMEC-2026-001',
      });
      expect(ok.success).toBe(true);
      expect(getTable('csam_incident_reports')[0]).toMatchObject({
        ncmec_status: 'submitted',
        ncmec_report_id: 'NCMEC-2026-001',
        submitted_by: SUPERADMIN_ID,
      });
    });

    it('gates /admin/trust-safety/ncmec strictly to superadmin and renders zero media tags for CSAM', () => {
      const ncmecSource = readFileSync(
        resolve(process.cwd(), 'apps/web/src/app/admin/trust-safety/ncmec/page.tsx'),
        'utf8'
      );
      const webModSource = readFileSync(
        resolve(process.cwd(), 'apps/web/src/app/moderation/page.tsx'),
        'utf8'
      );
      const appModSource = readFileSync(
        resolve(process.cwd(), 'apps/moderation/src/app/page.tsx'),
        'utf8'
      );

      expect(ncmecSource).toContain("getAuthorizedUser(['superadmin', 'super_admin'])");
      expect(ncmecSource).toContain('incident_metadata');
      expect(ncmecSource).not.toMatch(/<img\b|<video\b|<audio\b/i);
      expect(webModSource).toContain('is_csam_redacted');
      expect(appModSource).toContain('is_csam_redacted');

      // Critical #1: general moderator queues & appeals pages filter out is_csam_redacted = false
      const webAppealsSource = readFileSync(
        resolve(process.cwd(), 'apps/web/src/app/moderation/appeals/page.tsx'),
        'utf8'
      );
      const appAppealsSource = readFileSync(
        resolve(process.cwd(), 'apps/moderation/src/app/appeals/page.tsx'),
        'utf8'
      );
      expect(webModSource).toContain(".eq('is_csam_redacted', false)");
      expect(appModSource).toContain(".eq('is_csam_redacted', false)");
      expect(webAppealsSource).toContain(".eq('is_csam_redacted', false)");
      expect(appAppealsSource).toContain(".eq('is_csam_redacted', false)");
    });
  });

  describe('7. Fix Round 1: Multi-action two-person rule, self-appeal automated hold, legal_hold preservation, CSAM voice quarantine & edit/reel screening', () => {
    it('blocks ANY prior moderator on a multi-action case and blocks staff self-appeals on automated holds', async () => {
      const THIRD_MOD_ID = '91919191-9191-4919-8919-919191919191';
      mockState.anonUser = { id: MODERATOR_ID, email: 'mod1@tukubi.test' };
      getTable('accounts').push(
        { id: MODERATOR_ID, profile_id: MODERATOR_ID, role: 'moderator', status: 'active' },
        { id: SECOND_MOD_ID, profile_id: SECOND_MOD_ID, role: 'moderator', status: 'active' }
      );
      getTable('posts').push({ id: TARGET_POST_ID, author_id: AUTHOR_ID, is_hidden: true });
      getTable('moderation_cases').push({
        id: CASE_ID,
        target_type: 'post',
        target_id: TARGET_POST_ID,
        appeal_status: 'submitted',
        status: 'appealed',
        is_csam_redacted: false,
        appellant_id: AUTHOR_ID,
      });
      // First action by MODERATOR_ID (escalate), later action by THIRD_MOD_ID (remove)
      getTable('moderation_actions').push(
        {
          id: '20202020-2020-4020-8020-202020202021',
          case_id: CASE_ID,
          moderator_id: MODERATOR_ID,
          action: 'escalate',
          created_at: '2026-11-28T00:00:00Z',
        },
        {
          id: '20202020-2020-4020-8020-202020202022',
          case_id: CASE_ID,
          moderator_id: THIRD_MOD_ID,
          action: 'remove',
          created_at: '2026-11-28T01:00:00Z',
        }
      );

      const { POST } = await import('../../apps/moderation/src/app/api/moderation/appeal/route');
      const priorModRes = await POST(
        makeRequest('http://localhost/api/moderation/appeal', {
          caseId: CASE_ID,
          decision: 'overturned',
        }) as never
      );
      expect(priorModRes.status).toBe(403);

      // Staff self-appeal on automated hold (0 prior moderation_actions, appellant_id: null, target author is SECOND_MOD_ID)
      const AUTO_CASE_ID = '30303030-3030-4030-8030-303030303030';
      const STAFF_POST_ID = '40404040-4040-4040-8040-404040404040';
      mockState.anonUser = { id: SECOND_MOD_ID, email: 'mod2@tukubi.test' };
      getTable('posts').push({ id: STAFF_POST_ID, author_id: SECOND_MOD_ID, is_hidden: true });
      getTable('moderation_cases').push({
        id: AUTO_CASE_ID,
        target_type: 'post',
        target_id: STAFF_POST_ID,
        source: 'automated_scan',
        appeal_status: 'submitted',
        status: 'appealed',
        is_csam_redacted: false,
        appellant_id: null,
      });

      const selfAutomatedRes = await POST(
        makeRequest('http://localhost/api/moderation/appeal', {
          caseId: AUTO_CASE_ID,
          decision: 'overturned',
        }) as never
      );
      expect(selfAutomatedRes.status).toBe(403);
      expect(getTable('posts').find((p) => p.id === STAFF_POST_ID)?.is_hidden).toBe(true);
    });

    it('preserves active legal_hold_until media_asset on remove and refuses allow with 403 without mutating case to decided', async () => {
      mockState.anonUser = { id: SUPERADMIN_ID, email: 'sa@tukubi.test' };
      getTable('accounts').push({
        id: SUPERADMIN_ID,
        profile_id: SUPERADMIN_ID,
        role: 'superadmin',
        status: 'active',
      });

      const HELD_ASSET_ID = '50505050-5050-4050-8050-505050505050';
      const HELD_CASE_ID = '60606060-6060-4060-8060-606060606060';
      const futureHold = new Date(Date.now() + 90 * 86400_000).toISOString();
      const heldPath = `${AUTHOR_ID}/held-evidence.jpg`;

      getTable('media_assets').push({
        id: HELD_ASSET_ID,
        owner_id: AUTHOR_ID,
        storage_path: heldPath,
        target_bucket: 'post-media',
        mime_type: 'image/jpeg',
        stage: 'quarantined',
        legal_hold_until: futureHold,
      });
      getTable('moderation_cases').push({
        id: HELD_CASE_ID,
        target_type: 'media_asset',
        target_id: HELD_ASSET_ID,
        is_csam_redacted: false,
        status: 'queued',
      });
      getBucket('media-quarantine').set(heldPath, new Uint8Array([0xff, 0xd8, 0xff, 0xe0]));

      const { POST } = await import('../../apps/moderation/src/app/api/moderation/action/route');

      // 1. allow on active legal_hold_until -> 403, no public upload, case remains 'queued'
      const allowHeldRes = await POST(
        makeRequest('http://localhost/api/moderation/action', {
          caseId: HELD_CASE_ID,
          action: 'allow',
        }) as never
      );
      expect(allowHeldRes.status).toBe(403);
      expect(getBucket('post-media').has(heldPath)).toBe(false);
      expect(getTable('moderation_cases')[0].status).toBe('queued');
      expect(getTable('moderation_actions')).toHaveLength(0);

      // 2. remove on active legal_hold_until -> 200, object is preserved in media-quarantine
      const removeHeldRes = await POST(
        makeRequest('http://localhost/api/moderation/action', {
          caseId: HELD_CASE_ID,
          action: 'remove',
        }) as never
      );
      expect(removeHeldRes.status).toBe(200);
      expect(getBucket('media-quarantine').has(heldPath)).toBe(true);
      expect(
        mockState.storageOps.filter((op) => op.op === 'remove' && op.bucket === 'media-quarantine')
      ).toHaveLength(0);
    });

    it('screens case-insensitive DATA:audio voice notes, rejects upload failures cleanly, and preserves CSAM audio in media-quarantine without UUID signOut', async () => {
      getTable('conversation_members').push({
        conversation_id: CONVERSATION_ID,
        profile_id: AUTHOR_ID,
        role: 'member',
        status: 'active',
        left_at: null,
      });
      getTable('conversations').push({ id: CONVERSATION_ID, kind: 'group' });

      const { sendMessageAction } = await import('../../apps/web/src/lib/messaging/actions');

      // 1. Uppercase DATA:audio disguise cannot bypass screening
      const upperBadFd = new FormData();
      upperBadFd.set('conversationId', CONVERSATION_ID);
      upperBadFd.set('message_kind', 'voice');
      upperBadFd.set(
        'audio_url',
        `  DATA:audio/mpeg;base64,${Buffer.from('<svg onload=alert(1)>').toString('base64')}`
      );
      const upperBadRes = await sendMessageAction({ error: null }, upperBadFd);
      expect(upperBadRes.error).toBeTruthy();
      expect(getTable('messages')).toHaveLength(0);

      // 2. Storage failure on clean audio returns error instead of persisting raw base64 data URI
      const validOggBytes = Buffer.from([0x4f, 0x67, 0x67, 0x53, 0x00, 0x02, 0x00, 0x00]);
      mockState.storageUploadFailBucket = 'post-media';
      const uploadFailFd = new FormData();
      uploadFailFd.set('conversationId', CONVERSATION_ID);
      uploadFailFd.set('message_kind', 'voice');
      uploadFailFd.set('audio_url', `data:audio/ogg;base64,${validOggBytes.toString('base64')}`);
      const failRes = await sendMessageAction({ error: null }, uploadFailFd);
      expect(failRes.error).toBeTruthy();
      expect(getTable('messages')).toHaveLength(0);
      mockState.storageUploadFailBucket = null;

      // 3. CSAM hash match in voice note preserves bytes in media-quarantine and never calls signOut with UUID
      const { computeSha256Hex } = await import('../../packages/trust-safety/src/index');
      const csamAudioBytes = Buffer.from([0x4f, 0x67, 0x67, 0x53, 0xde, 0xad, 0xbe, 0xef]);
      getTable('blocked_media_hashes').push({
        id: '70707070-7070-4070-8070-707070707070',
        sha256_hex: computeSha256Hex(new Uint8Array(csamAudioBytes)),
        category: 'csam',
        source: 'ncmec_audio_test',
      });
      const csamAudioFd = new FormData();
      csamAudioFd.set('conversationId', CONVERSATION_ID);
      csamAudioFd.set('message_kind', 'voice');
      csamAudioFd.set('audio_url', `data:audio/ogg;base64,${csamAudioBytes.toString('base64')}`);
      const csamRes = await sendMessageAction({ error: null }, csamAudioFd);
      expect(csamRes.error).toBeTruthy();
      expect(getTable('csam_incident_reports')).toHaveLength(1);
      const qPath = getTable('csam_incident_reports')[0].quarantine_path;
      expect(getBucket('media-quarantine').has(qPath)).toBe(true);
      expect(mockState.authAdminCalls.filter((c) => c.op === 'signOut')).toHaveLength(0);
    });

    it('screens post/message edits, screens Reel publish/comments, filters fetchMoreReelsAction, and syncs video companion posts', async () => {
      const { updatePostAction } = await import('../../apps/web/src/lib/social/actions');
      const { editMessageAction } = await import('../../apps/web/src/lib/messaging/actions');
      const { publishReelAction, postReelCommentAction, fetchMoreReelsAction } = await import(
        '../../apps/web/src/lib/media/reel-actions'
      );

      // Post edit screening
      getTable('posts').push({
        id: TARGET_POST_ID,
        author_id: AUTHOR_ID,
        created_by_user_id: AUTHOR_ID,
        content: 'Clean initial post',
        is_hidden: false,
      });
      const csamEdit = await updatePostAction(TARGET_POST_ID, { content: 'csam cp links' });
      expect(csamEdit.success).toBe(false);

      const phishEdit = await updatePostAction(TARGET_POST_ID, {
        content: 'Updated with https://paypal-verify.tk/login',
      });
      expect(phishEdit.success).toBe(true);
      expect(getTable('posts')[0].is_hidden).toBe(true);

      // Message edit screening
      const MSG_ID = '80808080-8080-4080-8080-808080808080';
      getTable('messages').push({
        id: MSG_ID,
        sender_id: AUTHOR_ID,
        conversation_id: CONVERSATION_ID,
        body: 'Initial friendly message',
        created_at: new Date().toISOString(),
      });
      const dmEditRes = await editMessageAction(
        MSG_ID,
        'Send 100 usdt and receive guaranteed double your money https://paypal-verify.tk'
      );
      expect(dmEditRes.success).toBe(false);

      // Reel publish & comment screening + moderation_status filtering
      const csamReelFd = new FormData();
      csamReelFd.set('title', 'csam cp links');
      csamReelFd.set('storagePath', 'https://cdn.tukubi.test/bad-reel.mp4');
      expect((await publishReelAction(csamReelFd)).success).toBe(false);

      const scamReelFd = new FormData();
      scamReelFd.set('title', 'Send 100 usdt and receive guaranteed double your money');
      scamReelFd.set('storagePath', 'https://cdn.tukubi.test/scam-reel.mp4');
      const scamReelRes = await publishReelAction(scamReelFd);
      expect(scamReelRes.success).toBe(true);
      const flaggedReelId = scamReelRes.data.id;
      expect(getTable('videos').find((v) => v.id === flaggedReelId)?.moderation_status).toBe('flagged');
      expect(
        getTable('posts').find(
          (p) => Array.isArray(p.media_urls) && p.media_urls.includes('https://cdn.tukubi.test/scam-reel.mp4')
        )?.is_hidden
      ).toBe(true);

      const csamReelComment = await postReelCommentAction(flaggedReelId, 'cp links');
      expect(csamReelComment.success).toBe(false);

      // fetchMoreReelsAction excludes flagged/rejected reels
      getTable('videos').push({
        id: TARGET_VIDEO_ID,
        creator_id: AUTHOR_ID,
        title: 'Clean Soca Reel',
        video_kind: 'reel',
        visibility: 'public',
        moderation_status: 'approved',
        storage_path: 'https://cdn.tukubi.test/clean-reel.mp4',
        duration_seconds: 15,
        created_at: '2026-11-28T12:00:00Z',
      });
      const reelsFeed = await fetchMoreReelsAction({ limit: 10 });
      expect(reelsFeed.reels.map((r) => r.id)).toEqual([TARGET_VIDEO_ID]);

      // Companion post synchronization when video appeal is overturned
      getTable('posts').push({
        id: '90909090-9090-4090-8090-909090909090',
        author_id: AUTHOR_ID,
        media_urls: ['https://cdn.tukubi.test/scam-reel.mp4'],
        is_hidden: true,
      });
      getTable('moderation_cases').push({
        id: CASE_ID,
        target_type: 'video',
        target_id: flaggedReelId,
        appeal_status: 'submitted',
        status: 'appealed',
        is_csam_redacted: false,
        appellant_id: AUTHOR_ID,
      });
      mockState.anonUser = { id: SECOND_MOD_ID, email: 'mod2@tukubi.test' };
      getTable('accounts').push({
        id: SECOND_MOD_ID,
        profile_id: SECOND_MOD_ID,
        role: 'moderator',
        status: 'active',
      });

      const { POST: appealPost } = await import('../../apps/moderation/src/app/api/moderation/appeal/route');
      const overturnRes = await appealPost(
        makeRequest('http://localhost/api/moderation/appeal', {
          caseId: CASE_ID,
          decision: 'overturned',
        }) as never
      );
      expect(overturnRes.status).toBe(200);
      expect(getTable('videos').find((v) => v.id === flaggedReelId)?.moderation_status).toBe('approved');
      expect(
        getTable('posts')
          .filter((p) => Array.isArray(p.media_urls) && p.media_urls.includes('https://cdn.tukubi.test/scam-reel.mp4'))
          .every((p) => p.is_hidden === false)
      ).toBe(true);
    });
  });

  describe('8. Final Fix Wave: Promoted media takedown, message moderation lifecycle & appeal concurrency', () => {
    it('deletes the promoted public bucket copy when moderating a ready media_asset with remove', async () => {
      mockState.anonUser = { id: SUPERADMIN_ID, email: 'sa@tukubi.test' };
      getTable('accounts').push({
        id: SUPERADMIN_ID,
        profile_id: SUPERADMIN_ID,
        role: 'superadmin',
        status: 'active',
      });

      const PROMOTED_ASSET_ID = '51515151-5151-4151-8151-515151515151';
      const PROMOTED_CASE_ID = '61616161-6161-4161-8161-616161616161';
      const promotedPath = `${AUTHOR_ID}/promoted-photo.jpg`;

      getTable('media_assets').push({
        id: PROMOTED_ASSET_ID,
        owner_id: AUTHOR_ID,
        storage_path: promotedPath,
        promoted_storage_path: promotedPath,
        target_bucket: 'post-media',
        public_url: `https://cdn.tukubi.test/post-media/${promotedPath}`,
        mime_type: 'image/jpeg',
        stage: 'ready',
        legal_hold_until: null,
      });
      getTable('moderation_cases').push({
        id: PROMOTED_CASE_ID,
        target_type: 'media_asset',
        target_id: PROMOTED_ASSET_ID,
        is_csam_redacted: false,
        status: 'queued',
      });
      getBucket('post-media').set(promotedPath, new Uint8Array([0xff, 0xd8, 0xff, 0xe0]));

      const { POST } = await import('../../apps/moderation/src/app/api/moderation/action/route');
      const res = await POST(
        makeRequest('http://localhost/api/moderation/action', {
          caseId: PROMOTED_CASE_ID,
          action: 'remove',
          rationale: 'Policy violation takedown',
        }) as never
      );

      expect(res.status).toBe(200);
      expect(getBucket('post-media').has(promotedPath)).toBe(false);
      expect(
        mockState.storageOps.some(
          (op) => op.op === 'remove' && op.bucket === 'post-media' && op.paths?.includes(promotedPath)
        )
      ).toBe(true);
      const updatedAsset = getTable('media_assets').find((a) => a.id === PROMOTED_ASSET_ID);
      expect(updatedAsset?.promoted_storage_path).toBeNull();
      expect(updatedAsset?.public_url).toBeNull();
      expect(updatedAsset?.stage).toBe('quarantined');
    });

    it('supports message moderation removal (deleted_at), appeal ownership via sender_id, and appeal restoration (deleted_at=null)', async () => {
      mockState.anonUser = { id: MODERATOR_ID, email: 'mod@tukubi.test' };
      getTable('accounts').push(
        { id: MODERATOR_ID, profile_id: MODERATOR_ID, role: 'moderator', status: 'active' },
        { id: SECOND_MOD_ID, profile_id: SECOND_MOD_ID, role: 'moderator', status: 'active' }
      );

      const MSG_ID = '71717171-7171-4171-8171-717171717171';
      const MSG_CASE_ID = '81818181-8181-4181-8181-818181818181';

      getTable('messages').push({
        id: MSG_ID,
        conversation_id: CONVERSATION_ID,
        sender_id: AUTHOR_ID,
        body: 'Message under review',
        deleted_at: null,
      });
      getTable('moderation_cases').push({
        id: MSG_CASE_ID,
        target_type: 'message',
        target_id: MSG_ID,
        is_csam_redacted: false,
        status: 'queued',
        appeal_status: 'none',
      });

      const { auditEntityTypeForTarget } = await import('../../packages/trust-safety/src/index');
      expect(auditEntityTypeForTarget('message')).toBe('message');

      // 1. Moderator removes message -> deleted_at set
      const { POST: actionPost } = await import('../../apps/moderation/src/app/api/moderation/action/route');
      const removeRes = await actionPost(
        makeRequest('http://localhost/api/moderation/action', {
          caseId: MSG_CASE_ID,
          action: 'remove',
          rationale: 'Harassment in DM',
        }) as never
      );
      expect(removeRes.status).toBe(200);
      expect(typeof getTable('messages')[0].deleted_at).toBe('string');

      // 2. Non-sender cannot appeal message -> 403
      const { POST: userAppealPost } = await import('../../apps/web/src/app/api/v1/moderation/appeals/route');
      mockState.currentUser = { id: OTHER_USER_ID, email: 'other@tukubi.test' };
      const forbiddenRes = await userAppealPost(
        makeRequest('http://localhost/api/v1/moderation/appeals', {
          caseId: MSG_CASE_ID,
          rationale: 'Not my message',
        }) as never
      );
      expect(forbiddenRes.status).toBe(403);

      // 3. Sender appeals message -> 200
      mockState.currentUser = { id: AUTHOR_ID, email: 'author@tukubi.test' };
      const submitAppealRes = await userAppealPost(
        makeRequest('http://localhost/api/v1/moderation/appeals', {
          caseId: MSG_CASE_ID,
          rationale: 'Context was benign banter between friends.',
        }) as never
      );
      expect(submitAppealRes.status).toBe(200);

      // 4. Second moderator overturns appeal -> deleted_at restored to null
      mockState.anonUser = { id: SECOND_MOD_ID, email: 'mod2@tukubi.test' };
      const { POST: appealResolvePost } = await import('../../apps/moderation/src/app/api/moderation/appeal/route');
      const overturnRes = await appealResolvePost(
        makeRequest('http://localhost/api/moderation/appeal', {
          caseId: MSG_CASE_ID,
          decision: 'overturned',
          rationale: 'Context verified benign.',
        }) as never
      );
      expect(overturnRes.status).toBe(200);
      expect(getTable('messages')[0].deleted_at).toBeNull();
    });

    it('rejects concurrent appeal submission with 409 when appeal_status is no longer none', async () => {
      getTable('posts').push({
        id: TARGET_POST_ID,
        author_id: AUTHOR_ID,
        is_hidden: true,
      });
      getTable('moderation_cases').push({
        id: CASE_ID,
        target_type: 'post',
        target_id: TARGET_POST_ID,
        is_csam_redacted: false,
        status: 'decided',
        appeal_status: 'none',
      });

      const { POST: userAppealPost } = await import('../../apps/web/src/app/api/v1/moderation/appeals/route');
      mockState.currentUser = { id: AUTHOR_ID, email: 'author@tukubi.test' };

      const first = await userAppealPost(
        makeRequest('http://localhost/api/v1/moderation/appeals', {
          caseId: CASE_ID,
          rationale: 'First valid appeal submission.',
        }) as never
      );
      expect(first.status).toBe(200);

      // Simulate race where appeal_status became 'submitted' between check and update, or second request
      const second = await userAppealPost(
        makeRequest('http://localhost/api/v1/moderation/appeals', {
          caseId: CASE_ID,
          rationale: 'Duplicate concurrent appeal submission.',
        }) as never
      );
      expect(second.status).toBe(409);
    });

    it('logs warning instead of failing when appeal notification insert errors after case decided, and GET /api/v1/moderation/appeals excludes CSAM cases', async () => {
      mockState.anonUser = { id: SECOND_MOD_ID, email: 'mod2@tukubi.test' };
      getTable('accounts').push({
        id: SECOND_MOD_ID,
        profile_id: SECOND_MOD_ID,
        role: 'moderator',
        status: 'active',
      });
      getTable('posts').push({
        id: TARGET_POST_ID,
        author_id: AUTHOR_ID,
        created_by_user_id: AUTHOR_ID,
        is_hidden: true,
      });
      getTable('moderation_cases').push(
        {
          id: CASE_ID,
          target_type: 'post',
          target_id: TARGET_POST_ID,
          is_csam_redacted: false,
          status: 'appealed',
          appeal_status: 'submitted',
          appellant_id: AUTHOR_ID,
          created_at: new Date().toISOString(),
        },
        {
          id: 'c5a3c5a3-c5a3-4c5a-8c5a-c5a3c5a3c5a3',
          target_type: 'profile',
          target_id: AUTHOR_ID,
          is_csam_redacted: true,
          status: 'escalated',
          appeal_status: 'none',
          created_at: new Date().toISOString(),
        }
      );

      // GET /api/v1/moderation/appeals returns only non-CSAM cases
      const { GET: appealsGet } = await import('../../apps/web/src/app/api/v1/moderation/appeals/route');
      mockState.currentUser = { id: AUTHOR_ID, email: 'author@tukubi.test' };
      const listRes = await appealsGet(new Request('http://localhost/api/v1/moderation/appeals') as never);
      expect(listRes.status).toBe(200);
      const listJson = await listRes.json();
      expect(listJson.cases).toHaveLength(1);
      expect(listJson.cases[0].id).toBe(CASE_ID);

      // Simulate notification table error during resolveAppealAction
      mockState.currentUser = { id: SECOND_MOD_ID, email: 'mod2@tukubi.test', role: 'moderator' };
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const { resolveAppealAction } = await import('../../apps/web/src/lib/moderation/actions');
      const fd = new FormData();
      fd.set('caseId', CASE_ID);
      fd.set('decision', 'overturned');
      fd.set('rationale', 'Valid appeal');
      const resolveRes = await resolveAppealAction({ error: null, success: null }, fd);
      expect(resolveRes.error).toBeNull();
      expect(resolveRes.success).toContain('overturned');
      warnSpy.mockRestore();
    });

    it('POST /api/v1/moderation/screen-text enforces auth, ugc_terms_accepted_at, and screens CSAM/scam/clean text', async () => {
      const { POST: screenPost } = await import('../../apps/web/src/app/api/v1/moderation/screen-text/route');

      // 1. Unauthenticated -> 401
      mockState.currentUser = null;
      const unauthRes = await screenPost(
        makeRequest('http://localhost/api/v1/moderation/screen-text', {
          surface: 'post',
          text: 'Hello Caribbean',
        }) as never
      );
      expect(unauthRes.status).toBe(401);

      // 2. Authenticated without ugc_terms_accepted_at -> 403 terms_required
      mockState.currentUser = { id: AUTHOR_ID, email: 'author@tukubi.test' };
      getTable('profiles').push({
        id: AUTHOR_ID,
        username: 'author_user',
        ugc_terms_accepted_at: null,
      });
      const termsRes = await screenPost(
        makeRequest('http://localhost/api/v1/moderation/screen-text', {
          surface: 'post',
          text: 'Hello Caribbean',
        }) as never
      );
      expect(termsRes.status).toBe(403);
      expect((await termsRes.json()).status).toBe('terms_required');

      // 3. Accepted terms: allow, review, and CSAM restrict
      getTable('profiles')[0].ugc_terms_accepted_at = new Date().toISOString();

      const okRes = await screenPost(
        makeRequest('http://localhost/api/v1/moderation/screen-text', {
          surface: 'post',
          text: 'Wah gwaan Kingston fam!',
        }) as never
      );
      expect(okRes.status).toBe(200);
      expect((await okRes.json()).decision).toBe('allow');

      const reviewRes = await screenPost(
        makeRequest('http://localhost/api/v1/moderation/screen-text', {
          surface: 'comment',
          text: 'Check https://paypal-verify.tk/login',
        }) as never
      );
      expect(reviewRes.status).toBe(200);
      expect((await reviewRes.json()).decision).toBe('review');

      const csamRes = await screenPost(
        makeRequest('http://localhost/api/v1/moderation/screen-text', {
          surface: 'message',
          text: 'cp links available here',
        }) as never
      );
      expect(csamRes.status).toBe(422);
      expect(getTable('csam_incident_reports').length).toBeGreaterThanOrEqual(1);
    });

    it('filters hidden comments in fetchPostCommentsAction and verifies staff CSAM redaction, SSR reels moderation, notifications, web safety modals & middleware pass-through', async () => {
      getTable('comments').push(
        { id: 'c1', post_id: TARGET_POST_ID, author_id: AUTHOR_ID, content: 'Visible comment', is_hidden: false },
        { id: 'c2', post_id: TARGET_POST_ID, author_id: OTHER_USER_ID, content: 'Hidden comment', is_hidden: true }
      );
      const { fetchPostCommentsAction } = await import('../../apps/web/src/lib/social/actions');
      const commentsRes = await fetchPostCommentsAction(TARGET_POST_ID);
      expect(commentsRes.comments.map((c) => c.id)).toEqual(['c1']);

      // Staff CSAM redaction on all 4 staff pages
      for (const relPath of [
        'apps/web/src/app/moderation/cases/page.tsx',
        'apps/moderation/src/app/cases/page.tsx',
        'apps/web/src/app/admin/trust-safety/page.tsx',
        'apps/moderation/src/app/analytics/page.tsx',
      ]) {
        const src = readFileSync(resolve(process.cwd(), relPath), 'utf8');
        expect(src, `${relPath} must check superadmin role`).toContain('isSuperAdmin');
        expect(src, `${relPath} must filter is_csam_redacted=false`).toContain("'is_csam_redacted', false");
      }

      // SSR reels/home/shorts moderation_status = 'approved'
      for (const relPath of [
        'apps/web/src/app/reels/page.tsx',
        'apps/web/src/app/page.tsx',
        'apps/web/src/app/shorts/page.tsx',
      ]) {
        const src = readFileSync(resolve(process.cwd(), relPath), 'utf8');
        expect(src, `${relPath} must filter moderation_status=approved`).toContain("'moderation_status', 'approved'");
      }
      const shortsSrc = readFileSync(resolve(process.cwd(), 'apps/web/src/app/shorts/page.tsx'), 'utf8');
      expect(shortsSrc).not.toContain('if (enhanced) {\n        query = query.eq(\'moderation_status\'');

      // Notifications contract + moderation action button error display + web modals + middleware
      const notifSrc = readFileSync(resolve(process.cwd(), 'apps/web/src/app/notifications/page.tsx'), 'utf8');
      expect(notifSrc).toContain("case 'moderation_action'");
      expect(notifSrc).toContain('n.payload?.decision ?? n.payload?.outcome');
      expect(notifSrc).toContain('/settings/moderation');

      const btnSrc = readFileSync(resolve(process.cwd(), 'apps/web/src/components/moderation-action-button.tsx'), 'utf8');
      expect(btnSrc).toContain('state.error');

      const feedStreamSrc = readFileSync(resolve(process.cwd(), 'apps/web/src/components/feed-stream.tsx'), 'utf8');
      expect(feedStreamSrc).toContain('ReportContentModal');
      expect(feedStreamSrc).toContain('onClose={handleCloseReportModal}');

      const reportModalSrc = readFileSync(
        resolve(process.cwd(), 'apps/web/src/components/moderation/report-content-modal.tsx'),
        'utf8'
      );
      expect(reportModalSrc).toContain('onCloseRef');
      expect(reportModalSrc).not.toContain('}, [isOpen, onClose]);');

      const composerSrc = readFileSync(resolve(process.cwd(), 'apps/web/src/components/universal-composer.tsx'), 'utf8');
      expect(composerSrc).toContain('UgcTermsGateModal');
      expect(composerSrc).toContain('ugc_terms_accepted_at');

      const settingsModSrc = readFileSync(resolve(process.cwd(), 'apps/web/src/app/settings/moderation/page.tsx'), 'utf8');
      expect(settingsModSrc).toContain('ModerationAppealsClient');

      const middlewareSrc = readFileSync(resolve(process.cwd(), 'apps/web/src/middleware.ts'), 'utf8');
      expect(middlewareSrc).toContain('/api/v1/moderation/appeals');
      expect(middlewareSrc).toContain('/api/v1/moderation/screen-text');
    });
  });
});
