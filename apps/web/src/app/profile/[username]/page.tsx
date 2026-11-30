import React from 'react';
import {
  MapPin,
  Globe,
  Calendar,
  Settings,
  UserPlus,
  Briefcase,
  GraduationCap,
  Sparkles,
  Lock,
  Instagram,
  Twitter,
  Linkedin,
  Youtube,
  Facebook,
  Video,
  FileText,
  Pin,
  MessageSquare,
  Users,
  UserCheck,
  Building2,
  ArrowRight,
  Mic,
} from 'lucide-react';
import Link from 'next/link';
import { createSupabaseServerClient, getCurrentUser } from '../../../lib/supabase/server';
import FollowButton from '../../../components/follow-button';
import ProfileHeaderActions from '../../../components/profile-header-actions';
import UserAvatar from '../../../components/user-avatar';
import TukubiImage from '../../../components/ui/tukubi-image';
import TukubiGallery from '../../../components/media/tukubi-gallery';
import BlueStarBadge from '../../../components/blue-star-badge';
import OfficialBadge from '../../../components/official/official-badge';
import type { ProfileData } from '../../../components/profile-edit-modal';
import { RecognitionService } from '../../../lib/recognition/recognition-service';
import FounderBadge from '../../../components/recognition/founder-badge';
import ReputationIndicator from '../../../components/recognition/reputation-indicator';
import BadgePill from '../../../components/recognition/badge-pill';
import ProfileRecognitionTab from '../../../components/recognition/profile-recognition-tab';
import {
  getRelationshipBatchAction,
  fetchProfileFriendsAction,
} from '../../../lib/social/relationship-actions';
import FeedStream, { type FeedPostData } from '../../../components/feed-stream';
import { hydratePostsEngagement } from '@/lib/feed/hydrate-posts';
import { sanitizeProfileIdentity } from '../../../lib/profile/privacy-sanitizer';
import { ProfileIdentityCard } from '../../../components/profile/profile-identity-card';
import { ProfileEmptyState } from '../../../components/profile/profile-empty-state';

export const dynamic = 'force-dynamic';

interface ProfileCountRow {
  followers_count: number;
  following_count: number;
  posts_count: number;
  likes_received_count: number;
  friends_count?: number;
}

interface PostRow {
  id: string;
  content: string | null;
  created_at: string;
  media_urls?: string[] | null;
  is_pinned?: boolean;
  is_official?: boolean;
  official_content_type?: string;
}

function relativeTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

function formatJoinDate(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
  } catch {
    return 'Recently';
  }
}

