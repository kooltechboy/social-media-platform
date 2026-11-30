import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  StyleSheet,
  Text,
  View,
  ScrollView,
  TouchableOpacity,
  SafeAreaView,
  TextInput,
  ActivityIndicator,
  Alert,
  Image,
  RefreshControl,
  Dimensions,
} from 'react-native';
import { Ionicons } from '../components/Icon';
import { TOKENS } from '../theme/tokens';
import { supabase, getCurrentUserId } from '../lib/supabase';
import {
  formatCompactNumber,
  formatMinorCurrency,
  initialsOf,
  profileHandle,
  profileLabel,
} from '../lib/format';
import { useTerritories } from '../lib/territories';
import { SafetyActionSheet } from '../components/SafetyActionSheet';
import { BlueStarBadge } from '../components/BlueStarBadge';
import { fetchBlockedAndMutedIds, unblockMobileUser } from '../lib/safety';
import {
  fetchPendingAccountDeletion,
  requestMobileAccountDeletion,
  cancelMobileAccountDeletion,
  openExternalStoreUrl,
  STORE_LEGAL_URLS,
  type PendingDeletionRequest,
} from '../lib/account';

const { width: screenWidth } = Dimensions.get('window');

interface ProfileScreenProps {
  onLogout: () => void;
  navigation: any;
  route?: any;
}

type ProfileTab = 'posts' | 'reels' | 'listings';

