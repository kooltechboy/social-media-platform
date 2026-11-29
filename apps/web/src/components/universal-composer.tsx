'use client';

import React, { useState, useRef, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import Image from 'next/image';
import {
  Image as ImageIcon,
  Video,
  Film,
  Camera,
  FolderOpen,
  Sparkles,
  Send,
  X,
  Plus,
  Trash2,
  BarChart2,
  ShoppingBag,
  Calendar,
  HeartHandshake,
  CheckCircle,
  AlertCircle,
  UploadCloud,
  Globe,
  Users,
  Shield,
  Loader2,
  ChevronDown,
  Smile,
  Hash,
} from 'lucide-react';
import { createPostAction } from '../lib/social/actions';
import { createPollAction } from '../lib/polls/actions';
import { generateCaptionAction, generateHashtagsAction } from '../lib/ai/creation-actions';
import {
  getComposerDraft,
  saveComposerDraft,
  clearComposerDraft,
  hasMeaningfulDraftContent,
  subscribeToDraftChanges,
  type ComposerDraftData,
} from '../lib/social/draft-manager';
import { DraftRestoreBanner } from './composer/draft-restore-banner';
import { isBannedTesterAccount } from '../lib/auth/banned-testers';
import {
  type PostingState,
  type PostFailureInfo,
  generateCorrelationId,
  generateIdempotencyKey,
  formatFriendlyErrorMessage,
  isRetryableError,
} from '../lib/social/posting-state-machine';
import { createSupabaseBrowserClient } from '../lib/supabase/browser';
import { uploadViaQuarantine, QuarantineUploadError } from '../lib/media/quarantine-upload';
import { useTranslation } from '@caribbean/localization';
import { generateCreatorContentPlan } from '@caribbean/ai';
import { TukubiCreationStudio, type CreationStudioHandoffPayload } from './media/creation';
import type { CreationMode } from '@caribbean/media';
import EmojiPickerPopover from './emoji/emoji-picker-popover';
import { normalizeExifAndCompressImage, detectUrls, type ResolvedContentMetadata } from '@caribbean/media';
import MultiLinkContainer from './media/multi-link-container';
import TukubiImage from './ui/tukubi-image';
import UserAvatar from './user-avatar';
import { fetchUserOperatingIdentitiesAction, type UserOperatingIdentity } from '../lib/auth/actions';
import ProductTaggingTray from './commerce/product-tagging-tray';
import { type TaggedProductSummary, formatProductPrice } from '@caribbean/marketplace';
import { createEventAction } from '../lib/events/actions';
import { createReliefCampaignAction } from '../lib/relief/actions';
import type { CreateEventInput } from '../lib/events/types';
import type { CreateReliefCampaignInput } from '../lib/relief/types';
import { RELIEF_CATEGORY_METADATA } from '../lib/relief/types';
import EventComposerPanel from './events/event-composer-panel';
import ReliefComposerPanel from './relief/relief-composer-panel';
import UgcTermsGateModal from './moderation/ugc-terms-gate-modal';

export type ComposerMode =
  | 'text'
  | 'photo'
  | 'video'
  | 'reel'
  | 'live'
  | 'poll'
  | 'product'
  | 'event'
  | 'fundraiser'
  | 'alert';

export type AudienceSelection = 'everyone' | 'friends' | 'local' | 'caribbean' | 'diaspora';

export interface UniversalComposerProps {
  displayName?: string;
  avatarInitials?: string;
  accountType?: 'personal' | 'creator' | 'business' | 'government' | 'institution';
  onPostCreated?: (post?: any) => void;
  defaultExpanded?: boolean;
  initialMode?: ComposerMode;
  userId?: string;
  defaultCommunityId?: string;
  defaultCountryId?: string;
  defaultPublishAsType?: 'personal' | 'official' | 'page' | 'community' | 'creator';
  defaultPublishAsId?: string;
  initialMedia?: UploadedMediaItem[];
  quotedPost?: {
    id: string;
    author: string;
    handle: string;
    content: string;
    avatarUrl?: string | null;
    mediaUrls?: string[];
  } | null;
  onRemoveQuotedPost?: () => void;
}

export interface UploadedMediaItem {
  id: string;
  file: File;
  previewUrl: string;
  type: 'image' | 'video';
  caption?: string;
  altText?: string;
  uploadedUrl?: string;
  width?: number;
  height?: number;
  aspectRatio?: number | string;
  posterBlob?: Blob;
  posterUrl?: string;
}

export function extractVideoPosterFrame(
  file: File
): Promise<{ posterBlob: Blob; width: number; height: number; duration: number }> {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    const objectUrl = URL.createObjectURL(file);
    video.preload = 'metadata';
    video.src = objectUrl;
    video.muted = true;
    video.playsInline = true;

    let resolved = false;

    const cleanup = () => {
      URL.revokeObjectURL(objectUrl);
      video.remove();
    };

    const timer = setTimeout(() => {
      if (!resolved) {
        cleanup();
        reject(new Error('Video poster extraction timed out'));
      }
    }, 10000);

    video.onloadedmetadata = () => {
      const duration = video.duration || 0;
      video.currentTime = Math.min(0.1, duration > 0 ? duration / 2 : 0.1);
    };

    video.onseeked = () => {
      if (resolved) return;
      try {
        const width = video.videoWidth || 640;
        const height = video.videoHeight || 360;
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          clearTimeout(timer);
          cleanup();
          reject(new Error('Canvas 2D context not available'));
          return;
        }
        ctx.drawImage(video, 0, 0, width, height);
        canvas.toBlob(
          (blob) => {
            clearTimeout(timer);
            cleanup();
            if (blob) {
              resolved = true;
              resolve({
                posterBlob: blob,
                width,
                height,
                duration: video.duration || 0,
              });
            } else {
              reject(new Error('Failed to create poster blob from canvas'));
            }
          },
          'image/jpeg',
          0.85
        );
      } catch (err) {
        clearTimeout(timer);
        cleanup();
        reject(err);
      }
    };

    video.onerror = () => {
      clearTimeout(timer);
      cleanup();
      reject(new Error('Failed to load video for poster frame extraction'));
    };
  });
}

const DRAFT_KEY = 'tukubi_composer_draft_v3';

