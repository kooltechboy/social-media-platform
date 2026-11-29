# Sub-Project 2: Simplified Mainstream Posting Experience — Design Specification

**Author:** Antigravity Engineering Agent  
**Date:** 2026-11-29  
**Branch:** `main`  
**Status:** Draft — Pending User Review  
**Governing Rules:** `AGENTS.md` (Mandates 1, 5, 6, 8, 10), `DESIGN-SYSTEM.md`, `ponytail` ("The best code is the code you never wrote")

---

## 1. Overview & Problem Statement

Posting on TUKUBI currently introduces unnecessary friction compared to mainstream social platforms (X, Instagram, Threads). Across web and mobile creation surfaces, users are confronted with overlapping audience, region, and stream selectors:

1. **Web `UniversalComposer` ([universal-composer.tsx](file:///c:/Users/Owner/Desktop/social%20media%20platform/apps/web/src/components/universal-composer.tsx)):**
   - `#audience-select` forcing a choice between `Everyone`, `Friends`, `Local`, `Caribbean`, and `Diaspora` (`AudienceSelection`)
   - `#country-select` forcing an island target choice starting with `All Caribbean`
   - `#community-select` forcing a stream choice starting with `General Stream`
   - Unnecessary client Supabase queries (`countries` and `community_members`) mounted purely to populate those dropdowns, plus draft persistence storing removed selector fields
2. **Creator Modals (`StoryCreatorModal`, `CreateShortModal`, `CreateReelModal`, `LiveHostStudio`):**
   - `StoryCreatorModal` exposes `Everyone / Friends Only / Close Friends`
   - `CreateShortModal` exposes `Caribbean Wide / All Islands` country selector and a 3-button `Public / Followers / Subscribers` grid
   - `CreateReelModal` exposes a 3-button `Public / Followers / Subscribers` grid
   - `LiveHostStudio` exposes `Caribbean Territory` (`countryIso`), `Audience Access Level` (`Public (All Caribbean & Diaspora) / Followers Only / Paid Subscribers Only`), and `Location / Island Tag`
3. **Mobile `CreateScreen` ([CreateScreen.tsx](file:///c:/Users/Owner/Desktop/social%20media%20platform/apps/mobile/src/screens/CreateScreen.tsx)):**
   - Displays a scrolling `Location / Territory` chip strip and a separate `Topics & Tags` box above the fold instead of a fast, single-step composer
4. **Silent Privacy Leakage in `createPostAction` ([actions.ts](file:///c:/Users/Owner/Desktop/social%20media%20platform/apps/web/src/lib/social/actions.ts#L422-L432)):**
   - When `country_id` is omitted, `createPostAction` silently reads `profiles.current_country_id` / `origin_country_id` and stamps it onto the post, contradicting `AGENTS.md` Rule #8 (*Location/cultural identity is optional and private by default*).

---

## 2. Design Principles & Scope Boundary

### Core Rule
**Posting should be 1 step: type (or attach media/poll/product/event/relief) → tap Post.**

### In Scope (Posting & Creation Flows)
- Remove all audience (`Everyone / Friends / Local / Caribbean / Diaspora`), region/country (`All Caribbean` / `Caribbean Wide / All Islands`), and stream (`General Stream`) pickers from web and mobile creation components.
- Replace multi-way `Public / Followers / Subscribers` pickers on creator media tools (`CreateShortModal`, `CreateReelModal`, `LiveHostStudio`) with a single optional **`Subscribers Only`** toggle (off by default = `Public`), gated/clean for creator exclusive content.
- Keep `defaultCommunityId` working automatically without any selector dropdown when composing inside a Community page (`/communities/[slug]`).
- Extract inline `#hashtags` from post text rather than requiring separate tag fields on mobile.
- Remove silent `profiles` country inference in `createPostAction` so posts default cleanly to `visibility = 'public'` and `country_id = null`.

### Explicitly Out of Scope (Preserved Intact)
- Discovery, browsing, and read-side filters: `Explore` territory cards (`/explore`, `/caribbean`, `ExploreScreen`), feed filter tabs (`feed-stream.tsx`, `FeedsScreen`), Marketplace territory filters, and Diaspora Ads Manager audience targeting.
- Account-level interaction/messaging privacy preferences in Settings and Profile Edit (`Who can message you`, `Who can reply/interact`).
- Page/Business identity switcher (`Publishing as`) when a user explicitly manages a Business/Page/Community entity.

---

## 3. Component & Backend Architecture

### 3.1 Web Main Composer & Drafts
- **`apps/web/src/components/universal-composer.tsx`:**
  - Remove `AudienceSelection` type, `audience` state, `selectedCountryId` state, `selectedCommunityId` picker state, `allCountries` / `userCommunities` state and their mount `useEffect` Supabase queries (`countries`, `community_members`).
  - Delete `#audience-select`, `#country-select` (`All Caribbean`), and `#community-select` (`General Stream`) from JSX.
  - Keep `defaultCommunityId` (bound automatically when inside `/communities/[slug]`) and render at most a compact static badge (`"Posting in Community"`) when `defaultCommunityId` is provided — zero interactive destination dropdowns.
  - Keep `defaultCountryId` purely as an optional hidden passthrough prop for dedicated portal callers; otherwise send `visibility = 'public'` and `hashtags` parsed cleanly from content, with zero synthetic `'friends'` / `'local'` / `'caribbean'` / `'diaspora'` tag injection.
- **`apps/web/src/lib/social/draft-manager.ts`:**
  - Remove `audience`, `selectedCountryId`, and `selectedCommunityId` from `ComposerDraftData` (safely ignoring any stale properties when reading older persisted `localStorage` drafts).

### 3.2 Web Creator Modals (Stories, Shorts, Reels, Live)
- **`apps/web/src/components/moments/story-creator-modal.tsx`:**
  - Remove the `<select>` (`Everyone / Friends Only / Close Friends`) and hardcode story creation to `audienceMode: 'public'`.
- **`apps/web/src/components/shorts/create-short-modal.tsx`:**
  - Remove `selectedCountry`, the `CARIBBEAN_COUNTRIES` (`Caribbean Wide / All Islands`) select, and the 3-button `Public / Followers / Subscribers` grid.
  - Add a compact accessible `"Subscribers Only"` toggle (`min-h-[44px]`, `aria-pressed`) that maps to `visibility: subscribersOnly ? 'subscribers' : 'public'` (default `false` → `'public'`).
- **`apps/web/src/components/reels/create-reel-modal.tsx`:**
  - Replace the 3-button `Public / Followers / Subscribers` grid with the same clean `"Subscribers Only"` toggle (`visibility: subscribersOnly ? 'subscribers' : 'public'`, default `'public'`).
- **`apps/web/src/components/live/live-host-studio.tsx`:**
  - Remove the `Caribbean Territory` `<select>`, the `Location / Island Tag` input, and the 3-option `Audience Access Level` (`Public (All Caribbean & Diaspora)` / `Followers Only` / `Paid Subscribers Only`) `<select>` (as well as the hardcoded `countryIso` `'TTO'` default state).
  - Replace access control with a compact `"Subscribers Only"` toggle (`accessLevel = subscribersOnly ? 'subscribers' : 'public'`, default `'public'`) and keep `createLivestreamAction`'s `countryIso`/`locationTag` optional/omitted cleanly.

### 3.3 Mobile Create Screen
- **`apps/mobile/src/screens/CreateScreen.tsx`:**
  - Remove `useTerritories`, `country` state, the horizontal scrolling `Location / Territory` chip selector, and the separate `Topics & Tags` `TextInput`.
  - Keep the streamlined Midnight Reef composer: multi-line text input, photo picker (`uploadMedia` via `media-quarantine`), UGC Terms & `screenMobilePublishText` safety gate, and `Post` button.
  - Extract inline `#hashtags` (`TRIMMED_CONTENT.match(/#([A-Za-z0-9_\u00C0-\u024F]{1,60})/g)`, Hermes-safe Latin+accented subset matching `CreateScreen.tsx:27`) cleanly for `cultural_tags` and insert `location_name: null`.

### 3.4 Server Action Defaults & Privacy (`apps/web/src/lib/social/actions.ts`)
- Remove lines `422-432` in `createPostAction` that query `profiles.current_country_id` and `origin_country_id` when `country_id` is omitted. If `country_id` is not explicitly submitted, insert `country_id: null`.
- Keep backward-compatible `formData.get('visibility')` handling defaulting to `'public'`, and `community_id` handling when `defaultCommunityId` is provided from Community pages.
- Audit all remaining occurrences of `"All Caribbean"` (in posting contexts), `"General Stream"`, `"Caribbean Wide / All Islands"`, and `"Public (All Caribbean & Diaspora)"` across `apps/` and `packages/` so none remain in creation UIs.

---

## 4. Verification & Migration Impact

- **Database Impact:** Zero DDL changes required. Existing nullable `posts.country_id`, `posts.community_id`, and `posts.visibility` columns already support `country_id = null`, `community_id = null`, and `visibility = 'public'`.
- **Tests to Update & Add:**
  - Update [composer-posting-reliability.test.ts](file:///c:/Users/Owner/Desktop/social%20media%20platform/tests/unit/composer-posting-reliability.test.ts) and [post-composer-reliability.test.ts](file:///c:/Users/Owner/Desktop/social%20media%20platform/tests/post-composer-reliability.test.ts) to match the cleaned `ComposerDraftData` interface (removing `audience`, `selectedCountryId`, and `selectedCommunityId`).
  - Audit and update [native-media-and-feed-subsystems.test.ts](file:///c:/Users/Owner/Desktop/social%20media%20platform/tests/unit/native-media-and-feed-subsystems.test.ts) if needed (ensure feed query tests remain valid while creation tests verify no profile country leakage).
  - Add a comprehensive Vitest suite (`tests/unit/simplified-posting-experience.test.ts`) verifying:
    1. Zero `#audience-select`, `#country-select`, `#community-select`, `AudienceSelection`, `"General Stream"`, `"All Caribbean"`, `"Caribbean Wide / All Islands"`, or `"Public (All Caribbean & Diaspora)"` in posting UI components (`UniversalComposer`, `StoryCreatorModal`, `CreateShortModal`, `CreateReelModal`, `LiveHostStudio`, `CreateScreen`).
    2. `UniversalComposer` preserves invisible `defaultCommunityId` pass-through without a picker, and removes redundant `countries`/`community_members` mount queries.
    3. `CreateShortModal`, `CreateReelModal`, and `LiveHostStudio` expose a single `Subscribers Only` toggle defaulting to `'public'`.
    4. `createPostAction` defaults `visibility = 'public'` and `country_id = null` (never reading `profiles.current_country_id`/`origin_country_id`) when omitted.
    5. Mobile `CreateScreen` parses inline `#hashtags` cleanly without separate `Topics & Tags` or `Location / Territory` inputs.
- **Definition of Done Gates:**
  - `pnpm.cmd run typecheck` (`31/31` packages green)
  - `pnpm.cmd run test:unit` (all suites pass cleanly, excluding the pre-existing `ENGINEERING_CHANGELOG.md` prohibited-reference gate)
  - `node scripts/audit-zero-mock.js` (0 violations)
- **Rollback Plan:** Pure UI + Server Action simplification with zero schema migrations; `git revert` restores prior selectors immediately if needed.
