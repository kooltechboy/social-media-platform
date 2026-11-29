import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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
  afterEach(() => {
    vi.unstubAllGlobals();
  });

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

    // Seed profile with country IDs to ensure publish actions never silently infer them
    getTable('profiles').push({
      id: AUTHOR_ID,
      username: 'author_user',
      display_name: 'Author User',
      country_id: PROFILE_COUNTRY_ID,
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

  describe('Privacy-safe server defaults (publishShortAction & publishReelAction)', () => {
    it('publishShortAction sets companion post country_id=null and never queries profiles for country inference when countryId is omitted', async () => {
      const { publishShortAction } = await import('../../apps/web/src/lib/media/short-actions');
      const formData = new FormData();
      formData.set('title', 'Island Sunset Short');
      formData.set('storagePath', 'shorts/island-sunset.mp4');

      const result = await publishShortAction(formData);

      expect(result.success).toBe(true);
      const videos = getTable('videos');
      expect(videos).toHaveLength(1);
      expect(videos[0]).toMatchObject({
        creator_id: AUTHOR_ID,
        video_kind: 'short',
        country_id: null,
      });

      const posts = getTable('posts');
      expect(posts).toHaveLength(1);
      expect(posts[0]).toMatchObject({
        author_id: AUTHOR_ID,
        country_id: null,
      });

      const profileCountryQueries = mockState.tableCalls.filter(
        (call) =>
          call.table === 'profiles' &&
          call.op === 'select' &&
          (call.cols?.includes('country_id') ||
            call.cols?.includes('current_country_id') ||
            call.cols?.includes('origin_country_id'))
      );
      expect(profileCountryQueries).toHaveLength(0);
    });

    it('publishShortAction honors explicit countryId on both video and companion post', async () => {
      const { publishShortAction } = await import('../../apps/web/src/lib/media/short-actions');
      const formData = new FormData();
      formData.set('title', 'Scoped Short');
      formData.set('storagePath', 'shorts/scoped.mp4');
      formData.set('countryId', EXPLICIT_COUNTRY_ID);

      const result = await publishShortAction(formData);

      expect(result.success).toBe(true);
      expect(getTable('videos')[0].country_id).toBe(EXPLICIT_COUNTRY_ID);
      expect(getTable('posts')[0].country_id).toBe(EXPLICIT_COUNTRY_ID);
    });

    it('publishReelAction sets companion post country_id=null and never queries profiles for country inference when countryId is omitted', async () => {
      const { publishReelAction } = await import('../../apps/web/src/lib/media/reel-actions');
      const formData = new FormData();
      formData.set('title', 'Steelpan Groove Reel');
      formData.set('storagePath', 'reels/steelpan.mp4');

      const result = await publishReelAction(formData);

      expect(result.success).toBe(true);
      const videos = getTable('videos');
      expect(videos).toHaveLength(1);
      expect(videos[0]).toMatchObject({
        creator_id: AUTHOR_ID,
        video_kind: 'reel',
        country_id: null,
      });

      const posts = getTable('posts');
      expect(posts).toHaveLength(1);
      expect(posts[0]).toMatchObject({
        author_id: AUTHOR_ID,
        country_id: null,
      });

      const profileCountryQueries = mockState.tableCalls.filter(
        (call) =>
          call.table === 'profiles' &&
          call.op === 'select' &&
          (call.cols?.includes('country_id') ||
            call.cols?.includes('current_country_id') ||
            call.cols?.includes('origin_country_id'))
      );
      expect(profileCountryQueries).toHaveLength(0);
    });

    it('publishReelAction honors explicit countryId on both video and companion post without shadowing', async () => {
      const { publishReelAction } = await import('../../apps/web/src/lib/media/reel-actions');
      const formData = new FormData();
      formData.set('title', 'Scoped Reel');
      formData.set('storagePath', 'reels/scoped.mp4');
      formData.set('countryId', EXPLICIT_COUNTRY_ID);

      const result = await publishReelAction(formData);

      expect(result.success).toBe(true);
      expect(getTable('videos')[0].country_id).toBe(EXPLICIT_COUNTRY_ID);
      expect(getTable('posts')[0].country_id).toBe(EXPLICIT_COUNTRY_ID);
    });
  });

  describe('Task 2: Streamlined Web UniversalComposer, Creator Modals & Drafts', () => {
    it('removes audience, country, and community dropdowns and mount metadata queries from UniversalComposer while preserving defaultCommunityId badge & core creation modes', async () => {
      const fs = await import('node:fs');
      const path = await import('node:path');
      const composerSrc = fs.readFileSync(
        path.resolve(__dirname, '../../apps/web/src/components/universal-composer.tsx'),
        'utf-8'
      );

      expect(composerSrc).not.toContain('audience-select');
      expect(composerSrc).not.toContain('country-select');
      expect(composerSrc).not.toContain('community-select');
      expect(composerSrc).not.toContain('AudienceSelection');
      expect(composerSrc).not.toContain('All Caribbean');
      expect(composerSrc).not.toContain('General Stream');
      expect(composerSrc).not.toContain('allCountries');
      expect(composerSrc).not.toContain('userCommunities');
      expect(composerSrc).not.toContain("from('countries')");
      expect(composerSrc).not.toContain("from('community_members')");

      // Community silent passthrough & static read-only badge
      expect(composerSrc).toContain('defaultCommunityId');
      expect(composerSrc).toContain("formData.set('community_id', defaultCommunityId)");
      expect(composerSrc).toContain('Posting in Community');
      expect(composerSrc).toContain("formData.set('country_id', defaultCountryId)");

      // Core flows remain 100% intact
      expect(composerSrc).toContain('selectedIdentity');
      expect(composerSrc).toContain('Publishing as:');
      expect(composerSrc).toContain('ProductTaggingTray');
      expect(composerSrc).toContain('EventComposerPanel');
      expect(composerSrc).toContain('ReliefComposerPanel');
      expect(composerSrc).toContain('scheduledAt');
      expect(composerSrc).toContain('UgcTermsGateModal');
      expect(composerSrc).toContain('uploadViaQuarantine');
    });

    it('removes audience selector from StoryCreatorModal and defaults audienceMode to public', async () => {
      const fs = await import('node:fs');
      const path = await import('node:path');
      const storyModalSrc = fs.readFileSync(
        path.resolve(__dirname, '../../apps/web/src/components/moments/story-creator-modal.tsx'),
        'utf-8'
      );

      expect(storyModalSrc).not.toContain('Friends Only');
      expect(storyModalSrc).not.toContain('Close Friends');
      expect(storyModalSrc).not.toContain('close_friends');
      expect(storyModalSrc).not.toContain('<select');
      expect(storyModalSrc).toContain("audienceMode: 'public'");
    });

    it('streamlines CreateShortModal, CreateReelModal, and LiveHostStudio with an accessible Subscribers Only toggle defaulting to public', async () => {
      const fs = await import('node:fs');
      const path = await import('node:path');

      const shortModalSrc = fs.readFileSync(
        path.resolve(__dirname, '../../apps/web/src/components/shorts/create-short-modal.tsx'),
        'utf-8'
      );
      expect(shortModalSrc).not.toContain('CARIBBEAN_COUNTRIES');
      expect(shortModalSrc).not.toContain('Caribbean Wide / All Islands');
      expect(shortModalSrc).not.toContain('selectedCountry');
      expect(shortModalSrc).not.toContain("'followers'");
      expect(shortModalSrc).toContain('Subscribers Only');
      expect(shortModalSrc).toContain('aria-pressed={subscribersOnly}');
      expect(shortModalSrc).toContain('min-h-[44px]');
      expect(shortModalSrc).toContain('Lock');
      expect(shortModalSrc).toContain("subscribersOnly ? 'subscribers' : 'public'");

      const reelModalSrc = fs.readFileSync(
        path.resolve(__dirname, '../../apps/web/src/components/reels/create-reel-modal.tsx'),
        'utf-8'
      );
      expect(reelModalSrc).not.toContain("'followers'");
      expect(reelModalSrc).not.toContain('Followers');
      expect(reelModalSrc).toContain('Subscribers Only');
      expect(reelModalSrc).toContain('aria-pressed={subscribersOnly}');
      expect(reelModalSrc).toContain('min-h-[44px]');
      expect(reelModalSrc).toContain('Lock');
      expect(reelModalSrc).toContain("subscribersOnly ? 'subscribers' : 'public'");

      const liveStudioSrc = fs.readFileSync(
        path.resolve(__dirname, '../../apps/web/src/components/live/live-host-studio.tsx'),
        'utf-8'
      );
      expect(liveStudioSrc).not.toContain('Public (All Caribbean');
      expect(liveStudioSrc).not.toContain('Followers Only');
      expect(liveStudioSrc).not.toContain('Paid Subscribers Only');
      expect(liveStudioSrc).not.toContain('Caribbean Territory');
      expect(liveStudioSrc).not.toContain('Location / Island Tag');
      expect(liveStudioSrc).not.toContain('countryIso');
      expect(liveStudioSrc).toContain('Subscribers Only');
      expect(liveStudioSrc).toContain('aria-pressed={subscribersOnly}');
      expect(liveStudioSrc).toContain('min-h-[44px]');
      expect(liveStudioSrc).toContain('Lock');
      expect(liveStudioSrc).toContain("subscribersOnly ? 'subscribers' : 'public'");
    });

    it('removes audience, selectedCountryId, and selectedCommunityId from ComposerDraftData while safely handling legacy drafts', async () => {
      const fs = await import('node:fs');
      const path = await import('node:path');
      const draftManagerSrc = fs.readFileSync(
        path.resolve(__dirname, '../../apps/web/src/lib/social/draft-manager.ts'),
        'utf-8'
      );

      const interfaceMatch = draftManagerSrc.match(/export interface ComposerDraftData \{[\s\S]*?\}/);
      expect(interfaceMatch).not.toBeNull();
      const interfaceBody = interfaceMatch![0];
      expect(interfaceBody).not.toContain('audience');
      expect(interfaceBody).not.toContain('selectedCountryId');
      expect(interfaceBody).not.toContain('selectedCommunityId');

      // Behavioral verification with stubbed window/localStorage
      const store = new Map<string, string>();
      const storageMock = {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, String(v));
        },
        removeItem: (k: string) => {
          store.delete(k);
        },
      };
      class MockCustomEvent {
        type: string;
        detail: unknown;
        constructor(type: string, opts?: { detail?: unknown }) {
          this.type = type;
          this.detail = opts?.detail;
        }
      }
      try {
        vi.stubGlobal('CustomEvent', MockCustomEvent);
        vi.stubGlobal('localStorage', storageMock);
        vi.stubGlobal('sessionStorage', storageMock);
        vi.stubGlobal('window', {
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          dispatchEvent: vi.fn(),
          localStorage: storageMock,
        });

        const {
          TUKUBI_COMPOSER_DRAFT_KEY,
          saveComposerDraft,
          getComposerDraft,
        } = await import('../../apps/web/src/lib/social/draft-manager');

        saveComposerDraft({ content: 'Streamlined post #carnival' });
        const saved = getComposerDraft();
        expect(saved?.content).toBe('Streamlined post #carnival');

        // Legacy draft containing removed fields + meaningful content still restores cleanly
        store.set(
          TUKUBI_COMPOSER_DRAFT_KEY,
          JSON.stringify({
            content: 'Legacy draft content',
            audience: 'caribbean',
            selectedCountryId: 'JAM',
            selectedCommunityId: 'comm-1',
            updatedAt: Date.now(),
          })
        );
        const legacyRestored = getComposerDraft();
        expect(legacyRestored?.content).toBe('Legacy draft content');

        // Legacy draft containing ONLY removed fields (no meaningful content) is discarded
        store.set(
          TUKUBI_COMPOSER_DRAFT_KEY,
          JSON.stringify({
            content: '   ',
            audience: 'caribbean',
            selectedCountryId: 'JAM',
            selectedCommunityId: 'comm-1',
            updatedAt: Date.now(),
          })
        );
        expect(getComposerDraft()).toBeNull();
      } finally {
        vi.unstubAllGlobals();
      }
    });
  });

  describe('Task 3: Streamlined Mobile CreateScreen & Repo-Wide Posting Audit', () => {
    it('removes Location / Territory, Topics & Tags, and useTerritories from CreateScreen while preserving safety gates, media upload, and photoUrlInput styles', async () => {
      const fs = await import('node:fs');
      const path = await import('node:path');
      const createSrc = fs.readFileSync(
        path.resolve(__dirname, '../../apps/mobile/src/screens/CreateScreen.tsx'),
        'utf-8'
      );

      expect(createSrc).not.toContain('useTerritories');
      expect(createSrc).not.toContain('Location / Territory');
      expect(createSrc).not.toContain('Topics &');
      expect(createSrc).not.toContain('tagsInputRef');
      expect(createSrc).not.toContain('countryScroll');
      expect(createSrc).not.toContain('countryChip');
      expect(createSrc).not.toContain('countryText');
      expect(createSrc).not.toContain('labelRow');
      expect(createSrc).not.toContain('labelInline');
      expect(createSrc).not.toContain('optionalTag');

      // Privacy-safe single-step post insert
      expect(createSrc).toContain("visibility: 'public'");
      expect(createSrc).toContain('location_name: null');
      expect(createSrc).toContain('cultural_tags: extractInlineHashtags(trimmedContent)');

      // Keep tagInput ONLY for photoUrlInput, plus safety/media/accessibility parity
      expect(createSrc).toContain('styles.tagInput');
      expect(createSrc).toContain('tagInput:');
      expect(createSrc).toContain('uploadMedia');
      expect(createSrc).toContain('UgcTermsModal');
      expect(createSrc).toContain('screenMobilePublishText');
      expect(createSrc).toContain('Choose from Camera Roll');
      expect(createSrc).toContain('accessibilityRole="button"');
      expect(createSrc).toContain('accessibilityLabel="Publish post"');
    });

    it('extracts deduplicated lowercase inline #hashtags from mobile post text using CreateScreen regex', async () => {
      const fs = await import('node:fs');
      const path = await import('node:path');
      const createSrc = fs.readFileSync(
        path.resolve(__dirname, '../../apps/mobile/src/screens/CreateScreen.tsx'),
        'utf-8'
      );

      const regexMatch = createSrc.match(/const INLINE_HASHTAG_REGEX\s*=\s*(\/[^;]+\/g);/);
      expect(regexMatch).not.toBeNull();
      expect(createSrc).toContain('export function extractInlineHashtags(text: string): string[]');
      expect(createSrc).toContain('match[1].toLowerCase()');
      expect(createSrc).toContain('new Set<string>()');

      // Execute the exact regex literal declared in CreateScreen.tsx
      const literal = regexMatch![1];
      const lastSlash = literal.lastIndexOf('/');
      const pattern = new RegExp(literal.slice(1, lastSlash), literal.slice(lastSlash + 1));

      const extract = (text: string): string[] => {
        const extracted: string[] = [];
        const seen = new Set<string>();
        for (const match of text.matchAll(pattern)) {
          const tag = match[1].toLowerCase();
          if (tag && !seen.has(tag)) {
            seen.add(tag);
            extracted.push(tag);
          }
        }
        return extracted;
      };

      expect(
        extract('Carnival vibes in #Trinidad and #Soca! #soca #Café2026 #trinidad_tobago')
      ).toEqual(['trinidad', 'soca', 'café2026', 'trinidad_tobago']);
      expect(extract('No hashtags here')).toEqual([]);
      expect(extract('Lone # hash and #123!')).toEqual(['123']);
    });

    it('confirms zero legacy creation-UI selectors remain in web & mobile posting components', async () => {
      const fs = await import('node:fs');
      const path = await import('node:path');
      const creationFiles = [
        'apps/web/src/components/universal-composer.tsx',
        'apps/web/src/components/moments/story-creator-modal.tsx',
        'apps/web/src/components/shorts/create-short-modal.tsx',
        'apps/web/src/components/reels/create-reel-modal.tsx',
        'apps/web/src/components/live/live-host-studio.tsx',
        'apps/mobile/src/screens/CreateScreen.tsx',
      ];
      const forbiddenStrings = [
        'General Stream',
        'Caribbean Wide / All Islands',
        'Public (All Caribbean & Diaspora)',
        'audience-select',
        'country-select',
        'community-select',
        'All Caribbean',
      ];

      for (const rel of creationFiles) {
        const src = fs.readFileSync(path.resolve(__dirname, '../..', rel), 'utf-8');
        for (const token of forbiddenStrings) {
          expect(src, `${rel} must not contain "${token}"`).not.toContain(token);
        }
      }
    });
  });
});
