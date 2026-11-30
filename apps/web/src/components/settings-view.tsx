'use client';

import React, { useState, useTransition } from 'react';
import {
  User,
  Shield,
  Bell,
  Lock,
  Palette,
  Globe,
  Download,
  AlertTriangle,
  CheckCircle,
  AlertCircle,
  Loader2,
  Phone,
  Mail,
  Camera,
  LogOut,
  ChevronRight,
  Sparkles,
  Smartphone,
  MapPin,
  Share2,
  BellRing,
  ExternalLink,
} from 'lucide-react';
import Link from 'next/link';
import { useAuth } from './auth-provider';
import { usePwa } from './pwa/pwa-provider';
import { useDeviceCapabilities } from '../hooks/useDeviceCapabilities';
import { AvatarUpload, CoverUpload } from './avatar-upload';
import BlueStarBadge from './blue-star-badge';
import OfficialBadge from './official/official-badge';
import {
  updateProfileBasicAction,
  updateProfilePersonalInfoAction,
  updateProfileProfessionalAction,
  updateProfileSocialAction,
  updateProfilePrivacyAction,
  type ActionResponse,
} from '../lib/profile/profile-actions';
import {
  updateAccountAction,
  updatePasswordAction,
  updateNotificationPreferencesAction,
  updateThemeAction,
  updateLanguageAction,
  exportAccountDataAction,
  deactivateAccountAction,
  reactivateAccountAction,
  requestAccountDeletionAction,
  cancelAccountDeletionAction,
} from '../lib/settings/settings-actions';
import type { ProfileData } from './profile-edit-modal';
import { useTranslation, isLocale, LOCALE_DETAILS, LOCALES } from '@caribbean/localization';

export interface NotificationPrefsData {
  push_enabled: boolean;
  email_enabled: boolean;
  sms_enabled: boolean;
  likes_enabled: boolean;
  comments_enabled: boolean;
  follows_enabled: boolean;
  mentions_enabled: boolean;
  messages_enabled: boolean;
  community_enabled: boolean;
  payments_enabled: boolean;
  marketing_enabled: boolean;
}

interface SettingsViewProps {
  initialProfile: ProfileData & {
    created_at?: string;
    theme_preference?: string | null;
    language_preference?: string | null;
    status?: string | null;
  };
  initialNotificationPrefs: NotificationPrefsData;
  userEmail: string;
}

type SettingsSection =
  | 'account'
  | 'profile'
  | 'privacy'
  | 'notifications'
  | 'security'
  | 'appearance'
  | 'language'
  | 'install'
  | 'data'
  | 'management';

