'use server';

import { revalidatePath } from 'next/cache';
import {
  createServiceSupabaseClient,
  createSupabaseServerClient,
  getCurrentUser,
} from '../supabase/server';
import { scanAndPromoteQuarantinedMedia } from '../media/quarantine-scan-service';
import {
  handleIdentityChangeVerificationCheck,
  prepareIdentityChangePrecheck,
} from '../verification/blue-star-service';

function safeRevalidatePath(path: string) {
  try {
    revalidatePath(path);
  } catch {
    // Graceful no-op outside active Next.js request store
  }
}

export interface ActionResponse<T = unknown> {
  success: boolean;
  message?: string;
  error?: string | null;
  data?: T;
}

export interface FullProfileUpdatePayload {
  // Identity & Visuals
  displayName: string;
  username: string;
  accountType?: 'personal' | 'creator' | 'business' | 'organization';
  pronouns?: string;
  bio?: string;
  website?: string;
  avatarUrl?: string | null;
  coverUrl?: string | null;

  // Personal
  firstName?: string;
  lastName?: string;
  dateOfBirth?: string;
  gender?: string;
  relationshipStatus?: string;
  address?: string;
  phone?: string;

  // Roots & Geography
  country?: string;
  island?: string;
  city?: string;
  originCountryId?: string;
  currentCity?: string;
  culturalInterests?: string[];

  // Professional & Education
  jobTitle?: string;
  employer?: string;
  industry?: string;
  education?: string;
  school?: string;
  skills?: string[];
  professionalBio?: string;

  // Social
  socialLinks?: Record<string, string>;

  // Privacy
  profileVisibility?: 'public' | 'followers' | 'private';
  dobVisibility?: 'public' | 'followers' | 'private';
  addressVisibility?: 'public' | 'followers' | 'private';
  relationshipVisibility?: 'public' | 'followers' | 'private';
  onlineStatusEnabled?: boolean;
  messagingPermission?: string;
  interactionPermission?: string;
}

const RESERVED_USERNAMES = new Set([
  'admin',
  'superadmin',
  'administrator',
  'tukubi',
  'tukubiofficial',
  'officialtukubi',
  'tukubisupport',
  'tukubicreators',
  'tukubibusiness',
  'tukubiculture',
  'tukubidiaspora',
  'tukubinews',
  'system',
  'support',
  'staff',
  'moderator',
  'help',
  'api',
  'root',
  'auth',
  'login',
  'signup',
  'profile',
  'settings',
  'search',
  'explore',
  'create',
  'messages',
  'notifications',
  'financial-center',
  'creator-studio',
]);

/**
 * 1. Update Basic Profile Info (display name, username, bio, pronouns, website)
 */