export default async function ProfilePage({
  params,
  searchParams,
}: {
  params: Promise<{ username: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const { username } = await params;
  const { tab = 'posts' } = await searchParams;
  const decodedParam = decodeURIComponent(username || '').trim();

  const [currentUser, supabase] = await Promise.all([
    getCurrentUser(),
    createSupabaseServerClient(),
  ]);

  if (!supabase) {
    return (
      <div className="min-h-screen bg-transparent text-brand-sandstone flex items-center justify-center p-6">
        <div className="bg-brand-dusk/70 border border-slate-800 rounded-3xl p-8 text-center max-w-sm">
          <p className="text-sm text-brand-sandstone/60">Database service temporarily unavailable.</p>
        </div>
      </div>
    );
  }

  // 1. Look up by case-insensitive username first
  let { data: profile } = await supabase
    .from('profiles')
    .select('*')
    .ilike('username', decodedParam)
    .maybeSingle();

  // 2. Fallback lookup by UUID if param matches UUID pattern
  if (!profile && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(decodedParam)) {
    const { data: profileById } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', decodedParam)
      .maybeSingle();
    profile = profileById;
  }

  if (!profile) {
    return (
      <div className="min-h-screen bg-transparent text-brand-sandstone flex items-center justify-center p-6">
        <div className="bg-brand-dusk/80 border border-slate-800 rounded-3xl p-8 text-center max-w-md space-y-4">
          <div className="w-16 h-16 rounded-full bg-brand-sunriseCoral/20 text-brand-sunriseCoral border border-brand-sunriseCoral/30 flex items-center justify-center mx-auto text-2xl font-black">
            🌴
          </div>
          <h2 className="text-lg font-black text-brand-sandstone">Member Profile Not Found</h2>
          <p className="text-xs text-brand-sandstone/60 leading-relaxed">
            The profile &quot;@{decodedParam}&quot; could not be located on the Tukubi Network. The username may have changed or the profile may have been removed.
          </p>
          <div className="pt-2 flex items-center justify-center gap-3">
            <Link
              href="/"
              className="bg-brand-dusk hover:bg-slate-800 text-slate-300 text-xs font-bold px-4 py-2 rounded-xl border border-slate-700 transition-colors"
            >
              Return Home
            </Link>
            <Link
              href="/search"
              className="bg-brand-caribbeanSea hover:bg-brand-caribbeanSea text-slate-950 text-xs font-black px-4 py-2 rounded-xl transition-colors"
            >
              Search TUKUBI
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const profileData = profile as unknown as ProfileData & {
    created_at: string;
    is_verified?: boolean;
    is_official?: boolean;
    is_system_account?: boolean;
    verification_category?: string | null;
    verification_source?: string | null;
    is_private?: boolean;
    profile_visibility?: 'public' | 'followers' | 'private';
  };

  const isOwnProfile = currentUser?.id === profileData.id;

  // Evaluate viewer relationship first so approved followers can view follower-visible profiles
  const relationshipBatch =
    currentUser && !isOwnProfile
      ? await getRelationshipBatchAction([profileData.id])
      : ({} as Record<string, any>);

  const viewerRelationship = relationshipBatch[profileData.id] || {
    state: 'none',
    isFollowing: false,
    isFollower: false,
    friendshipStatus: 'none',
    isBlocked: false,
  };
  const isFollowing = !!viewerRelationship.isFollowing || viewerRelationship.friendshipStatus === 'friends';

  // Privacy barrier: if profile is private (or followers-only and viewer is not a follower) and viewer is not the owner
  const isBlockedByVisibility =
    !isOwnProfile &&
    (profileData.profile_visibility === 'private' ||
      ((profileData.is_private || profileData.profile_visibility === 'followers') && !isFollowing));

  if (isBlockedByVisibility) {
    return (
      <div className="min-h-screen bg-transparent text-brand-sandstone flex items-center justify-center p-6">
        <div className="bg-brand-dusk/80 border border-slate-800 rounded-3xl p-8 text-center max-w-md space-y-4">
          <div className="w-16 h-16 rounded-full bg-amber-500/20 text-amber-400 border border-amber-500/30 flex items-center justify-center mx-auto text-2xl font-black">
            <Lock className="w-8 h-8" />
          </div>
          <h2 className="text-lg font-black text-brand-sandstone">Private Account</h2>
          <p className="text-xs text-brand-sandstone/60 leading-relaxed">
            @{profileData.username}&apos;s profile is set to private. Only approved followers can view their posts and details.
          </p>
          <Link
            href="/"
            className="inline-block bg-brand-dusk hover:bg-slate-800 text-slate-300 text-xs font-bold px-5 py-2 rounded-xl border border-slate-700 transition-colors"
          >
            Return to Home
          </Link>
        </div>
      </div>
    );
  }

  // Fetch real counts, posts, and recognition in parallel
  const isOfficialTukubi = profileData.username.toLowerCase() === 'tukubi';
  const recognitionService = new RecognitionService(supabase);
  const [countsResult, postsResult, recognition, friendsResult, pagesResult, communitiesResult, podcastsResult, identityResult] = await Promise.all([
    supabase
      .from('profile_counts')
      .select('followers_count, following_count, posts_count, likes_received_count, friends_count')
      .eq('profile_id', profileData.id)
      .maybeSingle(),
    supabase
      .from('posts')
      .select('id, author_id, page_id, publisher_type, content, created_at, media_urls, cultural_tags, likes_count, comments_count, shares_count, is_pinned, is_official, official_content_type, post_status, profiles:profiles!posts_author_id_fkey(display_name, username, avatar_url, is_verified)')
      .eq('author_id', profileData.id)
      .is('page_id', null)
      .or('post_status.is.null,post_status.eq.published')
      .order('is_pinned', { ascending: false, nullsFirst: false })
      .order('created_at', { ascending: false })
      .limit(20),
    recognitionService.getProfileRecognition(profileData.id),
    tab === 'friends' && !isOfficialTukubi
      ? fetchProfileFriendsAction(profileData.id)
      : Promise.resolve(null),
    supabase
      .from('businesses')
      .select('id, name, slug, avatar_url, category, is_verified, page_type, description')
      .eq('owner_id', profileData.id)
      .limit(12),
    supabase
      .from('community_members')
      .select('community_id, communities(id, name, slug, member_count, country_iso, description)')
      .eq('profile_id', profileData.id)
      .eq('membership_status', 'active')
      .limit(12),
    supabase
      .from('podcasts')
      .select('id, title, subtitle, slug, description, category, follower_count, cover_path')
      .eq('creator_id', profileData.id)
      .limit(12),
    supabase
      .from('profile_identity')
      .select('*')
      .eq('profile_id', profileData.id)
      .maybeSingle(),
  ]);

  const sanitizedIdentity = sanitizeProfileIdentity(
    identityResult?.data,
    currentUser?.id,
    profileData.id
  );

  const userPages = pagesResult?.data ?? [];
  const userCommunities = ((communitiesResult?.data ?? []) as any[])
    .map((c: any) => c.communities)
    .filter(Boolean);
  const userPodcasts = (podcastsResult?.data ?? []) as any[];

  const rawPosts = postsResult.data ?? [];
  let posts: FeedPostData[] = rawPosts.length > 0
    ? await hydratePostsEngagement(rawPosts, supabase, { currentUserId: currentUser?.id })
    : [];

  // Guarantee official launch post appears on @tukubi profile if present in database
  if (posts.length === 0 && profileData.username.toLowerCase() === 'tukubi') {
    const { data: dbOfficialPost } = await supabase
      .from('posts')
      .select(`
        id, author_id, content, created_at, media_urls, cultural_tags, likes_count, comments_count, shares_count,
        visibility, post_status, scheduled_at, is_official, official_content_type, is_pinned,
        profiles:profiles!posts_author_id_fkey(id, display_name, username, avatar_url, is_verified, is_official)
      `)
      .eq('id', 'd23f3e75-0dfa-47c6-8df9-2c0fa299d7ff')
      .maybeSingle();

    if (dbOfficialPost) {
      posts = await hydratePostsEngagement([dbOfficialPost], supabase, { currentUserId: currentUser?.id });
    }
  }

  const counts = (countsResult.data as ProfileCountRow | null) || {
    followers_count: 0,
    following_count: 0,
    posts_count: posts.length,
    likes_received_count: 0,
    friends_count: 0,
  };

  // Privacy filters for visitor view
  const canViewDob =
    isOwnProfile ||
    profileData.dob_visibility === 'public' ||
    (profileData.dob_visibility === 'followers' && isFollowing);
  const canViewAddress =
    isOwnProfile ||
    profileData.address_visibility === 'public' ||
    (profileData.address_visibility === 'followers' && isFollowing);
  const canViewRelationship =
    isOwnProfile ||
    profileData.relationship_visibility === 'public' ||
    (profileData.relationship_visibility === 'followers' && isFollowing);

  const social = profileData.social_links || {};
  const hasSocialLinks = Object.keys(social).some((k) => !!social[k]);

  const locationDisplay = [profileData.city, profileData.island, profileData.country]
    .filter(Boolean)
    .join(', ');

  const coverUrl = profileData.cover_url || profileData.banner_url || (isOfficialTukubi ? '/backgrounds/caribbean-blue-hour.jpg' : null);
  const avatarUrl = profileData.avatar_url || (isOfficialTukubi ? '/brand/tukubi-emblem.png' : null);

  return (
    <div className="min-h-screen bg-transparent text-brand-sandstone pb-12">
      {/* Top sticky app header */}
      <header className="sticky shell-sticky-below-header z-30 surface-header backdrop-blur-xl border-b border-white/15 px-4 sm:px-6 py-3.5 flex items-center justify-between gap-4 shadow-xl">
        <div className="flex items-center gap-3">
          <Link
            href="/"
            className="flex items-center gap-1.5 text-brand-sandstone/70 hover:text-white text-xs md:text-sm font-bold transition-colors min-h-[38px] md:min-h-[42px] px-2.5 py-1.5"
          >
            ← Back
          </Link>
          <span className="text-white/20">|</span>
          <span className="text-xs sm:text-sm md:text-base font-black text-white truncate max-w-[200px] sm:max-w-md">
            {profileData.display_name}
          </span>
        </div>

        <div className="flex items-center gap-2.5">
          <ProfileHeaderActions
            targetUserId={profileData.id}
            username={profileData.username}
            isOwnProfile={isOwnProfile}
            isAuthenticated={!!currentUser}
            profileData={profileData}
            initialRelationship={viewerRelationship}
          />
          {isOwnProfile && (
            <Link
              href="/settings"
              aria-label="Account Settings"
              className="p-2.5 text-brand-sandstone/80 hover:text-white rounded-xl hover:bg-white/10 border border-white/15 transition-colors min-h-[40px] min-w-[40px] md:min-h-[44px] md:min-w-[44px] flex items-center justify-center"
            >
              <Settings className="w-4 h-4 md:w-5 md:h-5" />
            </Link>
          )}
        </div>
      </header>

      <main className="max-w-5xl 3xl:max-w-6xl mx-auto w-full py-2 sm:py-4 space-y-6">
        {/* Profile Card Header */}
        <section className="surface-card border border-white/15 rounded-3xl overflow-hidden shadow-2xl">
          {/* Cover Banner — High-Resolution Responsive Container */}
          <div className="h-44 sm:h-56 md:h-64 lg:h-72 relative w-full overflow-hidden bg-gradient-to-r from-sky-950 via-slate-900 to-amber-950/40">
            {coverUrl ? (
              <>
                <TukubiImage
                  src={coverUrl}
                  alt={`${profileData.display_name}'s cover`}
                  fill
                  priority
                  sizes="100vw"
                  objectFit="cover"
                  objectPosition="center"
                  className="w-full h-full"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-transparent to-black/30 pointer-events-none" />
              </>
            ) : (
              <div className="w-full h-full bg-gradient-to-tr from-slate-950 via-slate-900 to-slate-950" />
            )}
          </div>

          {/* Profile Meta & Actions */}
          <div className="p-6 sm:p-8 -mt-16 sm:-mt-20 relative">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-5">
              <div className="flex flex-col sm:flex-row items-start sm:items-end gap-5">
                <UserAvatar
                  src={avatarUrl}
                  name={profileData.display_name}
                  size="2xl"
                  className="ring-4 ring-slate-950 shadow-2xl shrink-0"
                />

                <div className="space-y-2">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <h1 className="text-2xl sm:text-3xl md:text-4xl lg:text-5xl font-black text-white tracking-tight flex items-center gap-2.5">
                      <span>{profileData.display_name}</span>
                      {isOfficialTukubi ? (
                        <OfficialBadge
                          size="md"
                          showLabel={true}
                          label="Official TUKUBI"
                        />
                      ) : profileData.is_official || profileData.is_system_account ? (
                        <OfficialBadge
                          size="md"
                          showLabel={true}
                          label="Official Platform"
                        />
                      ) : profileData.is_verified ? (
                        <BlueStarBadge
                          size="md"
                          category={profileData.verification_category || profileData.account_type}
                        />
                      ) : null}
                    </h1>

                    {recognition.founder.is_founder && (
                      <FounderBadge founder={recognition.founder} size="sm" />
                    )}

                    {profileData.account_type && profileData.account_type !== 'personal' && (
                      <span className="text-[10px] md:text-xs px-2.5 md:px-3 py-0.5 md:py-1 rounded-full bg-[#0EA5E9]/12 text-[#0EA5E9] border border-[#0EA5E9]/25 font-black uppercase tracking-wider">
                        {profileData.account_type}
                      </span>
                    )}

                    {!isOfficialTukubi && (
                      <ReputationIndicator reputation={recognition.reputation} size="sm" />
                    )}
                  </div>

                  <div className="flex items-center gap-2.5 flex-wrap">
                    <p className="text-sm sm:text-base md:text-lg font-bold text-brand-sandstone/80">
                      @{profileData.username}
                      {profileData.pronouns && (
                        <span className="ml-2 text-xs md:text-sm text-brand-sandstone/50">({profileData.pronouns})</span>
                      )}
                    </p>
                    {/* Top 2 featured badges preview */}
                    {recognition.badges.slice(0, 2).map((b) => (
                      <BadgePill key={b.id} badge={b} size="sm" />
                    ))}
                  </div>

                  {isOfficialTukubi && (
                    <div className="pt-1 text-xs sm:text-sm md:text-base text-[#00C2A8] font-bold tracking-wide">
                      The Caribbean Connected. Born in the Caribbean. Built for the World.
                    </div>
                  )}
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex items-center gap-3 pt-2 sm:pt-0 self-stretch sm:self-auto justify-end">
                <ProfileHeaderActions
                  targetUserId={profileData.id}
                  username={profileData.username}
                  isOwnProfile={isOwnProfile}
                  isAuthenticated={!!currentUser}
                  isOfficial={isOfficialTukubi || !!profileData.is_official}
                  initialRelationship={viewerRelationship}
                  profileData={profileData}
                />
                <noscript>
                  <Link
                    href={`/messages?u=${encodeURIComponent(profileData.username)}`}
                    className="hidden"
                  >
                    Message
                  </Link>
                </noscript>
              </div>
            </div>

            {/* Bio */}
            {profileData.bio ? (
              <p className="text-sm sm:text-base md:text-[17px] text-brand-sandstone/90 mt-5 leading-relaxed md:leading-[1.6] max-w-2xl whitespace-pre-wrap font-normal">
                {profileData.bio}
              </p>
            ) : isOwnProfile ? (
              <p className="text-xs sm:text-sm md:text-base text-brand-sandstone/50 italic mt-4">
                No bio added yet. Click &quot;Edit Profile&quot; to tell your Caribbean story.
              </p>
            ) : null}

            {/* Sub-meta tags (Location, Website, Join Date) */}
            <div className="mt-5 flex flex-wrap items-center gap-y-2.5 gap-x-6 text-xs sm:text-sm md:text-base text-brand-sandstone/75 font-medium">
              {locationDisplay && (
                <span className="flex items-center gap-2 text-[#E8EDF5] font-medium">
                  <MapPin className="w-4 h-4 md:w-4.5 md:h-4.5 text-[#00C2A8] shrink-0" />
                  <span>{locationDisplay}</span>
                </span>
              )}

              {profileData.website && (
                <a
                  href={profileData.website}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-2 text-[#0EA5E9] hover:underline font-semibold"
                >
                  <Globe className="w-4 h-4 md:w-4.5 md:h-4.5 text-[#00C2A8] shrink-0" />
                  <span>{profileData.website.replace(/^https?:\/\//, '')}</span>
                </a>
              )}

              <span className="flex items-center gap-2 text-brand-sandstone/60">
                <Calendar className="w-4 h-4 md:w-4.5 md:h-4.5 text-brand-sandstone/60 shrink-0" />
                <span>Joined {formatJoinDate(profileData.created_at)}</span>
              </span>
            </div>

            {/* Real Statistics Counters */}
            <div className="mt-6 pt-5 border-t border-white/10 flex items-center gap-6 sm:gap-8 md:gap-10 text-sm sm:text-base md:text-lg flex-wrap">
              <Link href={`/profile/${profileData.username}?tab=posts`} className="hover:text-white transition-colors">
                <strong className="text-white font-black text-base sm:text-lg md:text-2xl">{counts.posts_count.toLocaleString()}</strong>{' '}
                <span className="text-brand-sandstone/70 md:text-base">Posts</span>
              </Link>
              {!isOfficialTukubi && (
                <Link href={`/profile/${profileData.username}?tab=friends`} className="hover:text-white transition-colors">
                  <strong className="text-white font-black text-base sm:text-lg md:text-2xl">{(counts.friends_count || 0).toLocaleString()}</strong>{' '}
                  <span className="text-brand-sandstone/70 md:text-base">Friends</span>
                </Link>
              )}
              <span>
                <strong className="text-white font-black text-base sm:text-lg md:text-2xl">{counts.followers_count.toLocaleString()}</strong>{' '}
                <span className="text-brand-sandstone/70 md:text-base">Followers</span>
              </span>
              <span>
                <strong className="text-white font-black text-base sm:text-lg md:text-2xl">{counts.following_count.toLocaleString()}</strong>{' '}
                <span className="text-brand-sandstone/70 md:text-base">Following</span>
              </span>
            </div>

            {/* Cultural Identity & Passport Card */}
            <div className="mt-6">
              <ProfileIdentityCard
                displayName={profileData.display_name}
                username={profileData.username}
                bio={profileData.bio}
                avatarUrl={avatarUrl}
                accountType={profileData.account_type || 'personal'}
                identity={sanitizedIdentity}
                isOwnProfile={isOwnProfile}
                isVerified={profileData.is_verified}
                isOfficial={profileData.is_official}
              />
            </div>
          </div>
        </section>

        {/* Tab Navigation */}
        <nav
          className="flex border-b border-white/15 gap-8 text-sm md:text-base font-black overflow-x-auto scrollbar-none"
          aria-label="Profile navigation"
          role="tablist"
        >
          <Link
            href={`/profile/${profileData.username}?tab=posts`}
            role="tab"
            aria-selected={tab === 'posts'}
            className={`pb-3.5 md:pb-4 border-b-2 transition-all min-h-[44px] md:min-h-[48px] flex items-center whitespace-nowrap ${
              tab === 'posts'
                ? 'border-orange-500 text-orange-400 font-black'
                : 'border-transparent text-brand-sandstone/70 hover:text-white'
            }`}
          >
            Posts ({posts.length})
          </Link>
          <Link
            href={`/profile/${profileData.username}?tab=about`}
            role="tab"
            aria-selected={tab === 'about'}
            className={`pb-3.5 md:pb-4 border-b-2 transition-all min-h-[44px] md:min-h-[48px] flex items-center whitespace-nowrap ${
              tab === 'about'
                ? 'border-orange-500 text-orange-400 font-black'
                : 'border-transparent text-brand-sandstone/70 hover:text-white'
            }`}
          >
            About
          </Link>
          {!isOfficialTukubi && (
            <Link
              href={`/profile/${profileData.username}?tab=friends`}
              role="tab"
              aria-selected={tab === 'friends'}
              className={`pb-3.5 md:pb-4 border-b-2 transition-all flex items-center gap-2 min-h-[44px] md:min-h-[48px] whitespace-nowrap ${
                tab === 'friends'
                  ? 'border-emerald-500 text-emerald-400 font-black'
                  : 'border-transparent text-brand-sandstone/70 hover:text-white'
              }`}
            >
              <span>Friends</span>
              <span className="text-[10px] md:text-xs px-2 md:px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-mono font-bold border border-emerald-500/30">
                {counts.friends_count || 0}
              </span>
            </Link>
          )}
          <Link
            href={`/profile/${profileData.username}?tab=recognition`}
            role="tab"
            aria-selected={tab === 'recognition'}
            className={`pb-3.5 md:pb-4 border-b-2 transition-all flex items-center gap-2 min-h-[44px] md:min-h-[48px] whitespace-nowrap ${
              tab === 'recognition'
                ? 'border-amber-400 text-amber-300 font-black'
                : 'border-transparent text-brand-sandstone/70 hover:text-white'
            }`}
          >
            <span>Recognition</span>
            <span className="text-[10px] md:text-xs px-2 md:px-2.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 font-mono font-bold border border-amber-500/30">
              {recognition.badges.length + (recognition.founder.is_founder ? 1 : 0)}
            </span>
          </Link>
          {userPages.length > 0 && (
            <Link
              href={`/profile/${profileData.username}?tab=pages`}
              role="tab"
              aria-selected={tab === 'pages'}
              className={`pb-3.5 md:pb-4 border-b-2 transition-all flex items-center gap-2 min-h-[44px] md:min-h-[48px] whitespace-nowrap ${
                tab === 'pages'
                  ? 'border-brand-caribbeanSea text-brand-caribbeanSea font-black'
                  : 'border-transparent text-brand-sandstone/70 hover:text-white'
              }`}
            >
              <span>Pages</span>
              <span className="text-[10px] md:text-xs px-2 md:px-2.5 py-0.5 rounded-full bg-cyan-500/20 text-cyan-300 font-mono font-bold border border-cyan-500/30">
                {userPages.length}
              </span>
            </Link>
          )}
          {userCommunities.length > 0 && (
            <Link
              href={`/profile/${profileData.username}?tab=communities`}
              role="tab"
              aria-selected={tab === 'communities'}
              className={`pb-3.5 md:pb-4 border-b-2 transition-all flex items-center gap-2 min-h-[44px] md:min-h-[48px] whitespace-nowrap ${
                tab === 'communities'
                  ? 'border-brand-sunriseCoral text-brand-sunriseCoral font-black'
                  : 'border-transparent text-brand-sandstone/70 hover:text-white'
              }`}
            >
              <span>Communities</span>
              <span className="text-[10px] md:text-xs px-2 md:px-2.5 py-0.5 rounded-full bg-rose-500/20 text-rose-300 font-mono font-bold border border-rose-500/30">
                {userCommunities.length}
              </span>
            </Link>
          )}
          {userPodcasts.length > 0 && (
            <Link
              href={`/profile/${profileData.username}?tab=podcasts`}
              role="tab"
              aria-selected={tab === 'podcasts'}
              className={`pb-3.5 md:pb-4 border-b-2 transition-all flex items-center gap-2 min-h-[44px] md:min-h-[48px] whitespace-nowrap ${
                tab === 'podcasts'
                  ? 'border-purple-500 text-purple-400 font-black'
                  : 'border-transparent text-brand-sandstone/70 hover:text-white'
              }`}
            >
              <span>Podcasts</span>
              <span className="text-[10px] md:text-xs px-2 md:px-2.5 py-0.5 rounded-full bg-purple-500/20 text-purple-300 font-mono font-bold border border-purple-500/30">
                {userPodcasts.length}
              </span>
            </Link>
          )}
        </nav>


        {/* TAB: ABOUT CONTENT */}
        {tab === 'about' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Professional & Career */}
            <section className="surface-card rounded-3xl p-6 sm:p-7 md:p-8 space-y-4 border border-white/15">
              <h3 className="text-xs md:text-sm font-black uppercase tracking-wider text-orange-400 flex items-center gap-2.5">
                <Briefcase className="w-4 h-4 md:w-5 md:h-5" /> Work &amp; Career
              </h3>

              {profileData.job_title || profileData.employer || profileData.industry ? (
                <div className="text-xs sm:text-sm md:text-base space-y-2.5 text-brand-sandstone/85 md:leading-relaxed">
                  {profileData.job_title && (
                    <p>
                      <span className="text-brand-sandstone/50 font-medium">Role:</span>{' '}
                      <span className="font-black text-white">{profileData.job_title}</span>
                    </p>
                  )}
                  {profileData.employer && (
                    <p>
                      <span className="text-brand-sandstone/50 font-medium">Company:</span>{' '}
                      <span className="text-white font-medium">{profileData.employer}</span>
                    </p>
                  )}
                  {profileData.industry && (
                    <p>
                      <span className="text-brand-sandstone/50 font-medium">Industry:</span>{' '}
                      <span className="text-white font-medium">{profileData.industry}</span>
                    </p>
                  )}
                  {profileData.professional_bio && (
                    <p className="pt-2 text-brand-sandstone/90 italic md:leading-[1.6]">{profileData.professional_bio}</p>
                  )}
                </div>
              ) : (
                <p className="text-xs sm:text-sm md:text-base text-brand-sandstone/50">
                  {isOwnProfile ? 'Add your work experience to connect with diaspora opportunities.' : 'No career information listed.'}
                </p>
              )}

              {/* Skills */}
              {profileData.skills && profileData.skills.length > 0 && (
                <div className="pt-4 border-t border-white/10">
                  <span className="text-xs md:text-sm font-black text-brand-sandstone/70 block mb-2.5 uppercase tracking-wider">Skills &amp; Expertise</span>
                  <div className="flex flex-wrap gap-2 md:gap-2.5">
                    {profileData.skills.map((skill, idx) => (
                      <span
                        key={idx}
                        className="text-xs md:text-sm font-bold bg-white/5 text-orange-300 px-3.5 py-1.5 md:py-2 rounded-xl border border-white/10"
                      >
                        {skill}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </section>

            {/* Education & Roots */}
            <section className="surface-card rounded-3xl p-6 sm:p-7 md:p-8 space-y-4 border border-white/15">
              <h3 className="text-xs md:text-sm font-black uppercase tracking-wider text-amber-400 flex items-center gap-2.5">
                <GraduationCap className="w-4 h-4 md:w-5 md:h-5" /> Education &amp; Background
              </h3>

              {profileData.education || profileData.school ? (
                <div className="text-xs sm:text-sm md:text-base space-y-2.5 text-brand-sandstone/85 md:leading-relaxed">
                  {profileData.education && (
                    <p>
                      <span className="text-brand-sandstone/50 font-medium">Degree:</span>{' '}
                      <span className="font-black text-white">{profileData.education}</span>
                    </p>
                  )}
                  {profileData.school && (
                    <p>
                      <span className="text-brand-sandstone/50 font-medium">Institution:</span>{' '}
                      <span className="text-white font-medium">{profileData.school}</span>
                    </p>
                  )}
                </div>
              ) : (
                <p className="text-xs sm:text-sm md:text-base text-brand-sandstone/50">
                  {isOwnProfile ? 'Add your education or academic background.' : 'No education listed.'}
                </p>
              )}

              {/* Personal Details (Privacy Filtered) */}
              <div className="pt-4 border-t border-white/10 space-y-2.5 text-xs sm:text-sm md:text-base">
                <span className="text-xs md:text-sm font-black text-brand-sandstone/70 block uppercase tracking-wider">Personal Information</span>

                {canViewRelationship && profileData.relationship_status && (
                  <p>
                    <span className="text-brand-sandstone/50 font-medium">Status:</span>{' '}
                    <span className="text-white font-medium">{profileData.relationship_status}</span>
                  </p>
                )}

                {profileData.gender && (
                  <p>
                    <span className="text-brand-sandstone/50 font-medium">Gender:</span>{' '}
                    <span className="text-white font-medium">{profileData.gender}</span>
                  </p>
                )}

                {canViewDob && profileData.date_of_birth && (
                  <p>
                    <span className="text-brand-sandstone/50 font-medium">Date of Birth:</span>{' '}
                    <span className="text-white font-medium">{profileData.date_of_birth}</span>
                  </p>
                )}

                {canViewAddress && profileData.address && (
                  <p>
                    <span className="text-brand-sandstone/50 font-medium">Address:</span>{' '}
                    <span className="text-white font-medium">{profileData.address}</span>
                  </p>
                )}
              </div>
            </section>

            {/* Social Links */}
            {hasSocialLinks && (
              <section className="surface-card rounded-3xl p-6 sm:p-7 md:p-8 space-y-4 md:col-span-2 border border-white/15">
                <h3 className="text-xs md:text-sm font-black uppercase tracking-wider text-orange-400 flex items-center gap-2.5">
                  <Sparkles className="w-4 h-4 md:w-5 md:h-5" /> Social &amp; Web Links
                </h3>
                <div className="flex flex-wrap gap-3 pt-1">
                  {social.instagram && (
                    <a
                      href={`https://instagram.com/${social.instagram}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-2 px-3.5 md:px-4 py-2 md:py-2.5 rounded-xl bg-pink-500/10 hover:bg-pink-500/20 text-pink-300 text-xs md:text-sm font-bold border border-pink-500/30 transition-colors min-h-[40px] md:min-h-[44px]"
                    >
                      <Instagram className="w-4 h-4 md:w-4.5 md:h-4.5" /> @{social.instagram}
                    </a>
                  )}
                  {social.twitter && (
                    <a
                      href={`https://x.com/${social.twitter}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-2 px-3.5 md:px-4 py-2 md:py-2.5 rounded-xl bg-sky-500/10 hover:bg-sky-500/20 text-sky-300 text-xs md:text-sm font-bold border border-sky-500/30 transition-colors min-h-[40px] md:min-h-[44px]"
                    >
                      <Twitter className="w-4 h-4 md:w-4.5 md:h-4.5" /> @{social.twitter}
                    </a>
                  )}
                  {social.tiktok && (
                    <a
                      href={`https://tiktok.com/@${social.tiktok}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-2 px-3.5 md:px-4 py-2 md:py-2.5 rounded-xl bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-300 text-xs md:text-sm font-bold border border-cyan-500/30 transition-colors min-h-[40px] md:min-h-[44px]"
                    >
                      <Video className="w-4 h-4 md:w-4.5 md:h-4.5" /> @{social.tiktok}
                    </a>
                  )}
                  {social.youtube && (
                    <a
                      href={social.youtube}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-2 px-3.5 md:px-4 py-2 md:py-2.5 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-300 text-xs md:text-sm font-bold border border-red-500/30 transition-colors min-h-[40px] md:min-h-[44px]"
                    >
                      <Youtube className="w-4 h-4 md:w-4.5 md:h-4.5" /> YouTube
                    </a>
                  )}
                  {social.linkedin && (
                    <a
                      href={social.linkedin}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-2 px-3.5 md:px-4 py-2 md:py-2.5 rounded-xl bg-blue-500/10 hover:bg-blue-500/20 text-blue-300 text-xs md:text-sm font-bold border border-blue-500/30 transition-colors min-h-[40px] md:min-h-[44px]"
                    >
                      <Linkedin className="w-4 h-4 md:w-4.5 md:h-4.5" /> LinkedIn
                    </a>
                  )}
                  {social.facebook && (
                    <a
                      href={social.facebook}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-2 px-3.5 md:px-4 py-2 md:py-2.5 rounded-xl bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-300 text-xs md:text-sm font-bold border border-indigo-500/30 transition-colors min-h-[40px] md:min-h-[44px]"
                    >
                      <Facebook className="w-4 h-4 md:w-4.5 md:h-4.5" /> Facebook
                    </a>
                  )}
                </div>
              </section>
            )}
          </div>
        )}

        {/* TAB: POSTS CONTENT */}
        {tab === 'posts' && (
          <section className="space-y-5">
            {posts.length === 0 ? (
              <div className="surface-card rounded-3xl p-6 text-center border border-white/10 max-w-lg mx-auto">
                <ProfileEmptyState tab="posts" isOwner={isOwnProfile} username={profileData.username} />
              </div>
            ) : (
              <FeedStream
                initialPosts={posts}
                currentUserId={currentUser?.id}
                mode="profile"
              />
            )}
          </section>
        )}

        {/* TAB: FRIENDS CONTENT */}
        {tab === 'friends' && !isOfficialTukubi && (
          <section className="space-y-6 animate-fadeIn">
            {friendsResult?.isRestricted ? (
              <div className="surface-card rounded-3xl p-10 text-center space-y-3 border border-white/15 bg-[#0B1424]/80 max-w-md mx-auto">
                <div className="w-14 h-14 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center mx-auto text-amber-400">
                  <Lock className="w-6 h-6" />
                </div>
                <h3 className="text-base font-extrabold text-white">Friends List is Private</h3>
                <p className="text-xs text-brand-sandstone/70 leading-relaxed">
                  This member keeps their friends list private.
                </p>
              </div>
            ) : friendsResult?.friends && friendsResult.friends.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {friendsResult.friends.map((friend) => (
                  <div
                    key={friend.id}
                    className="surface-card rounded-2xl p-4 sm:p-5 flex items-center justify-between gap-3 border border-white/10 bg-[#0B1424]/80 hover:border-brand-caribbeanSea/30 transition-all"
                  >
                    <Link
                      href={`/profile/${friend.username}`}
                      className="flex items-center gap-3 min-w-0 flex-1 group"
                    >
                      <UserAvatar
                        src={friend.avatarUrl}
                        name={friend.displayName}
                        size="md"
                        className="ring-2 ring-white/10 group-hover:ring-brand-caribbeanSea/50 transition-all shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <h4 className="text-sm font-extrabold text-white truncate group-hover:text-brand-caribbeanSea transition-colors">
                            {friend.displayName}
                          </h4>
                          {friend.isVerified && (
                            <BlueStarBadge size="xs" />
                          )}
                          <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                            Friend
                          </span>
                        </div>
                        <p className="text-xs text-brand-sandstone/70 truncate">@{friend.username}</p>
                        {friend.bio && (
                          <p className="text-xs text-brand-sandstone/80 line-clamp-1 mt-1 font-normal">
                            {friend.bio}
                          </p>
                        )}
                      </div>
                    </Link>

                    <Link
                      href={`/profile/${friend.username}`}
                      className="text-xs font-bold px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white border border-white/15 transition-colors shrink-0"
                    >
                      View
                    </Link>
                  </div>
                ))}
              </div>
            ) : (
              <div className="surface-card rounded-3xl p-12 text-center space-y-4 border border-white/15 bg-[#0B1424]/80 max-w-md mx-auto">
                <Users className="w-12 h-12 text-brand-caribbeanSea/60 mx-auto" />
                <div className="space-y-1">
                  <h3 className="text-base sm:text-lg font-black text-white">
                    {isOwnProfile ? "You haven't added any friends yet" : `${profileData.display_name} has no friends listed`}
                  </h3>
                  <p className="text-xs text-brand-sandstone/70 leading-relaxed">
                    {isOwnProfile
                      ? 'Friends are mutual, accepted connections. Browse discoverable members across the Caribbean diaspora.'
                      : 'When they connect with friends on TUKUBI, they will appear here.'}
                  </p>
                </div>
                {isOwnProfile && (
                  <Link
                    href="/friends"
                    className="inline-flex items-center gap-2 text-xs font-black px-5 py-2.5 rounded-xl bg-gradient-to-r from-brand-caribbeanTeal to-brand-caribbeanSea text-slate-950 shadow-md hover:brightness-110 transition-all"
                  >
                    <span>Explore Members</span>
                  </Link>
                )}
              </div>
            )}
          </section>
        )}

        {/* TAB: RECOGNITION CONTENT */}
        {tab === 'recognition' && (
          <ProfileRecognitionTab
            recognition={recognition}
            username={profileData.username}
            isOwnProfile={isOwnProfile}
          />
        )}

        {/* TAB: PAGES CONTENT */}
        {tab === 'pages' && (
          <section className="space-y-6 animate-fadeIn">
            {userPages.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {userPages.map((p: any) => (
                  <div
                    key={p.id}
                    className="surface-card rounded-2xl p-5 border border-white/10 bg-[#0B1424]/80 hover:border-brand-caribbeanSea/40 transition-all space-y-3"
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-12 h-12 rounded-2xl bg-brand-twilight border border-white/10 flex items-center justify-center overflow-hidden shrink-0">
                        {p.avatar_url ? (
                          <img src={p.avatar_url} alt={p.name} className="w-full h-full object-cover" />
                        ) : (
                          <Building2 className="w-6 h-6 text-brand-goldenHour" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <h4 className="text-sm font-black text-white truncate">{p.name}</h4>
                          {p.is_verified && <BlueStarBadge size="sm" category="business" />}
                        </div>
                        <p className="text-[11px] text-brand-sandstone/60 capitalize truncate">
                          {p.category || p.page_type || 'Universal Page'}
                        </p>
                      </div>
                    </div>
                    {p.description && (
                      <p className="text-xs text-brand-sandstone/70 line-clamp-2 leading-relaxed">
                        {p.description}
                      </p>
                    )}
                    <div className="pt-2 border-t border-white/10 flex justify-end">
                      <Link
                        href={`/pages/${p.slug}`}
                        className="px-4 py-2 rounded-xl bg-brand-caribbeanSea text-slate-950 text-xs font-black hover:brightness-110 transition-all flex items-center gap-1.5 shadow-sm"
                      >
                        <span>View Page</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="surface-card rounded-3xl p-12 text-center space-y-4 border border-white/15 bg-[#0B1424]/80 max-w-md mx-auto">
                <Building2 className="w-12 h-12 text-brand-caribbeanSea/60 mx-auto" />
                <div className="space-y-1">
                  <h3 className="text-base sm:text-lg font-black text-white">No Pages Managed</h3>
                  <p className="text-xs text-brand-sandstone/70 leading-relaxed">
                    {isOwnProfile
                      ? 'Launch an official Universal Page for your Caribbean brand, business, creator identity, or initiative.'
                      : `@${profileData.username} doesn't manage any public Pages.`}
                  </p>
                </div>
                {isOwnProfile && (
                  <Link
                    href="/pages/create"
                    className="inline-flex items-center gap-2 text-xs font-black px-5 py-2.5 rounded-xl bg-gradient-to-r from-brand-caribbeanTeal to-brand-caribbeanSea text-slate-950 shadow-md hover:brightness-110 transition-all"
                  >
                    <span>Create a Page</span>
                  </Link>
                )}
              </div>
            )}
          </section>
        )}

        {/* TAB: COMMUNITIES CONTENT */}
        {tab === 'communities' && (
          <section className="space-y-6 animate-fadeIn">
            {userCommunities.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {userCommunities.map((c: any) => (
                  <div
                    key={c.id}
                    className="surface-card rounded-2xl p-5 border border-white/10 bg-[#0B1424]/80 hover:border-brand-sunriseCoral/40 transition-all space-y-3"
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-12 h-12 rounded-2xl bg-brand-twilight border border-white/10 flex items-center justify-center text-xl shrink-0">
                        🌴
                      </div>
                      <div className="min-w-0 flex-1">
                        <h4 className="text-sm font-black text-white truncate">{c.name}</h4>
                        <p className="text-[11px] text-brand-sunriseCoral font-bold flex items-center gap-1">
                          <Users className="w-3 h-3" />
                          <span>{c.member_count || 1} members</span>
                        </p>
                      </div>
                    </div>
                    {c.description && (
                      <p className="text-xs text-brand-sandstone/70 line-clamp-2 leading-relaxed">
                        {c.description}
                      </p>
                    )}
                    <div className="pt-2 border-t border-white/10 flex justify-end">
                      <Link
                        href={`/communities/${c.slug}`}
                        className="px-4 py-2 rounded-xl bg-brand-sunriseCoral text-slate-950 text-xs font-black hover:brightness-110 transition-all flex items-center gap-1.5 shadow-sm"
                      >
                        <span>Visit Hub</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="surface-card rounded-3xl p-12 text-center space-y-4 border border-white/15 bg-[#0B1424]/80 max-w-md mx-auto">
                <Users className="w-12 h-12 text-brand-sunriseCoral/60 mx-auto" />
                <div className="space-y-1">
                  <h3 className="text-base sm:text-lg font-black text-white">No Communities Joined</h3>
                  <p className="text-xs text-brand-sandstone/70 leading-relaxed">
                    {isOwnProfile
                      ? 'Explore vibrant island communities and global diaspora hubs across our network.'
                      : `@${profileData.username} hasn't joined any public community hubs yet.`}
                  </p>
                </div>
                {isOwnProfile && (
                  <Link
                    href="/communities"
                    className="inline-flex items-center gap-2 text-xs font-black px-5 py-2.5 rounded-xl bg-gradient-to-r from-brand-caribbeanTeal to-brand-caribbeanSea text-slate-950 shadow-md hover:brightness-110 transition-all"
                  >
                    <span>Browse Communities</span>
                  </Link>
                )}
              </div>
            )}
          </section>
        )}

        {/* TAB: PODCASTS CONTENT */}
        {tab === 'podcasts' && (
          <section className="space-y-6 animate-fadeIn">
            {userPodcasts.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {userPodcasts.map((pod: any) => (
                  <div
                    key={pod.id}
                    className="surface-card rounded-2xl p-5 border border-white/10 bg-[#0B1424]/80 hover:border-purple-500/40 transition-all space-y-3"
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-12 h-12 rounded-2xl bg-purple-600/20 text-purple-400 border border-purple-500/30 flex items-center justify-center text-xl shrink-0">
                        🎙️
                      </div>
                      <div className="min-w-0 flex-1">
                        <span className="text-[10px] font-black uppercase text-purple-400 block">{pod.category || 'Culture & Talk'}</span>
                        <h4 className="text-sm font-black text-white truncate">{pod.title}</h4>
                        <p className="text-[11px] text-brand-sandstone/70">
                          {pod.follower_count || 0} Subscribers
                        </p>
                      </div>
                    </div>
                    {pod.description && (
                      <p className="text-xs text-brand-sandstone/70 line-clamp-2 leading-relaxed">
                        {pod.description}
                      </p>
                    )}
                    <div className="pt-2 border-t border-white/10 flex justify-end">
                      <Link
                        href={`/podcasts/${pod.slug}`}
                        className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-black transition-all flex items-center gap-1.5 shadow-sm"
                      >
                        <span>Listen Now</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="surface-card rounded-3xl p-12 text-center space-y-4 border border-white/15 bg-[#0B1424]/80 max-w-md mx-auto">
                <Mic className="w-12 h-12 text-purple-400/60 mx-auto" />
                <div className="space-y-1">
                  <h3 className="text-base sm:text-lg font-black text-white">No Podcasts Published</h3>
                  <p className="text-xs text-brand-sandstone/70 leading-relaxed">
                    {isOwnProfile
                      ? 'Launch and broadcast original Caribbean audio shows and video podcasts directly from Creator Studio.'
                      : `@${profileData.username} hasn't published any podcast series yet.`}
                  </p>
                </div>
                {isOwnProfile && (
                  <Link
                    href="/creator-studio?tab=podcasts"
                    className="inline-flex items-center gap-2 text-xs font-black px-5 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white shadow-md transition-all"
                  >
                    <span>Launch Podcast Show</span>
                  </Link>
                )}
              </div>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