export default function SettingsView({
  initialProfile,
  initialNotificationPrefs,
  userEmail,
}: SettingsViewProps) {
  const { user, signOut, refresh } = useAuth();
  const pwa = usePwa();
  const device = useDeviceCapabilities({ userId: user?.id });
  const { t, setLocale, locale: currentLocale } = useTranslation();
  const [activeSection, setActiveSection] = useState<SettingsSection>('account');
  const [profile, setProfile] = useState(initialProfile);
  const [notifPrefs, setNotifPrefs] = useState(initialNotificationPrefs);
  const [isPending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<{ error: string | null; success: string | null }>({
    error: null,
    success: null,
  });

  // Danger zone confirmation state
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [showDeleteModal, setShowDeleteModal] = useState(false);

  const handleGenericSubmit = (
    e: React.FormEvent<HTMLFormElement>,
    actionFn: (prev: ActionResponse, fd: FormData) => Promise<ActionResponse>
  ) => {
    e.preventDefault();
    setFeedback({ error: null, success: null });
    const formData = new FormData(e.currentTarget);

    startTransition(async () => {
      try {
        const res = await actionFn({ success: false }, formData);
        if (res.success) {
          setFeedback({ error: null, success: res.message || 'Saved successfully.' });
          await refresh();
        } else {
          setFeedback({ error: res.error || 'Failed to save changes.', success: null });
        }
      } catch {
        setFeedback({ error: 'A network error occurred. Please try again.', success: null });
      }
    });
  };

  const handleDownloadData = () => {
    startTransition(async () => {
      setFeedback({ error: null, success: null });
      try {
        const res = await exportAccountDataAction();
        if (res.success && res.data?.exportJson) {
          const blob = new Blob([res.data.exportJson], { type: 'application/json' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `tukubi-account-data-${profile.username}.json`;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          URL.revokeObjectURL(url);
          setFeedback({ error: null, success: 'Account data package downloaded.' });
        } else {
          setFeedback({ error: res.error || 'Export failed.', success: null });
        }
      } catch {
        setFeedback({ error: 'Failed to export account data.', success: null });
      }
    });
  };

  const handleThemeChange = (theme: string) => {
    const normalized = theme === 'island-daylight' || theme === 'light' ? 'island-daylight' : 'island-vibes';
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-theme', normalized);
      document.documentElement.classList.toggle('dark', normalized !== 'island-daylight');
    }
    setProfile((p) => ({ ...p, theme_preference: normalized }));
    startTransition(async () => {
      const res = await updateThemeAction(normalized);
      if (res.success) {
        setFeedback({ error: null, success: res.message || 'Theme updated.' });
      } else {
        setFeedback({ error: res.error || 'Failed to update theme.', success: null });
      }
    });
  };

  const handleLanguageChange = (lang: string) => {
    if (!isLocale(lang)) return;
    setLocale(lang);
    setProfile((p) => ({ ...p, language_preference: lang }));
    startTransition(async () => {
      const res = await updateLanguageAction(lang);
      if (res.success) {
        setFeedback({ error: null, success: res.message || t('settings.language_updated') });
      } else {
        setFeedback({ error: res.error || 'Failed to update language.', success: null });
      }
    });
  };

  const handleDeactivate = () => {
    startTransition(async () => {
      const isDeactivated = profile.status === 'deactivated';
      const res = isDeactivated ? await reactivateAccountAction() : await deactivateAccountAction();
      if (res.success) {
        setProfile((p) => ({ ...p, status: isDeactivated ? 'active' : 'deactivated' }));
        setFeedback({ error: null, success: res.message || 'Account status updated.' });
      } else {
        setFeedback({ error: res.error || 'Failed to update status.', success: null });
      }
    });
  };

  const handleCancelDeletion = () => {
    startTransition(async () => {
      const res = await cancelAccountDeletionAction();
      if (res.success) {
        setProfile((p) => ({ ...p, status: 'active' }));
        setFeedback({ error: null, success: res.message || 'Account deletion cancelled.' });
      } else {
        setFeedback({ error: res.error || 'Failed to cancel deletion.', success: null });
      }
    });
  };

  const handleConfirmPermanentDeletion = () => {
    startTransition(async () => {
      const res = await requestAccountDeletionAction('User confirmed deletion in settings');
      if (res.success) {
        setProfile((p) => ({ ...p, status: 'pending_deletion' }));
        setShowDeleteModal(false);
        setFeedback({ error: null, success: res.message || 'Account scheduled for permanent deletion in 30 days.' });
        setTimeout(async () => {
          await signOut();
        }, 2000);
      } else {
        setFeedback({ error: res.error || 'Failed to schedule deletion.', success: null });
      }
    });
  };

  const navItems: Array<{ id: SettingsSection; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'account', label: 'Account', icon: User },
    { id: 'profile', label: 'Edit Profile', icon: Camera },
    { id: 'privacy', label: 'Privacy & Safety', icon: Shield },
    { id: 'notifications', label: 'Notifications', icon: Bell },
    { id: 'security', label: 'Security & Password', icon: Lock },
    { id: 'appearance', label: 'Appearance', icon: Palette },
    { id: 'language', label: 'Language', icon: Globe },
    { id: 'install', label: 'Install TUKUBI', icon: Smartphone },
    { id: 'data', label: 'Your Data', icon: Download },
    { id: 'management', label: 'Account Management', icon: AlertTriangle },
  ];

  return (
    <div className="max-w-6xl 3xl:max-w-7xl mx-auto py-2 sm:py-4 space-y-6 animate-fadeIn">
      <div className="surface-header p-6 sm:p-8 md:p-9 rounded-3xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl md:text-4xl font-black text-white tracking-tight">
            Settings &amp; Preferences
          </h1>
          <p className="text-xs sm:text-sm md:text-base text-brand-sandstone/80">
            Manage your Tukubi account credentials, privacy boundaries, and notifications.
          </p>
        </div>
        <Link
          href={`/profile/${profile.username}`}
          className="bg-white/10 hover:bg-white/20 text-white text-xs sm:text-sm md:text-base font-black px-4 md:px-5 py-2.5 rounded-xl border border-white/15 flex items-center gap-2 transition-all self-start sm:self-auto min-h-[40px] md:min-h-[44px]"
        >
          <span>View Public Profile</span>
          <ChevronRight className="w-4 h-4 md:w-5 md:h-5" />
        </Link>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-4 3xl:grid-cols-5 gap-6">
        {/* Navigation Sidebar */}
        <aside className="md:col-span-1 space-y-3">
          <nav className="surface-card p-2.5 md:p-3 rounded-2xl flex md:flex-col overflow-x-auto md:overflow-visible scrollbar-none gap-1.5 border border-white/15" aria-label="Settings categories">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveSection(item.id);
                    setFeedback({ error: null, success: null });
                  }}
                  className={`flex items-center gap-3 px-3.5 md:px-4 py-2.5 md:py-3 rounded-xl text-xs md:text-[15px] font-bold transition-all text-left cursor-pointer whitespace-nowrap min-h-[44px] md:min-h-[46px] shrink-0 ${
                    isActive
                      ? 'bg-gradient-to-r from-orange-500 via-amber-500 to-emerald-400 text-slate-950 font-black shadow-md shadow-orange-500/20'
                      : 'text-brand-sandstone/80 hover:text-white hover:bg-white/10'
                  }`}
                >
                  <Icon className={`w-4 h-4 md:w-5 md:h-5 shrink-0 ${isActive ? 'text-slate-950' : 'text-orange-400'}`} />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="surface-card p-4 md:p-5 rounded-2xl border border-white/15 space-y-1.5">
            <span className="text-[11px] md:text-xs text-brand-sandstone/60 block font-bold uppercase tracking-wider">Financial Settings</span>
            <Link
              href="/financial-center"
              className="text-xs md:text-sm font-black text-orange-400 hover:text-orange-300 block pt-0.5"
            >
              TUKUBI Financial Center →
            </Link>
          </div>

          <div className="surface-card p-4 md:p-5 rounded-2xl border border-white/15 space-y-1.5">
            <span className="text-[11px] md:text-xs text-brand-sandstone/60 block font-bold uppercase tracking-wider">Verification</span>
            <Link
              href="/settings/verification"
              className="text-xs md:text-sm font-black text-brand-caribbeanSea hover:text-sky-300 flex items-center justify-between gap-2 pt-0.5 min-h-[44px]"
            >
              <span>Verified / Blue Star Account</span>
              <ChevronRight className="w-4 h-4 shrink-0" />
            </Link>
          </div>
        </aside>

        {/* Content Area */}
        <div className="md:col-span-3 3xl:col-span-4 space-y-6 min-w-0">
          {/* Feedback banner */}
          {feedback.error && (
            <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{feedback.error}</span>
            </div>
          )}
          {feedback.success && (
            <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs flex items-center gap-2">
              <CheckCircle className="w-4 h-4 shrink-0" />
              <span>{feedback.success}</span>
            </div>
          )}

          {/* 1. ACCOUNT */}
          {activeSection === 'account' && (
            <section className="surface-card rounded-3xl p-6 sm:p-8 md:p-9 space-y-6 border border-white/15">
              <div>
                <h2 className="text-sm md:text-base font-black uppercase tracking-wider text-brand-caribbeanSea">
                  Account Details
                </h2>
                <p className="text-xs md:text-sm text-brand-sandstone/60">
                  Primary credentials and contact information associated with your account.
                </p>
              </div>

              <form
                onSubmit={(e) => handleGenericSubmit(e, updateAccountAction)}
                className="space-y-4 md:space-y-5"
              >
                <div>
                  <label htmlFor="accountDisplayName" className="block text-xs md:text-sm font-bold text-brand-sandstone/70 mb-1.5">
                    Display Name
                  </label>
                  <input
                    id="accountDisplayName"
                    name="displayName"
                    required
                    maxLength={100}
                    defaultValue={profile.display_name}
                    className="w-full bg-[#131D33] border border-slate-700 rounded-xl px-3.5 md:px-4 py-2.5 md:py-3 text-sm md:text-base text-brand-sandstone focus:outline-none focus:border-brand-caribbeanSea min-h-[42px] md:min-h-[46px]"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs md:text-sm font-bold text-brand-sandstone/70 mb-1.5">
                      Email Address
                    </label>
                    <div className="flex items-center gap-2.5 px-3.5 md:px-4 py-2.5 md:py-3 rounded-xl bg-slate-900 border border-slate-800 text-xs md:text-sm text-brand-sandstone/60 min-h-[42px] md:min-h-[46px]">
                      <Mail className="w-4 h-4 text-brand-sandstone/60" />
                      <span>{userEmail}</span>
                    </div>
                    <span className="text-[10px] md:text-xs text-brand-sandstone/40 block mt-1">Managed via verified Supabase login.</span>
                  </div>

                  <div>
                    <label htmlFor="accountPhone" className="block text-xs md:text-sm font-bold text-brand-sandstone/70 mb-1.5">
                      Phone Number
                    </label>
                    <div className="relative">
                      <Phone className="w-4 h-4 absolute left-3.5 top-3 md:top-3.5 text-brand-sandstone/40" />
                      <input
                        id="accountPhone"
                        name="phone"
                        type="tel"
                        placeholder="+1 (876) 000-0000"
                        defaultValue={profile.phone ?? ''}
                        className="w-full bg-[#131D33] border border-slate-700 rounded-xl pl-10 pr-3.5 py-2.5 md:py-3 text-sm md:text-base text-brand-sandstone focus:outline-none focus:border-brand-caribbeanSea min-h-[42px] md:min-h-[46px]"
                      />
                    </div>
                  </div>
                </div>

                <div className="p-4 md:p-5 rounded-2xl bg-[#131D33] border border-slate-800 flex items-center justify-between text-xs md:text-sm">
                  <div>
                    <span className="font-bold text-brand-sandstone block">Account Status</span>
                    <span className="text-brand-sandstone/60">
                      Current standing: <strong className="text-emerald-400 uppercase">{profile.status || 'Active'}</strong>
                    </span>
                  </div>
                  {profile.is_official ? (
                    <OfficialBadge size="xs" showLabel label="Official" />
                  ) : profile.is_verified ? (
                    <BlueStarBadge size="xs" showLabel label="Verified" />
                  ) : (
                    <Link
                      href="/settings/verification"
                      className="text-[10px] md:text-xs px-2.5 py-1 rounded-full bg-white/5 hover:bg-[#0EA5E9]/15 border border-white/15 hover:border-[#0EA5E9]/40 text-brand-sandstone/75 hover:text-[#38BDF8] font-bold transition-colors"
                    >
                      Unverified · Verify →
                    </Link>
                  )}
                </div>

                <div className="pt-2 flex justify-end">
                  <button
                    type="submit"
                    disabled={isPending}
                    className="px-5 md:px-6 py-2.5 md:py-3 rounded-xl bg-brand-caribbeanSea text-slate-950 font-black text-xs md:text-sm hover:brightness-110 transition-all disabled:opacity-50 flex items-center gap-2 cursor-pointer min-h-[40px] md:min-h-[44px]"
                  >
                    {isPending && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>{isPending ? 'Saving changes…' : 'Save Account Details'}</span>
                  </button>
                </div>
              </form>
            </section>
          )}

          {/* 2. EDIT PROFILE */}
          {activeSection === 'profile' && (
            <section className="surface-card rounded-3xl p-6 sm:p-8 md:p-9 space-y-6 border border-white/15">
              <div>
                <h2 className="text-sm md:text-base font-black uppercase tracking-wider text-brand-caribbeanSea">
                  Profile Photos &amp; Information
                </h2>
                <p className="text-xs md:text-sm text-brand-sandstone/60">
                  Update your public photo, cover banner, and Caribbean identity.
                </p>
              </div>

              <div className="space-y-6">
                <div>
                  <h3 className="text-xs md:text-sm font-bold text-brand-sandstone mb-2.5">Avatar</h3>
                  <AvatarUpload
                    currentAvatarUrl={profile.avatar_url}
                    displayName={profile.display_name}
                    onAvatarUpdated={(url) => setProfile((p) => ({ ...p, avatar_url: url }))}
                  />
                </div>

                <div className="pt-4 border-t border-slate-800">
                  <h3 className="text-xs md:text-sm font-bold text-brand-sandstone mb-2.5">Cover Banner</h3>
                  <CoverUpload
                    currentCoverUrl={profile.cover_url}
                    onCoverUpdated={(url) => setProfile((p) => ({ ...p, cover_url: url }))}
                  />
                </div>

                <div className="pt-4 border-t border-slate-800">
                  <h3 className="text-xs md:text-sm font-bold text-brand-sandstone mb-3.5">Bio &amp; Details</h3>
                  <form
                    onSubmit={(e) => handleGenericSubmit(e, updateProfileBasicAction)}
                    className="space-y-4 md:space-y-5"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label htmlFor="profDisplayName" className="block text-xs md:text-sm font-bold text-brand-sandstone/70 mb-1.5">
                          Display Name *
                        </label>
                        <input
                          id="profDisplayName"
                          name="displayName"
                          required
                          maxLength={100}
                          defaultValue={profile.display_name}
                          className="w-full bg-[#131D33] border border-slate-700 rounded-xl px-3.5 md:px-4 py-2.5 md:py-3 text-sm md:text-base text-brand-sandstone focus:outline-none focus:border-brand-caribbeanSea min-h-[42px] md:min-h-[46px]"
                        />
                      </div>
                      <div>
                        <label htmlFor="profWebsite" className="block text-xs md:text-sm font-bold text-brand-sandstone/70 mb-1.5">
                          Website URL
                        </label>
                        <input
                          id="profWebsite"
                          name="website"
                          type="url"
                          placeholder="https://yoursite.com"
                          defaultValue={profile.website ?? ''}
                          className="w-full bg-[#131D33] border border-slate-700 rounded-xl px-3.5 md:px-4 py-2.5 md:py-3 text-sm md:text-base text-brand-sandstone focus:outline-none focus:border-brand-caribbeanSea min-h-[42px] md:min-h-[46px]"
                        />
                      </div>
                    </div>

                    <div>
                      <label htmlFor="profBio" className="block text-xs md:text-sm font-bold text-brand-sandstone/70 mb-1.5">
                        Bio
                      </label>
                      <textarea
                        id="profBio"
                        name="bio"
                        rows={3}
                        maxLength={500}
                        placeholder="Tell your Caribbean story…"
                        defaultValue={profile.bio ?? ''}
                        className="w-full bg-[#131D33] border border-slate-700 rounded-xl px-3.5 md:px-4 py-2.5 md:py-3 text-sm md:text-base text-brand-sandstone focus:outline-none focus:border-brand-caribbeanSea resize-none min-h-[100px] leading-relaxed md:leading-[1.6]"
                      />
                    </div>

                    <div className="pt-2 flex justify-end">
                      <button
                        type="submit"
                        disabled={isPending}
                        className="px-5 md:px-6 py-2.5 md:py-3 rounded-xl bg-brand-caribbeanSea text-slate-950 font-black text-xs md:text-sm hover:brightness-110 transition-all disabled:opacity-50 flex items-center gap-2 cursor-pointer min-h-[40px] md:min-h-[44px]"
                      >
                        {isPending && <Loader2 className="w-4 h-4 animate-spin" />}
                        <span>{isPending ? 'Saving…' : 'Save Profile Changes'}</span>
                      </button>
                    </div>
                  </form>
                </div>
              </div>
            </section>
          )}

          {/* 3. PRIVACY & SAFETY */}
          {activeSection === 'privacy' && (
            <section className="surface-card rounded-3xl p-6 sm:p-8 md:p-9 space-y-6 border border-white/15">
              <div>
                <h2 className="text-sm md:text-base font-black uppercase tracking-wider text-brand-caribbeanSea">
                  Privacy Boundaries
                </h2>
                <p className="text-xs md:text-sm text-brand-sandstone/60">
                  Control what information is shared publicly across diaspora feeds and search.
                </p>
              </div>

              <form
                onSubmit={(e) => handleGenericSubmit(e, updateProfilePrivacyAction)}
                className="space-y-4 md:space-y-5"
              >
                <div className="p-4 md:p-5 rounded-2xl bg-[#131D33] border border-slate-800 space-y-2">
                  <label htmlFor="setProfileVisibility" className="block text-xs md:text-sm font-bold text-brand-sandstone">
                    Account Visibility
                  </label>
                  <select
                    id="setProfileVisibility"
                    name="profileVisibility"
                    defaultValue={profile.profile_visibility ?? 'public'}
                    className="w-full bg-[#0D1527] border border-slate-700 rounded-xl px-3.5 md:px-4 py-2.5 md:py-3 text-xs md:text-sm text-brand-sandstone focus:outline-none focus:border-brand-caribbeanSea min-h-[42px] md:min-h-[46px]"
                  >
                    <option value="public">Public — Anyone can discover and view your profile</option>
                    <option value="followers">Followers Only — Only approved followers can view</option>
                    <option value="private">Private — Hidden from search and directory</option>
                  </select>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="p-4 md:p-5 rounded-2xl bg-[#131D33] border border-slate-800 space-y-2">
                    <label htmlFor="setDobVisibility" className="block text-xs md:text-sm font-bold text-brand-sandstone">
                      Date of Birth Visibility
                    </label>
                    <select
                      id="setDobVisibility"
                      name="dobVisibility"
                      defaultValue={profile.dob_visibility ?? 'private'}
                      className="w-full bg-[#0D1527] border border-slate-700 rounded-xl px-3.5 md:px-4 py-2.5 md:py-3 text-xs md:text-sm text-brand-sandstone focus:outline-none focus:border-brand-caribbeanSea min-h-[42px] md:min-h-[46px]"
                    >
                      <option value="private">Only Me (Private)</option>
                      <option value="followers">Followers Only</option>
                      <option value="public">Everyone</option>
                    </select>
                  </div>

                  <div className="p-4 md:p-5 rounded-2xl bg-[#131D33] border border-slate-800 space-y-2">
                    <label htmlFor="setAddressVisibility" className="block text-xs md:text-sm font-bold text-brand-sandstone">
                      Address Visibility
                    </label>
                    <select
                      id="setAddressVisibility"
                      name="addressVisibility"
                      defaultValue={profile.address_visibility ?? 'private'}
                      className="w-full bg-[#0D1527] border border-slate-700 rounded-xl px-3.5 md:px-4 py-2.5 md:py-3 text-xs md:text-sm text-brand-sandstone focus:outline-none focus:border-brand-caribbeanSea min-h-[42px] md:min-h-[46px]"
                    >
                      <option value="private">Only Me (Private)</option>
                      <option value="followers">Followers Only</option>
                      <option value="public">Everyone</option>
                    </select>
                  </div>
                </div>

                <div className="p-4 md:p-5 rounded-2xl bg-[#131D33] border border-slate-800 flex items-center justify-between">
                  <div>
                    <span className="text-xs md:text-sm font-bold text-brand-sandstone block">Online Status</span>
                    <span className="text-[11px] md:text-xs text-brand-sandstone/60">
                      Show when you are active on Tukubi
                    </span>
                  </div>
                  <label className="relative inline-flex items-center cursor-pointer">
                    <input
                      type="checkbox"
                      name="onlineStatusEnabled"
                      value="true"
                      defaultChecked={profile.online_status_enabled !== false}
                      className="sr-only peer"
                    />
                    <div className="w-10 h-6 bg-slate-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-brand-caribbeanSea"></div>
                  </label>
                </div>

                <div className="pt-2 flex justify-end">
                  <button
                    type="submit"
                    disabled={isPending}
                    className="px-5 md:px-6 py-2.5 md:py-3 rounded-xl bg-brand-caribbeanSea text-slate-950 font-black text-xs md:text-sm hover:brightness-110 transition-all disabled:opacity-50 flex items-center gap-2 cursor-pointer min-h-[40px] md:min-h-[44px]"
                  >
                    {isPending && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>{isPending ? 'Saving…' : 'Save Privacy Settings'}</span>
                  </button>
                </div>
              </form>
            </section>
          )}

          {/* 4. NOTIFICATIONS */}
          {activeSection === 'notifications' && (
            <section className="surface-card rounded-3xl p-6 sm:p-8 md:p-9 space-y-6 border border-white/15">
              <div>
                <h2 className="text-sm md:text-base font-black uppercase tracking-wider text-brand-caribbeanSea">
                  Notification Preferences
                </h2>
                <p className="text-xs md:text-sm text-brand-sandstone/60">
                  Select which notifications you receive across device push, email, and SMS.
                </p>
              </div>

              <form
                onSubmit={(e) => handleGenericSubmit(e, updateNotificationPreferencesAction)}
                className="space-y-5"
              >
                <div>
                  <h3 className="text-xs md:text-sm font-bold text-brand-sandstone/80 uppercase tracking-wider mb-2.5">
                    Notification Channels
                  </h3>
                  <div className="space-y-2.5">
                    {[
                      { key: 'push_enabled', label: 'Push Notifications', desc: 'Alerts sent to your mobile or browser.' },
                      { key: 'email_enabled', label: 'Email Notifications', desc: 'Updates and summaries sent to your email.' },
                      { key: 'sms_enabled', label: 'SMS Notifications', desc: 'Critical alerts sent via text message.' },
                    ].map((item) => (
                      <div
                        key={item.key}
                        className="p-3.5 md:p-4 rounded-2xl bg-[#131D33] border border-slate-800 flex items-center justify-between"
                      >
                        <div>
                          <span className="text-xs md:text-sm font-bold text-brand-sandstone block">{item.label}</span>
                          <span className="text-[11px] md:text-xs text-brand-sandstone/50">{item.desc}</span>
                        </div>
                        <input
                          type="checkbox"
                          name={item.key}
                          defaultChecked={(notifPrefs as any)[item.key]}
                          className="w-4 h-4 md:w-5 md:h-5 rounded text-brand-caribbeanSea focus:ring-brand-caribbeanSea"
                        />
                      </div>
                    ))}
                  </div>
                </div>

                <div className="pt-2 border-t border-slate-800">
                  <h3 className="text-xs md:text-sm font-bold text-brand-sandstone/80 uppercase tracking-wider mb-2.5">
                    Activity &amp; Ecosystem Alerts
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {[
                      { key: 'likes_enabled', label: 'Likes & Reactions' },
                      { key: 'comments_enabled', label: 'Comments on Posts' },
                      { key: 'follows_enabled', label: 'New Followers' },
                      { key: 'mentions_enabled', label: 'Mentions & Tags' },
                      { key: 'messages_enabled', label: 'Direct Messages' },
                      { key: 'community_enabled', label: 'Diaspora Hub Updates' },
                      { key: 'payments_enabled', label: 'Payments & Financial Activity' },
                      { key: 'marketing_enabled', label: 'Platform Announcements' },
                    ].map((item) => (
                      <div
                        key={item.key}
                        className="p-3 md:p-3.5 rounded-xl bg-[#131D33] border border-slate-800 flex items-center justify-between"
                      >
                        <span className="text-xs md:text-sm text-brand-sandstone font-medium">{item.label}</span>
                        <input
                          type="checkbox"
                          name={item.key}
                          defaultChecked={(notifPrefs as any)[item.key]}
                          className="w-4 h-4 md:w-5 md:h-5 rounded text-brand-caribbeanSea focus:ring-brand-caribbeanSea"
                        />
                      </div>
                    ))}
                  </div>
                </div>

                <div className="pt-2 flex justify-end">
                  <button
                    type="submit"
                    disabled={isPending}
                    className="px-5 md:px-6 py-2.5 md:py-3 rounded-xl bg-brand-caribbeanSea text-slate-950 font-black text-xs md:text-sm hover:brightness-110 transition-all disabled:opacity-50 flex items-center gap-2 cursor-pointer min-h-[40px] md:min-h-[44px]"
                  >
                    {isPending && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>{isPending ? 'Saving…' : 'Save Notifications'}</span>
                  </button>
                </div>
              </form>

              {/* Device Web Push Subscription Manager (VAPID + Supabase) */}
              <div className="p-4 md:p-5 rounded-2xl bg-[#131D33] border border-slate-800 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <BellRing className="w-4 h-4 text-brand-caribbeanSea" />
                      <h3 className="text-xs md:text-sm font-bold text-white">
                        Browser &amp; Home-Screen Push Alerts
                      </h3>
                      <span
                        className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full border ${
                          device.push.permission === 'granted' && device.push.isSubscribed
                            ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                            : device.push.permission === 'denied'
                            ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                            : 'bg-white/5 text-brand-sandstone/70 border-white/15'
                        }`}
                      >
                        {device.push.isSubscribed
                          ? 'Subscribed'
                          : device.push.permission}
                      </span>
                    </div>
                    <p className="text-[11px] md:text-xs text-brand-sandstone/60">
                      Receive instant alerts for messages, replies, live streams, and payouts on this device.
                    </p>
                  </div>

                  {device.isHydrated && device.support.notifications && (
                    <button
                      type="button"
                      disabled={device.push.isLoading}
                      onClick={async () => {
                        if (device.push.isSubscribed) {
                          const res = await device.push.disablePush();
                          if (res.ok) {
                            device.vibrate('light');
                            setFeedback({ error: null, success: 'Push notifications disabled on this device.' });
                          }
                        } else {
                          const res = await device.push.enablePush();
                          if (res.ok) {
                            device.vibrate('success');
                            setFeedback({ error: null, success: 'Push notifications enabled for this device.' });
                          } else if (res.error) {
                            setFeedback({ error: res.error, success: null });
                          }
                        }
                      }}
                      className={`px-4 py-2.5 rounded-xl text-xs font-bold min-h-[44px] flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-50 shrink-0 ${
                        device.push.isSubscribed
                          ? 'bg-white/10 hover:bg-rose-500/20 text-white hover:text-rose-200 border border-white/15'
                          : 'tk-btn-primary'
                      }`}
                    >
                      {device.push.isLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>
                        {device.push.isSubscribed ? 'Disable on Device' : 'Enable Push Alerts'}
                      </span>
                    </button>
                  )}
                </div>

                {device.push.error && (
                  <p className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/25 rounded-xl px-3 py-2">
                    {device.push.error}
                  </p>
                )}

                {device.push.recoverySteps.length > 0 && (
                  <ul className="text-[11px] text-brand-sandstone/75 list-disc list-inside space-y-1 bg-[#0D1527] rounded-xl p-3 border border-white/10">
                    {device.push.recoverySteps.map((step) => (
                      <li key={step}>{step}</li>
                    ))}
                  </ul>
                )}
              </div>
            </section>
          )}

          {/* 5. SECURITY */}
          {activeSection === 'security' && (
            <section className="surface-card rounded-3xl p-6 sm:p-8 space-y-6 border border-white/15">
              <div>
                <h2 className="text-sm md:text-base font-black uppercase tracking-wider text-brand-caribbeanSea">
                  Security &amp; Password
                </h2>
                <p className="text-xs md:text-sm text-brand-sandstone/60">
                  Update your authentication credentials and review account protection.
                </p>
              </div>

              <form
                onSubmit={(e) => handleGenericSubmit(e, updatePasswordAction)}
                className="space-y-4"
              >
                <div>
                  <label htmlFor="newPassword" className="block text-xs md:text-sm font-bold text-brand-sandstone/70 mb-1.5">
                    New Password
                  </label>
                  <input
                    id="newPassword"
                    name="newPassword"
                    type="password"
                    required
                    minLength={8}
                    placeholder="At least 8 characters"
                    className="w-full bg-[#131D33] border border-slate-700 rounded-xl px-3.5 md:px-4 py-2.5 md:py-3 text-sm md:text-base text-brand-sandstone min-h-[42px] md:min-h-[46px] focus:outline-none focus:border-brand-caribbeanSea"
                  />
                  <span className="text-[10px] md:text-xs text-brand-sandstone/40">
                    Must include letters and numbers or symbols.
                  </span>
                </div>

                <div>
                  <label htmlFor="confirmPassword" className="block text-xs md:text-sm font-bold text-brand-sandstone/70 mb-1.5">
                    Confirm New Password
                  </label>
                  <input
                    id="confirmPassword"
                    name="confirmPassword"
                    type="password"
                    required
                    minLength={8}
                    placeholder="Repeat new password"
                    className="w-full bg-[#131D33] border border-slate-700 rounded-xl px-3.5 md:px-4 py-2.5 md:py-3 text-sm md:text-base text-brand-sandstone min-h-[42px] md:min-h-[46px] focus:outline-none focus:border-brand-caribbeanSea"
                  />
                </div>

                <div className="pt-2 flex justify-end">
                  <button
                    type="submit"
                    disabled={isPending}
                    className="px-5 md:px-6 py-2.5 md:py-3 rounded-xl bg-brand-caribbeanSea text-slate-950 font-black text-xs md:text-sm hover:brightness-110 transition-all disabled:opacity-50 flex items-center gap-2 cursor-pointer min-h-[40px] md:min-h-[44px]"
                  >
                    {isPending && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>{isPending ? 'Updating…' : 'Update Password'}</span>
                  </button>
                </div>
              </form>

              <div className="pt-4 border-t border-slate-800 space-y-3">
                <h3 className="text-xs md:text-sm font-bold text-brand-sandstone">Active Session</h3>
                <div className="p-4 md:p-5 rounded-2xl bg-[#131D33] border border-slate-800 flex items-center justify-between text-xs md:text-sm">
                  <div>
                    <span className="font-bold text-brand-sandstone block text-xs md:text-sm">Current Web Browser Session</span>
                    <span className="text-[11px] md:text-xs text-brand-sandstone/60">Signed in as {userEmail}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void signOut()}
                    className="px-3.5 md:px-4 py-2 md:py-2.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/30 text-xs md:text-sm font-bold flex items-center gap-2 transition-colors cursor-pointer min-h-[38px] md:min-h-[42px]"
                  >
                    <LogOut className="w-4 h-4" />
                    <span>Sign Out</span>
                  </button>
                </div>
              </div>
            </section>
          )}

          {/* 6. APPEARANCE */}
          {activeSection === 'appearance' && (
            <section className="surface-card rounded-3xl p-6 sm:p-8 space-y-6 border border-white/15">
              <div>
                <h2 className="text-sm md:text-base font-black uppercase tracking-wider text-brand-caribbeanSea">
                  Theme &amp; Appearance
                </h2>
                <p className="text-xs md:text-sm text-brand-sandstone/60">
                  Choose between TUKUBI Island Vibes (Twilight) and Island Daylight (Warm Limestone).
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {[
                  {
                    id: 'island-vibes',
                    icon: '🌴',
                    title: 'Island Vibes (Default)',
                    desc: 'Caribbean Futurism: Twilight purple, sunset coral, golden hour amber & sea blue.',
                    active:
                      profile.theme_preference !== 'island-daylight' &&
                      profile.theme_preference !== 'light',
                  },
                  {
                    id: 'island-daylight',
                    icon: '☀️',
                    title: 'Island Daylight',
                    desc: 'Warm Caribbean limestone canvas with high-contrast coral & sea-blue accents.',
                    active:
                      profile.theme_preference === 'island-daylight' ||
                      profile.theme_preference === 'light',
                  },
                ].map((themeOption) => (
                  <button
                    key={themeOption.id}
                    type="button"
                    disabled={isPending}
                    onClick={() => handleThemeChange(themeOption.id)}
                    aria-pressed={themeOption.active}
                    className={`text-left rounded-2xl p-5 md:p-6 space-y-3 border transition-all ${
                      themeOption.active
                        ? 'bg-[#131D33] border-brand-caribbeanSea/60 ring-1 ring-brand-caribbeanSea/40'
                        : 'bg-[#131D33]/60 border-white/10 hover:border-white/25'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3.5">
                        <div className="w-10 h-10 md:w-12 md:h-12 rounded-xl bg-gradient-to-tr from-brand-sunriseCoral via-brand-goldenHour to-brand-caribbeanSea flex items-center justify-center text-lg md:text-xl shadow-lg">
                          {themeOption.icon}
                        </div>
                        <div>
                          <h3 className="text-sm md:text-base font-black text-brand-sandstone">
                            {themeOption.title}
                          </h3>
                          <p className="text-xs md:text-sm text-brand-sandstone/60">
                            {themeOption.desc}
                          </p>
                        </div>
                      </div>
                      {themeOption.active ? (
                        <span className="flex items-center gap-1.5 text-xs font-bold text-brand-caribbeanSea bg-brand-caribbeanSea/10 px-3 py-1 rounded-full border border-brand-caribbeanSea/30 shrink-0">
                          <CheckCircle className="w-3.5 h-3.5" /> Active
                        </span>
                      ) : (
                        <span className="text-xs font-bold text-brand-sandstone/70 bg-white/5 px-3 py-1 rounded-full border border-white/10 shrink-0">
                          Select
                        </span>
                      )}
                    </div>
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* 7. LANGUAGE */}
          {activeSection === 'language' && (
            <section className="surface-card rounded-3xl p-6 sm:p-8 space-y-6 border border-white/15">
              <div>
                <h2 className="text-sm md:text-base font-black uppercase tracking-wider text-brand-caribbeanSea">
                  {t('settings.language_title')}
                </h2>
                <p className="text-xs md:text-sm text-brand-sandstone/60">
                  {t('settings.language_description')}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {LOCALES.map((code) => {
                  const lang = LOCALE_DETAILS[code];
                  const isSelected = (profile.language_preference || currentLocale || 'en') === code;
                  return (
                    <button
                      key={code}
                      type="button"
                      onClick={() => handleLanguageChange(code)}
                      disabled={isPending}
                      className={`p-3.5 md:p-4 rounded-2xl border flex items-center justify-between text-left transition-all cursor-pointer ${
                        isSelected
                          ? 'bg-brand-caribbeanSea/10 border-brand-caribbeanSea ring-1 ring-brand-caribbeanSea'
                          : 'bg-[#131D33] border-slate-800 hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center gap-3.5">
                        <span className="text-2xl md:text-3xl flex-shrink-0">{lang.flag}</span>
                        <div>
                          <span className="text-xs md:text-sm font-bold text-brand-sandstone block">{lang.nativeName}</span>
                          <span className="text-[10px] md:text-xs text-brand-sandstone/50">{lang.name} • {lang.region}</span>
                        </div>
                      </div>
                      {isSelected && <CheckCircle className="w-4 h-4 md:w-5 md:h-5 text-brand-caribbeanSea flex-shrink-0" />}
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* INSTALL TUKUBI (PWA) */}
          {activeSection === 'install' && (
            <section className="surface-card rounded-3xl p-6 sm:p-8 space-y-6 border border-white/15">
              <div>
                <h2 className="text-sm md:text-base font-black uppercase tracking-wider text-brand-caribbeanSea flex items-center gap-2">
                  <Smartphone className="w-4 h-4 md:w-5 md:h-5 text-brand-caribbeanSea" /> Install TUKUBI Application
                </h2>
                <p className="text-xs md:text-sm text-brand-sandstone/60">
                  Experience TUKUBI as a fast, standalone application on your phone, tablet, or desktop with instant access and offline resilience.
                </p>
              </div>

              {/* Status Card */}
              <div className="p-5 md:p-6 rounded-2xl bg-[#131D33] border border-slate-800 space-y-4">
                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3.5">
                    <div className="w-12 h-12 md:w-14 md:h-14 rounded-2xl bg-gradient-to-br from-brand-caribbeanSea via-brand-goldenHour to-brand-sunriseCoral p-[1.5px] shadow-lg shadow-brand-caribbeanSea/25 shrink-0">
                      <div className="w-full h-full bg-[#0A1428] rounded-2xl flex items-center justify-center">
                        <span className="font-black text-transparent bg-clip-text bg-gradient-to-tr from-brand-caribbeanSea to-brand-goldenHour text-xl md:text-2xl">
                          T
                        </span>
                      </div>
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-sm md:text-base font-black text-white">TUKUBI App</h3>
                        <span className="text-[10px] md:text-xs font-bold px-2.5 py-0.5 rounded-full bg-brand-caribbeanSea/20 text-brand-caribbeanSea border border-brand-caribbeanSea/30">
                          v1.0.0
                        </span>
                      </div>
                      <p className="text-[11px] md:text-xs text-brand-sandstone/60">
                        {pwa.isStandalone
                          ? 'Running in standalone application mode.'
                          : pwa.isInstalled
                          ? 'Installed on this device.'
                          : 'Progressive Web Application'}
                      </p>
                    </div>
                  </div>

                  {pwa.isInstalled || pwa.isStandalone ? (
                    <span className="inline-flex items-center gap-1.5 text-xs md:text-sm font-black text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 px-3.5 py-1.5 rounded-xl">
                      <CheckCircle className="w-4 h-4" /> Active &amp; Installed
                    </span>
                  ) : null}
                </div>

                {/* Features List */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
                  <div className="p-3.5 md:p-4 bg-white/5 rounded-xl border border-white/5 space-y-1">
                    <span className="text-xs md:text-sm font-bold text-white block">⚡ Instant Access</span>
                    <span className="text-[11px] md:text-xs text-brand-sandstone/60 block">Launch directly from your Home Screen, Dock, or Taskbar.</span>
                  </div>
                  <div className="p-3.5 md:p-4 bg-white/5 rounded-xl border border-white/5 space-y-1">
                    <span className="text-xs md:text-sm font-bold text-white block">🌴 Full-Screen Vibes</span>
                    <span className="text-[11px] md:text-xs text-brand-sandstone/60 block">Immersive Caribbean interface without browser URL bars.</span>
                  </div>
                  <div className="p-3.5 md:p-4 bg-white/5 rounded-xl border border-white/5 space-y-1">
                    <span className="text-xs md:text-sm font-bold text-white block">📡 Offline Fallback</span>
                    <span className="text-[11px] md:text-xs text-brand-sandstone/60 block">Protected against flaky connections with branded fallback.</span>
                  </div>
                </div>

                {/* Action Trigger based on platform and install state */}
                <div className="pt-3 border-t border-slate-800/80 space-y-4">
                  {pwa.isInstalled || pwa.isStandalone ? (
                    <div className="flex items-center justify-between">
                      <span className="text-xs md:text-sm text-brand-sandstone/70">
                        TUKUBI is already installed. You can open it from your app launcher or home screen.
                      </span>
                    </div>
                  ) : pwa.platform.isIOS ? (
                    <div className="space-y-3">
                      <button
                        type="button"
                        onClick={() => pwa.promptInstall()}
                        className="flex items-center gap-2 bg-gradient-to-r from-brand-caribbeanSea via-brand-goldenHour to-brand-sunriseCoral hover:opacity-95 text-slate-950 font-black text-xs md:text-sm py-2.5 md:py-3 px-5 md:px-6 rounded-xl transition-all shadow-md shadow-brand-caribbeanSea/20 cursor-pointer min-h-[44px]"
                      >
                        <Smartphone className="w-4 h-4 md:w-5 md:h-5" />
                        <span>Add TUKUBI to Home Screen</span>
                      </button>
                      <p className="text-[11px] md:text-xs text-brand-sandstone/60">
                        Safari on iOS requires tapping Share &rarr; &ldquo;Add to Home Screen&rdquo;.
                      </p>
                    </div>
                  ) : pwa.hasNativePrompt ? (
                    <div className="space-y-3">
                      <button
                        type="button"
                        onClick={() => pwa.promptInstall()}
                        className="flex items-center gap-2 bg-gradient-to-r from-brand-caribbeanSea via-brand-goldenHour to-brand-sunriseCoral hover:opacity-95 text-slate-950 font-black text-xs md:text-sm py-2.5 md:py-3 px-5 md:px-6 rounded-xl transition-all shadow-md shadow-brand-caribbeanSea/20 cursor-pointer min-h-[44px]"
                      >
                        <Download className="w-4 h-4 md:w-5 md:h-5" />
                        <span>Install Tukubi App</span>
                      </button>
                      <p className="text-[11px] md:text-xs text-brand-sandstone/60">
                        Clicking install will prompt your browser to add TUKUBI to your device.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <div className="text-xs md:text-sm text-brand-sandstone/80">
                        To install TUKUBI on this device, open <strong className="text-brand-sandstone">https://www.tukubi.com</strong> in Google Chrome, Microsoft Edge, Brave, or Safari on iOS, and select <em>Install</em> from the browser menu or this Settings page.
                      </div>
                    </div>
                  )}

                  {/* Native App Store & Google Play Coexistence */}
                  <div className="p-3.5 rounded-xl bg-[#0D1527] border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <span className="text-xs font-bold text-white block">
                        Prefer a Native App Store Download?
                      </span>
                      <span className="text-[11px] text-brand-sandstone/60 block">
                        The instant-access PWA works alongside our official Google Play &amp; Apple App Store apps.
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {process.env.NEXT_PUBLIC_ANDROID_PLAY_STORE_URL ? (
                        <a
                          href={process.env.NEXT_PUBLIC_ANDROID_PLAY_STORE_URL}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/15 text-xs font-semibold text-white min-h-[40px]"
                        >
                          <span>Google Play</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      ) : (
                        <Link
                          href="/about#mobile-apps"
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/15 text-xs font-semibold text-brand-sandstone min-h-[40px]"
                        >
                          <span>Google Play</span>
                        </Link>
                      )}
                      {process.env.NEXT_PUBLIC_IOS_APP_STORE_URL ? (
                        <a
                          href={process.env.NEXT_PUBLIC_IOS_APP_STORE_URL}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/15 text-xs font-semibold text-white min-h-[40px]"
                        >
                          <span>App Store</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      ) : (
                        <Link
                          href="/about#mobile-apps"
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/15 text-xs font-semibold text-brand-sandstone min-h-[40px]"
                        >
                          <span>App Store</span>
                        </Link>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Native Device Permissions & Hardware Capabilities Panel */}
              <div className="p-5 md:p-6 rounded-2xl bg-[#131D33] border border-slate-800 space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm md:text-base font-black text-white">
                      Device Hardware &amp; Permissions
                    </h3>
                    <p className="text-[11px] md:text-xs text-brand-sandstone/60">
                      Location stays private by default and hardware permissions are only requested on your tap.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void device.refreshPermissions()}
                    className="px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-brand-sandstone min-h-[38px] cursor-pointer"
                  >
                    Refresh
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="p-3.5 rounded-xl bg-[#0D1527] border border-white/10 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-white flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5 text-brand-caribbeanSea" /> GPS Location
                      </span>
                      <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-white/5 text-brand-sandstone/80 border border-white/10">
                        {device.permissions.geolocation}
                      </span>
                    </div>
                    {device.geolocation.position && (
                      <p className="text-[11px] text-emerald-300">
                        Verified ({device.geolocation.position.latitude.toFixed(4)}, {device.geolocation.position.longitude.toFixed(4)})
                      </p>
                    )}
                    {device.geolocation.error && (
                      <p className="text-[11px] text-amber-300">{device.geolocation.error}</p>
                    )}
                    <button
                      type="button"
                      disabled={device.geolocation.isLoading}
                      onClick={() => void device.geolocation.requestLocation()}
                      className="w-full py-2 px-3 rounded-lg bg-white/5 hover:bg-white/10 border border-white/15 text-xs font-semibold text-white min-h-[38px] cursor-pointer"
                    >
                      {device.geolocation.isLoading ? 'Locating…' : 'Verify Location Access'}
                    </button>
                  </div>

                  <div className="p-3.5 rounded-xl bg-[#0D1527] border border-white/10 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-white flex items-center gap-1.5">
                        <Camera className="w-3.5 h-3.5 text-brand-goldenHour" /> Camera &amp; Mic
                      </span>
                      <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-white/5 text-brand-sandstone/80 border border-white/10">
                        {device.permissions.camera}
                      </span>
                    </div>
                    <p className="text-[11px] text-brand-sandstone/60">
                      Used on demand for Reels, Stories, QR capture, and Live broadcasts.
                    </p>
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await device.share({
                          title: 'TUKUBI — The Caribbean Connected.',
                          text: 'Connect with Caribbean culture, creators, and diaspora communities on TUKUBI.',
                          url: 'https://www.tukubi.com',
                        });
                        if (res.ok) {
                          device.vibrate('success');
                          setFeedback({
                            error: null,
                            success:
                              res.method === 'clipboard'
                                ? 'TUKUBI link copied to clipboard.'
                                : 'Share sheet opened.',
                          });
                        }
                      }}
                      className="w-full py-2 px-3 rounded-lg bg-white/5 hover:bg-white/10 border border-white/15 text-xs font-semibold text-white min-h-[38px] flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Share2 className="w-3.5 h-3.5 text-brand-caribbeanSea" />
                      <span>Share TUKUBI App</span>
                    </button>
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* 8. YOUR DATA */}
          {activeSection === 'data' && (
            <section className="surface-card rounded-3xl p-6 sm:p-8 space-y-6 border border-white/15">
              <div>
                <h2 className="text-sm md:text-base font-black uppercase tracking-wider text-brand-caribbeanSea">
                  Download Account Data
                </h2>
                <p className="text-xs md:text-sm text-brand-sandstone/60">
                  Export all profile information, preferences, and activity in an open JSON package.
                </p>
              </div>

              <div className="p-5 md:p-6 rounded-2xl bg-[#131D33] border border-slate-800 space-y-3">
                <div className="flex items-center gap-3.5">
                  <Download className="w-5 h-5 md:w-6 md:h-6 text-brand-caribbeanSea" />
                  <div>
                    <h3 className="text-xs md:text-sm font-bold text-brand-sandstone">Data Portability Package</h3>
                    <p className="text-[11px] md:text-xs text-brand-sandstone/60">
                      Contains your profile details, notification preferences, posts, and counters.
                    </p>
                  </div>
                </div>

                <div className="pt-2">
                  <button
                    type="button"
                    onClick={handleDownloadData}
                    disabled={isPending}
                    className="px-4 md:px-5 py-2.5 md:py-3 rounded-xl bg-brand-caribbeanSea text-slate-950 font-black text-xs md:text-sm hover:brightness-110 transition-colors disabled:opacity-50 flex items-center gap-2 cursor-pointer min-h-[40px] md:min-h-[44px]"
                  >
                    {isPending ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Download className="w-4 h-4" />
                    )}
                    <span>Download JSON Package</span>
                  </button>
                </div>
              </div>
            </section>
          )}

          {/* 9. ACCOUNT MANAGEMENT */}
          {activeSection === 'management' && (
            <section className="surface-card rounded-3xl p-6 sm:p-8 space-y-6 border border-white/15">
              <div>
                <h2 className="text-sm md:text-base font-black uppercase tracking-wider text-rose-400">
                  Account Management
                </h2>
                <p className="text-xs md:text-sm text-brand-sandstone/60">
                  Deactivate your account temporarily or request permanent deletion under statutory privacy protections.
                </p>
              </div>

              {/* Status Alert for Pending Deletion */}
              {profile.status === 'pending_deletion' && (
                <div className="p-5 md:p-6 rounded-2xl bg-amber-500/10 border border-amber-500/30 space-y-3">
                  <div className="flex items-center gap-3 text-amber-400">
                    <AlertTriangle className="w-5 h-5 shrink-0" />
                    <div>
                      <h3 className="text-xs md:text-sm font-black">Account Scheduled for Permanent Deletion</h3>
                      <p className="text-[11px] md:text-xs text-brand-sandstone/80 mt-0.5">
                        Your account is currently within its 30-day grace period. Your profile and content are hidden from the public feed. You can cancel this request at any time before the period expires.
                      </p>
                    </div>
                  </div>
                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={handleCancelDeletion}
                      disabled={isPending}
                      className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs md:text-sm transition-colors cursor-pointer"
                    >
                      Cancel Deletion Request &amp; Keep Account Active
                    </button>
                  </div>
                </div>
              )}

              {/* Deactivate Account */}
              <div className="p-5 md:p-6 rounded-2xl bg-[#131D33] border border-slate-800 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-xs md:text-sm font-bold text-brand-sandstone">
                      {profile.status === 'deactivated' ? 'Account Deactivated' : 'Deactivate Account'}
                    </h3>
                    <p className="text-[11px] md:text-xs text-brand-sandstone/60">
                      Temporarily hide your profile and posts. You can reactivate anytime by returning here.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleDeactivate}
                    disabled={isPending}
                    className="px-4 md:px-5 py-2 md:py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs md:text-sm font-bold text-brand-sandstone border border-slate-700 transition-colors cursor-pointer min-h-[38px] md:min-h-[42px]"
                  >
                    {profile.status === 'deactivated' ? 'Reactivate Account' : 'Deactivate'}
                  </button>
                </div>
              </div>

              {/* Permanent Deletion */}
              <div className="p-5 md:p-6 rounded-2xl bg-rose-950/20 border border-rose-900/40 space-y-3">
                <div>
                  <h3 className="text-xs md:text-sm font-bold text-rose-400">Permanently Delete Account</h3>
                  <p className="text-[11px] md:text-xs text-brand-sandstone/60 leading-relaxed">
                    Under Dominican Republic Law 172-13 and global privacy frameworks (GDPR Art. 17), you have the right to permanent erasure. Requests enter a 30-day grace period during which your data is hidden. After 30 days, your profile, posts, comments, media, and social graph are irrevocably purged. Anonymized double-entry financial ledger records are retained in compliance with statutory financial regulations.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setShowDeleteModal(true)}
                  className="px-4 md:px-5 py-2 md:py-2.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/30 text-xs md:text-sm font-black transition-colors cursor-pointer min-h-[38px] md:min-h-[42px]"
                >
                  Request Permanent Deletion
                </button>
              </div>

              {/* Delete Confirmation Modal */}
              {showDeleteModal && (
                <div
                  className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
                  role="dialog"
                  aria-modal="true"
                >
                  <div className="bg-[#0F172A] border border-rose-500/40 rounded-3xl p-6 md:p-8 max-w-md w-full space-y-4">
                    <h3 className="text-sm md:text-base font-black text-rose-400 flex items-center gap-2">
                      <AlertTriangle className="w-5 h-5" /> Confirm Permanent Deletion
                    </h3>
                    <p className="text-xs md:text-sm text-brand-sandstone/70 leading-relaxed">
                      Your account will enter a 30-day scheduled grace period before personal data is permanently expunged. You can cancel anytime within 30 days. To confirm, type your username{' '}
                      <strong className="text-brand-sandstone">@{profile.username}</strong> below:
                    </p>
                    <input
                      type="text"
                      value={deleteConfirmText}
                      onChange={(e) => setDeleteConfirmText(e.target.value)}
                      placeholder={profile.username}
                      className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3.5 md:px-4 py-2.5 md:py-3 text-xs md:text-sm text-brand-sandstone min-h-[40px] md:min-h-[44px] focus:outline-none focus:border-rose-500"
                    />
                    <div className="flex items-center justify-end gap-2 pt-2">
                      <button
                        type="button"
                        onClick={() => setShowDeleteModal(false)}
                        className="px-4 md:px-5 py-2 md:py-2.5 rounded-xl bg-slate-800 text-slate-300 text-xs md:text-sm font-bold hover:bg-slate-700 min-h-[38px] md:min-h-[42px]"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={deleteConfirmText !== profile.username || isPending}
                        onClick={handleConfirmPermanentDeletion}
                        className="px-4 md:px-5 py-2 md:py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-40 text-white text-xs md:text-sm font-black transition-colors min-h-[38px] md:min-h-[42px]"
                      >
                        {isPending ? 'Scheduling…' : 'Schedule Permanent Deletion'}
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