export default function UniversalComposer({
  displayName = 'Caribbean Member',
  avatarInitials = 'TK',
  accountType = 'personal',
  onPostCreated,
  defaultExpanded = false,
  initialMode = 'text',
  userId,
  defaultCommunityId,
  defaultCountryId,
  defaultPublishAsType,
  defaultPublishAsId,
  initialMedia,
  quotedPost,
  onRemoveQuotedPost,
}: UniversalComposerProps) {
  const router = useRouter();
  const { t } = useTranslation();

  const [activeQuotedPost, setActiveQuotedPost] = useState(quotedPost || null);

  useEffect(() => {
    if (quotedPost) {
      setActiveQuotedPost(quotedPost);
      setIsExpanded(true);
    }
  }, [quotedPost]);

  const [isExpanded, setIsExpanded] = useState(defaultExpanded || initialMode !== 'text' || (initialMedia && initialMedia.length > 0) || Boolean(quotedPost));
  const [mode, setMode] = useState<ComposerMode>(initialMode);
  const [content, setContent] = useState('');
  const [audience, setAudience] = useState<AudienceSelection>('everyone');
  const [isReel, setIsReel] = useState(initialMode === 'reel');
  const [scheduledAt, setScheduledAt] = useState<string | null>(null);
  const [selectedCommunityId, setSelectedCommunityId] = useState<string | null>(defaultCommunityId || null);
  const [selectedCountryId, setSelectedCountryId] = useState<string | null>(defaultCountryId || null);
  const [userCommunities, setUserCommunities] = useState<Array<{ id: string; name: string }>>([]);
  const [allCountries, setAllCountries] = useState<Array<{ id: string; name: string; flag_emoji: string }>>([]);

  // Operating / Publishing Identity State
  const [identities, setIdentities] = useState<UserOperatingIdentity[]>([]);
  const [selectedIdentity, setSelectedIdentity] = useState<UserOperatingIdentity | null>(null);
  const [isIdentityDropdownOpen, setIsIdentityDropdownOpen] = useState(false);

  useEffect(() => {
    let isMounted = true;
    async function loadIdentities() {
      try {
        const list = await fetchUserOperatingIdentitiesAction();
        if (isMounted && list.length > 0) {
          setIdentities(list);
          if (defaultPublishAsId) {
            const foundDefault = list.find((i) => i.id === defaultPublishAsId);
            if (foundDefault) {
              setSelectedIdentity(foundDefault);
              return;
            }
          }
          const storedId = typeof window !== 'undefined' ? localStorage.getItem('tukubi_active_identity_id') : null;
          const foundStored = storedId ? list.find((i) => i.id === storedId) : null;
          setSelectedIdentity(foundStored || list[0]);
        }
      } catch (err) {
        console.warn('[UniversalComposer] Failed to load operating identities:', err);
      }
    }
    loadIdentities();

    function onIdentitySwitched(e: any) {
      if (e?.detail) {
        setSelectedIdentity(e.detail);
      }
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('tukubi_identity_switched', onIdentitySwitched);
    }
    return () => {
      isMounted = false;
      if (typeof window !== 'undefined') {
        window.removeEventListener('tukubi_identity_switched', onIdentitySwitched);
      }
    };
  }, [defaultPublishAsId]);

  // Media files
  const [mediaList, setMediaList] = useState<UploadedMediaItem[]>(initialMedia || []);
  const [isDragging, setIsDragging] = useState(false);
  const [activeMediaDropdown, setActiveMediaDropdown] = useState<'photo' | 'video' | 'reel' | null>(null);
  const [isEmojiPickerOpen, setIsEmojiPickerOpen] = useState(false);

  useEffect(() => {
    if (initialMedia && initialMedia.length > 0) {
      setMediaList(initialMedia);
      setIsExpanded(true);
    }
  }, [initialMedia]);

  // Live Paste-and-Preview Rich Media State
  const [resolvedLinkPreviews, setResolvedLinkPreviews] = useState<ResolvedContentMetadata[]>([]);
  const [dismissedUrls, setDismissedUrls] = useState<Set<string>>(new Set());
  const [isResolvingUrl, setIsResolvingUrl] = useState(false);

  // Native / Live Creation Studio modal
  const [cameraModalOpen, setCameraModalOpen] = useState(false);
  const [cameraModalMode, setCameraModalMode] = useState<CreationMode>('photo');

  // Interactive Attachment States
  // 1. Poll
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOptions, setPollOptions] = useState<string[]>(['', '']);

  // 2. Product / Marketplace Tagging
  const [taggedProducts, setTaggedProducts] = useState<TaggedProductSummary[]>([]);

  // 3. Event
  const [eventInput, setEventInput] = useState<CreateEventInput>({
    title: '',
    description: '',
    event_kind: 'in_person',
    privacy: 'public',
    starts_at: '',
    ends_at: '',
    venue: '',
    livestream_url: '',
    capacity: null,
  });

  // 4. Fundraiser / Relief
  const [reliefInput, setReliefInput] = useState<CreateReliefCampaignInput>({
    title: '',
    description: '',
    category: 'hurricane_relief',
    goal_minor: 10000,
    currency: 'USD',
    target_country_iso: 'JAM',
    disaster_declaration_ref: '',
    supporting_evidence_urls: [],
  });

  // 5. Official Alert (Government / Institution)
  const [isOfficialAlert, setIsOfficialAlert] = useState(false);

  // Hidden File Inputs
  const photoInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const reelInputRef = useRef<HTMLInputElement>(null);

  // Production-Grade Posting State Machine & Observability
  const [postingState, setPostingState] = useState<PostingState>('idle');
  const [failureInfo, setFailureInfo] = useState<PostFailureInfo | null>(null);
  const [uploadProgressText, setUploadProgressText] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [clientPublishId, setClientPublishId] = useState<string>(() => generateIdempotencyKey(userId));

  // Request Cancellation & In-Flight Tracking
  const urlResolverAbortRef = useRef<AbortController | null>(null);
  const publishAbortRef = useRef<AbortController | null>(null);
  const isPublishingRef = useRef(false);
  const [ugcTermsAccepted, setUgcTermsAccepted] = useState<boolean | null>(null);
  const [ugcTermsModalOpen, setUgcTermsModalOpen] = useState(false);
  const pendingPublishAfterTermsRef = useRef(false);

  useEffect(() => {
    let active = true;
    async function checkUgcTermsAcceptance() {
      try {
        const supabase = createSupabaseBrowserClient();
        if (!supabase) return;
        let targetUserId = userId;
        if (!targetUserId && typeof supabase.auth?.getUser === 'function') {
          const authRes = await supabase.auth.getUser();
          targetUserId = authRes?.data?.user?.id;
        }
        if (!targetUserId) return;
        const { data, error } = await supabase
          .from('profiles')
          .select('ugc_terms_accepted_at')
          .eq('id', targetUserId)
          .maybeSingle();
        if (!active || error || !data) return;
        setUgcTermsAccepted(Boolean(data.ugc_terms_accepted_at));
      } catch {
        // Non-blocking fallback
      }
    }
    void checkUgcTermsAcceptance();
    return () => {
      active = false;
    };
  }, [userId]);

  // Inviolable Rule: Zero Ghost Errors — immediately clear error when user edits or changes state
  const clearErrorState = React.useCallback(() => {
    setErrorMessage(null);
    setFailureInfo(null);
    setPostingState((prev) => (prev === 'failed' ? 'editing' : prev));
  }, []);

  const [isGeneratingCaptions, setIsGeneratingCaptions] = useState(false);
  const [isGeneratingHashtags, setIsGeneratingHashtags] = useState(false);
  const [captionSuggestions, setCaptionSuggestions] = useState<string[]>([]);
  const [hashtagSuggestions, setHashtagSuggestions] = useState<string[]>([]);
  const [aiTooltip, setAiTooltip] = useState<string | null>(null);
  const [recoverableDraft, setRecoverableDraft] = useState<ComposerDraftData | null>(null);

  const firstName = displayName.split(' ')[0]?.replace('@', '') || 'Friend';
  const isBannedTester = isBannedTesterAccount({ id: userId, displayName });
  const isAutoSaveClearingRef = useRef(false);

  // Authoritative draft restoration on mount + live external discard synchronization
  useEffect(() => {
    try {
      const saved = getComposerDraft();
      if (saved) {
        setRecoverableDraft(saved);
        if (saved.content) setContent(saved.content);
        if (saved.audience) setAudience(saved.audience as any);
        if (saved.mode) setMode(saved.mode as any);
        if (saved.pollQuestion) setPollQuestion(saved.pollQuestion);
        if (saved.pollOptions) setPollOptions(saved.pollOptions);
        if (saved.selectedCommunityId) setSelectedCommunityId(saved.selectedCommunityId);
        if (saved.selectedCountryId) setSelectedCountryId(saved.selectedCountryId);
        if (Array.isArray(saved.taggedProducts) && saved.taggedProducts.length > 0) {
          setTaggedProducts(saved.taggedProducts);
        }
        if (Array.isArray(saved.linkPreviews) && saved.linkPreviews.length > 0) {
          setResolvedLinkPreviews(saved.linkPreviews);
        }
        if (Array.isArray(saved.mediaSummary) && saved.mediaSummary.length > 0) {
          const restoredMedia: UploadedMediaItem[] = saved.mediaSummary
            .filter((m) => m.uploadedUrl)
            .map((m) => ({
              id: m.id || `restored_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
              file: undefined as any,
              previewUrl: m.uploadedUrl!,
              uploadedUrl: m.uploadedUrl!,
              type: m.type || m.kind || 'image',
              caption: '',
            }));
          if (restoredMedia.length > 0) {
            setMediaList(restoredMedia);
          }
        }
        setIsExpanded(true);
      }
    } catch {
      // Ignore
    }

    const unsubscribe = subscribeToDraftChanges((draft) => {
      if (!draft && !isAutoSaveClearingRef.current) {
        setContent('');
        setMediaList((prev) => {
          prev.forEach((m) => {
            if (m.previewUrl?.startsWith('blob:')) {
              try {
                URL.revokeObjectURL(m.previewUrl);
              } catch {}
            }
          });
          return [];
        });
        setResolvedLinkPreviews([]);
        setDismissedUrls(new Set());
        setMode('text');
        setIsReel(false);
        setScheduledAt(null);
        setPollQuestion('');
        setPollOptions(['', '']);
        setTaggedProducts([]);
        setEventInput({
          title: '',
          description: '',
          event_kind: 'in_person',
          privacy: 'public',
          starts_at: '',
          ends_at: '',
          venue: '',
          livestream_url: '',
          capacity: null,
        });
        setReliefInput({
          title: '',
          description: '',
          category: 'hurricane_relief',
          goal_minor: 10000,
          currency: 'USD',
          target_country_iso: 'JAM',
          disaster_declaration_ref: '',
          supporting_evidence_urls: [],
        });
        setIsOfficialAlert(false);
        setErrorMessage(null);
        setFailureInfo(null);
      }
    });

    return () => {
      unsubscribe();
    };
  }, []);

  // Fetch user communities and countries for tagging and feed routing
  useEffect(() => {
    let isMounted = true;
    async function loadMetadata() {
      const supabase = createSupabaseBrowserClient();
      if (!supabase) return;

      try {
        const [countriesRes, authRes] = await Promise.all([
          supabase.from('countries').select('id, name, flag_emoji').order('name'),
          supabase.auth.getUser(),
        ]);

        if (isMounted && countriesRes.data) {
          setAllCountries(countriesRes.data as Array<{ id: string; name: string; flag_emoji: string }>);
        }

        const effectiveUid = userId || authRes.data.user?.id;
        if (isMounted && effectiveUid) {
          const { data: comms } = await supabase
            .from('community_members')
            .select('community_id, communities(id, name)')
            .eq('profile_id', effectiveUid);

          if (comms && isMounted) {
            const list = comms
              .map((c: any) => c.communities)
              .filter(Boolean) as Array<{ id: string; name: string }>;
            setUserCommunities(list);
          }
        }
      } catch {
        // Non-blocking metadata load failure
      }
    }
    loadMetadata();
    return () => {
      isMounted = false;
    };
  }, [userId]);

  // Auto-save draft with debouncing
  useEffect(() => {
    const uploadedMediaSummary = mediaList
      .filter((m) => Boolean(m.uploadedUrl))
      .map((m) => ({ id: m.id, type: m.type, uploadedUrl: m.uploadedUrl }));

    const hasMeaningful = hasMeaningfulDraftContent({
      content,
      pollQuestion,
      taggedProductIds: taggedProducts.map((p) => p.id),
      taggedProducts,
      linkPreviews: resolvedLinkPreviews,
      mediaSummary: uploadedMediaSummary,
    });

    if (hasMeaningful) {
      const timer = setTimeout(() => {
        saveComposerDraft({
          content,
          audience,
          mode,
          isReel,
          pollQuestion,
          pollOptions,
          selectedCommunityId,
          selectedCountryId,
          taggedProductIds: taggedProducts.map((p) => p.id),
          taggedProducts,
          linkPreviews: resolvedLinkPreviews,
          mediaSummary: uploadedMediaSummary,
        });
      }, 400);
      return () => clearTimeout(timer);
    } else if (typeof window !== 'undefined' && window.localStorage.getItem('tukubi_composer_draft_v3')) {
      isAutoSaveClearingRef.current = true;
      try {
        clearComposerDraft();
      } finally {
        isAutoSaveClearingRef.current = false;
      }
    }
  }, [
    content,
    audience,
    mode,
    isReel,
    pollQuestion,
    pollOptions,
    selectedCommunityId,
    selectedCountryId,
    taggedProducts,
    resolvedLinkPreviews,
    mediaList,
  ]);

  const resetComposer = React.useCallback(() => {
    // Abort in-flight operations
    if (urlResolverAbortRef.current) {
      urlResolverAbortRef.current.abort();
      urlResolverAbortRef.current = null;
    }
    if (publishAbortRef.current) {
      publishAbortRef.current.abort();
      publishAbortRef.current = null;
    }

    setContent('');
    setActiveQuotedPost(null);
    onRemoveQuotedPost?.();
    mediaList.forEach((m) => {
      if (m.previewUrl?.startsWith('blob:')) {
        try { URL.revokeObjectURL(m.previewUrl); } catch {}
      }
    });
    setMediaList([]);
    setResolvedLinkPreviews([]);
    setDismissedUrls(new Set());
    setMode('text');
    setIsReel(false);
    setScheduledAt(null);
    setPollQuestion('');
    setPollOptions(['', '']);
    setTaggedProducts([]);
    setEventInput({
      title: '',
      description: '',
      event_kind: 'in_person',
      privacy: 'public',
      starts_at: '',
      ends_at: '',
      venue: '',
      livestream_url: '',
      capacity: null,
    });
    setReliefInput({
      title: '',
      description: '',
      category: 'hurricane_relief',
      goal_minor: 10000,
      currency: 'USD',
      target_country_iso: 'JAM',
      disaster_declaration_ref: '',
      supporting_evidence_urls: [],
    });
    setIsOfficialAlert(false);
    setErrorMessage(null);
    setFailureInfo(null);
    setSuccessMessage(null);
    setUploadProgressText(null);
    setPostingState('idle');
    isPublishingRef.current = false;
    setClientPublishId(generateIdempotencyKey(userId));
    clearComposerDraft();
    setRecoverableDraft(null);
    setIsExpanded(false);
  }, [mediaList, userId]);

  const handleDiscardDraft = resetComposer;

  const handleCloseOrDiscard = () => {
    const hasMeaningful = hasMeaningfulDraftContent({
      content,
      pollQuestion,
      taggedProductIds: taggedProducts.map((p) => p.id),
      linkPreviews: resolvedLinkPreviews,
      mediaSummary: mediaList.map((m) => ({ id: m.id, type: m.type, uploadedUrl: m.uploadedUrl })),
    });

    if (!hasMeaningful) {
      handleDiscardDraft();
    } else {
      setIsExpanded(false);
    }
  };

  // Live URL detection and automatic content resolution with cancellation support
  useEffect(() => {
    if (!content || !content.trim()) {
      if (urlResolverAbortRef.current) {
        urlResolverAbortRef.current.abort();
        urlResolverAbortRef.current = null;
      }
      setIsResolvingUrl(false);
      return;
    }
    const detected = detectUrls(content);
    if (!detected.hasUrls) return;

    const urlsToResolve = detected.urls.filter(
      (u) =>
        !dismissedUrls.has(u) &&
        !resolvedLinkPreviews.some((p) => p.url === u || p.normalizedUrl === u)
    );

    if (urlsToResolve.length === 0) return;

    // Abort previous in-flight URL resolution request
    if (urlResolverAbortRef.current) {
      urlResolverAbortRef.current.abort();
    }
    const controller = new AbortController();
    urlResolverAbortRef.current = controller;

    const timer = setTimeout(async () => {
      setIsResolvingUrl(true);
      try {
        for (const targetUrl of urlsToResolve) {
          if (controller.signal.aborted) break;
          const res = await fetch('/api/v1/media/resolve-url', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ url: targetUrl }),
            signal: controller.signal,
          });
          if (res.ok && !controller.signal.aborted) {
            const data = await res.json();
            if (data?.metadata) {
              setResolvedLinkPreviews((prev) => {
                if (prev.some((p) => p.normalizedUrl === data.metadata.normalizedUrl)) {
                  return prev;
                }
                return [...prev, data.metadata];
              });
            }
          }
        }
      } catch (err: any) {
        if (err?.name !== 'AbortError') {
          console.warn('[UniversalComposer] Error resolving link preview:', err);
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsResolvingUrl(false);
        }
      }
    }, 450);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [content, dismissedUrls, resolvedLinkPreviews]);

  const handleRemoveLinkPreview = (index: number) => {
    clearErrorState();
    setResolvedLinkPreviews((prev) => {
      const target = prev[index];
      if (target) {
        setDismissedUrls((d) => new Set([...d, target.url, target.normalizedUrl]));
      }
      return prev.filter((_, i) => i !== index);
    });
  };

  async function handleFileSelect(files: FileList | null, preferredType?: 'image' | 'video', markAsReel = false) {
    clearErrorState();
    if (!files || files.length === 0) return;
    const fileArray = Array.from(files);

    for (const file of fileArray) {
      if (mediaList.length >= 10) break;
      const isVideo = file.type.startsWith('video/') || preferredType === 'video';

      if (isVideo) {
        const previewUrl = URL.createObjectURL(file);
        let posterBlob: Blob | undefined;
        let width: number | undefined;
        let height: number | undefined;
        let aspectRatio: number | undefined;

        try {
          const poster = await extractVideoPosterFrame(file);
          posterBlob = poster.posterBlob;
          width = poster.width;
          height = poster.height;
          if (width && height) {
            aspectRatio = width / height;
          }
        } catch (err) {
          console.warn('[UniversalComposer] Video poster extraction fallback:', err);
        }

        setMediaList((prev) => [
          ...prev,
          {
            id: `media_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
            file,
            previewUrl,
            type: 'video',
            caption: '',
            posterBlob,
            width,
            height,
            aspectRatio,
          },
        ]);
      } else {
        try {
          const processed = await normalizeExifAndCompressImage(file);
          setMediaList((prev) => [
            ...prev,
            {
              id: `media_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
              file: processed.file,
              previewUrl: processed.previewUrl,
              type: 'image',
              caption: '',
              width: processed.width,
              height: processed.height,
              aspectRatio: processed.aspectRatio,
            },
          ]);
        } catch {
          const previewUrl = URL.createObjectURL(file);
          setMediaList((prev) => [
            ...prev,
            {
              id: `media_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
              file,
              previewUrl,
              type: 'image',
              caption: '',
            },
          ]);
        }
      }
    }

    setIsExpanded(true);
    if (markAsReel) {
      setIsReel(true);
      setMode('reel');
    }
    setActiveMediaDropdown(null);
  }

  function handleStudioHandoff(payload: CreationStudioHandoffPayload) {
    const newItem: UploadedMediaItem = {
      id: `media_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      file: payload.file,
      previewUrl: payload.previewUrl,
      type: payload.mediaKind,
      caption: payload.altText || '',
      altText: payload.altText,
      aspectRatio: payload.aspectRatio,
      posterBlob: payload.posterBlob,
    };

    setMediaList((prev) => [...prev, newItem]);
    setIsExpanded(true);

    if (payload.taggedProductIds && payload.taggedProductIds.length > 0) {
      setTaggedProducts((prev) => {
        const existingIds = new Set(prev.map((p) => p.id));
        const newProducts: TaggedProductSummary[] = [];
        for (const id of payload.taggedProductIds!) {
          if (!existingIds.has(id)) {
            newProducts.push({
              id,
              title: `Product ${id.slice(0, 8)}`,
              priceMinor: 0,
              currency: 'USD',
              isAvailable: true,
            });
            existingIds.add(id);
          }
        }
        return [...prev, ...newProducts].slice(0, 5);
      });
    }

    if (cameraModalMode === 'reel' || payload.durationSeconds !== undefined || payload.soundId !== undefined) {
      if (cameraModalMode === 'reel') {
        setIsReel(true);
        setMode('reel');
      }
    }
    setCameraModalOpen(false);
  }

  function removeMediaItem(id: string) {
    setMediaList((prev) => {
      const target = prev.find((m) => m.id === id);
      if (target) URL.revokeObjectURL(target.previewUrl);
      const next = prev.filter((m) => m.id !== id);
      if (next.length === 0) {
        setIsReel(false);
      }
      return next;
    });
  }

  function updateMediaCaption(id: string, captionText: string) {
    setMediaList((prev) =>
      prev.map((item) => (item.id === id ? { ...item, caption: captionText } : item))
    );
  }

  // Drag & drop handlers
  function handleDragOver(e: React.DragEvent) {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  }

  function handleDragLeave(e: React.DragEvent) {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  }

  function handleDrop(e: React.DragEvent) {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleFileSelect(e.dataTransfer.files);
    }
  }

  // Upload files through private safety quarantine + /api/v1/media/scan
  async function uploadMediaFiles(): Promise<string[]> {
    if (mediaList.length === 0) return [];
    const supabase = createSupabaseBrowserClient();
    const uploadedUrls: string[] = [];

    let effectiveUserId = userId;
    if (supabase) {
      const { data: authData } = await supabase.auth.getUser();
      if (authData?.user?.id) {
        effectiveUserId = authData.user.id;
      }
    }
    if (!effectiveUserId) {
      throw new Error('Please sign in to upload photos or videos.');
    }

    setPostingState('uploading');

    for (let i = 0; i < mediaList.length; i++) {
      const item = mediaList[i];
      if (item.uploadedUrl) {
        uploadedUrls.push(item.uploadedUrl);
        continue;
      }
      if (!item.file) {
        continue;
      }
      setUploadProgressText(`Uploading media ${i + 1} of ${mediaList.length}...`);

      if (!supabase) {
        throw new Error('Storage client is unavailable.');
      }

      const scanResult = await uploadViaQuarantine(supabase, item.file, {
        targetBucket: 'post-media',
        surface: isReel || mode === 'reel' ? 'reel' : 'post',
        mediaKind: item.type,
        userId: effectiveUserId,
        posterBlob: item.type === 'video' ? item.posterBlob : undefined,
        onStatusChange: (statusText) =>
          setUploadProgressText(`Media ${i + 1} of ${mediaList.length}: ${statusText}`),
      });

      uploadedUrls.push(scanResult.url);
      item.uploadedUrl = scanResult.url;
      if (scanResult.posterUrl) {
        item.posterUrl = scanResult.posterUrl;
      }
    }

    return uploadedUrls;
  }

  async function handlePublish(e: React.FormEvent) {
    e.preventDefault();
    if (isPublishingRef.current) return;

    if (isBannedTester) {
      setErrorMessage('Test accounts (Bravo Tester / Alpha Tester) are strictly prohibited from posting on this platform.');
      return;
    }

    const hasMedia = mediaList.length > 0;
    const hasContent = content.trim().length > 0;
    const hasPoll = mode === 'poll' && pollQuestion.trim().length > 0;
    const hasProduct = taggedProducts.length > 0;
    const hasEvent = mode === 'event' && Boolean(eventInput.title?.trim());
    const hasFundraiser = mode === 'fundraiser' && Boolean(reliefInput.title?.trim());
    const hasLinkPreviews = resolvedLinkPreviews.length > 0;

    if (!hasContent && !hasMedia && !hasPoll && !hasProduct && !hasEvent && !hasFundraiser && !hasLinkPreviews) {
      setErrorMessage('Please enter some text, add photos/videos, or attach an update.');
      return;
    }

    if (ugcTermsAccepted === false) {
      pendingPublishAfterTermsRef.current = true;
      setUgcTermsModalOpen(true);
      return;
    }

    if (ugcTermsAccepted === null) {
      try {
        const supabase = createSupabaseBrowserClient();
        if (supabase) {
          let targetUserId = userId;
          if (!targetUserId && typeof supabase.auth?.getUser === 'function') {
            const authRes = await supabase.auth.getUser();
            targetUserId = authRes?.data?.user?.id;
          }
          if (targetUserId) {
            const { data, error } = await supabase
              .from('profiles')
              .select('ugc_terms_accepted_at')
              .eq('id', targetUserId)
              .maybeSingle();
            if (!error && data) {
              const accepted = Boolean(data.ugc_terms_accepted_at);
              setUgcTermsAccepted(accepted);
              if (!accepted) {
                pendingPublishAfterTermsRef.current = true;
                setUgcTermsModalOpen(true);
                return;
              }
            }
          }
        }
      } catch {
        // Continue to server publish if client check is unavailable
      }
    }

    await executePublish();
  }

  async function executePublish() {
    if (isPublishingRef.current) return;

    const correlationId = generateCorrelationId();
    isPublishingRef.current = true;
    setPostingState('uploading');
    setErrorMessage(null);
    setFailureInfo(null);
    setSuccessMessage(null);

    try {
      // 1. Upload media files
      const uploadedMediaUrls = await uploadMediaFiles();

      // 1b. Create attached Event or Relief Campaign if in corresponding mode
      let createdEventId: string | null = null;
      let createdReliefCampaignId: string | null = null;

      if (mode === 'event' && eventInput.title?.trim()) {
        setPostingState('publishing');
        const eventRes = await createEventAction({
          ...eventInput,
          description: eventInput.description?.trim() || content.trim() || null,
          country_iso: eventInput.country_iso || selectedCountryId || null,
          community_id: selectedCommunityId || null,
        });

        if (eventRes.error) {
          const friendly = formatFriendlyErrorMessage(eventRes.error, correlationId);
          setFailureInfo({
            correlationId,
            friendlyMessage: friendly.friendly,
            technicalDetails: eventRes.error,
            isRetryable: friendly.isRetryable,
            failedStep: 'event_creation',
            timestamp: Date.now(),
          });
          setErrorMessage(friendly.friendly);
          setPostingState('failed');
          return;
        }
        createdEventId = eventRes.eventId || eventRes.event?.id || null;
      }

      if (mode === 'fundraiser' && reliefInput.title?.trim()) {
        setPostingState('publishing');
        const reliefRes = await createReliefCampaignAction({
          ...reliefInput,
          description: reliefInput.description?.trim() || content.trim() || reliefInput.title.trim(),
          target_country_iso: reliefInput.target_country_iso || selectedCountryId || null,
          community_id: selectedCommunityId || null,
        });

        if (reliefRes.error) {
          const friendly = formatFriendlyErrorMessage(reliefRes.error, correlationId);
          setFailureInfo({
            correlationId,
            friendlyMessage: friendly.friendly,
            technicalDetails: reliefRes.error,
            isRetryable: friendly.isRetryable,
            failedStep: 'relief_creation',
            timestamp: Date.now(),
          });
          setErrorMessage(friendly.friendly);
          setPostingState('failed');
          return;
        }
        createdReliefCampaignId = reliefRes.data?.id || reliefRes.campaign?.id || null;
      }

      // 2. Build structured captions & content
      let finalContent = content.trim();

      // Append individual media captions if provided
      const mediaCaptions = mediaList
        .map((m) => m.caption?.trim())
        .filter(Boolean);

      if (mediaCaptions.length > 0 && !finalContent) {
        finalContent = mediaCaptions.join('\n');
      } else if (mediaCaptions.length > 0 && finalContent) {
        const extraCaptions = mediaCaptions.filter((c) => c !== finalContent);
        if (extraCaptions.length > 0) {
          finalContent = `${finalContent}\n\n${extraCaptions.join('\n')}`;
        }
      }

      // Attach dynamic mode sections
      if (mode === 'poll' && pollQuestion.trim()) {
        const validOptions = pollOptions.filter((o) => o.trim());
        if (validOptions.length > 0) {
          finalContent = `${finalContent ? `${finalContent}\n\n` : ''}📊 **Poll:** ${pollQuestion.trim()}\n${validOptions.map((o) => `• ${o.trim()}`).join('\n')}`;
        }
      } else if (taggedProducts.length > 0) {
        const productLines = taggedProducts.map(
          (p) => `• ${p.title} (${formatProductPrice(p.priceMinor, p.currency || 'USD')}${p.originTerritory ? ` - ${p.originTerritory}` : ''})`
        );
        finalContent = `${finalContent ? `${finalContent}\n\n` : ''}🛍️ **Featured Products:**\n${productLines.join('\n')}`;
      } else if (mode === 'event' && eventInput.title?.trim()) {
        const dateFormatted = eventInput.starts_at ? new Date(eventInput.starts_at).toLocaleString() : 'TBD';
        const formatLabel =
          eventInput.event_kind === 'in_person'
            ? 'In-Person'
            : eventInput.event_kind === 'livestream'
              ? 'Livestream'
              : 'Hybrid';
        const locationLabel = eventInput.venue?.trim() ? ` • 📍 ${eventInput.venue.trim()}` : '';
        const livestreamLabel = eventInput.livestream_url?.trim() ? ` • 🔴 ${eventInput.livestream_url.trim()}` : '';
        finalContent = `${finalContent ? `${finalContent}\n\n` : ''}📅 **Caribbean Event (${formatLabel}):** ${eventInput.title.trim()} (${dateFormatted}${locationLabel}${livestreamLabel})`;
        if (eventInput.description?.trim() && eventInput.description.trim() !== content.trim()) {
          finalContent += `\n${eventInput.description.trim()}`;
        }
      } else if (mode === 'fundraiser' && reliefInput.title?.trim()) {
        const categoryMeta = RELIEF_CATEGORY_METADATA[reliefInput.category];
        const goalFormatted = (reliefInput.goal_minor / 100).toLocaleString();
        const protocolLabel = categoryMeta?.protocol ? ` [Protocol: ${categoryMeta.protocol}]` : '';
        finalContent = `${finalContent ? `${finalContent}\n\n` : ''}🤝 **Community Relief Campaign:** ${reliefInput.title.trim()} (Goal: $${goalFormatted} ${reliefInput.currency || 'USD'} on TUKUBI)${protocolLabel}`;
        if (reliefInput.description?.trim() && reliefInput.description.trim() !== content.trim()) {
          finalContent += `\n${reliefInput.description.trim()}`;
        }
      }

      if (isOfficialAlert) {
        finalContent = `🚨 **OFFICIAL CIVIC ADVISORY** 🚨\n\n${finalContent}`;
      }

      // Map simplified audience to backend visibility and cultural tags
      let backendVisibility: 'public' | 'followers' | 'friends' | 'private' = 'public';
      const culturalTags: string[] = [];

      if (isReel || mode === 'reel') {
        culturalTags.push('reel');
      }
      if (isOfficialAlert) {
        culturalTags.push('civic_alert', 'official');
      }

      switch (audience) {
        case 'friends':
          backendVisibility = 'friends';
          culturalTags.push('friends');
          break;
        case 'local':
          backendVisibility = 'public';
          culturalTags.push('local');
          break;
        case 'caribbean':
          backendVisibility = 'public';
          culturalTags.push('caribbean');
          break;
        case 'diaspora':
          backendVisibility = 'public';
          culturalTags.push('diaspora');
          break;
        case 'everyone':
        default:
          backendVisibility = 'public';
          break;
      }

      const structuredMediaItems = uploadedMediaUrls.map((url, i) => {
        const original = mediaList[i];
        return {
          url,
          width: original?.width,
          height: original?.height,
          aspectRatio: original?.aspectRatio
            ? typeof original.aspectRatio === 'number'
              ? Math.abs(original.aspectRatio - 0.8) < 0.05
                ? '4:5'
                : Math.abs(original.aspectRatio - 1) < 0.05
                  ? '1:1'
                  : Math.abs(original.aspectRatio - 16 / 9) < 0.05
                    ? '16:9'
                    : `${Math.round(original.aspectRatio * 100) / 100}`
              : original.aspectRatio
            : undefined,
          type: original?.type || 'image',
          posterUrl: original?.posterUrl,
        };
      });

      const formData = new FormData();
      formData.set('content', finalContent);
      formData.set('visibility', backendVisibility);
      formData.set('media_urls', JSON.stringify(uploadedMediaUrls));
      formData.set('media_items', JSON.stringify(structuredMediaItems));
      formData.set('cultural_tags', JSON.stringify(culturalTags));
      formData.set('tagged_product_ids', JSON.stringify(taggedProducts.map((p) => p.id)));
      if (resolvedLinkPreviews.length > 0) {
        formData.set('link_preview', JSON.stringify(resolvedLinkPreviews[0]));
        formData.set('link_previews', JSON.stringify(resolvedLinkPreviews));
      }
      if (selectedCommunityId) {
        formData.set('community_id', selectedCommunityId);
      }
      if (selectedCountryId) {
        formData.set('country_id', selectedCountryId);
      }
      if (scheduledAt) {
        formData.set('scheduled_at', scheduledAt);
      }
      if (selectedIdentity) {
        formData.set('publish_as_type', selectedIdentity.type);
        formData.set('publish_as_id', selectedIdentity.id);
        if (selectedIdentity.type === 'business') {
          formData.set('page_id', selectedIdentity.id);
        }
      }
      if (createdEventId) {
        formData.set('event_id', createdEventId);
      }
      if (createdReliefCampaignId) {
        formData.set('relief_campaign_id', createdReliefCampaignId);
      }
      if (activeQuotedPost?.id) {
        formData.set('shared_post_id', activeQuotedPost.id);
        formData.set('share_commentary', finalContent);
      }

      setPostingState('publishing');
      formData.set('client_request_id', clientPublishId);
      formData.set('client_publish_id', clientPublishId);
      formData.set('idempotency_key', clientPublishId);
      formData.set('correlation_id', correlationId);

      const result = await createPostAction({ error: null }, formData);

      if (result.error) {
        const friendly = formatFriendlyErrorMessage(result.error, correlationId);
        setFailureInfo({
          correlationId,
          friendlyMessage: friendly.friendly,
          technicalDetails: result.error,
          isRetryable: friendly.isRetryable,
          failedStep: 'post_insert',
          timestamp: Date.now(),
        });
        setErrorMessage(friendly.friendly);
        setPostingState('failed');
        return;
      }

      // If poll was configured, attach structured poll to the new post (supports mixed-media posts)
      if ((mode === 'poll' || pollQuestion.trim()) && pollQuestion.trim() && result.post?.id) {
        const validOptions = pollOptions.filter((o) => o.trim());
        if (validOptions.length >= 2) {
          await createPollAction({
            postId: result.post.id,
            question: pollQuestion.trim(),
            options: validOptions,
          });
        }
      }

      // Complete, deterministic reset on successful publish
      resetComposer();

      setPostingState('published');
      setSuccessMessage(scheduledAt ? 'Scheduled! Your post will be published automatically.' : 'Published! Your post is live on the feed.');
      setTimeout(() => {
        setSuccessMessage(null);
        setPostingState('idle');
      }, 4000);

      // Dispatch global window event for instant feed update
      if (typeof window !== 'undefined' && result.post) {
        window.dispatchEvent(
          new CustomEvent('tukubi:new-post', {
            detail: { post: result.post },
          })
        );
      }

      if (onPostCreated) onPostCreated(result.post);
      router.refresh();
    } catch (err: any) {
      if (
        err instanceof QuarantineUploadError &&
        (err.status === 'quarantined_review' || err.status === 'rejected')
      ) {
        setFailureInfo({
          correlationId,
          friendlyMessage: err.message,
          technicalDetails: err.message,
          isRetryable: false,
          failedStep: 'media_upload',
          timestamp: Date.now(),
        });
        setErrorMessage(err.message);
        setPostingState('failed');
        return;
      }
      const friendly = formatFriendlyErrorMessage(err, correlationId);
      setFailureInfo({
        correlationId,
        friendlyMessage: friendly.friendly,
        technicalDetails: err instanceof Error ? err.message : String(err),
        isRetryable: friendly.isRetryable,
        failedStep: err?.message?.includes('upload') ? 'media_upload' : 'network',
        timestamp: Date.now(),
      });
      setErrorMessage(friendly.friendly);
      setPostingState('failed');
    } finally {
      isPublishingRef.current = false;
      setUploadProgressText(null);
    }
  }

  function openCameraFor(captureMode: CreationMode) {
    setCameraModalMode(captureMode);
    setCameraModalOpen(true);
    setActiveMediaDropdown(null);
  }

  async function handleGenerateCaptions() {
    if (content.length <= 10) {
      setAiTooltip("Write something first, then let AI help!");
      setTimeout(() => setAiTooltip(null), 3000);
      return;
    }
    setIsGeneratingCaptions(true);
    setCaptionSuggestions([]);
    try {
      const res = await generateCaptionAction(content);
      if (res.captions && res.captions.length > 0) {
        setCaptionSuggestions(res.captions);
      } else if (res.error) {
        setErrorMessage(res.error);
        setTimeout(() => setErrorMessage(null), 3000);
      }
    } catch {
      setErrorMessage("Failed to generate captions.");
      setTimeout(() => setErrorMessage(null), 3000);
    } finally {
      setIsGeneratingCaptions(false);
    }
  }

  async function handleGenerateHashtags() {
    if (content.length <= 10) {
      setAiTooltip("Write something first, then let AI help!");
      setTimeout(() => setAiTooltip(null), 3000);
      return;
    }
    setIsGeneratingHashtags(true);
    setHashtagSuggestions([]);
    try {
      const res = await generateHashtagsAction(content);
      if (res.hashtags && res.hashtags.length > 0) {
        setHashtagSuggestions(res.hashtags);
      } else if (res.error) {
        setErrorMessage(res.error);
        setTimeout(() => setErrorMessage(null), 3000);
      }
    } catch {
      setErrorMessage("Failed to generate hashtags.");
      setTimeout(() => setErrorMessage(null), 3000);
    } finally {
      setIsGeneratingHashtags(false);
    }
  }

  return (
    <>
      <UgcTermsGateModal
        isOpen={ugcTermsModalOpen}
        onAccepted={() => {
          setUgcTermsAccepted(true);
          setUgcTermsModalOpen(false);
          if (pendingPublishAfterTermsRef.current) {
            pendingPublishAfterTermsRef.current = false;
            void executePublish();
          }
        }}
        onClose={() => {
          pendingPublishAfterTermsRef.current = false;
          setUgcTermsModalOpen(false);
        }}
      />

      {/* Device Media Live Creation Studio Modal */}
      <TukubiCreationStudio
        isOpen={cameraModalOpen}
        initialMode={cameraModalMode}
        onClose={() => setCameraModalOpen(false)}
        onHandoffComplete={handleStudioHandoff}
      />

      {/* Hidden File Pickers */}
      <input
        type="file"
        ref={photoInputRef}
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          handleFileSelect(e.target.files, 'image');
          e.target.value = '';
        }}
      />
      <input
        type="file"
        ref={videoInputRef}
        accept="video/*"
        multiple
        className="hidden"
        onChange={(e) => {
          handleFileSelect(e.target.files, 'video');
          e.target.value = '';
        }}
      />
      <input
        type="file"
        ref={reelInputRef}
        accept="video/*"
        className="hidden"
        onChange={(e) => {
          handleFileSelect(e.target.files, 'video', true);
          e.target.value = '';
        }}
      />

      {/* Main Composer Box */}
      <div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={`glass-aerospace rounded-3xl border transition-all duration-300 ${
          isDragging
            ? 'border-brand-caribbeanSea shadow-2xl shadow-brand-caribbeanSea/30 ring-2 ring-brand-caribbeanSea/40 bg-[#0E152B]/95'
            : 'border-white/14 hover:border-white/25 bg-[#0A0F22]/85 shadow-2xl'
        }`}
      >
        {!isExpanded ? (
          /* ────────────────────────────────────────────────────────── */
          /* 1. COLLAPSED STREAM PROMPT BAR (ALL OPTIONS DIRECTLY CLICKABLE) */
          /* ────────────────────────────────────────────────────────── */
          <div className="p-4 sm:p-5 md:p-6 space-y-3 md:space-y-4">
            <div className="flex items-center gap-3.5 md:gap-4">
              <div className="w-11 h-11 md:w-12 md:h-12 rounded-2xl bg-gradient-to-tr from-brand-caribbeanSea via-brand-goldenHour to-brand-sunriseCoral text-slate-950 font-black flex items-center justify-center text-xs md:text-sm shadow-lg shadow-cyan-500/20 flex-shrink-0 ring-2 ring-white/20">
                {avatarInitials}
              </div>

              <button
                type="button"
                onClick={() => setIsExpanded(true)}
                className="flex-1 bg-black/40 hover:bg-black/60 text-left px-5 py-3 md:py-3.5 rounded-2xl text-sm md:text-base font-medium min-h-[46px] md:min-h-[50px] text-white/50 hover:text-white border border-white/10 hover:border-white/20 transition-all flex items-center justify-between group cursor-text shadow-inner"
              >
                <span className="tracking-tight">What&apos;s happening, {firstName}?</span>
                <span className="text-xs md:text-sm font-black text-brand-caribbeanSea group-hover:text-brand-goldenHour flex items-center gap-1.5 transition-colors">
                  <Sparkles className="w-3.5 h-3.5 md:w-4 md:h-4 text-brand-goldenHour animate-spin" style={{ animationDuration: '8s' }} /> Create Post
                </span>
              </button>
            </div>

            {/* Direct Action Buttons Row */}
            <div className="pt-2 md:pt-3 border-t border-slate-800/70">
              <div className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto scrollbar-none pb-1 snap-x">
                {/* 1. High-Frequency Media Group */}
                <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                  {/* Photo Direct Trigger */}
                  <button
                    type="button"
                    onClick={() => {
                      photoInputRef.current?.click();
                    }}
                    className="flex items-center gap-2 px-3.5 sm:px-4 py-2.5 min-h-[44px] rounded-xl text-xs sm:text-sm font-bold text-slate-200 bg-brand-sunriseCoral/10 hover:bg-brand-sunriseCoral/20 hover:text-brand-sunriseCoral border border-brand-sunriseCoral/20 transition-all whitespace-nowrap active:scale-95"
                    title="Choose Photos from Device"
                    aria-label="Upload Photo"
                  >
                    <ImageIcon className="w-4 h-4 sm:w-5 sm:h-5 text-brand-sunriseCoral" />
                    <span>Photo</span>
                  </button>

                  {/* Video Direct Trigger */}
                  <button
                    type="button"
                    onClick={() => {
                      videoInputRef.current?.click();
                    }}
                    className="flex items-center gap-2 px-3.5 sm:px-4 py-2.5 min-h-[44px] rounded-xl text-xs sm:text-sm font-bold text-slate-200 bg-rose-500/10 hover:bg-rose-500/20 hover:text-rose-400 border border-rose-500/20 transition-all whitespace-nowrap active:scale-95"
                    title="Choose Videos from Device"
                    aria-label="Upload Video"
                  >
                    <Video className="w-4 h-4 sm:w-5 sm:h-5 text-rose-400" />
                    <span>Video</span>
                  </button>

                  {/* Reel Direct Trigger */}
                  <button
                    type="button"
                    onClick={() => {
                      setIsReel(true);
                      setMode('reel');
                      reelInputRef.current?.click();
                    }}
                    className="flex items-center gap-2 px-3.5 sm:px-4 py-2.5 min-h-[44px] rounded-xl text-xs sm:text-sm font-bold text-slate-200 bg-amber-500/10 hover:bg-amber-500/20 hover:text-amber-300 border border-amber-500/20 transition-all whitespace-nowrap active:scale-95"
                    title="Upload Short Video Reel"
                    aria-label="Upload Reel"
                  >
                    <Film className="w-4 h-4 sm:w-5 sm:h-5 text-brand-goldenHour" />
                    <span>Reel</span>
                  </button>
                </div>

                <div className="h-6 w-px bg-slate-800 shrink-0 mx-1 hidden sm:block" aria-hidden="true" />

                {/* 2. Contextual & Community Group */}
                <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                  {/* Live Camera Direct Trigger */}
                  <button
                    type="button"
                    onClick={() => openCameraFor('photo')}
                    className="flex items-center gap-2 px-3 sm:px-3.5 py-2.5 min-h-[44px] rounded-xl text-xs sm:text-sm font-bold text-slate-300 hover:text-brand-caribbeanSea hover:bg-brand-twilight transition-all whitespace-nowrap active:scale-95"
                    title="Open Device Camera"
                    aria-label="Open Camera"
                  >
                    <Camera className="w-4 h-4 sm:w-5 sm:h-5 text-brand-caribbeanSea" />
                    <span className="hidden sm:inline">Camera</span>
                  </button>

                  {/* Poll Trigger */}
                  <button
                    type="button"
                    onClick={() => {
                      setMode('poll');
                      setIsExpanded(true);
                    }}
                    className="flex items-center gap-2 px-3 sm:px-3.5 py-2.5 min-h-[44px] rounded-xl text-xs sm:text-sm font-bold text-slate-300 hover:text-purple-400 hover:bg-brand-twilight transition-all whitespace-nowrap active:scale-95"
                    title="Create Community Poll"
                    aria-label="Create Poll"
                  >
                    <BarChart2 className="w-4 h-4 sm:w-5 sm:h-5 text-purple-400" />
                    <span>Poll</span>
                  </button>

                  {/* Store / Product Trigger */}
                  <button
                    type="button"
                    onClick={() => {
                      setMode('product');
                      setIsExpanded(true);
                    }}
                    className="flex items-center gap-2 px-3 sm:px-3.5 py-2.5 min-h-[44px] rounded-xl text-xs sm:text-sm font-bold text-slate-300 hover:text-emerald-400 hover:bg-brand-twilight transition-all whitespace-nowrap active:scale-95"
                    title="Feature a Marketplace Product"
                    aria-label="Feature Product"
                  >
                    <ShoppingBag className="w-4 h-4 sm:w-5 sm:h-5 text-emerald-400" />
                    <span>Store</span>
                  </button>

                  {/* Event Trigger */}
                  <button
                    type="button"
                    onClick={() => {
                      setMode('event');
                      setIsExpanded(true);
                    }}
                    className="flex items-center gap-2 px-3 sm:px-3.5 py-2.5 min-h-[44px] rounded-xl text-xs sm:text-sm font-bold text-slate-300 hover:text-yellow-400 hover:bg-brand-twilight transition-all whitespace-nowrap active:scale-95"
                    title="Share an Upcoming Caribbean Event"
                    aria-label="Share Event"
                  >
                    <Calendar className="w-4 h-4 sm:w-5 sm:h-5 text-yellow-400" />
                    <span className="hidden sm:inline">Event</span>
                  </button>

                  {/* Fundraiser / Relief Trigger */}
                  <button
                    type="button"
                    onClick={() => {
                      setMode('fundraiser');
                      setIsExpanded(true);
                    }}
                    className="flex items-center gap-2 px-3 sm:px-3.5 py-2.5 min-h-[44px] rounded-xl text-xs sm:text-sm font-bold text-slate-300 hover:text-rose-400 hover:bg-brand-twilight transition-all whitespace-nowrap active:scale-95"
                    title="Launch Community Relief Fundraiser"
                    aria-label="Launch Relief Fundraiser"
                  >
                    <HeartHandshake className="w-4 h-4 sm:w-5 sm:h-5 text-rose-400" />
                    <span className="hidden sm:inline">Relief</span>
                  </button>
                </div>

                <div className="h-6 w-px bg-slate-800 shrink-0 mx-1 hidden md:block" aria-hidden="true" />

                {/* 3. AI Assistant Trigger */}
                <div className="shrink-0 ml-auto">
                  <button
                    type="button"
                    onClick={() => { setIsExpanded(true); setTimeout(() => handleGenerateCaptions(), 500); }}
                    className="flex items-center gap-2 px-3.5 sm:px-4 py-2.5 min-h-[44px] rounded-xl text-xs sm:text-sm font-bold text-brand-goldenHour bg-brand-goldenHour/10 hover:bg-brand-goldenHour/20 border border-brand-goldenHour/30 transition-all whitespace-nowrap active:scale-95"
                    title="AI Creator Assistant"
                    aria-label="AI Creator Assistant"
                  >
                    <Sparkles className="w-4 h-4 sm:w-5 sm:h-5 text-brand-goldenHour" />
                    <span>✨ AI</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        ) : (
          /* ────────────────────────────────────────────────────────── */
          /* 2. EXPANDED FULL-FEATURED COMPOSER WORKSPACE               */
          /* ────────────────────────────────────────────────────────── */
          <form onSubmit={handlePublish} className="p-5 md:p-6 space-y-4 md:space-y-5">
            {scheduledAt && <input type="hidden" name="scheduled_at" value={scheduledAt} />}
            {/* Header: Author, Audience & Mode Badge */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 md:pb-4 border-b border-slate-800/80">
              <div className="flex items-center gap-3 md:gap-3.5">
                <div className="w-10 h-10 md:w-12 md:h-12 rounded-2xl overflow-hidden bg-gradient-to-tr from-brand-caribbeanTeal to-brand-caribbeanSea text-slate-950 font-black flex items-center justify-center text-xs md:text-sm shadow-md flex-shrink-0">
                  {selectedIdentity?.avatarUrl ? (
                    <Image src={selectedIdentity.avatarUrl} alt={selectedIdentity.name} width={48} height={48} unoptimized className="w-full h-full object-cover" />
                  ) : (
                    avatarInitials
                  )}
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h4 className="font-extrabold text-sm md:text-base text-brand-sandstone flex items-center gap-2">
                      {selectedIdentity?.name || displayName}
                      {isReel && (
                        <span className="text-[9px] md:text-xs font-black uppercase px-2 md:px-2.5 py-0.5 rounded-full bg-brand-goldenHour/20 text-amber-300 border border-brand-goldenHour/30">
                          Reel
                        </span>
                      )}
                      {mode !== 'text' && mode !== 'reel' && (
                        <span className="text-[9px] md:text-xs font-black uppercase px-2 md:px-2.5 py-0.5 rounded-full bg-brand-caribbeanSea/20 text-brand-caribbeanSea border border-brand-caribbeanSea/30">
                          {mode}
                        </span>
                      )}
                    </h4>

                    {/* Publishing As Dropdown */}
                    {identities.length > 1 && (
                      <div className="relative inline-block">
                        <button
                          type="button"
                          onClick={() => setIsIdentityDropdownOpen(!isIdentityDropdownOpen)}
                          className="flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white/10 hover:bg-white/20 border border-white/15 text-[10px] md:text-xs font-bold text-white transition-all cursor-pointer"
                        >
                          <span className="text-white/60 font-normal">Publishing as:</span>
                          <span className="text-brand-caribbeanSea font-black truncate max-w-[120px]">{selectedIdentity?.name}</span>
                          <ChevronDown className="w-3 h-3 text-white/60" />
                        </button>

                        {isIdentityDropdownOpen && (
                          <div className="absolute left-0 top-8 z-50 w-64 rounded-2xl bg-[#070D1A]/95 backdrop-blur-2xl border border-white/20 p-2 shadow-2xl space-y-1 animate-fadeIn">
                            <p className="text-[10px] font-bold text-brand-sandstone/60 px-2 py-1 uppercase tracking-wider">
                              Select Publisher Identity
                            </p>
                            {identities.map((item) => (
                              <button
                                key={`${item.type}-${item.id}`}
                                type="button"
                                onClick={() => {
                                  setSelectedIdentity(item);
                                  setIsIdentityDropdownOpen(false);
                                  if (typeof window !== 'undefined') {
                                    localStorage.setItem('tukubi_active_identity_id', item.id);
                                    localStorage.setItem('tukubi_active_identity_type', item.type);
                                    window.dispatchEvent(new CustomEvent('tukubi_identity_switched', { detail: item }));
                                  }
                                }}
                                className={`w-full flex items-center justify-between p-2 rounded-xl text-left text-xs transition-colors ${
                                  selectedIdentity?.id === item.id
                                    ? 'bg-brand-caribbeanSea/20 text-white font-bold'
                                    : 'text-brand-sandstone/80 hover:bg-white/5 hover:text-white'
                                }`}
                              >
                                <div className="flex items-center gap-2 truncate">
                                  <div className="w-6 h-6 rounded-full overflow-hidden bg-white/10 flex items-center justify-center shrink-0 text-[10px]">
                                    {item.avatarUrl ? (
                                      <Image src={item.avatarUrl} alt={item.name} width={24} height={24} unoptimized className="w-full h-full object-cover" />
                                    ) : (
                                      item.name.charAt(0)
                                    )}
                                  </div>
                                  <div className="truncate">
                                    <p className="truncate font-semibold">{item.name}</p>
                                    <p className="text-[9px] text-white/40 truncate">@{item.handle}</p>
                                  </div>
                                </div>
                                <span className="text-[8px] font-black uppercase px-1.5 py-0.5 rounded bg-white/10 shrink-0 ml-1">
                                  {item.badge}
                                </span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Audience & Destination Selectors */}
                  <div className="flex flex-wrap items-center gap-2 mt-1.5">
                    {/* Audience Selector */}
                    <div className="relative inline-block">
                      <select
                        id="audience-select"
                        value={audience}
                        onChange={(e) => setAudience(e.target.value as AudienceSelection)}
                        aria-label="Audience Visibility"
                        className="bg-brand-twilight border border-brand-caribbeanSea/40 text-[11px] md:text-xs font-bold text-brand-caribbeanSea rounded-full pl-3 pr-7 py-1 md:py-1.5 focus:outline-none focus:border-brand-caribbeanSea cursor-pointer appearance-none shadow-sm"
                      >
                        <option value="everyone">🌍 Everyone</option>
                        <option value="friends">🤝 Friends</option>
                        <option value="local">🏝️ Local</option>
                        <option value="caribbean">🌴 Caribbean</option>
                        <option value="diaspora">✈️ Diaspora</option>
                      </select>
                      <ChevronDown className="w-3 h-3 md:w-3.5 md:h-3.5 text-brand-caribbeanSea absolute right-2.5 top-2 md:top-2.5 pointer-events-none" />
                    </div>

                    {/* Caribbean Nation Target */}
                    {allCountries.length > 0 && (
                      <div className="relative inline-block">
                        <select
                          id="country-select"
                          value={selectedCountryId || ''}
                          onChange={(e) => setSelectedCountryId(e.target.value || null)}
                          aria-label="Target Island Nation"
                          className="bg-brand-twilight border border-brand-sunriseCoral/40 text-[11px] md:text-xs font-bold text-brand-sunriseCoral rounded-full pl-3 pr-7 py-1 md:py-1.5 focus:outline-none focus:border-brand-sunriseCoral cursor-pointer appearance-none shadow-sm"
                        >
                          <option value="">🌴 All Caribbean</option>
                          {allCountries.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.flag_emoji || '🏝️'} {c.name}
                            </option>
                          ))}
                        </select>
                        <ChevronDown className="w-3 h-3 md:w-3.5 md:h-3.5 text-brand-sunriseCoral absolute right-2.5 top-2 md:top-2.5 pointer-events-none" />
                      </div>
                    )}

                    {/* Community Destination Target */}
                    {userCommunities.length > 0 && (
                      <div className="relative inline-block">
                        <select
                          id="community-select"
                          value={selectedCommunityId || ''}
                          onChange={(e) => setSelectedCommunityId(e.target.value || null)}
                          aria-label="Post to Community Guild"
                          className="bg-brand-twilight border border-brand-goldenHour/40 text-[11px] md:text-xs font-bold text-amber-300 rounded-full pl-3 pr-7 py-1 md:py-1.5 focus:outline-none focus:border-brand-goldenHour cursor-pointer appearance-none shadow-sm"
                        >
                          <option value="">🔥 General Stream</option>
                          {userCommunities.map((c) => (
                            <option key={c.id} value={c.id}>
                              👥 {c.name}
                            </option>
                          ))}
                        </select>
                        <ChevronDown className="w-3 h-3 md:w-3.5 md:h-3.5 text-amber-300 absolute right-2.5 top-2 md:top-2.5 pointer-events-none" />
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Close Button */}
              <button
                type="button"
                onClick={handleCloseOrDiscard}
                className="self-end sm:self-auto p-2 rounded-full text-brand-sandstone/60 hover:text-brand-sandstone hover:bg-brand-dusk transition-colors min-w-[44px] min-h-[44px] flex items-center justify-center"
                title="Close composer"
                aria-label="Close composer"
              >
                <X className="w-5 h-5 md:w-6 md:h-6" />
              </button>
            </div>

            {/* Draft Recovery Banner */}
            {recoverableDraft && (
              <DraftRestoreBanner
                draft={recoverableDraft}
                onRestore={() => {
                  setRecoverableDraft(null);
                }}
                onDiscard={() => {
                  handleDiscardDraft();
                  setRecoverableDraft(null);
                }}
              />
            )}

            {/* Main Content & Caption Input */}
            <div className="relative">
              <textarea
                value={content}
                onChange={(e) => {
                  setContent(e.target.value);
                  clearErrorState();
                }}
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                    e.preventDefault();
                    e.currentTarget.form?.requestSubmit();
                  }
                }}
                placeholder={
                  mediaList.length > 0
                    ? 'Add a caption for your media...'
                    : mode === 'poll'
                    ? 'Ask your Caribbean community a question...'
                    : mode === 'product'
                    ? 'Describe this product, handcrafted items, or store deal...'
                    : mode === 'event'
                    ? 'Describe your upcoming carnival fete, concert, or gathering...'
                    : mode === 'fundraiser'
                    ? 'Share why this community relief or initiative needs support...'
                    : `What's on your mind, ${firstName}? Share stories, thoughts, photos, or videos...`
                }
                rows={mediaList.length > 0 || mode !== 'text' ? 3 : 4}
                maxLength={3000}
                className="w-full bg-brand-twilight/80 border border-slate-800/80 rounded-2xl p-4 md:p-5 text-base md:text-lg leading-relaxed md:leading-[1.6] text-brand-sandstone placeholder-brand-sandstone/40 focus:outline-none focus:border-brand-caribbeanSea/60 focus:ring-1 focus:ring-brand-caribbeanSea/60 transition-all resize-none"
              />
              <div className="absolute bottom-3 right-3 text-[10px] md:text-xs font-mono text-brand-sandstone/40">
                {content.length}/3000
              </div>
            </div>

            {/* Live Resolving URL Shimmer Skeleton */}
            {isResolvingUrl && (
              <div className="flex items-center gap-3 p-3.5 rounded-2xl bg-brand-caribbeanSea/10 border border-brand-caribbeanSea/20 animate-pulse text-xs text-brand-caribbeanSea font-bold">
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                <span>TUKUBI is retrieving rich content & media metadata...</span>
              </div>
            )}

            {/* Resolved Link Previews */}
            {resolvedLinkPreviews.length > 0 && (
              <MultiLinkContainer
                previews={resolvedLinkPreviews}
                onRemovePreview={handleRemoveLinkPreview}
                className="w-full"
              />
            )}

            {/* Embedded Quote Post Preview */}
            {activeQuotedPost && (
              <div className="relative rounded-2xl border border-brand-caribbeanSea/30 bg-brand-caribbeanSea/5 p-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <UserAvatar
                      avatarUrl={activeQuotedPost.avatarUrl}
                      name={activeQuotedPost.author}
                      size="xs"
                    />
                    <span className="text-xs font-bold text-white">{activeQuotedPost.author}</span>
                    <span className="text-xs text-brand-mist">@{activeQuotedPost.handle}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveQuotedPost(null);
                      onRemoveQuotedPost?.();
                    }}
                    aria-label="Remove quoted post"
                    className="p-1 rounded-lg text-brand-sandstone/60 hover:text-white hover:bg-white/10 transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <p className="text-xs text-brand-sandstone line-clamp-3 leading-relaxed">
                  {activeQuotedPost.content}
                </p>
                {activeQuotedPost.mediaUrls && activeQuotedPost.mediaUrls.length > 0 && (
                  <div className="text-[11px] text-brand-caribbeanSea font-medium">
                    📷 {activeQuotedPost.mediaUrls.length} {activeQuotedPost.mediaUrls.length === 1 ? 'attachment' : 'attachments'}
                  </div>
                )}
              </div>
            )}

            {/* Post Scheduling (creator/business accounts only) */}
            {(accountType === 'creator' || accountType === 'business') && (
              <div className="flex items-center gap-2 flex-wrap">
                <label className="text-xs text-slate-400 shrink-0 flex items-center gap-1">
                  <span>📅</span> Schedule:
                </label>
                <input
                  type="datetime-local"
                  min={new Date(Date.now() + 5 * 60000).toISOString().slice(0, 16)}
                  value={scheduledAt || ''}
                  onChange={(e) => setScheduledAt(e.target.value || null)}
                  className="text-xs bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-brand-sandstone focus:border-brand-caribbeanSea outline-none"
                />
                {scheduledAt && (
                  <button
                    type="button"
                    onClick={() => setScheduledAt(null)}
                    className="text-slate-500 hover:text-slate-300 text-xs"
                  >
                    ✕ Post now instead
                  </button>
                )}
              </div>
            )}

            {/* ────────────────────────────────────────────────────────── */}
            {/* ATTACHMENT PANELS FOR SPECIALIZED MODES                    */}
            {/* ────────────────────────────────────────────────────────── */}

            {/* 1. POLL PANEL */}
            {mode === 'poll' && (
              <div className="p-4 rounded-2xl bg-brand-twilight border border-purple-500/30 space-y-3 animate-fadeIn">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-purple-400 flex items-center gap-1.5">
                    <BarChart2 className="w-4 h-4" /> Interactive Community Poll
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      clearErrorState();
                      setMode('text');
                      setPollQuestion('');
                      setPollOptions(['', '']);
                    }}
                    className="text-brand-sandstone/40 hover:text-brand-sandstone text-xs flex items-center gap-1 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" /> Remove
                  </button>
                </div>

                <input
                  type="text"
                  value={pollQuestion}
                  onChange={(e) => {
                    clearErrorState();
                    setPollQuestion(e.target.value);
                  }}
                  placeholder="Poll Question (e.g. Best Carnival road march of 2026?)"
                  className="w-full bg-brand-dusk border border-slate-800 rounded-xl px-3 py-2 text-xs text-brand-sandstone focus:outline-none focus:border-purple-500"
                />

                <div className="space-y-2">
                  {pollOptions.map((opt, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <input
                        type="text"
                        value={opt}
                        onChange={(e) => {
                          clearErrorState();
                          const next = [...pollOptions];
                          next[idx] = e.target.value;
                          setPollOptions(next);
                        }}
                        placeholder={`Option ${idx + 1}`}
                        className="flex-1 bg-brand-dusk border border-slate-800 rounded-xl px-3 py-1.5 text-xs text-brand-sandstone focus:outline-none focus:border-purple-500"
                      />
                      {pollOptions.length > 2 && (
                        <button
                          type="button"
                          onClick={() => {
                            clearErrorState();
                            setPollOptions(pollOptions.filter((_, i) => i !== idx));
                          }}
                          className="p-1.5 text-brand-sandstone/40 hover:text-rose-400"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                  {pollOptions.length < 5 && (
                    <button
                      type="button"
                      onClick={() => setPollOptions([...pollOptions, ''])}
                      className="text-xs font-bold text-purple-400 hover:text-purple-300 flex items-center gap-1 pt-1"
                    >
                      <Plus className="w-3.5 h-3.5" /> Add Option
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* 2. PRODUCT / STORE PANEL */}
            {mode === 'product' && (
              <div className="p-4 rounded-2xl bg-brand-twilight border border-emerald-500/30 space-y-3 animate-fadeIn">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-emerald-400 flex items-center gap-1.5">
                    <ShoppingBag className="w-4 h-4" /> Feature Marketplace Products
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      clearErrorState();
                      setMode('text');
                    }}
                    className="text-brand-sandstone/40 hover:text-brand-sandstone text-xs flex items-center gap-1 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" /> Close
                  </button>
                </div>

                <ProductTaggingTray
                  selectedProducts={taggedProducts}
                  onTagsChange={(newTags) => {
                    clearErrorState();
                    setTaggedProducts(newTags);
                  }}
                  maxTags={5}
                />
              </div>
            )}

            {/* 3. EVENT PANEL */}
            {mode === 'event' && (
              <EventComposerPanel
                value={eventInput}
                onChange={(val) => {
                  clearErrorState();
                  setEventInput(val);
                }}
                onRemove={() => {
                  clearErrorState();
                  setEventInput({
                    title: '',
                    description: '',
                    event_kind: 'in_person',
                    privacy: 'public',
                    starts_at: '',
                    ends_at: '',
                    venue: '',
                    livestream_url: '',
                    capacity: null,
                  });
                  setMode('text');
                }}
              />
            )}

            {/* 4. FUNDRAISER / RELIEF PANEL */}
            {mode === 'fundraiser' && (
              <ReliefComposerPanel
                value={reliefInput}
                onChange={(val) => {
                  clearErrorState();
                  setReliefInput(val);
                }}
                onRemove={() => {
                  clearErrorState();
                  setReliefInput({
                    title: '',
                    description: '',
                    category: 'hurricane_relief',
                    goal_minor: 10000,
                    currency: 'USD',
                    target_country_iso: 'JAM',
                    disaster_declaration_ref: '',
                    supporting_evidence_urls: [],
                  });
                  setMode('text');
                }}
              />
            )}

            {/* 5. CIVIC ALERT CHECKBOX (Government / Institution accounts) */}
            {(accountType === 'government' || accountType === 'institution') && (
              <div className="flex items-center justify-between p-3 rounded-2xl bg-amber-950/30 border border-brand-goldenHour/30">
                <div className="flex items-center gap-2">
                  <Shield className="w-4 h-4 text-brand-goldenHour" />
                  <div>
                    <p className="text-xs font-bold text-amber-300">Mark as Official Civic Advisory</p>
                    <p className="text-[10px] text-brand-sandstone/60">High priority alert for residents and diaspora</p>
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={isOfficialAlert}
                  onChange={(e) => setIsOfficialAlert(e.target.checked)}
                  className="w-4 h-4 accent-brand-goldenHour rounded cursor-pointer"
                />
              </div>
            )}

            {/* Media Previews Grid with per-media Captions */}
            {mediaList.length > 0 && (
              <div className="space-y-3 p-3 rounded-2xl bg-brand-twilight/80 border border-slate-800">
                <div className="flex items-center justify-between text-xs font-bold text-brand-sandstone/80 px-1">
                  <span>Attached Media ({mediaList.length}/10)</span>
                  {isReel && (
                    <span className="text-[11px] text-amber-300 font-bold flex items-center gap-1">
                      <Film className="w-3.5 h-3.5" /> Vertical Reel Mode
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                  {mediaList.map((item) => (
                    <div
                      key={item.id}
                      className="relative group rounded-xl overflow-hidden bg-brand-dusk border border-slate-800 flex flex-col"
                    >
                      <div className="relative aspect-[4/3] bg-black flex items-center justify-center overflow-hidden">
                        {item.type === 'video' ? (
                          <video src={item.previewUrl} controls className="w-full h-full object-contain" />
                        ) : (
                          <TukubiImage
                            src={item.previewUrl}
                            alt="Preview"
                            fill
                            objectFit="cover"
                            className="w-full h-full"
                          />
                        )}
                        <button
                          type="button"
                          onClick={() => removeMediaItem(item.id)}
                          className="absolute top-2 right-2 p-1.5 rounded-full bg-brand-twilight/90 text-rose-400 hover:text-rose-300 hover:bg-rose-950 border border-rose-500/30 transition-all shadow-md"
                          title="Remove media"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                        <span className="absolute bottom-2 left-2 text-[9px] font-bold px-2 py-0.5 rounded bg-brand-twilight/90 text-slate-300 uppercase">
                          {item.type}
                        </span>
                      </div>

                      <input
                        type="text"
                        value={item.caption || ''}
                        onChange={(e) => updateMediaCaption(item.id, e.target.value)}
                        placeholder="Add media caption..."
                        className="w-full bg-brand-dusk px-3 py-1.5 text-xs text-brand-sandstone placeholder-brand-sandstone/40 border-t border-slate-800 focus:outline-none focus:bg-slate-900"
                      />
                    </div>
                  ))}

                  {mediaList.length < 10 && (
                    <div className="flex flex-col gap-2 justify-center p-3 rounded-xl border border-dashed border-slate-700 hover:border-brand-caribbeanSea/60 transition-all aspect-video">
                      <p className="text-[11px] font-bold text-center text-brand-sandstone/60">Add More Media</p>
                      <div className="flex items-center justify-center gap-2">
                        <button
                          type="button"
                          onClick={() => photoInputRef.current?.click()}
                          className="p-2 rounded-xl bg-brand-dusk hover:bg-slate-800 text-brand-sunriseCoral text-xs font-bold"
                          title="Add Photo"
                        >
                          <ImageIcon className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => videoInputRef.current?.click()}
                          className="p-2 rounded-xl bg-brand-dusk hover:bg-slate-800 text-rose-400 text-xs font-bold"
                          title="Add Video"
                        >
                          <Video className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openCameraFor('photo')}
                          className="p-2 rounded-xl bg-brand-dusk hover:bg-slate-800 text-brand-goldenHour text-xs font-bold"
                          title="Take Photo"
                        >
                          <Camera className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Tagged Products Preview Chips */}
            {taggedProducts.length > 0 && (
              <div className="p-3 rounded-2xl bg-emerald-950/20 border border-emerald-500/30 space-y-2">
                <div className="flex items-center justify-between text-xs font-bold text-emerald-400 px-1">
                  <span className="flex items-center gap-1.5">
                    <ShoppingBag className="w-3.5 h-3.5" /> Tagged Caribbean Products ({taggedProducts.length}/5)
                  </span>
                  {mode !== 'product' && (
                    <button
                      type="button"
                      onClick={() => setMode('product')}
                      className="text-[11px] text-emerald-400 hover:text-emerald-300 font-semibold underline"
                    >
                      Edit Tags
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  {taggedProducts.map((prod) => (
                    <div
                      key={prod.id}
                      className="inline-flex items-center gap-2 pl-2.5 pr-1.5 py-1 rounded-xl bg-brand-dusk border border-emerald-500/40 text-xs text-brand-sandstone shadow-sm"
                    >
                      <span className="font-semibold">{prod.title}</span>
                      <span className="text-emerald-400 font-bold">
                        {formatProductPrice(prod.priceMinor, prod.currency || 'USD')}
                      </span>
                      <button
                        type="button"
                        aria-label={`Remove ${prod.title}`}
                        onClick={() => setTaggedProducts((prev) => prev.filter((p) => p.id !== prod.id))}
                        className="p-1 rounded-lg hover:bg-white/10 text-brand-sandstone/60 hover:text-rose-400 transition-colors"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Attached Event Preview Badge */}
            {eventInput.title?.trim() && (
              <div className="p-3 rounded-2xl bg-amber-950/20 border border-brand-goldenHour/30 space-y-2">
                <div className="flex items-center justify-between text-xs font-bold text-brand-goldenHour px-1">
                  <span className="flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5" /> Attached Event Preview
                  </span>
                  {mode !== 'event' && (
                    <button
                      type="button"
                      onClick={() => setMode('event')}
                      className="text-[11px] text-brand-goldenHour hover:underline font-semibold"
                    >
                      Edit Event
                    </button>
                  )}
                </div>
                <div className="inline-flex items-center gap-2 pl-2.5 pr-1.5 py-1.5 rounded-xl bg-brand-dusk border border-brand-goldenHour/40 text-xs text-brand-sandstone shadow-sm">
                  <span className="font-semibold text-brand-goldenHour">{eventInput.title}</span>
                  <span className="text-[11px] text-brand-sandstone/60">
                    {eventInput.starts_at ? new Date(eventInput.starts_at).toLocaleDateString() : 'Date TBD'} • {eventInput.event_kind}
                  </span>
                  <button
                    type="button"
                    aria-label="Remove attached event"
                    onClick={() =>
                      setEventInput({
                        title: '',
                        description: '',
                        event_kind: 'in_person',
                        privacy: 'public',
                        starts_at: '',
                        ends_at: '',
                        venue: '',
                        livestream_url: '',
                        capacity: null,
                      })
                    }
                    className="p-1 rounded-lg hover:bg-white/10 text-brand-sandstone/60 hover:text-rose-400 transition-colors"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

            {/* Attached Relief Campaign Preview Badge */}
            {reliefInput.title?.trim() && (
              <div className="p-3 rounded-2xl bg-rose-950/20 border border-rose-500/30 space-y-2">
                <div className="flex items-center justify-between text-xs font-bold text-rose-400 px-1">
                  <span className="flex items-center gap-1.5">
                    <HeartHandshake className="w-3.5 h-3.5" /> Attached Relief Campaign Preview
                  </span>
                  {mode !== 'fundraiser' && (
                    <button
                      type="button"
                      onClick={() => setMode('fundraiser')}
                      className="text-[11px] text-rose-400 hover:underline font-semibold"
                    >
                      Edit Campaign
                    </button>
                  )}
                </div>
                <div className="inline-flex items-center gap-2 pl-2.5 pr-1.5 py-1.5 rounded-xl bg-brand-dusk border border-rose-500/40 text-xs text-brand-sandstone shadow-sm">
                  <span className="font-semibold text-rose-300">{reliefInput.title}</span>
                  <span className="text-[11px] px-2 py-0.5 rounded bg-rose-500/10 text-rose-300 border border-rose-500/30 font-medium">
                    ${Math.round((reliefInput.goal_minor || 0) / 100).toLocaleString()} {reliefInput.currency || 'USD'}
                  </span>
                  <span className="text-[10px] text-brand-sandstone/60">
                    {RELIEF_CATEGORY_METADATA[reliefInput.category]?.protocol || reliefInput.category}
                  </span>
                  <button
                    type="button"
                    aria-label="Remove attached relief campaign"
                    onClick={() =>
                      setReliefInput({
                        title: '',
                        description: '',
                        category: 'hurricane_relief',
                        goal_minor: 10000,
                        currency: 'USD',
                        target_country_iso: 'JAM',
                        disaster_declaration_ref: '',
                        supporting_evidence_urls: [],
                      })
                    }
                    className="p-1 rounded-lg hover:bg-white/10 text-brand-sandstone/60 hover:text-rose-400 transition-colors"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

            {/* Error or Progress Notice */}
            {uploadProgressText && (
              <div className="p-3 rounded-2xl bg-sky-950/40 border border-brand-caribbeanSea/30 text-brand-caribbeanSea text-xs font-bold flex items-center gap-2 animate-pulse">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>{uploadProgressText}</span>
              </div>
            )}
            {errorMessage && (
              <div className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs font-semibold flex items-start justify-between gap-3 animate-fadeIn">
                <div className="flex items-start gap-2.5">
                  <AlertCircle className="w-4 h-4 text-rose-400 flex-shrink-0 mt-0.5" />
                  <div>
                    <p>{errorMessage}</p>
                    {failureInfo?.correlationId && (
                      <p className="text-[10px] text-white/40 font-mono mt-0.5">Reference: {failureInfo.correlationId}</p>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {failureInfo?.isRetryable && (
                    <button
                      type="button"
                      onClick={(e) => handlePublish(e)}
                      className="px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-white font-bold text-xs transition-colors cursor-pointer"
                    >
                      Retry
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={clearErrorState}
                    aria-label="Dismiss error"
                    className="p-1 rounded-lg hover:bg-white/10 text-white/60 hover:text-white transition-colors cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

            {/* Action Bar Footer (All options directly clickable) */}
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-3 md:pt-4 border-t border-slate-800/80">
              {/* Attachment Mode Switchers */}
              <div className="flex items-center gap-1.5 md:gap-2 overflow-x-auto w-full sm:w-auto pb-1 sm:pb-0 scrollbar-none">
                {/* Media */}
                <button
                  type="button"
                  onClick={() => photoInputRef.current?.click()}
                  title="Add Photos from Device"
                  aria-label="Add Photo"
                  className={`p-2.5 md:px-3.5 md:py-2.5 rounded-xl text-xs md:text-sm font-semibold flex items-center gap-1.5 md:gap-2 min-h-[44px] min-w-[44px] justify-center transition-all ${
                    mediaList.length > 0
                      ? 'bg-brand-sunriseCoral/20 text-brand-sunriseCoral border border-brand-sunriseCoral/30'
                      : 'text-brand-sandstone/70 hover:text-brand-sunriseCoral hover:bg-brand-twilight'
                  }`}
                >
                  <ImageIcon className="w-4 h-4 md:w-5 md:h-5 text-brand-sunriseCoral" />
                  <span className="hidden md:inline">Photo</span>
                </button>

                {/* Video */}
                <button
                  type="button"
                  onClick={() => videoInputRef.current?.click()}
                  title="Add Video from Device"
                  aria-label="Add Video"
                  className="p-2.5 md:px-3.5 md:py-2.5 rounded-xl text-xs md:text-sm font-semibold flex items-center gap-1.5 md:gap-2 min-h-[44px] min-w-[44px] justify-center transition-all text-brand-sandstone/70 hover:text-rose-400 hover:bg-brand-twilight"
                >
                  <Video className="w-4 h-4 md:w-5 md:h-5 text-rose-400" />
                  <span className="hidden md:inline">Video</span>
                </button>

                {/* Reel */}
                <button
                  type="button"
                  onClick={() => {
                    setIsReel(true);
                    setMode('reel');
                    reelInputRef.current?.click();
                  }}
                  title="Upload Short Vertical Reel"
                  aria-label="Upload Reel"
                  className={`p-2.5 md:px-3.5 md:py-2.5 rounded-xl text-xs md:text-sm font-semibold flex items-center gap-1.5 md:gap-2 min-h-[44px] min-w-[44px] justify-center transition-all ${
                    isReel
                      ? 'bg-brand-goldenHour/20 text-amber-300 border border-brand-goldenHour/30'
                      : 'text-brand-sandstone/70 hover:text-amber-300 hover:bg-brand-twilight'
                  }`}
                >
                  <Film className="w-4 h-4 md:w-5 md:h-5 text-brand-goldenHour" />
                  <span className="hidden md:inline">Reel</span>
                </button>

                {/* Live Camera */}
                <button
                  type="button"
                  onClick={() => openCameraFor('photo')}
                  title="Capture from Camera"
                  aria-label="Capture from Camera"
                  className="p-2.5 md:px-3.5 md:py-2.5 rounded-xl text-xs md:text-sm font-semibold flex items-center gap-1.5 md:gap-2 min-h-[44px] min-w-[44px] justify-center transition-all text-brand-sandstone/70 hover:text-brand-caribbeanSea hover:bg-brand-twilight"
                >
                  <Camera className="w-4 h-4 md:w-5 md:h-5 text-brand-caribbeanSea" />
                  <span className="hidden lg:inline">Camera</span>
                </button>

                {/* Poll */}
                <button
                  type="button"
                  onClick={() => setMode(mode === 'poll' ? 'text' : 'poll')}
                  title="Create Interactive Poll"
                  aria-label="Create Interactive Poll"
                  className={`p-2.5 md:px-3.5 md:py-2.5 rounded-xl text-xs md:text-sm font-semibold flex items-center gap-1.5 md:gap-2 min-h-[44px] min-w-[44px] justify-center transition-all ${
                    mode === 'poll'
                      ? 'bg-purple-500/20 text-purple-400 border border-purple-500/30'
                      : 'text-brand-sandstone/70 hover:text-purple-400 hover:bg-brand-twilight'
                  }`}
                >
                  <BarChart2 className="w-4 h-4 md:w-5 md:h-5 text-purple-400" />
                  <span className="hidden md:inline">Poll</span>
                </button>

                {/* Store */}
                <button
                  type="button"
                  onClick={() => setMode(mode === 'product' ? 'text' : 'product')}
                  title="Feature a Store Product"
                  aria-label="Feature a Store Product"
                  className={`p-2.5 md:px-3.5 md:py-2.5 rounded-xl text-xs md:text-sm font-semibold flex items-center gap-1.5 md:gap-2 min-h-[44px] min-w-[44px] justify-center transition-all ${
                    mode === 'product'
                      ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                      : 'text-brand-sandstone/70 hover:text-emerald-400 hover:bg-brand-twilight'
                  }`}
                >
                  <ShoppingBag className="w-4 h-4 md:w-5 md:h-5 text-emerald-400" />
                  <span className="hidden md:inline">Store</span>
                </button>

                {/* Event */}
                <button
                  type="button"
                  onClick={() => setMode(mode === 'event' ? 'text' : 'event')}
                  title="Attach Upcoming Event"
                  aria-label="Attach Upcoming Event"
                  className={`p-2.5 md:px-3.5 md:py-2.5 rounded-xl text-xs md:text-sm font-semibold flex items-center gap-1.5 md:gap-2 min-h-[44px] min-w-[44px] justify-center transition-all ${
                    mode === 'event'
                      ? 'bg-yellow-500/20 text-yellow-400 border border-yellow-500/30'
                      : 'text-brand-sandstone/70 hover:text-yellow-400 hover:bg-brand-twilight'
                  }`}
                >
                  <Calendar className="w-4 h-4 md:w-5 md:h-5 text-yellow-400" />
                  <span className="hidden md:inline">Event</span>
                </button>

                {/* Fundraiser */}
                <button
                  type="button"
                  onClick={() => setMode(mode === 'fundraiser' ? 'text' : 'fundraiser')}
                  title="Launch Community Relief Fundraiser"
                  aria-label="Launch Community Relief Fundraiser"
                  className={`p-2.5 md:px-3.5 md:py-2.5 rounded-xl text-xs md:text-sm font-semibold flex items-center gap-1.5 md:gap-2 min-h-[44px] min-w-[44px] justify-center transition-all ${
                    mode === 'fundraiser'
                      ? 'bg-rose-500/20 text-rose-400 border border-rose-500/30'
                      : 'text-brand-sandstone/70 hover:text-rose-400 hover:bg-brand-twilight'
                  }`}
                >
                  <HeartHandshake className="w-4 h-4 md:w-5 md:h-5 text-rose-400" />
                  <span className="hidden md:inline">Relief</span>
                </button>

                {/* Emoji Picker */}
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setIsEmojiPickerOpen(!isEmojiPickerOpen)}
                    title="Insert Emojis"
                    aria-label="Insert Emojis"
                    className={`p-2.5 md:px-3.5 md:py-2.5 rounded-xl text-xs md:text-sm font-semibold flex items-center gap-1.5 md:gap-2 min-h-[44px] min-w-[44px] justify-center transition-all ${
                      isEmojiPickerOpen
                        ? 'bg-amber-400/20 text-amber-300 border border-amber-400/30'
                        : 'text-brand-sandstone/70 hover:text-amber-300 hover:bg-brand-twilight'
                    }`}
                  >
                    <Smile className="w-4 h-4 md:w-5 md:h-5 text-amber-400" />
                    <span className="hidden sm:inline">Emoji</span>
                  </button>

                  <EmojiPickerPopover
                    isOpen={isEmojiPickerOpen}
                    onClose={() => setIsEmojiPickerOpen(false)}
                    onSelectEmoji={(emoji) => {
                      setContent((prev) => prev + emoji);
                      clearErrorState();
                    }}
                    position="top"
                  />
                </div>

                {/* AI Captions */}
                <div className="relative">
                  <button
                    type="button"
                    onClick={handleGenerateCaptions}
                    disabled={isGeneratingCaptions}
                    title="Generate Captions with AI"
                    aria-label="Generate Captions with AI"
                    className="p-2.5 md:px-3.5 md:py-2.5 rounded-xl text-xs md:text-sm font-semibold flex items-center gap-1.5 md:gap-2 min-h-[44px] min-w-[44px] justify-center transition-all text-brand-goldenHour bg-brand-goldenHour/10 border border-brand-goldenHour/30 hover:bg-brand-goldenHour/20 disabled:opacity-50"
                  >
                    {isGeneratingCaptions ? <Loader2 className="w-4 h-4 md:w-5 md:h-5 text-brand-goldenHour animate-spin" /> : <Sparkles className="w-4 h-4 md:w-5 md:h-5 text-brand-goldenHour" />}
                    <span className="hidden lg:inline">✨ AI</span>
                  </button>
                  {aiTooltip && (
                    <div className="absolute bottom-full mb-2 bg-black text-white text-xs p-2 rounded w-48 shadow-lg">
                      {aiTooltip}
                    </div>
                  )}
                </div>

                {/* Hashtags */}
                <button
                  type="button"
                  onClick={handleGenerateHashtags}
                  disabled={isGeneratingHashtags}
                  title="Generate Hashtags with AI"
                  aria-label="Generate Hashtags with AI"
                  className="p-2.5 md:px-3.5 md:py-2.5 rounded-xl text-xs md:text-sm font-semibold flex items-center gap-1.5 md:gap-2 min-h-[44px] min-w-[44px] justify-center transition-all text-brand-caribbeanSea bg-brand-caribbeanSea/10 border border-brand-caribbeanSea/30 hover:bg-brand-caribbeanSea/20 disabled:opacity-50"
                >
                  {isGeneratingHashtags ? <Loader2 className="w-4 h-4 md:w-5 md:h-5 text-brand-caribbeanSea animate-spin" /> : <Hash className="w-4 h-4 md:w-5 md:h-5 text-brand-caribbeanSea" />}
                  <span className="hidden lg:inline"># Hashtags</span>
                </button>
              </div>

              {/* AI Suggestions Display */}
              {(captionSuggestions.length > 0 || hashtagSuggestions.length > 0) && (
                <div className="w-full bg-brand-twilight/50 border border-slate-700/50 rounded-xl p-3 mt-3 animate-fadeIn text-xs md:text-sm space-y-2">
                  {captionSuggestions.length > 0 && (
                    <div className="space-y-1">
                      <p className="text-brand-sandstone/70 font-bold mb-1">Select an AI Caption to append:</p>
                      {captionSuggestions.map((cap, i) => (
                        <button
                          key={i}
                          type="button"
                          onClick={() => {
                            setContent(prev => prev.trim() ? prev + '\n\n' + cap : cap);
                            clearErrorState();
                            setCaptionSuggestions([]);
                          }}
                          className="block w-full text-left p-2 rounded bg-black/30 hover:bg-brand-caribbeanSea/20 border border-transparent hover:border-brand-caribbeanSea/40 transition-colors text-slate-300"
                        >
                          {cap}
                        </button>
                      ))}
                      <button type="button" onClick={() => setCaptionSuggestions([])} className="text-brand-sandstone/50 hover:text-white mt-1 underline">Cancel</button>
                    </div>
                  )}

                  {hashtagSuggestions.length > 0 && (
                    <div>
                      <p className="text-brand-sandstone/70 font-bold mb-1">Click hashtags to append:</p>
                      <div className="flex flex-wrap gap-1.5">
                        {hashtagSuggestions.map((tag, i) => (
                          <button
                            key={i}
                            type="button"
                            onClick={() => {
                              setContent(prev => prev.trim() ? prev + ' ' + tag : tag);
                              clearErrorState();
                            }}
                            className="px-2 py-1 rounded-full bg-brand-caribbeanSea/10 hover:bg-brand-caribbeanSea/30 border border-brand-caribbeanSea/40 text-brand-caribbeanSea transition-colors"
                          >
                            {tag}
                          </button>
                        ))}
                      </div>
                      <button type="button" onClick={() => setHashtagSuggestions([])} className="text-brand-sandstone/50 hover:text-white mt-1 underline block">Done</button>
                    </div>
                  )}
                </div>
              )}

              {isBannedTester && (
                <div className="w-full p-3 bg-rose-950/80 border border-rose-500/50 rounded-2xl text-rose-200 text-xs font-bold flex items-center gap-2">
                  <span>⚠️ Test accounts (Bravo Tester / Alpha Tester) are strictly prohibited from publishing on TUKUBI.</span>
                </div>
              )}

              {/* Submit / Action Buttons */}
              <div className="flex items-center gap-2 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={handleDiscardDraft}
                  disabled={postingState === 'uploading' || postingState === 'publishing' || isPublishingRef.current}
                  className="w-full sm:w-auto px-4 py-2.5 md:py-3 min-h-[44px] md:min-h-[48px] rounded-2xl text-xs md:text-sm font-semibold text-brand-sandstone/70 hover:text-white hover:bg-white/10 transition-colors border border-white/10 flex items-center justify-center cursor-pointer disabled:opacity-50"
                >
                  Discard
                </button>
                <button
                  type="submit"
                  disabled={
                    postingState === 'uploading' ||
                    postingState === 'publishing' ||
                    isPublishingRef.current ||
                    isBannedTester ||
                    (!content.trim() &&
                      mediaList.length === 0 &&
                      resolvedLinkPreviews.length === 0 &&
                      !pollQuestion.trim() &&
                      taggedProducts.length === 0 &&
                      !(mode === 'event' && eventInput.title?.trim()) &&
                      !(mode === 'fundraiser' && reliefInput.title?.trim()))
                  }
                  className="w-full sm:w-auto bg-gradient-to-r from-brand-caribbeanSea via-brand-sunriseCoral to-brand-goldenHour hover:opacity-95 disabled:opacity-40 text-slate-950 font-black px-6 md:px-8 py-2.5 md:py-3 min-h-[44px] md:min-h-[48px] rounded-2xl text-xs md:text-sm flex items-center justify-center gap-2 transition-all shadow-lg shadow-brand-caribbeanSea/20 cursor-pointer"
                >
                  {postingState === 'uploading' || postingState === 'publishing' ? (
                    <>
                      <Loader2 className="w-4 h-4 md:w-5 md:h-5 animate-spin text-slate-950" />
                      <span>{uploadProgressText || (scheduledAt ? 'Scheduling...' : 'Publishing...')}</span>
                    </>
                  ) : (
                    <>
                      <Send className="w-3.5 h-3.5 md:w-4 md:h-4" />
                      <span>{scheduledAt ? 'Schedule' : 'Post'}</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Success Notification */}
            {successMessage && (
              <div className="p-3 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs font-bold flex items-center gap-2 animate-fadeIn">
                <CheckCircle className="w-4 h-4 text-emerald-400 flex-shrink-0" />
                <span>{successMessage}</span>
              </div>
            )}
          </form>
        )}
      </div>
    </>
  );
}
