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
        updateUserById: vi.fn(async () => ({ data: {}, error: null })),
        signOut: vi.fn(async () => ({ error: null })),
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
    });
  });
});