export async function updateProfileBasicAction(
  _prev: ActionResponse,
  formData: FormData
): Promise<ActionResponse> {
  const user = await getCurrentUser();
  if (!user) return { success: false, error: 'Sign in required.' };

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { success: false, error: 'Database service unavailable.' };

  const displayName = String(formData.get('displayName') ?? '').trim();
  const rawUsername = String(formData.get('username') ?? '').trim().toLowerCase();
  const bio = String(formData.get('bio') ?? '').trim();
  const pronouns = String(formData.get('pronouns') ?? '').trim();
  let website = String(formData.get('website') ?? '').trim();

  if (!displayName) {
    return { success: false, error: 'Display name is required.' };
  }
  if (displayName.length > 100) {
    return { success: false, error: 'Display name cannot exceed 100 characters.' };
  }

  // Validate username
  const username = rawUsername || user.username;
  if (!/^[a-z0-9_.]{3,30}$/.test(username)) {
    return {
      success: false,
      error: 'Username must be 3-30 characters and contain only lowercase letters, numbers, underscores, or periods.',
    };
  }

  if (RESERVED_USERNAMES.has(username) && username !== user.username) {
    return { success: false, error: 'This username is reserved by the system.' };
  }

  // Check username uniqueness if changed
  if (username !== user.username) {
    const { data: collision } = await supabase
      .from('profiles')
      .select('id')
      .ilike('username', username)
      .neq('id', user.id)
      .maybeSingle();

    if (collision) {
      return { success: false, error: 'Username is already in use by another member.' };
    }
  }

  if (bio.length > 500) {
    return { success: false, error: 'Bio cannot exceed 500 characters.' };
  }

  if (pronouns.length > 50) {
    return { success: false, error: 'Pronouns cannot exceed 50 characters.' };
  }

  if (website && !/^https?:\/\//i.test(website)) {
    website = `https://${website}`;
  }
  if (website && !/^https?:\/\/[a-z0-9.-]+\.[a-z]{2,}/i.test(website)) {
    return { success: false, error: 'Please enter a valid website URL.' };
  }

  const serviceSupabase = await createServiceSupabaseClient();
  const identityPrecheck = await prepareIdentityChangePrecheck({
    supabase,
    serviceSupabase,
    userId: user.id,
    fallbackUsername: user.username,
    fallbackDisplayName: user.displayName,
    nextUsername: username,
    nextDisplayName: displayName,
  });

  if (!identityPrecheck.allowed) {
    return { success: false, error: identityPrecheck.error };
  }

  const { error } = await supabase
    .from('profiles')
    .update({
      display_name: displayName,
      username,
      bio: bio || null,
      pronouns: pronouns || null,
      website: website || null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', user.id);

  if (error) {
    return { success: false, error: error.message };
  }

  const verificationCheck = serviceSupabase
    ? await handleIdentityChangeVerificationCheck(serviceSupabase, {
        userId: user.id,
        previousUsername: identityPrecheck.previousUsername,
        nextUsername: username,
        previousDisplayName: identityPrecheck.previousDisplayName,
        nextDisplayName: displayName,
        wasVerifiedNonOfficial: identityPrecheck.wasVerifiedNonOfficial,
      })
    : { rereviewTriggered: false };

  safeRevalidatePath('/profile');
  safeRevalidatePath(`/profile/${username}`);
  safeRevalidatePath(`/profile/${user.username}`);
  safeRevalidatePath('/settings');

  return {
    success: true,
    message: verificationCheck.rereviewTriggered
      ? 'Profile information updated. Your Blue Star verification has been paused for an automatic identity re-review.'
      : 'Profile information updated successfully.',
  };
}

/**
 * 2. Update Personal Info (first name, last name, DOB, gender, relationship, location, phone)
 */
export async function updateProfilePersonalInfoAction(
  _prev: ActionResponse,
  formData: FormData
): Promise<ActionResponse> {
  const user = await getCurrentUser();
  if (!user) return { success: false, error: 'Sign in required.' };

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { success: false, error: 'Database service unavailable.' };

  const firstName = String(formData.get('firstName') ?? '').trim();
  const lastName = String(formData.get('lastName') ?? '').trim();
  const dateOfBirth = String(formData.get('dateOfBirth') ?? '').trim();
  const gender = String(formData.get('gender') ?? '').trim();
  const relationshipStatus = String(formData.get('relationshipStatus') ?? '').trim();
  const country = String(formData.get('country') ?? '').trim();
  const island = String(formData.get('island') ?? '').trim();
  const city = String(formData.get('city') ?? '').trim();
  const address = String(formData.get('address') ?? '').trim();
  const phone = String(formData.get('phone') ?? '').trim();

  // Validate DOB format if provided
  let formattedDob: string | null = null;
  if (dateOfBirth) {
    const parsed = new Date(dateOfBirth);
    if (isNaN(parsed.getTime())) {
      return { success: false, error: 'Invalid date of birth provided.' };
    }
    // Must not be in the future
    if (parsed > new Date()) {
      return { success: false, error: 'Date of birth cannot be in the future.' };
    }
    formattedDob = parsed.toISOString().split('T')[0];
  }

  const { error } = await supabase
    .from('profiles')
    .update({
      first_name: firstName || null,
      last_name: lastName || null,
      date_of_birth: formattedDob,
      gender: gender || null,
      relationship_status: relationshipStatus || null,
      country: country || null,
      island: island || null,
      city: city || null,
      address: address || null,
      phone: phone || null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', user.id);

  if (error) {
    return { success: false, error: error.message };
  }

  revalidatePath('/profile');
  revalidatePath(`/profile/${user.username}`);
  revalidatePath('/settings');

  return { success: true, message: 'Personal details updated successfully.' };
}

/**
 * 3. Update Professional & Educational Info
 */
export async function updateProfileProfessionalAction(
  _prev: ActionResponse,
  formData: FormData
): Promise<ActionResponse> {
  const user = await getCurrentUser();
  if (!user) return { success: false, error: 'Sign in required.' };

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { success: false, error: 'Database service unavailable.' };

  const jobTitle = String(formData.get('jobTitle') ?? '').trim();
  const employer = String(formData.get('employer') ?? '').trim();
  const industry = String(formData.get('industry') ?? '').trim();
  const education = String(formData.get('education') ?? '').trim();
  const school = String(formData.get('school') ?? '').trim();
  const rawSkills = String(formData.get('skills') ?? '').trim();
  const professionalBio = String(formData.get('professionalBio') ?? '').trim();

  const skills = rawSkills
    ? rawSkills.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 20)
    : [];

  const { error } = await supabase
    .from('profiles')
    .update({
      job_title: jobTitle || null,
      employer: employer || null,
      industry: industry || null,
      education: education || null,
      school: school || null,
      skills,
      professional_bio: professionalBio || null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', user.id);

  if (error) {
    return { success: false, error: error.message };
  }

  revalidatePath('/profile');
  revalidatePath(`/profile/${user.username}`);
  revalidatePath('/settings');

  return { success: true, message: 'Career & education details updated.' };
}

/**
 * 4. Update Social Links
 */
export async function updateProfileSocialAction(
  _prev: ActionResponse,
  formData: FormData
): Promise<ActionResponse> {
  const user = await getCurrentUser();
  if (!user) return { success: false, error: 'Sign in required.' };

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { success: false, error: 'Database service unavailable.' };

  const instagram = String(formData.get('instagram') ?? '').trim().replace(/^@/, '');
  const twitter = String(formData.get('twitter') ?? '').trim().replace(/^@/, '');
  const tiktok = String(formData.get('tiktok') ?? '').trim().replace(/^@/, '');
  const linkedin = String(formData.get('linkedin') ?? '').trim();
  const youtube = String(formData.get('youtube') ?? '').trim();
  const facebook = String(formData.get('facebook') ?? '').trim();

  const socialLinks: Record<string, string> = {};
  if (instagram) socialLinks.instagram = instagram;
  if (twitter) socialLinks.twitter = twitter;
  if (tiktok) socialLinks.tiktok = tiktok;
  if (linkedin) socialLinks.linkedin = linkedin;
  if (youtube) socialLinks.youtube = youtube;
  if (facebook) socialLinks.facebook = facebook;

  const { error } = await supabase
    .from('profiles')
    .update({
      social_links: socialLinks,
      updated_at: new Date().toISOString(),
    })
    .eq('id', user.id);

  if (error) {
    return { success: false, error: error.message };
  }

  revalidatePath('/profile');
  revalidatePath(`/profile/${user.username}`);
  revalidatePath('/settings');

  return { success: true, message: 'Social links updated.' };
}

/**
 * 5. Update Profile Privacy Settings
 */
export async function updateProfilePrivacyAction(
  _prev: ActionResponse,
  formData: FormData
): Promise<ActionResponse> {
  const user = await getCurrentUser();
  if (!user) return { success: false, error: 'Sign in required.' };

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { success: false, error: 'Database service unavailable.' };

  const profileVisibility = String(formData.get('profileVisibility') ?? 'public');
  const dobVisibility = String(formData.get('dobVisibility') ?? 'private');
  const addressVisibility = String(formData.get('addressVisibility') ?? 'private');
  const relationshipVisibility = String(formData.get('relationshipVisibility') ?? 'public');
  const onlineStatusEnabled = formData.get('onlineStatusEnabled') === 'true' || formData.get('onlineStatusEnabled') === 'on';
  const messagingPermission = String(formData.get('messagingPermission') ?? 'everyone');
  const interactionPermission = String(formData.get('interactionPermission') ?? 'everyone');

  const validVisibilities = ['public', 'followers', 'private'];
  const pVis = validVisibilities.includes(profileVisibility) ? profileVisibility : 'public';
  const dobVis = validVisibilities.includes(dobVisibility) ? dobVisibility : 'private';
  const addrVis = validVisibilities.includes(addressVisibility) ? addressVisibility : 'private';
  const relVis = validVisibilities.includes(relationshipVisibility) ? relationshipVisibility : 'public';

  const { error } = await supabase
    .from('profiles')
    .update({
      profile_visibility: pVis,
      dob_visibility: dobVis,
      address_visibility: addrVis,
      relationship_visibility: relVis,
      online_status_enabled: onlineStatusEnabled,
      messaging_permission: messagingPermission,
      interaction_permission: interactionPermission,
      is_private: pVis === 'private',
      updated_at: new Date().toISOString(),
    })
    .eq('id', user.id);

  if (error) {
    return { success: false, error: error.message };
  }

  revalidatePath('/profile');
  revalidatePath(`/profile/${user.username}`);
  revalidatePath('/settings');

  return { success: true, message: 'Privacy controls updated successfully.' };
}

/**
 * 6. Upload Avatar via Private Media Quarantine & Safety Scan Pipeline
 */
export async function uploadAvatarAction(formData: FormData): Promise<ActionResponse<{ url: string }>> {
  const user = await getCurrentUser();
  if (!user) return { success: false, error: 'Sign in required.' };

  const supabase = await createSupabaseServerClient();
  const serviceClient = await createServiceSupabaseClient();
  if (!supabase || !serviceClient) {
    return { success: false, error: 'Database service unavailable.' };
  }

  const file = formData.get('file') as File | null;
  if (!file || typeof file === 'string') {
    return { success: false, error: 'No image file provided.' };
  }

  const normalizedMime = file.type.toLowerCase().split(';')[0].trim();
  const allowedMimeTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic'];
  if (!allowedMimeTypes.includes(normalizedMime)) {
    return { success: false, error: 'Only JPG, PNG, WebP, GIF, and HEIC images are supported.' };
  }

  const MAX_SIZE = 5 * 1024 * 1024; // 5MB
  if (file.size > MAX_SIZE) {
    return { success: false, error: 'Avatar image cannot exceed 5MB.' };
  }

  const ext = (file.name.split('.').pop()?.toLowerCase() || 'jpg').replace(/[^a-z0-9]/g, '') || 'jpg';
  const uniqueSuffix = Math.random().toString(36).slice(2, 8);
  const filePath = `${user.id}/avatar-${Date.now()}-${uniqueSuffix}.${ext}`;

  const arrayBuffer = await file.arrayBuffer();
  const bytes = new Uint8Array(arrayBuffer);

  const { error: uploadError } = await serviceClient.storage
    .from('media-quarantine')
    .upload(filePath, bytes, {
      contentType: normalizedMime,
      upsert: false,
    });

  if (uploadError) {
    return { success: false, error: `Upload failed: ${uploadError.message}` };
  }

  const scanResult = await scanAndPromoteQuarantinedMedia({
    serviceClient,
    userId: user.id,
    quarantinePath: filePath,
    targetBucket: 'avatars',
    surface: 'avatar',
    mediaKind: 'image',
    mimeType: normalizedMime,
    originalFileName: file.name,
  });

  if (scanResult.status === 'quarantined_review') {
    return {
      success: false,
      error: scanResult.message || 'Your profile photo is held for safety review and was not published.',
    };
  }

  if (scanResult.status !== 'ready') {
    return {
      success: false,
      error: scanResult.error || 'Avatar upload violates Tukubi Safety Policies.',
    };
  }

  const publicUrl = scanResult.url;

  // Update profile record with new scanned & promoted avatar URL
  const { error: updateError } = await supabase
    .from('profiles')
    .update({
      avatar_url: publicUrl,
      updated_at: new Date().toISOString(),
    })
    .eq('id', user.id);

  if (updateError) {
    return { success: false, error: `Failed to save avatar URL: ${updateError.message}` };
  }

  // Also sync avatar to auth user metadata so session reflects it immediately
  await supabase.auth.updateUser({
    data: { avatar_url: publicUrl },
  });

  safeRevalidatePath('/profile');
  safeRevalidatePath(`/profile/${user.username}`);
  safeRevalidatePath('/settings');

  return { success: true, message: 'Profile photo updated!', data: { url: publicUrl } };
}

/**
 * 7. Upload Cover Banner via Private Media Quarantine & Safety Scan Pipeline
 */
export async function uploadCoverAction(formData: FormData): Promise<ActionResponse<{ url: string }>> {
  const user = await getCurrentUser();
  if (!user) return { success: false, error: 'Sign in required.' };

  const supabase = await createSupabaseServerClient();
  const serviceClient = await createServiceSupabaseClient();
  if (!supabase || !serviceClient) {
    return { success: false, error: 'Database service unavailable.' };
  }

  const file = formData.get('file') as File | null;
  if (!file || typeof file === 'string') {
    return { success: false, error: 'No banner image file provided.' };
  }

  const normalizedMime = file.type.toLowerCase().split(';')[0].trim();
  const allowedMimeTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/heic'];
  if (!allowedMimeTypes.includes(normalizedMime)) {
    return { success: false, error: 'Only JPG, PNG, WebP, and HEIC images are supported for banners.' };
  }

  const MAX_SIZE = 10 * 1024 * 1024; // 10MB
  if (file.size > MAX_SIZE) {
    return { success: false, error: 'Banner image cannot exceed 10MB.' };
  }

  const ext = (file.name.split('.').pop()?.toLowerCase() || 'jpg').replace(/[^a-z0-9]/g, '') || 'jpg';
  const uniqueSuffix = Math.random().toString(36).slice(2, 8);
  const filePath = `${user.id}/cover-${Date.now()}-${uniqueSuffix}.${ext}`;

  const arrayBuffer = await file.arrayBuffer();
  const bytes = new Uint8Array(arrayBuffer);

  const { error: uploadError } = await serviceClient.storage
    .from('media-quarantine')
    .upload(filePath, bytes, {
      contentType: normalizedMime,
      upsert: false,
    });

  if (uploadError) {
    return { success: false, error: `Banner upload failed: ${uploadError.message}` };
  }

  const scanResult = await scanAndPromoteQuarantinedMedia({
    serviceClient,
    userId: user.id,
    quarantinePath: filePath,
    targetBucket: 'avatars',
    surface: 'banner',
    mediaKind: 'image',
    mimeType: normalizedMime,
    originalFileName: file.name,
  });

  if (scanResult.status === 'quarantined_review') {
    return {
      success: false,
      error: scanResult.message || 'Your cover photo is held for safety review and was not published.',
    };
  }

  if (scanResult.status !== 'ready') {
    return {
      success: false,
      error: scanResult.error || 'Banner upload violates Tukubi Safety Policies.',
    };
  }

  const publicUrl = scanResult.url;

  const { error: updateError } = await supabase
    .from('profiles')
    .update({
      cover_url: publicUrl,
      banner_url: publicUrl,
      updated_at: new Date().toISOString(),
    })
    .eq('id', user.id);

  if (updateError) {
    return { success: false, error: `Failed to save banner: ${updateError.message}` };
  }

  safeRevalidatePath('/profile');
  safeRevalidatePath(`/profile/${user.username}`);
  safeRevalidatePath('/settings');

  return { success: true, message: 'Cover photo updated!', data: { url: publicUrl } };
}

/**
 * 8. Remove Cover Banner
 */
export async function removeCoverAction(): Promise<ActionResponse> {
  const user = await getCurrentUser();
  if (!user) return { success: false, error: 'Sign in required.' };

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { success: false, error: 'Database service unavailable.' };

  const { error } = await supabase
    .from('profiles')
    .update({
      cover_url: null,
      banner_url: null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', user.id);

  if (error) {
    return { success: false, error: error.message };
  }

  revalidatePath('/profile');
  revalidatePath(`/profile/${user.username}`);
  revalidatePath('/settings');

  return { success: true, message: 'Cover banner removed.' };
}

/**
 * 9. Comprehensive Full Profile Update (Unified single-save action)
 */
export async function updateFullProfileAction(
  payload: FullProfileUpdatePayload
): Promise<ActionResponse<{ username: string }>> {
  const user = await getCurrentUser();
  if (!user) return { success: false, error: 'Sign in required.' };

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { success: false, error: 'Database service unavailable.' };

  const displayName = (payload.displayName || '').trim();
  const rawUsername = (payload.username || '').trim().toLowerCase();
  const bio = (payload.bio || '').trim();
  const pronouns = (payload.pronouns || '').trim();
  let website = (payload.website || '').trim();

  if (!displayName) {
    return { success: false, error: 'Display name is required.' };
  }
  if (displayName.length > 100) {
    return { success: false, error: 'Display name cannot exceed 100 characters.' };
  }

  const username = rawUsername || user.username;
  if (!/^[a-z0-9_.]{3,30}$/.test(username)) {
    return {
      success: false,
      error: 'Username must be 3-30 characters and contain only lowercase letters, numbers, underscores, or periods.',
    };
  }

  if (RESERVED_USERNAMES.has(username) && username !== user.username) {
    return { success: false, error: 'This username is reserved by the platform.' };
  }

  if (username !== user.username) {
    const { data: collision } = await supabase
      .from('profiles')
      .select('id')
      .ilike('username', username)
      .neq('id', user.id)
      .maybeSingle();

    if (collision) {
      return { success: false, error: 'Username is already taken by another member.' };
    }
  }

  if (bio.length > 500) {
    return { success: false, error: 'Bio cannot exceed 500 characters.' };
  }

  if (pronouns.length > 50) {
    return { success: false, error: 'Pronouns cannot exceed 50 characters.' };
  }

  if (website && !/^https?:\/\//i.test(website)) {
    website = `https://${website}`;
  }
  if (website && !/^https?:\/\/[a-z0-9.-]+\.[a-z]{2,}/i.test(website)) {
    return { success: false, error: 'Please enter a valid website URL.' };
  }

  // Validate DOB if provided
  let formattedDob: string | null = null;
  if (payload.dateOfBirth) {
    const parsed = new Date(payload.dateOfBirth);
    if (!isNaN(parsed.getTime())) {
      if (parsed > new Date()) {
        return { success: false, error: 'Date of birth cannot be in the future.' };
      }
      formattedDob = parsed.toISOString().split('T')[0];
    }
  }

  // Account type validation
  const validAccountTypes = ['personal', 'creator', 'business', 'organization'] as const;
  const requestedAccountType = payload.accountType && validAccountTypes.includes(payload.accountType)
    ? payload.accountType
    : 'personal';

  // Sanitized privacy values
  const validVis = ['public', 'followers', 'private'];
  const pVis = validVis.includes(payload.profileVisibility || '') ? payload.profileVisibility! : 'public';
  const dobVis = validVis.includes(payload.dobVisibility || '') ? payload.dobVisibility! : 'private';
  const addrVis = validVis.includes(payload.addressVisibility || '') ? payload.addressVisibility! : 'private';
  const relVis = validVis.includes(payload.relationshipVisibility || '') ? payload.relationshipVisibility! : 'public';

  const updateFields: Record<string, any> = {
    display_name: displayName,
    username,
    bio: bio || null,
    pronouns: pronouns || null,
    website: website || null,
    account_type: requestedAccountType,
    first_name: payload.firstName ? payload.firstName.trim() : null,
    last_name: payload.lastName ? payload.lastName.trim() : null,
    date_of_birth: formattedDob,
    gender: payload.gender ? payload.gender.trim() : null,
    relationship_status: payload.relationshipStatus ? payload.relationshipStatus.trim() : null,
    country: payload.country ? payload.country.trim() : null,
    island: payload.island ? payload.island.trim() : null,
    city: payload.city ? payload.city.trim() : null,
    origin_country_id: payload.originCountryId ? payload.originCountryId.trim() : null,
    current_city: payload.currentCity ? payload.currentCity.trim() : null,
    address: payload.address ? payload.address.trim() : null,
    phone: payload.phone ? payload.phone.trim() : null,
    job_title: payload.jobTitle ? payload.jobTitle.trim() : null,
    employer: payload.employer ? payload.employer.trim() : null,
    industry: payload.industry ? payload.industry.trim() : null,
    education: payload.education ? payload.education.trim() : null,
    school: payload.school ? payload.school.trim() : null,
    skills: Array.isArray(payload.skills) ? payload.skills.slice(0, 20) : [],
    professional_bio: payload.professionalBio ? payload.professionalBio.trim() : null,
    social_links: payload.socialLinks || {},
    profile_visibility: pVis,
    dob_visibility: dobVis,
    address_visibility: addrVis,
    relationship_visibility: relVis,
    online_status_enabled: payload.onlineStatusEnabled !== false,
    messaging_permission: payload.messagingPermission || 'everyone',
    interaction_permission: payload.interactionPermission || 'everyone',
    is_private: pVis === 'private',
    updated_at: new Date().toISOString(),
  };

  if (payload.culturalInterests && Array.isArray(payload.culturalInterests)) {
    updateFields.cultural_interests = payload.culturalInterests.slice(0, 15);
  }

  if (payload.avatarUrl !== undefined) {
    updateFields.avatar_url = payload.avatarUrl;
  }

  if (payload.coverUrl !== undefined) {
    updateFields.cover_url = payload.coverUrl;
    updateFields.banner_url = payload.coverUrl;
  }

  const serviceSupabase = await createServiceSupabaseClient();
  const identityPrecheck = await prepareIdentityChangePrecheck({
    supabase,
    serviceSupabase,
    userId: user.id,
    fallbackUsername: user.username,
    fallbackDisplayName: user.displayName,
    nextUsername: username,
    nextDisplayName: displayName,
  });

  if (!identityPrecheck.allowed) {
    return { success: false, error: identityPrecheck.error };
  }

  const { error } = await supabase
    .from('profiles')
    .update(updateFields)
    .eq('id', user.id);

  if (error) {
    return { success: false, error: error.message };
  }

  const verificationCheck = serviceSupabase
    ? await handleIdentityChangeVerificationCheck(serviceSupabase, {
        userId: user.id,
        previousUsername: identityPrecheck.previousUsername,
        nextUsername: username,
        previousDisplayName: identityPrecheck.previousDisplayName,
        nextDisplayName: displayName,
        wasVerifiedNonOfficial: identityPrecheck.wasVerifiedNonOfficial,
      })
    : { rereviewTriggered: false };

  // Also sync avatar if updated
  if (payload.avatarUrl) {
    await supabase.auth.updateUser({
      data: { avatar_url: payload.avatarUrl },
    });
  }

  safeRevalidatePath('/profile');
  safeRevalidatePath(`/profile/${username}`);
  safeRevalidatePath(`/profile/${user.username}`);
  safeRevalidatePath('/settings');

  const { track } = await import('../monitoring/analytics');
  track('profile_completed', { accountType: requestedAccountType }, user.id);

  return {
    success: true,
    message: verificationCheck.rereviewTriggered
      ? 'Profile updated. Your Blue Star verification has been paused for an automatic identity re-review.'
      : 'Profile updated successfully!',
    data: { username },
  };
}