export function ProfileScreen({ onLogout, navigation, route }: ProfileScreenProps) {
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [profile, setProfile] = useState<any>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [displayName, setDisplayName] = useState('');
  const [bio, setBio] = useState('');
  const [country, setCountry] = useState('');
  const [city, setCity] = useState('');
  const [updating, setUpdating] = useState(false);

  // Live Stats
  const [postsCount, setPostsCount] = useState(0);
  const [followersCount, setFollowersCount] = useState(0);
  const [followingCount, setFollowingCount] = useState(0);
  const [friendsCount, setFriendsCount] = useState(0);

  // Tabbed Content
  const [activeTab, setActiveTab] = useState<ProfileTab>('posts');
  const [userPosts, setUserPosts] = useState<any[]>([]);
  const [userReels, setUserReels] = useState<any[]>([]);
  const [userProducts, setUserProducts] = useState<any[]>([]);
  const [isBlockedProfile, setIsBlockedProfile] = useState(false);
  const [iBlockedProfile, setIBlockedProfile] = useState(false);
  const [safetySheetOpen, setSafetySheetOpen] = useState(false);
  const [pendingDeletion, setPendingDeletion] = useState<PendingDeletionRequest | null>(null);
  const [deletionBusy, setDeletionBusy] = useState(false);

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const {
    territories,
    loading: territoriesLoading,
    error: territoriesError,
    retry: retryTerritories,
  } = useTerritories();

  const requestedUserId: string | undefined = route?.params?.userId;

  const loadUserProfile = useCallback(async () => {
    setError(null);
    try {
      let authUid = await getCurrentUserId();
      if (!authUid) {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        authUid = user?.id ?? null;
      }

      if (!mountedRef.current) return;
      setCurrentUserId(authUid);

      const targetUserId = requestedUserId || authUid;
      if (!targetUserId) {
        setLoading(false);
        setRefreshing(false);
        return;
      }

      if (authUid && requestedUserId && requestedUserId !== authUid) {
        const safetyFilters = await fetchBlockedAndMutedIds(supabase, authUid);
        if (!mountedRef.current) return;
        if (safetyFilters.error) {
          setError(`Unable to verify safety filters: ${safetyFilters.error}`);
          setUserPosts([]);
          setUserReels([]);
          setUserProducts([]);
          setLoading(false);
          setRefreshing(false);
          return;
        }
        const blocked = safetyFilters.blockedIds.includes(requestedUserId);
        setIsBlockedProfile(blocked);
        if (blocked) {
          const { data: myBlock } = await supabase
            .from('blocks')
            .select('blocker_id')
            .eq('blocker_id', authUid)
            .eq('blocked_id', requestedUserId)
            .maybeSingle();
          if (!mountedRef.current) return;
          setIBlockedProfile(Boolean(myBlock));
          setUserPosts([]);
          setUserReels([]);
          setUserProducts([]);
          setLoading(false);
          setRefreshing(false);
          return;
        }
        setIBlockedProfile(false);
      } else {
        setIsBlockedProfile(false);
        setIBlockedProfile(false);
      }

      // 1. Fetch Profile
      const { data: profData, error: profError } = await supabase
        .from('profiles')
        .select(
          'id, username, display_name, first_name, last_name, bio, avatar_url, banner_url, cover_url, country, city, is_verified, is_official, created_at'
        )
        .eq('id', targetUserId)
        .maybeSingle();

      if (profError) throw profError;
      if (!mountedRef.current) return;

      if (profData) {
        setProfile(profData);
        const fullNameFallback = [profData.first_name, profData.last_name]
          .filter(Boolean)
          .join(' ');
        setDisplayName(profData.display_name || fullNameFallback || '');
        setBio(profData.bio || '');
        setCountry(profData.country || '');
        setCity(profData.city || '');
      } else {
        setProfile(null);
      }

      // 2. Fetch Verified Counters from profile_counts, falling back to live row counts
      const { data: countData } = await supabase
        .from('profile_counts')
        .select(
          'posts_count, followers_count, following_count, likes_received_count, friends_count'
        )
        .eq('profile_id', targetUserId)
        .maybeSingle();

      if (!mountedRef.current) return;

      if (countData) {
        setPostsCount(countData.posts_count ?? 0);
        setFollowersCount(countData.followers_count ?? 0);
        setFollowingCount(countData.following_count ?? 0);
        setFriendsCount(countData.friends_count ?? 0);
      } else {
        const [postsRes, followersRes, followingRes, friendsRes] = await Promise.all([
          supabase
            .from('posts')
            .select('id', { count: 'exact', head: true })
            .eq('author_id', targetUserId)
            .eq('is_hidden', false),
          supabase
            .from('follows')
            .select('follower_id', { count: 'exact', head: true })
            .eq('following_id', targetUserId),
          supabase
            .from('follows')
            .select('following_id', { count: 'exact', head: true })
            .eq('follower_id', targetUserId),
          supabase
            .from('friendships')
            .select('id', { count: 'exact', head: true })
            .eq('status', 'accepted')
            .or(`requester_id.eq.${targetUserId},addressee_id.eq.${targetUserId}`),
        ]);
        if (!mountedRef.current) return;
        setPostsCount(postsRes.count ?? 0);
        setFollowersCount(followersRes.count ?? 0);
        setFollowingCount(followingRes.count ?? 0);
        setFriendsCount(friendsRes.count ?? 0);
      }

      // 3. Fetch User's Posts, Shorts/Reels, and Marketplace Listings in parallel
      const [postsResult, reelsResult, prodsResult] = await Promise.all([
        supabase
          .from('posts')
          .select('id, content, media_urls, likes_count, comments_count, created_at')
          .eq('author_id', targetUserId)
          .eq('is_hidden', false)
          .order('created_at', { ascending: false })
          .limit(20),
        supabase
          .from('videos')
          .select(
            'id, title, storage_path, thumbnail_path, likes_count, comments_count, view_count, created_at'
          )
          .eq('creator_id', targetUserId)
          .eq('moderation_status', 'approved')
          .in('video_kind', ['reel', 'short'])
          .order('created_at', { ascending: false })
          .limit(20),
        supabase
          .from('products')
          .select(
            'id, title, price_minor, currency, status, condition, is_active, created_at, marketplace_product_media(media_url, thumbnail_url, display_order)'
          )
          .eq('seller_id', targetUserId)
          .order('created_at', { ascending: false })
          .limit(20),
      ]);

      if (!mountedRef.current) return;

      if (postsResult.error) throw postsResult.error;
      if (reelsResult.error) throw reelsResult.error;
      if (prodsResult.error) throw prodsResult.error;

      setUserPosts(postsResult.data || []);
      setUserReels(reelsResult.data || []);
      setUserProducts(prodsResult.data || []);

      if (authUid && targetUserId === authUid) {
        const pending = await fetchPendingAccountDeletion(supabase, targetUserId);
        if (mountedRef.current) {
          setPendingDeletion(pending);
        }
      } else if (mountedRef.current) {
        setPendingDeletion(null);
      }
    } catch (err: any) {
      if (mountedRef.current) {
        setError(err?.message || 'Unable to load profile.');
      }
    } finally {
      if (mountedRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [requestedUserId]);

  useEffect(() => {
    setLoading(true);
    setIsEditing(false);
    loadUserProfile();
  }, [loadUserProfile]);

  const onRefresh = () => {
    setRefreshing(true);
    loadUserProfile();
  };

  const isOwnProfile = Boolean(
    currentUserId && (!requestedUserId || requestedUserId === currentUserId)
  );

  const handleSaveProfile = async () => {
    if (!profile?.id || !isOwnProfile) return;
    const cleanDisplayName = displayName.trim();
    if (!cleanDisplayName) {
      Alert.alert('Display Name Required', 'Please enter a display name.');
      return;
    }

    setUpdating(true);
    try {
      const normalizeIdentity = (val?: string | null) =>
        String(val ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
      const prevNorm = normalizeIdentity(profile.display_name);
      const nextNorm = normalizeIdentity(cleanDisplayName);
      const willTriggerRereview = Boolean(
        profile.is_verified === true &&
          profile.is_official !== true &&
          prevNorm &&
          nextNorm &&
          prevNorm !== nextNorm
      );

      const nextCountry = country.trim() || null;
      const nextCity = city.trim() || null;
      const nextBio = bio.trim() || null;
      const { error: updateErr } = await supabase
        .from('profiles')
        .update({
          display_name: cleanDisplayName,
          bio: nextBio,
          country: nextCountry,
          city: nextCity,
          updated_at: new Date().toISOString(),
        })
        .eq('id', profile.id);

      if (updateErr) throw updateErr;

      // Sync authoritative verification status (DB trigger revokes Blue Star and queues
      // automatic re-review when a verified non-official display name changes).
      const { data: refreshed } = await supabase
        .from('profiles')
        .select('is_verified, is_official')
        .eq('id', profile.id)
        .maybeSingle();

      if (mountedRef.current) {
        setProfile({
          ...profile,
          display_name: cleanDisplayName,
          bio: nextBio,
          country: nextCountry,
          city: nextCity,
          is_verified:
            refreshed?.is_verified ?? (willTriggerRereview ? false : profile.is_verified),
          is_official: refreshed?.is_official ?? profile.is_official,
        });
        setIsEditing(false);
        Alert.alert(
          willTriggerRereview ? 'Profile Updated — Re-Review Required' : 'Profile Updated',
          willTriggerRereview
            ? 'Your display name changed, so your Blue Star verification has been paused for an automatic identity re-review.'
            : 'Your TUKUBI profile changes have been saved.'
        );
      }
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Unable to update profile.');
    } finally {
      if (mountedRef.current) {
        setUpdating(false);
      }
    }
  };

  const handleLogoutPress = async () => {
    await supabase.auth.signOut();
    onLogout();
  };

  const executeAccountDeletionRequest = async () => {
    if (!currentUserId || deletionBusy) return;
    setDeletionBusy(true);
    try {
      const res = await requestMobileAccountDeletion(
        supabase,
        'Requested via TUKUBI Mobile app'
      );
      if (!res.success) {
        Alert.alert(
          'Deletion Request Failed',
          res.error || 'Unable to schedule account deletion.'
        );
        return;
      }

      const refreshedPending = await fetchPendingAccountDeletion(supabase, currentUserId);
      if (mountedRef.current) {
        setPendingDeletion(
          refreshedPending ?? {
            id: res.requestId || '',
            scheduled_deletion_at: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
            reason: 'Requested via TUKUBI Mobile app',
          }
        );
      }

      Alert.alert(
        'Account Deletion Scheduled',
        'Your account is scheduled for permanent deletion in 30 days. You can cancel anytime during the grace period.',
        [
          { text: 'Stay Signed In', style: 'cancel' },
          { text: 'Sign Out', style: 'destructive', onPress: handleLogoutPress },
        ]
      );
    } finally {
      if (mountedRef.current) {
        setDeletionBusy(false);
      }
    }
  };

  const handleRequestAccountDeletion = () => {
    if (!isOwnProfile || deletionBusy) return;
    Alert.alert(
      'Delete TUKUBI Account?',
      'Scheduling deletion starts a 30-day grace period. After 30 days, your profile, posts, media, comments, likes, and OAuth links are permanently erased.',
      [
        { text: 'Keep Account', style: 'cancel' },
        {
          text: 'Continue',
          style: 'destructive',
          onPress: () => {
            Alert.alert(
              'Confirm Account Deletion',
              'Are you sure you want to schedule your TUKUBI account for deletion? You may cancel anytime within 30 days.',
              [
                { text: 'Cancel', style: 'cancel' },
                {
                  text: 'Schedule Deletion',
                  style: 'destructive',
                  onPress: () => {
                    void executeAccountDeletionRequest();
                  },
                },
              ]
            );
          },
        },
      ]
    );
  };

  const handleCancelAccountDeletion = async () => {
    if (!pendingDeletion?.id || deletionBusy) return;
    setDeletionBusy(true);
    try {
      const res = await cancelMobileAccountDeletion(supabase, pendingDeletion.id);
      if (!res.success) {
        Alert.alert(
          'Cancellation Failed',
          res.error || 'Unable to cancel scheduled deletion.'
        );
        return;
      }
      if (mountedRef.current) {
        setPendingDeletion(null);
      }
      Alert.alert('Deletion Cancelled', 'Your TUKUBI account remains active.');
    } finally {
      if (mountedRef.current) {
        setDeletionBusy(false);
      }
    }
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color={TOKENS.teal} />
          <Text style={styles.loadingText}>Loading Profile…</Text>
        </View>
      </SafeAreaView>
    );
  }

  if (error) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <View style={styles.centerBox}>
          <View style={styles.emptyIconCircle}>
            <Ionicons name="alert-circle-outline" size={26} color={TOKENS.danger} />
          </View>
          <Text style={styles.errorTitle}>Could not load profile</Text>
          <Text style={styles.errorSubtitle}>{error}</Text>
          <TouchableOpacity
            style={styles.retryBtn}
            onPress={() => {
              setLoading(true);
              loadUserProfile();
            }}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel="Retry loading profile"
          >
            <Ionicons name="refresh" size={16} color={TOKENS.actionText} />
            <Text style={styles.retryBtnText}>Retry</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  const resolvedLabel =
    profileLabel(profile) ||
    [profile?.first_name, profile?.last_name].filter(Boolean).join(' ') ||
    'Unknown user';
  const resolvedHandle = profileHandle(profile);
  const avatarInitials = initialsOf(profileLabel(profile) || resolvedLabel) || '?';
  const locationSummary = [profile?.city, profile?.country].filter(Boolean).join(', ');
  const joinedLabel = profile?.created_at
    ? `Joined ${new Date(profile.created_at).toLocaleDateString(undefined, {
        month: 'short',
        year: 'numeric',
      })}`
    : null;
  const isVerifiedProfile = Boolean(profile?.is_verified || profile?.is_official);

  if (isBlockedProfile && requestedUserId && !isOwnProfile) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <View style={styles.centerBox}>
          <Ionicons name="ban-outline" size={38} color={TOKENS.danger} />
          <Text style={styles.errorTitle}>Profile Unavailable</Text>
          <Text style={styles.errorSubtitle}>
            Content from this account is hidden because of an active block.
          </Text>
          {iBlockedProfile && currentUserId ? (
            <TouchableOpacity
              style={[styles.retryBtn, { marginBottom: 10 }]}
              onPress={async () => {
                const res = await unblockMobileUser(supabase, currentUserId, requestedUserId);
                if (!res.success) {
                  Alert.alert('Unblock Failed', res.error || 'Could not unblock user.');
                  return;
                }
                setIsBlockedProfile(false);
                setIBlockedProfile(false);
                setLoading(true);
                loadUserProfile();
              }}
              accessibilityRole="button"
              accessibilityLabel="Unblock user"
            >
              <Text style={styles.retryBtnText}>Unblock User</Text>
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity
            style={styles.editButton}
            onPress={() => navigation?.setParams?.({ userId: undefined })}
            accessibilityRole="button"
            accessibilityLabel="Back to my profile"
          >
            <Text style={styles.editButtonText}>Back to My Profile</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView
        contentContainerStyle={styles.container}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={TOKENS.teal} />
        }
      >
        {/* Deep Navy Cover Banner with Teal/Ocean Accent Bar */}
        <View style={styles.banner}>
          <View style={styles.bannerOceanGlow} />
          <View style={styles.bannerAccentBar}>
            <View style={styles.bannerAccentTeal} />
            <View style={styles.bannerAccentOcean} />
          </View>
        </View>

        {/* Overlapping Avatar & Right-Aligned Actions */}
        <View style={styles.profileHeaderSection}>
          <View style={styles.avatarAndActionsRow}>
            <View style={styles.avatarRingWrap}>
              {profile?.avatar_url ? (
                <Image source={{ uri: profile.avatar_url }} style={styles.avatarImg} />
              ) : (
                <View style={styles.avatar}>
                  <Text style={styles.avatarText}>{avatarInitials}</Text>
                </View>
              )}
            </View>

            <View style={styles.topRightActions}>
              {isOwnProfile ? (
                <>
                  <TouchableOpacity
                    style={[styles.editButton, isEditing && styles.editButtonActive]}
                    onPress={() => setIsEditing(!isEditing)}
                    activeOpacity={0.8}
                    accessibilityRole="button"
                    accessibilityLabel={isEditing ? 'Cancel editing profile' : 'Edit Profile'}
                  >
                    <Ionicons
                      name={isEditing ? 'close-circle' : 'create-outline'}
                      size={15}
                      color={isEditing ? TOKENS.teal : TOKENS.textPrimary}
                    />
                    <Text style={[styles.editButtonText, isEditing && styles.editButtonTextActive]}>
                      {isEditing ? 'Cancel' : 'Edit Profile'}
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.logoutButton}
                    onPress={handleLogoutPress}
                    activeOpacity={0.8}
                    accessibilityRole="button"
                    accessibilityLabel="Sign Out"
                  >
                    <Ionicons name="log-out-outline" size={16} color={TOKENS.danger} />
                    <Text style={styles.logoutButtonText}>Sign Out</Text>
                  </TouchableOpacity>
                </>
              ) : (
                <>
                  <TouchableOpacity
                    style={styles.editButton}
                    onPress={() => navigation?.setParams?.({ userId: undefined })}
                    activeOpacity={0.8}
                    accessibilityRole="button"
                    accessibilityLabel="Back to my profile"
                  >
                    <Ionicons name="arrow-back-outline" size={15} color={TOKENS.textPrimary} />
                    <Text style={styles.editButtonText}>My Profile</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.safetyTriggerBtn}
                    onPress={() => setSafetySheetOpen(true)}
                    activeOpacity={0.8}
                    accessibilityRole="button"
                    accessibilityLabel={`Safety options for ${resolvedLabel}`}
                  >
                    <Ionicons name="ellipsis-horizontal" size={18} color={TOKENS.textPrimary} />
                  </TouchableOpacity>
                </>
              )}
            </View>
          </View>

          {/* Identity Block */}
          <View style={styles.identityBlock}>
            <View style={styles.nameRow}>
              <Text style={styles.displayName} numberOfLines={1}>
                {resolvedLabel}
              </Text>
              {isVerifiedProfile && (
                <BlueStarBadge isOfficial={Boolean(profile?.is_official)} size={18} />
              )}
            </View>
            {resolvedHandle ? <Text style={styles.username}>{resolvedHandle}</Text> : null}

            {profile?.bio ? (
              <Text style={styles.bio}>{profile.bio}</Text>
            ) : isOwnProfile ? (
              <Text style={styles.bioEmpty}>
                Add a bio to share your perspective, craft, or interests on TUKUBI.
              </Text>
            ) : null}

            {/* Single-Line Metadata */}
            {(locationSummary || joinedLabel) ? (
              <View style={styles.metadataRow}>
                {locationSummary ? (
                  <View style={styles.metaItem}>
                    <Ionicons name="location-outline" size={14} color={TOKENS.teal} />
                    <Text style={styles.metaText}>{locationSummary}</Text>
                  </View>
                ) : null}
                {joinedLabel ? (
                  <View style={styles.metaItem}>
                    <Ionicons name="calendar-outline" size={14} color={TOKENS.textMuted} />
                    <Text style={styles.metaTextMuted}>{joinedLabel}</Text>
                  </View>
                ) : null}
              </View>
            ) : null}
          </View>
        </View>

        {/* Inline Edit Profile Card (Midnight Reef) */}
        {isEditing && isOwnProfile && (
          <View style={styles.editCard}>
            <View style={styles.editHeaderRow}>
              <Ionicons name="create-outline" size={17} color={TOKENS.teal} />
              <Text style={styles.editTitle}>Edit Profile</Text>
            </View>

            <Text style={styles.label}>Display Name</Text>
            <TextInput
              style={styles.input}
              value={displayName}
              onChangeText={setDisplayName}
              placeholder="Your full name"
              placeholderTextColor={TOKENS.textDim}
              accessibilityLabel="Display Name"
            />

            <Text style={styles.label}>Bio</Text>
            <TextInput
              style={[styles.input, styles.bioInput]}
              value={bio}
              onChangeText={setBio}
              placeholder="Share your story…"
              placeholderTextColor={TOKENS.textDim}
              multiline
              accessibilityLabel="Bio"
            />

            <View style={styles.countryHeaderRow}>
              <Text style={styles.labelInline}>Cultural Heritage / Country (Optional)</Text>
              {country !== '' && (
                <TouchableOpacity
                  style={styles.clearCountryBtn}
                  onPress={() => setCountry('')}
                  accessibilityRole="button"
                  accessibilityLabel="Clear country and set private"
                >
                  <Text style={styles.clearCountryText}>Set Private</Text>
                </TouchableOpacity>
              )}
            </View>
            {territoriesLoading ? (
              <View style={styles.territoriesStatusRow}>
                <ActivityIndicator size="small" color={TOKENS.teal} />
                <Text style={styles.territoriesStatusText}>Loading territories…</Text>
              </View>
            ) : territoriesError ? (
              <View style={styles.territoriesStatusRow}>
                <Text style={styles.territoriesStatusText}>{territoriesError}</Text>
                <TouchableOpacity
                  style={styles.clearCountryBtn}
                  onPress={retryTerritories}
                  accessibilityRole="button"
                  accessibilityLabel="Retry loading territories"
                >
                  <Text style={styles.clearCountryText}>Retry</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.countryScroll}
              >
                {territories.map((t) => {
                  const selected = country === t.name;
                  return (
                    <TouchableOpacity
                      key={t.iso}
                      style={[styles.countryChip, selected && styles.countryChipActive]}
                      onPress={() => setCountry(selected ? '' : t.name)}
                      activeOpacity={0.8}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      accessibilityLabel={`Select ${t.name}`}
                    >
                      <Text style={[styles.countryText, selected && styles.countryTextActive]}>
                        {t.flag ? `${t.flag} ${t.name}` : t.name}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            )}

            <Text style={styles.label}>City / Parish / District (Optional)</Text>
            <TextInput
              style={styles.input}
              value={city}
              onChangeText={setCity}
              placeholder="City, parish, or district"
              placeholderTextColor={TOKENS.textDim}
              accessibilityLabel="City, Parish, or District"
            />

            <TouchableOpacity
              style={styles.saveButton}
              onPress={handleSaveProfile}
              disabled={updating}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel="Save Profile Changes"
            >
              {updating ? (
                <ActivityIndicator size="small" color={TOKENS.actionText} />
              ) : (
                <Text style={styles.saveButtonText}>Save Changes</Text>
              )}
            </TouchableOpacity>
          </View>
        )}

        {/* Clean 4-Column Stat Bar: Posts · Followers · Following · Friends */}
        <View style={styles.statsCard}>
          <View style={styles.statItem}>
            <Text style={styles.statNumber}>{formatCompactNumber(postsCount)}</Text>
            <Text style={styles.statLabel}>Posts</Text>
          </View>
          <View style={styles.statDivider} />
          <View style={styles.statItem}>
            <Text style={styles.statNumber}>{formatCompactNumber(followersCount)}</Text>
            <Text style={styles.statLabel}>Followers</Text>
          </View>
          <View style={styles.statDivider} />
          <View style={styles.statItem}>
            <Text style={styles.statNumber}>{formatCompactNumber(followingCount)}</Text>
            <Text style={styles.statLabel}>Following</Text>
          </View>
          <View style={styles.statDivider} />
          <TouchableOpacity
            style={styles.statItem}
            onPress={() => navigation?.navigate('Friends')}
            activeOpacity={0.75}
            accessibilityRole="button"
            accessibilityLabel={`Friends: ${friendsCount}`}
          >
            <Text style={[styles.statNumber, { color: TOKENS.teal }]}>
              {formatCompactNumber(friendsCount)}
            </Text>
            <Text style={styles.statLabel}>Friends</Text>
          </TouchableOpacity>
        </View>

        {/* 3 Ionicons Ecosystem Quick Cards */}
        <View style={styles.quickCardsRow}>
          <TouchableOpacity
            style={styles.quickCard}
            onPress={() => navigation?.navigate('Friends')}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel="Friends"
          >
            <View style={[styles.quickIconBadge, { backgroundColor: TOKENS.tealSoft }]}>
              <Ionicons name="people-outline" size={18} color={TOKENS.teal} />
            </View>
            <Text style={styles.quickCardLabel} numberOfLines={1}>
              Friends
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.quickCard}
            onPress={() => navigation?.navigate('Communities')}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel="Communities"
          >
            <View style={[styles.quickIconBadge, { backgroundColor: TOKENS.oceanSoft }]}>
              <Ionicons name="layers-outline" size={18} color={TOKENS.action} />
            </View>
            <Text style={styles.quickCardLabel} numberOfLines={1}>
              Communities
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.quickCard}
            onPress={() => navigation?.navigate('Finance')}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel="Financial Center"
          >
            <View style={[styles.quickIconBadge, { backgroundColor: TOKENS.amberSoft }]}>
              <Ionicons name="wallet-outline" size={18} color={TOKENS.accent} />
            </View>
            <Text style={styles.quickCardLabel} numberOfLines={1}>
              Financial Center
            </Text>
          </TouchableOpacity>
        </View>

        {/* Clean Underline Content Tabs: Posts · Shorts · Trade */}
        <View style={styles.tabsContainer} accessibilityRole="tablist">
          <TouchableOpacity
            style={[styles.contentTab, activeTab === 'posts' && styles.contentTabActive]}
            onPress={() => setActiveTab('posts')}
            activeOpacity={0.75}
            accessibilityRole="tab"
            accessibilityState={{ selected: activeTab === 'posts' }}
            accessibilityLabel={`Posts (${userPosts.length})`}
          >
            <Ionicons
              name="grid-outline"
              size={16}
              color={activeTab === 'posts' ? TOKENS.teal : TOKENS.textMuted}
            />
            <Text
              style={[
                styles.contentTabText,
                activeTab === 'posts' && styles.contentTabTextActive,
              ]}
            >
              Posts ({userPosts.length})
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.contentTab, activeTab === 'reels' && styles.contentTabActive]}
            onPress={() => setActiveTab('reels')}
            activeOpacity={0.75}
            accessibilityRole="tab"
            accessibilityState={{ selected: activeTab === 'reels' }}
            accessibilityLabel={`Shorts (${userReels.length})`}
          >
            <Ionicons
              name="film-outline"
              size={16}
              color={activeTab === 'reels' ? TOKENS.teal : TOKENS.textMuted}
            />
            <Text
              style={[
                styles.contentTabText,
                activeTab === 'reels' && styles.contentTabTextActive,
              ]}
            >
              Shorts ({userReels.length})
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.contentTab, activeTab === 'listings' && styles.contentTabActive]}
            onPress={() => setActiveTab('listings')}
            activeOpacity={0.75}
            accessibilityRole="tab"
            accessibilityState={{ selected: activeTab === 'listings' }}
            accessibilityLabel={`Trade (${userProducts.length})`}
          >
            <Ionicons
              name="bag-handle-outline"
              size={16}
              color={activeTab === 'listings' ? TOKENS.teal : TOKENS.textMuted}
            />
            <Text
              style={[
                styles.contentTabText,
                activeTab === 'listings' && styles.contentTabTextActive,
              ]}
            >
              Trade ({userProducts.length})
            </Text>
          </TouchableOpacity>
        </View>

        {/* TAB CONTENT: POSTS */}
        {activeTab === 'posts' && (
          <View style={styles.tabContent}>
            {userPosts.length === 0 ? (
              <View style={styles.emptyTabBox}>
                <View style={styles.emptyIconCircle}>
                  <Ionicons name="newspaper-outline" size={26} color={TOKENS.teal} />
                </View>
                <Text style={styles.emptyTabText}>No posts published yet</Text>
                {isOwnProfile && (
                  <TouchableOpacity
                    style={styles.createShortcutBtn}
                    onPress={() => navigation?.navigate('Create')}
                    activeOpacity={0.85}
                    accessibilityRole="button"
                    accessibilityLabel="Create Post"
                  >
                    <Ionicons name="add" size={16} color={TOKENS.actionText} />
                    <Text style={styles.createShortcutText}>Create Post</Text>
                  </TouchableOpacity>
                )}
              </View>
            ) : (
              userPosts.map((post) => (
                <View key={post.id} style={styles.postItem}>
                  {post.content ? <Text style={styles.postText}>{post.content}</Text> : null}
                  {post.media_urls && post.media_urls.length > 0 && (
                    <Image
                      source={{ uri: post.media_urls[0] }}
                      style={styles.postImg}
                      resizeMode="cover"
                    />
                  )}
                  <View style={styles.postMeta}>
                    <Text style={styles.postDate}>
                      {post.created_at
                        ? new Date(post.created_at).toLocaleDateString(undefined, {
                            month: 'short',
                            day: 'numeric',
                            year: 'numeric',
                          })
                        : ''}
                    </Text>
                    <View style={styles.postStats}>
                      <View style={styles.postStatPair}>
                        <Ionicons name="heart-outline" size={14} color={TOKENS.textMuted} />
                        <Text style={styles.postStat}>
                          {formatCompactNumber(post.likes_count || 0)}
                        </Text>
                      </View>
                      <View style={styles.postStatPair}>
                        <Ionicons name="chatbubble-outline" size={14} color={TOKENS.textMuted} />
                        <Text style={styles.postStat}>
                          {formatCompactNumber(post.comments_count || 0)}
                        </Text>
                      </View>
                    </View>
                  </View>
                </View>
              ))
            )}
          </View>
        )}

        {/* TAB CONTENT: SHORTS */}
        {activeTab === 'reels' && (
          <View style={styles.tabContent}>
            {userReels.length === 0 ? (
              <View style={styles.emptyTabBox}>
                <View style={styles.emptyIconCircle}>
                  <Ionicons name="film-outline" size={26} color={TOKENS.teal} />
                </View>
                <Text style={styles.emptyTabText}>No Shorts published yet</Text>
                {isOwnProfile && (
                  <TouchableOpacity
                    style={styles.createShortcutBtn}
                    onPress={() => navigation?.navigate('Create')}
                    activeOpacity={0.85}
                    accessibilityRole="button"
                    accessibilityLabel="Upload Short"
                  >
                    <Ionicons name="add" size={16} color={TOKENS.actionText} />
                    <Text style={styles.createShortcutText}>Upload Short</Text>
                  </TouchableOpacity>
                )}
              </View>
            ) : (
              <View style={styles.reelsGrid}>
                {userReels.map((reel) => (
                  <TouchableOpacity
                    key={reel.id}
                    style={styles.reelThumb}
                    onPress={() => navigation?.navigate('Shorts')}
                    activeOpacity={0.85}
                    accessibilityRole="button"
                    accessibilityLabel={reel.title || 'Open Short'}
                  >
                    {reel.thumbnail_path ? (
                      <Image source={{ uri: reel.thumbnail_path }} style={styles.reelThumbImg} />
                    ) : (
                      <View style={styles.reelThumbFallback}>
                        <Ionicons name="play" size={22} color={TOKENS.teal} />
                      </View>
                    )}
                    <View style={styles.reelOverlay}>
                      <Ionicons name="heart" size={11} color={TOKENS.textPrimary} />
                      <Text style={styles.reelLikes}>
                        {formatCompactNumber(reel.likes_count || 0)}
                      </Text>
                    </View>
                  </TouchableOpacity>
                ))}
              </View>
            )}
          </View>
        )}

        {/* TAB CONTENT: TRADE */}
        {activeTab === 'listings' && (
          <View style={styles.tabContent}>
            {userProducts.length === 0 ? (
              <View style={styles.emptyTabBox}>
                <View style={styles.emptyIconCircle}>
                  <Ionicons name="pricetag-outline" size={26} color={TOKENS.teal} />
                </View>
                <Text style={styles.emptyTabText}>No active trade listings</Text>
                {isOwnProfile && (
                  <TouchableOpacity
                    style={styles.createShortcutBtn}
                    onPress={() => navigation?.navigate('SellProduct')}
                    activeOpacity={0.85}
                    accessibilityRole="button"
                    accessibilityLabel="List an Item"
                  >
                    <Ionicons name="add" size={16} color={TOKENS.actionText} />
                    <Text style={styles.createShortcutText}>List an Item</Text>
                  </TouchableOpacity>
                )}
              </View>
            ) : (
              userProducts.map((prod) => {
                const mediaRows = Array.isArray(prod.marketplace_product_media)
                  ? [...prod.marketplace_product_media].sort(
                      (a: any, b: any) => (a.display_order ?? 0) - (b.display_order ?? 0)
                    )
                  : [];
                const primaryMediaUrl =
                  mediaRows[0]?.thumbnail_url || mediaRows[0]?.media_url || null;
                const statusLabel = (prod.status || (prod.is_active ? 'active' : 'archived')).toUpperCase();

                return (
                  <TouchableOpacity
                    key={prod.id}
                    style={styles.prodRow}
                    onPress={() => navigation?.navigate('Marketplace')}
                    activeOpacity={0.85}
                    accessibilityRole="button"
                    accessibilityLabel={`${prod.title}, ${formatMinorCurrency(prod.price_minor, prod.currency)}`}
                  >
                    {primaryMediaUrl ? (
                      <Image source={{ uri: primaryMediaUrl }} style={styles.prodImg} />
                    ) : (
                      <View style={styles.prodImgPlaceholder}>
                        <Ionicons name="bag-handle-outline" size={20} color={TOKENS.textMuted} />
                      </View>
                    )}
                    <View style={styles.prodInfoCol}>
                      <Text style={styles.prodTitle} numberOfLines={1}>
                        {prod.title}
                      </Text>
                      <Text style={styles.prodPrice}>
                        {formatMinorCurrency(prod.price_minor, prod.currency)} · {statusLabel}
                      </Text>
                    </View>
                    <Ionicons name="chevron-forward" size={16} color={TOKENS.textMuted} />
                  </TouchableOpacity>
                );
              })
            )}
          </View>
        )}

        {/* ACCOUNT, LEGAL & PRIVACY (Own Profile Only) */}
        {isOwnProfile && (
          <View style={styles.legalSectionCard}>
            <View style={styles.legalSectionHeader}>
              <Ionicons name="shield-checkmark-outline" size={17} color={TOKENS.teal} />
              <Text style={styles.legalSectionTitle}>Account, Legal &amp; Privacy</Text>
            </View>

            {[
              { label: 'Privacy Policy', url: STORE_LEGAL_URLS.privacy, icon: 'lock-closed-outline' as const },
              { label: 'Terms of Service', url: STORE_LEGAL_URLS.terms, icon: 'document-text-outline' as const },
              { label: 'Safety & Child Protection Standards', url: STORE_LEGAL_URLS.safety, icon: 'shield-outline' as const },
              { label: 'Web Deletion Guide', url: STORE_LEGAL_URLS.deleteAccount, icon: 'information-circle-outline' as const },
            ].map((item) => (
              <TouchableOpacity
                key={item.url}
                style={styles.legalLinkRow}
                onPress={() => openExternalStoreUrl(item.url)}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel={item.label}
              >
                <View style={styles.legalLinkLeft}>
                  <Ionicons name={item.icon} size={17} color={TOKENS.action} />
                  <Text style={styles.legalLinkLabel}>{item.label}</Text>
                </View>
                <Ionicons name="open-outline" size={16} color={TOKENS.textMuted} />
              </TouchableOpacity>
            ))}

            <View style={styles.deletionDivider} />

            {pendingDeletion ? (
              <View style={styles.pendingDeletionBox}>
                <View style={styles.pendingDeletionHeader}>
                  <Ionicons name="time-outline" size={17} color={TOKENS.accent} />
                  <Text style={styles.pendingDeletionTitle}>Account Deletion Scheduled</Text>
                </View>
                <Text style={styles.pendingDeletionBody}>
                  Scheduled for permanent deletion on{' '}
                  {new Date(pendingDeletion.scheduled_deletion_at).toLocaleDateString(undefined, {
                    month: 'short',
                    day: 'numeric',
                    year: 'numeric',
                  })}
                  . You can cancel anytime during the 30-day grace period.
                </Text>
                <TouchableOpacity
                  style={[styles.cancelDeletionBtn, deletionBusy && styles.deletionBtnDisabled]}
                  onPress={handleCancelAccountDeletion}
                  disabled={deletionBusy}
                  activeOpacity={0.85}
                  accessibilityRole="button"
                  accessibilityLabel="Cancel Scheduled Deletion"
                >
                  {deletionBusy ? (
                    <ActivityIndicator size="small" color={TOKENS.actionText} />
                  ) : (
                    <Text style={styles.cancelDeletionBtnText}>Cancel Scheduled Deletion</Text>
                  )}
                </TouchableOpacity>
              </View>
            ) : (
              <View style={styles.deletionActionBox}>
                <Text style={styles.deletionHint}>
                  Deleting your account schedules permanent data removal after a 30-day grace window.
                </Text>
                <TouchableOpacity
                  style={[styles.deleteAccountBtn, deletionBusy && styles.deletionBtnDisabled]}
                  onPress={handleRequestAccountDeletion}
                  disabled={deletionBusy}
                  activeOpacity={0.85}
                  accessibilityRole="button"
                  accessibilityLabel="Delete Account"
                >
                  {deletionBusy ? (
                    <ActivityIndicator size="small" color={TOKENS.danger} />
                  ) : (
                    <>
                      <Ionicons name="trash-outline" size={16} color={TOKENS.danger} />
                      <Text style={styles.deleteAccountBtnText}>Delete Account</Text>
                    </>
                  )}
                </TouchableOpacity>
              </View>
            )}
          </View>
        )}
      </ScrollView>

      {requestedUserId && !isOwnProfile ? (
        <SafetyActionSheet
          visible={safetySheetOpen}
          onClose={() => setSafetySheetOpen(false)}
          targetType="profile"
          targetId={requestedUserId}
          targetAuthorId={requestedUserId}
          targetAuthorName={resolvedLabel}
          currentUserId={currentUserId}
          onBlocked={() => {
            setIsBlockedProfile(true);
            setIBlockedProfile(true);
            setUserPosts([]);
            setUserReels([]);
            setUserProducts([]);
          }}
        />
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: TOKENS.canvas,
  },
  container: {
    paddingBottom: 44,
  },
  centerBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  loadingText: {
    color: TOKENS.textMuted,
    fontSize: 13,
    marginTop: 10,
    fontWeight: '600',
  },
  errorTitle: {
    color: TOKENS.textPrimary,
    fontSize: 16,
    fontWeight: '800',
    marginTop: 6,
    textAlign: 'center',
  },
  errorSubtitle: {
    color: TOKENS.textMuted,
    fontSize: 13,
    marginTop: 6,
    marginBottom: 16,
    textAlign: 'center',
    lineHeight: 19,
  },
  retryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: TOKENS.teal,
    paddingHorizontal: 18,
    minHeight: 44,
    borderRadius: 12,
  },
  retryBtnText: {
    color: TOKENS.actionText,
    fontSize: 13,
    fontWeight: '800',
  },
  banner: {
    height: 112,
    backgroundColor: TOKENS.oceanDepth,
    justifyContent: 'flex-end',
    position: 'relative',
  },
  bannerOceanGlow: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: TOKENS.oceanSoft,
  },
  bannerAccentBar: {
    flexDirection: 'row',
    height: 3,
    width: '100%',
  },
  bannerAccentTeal: {
    flex: 3,
    backgroundColor: TOKENS.teal,
  },
  bannerAccentOcean: {
    flex: 2,
    backgroundColor: TOKENS.action,
  },
  profileHeaderSection: {
    paddingHorizontal: 16,
    marginBottom: 14,
  },
  avatarAndActionsRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    marginTop: -40,
    marginBottom: 12,
  },
  avatarRingWrap: {
    width: 84,
    height: 84,
    borderRadius: 42,
    padding: 3,
    backgroundColor: TOKENS.canvas,
    borderWidth: 2.5,
    borderColor: TOKENS.teal,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatar: {
    width: '100%',
    height: '100%',
    borderRadius: 38,
    backgroundColor: TOKENS.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarImg: {
    width: '100%',
    height: '100%',
    borderRadius: 38,
  },
  avatarText: {
    color: TOKENS.teal,
    fontSize: 23,
    fontWeight: '800',
  },
  topRightActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingBottom: 2,
  },
  editButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: TOKENS.raised,
    borderColor: TOKENS.borderStrong,
    borderWidth: 1,
    minHeight: 44,
    paddingHorizontal: 13,
    borderRadius: 11,
  },
  editButtonActive: {
    backgroundColor: TOKENS.tealSoft,
    borderColor: TOKENS.borderActive,
  },
  editButtonText: {
    color: TOKENS.textPrimary,
    fontSize: 12.5,
    fontWeight: '700',
  },
  editButtonTextActive: {
    color: TOKENS.teal,
  },
  logoutButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: TOKENS.surface,
    borderColor: TOKENS.border,
    borderWidth: 1,
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: 11,
  },
  logoutButtonText: {
    color: TOKENS.danger,
    fontSize: 12.5,
    fontWeight: '700',
  },
  identityBlock: {
    alignItems: 'flex-start',
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  displayName: {
    color: TOKENS.textPrimary,
    fontSize: 20,
    fontWeight: '800',
    flexShrink: 1,
  },
  username: {
    color: TOKENS.textMuted,
    fontSize: 13.5,
    fontWeight: '500',
    marginTop: 2,
  },
  bio: {
    color: TOKENS.textSecondary,
    fontSize: 14,
    marginTop: 10,
    lineHeight: 20,
  },
  bioEmpty: {
    color: TOKENS.textDim,
    fontSize: 13,
    marginTop: 10,
    lineHeight: 19,
  },
  metadataRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 14,
    marginTop: 11,
  },
  metaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  metaText: {
    color: TOKENS.textSecondary,
    fontSize: 12.5,
    fontWeight: '600',
  },
  metaTextMuted: {
    color: TOKENS.textMuted,
    fontSize: 12.5,
    fontWeight: '500',
  },
  editCard: {
    backgroundColor: TOKENS.surface,
    marginHorizontal: 16,
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: TOKENS.border,
    marginBottom: 16,
  },
  editHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginBottom: 10,
  },
  editTitle: {
    color: TOKENS.textPrimary,
    fontSize: 15,
    fontWeight: '700',
  },
  label: {
    color: TOKENS.textSecondary,
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 5,
    marginTop: 10,
  },
  countryHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 10,
    marginBottom: 5,
  },
  labelInline: {
    color: TOKENS.textSecondary,
    fontSize: 12,
    fontWeight: '600',
    flex: 1,
  },
  clearCountryBtn: {
    minHeight: 44,
    minWidth: 44,
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  clearCountryText: {
    color: TOKENS.teal,
    fontSize: 11.5,
    fontWeight: '700',
  },
  territoriesStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 8,
  },
  territoriesStatusText: {
    color: TOKENS.textMuted,
    fontSize: 12,
    flex: 1,
  },
  input: {
    backgroundColor: TOKENS.raised,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: TOKENS.border,
    paddingHorizontal: 13,
    paddingVertical: 10,
    minHeight: 44,
    color: TOKENS.textPrimary,
    fontSize: 13.5,
  },
  bioInput: {
    minHeight: 74,
    textAlignVertical: 'top',
  },
  countryScroll: {
    paddingVertical: 4,
    gap: 8,
  },
  countryChip: {
    backgroundColor: TOKENS.raised,
    paddingHorizontal: 12,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 999,
    borderWidth: 1,
    borderColor: TOKENS.border,
  },
  countryChipActive: {
    backgroundColor: TOKENS.tealSoft,
    borderColor: TOKENS.borderActive,
  },
  countryText: {
    color: TOKENS.textMuted,
    fontSize: 11.5,
    fontWeight: '600',
  },
  countryTextActive: {
    color: TOKENS.teal,
    fontWeight: '700',
  },
  saveButton: {
    backgroundColor: TOKENS.teal,
    borderRadius: 12,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 16,
  },
  saveButtonText: {
    color: TOKENS.actionText,
    fontSize: 14,
    fontWeight: '800',
  },
  statsCard: {
    flexDirection: 'row',
    backgroundColor: TOKENS.surface,
    marginHorizontal: 16,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: TOKENS.border,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'space-around',
    marginBottom: 12,
  },
  statItem: {
    flex: 1,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statNumber: {
    color: TOKENS.textPrimary,
    fontSize: 17,
    fontWeight: '800',
  },
  statLabel: {
    color: TOKENS.textMuted,
    fontSize: 11.5,
    fontWeight: '500',
    marginTop: 2,
  },
  statDivider: {
    width: 1,
    height: 26,
    backgroundColor: TOKENS.border,
  },
  quickCardsRow: {
    flexDirection: 'row',
    gap: 10,
    marginHorizontal: 16,
    marginBottom: 16,
  },
  quickCard: {
    flex: 1,
    backgroundColor: TOKENS.surface,
    borderColor: TOKENS.border,
    borderWidth: 1,
    paddingVertical: 12,
    paddingHorizontal: 8,
    borderRadius: 14,
    alignItems: 'center',
    gap: 7,
  },
  quickIconBadge: {
    width: 36,
    height: 36,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickCardLabel: {
    color: TOKENS.textPrimary,
    fontSize: 12,
    fontWeight: '700',
    textAlign: 'center',
  },
  tabsContainer: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderBottomColor: TOKENS.border,
    marginBottom: 14,
    paddingHorizontal: 16,
  },
  contentTab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    gap: 6,
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  contentTabActive: {
    borderBottomColor: TOKENS.teal,
  },
  contentTabText: {
    color: TOKENS.textMuted,
    fontSize: 13,
    fontWeight: '600',
  },
  contentTabTextActive: {
    color: TOKENS.teal,
    fontWeight: '700',
  },
  tabContent: {
    paddingHorizontal: 16,
  },
  emptyTabBox: {
    paddingVertical: 40,
    alignItems: 'center',
    backgroundColor: TOKENS.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: TOKENS.border,
  },
  emptyIconCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: TOKENS.tealSoft,
    borderWidth: 1,
    borderColor: TOKENS.borderActive,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  emptyTabText: {
    color: TOKENS.textMuted,
    fontSize: 13.5,
    fontWeight: '600',
    marginBottom: 14,
  },
  createShortcutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: TOKENS.teal,
    paddingHorizontal: 16,
    minHeight: 44,
    borderRadius: 11,
  },
  createShortcutText: {
    color: TOKENS.actionText,
    fontSize: 12.5,
    fontWeight: '800',
  },
  postItem: {
    backgroundColor: TOKENS.surface,
    borderWidth: 1,
    borderColor: TOKENS.border,
    borderRadius: 15,
    padding: 14,
    marginBottom: 10,
  },
  postText: {
    color: TOKENS.textPrimary,
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 10,
  },
  postImg: {
    width: '100%',
    height: 170,
    borderRadius: 11,
    backgroundColor: TOKENS.raised,
    marginBottom: 10,
  },
  postMeta: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: TOKENS.border,
    paddingTop: 9,
  },
  postDate: {
    color: TOKENS.textMuted,
    fontSize: 11.5,
  },
  postStats: {
    flexDirection: 'row',
    gap: 14,
  },
  postStatPair: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  postStat: {
    color: TOKENS.textMuted,
    fontSize: 12,
    fontWeight: '600',
  },
  reelsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  reelThumb: {
    width: (screenWidth - 48) / 3,
    height: 148,
    borderRadius: 12,
    backgroundColor: TOKENS.oceanDepth,
    borderWidth: 1,
    borderColor: TOKENS.border,
    overflow: 'hidden',
    position: 'relative',
  },
  reelThumbImg: {
    width: '100%',
    height: '100%',
  },
  reelThumbFallback: {
    width: '100%',
    height: '100%',
    backgroundColor: TOKENS.oceanDepth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reelOverlay: {
    position: 'absolute',
    bottom: 7,
    left: 7,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: TOKENS.scrim,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 8,
  },
  reelLikes: {
    color: TOKENS.textPrimary,
    fontSize: 10.5,
    fontWeight: '700',
  },
  prodRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: TOKENS.surface,
    borderWidth: 1,
    borderColor: TOKENS.border,
    borderRadius: 14,
    padding: 11,
    marginBottom: 9,
    gap: 12,
  },
  prodImg: {
    width: 50,
    height: 50,
    borderRadius: 10,
    backgroundColor: TOKENS.raised,
  },
  prodImgPlaceholder: {
    width: 50,
    height: 50,
    borderRadius: 10,
    backgroundColor: TOKENS.raised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  prodInfoCol: {
    flex: 1,
  },
  prodTitle: {
    color: TOKENS.textPrimary,
    fontSize: 13.5,
    fontWeight: '700',
  },
  prodPrice: {
    color: TOKENS.teal,
    fontSize: 12,
    fontWeight: '700',
    marginTop: 2,
  },
  safetyTriggerBtn: {
    minWidth: 44,
    minHeight: 44,
    borderRadius: 22,
    backgroundColor: TOKENS.raised,
    borderWidth: 1,
    borderColor: TOKENS.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  legalSectionCard: {
    backgroundColor: TOKENS.surface,
    marginHorizontal: 16,
    marginTop: 20,
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: TOKENS.border,
  },
  legalSectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 10,
  },
  legalSectionTitle: {
    color: TOKENS.textPrimary,
    fontSize: 15,
    fontWeight: '800',
  },
  legalLinkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 44,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 11,
    backgroundColor: TOKENS.raised,
    borderWidth: 1,
    borderColor: TOKENS.border,
    marginBottom: 8,
  },
  legalLinkLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  legalLinkLabel: {
    color: TOKENS.textPrimary,
    fontSize: 13.5,
    fontWeight: '600',
  },
  deletionDivider: {
    height: 1,
    backgroundColor: TOKENS.border,
    marginVertical: 10,
  },
  deletionActionBox: {
    gap: 10,
  },
  deletionHint: {
    color: TOKENS.textMuted,
    fontSize: 12,
    lineHeight: 17,
  },
  deleteAccountBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: TOKENS.danger,
    backgroundColor: TOKENS.oceanDepth,
    paddingHorizontal: 14,
  },
  deleteAccountBtnText: {
    color: TOKENS.danger,
    fontSize: 13.5,
    fontWeight: '800',
  },
  pendingDeletionBox: {
    backgroundColor: TOKENS.oceanDepth,
    borderWidth: 1,
    borderColor: TOKENS.accent,
    borderRadius: 12,
    padding: 12,
    gap: 8,
  },
  pendingDeletionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  pendingDeletionTitle: {
    color: TOKENS.accent,
    fontSize: 13.5,
    fontWeight: '800',
  },
  pendingDeletionBody: {
    color: TOKENS.textSecondary,
    fontSize: 12.5,
    lineHeight: 18,
  },
  cancelDeletionBtn: {
    minHeight: 44,
    borderRadius: 11,
    backgroundColor: TOKENS.teal,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  cancelDeletionBtnText: {
    color: TOKENS.actionText,
    fontSize: 13.5,
    fontWeight: '800',
  },
  deletionBtnDisabled: {
    opacity: 0.6,
  },
});
