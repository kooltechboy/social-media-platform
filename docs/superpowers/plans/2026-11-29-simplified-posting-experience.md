# Sub-Project 2: Simplified Mainstream Posting Experience Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Eliminate complex audience, region (`All Caribbean` / `Caribbean Wide`), and stream (`General Stream`) selectors across all web and mobile posting/creation flows so users create posts, stories, shorts, reels, and live streams in one direct step (`visibility = 'public'` by default), with privacy-safe server defaults (`country_id = null` unless explicitly scoped).

**Architecture:** Clean `createPostAction` and `ComposerDraftData` to remove implicit profile country leakage and legacy selector fields; strip multi-dropdown destination/audience UI from `UniversalComposer`, `StoryCreatorModal`, `CreateShortModal`, `CreateReelModal`, `LiveHostStudio`, and mobile `CreateScreen` while preserving invisible `defaultCommunityId` pass-through inside Community pages and a compact single `"Subscribers Only"` toggle on creator media/live modals.

**Tech Stack:** TypeScript 5.5, Next.js 15 App Router / React 19, Expo React Native, Supabase PostgreSQL, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-29-simplified-posting-experience-design.md`

## Global Constraints

- **One-step mainstream posting:** Zero `#audience-select`, `#country-select`, `#community-select`, `AudienceSelection`, `"Everyone / Friends / Local / Caribbean / Diaspora"`, `"All Caribbean"`, `"General Stream"`, `"Caribbean Wide / All Islands"`, or `"Public (All Caribbean & Diaspora)"` selectors in any creation modal or screen.
- **Automatic Community Binding:** Only `defaultCommunityId` passed via props (from `/communities/[slug]`) attaches `community_id`, rendered as a static read-only indicator (`"Posting in Community"`), never a dropdown.
- **Creator Exclusives Only:** On creator media modals (`CreateShortModal`, `CreateReelModal`, `LiveHostStudio`), replace 3-way `Public / Followers / Subscribers` pickers with a single compact `"Subscribers Only"` toggle (`aria-pressed`, `min-h-[44px]`), defaulting to `false` (`'public'`).
- **Privacy by Default (`AGENTS.md` Rule #8):** `createPostAction` MUST NOT query `profiles.current_country_id` or `origin_country_id` when `country_id` is omitted; `country_id` defaults to `null` unless explicitly provided.
- **No Lockfile/Package Churn:** Do NOT add dependencies or modify `package.json` / `pnpm-lock.yaml`.
- **Definition of Done:** `pnpm.cmd run typecheck` (`31/31` packages green), targeted + full `pnpm.cmd run test:unit` green (excluding the pre-existing `ENGINEERING_CHANGELOG.md` prohibited-reference gate hit), and `node scripts/audit-zero-mock.js` green.

---

### Task 1: Privacy-Safe Server Defaults, Clean Draft Schema & Compliance Tests

**Files:**
- Modify: `apps/web/src/lib/social/actions.ts:420-434`
- Modify: `apps/web/src/lib/social/draft-manager.ts:19-35`
- Modify: `tests/unit/composer-posting-reliability.test.ts:113-134`
- Modify: `tests/unit/post-composer-reliability.test.ts:170-226`
- Create: `tests/unit/simplified-posting-experience.test.ts`

**Interfaces:**
- Consumes: `createPostAction` (`FormData` inputs: `content`, `visibility`, `community_id`, `country_id`, `cultural_tags`), `ComposerDraftData` in `draft-manager.ts`
- Produces:
  - Privacy-safe `createPostAction` defaulting `visibility: 'public'` and `country_id: null` when omitted (no profile country lookup)
  - Simplified `ComposerDraftData` interface without `audience`, `selectedCommunityId`, `selectedCountryId`
  - Shared `tests/unit/simplified-posting-experience.test.ts` validating Tasks 1, 2, and 3 invariants

- [ ] **Step 1: Update legacy draft tests & write failing server/draft compliance tests (RED)**

1. In `tests/unit/composer-posting-reliability.test.ts:116-129`, remove `audience: 'caribbean'` and `expect(retrieved?.audience).toBe('caribbean')` from `draft: ComposerDraftPayload`.
2. In `tests/unit/post-composer-reliability.test.ts:171-220`, remove `audience`, `selectedCommunityId`, and `selectedCountryId` from the two `ComposerDraftData` payloads.
3. Create `tests/unit/simplified-posting-experience.test.ts` covering Task 1 behavioral checks:
   - **Behavioral server test (`createPostAction`):** Mocking `getCurrentUser`, `ensureUserProfile`, `screenPublishText`, `detectUrls`, and Supabase `from('posts').insert(...)` (plus `from('profiles').select(...)`): assert `createPostAction` with plain text (`content: 'Good morning everyone! #coffee'`) sets `visibility: 'public'`, `country_id: null`, `community_id: null`, and NEVER queries `profiles` (`current_country_id` / `origin_country_id`). Also assert explicit `community_id` (from a Community page) is preserved cleanly.
   - **Behavioral draft manager test:** `saveComposerDraft` / `getComposerDraft` persists `{ content, mode, isReel }` without requiring selector fields and safely loads legacy stored JSON.

- [ ] **Step 2: Run Vitest to confirm RED failure**

Run: `pnpm.cmd exec vitest run tests/unit/simplified-posting-experience.test.ts`
Expected: FAIL because `createPostAction` still queries `profiles.current_country_id, origin_country_id` when `country_id` is omitted.

- [ ] **Step 3: Clean `createPostAction` & `ComposerDraftData`**

1. In `apps/web/src/lib/social/actions.ts:422-432`, remove the `if (!countryId)` block that queries `profiles` (`current_country_id, origin_country_id`). When `formData.get('country_id')` is not explicitly provided, `countryId` remains `null`.
2. In `apps/web/src/lib/social/draft-manager.ts:19-34`, remove `audience`, `selectedCountryId`, and `selectedCommunityId` from `ComposerDraftData`.

- [ ] **Step 4: Run focused tests (GREEN)**

Run: `pnpm.cmd exec vitest run tests/unit/simplified-posting-experience.test.ts tests/unit/composer-posting-reliability.test.ts tests/unit/post-composer-reliability.test.ts tests/composer-draft-manager.test.ts tests/unit/publishing-draft-lifecycle.test.ts`
Expected: ALL 5 suites PASS.

- [ ] **Step 5: Commit Task 1**

```powershell
git add apps/web/src/lib/social/actions.ts apps/web/src/lib/social/draft-manager.ts tests/unit/composer-posting-reliability.test.ts tests/unit/post-composer-reliability.test.ts tests/unit/simplified-posting-experience.test.ts
git commit -m "feat(posting): remove silent profile country inference and simplify draft schema"
```

---

### Task 2: Streamline Web `UniversalComposer` & Creator Modals

**Files:**
- Modify: `apps/web/src/components/universal-composer.tsx`
- Modify: `apps/web/src/components/moments/story-creator-modal.tsx`
- Modify: `apps/web/src/components/shorts/create-short-modal.tsx`
- Modify: `apps/web/src/components/reels/create-reel-modal.tsx`
- Modify: `apps/web/src/components/live/live-host-studio.tsx`

**Interfaces:**
- Consumes: Clean `ComposerDraftData` and `createPostAction` from Task 1
- Produces:
  - Single-step web `UniversalComposer` posting `visibility = 'public'`, automatic `defaultCommunityId` pass-through (read-only indicator `"Posting in Community"` when present), and zero destination/audience dropdowns or unnecessary `countries`/`community_members` client fetches
  - Clean `StoryCreatorModal` (`audienceMode: 'public'`), `CreateShortModal`, `CreateReelModal`, and `LiveHostStudio` (single `Subscribers Only` toggle, default `'public'`, zero territory/region/All-Caribbean/Followers pickers)

- [ ] **Step 1: Add failing web composer & creator modal assertions to `tests/unit/simplified-posting-experience.test.ts` (RED)**

Add assertions checking that `universal-composer.tsx`, `story-creator-modal.tsx`, `create-short-modal.tsx`, `create-reel-modal.tsx`, and `live-host-studio.tsx` contain zero forbidden selector IDs/copy (`#audience-select`, `#country-select`, `#community-select`, `AudienceSelection`, `General Stream`, `All Caribbean`, `Caribbean Wide / All Islands`, `Public (All Caribbean & Diaspora)`, `Friends Only`, `Close Friends`, `allCountries`), while preserving `defaultCommunityId` static badge in `UniversalComposer` and `"Subscribers Only"` toggles on `CreateShortModal`, `CreateReelModal`, and `LiveHostStudio`. Run `pnpm.cmd exec vitest run tests/unit/simplified-posting-experience.test.ts` and confirm RED.

- [ ] **Step 2: Simplify `UniversalComposer` (`apps/web/src/components/universal-composer.tsx`)**

1. Remove `AudienceSelection` export type (`line 88`), `audience` state (`242`), `selectedCountryId` state (`246`), `userCommunities` & `allCountries` states (`247-248`), and the `loadMetadata` `useEffect` (`515-553`) querying `countries` and `community_members`. Replace `selectedCommunityId` picker state with immutable prop usage (`defaultCommunityId || null`) and `defaultCountryId || null`.
2. In draft restoration (`422-455`) and auto-save (`570-608`), remove `audience`, `selectedCommunityId`, and `selectedCountryId` references.
3. In `handlePublish` (`1177-1255`), hardcode `const backendVisibility = 'public' as const;`, keep only actual content tags (`'reel'` / `'civic_alert'` / `'official'`), and forward `defaultCommunityId` / `defaultCountryId` only when provided via props (`if (defaultCommunityId) formData.set('community_id', defaultCommunityId)` / `if (defaultCountryId) formData.set('country_id', defaultCountryId)`). Remove `setEventInput` / `setReliefInput` dependency on `selectedCountryId` (`1074, 1100` -> use `defaultCountryId || null`).
4. In JSX (`1746-1807`), delete `#audience-select`, `#country-select` (`All Caribbean`), and `#community-select` (`General Stream`) entirely. When `defaultCommunityId` is provided, render a compact static read-only badge (`"Posting in Community"`) beside the mode badge cleanly (keep `min-h-[44px]` accessible close/action controls untouched). Remove unused `Globe` import if no longer referenced in the file.

- [ ] **Step 3: Simplify `StoryCreatorModal`, `CreateShortModal`, `CreateReelModal` & `LiveHostStudio`**

1. **`apps/web/src/components/moments/story-creator-modal.tsx`:**
   - Remove `audience` state (`line 34`) and `<select>` (`lines 143-151`); pass `audienceMode: 'public'` directly to `createStoryAction` (`line 121`). Clean up unused imports (`MapPin`, `Tag`, etc. if unused).
2. **`apps/web/src/components/shorts/create-short-modal.tsx`:**
   - Remove `CARIBBEAN_COUNTRIES` (`53-73`), `selectedCountry` state (`84`), `locationTag` FormData append (`201-203`), the `Caribbean Island / Location` `<select>` (`431-449`), and the 3-button `Audience Visibility` grid (`505-548`).
   - Replace `visibility` state with `const [subscribersOnly, setSubscribersOnly] = useState(false);`, pass `visibility: subscribersOnly ? 'subscribers' : 'public'`, and render a single clean `min-h-[44px]` `"Subscribers Only"` toggle button (`aria-pressed={subscribersOnly}`, `Lock` icon + short label). Clean up unused `Globe`, `Users`, `MapPin` imports if unused.
3. **`apps/web/src/components/reels/create-reel-modal.tsx`:**
   - Replace `visibility` 3-button grid (`49, 356-380`) with `const [subscribersOnly, setSubscribersOnly] = useState(false);` and the same compact `min-h-[44px]` `"Subscribers Only"` toggle (`aria-pressed={subscribersOnly}`), submitting `visibility: subscribersOnly ? 'subscribers' : 'public'`.
4. **`apps/web/src/components/live/live-host-studio.tsx`:**
   - Remove `countryIso` (`94`, hardcoded `'TTO'`), `locationTag` (`93`), the `Caribbean Territory` `<select>` (`811-834`), the `Audience Access Level` `<select>` (`836-847`), and the `Location / Island Tag` input (`849-858`).
   - Replace `accessLevel` state (`92`) with `const [subscribersOnly, setSubscribersOnly] = useState(false);`, pass `accessLevel: subscribersOnly ? 'subscribers' : 'public'` (omitting `countryIso` and `locationTag`) to `createLivestreamAction` (`378-384`), and render a compact `min-h-[44px]` `"Subscribers Only"` toggle cleanly in the stream setup card (remove `{locationTag}` pill in JSX around line `772` if `locationTag` is removed).

- [ ] **Step 4: Run targeted web tests & typecheck (GREEN)**

Run: `pnpm.cmd exec vitest run tests/unit/simplified-posting-experience.test.ts tests/unit/composer-posting-reliability.test.ts tests/unit/post-composer-reliability.test.ts tests/cross-feature-composition.test.ts tests/unit/shorts-publishing.test.ts; pnpm.cmd --filter caribbean-web typecheck`
Expected: ALL 5 suites PASS cleanly; `caribbean-web` typecheck exits 0.

- [ ] **Step 5: Commit Task 2**

```powershell
git add apps/web/src/components/universal-composer.tsx apps/web/src/components/moments/story-creator-modal.tsx apps/web/src/components/shorts/create-short-modal.tsx apps/web/src/components/reels/create-reel-modal.tsx apps/web/src/components/live/live-host-studio.tsx tests/unit/simplified-posting-experience.test.ts
git commit -m "feat(composer): remove audience, All Caribbean, and General Stream selectors across web composers"
```

---

### Task 3: Simplify Mobile `CreateScreen`, Audit Codebase & Full Verification Gates

**Files:**
- Modify: `apps/mobile/src/screens/CreateScreen.tsx`
- Audit & Test: `tests/unit/simplified-posting-experience.test.ts`

**Interfaces:**
- Produces: Streamlined single-step `CreateScreen` mobile composer (`visibility: 'public'`, `location_name: null`, inline `#hashtag` extraction from text, zero `Location / Territory` chip strip or `Topics & Tags` box)

- [ ] **Step 1: Add failing mobile `CreateScreen` assertions to `tests/unit/simplified-posting-experience.test.ts` (RED)**

Add assertions checking that `apps/mobile/src/screens/CreateScreen.tsx` removes `useTerritories`, `Location / Territory`, `Topics & Tags`, and `countryChip`, extracts `#hashtags` inline from post content, and inserts `location_name: null`. Run `pnpm.cmd exec vitest run tests/unit/simplified-posting-experience.test.ts` and confirm RED.

- [ ] **Step 2: Simplify `CreateScreen.tsx`**

1. Remove `useTerritories` import (`17`) and hook (`29`), `country` state (`31`), `tags` state (`32`), `tagsInputRef` (`41`), and `setCountry('')` / `setTags('')` from `handleClose` (check lines `43-52`).
2. Inside `publishPost` (`147-159`), extract inline hashtags directly from `trimmedContent`:
   ```ts
   const extractedTags = Array.from(
     new Set(
       Array.from(trimmedContent.matchAll(/#([A-Za-z0-9_\u00C0-\u024F]{1,60})/g)).map((m) =>
         m[1].toLowerCase()
       )
     )
   );
   ```
   Pass `cultural_tags: extractedTags` and `location_name: null`.
3. Remove the `Location / Territory` label + `countryScroll` horizontal chip strip (`415-450`), the `Topics & Tags (Optional)` label + `tagInput` (`452-461`), and unused `countryScroll` / `countryChip*` / `countryText*` / `optionalTag` / `labelRow` styles (preserving `tagInput` style if still used by `photoUrlInput` on line `378`!).

- [ ] **Step 3: Run full repository audit for leftover complex posting UI**

Verify with `Select-String` across `apps/` and `packages/` that zero creation UIs contain `"General Stream"`, `"All Caribbean"` in composer/modal dropdowns, `"Caribbean Wide / All Islands"`, `"Public (All Caribbean & Diaspora)"`, `#audience-select`, `#country-select`, or `#community-select`.

- [ ] **Step 4: Run Full Verification Gates (All Post-Final-Edit)**

1. `pnpm.cmd exec vitest run tests/unit/simplified-posting-experience.test.ts tests/unit/composer-posting-reliability.test.ts tests/unit/post-composer-reliability.test.ts tests/composer-draft-manager.test.ts tests/unit/publishing-draft-lifecycle.test.ts tests/unit/mobile-ugc-safety-compliance.test.ts tests/unit/mobile-hardening.test.ts tests/unit/mobile-screen-parity.test.ts tests/unit/moderation-actions-and-appeals.test.ts tests/unit/feed-2.0-mobile-first-architecture.test.ts`
2. `pnpm.cmd run typecheck` (`31/31` packages must exit 0)
3. `node scripts/audit-zero-mock.js`
4. `pnpm.cmd run test:unit` (verify all suites except the known pre-existing `ENGINEERING_CHANGELOG.md` prohibited-reference gate pass)
5. `pnpm.cmd run check:prohibited` (verify zero new violations)

- [ ] **Step 5: Commit Task 3**

```powershell
git add apps/mobile/src/screens/CreateScreen.tsx tests/unit/simplified-posting-experience.test.ts
git commit -m "feat(mobile-composer): streamline CreateScreen to single-step public posting with inline hashtags"
```
