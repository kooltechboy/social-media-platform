import { beforeEach, describe, expect, it, vi } from 'vitest';

type Row = Record<string, any>;

const AUTHOR_ID = '11111111-1111-4111-8111-111111111111';
const COMMUNITY_ID = '22222222-2222-4222-8222-222222222222';
const EXPLICIT_COUNTRY_ID = '33333333-3333-4333-8333-333333333333';
const PROFILE_COUNTRY_ID = '44444444-4444-4444-8444-444444444444';

const mockState = vi.hoisted(() => ({
  currentUser: null as {
    id: string;
    email?: string;
    username?: string;
    displayName?: string;
    avatarUrl?: string;
  } | null,
  tables: new Map<string, Row[]>(),
  tableCalls: [] as Array<{
    table: string;
    op: string;
    cols?: string;
    values?: any;
  }>,
  idSeq: 0,
}));

function nextId(): string {
  mockState.idSeq += 1;
  return `aaaaaaaa-aaaa-4aaa-8aaa-${String(mockState.idSeq).padStart(12, '0')}`;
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
  private filters: Array<(row: Row) => boolean> = [];
  private op: 'select' | 'insert' | 'update' | 'delete' = 'select';
  private selectedCols: string | undefined;
  private payload: any = null;
  private orderBy: { col: string; ascending: boolean } | null = null;
  private maxRows: number | null = null;
  private expectSingle = false;
  private expectMaybeSingle = false;

  constructor(private readonly table: string) {}

  select(cols?: string) {
    this.selectedCols = cols;
    if (this.op === 'select') {
      mockState.tableCalls.push({ table: this.table, op: 'select', cols });
    }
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

  delete() {
    this.op = 'delete';
    mockState.tableCalls.push({ table: this.table, op: 'delete' });
    return this;
  }

  eq(col: string, val: unknown) {
    this.filters.push((row) => row[col] === val);
    return this;
  }

  gt(col: string, val: string) {
    this.filters.push((row) => String(row[col] ?? '') > val);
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
        rows.push(record);
        return record;
      });
      const result = this.expectSingle || this.expectMaybeSingle ? inserted[0] ?? null : inserted;
      return { data: result, error: null };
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
    from: vi.fn((table: string) => new MockQueryBuilder(table)),
  };
}

vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
}));

vi.mock('../../apps/web/src/lib/supabase/server', () => ({
  createSupabaseServerClient: vi.fn(async () => buildMockSupabaseClient()),
  createServiceSupabaseClient: vi.fn(async () => buildMockSupabaseClient()),
  getCurrentUser: vi.fn(async () => mockState.currentUser),
}));

vi.mock('../../apps/web/src/lib/auth/user-sync', () => ({
  ensureUserProfile: vi.fn(async () => ({
    id: mockState.currentUser?.id || AUTHOR_ID,
    username: 'author_user',
    display_name: 'Author User',
    avatar_url: null,
  })),
}));

vi.mock('../../apps/web/src/lib/feed/ranking', () => ({
  buildRankedFeed: vi.fn(async () => ({ data: [] })),
  invalidateFeedCache: vi.fn(async () => undefined),
}));

vi.mock('../../apps/web/src/lib/moderation/publish-safety', () => ({
  screenPublishText: vi.fn(async () => ({
    decision: 'allow',
    csamDetected: false,
    outcome: null,
  })),
  queueAutomatedReviewCase: vi.fn(async () => undefined),
}));

vi.mock('../../apps/web/src/lib/monitoring/analytics', () => ({
  track: vi.fn(),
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

describe('Sub-Project 2: Simplified Mainstream Posting Experience', () => {
  beforeEach(() => {
    mockState.tables.clear();
    mockState.tableCalls = [];
    mockState.idSeq = 0;
    mockState.currentUser = {
      id: AUTHOR_ID,
      email: 'author@tukubi.test',
      username: 'author_user',
      displayName: 'Author User',
      avatarUrl: undefined,
    };

    // Seed profile with country IDs to ensure createPostAction never silently infers them
    getTable('profiles').push({
      id: AUTHOR_ID,
      username: 'author_user',
      display_name: 'Author User',
      current_country_id: PROFILE_COUNTRY_ID,
      origin_country_id: PROFILE_COUNTRY_ID,
      is_verified: true,
      is_official: false,
    });
  });

  describe('Task 1: Privacy-safe server defaults (createPostAction)', () => {
    it('publishes a plain post with visibility="public", country_id=null, community_id=null, and never queries profiles for country inference', async () => {
      const { createPostAction } = await import('../../apps/web/src/lib/social/actions');
      const formData = new FormData();
      formData.set('content', 'Good morning everyone! #coffee');

      const result = await createPostAction({ error: null }, formData);

      expect(result.error).toBeNull();
      expect(result.postId).toBeTruthy();

      const posts = getTable('posts');
      expect(posts).toHaveLength(1);
      expect(posts[0]).toMatchObject({
        author_id: AUTHOR_ID,
        content: 'Good morning everyone! #coffee',
        visibility: 'public',
        country_id: null,
        community_id: null,
      });

      expect(result.post?.countryId).toBeUndefined();
      expect(result.post?.communityId).toBeUndefined();

      const profileCountryQueries = mockState.tableCalls.filter(
        (call) =>
          call.table === 'profiles' &&
          call.op === 'select' &&
          (call.cols?.includes('current_country_id') || call.cols?.includes('origin_country_id'))
      );
      expect(profileCountryQueries).toHaveLength(0);
    });

    it('preserves explicit community_id when posting inside a community while leaving country_id=null', async () => {
      const { createPostAction } = await import('../../apps/web/src/lib/social/actions');
      const formData = new FormData();
      formData.set('content', 'Community hangout tonight!');
      formData.set('community_id', COMMUNITY_ID);

      const result = await createPostAction({ error: null }, formData);

      expect(result.error).toBeNull();
      const posts = getTable('posts');
      expect(posts).toHaveLength(1);
      expect(posts[0]).toMatchObject({
        author_id: AUTHOR_ID,
        visibility: 'public',
        community_id: COMMUNITY_ID,
        country_id: null,
      });
      expect(result.post?.communityId).toBe(COMMUNITY_ID);
      expect(result.post?.countryId).toBeUndefined();
    });

    it('honors explicit country_id when passed directly in FormData', async () => {
      const { createPostAction } = await import('../../apps/web/src/lib/social/actions');
      const formData = new FormData();
      formData.set('content', 'Explicitly scoped island update');
      formData.set('country_id', EXPLICIT_COUNTRY_ID);

      const result = await createPostAction({ error: null }, formData);

      expect(result.error).toBeNull();
      const posts = getTable('posts');
      expect(posts).toHaveLength(1);
      expect(posts[0]).toMatchObject({
        author_id: AUTHOR_ID,
        visibility: 'public',
        country_id: EXPLICIT_COUNTRY_ID,
        community_id: null,
      });
      expect(result.post?.countryId).toBe(EXPLICIT_COUNTRY_ID);
    });
  });
});
