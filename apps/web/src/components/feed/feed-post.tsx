'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  Heart,
  Repeat,
  MessageCircle,
  Share2,
  Wallet,
  Sparkles,
  Send,
  Loader2,
  Globe,
  MoreHorizontal,
  Trash2,
  Flag,
  Bookmark,
  Link2,
  X,
  AlertCircle,
  Pin,
  Smile,
  MessageSquare,
  Star,
  EyeOff,
  ThumbsDown,
  Edit3,
  Megaphone,
  Building2,
} from 'lucide-react';
import UserAvatar from '../user-avatar';
import BlueStarBadge from '../blue-star-badge';
import OfficialBadge from '../official/official-badge';
import ReactionPicker, { type ReactionType } from '../reactions/reaction-picker';
import EmojiPickerPopover from '../emoji/emoji-picker-popover';
import { createSupabaseBrowserClient } from '../../lib/supabase/browser';
import { hidePostAction, unhidePostAction, updatePostAction, togglePinPostAction } from '../../lib/social/actions';
import TukubiImage from '../ui/tukubi-image';
import TukubiVideoPlayer from '../media/tukubi-video-player';
import TukubiGallery from '../media/tukubi-gallery';
import MultiLinkContainer from '../media/multi-link-container';
import UniversalContentCard from '../media/universal-content-card';
import ShoppablePostWidget from '../shoppable-post-widget';
import InteractivePollWidget from '../polls/interactive-poll-widget';
import QuotePostCard from './quote-post-card';
import { useTranslation, LOCALE_DETAILS, LOCALES, type Locale } from '@caribbean/localization';
import type { FeedPostData } from '../feed-stream';

export interface FeedPostProps {
  post: FeedPostData;
  currentUserId?: string;
  isSaved?: boolean;
  onSavePost: (postId: string) => void;
  onToggleReaction: (postId: string, type: ReactionType) => void;
  currentReaction?: ReactionType | null;
  likeCount?: number;
  onReactWithEmoji?: (postId: string, emoji: string) => void;
  customEmojiList?: Array<{ emoji: string; count: number; users: string[] }>;
  onShare: (post: FeedPostData) => void;
  onRepost?: (post: FeedPostData) => void;
  onQuotePost?: (post: FeedPostData) => void;
  onDeletePost: (postId: string) => void;
  onReportPost: (postId: string) => void;
  onTipCreator: (target: { name: string; handle: string; creatorId?: string }) => void;
  onHidePost?: (postId: string, reason: 'hide' | 'not_interested') => void;
  onUnhidePost?: (postId: string) => void;
  onTogglePin?: (postId: string, isPinned: boolean) => void;

  // Comments
  isCommentsExpanded?: boolean;
  onToggleComments: (postId: string) => void;
  commentList?: any[];
  commentInput?: string;
  onCommentInputChange: (postId: string, text: string) => void;
  onSubmitComment: (e: React.FormEvent, postId: string) => void;
  isSubmittingComment?: boolean;
  onDeleteComment: (commentId: string, postId: string) => void;
  replyingTo?: { commentId: string; authorName: string } | null;
  onSetReplyingTo: (postId: string, target: { commentId: string; authorName: string } | null) => void;

  // Translation
  translation?: {
    translatedText?: string | null;
    sourceLang?: string;
    targetLang?: Locale;
    isTranslating?: boolean;
    isShowingOriginal?: boolean;
    error?: string | null;
  };
  onTranslatePost: (postId: string, content: string, targetLang: Locale) => void;
  onToggleOriginalTranslation: (postId: string) => void;
}

function CommentLinkPreview({ text }: { text: string }) {
  const [preview, setPreview] = React.useState<any>(null);

  React.useEffect(() => {
    if (!text) return;
    const urls = text.match(/(?:https?:\/\/|www\.)[^\s<>"'{}|\\^`\[\]]+/gi);
    if (!urls || urls.length === 0) return;
    const targetUrl = urls[0].startsWith('www.') ? `https://${urls[0]}` : urls[0];

    let isMounted = true;
    fetch('/api/v1/media/resolve-url', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: targetUrl }),
    })
      .then((res) => res.json())
      .then((data) => {
        if (isMounted && data?.metadata && data.metadata.status !== 'failed') {
          setPreview(data.metadata);
        }
      })
      .catch(() => {});

    return () => {
      isMounted = false;
    };
  }, [text]);

  if (!preview) return null;
  return <UniversalContentCard metadata={preview} compact className="mt-2" />;
}

export default function FeedPost({
  post,
  currentUserId,
  isSaved = false,
  onSavePost,
  onToggleReaction,
  currentReaction = null,
  likeCount = post.likes,
  onReactWithEmoji,
  customEmojiList = [],
  onShare,
  onRepost,
  onDeletePost,
  onReportPost,
  onTipCreator,
  onHidePost,
  onUnhidePost,
  onTogglePin,

  // Comments
  isCommentsExpanded = false,
  onToggleComments,
  commentList = [],
  commentInput = '',
  onCommentInputChange,
  onSubmitComment,
  isSubmittingComment = false,
  onDeleteComment,
  replyingTo = null,
  onSetReplyingTo,

  // Translation
  translation,
  onTranslatePost,
  onToggleOriginalTranslation,
}: FeedPostProps) {
  const { t, locale } = useTranslation();
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [openUpward, setOpenUpward] = useState(false);
  const menuRef = React.useRef<HTMLDivElement>(null);

  // ── Mobile Double-Tap to Like Gesture ──
  const [showHeartBurst, setShowHeartBurst] = useState(false);
  const lastTapRef = React.useRef<number>(0);

  const handleMediaDoubleTap = () => {
    const now = Date.now();
    if (now - lastTapRef.current < 320) {
      if (currentReaction !== 'like') {
        onToggleReaction(post.id, 'like');
      }
      setShowHeartBurst(true);
      if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
        try {
          navigator.vibrate?.(15);
        } catch {
          // ignore vibrate on unsupported environments
        }
      }
      setTimeout(() => setShowHeartBurst(false), 800);
      lastTapRef.current = 0;
    } else {
      lastTapRef.current = now;
    }
  };

  React.useEffect(() => {
    if (!isMenuOpen) return;
    function handleClickOutside(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setIsMenuOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setIsMenuOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isMenuOpen]);

  const handleToggleMenu = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!isMenuOpen && menuRef.current) {
      const rect = menuRef.current.getBoundingClientRect();
      const spaceBelow = window.innerHeight - rect.bottom;
      if (spaceBelow < 420 && rect.top > spaceBelow) {
        setOpenUpward(true);
      } else {
        setOpenUpward(false);
      }
    }
    setIsMenuOpen((prev) => !prev);
  };
  const [isEmojiPickerOpen, setIsEmojiPickerOpen] = useState(false);
  const [isCommentEmojiPickerOpen, setIsCommentEmojiPickerOpen] = useState(false);
  const [isHidden, setIsHidden] = useState(false);
  const [isNotInterested, setIsNotInterested] = useState(false);
  const [isFavorite, setIsFavorite] = useState(Boolean(post.isAuthorFavorited));
  const [isPinned, setIsPinned] = useState(Boolean(post.isPinned));
  const [isTogglingPin, setIsTogglingPin] = useState(false);

  const isAuthor = Boolean(currentUserId && (post.authorId === currentUserId || (post as any).createdByUserId === currentUserId));
  const rootComments = commentList.filter((c) => !c.parent_id);

  const handlePinToggle = async () => {
    if (isTogglingPin) return;
    const targetState = !isPinned;
    setIsPinned(targetState);
    setIsTogglingPin(true);
    setIsMenuOpen(false);

    try {
      if (onTogglePin) {
        onTogglePin(post.id, targetState);
      } else {
        const res = await togglePinPostAction(post.id, targetState);
        if (!res.success) {
          setIsPinned(!targetState);
        }
      }
    } catch {
      setIsPinned(!targetState);
    } finally {
      setIsTogglingPin(false);
    }
  };

  const [isEditing, setIsEditing] = useState(false);
  const [editedContent, setEditedContent] = useState(post.content || '');
  const [displayedContent, setDisplayedContent] = useState(post.content || '');
  const [isSubmittingEdit, setIsSubmittingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  const handleSaveEdit = async () => {
    if (isSubmittingEdit) return;
    setIsSubmittingEdit(true);
    setEditError(null);
    try {
      const res = await updatePostAction(post.id, { content: editedContent });
      if (res.error) {
        setEditError(res.error);
      } else {
        setDisplayedContent(editedContent);
        setIsEditing(false);
      }
    } catch (err: any) {
      setEditError(err?.message || 'Failed to update post');
    } finally {
      setIsSubmittingEdit(false);
    }
  };

  if (isHidden) {
    return (
      <div className="glass rounded-2xl p-4 text-center text-xs text-brand-sandstone/60 border border-white/5 flex items-center justify-between animate-fadeIn">
        <span>Post hidden from your feed.</span>
        <button
          type="button"
          onClick={async () => {
            setIsHidden(false);
            if (onUnhidePost) {
              onUnhidePost(post.id);
            } else {
              await unhidePostAction(post.id);
            }
          }}
          className="text-brand-caribbeanSea font-bold hover:underline"
        >
          Undo
        </button>
      </div>
    );
  }

  if (isNotInterested) {
    return (
      <div className="glass rounded-2xl p-4 text-center text-xs text-brand-sandstone/60 border border-white/5 flex items-center justify-between animate-fadeIn">
        <span>Thanks for your feedback. We will show fewer posts like this.</span>
        <button
          type="button"
          onClick={async () => {
            setIsNotInterested(false);
            if (onUnhidePost) {
              onUnhidePost(post.id);
            } else {
              await unhidePostAction(post.id);
            }
          }}
          className="text-brand-goldenHour font-bold hover:underline"
        >
          Undo
        </button>
      </div>
    );
  }

  const isPage = post.publisherType === 'page';
  const isOfficialPost = post.isOfficial || post.publisherType === 'official';
  const authorHref = isPage
    ? `/pages/${post.pageSlug || post.handle || post.pageId}`
    : isOfficialPost
    ? `/profile/${post.handle || 'tukubi'}`
    : `/profile/${post.handle}`;

  return (
    <article
      id={post.id}
      aria-label={`Post by ${post.author}`}
      className={`tk-panel p-4 sm:p-5 md:p-6 space-y-3 sm:space-y-4 hover:border-white/[0.14] transition-colors duration-200 relative group ${
        isMenuOpen ? 'z-40' : 'z-0'
      }`}
    >
      {/* (Specular light line retired in Midnight Reef — panels use an inset hairline) */}

      {/* ────────────────────────────────────────────────────────── */}
      {/* 1. POST HEADER (Compact 2-Line Editorial Hierarchy)       */}
      {/* ────────────────────────────────────────────────────────── */}
      <div className="flex items-start justify-between gap-2.5">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            href={authorHref}
            className="hover:scale-105 transition-transform shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-caribbeanSea rounded-2xl"
            aria-label={`View ${isPage ? 'page' : 'profile'} for ${post.author}`}
          >
            <UserAvatar
              src={post.avatarUrl}
              name={post.author}
              size="md"
            />
          </Link>

          <div className="min-w-0 space-y-0.5">
            {/* Line 1: Author Name · Time + Badges */}
            <div className="flex items-center gap-1.5 min-w-0 flex-wrap leading-tight">
              <Link
                href={authorHref}
                className="font-semibold text-[14.5px] sm:text-[15px] text-[#F8FAFC] hover:underline decoration-white/30 underline-offset-2 truncate"
              >
                {post.author}
              </Link>
              <span className="text-white/30 text-xs select-none">·</span>
              <span className="text-xs text-[#94A3B8] shrink-0">{post.time}</span>

              {isOfficialPost ? (
                <OfficialBadge
                  size="xs"
                  showLabel={true}
                  label={post.handle.toLowerCase() === 'tukubi' ? 'Official TUKUBI' : 'Official'}
                />
              ) : isPage ? (
                <>
                  <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-[#0EA5E9] bg-[#0EA5E9]/10 px-2 py-0.5 rounded-full border border-[#0EA5E9]/20 shrink-0">
                    <Building2 className="w-3 h-3" />
                    Page
                  </span>
                  {post.verified && <BlueStarBadge size="xs" category="business" />}
                </>
              ) : post.verified ? (
                <BlueStarBadge size="xs" />
              ) : null}

              {isPinned && (
                <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-[#00C2A8] bg-[#00C2A8]/12 px-2 py-0.5 rounded-full border border-[#00C2A8]/25 shrink-0">
                  <Pin className="w-3 h-3" />
                  Pinned
                </span>
              )}
            </div>

            {/* Line 2: Territory Context / Location Pill with Globe Icon */}
            <div className="flex items-center gap-1.5 text-[12px] text-[#94A3B8] leading-tight">
              {post.location ? (
                <span className="inline-flex items-center gap-1 text-[#94A3B8] truncate">
                  <span className="truncate">{post.location}</span>
                  <Globe className="w-3 h-3 text-[#00C2A8] shrink-0" aria-hidden="true" />
                </span>
              ) : post.communityName ? (
                <Link
                  href={`/communities/${post.communitySlug || post.communityId}`}
                  className="font-semibold text-[#00C2A8] hover:underline truncate"
                >
                  {post.communityName}
                </Link>
              ) : (
                <span className="inline-flex items-center gap-1 text-[#94A3B8] truncate">
                  <span>@{post.handle}</span>
                  <span className="text-white/20">·</span>
                  <span>Caribbean</span>
                  <Globe className="w-3 h-3 text-[#00C2A8] shrink-0" aria-hidden="true" />
                </span>
              )}

              {post.officialContentType && (
                <>
                  <span className="text-white/25">·</span>
                  <span className="text-[10.5px] font-semibold text-[#0EA5E9] capitalize px-1.5 py-0.5 rounded bg-[#0EA5E9]/10 border border-[#0EA5E9]/20">
                    {post.officialContentType.replace('_', ' ')}
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Right Header Options */}
        <div ref={menuRef} className="flex items-center gap-2 relative shrink-0">
          {post.tag && (
            <Link
              href={`/explore?q=${encodeURIComponent(post.tag.replace('#', ''))}`}
              className="text-[11px] sm:text-xs font-black px-2.5 sm:px-3 py-1 rounded-full bg-brand-caribbeanSea/10 hover:bg-brand-caribbeanSea/20 text-brand-caribbeanSea border border-brand-caribbeanSea/20 transition-colors hidden sm:inline-block"
            >
              {post.tag}
            </Link>
          )}

          {/* Contextual Kebab Menu Button */}
          <button
            type="button"
            aria-label="Post options"
            aria-expanded={isMenuOpen}
            onClick={handleToggleMenu}
            className="p-2 rounded-full text-brand-sandstone/60 hover:text-brand-sandstone hover:bg-white/10 transition-colors min-w-[44px] min-h-[44px] flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-caribbeanSea"
          >
            <MoreHorizontal className="w-5 h-5" />
          </button>

          {/* Dropdown Menu */}
          {isMenuOpen && (
            <div
              className={`absolute right-0 ${
                openUpward ? 'bottom-12' : 'top-12'
              } z-50 w-56 sm:w-60 rounded-xl bg-[#0B1424]/95 backdrop-blur-2xl border border-white/[0.08] shadow-panel-lg p-1.5 space-y-1 animate-fadeIn text-xs sm:text-sm max-h-[min(480px,80vh)] overflow-y-auto overscroll-contain scrollbar-thin`}
            >
              <button
                type="button"
                onClick={() => {
                  onShare(post);
                  setIsMenuOpen(false);
                }}
                className="w-full text-left px-3 py-2.5 rounded-xl text-slate-200 hover:bg-white/10 flex items-center gap-2.5 font-semibold transition-colors min-h-[40px]"
              >
                <Link2 className="w-4 h-4 text-brand-caribbeanSea" />
                <span>Share / Copy Link</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onSavePost(post.id);
                  setIsMenuOpen(false);
                }}
                className="w-full text-left px-3 py-2.5 rounded-xl text-slate-200 hover:bg-white/10 flex items-center gap-2.5 font-semibold transition-colors min-h-[40px]"
              >
                <Bookmark className={`w-4 h-4 ${isSaved ? 'fill-brand-caribbeanSea text-brand-caribbeanSea' : 'text-slate-400'}`} />
                <span>{isSaved ? 'Remove Bookmark' : 'Save Post'}</span>
              </button>

              <button
                type="button"
                onClick={async () => {
                  setIsFavorite(!isFavorite);
                  setIsMenuOpen(false);
                  try {
                    const supabase = createSupabaseBrowserClient();
                    if (supabase && currentUserId) {
                      await supabase.rpc('toggle_favorite', {
                        p_target_id: post.authorId,
                        p_target_type: 'creator',
                      });
                    }
                  } catch {}
                }}
                className="w-full text-left px-3 py-2.5 rounded-xl text-slate-200 hover:bg-white/10 flex items-center gap-2.5 font-semibold transition-colors min-h-[40px]"
              >
                <Star className={`w-4 h-4 ${isFavorite ? 'fill-brand-goldenHour text-brand-goldenHour' : 'text-slate-400'}`} />
                <span>{isFavorite ? 'Remove from Favorites' : 'Add Author to Favorites'}</span>
              </button>

              <button
                type="button"
                onClick={async () => {
                  setIsHidden(true);
                  setIsMenuOpen(false);
                  if (onHidePost) {
                    onHidePost(post.id, 'hide');
                  } else {
                    await hidePostAction(post.id, 'hide');
                  }
                }}
                className="w-full text-left px-3 py-2.5 rounded-xl text-slate-200 hover:bg-white/10 flex items-center gap-2.5 font-semibold transition-colors min-h-[40px]"
              >
                <EyeOff className="w-4 h-4 text-slate-400" />
                <span>Hide Post</span>
              </button>

              <button
                type="button"
                onClick={async () => {
                  setIsNotInterested(true);
                  setIsMenuOpen(false);
                  if (onHidePost) {
                    onHidePost(post.id, 'not_interested');
                  } else {
                    await hidePostAction(post.id, 'not_interested');
                  }
                }}
                className="w-full text-left px-3 py-2.5 rounded-xl text-slate-200 hover:bg-white/10 flex items-center gap-2.5 font-semibold transition-colors min-h-[40px]"
              >
                <ThumbsDown className="w-4 h-4 text-slate-400" />
                <span>Not Interested</span>
              </button>

              {currentUserId !== post.authorId && post.handle && (
                <Link
                  href={`/messages?u=${encodeURIComponent(post.handle)}`}
                  onClick={() => setIsMenuOpen(false)}
                  className="w-full text-left px-3 py-2.5 rounded-xl text-slate-200 hover:bg-white/10 flex items-center gap-2.5 font-semibold transition-colors min-h-[40px]"
                >
                  <MessageSquare className="w-4 h-4 text-brand-caribbeanSea" />
                  <span>Message Author</span>
                </Link>
              )}

              {!isAuthor && post.author && (
                <button
                  type="button"
                  onClick={() => {
                    onTipCreator({ name: post.author, handle: post.handle, creatorId: post.authorId });
                    setIsMenuOpen(false);
                  }}
                  className="w-full text-left px-3 py-2.5 rounded-xl text-brand-goldenHour hover:bg-brand-goldenHour/10 flex items-center gap-2.5 font-semibold transition-colors min-h-[40px]"
                >
                  <Wallet className="w-4 h-4 text-brand-goldenHour" />
                  <span>Send Tip to Creator</span>
                </button>
              )}

              {isAuthor ? (
                <>
                  <Link
                    href={`/ads/new?postId=${post.id}`}
                    onClick={() => setIsMenuOpen(false)}
                    className="w-full text-left px-3 py-2.5 rounded-xl text-amber-300 hover:bg-amber-500/10 flex items-center gap-2.5 font-semibold transition-colors min-h-[40px]"
                  >
                    <Megaphone className="w-4 h-4 text-amber-400" />
                    <span>Promote Post (TUKUBI Ads)</span>
                  </Link>
                  <button
                    type="button"
                    onClick={handlePinToggle}
                    disabled={isTogglingPin}
                    className="w-full text-left px-3 py-2.5 rounded-xl text-slate-200 hover:bg-white/10 flex items-center gap-2.5 font-semibold transition-colors min-h-[40px]"
                  >
                    <Pin className={`w-4 h-4 ${isPinned ? 'fill-brand-sunriseCoral text-brand-sunriseCoral' : 'text-slate-400'}`} />
                    <span>{isPinned ? 'Unpin from Top' : 'Pin to Top of Feed'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsEditing(true);
                      setIsMenuOpen(false);
                    }}
                    className="w-full text-left px-3 py-2.5 rounded-xl text-slate-200 hover:bg-white/10 flex items-center gap-2.5 font-semibold transition-colors min-h-[40px]"
                  >
                    <Edit3 className="w-4 h-4 text-brand-caribbeanSea" />
                    <span>Edit Post</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onDeletePost(post.id);
                      setIsMenuOpen(false);
                    }}
                    className="w-full text-left px-3 py-2.5 rounded-xl text-rose-400 hover:text-white hover:bg-rose-600/30 border border-transparent hover:border-rose-500/30 flex items-center gap-2.5 font-bold transition-all min-h-[40px] group/del"
                  >
                    <Trash2 className="w-4 h-4 text-rose-400 group-hover/del:scale-110 transition-transform" />
                    <span>Delete Post</span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    onReportPost(post.id);
                    setIsMenuOpen(false);
                  }}
                  className="w-full text-left px-3 py-2.5 rounded-xl text-amber-400 hover:bg-amber-950/50 flex items-center gap-2.5 font-semibold transition-colors min-h-[40px]"
                >
                  <Flag className="w-4 h-4 text-amber-400" />
                  <span>Report Content</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* ────────────────────────────────────────────────────────── */}
      {/* 2. POST CONTENT BODY                                      */}
      {/* ────────────────────────────────────────────────────────── */}
      {isEditing ? (
        <div className="space-y-3 p-4 rounded-2xl bg-black/40 border border-brand-caribbeanSea/30 animate-fadeIn">
          <textarea
            value={editedContent}
            onChange={(e) => setEditedContent(e.target.value)}
            rows={4}
            className="w-full bg-transparent text-slate-100 placeholder-slate-500 text-sm md:text-base leading-relaxed resize-none focus:outline-none"
            placeholder="Edit your post..."
            aria-label="Edit post content"
          />
          {editError && (
            <p className="text-xs text-rose-400 font-bold">{editError}</p>
          )}
          <div className="flex items-center justify-end gap-2 pt-1 border-t border-white/10">
            <button
              type="button"
              onClick={() => {
                setEditedContent(displayedContent);
                setIsEditing(false);
                setEditError(null);
              }}
              disabled={isSubmittingEdit}
              className="px-3 py-1.5 rounded-xl text-xs font-bold text-brand-sandstone/80 hover:text-white hover:bg-white/10 transition-colors"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSaveEdit}
              disabled={isSubmittingEdit || !editedContent.trim()}
              className="px-4 py-1.5 rounded-xl bg-gradient-to-r from-brand-caribbeanTeal to-brand-caribbeanSea text-slate-950 font-black text-xs hover:brightness-110 transition-all disabled:opacity-50 flex items-center gap-1.5"
            >
              {isSubmittingEdit ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Saving...</span>
                </>
              ) : (
                <span>Save</span>
              )}
            </button>
          </div>
        </div>
      ) : Boolean((post.linkPreviews?.length || post.linkPreview) && /^https?:\/\/\S+$/i.test(displayedContent.trim())) ? null : (
        <p className="text-[14.5px] sm:text-[15.5px] text-[#E8EDF5] leading-[1.6] font-normal whitespace-pre-wrap break-words">
          {translation?.translatedText && !translation?.isShowingOriginal
            ? translation.translatedText
            : displayedContent}
        </p>
      )}

      {/* Cultural Tags Rail */}
      {post.culturalTags && post.culturalTags.length > 0 && (
        <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
          {post.culturalTags.map((t, idx) => (
            <Link
              key={idx}
              href={`/explore?q=${encodeURIComponent(t)}`}
              className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-white/5 hover:bg-white/10 text-brand-sandstone/70 border border-white/8 transition-colors"
            >
              #{t}
            </Link>
          ))}
        </div>
      )}

      {/* Multilingual Translation Controls (Hidden on pure URL-only posts with zero prose) */}
      {!(Boolean((post.linkPreviews?.length || post.linkPreview) && /^https?:\/\/\S+$/i.test(displayedContent.trim()))) && displayedContent.trim().length > 0 && (
      <div className="flex flex-wrap items-center gap-2 pt-0.5">
        {translation?.isTranslating ? (
          <div className="flex items-center gap-2 text-xs text-brand-sandstone/70">
            <Loader2 className="w-4 h-4 animate-spin text-brand-caribbeanSea" />
            <span>{t('post.translating')}</span>
          </div>
        ) : translation?.translatedText ? (
          <div className="w-full p-3 rounded-2xl bg-brand-caribbeanSea/10 border border-brand-caribbeanSea/20 flex flex-wrap items-center justify-between gap-2 text-xs md:text-sm animate-fadeIn">
            <div className="flex items-center gap-2 text-brand-sandstone/85 text-xs">
              <Sparkles className="w-4 h-4 text-brand-caribbeanSea shrink-0" />
              <span>
                {translation?.isShowingOriginal
                  ? 'Showing original'
                  : `Translated to ${
                      LOCALE_DETAILS[translation?.targetLang as Locale]?.nativeName ||
                      translation?.targetLang ||
                      'selected language'
                    }`}
              </span>
            </div>
            <div className="flex items-center gap-3">
              <select
                value={translation?.targetLang || locale}
                onChange={(e) => onTranslatePost(post.id, post.content, e.target.value as Locale)}
                aria-label="Change translation target language"
                className="bg-brand-twilight/90 border border-brand-caribbeanSea/30 text-xs font-bold text-brand-caribbeanSea rounded-lg px-2.5 py-1 focus:outline-none cursor-pointer"
              >
                {LOCALES.map((code) => (
                  <option key={code} value={code} className="bg-brand-dusk text-slate-200">
                    {LOCALE_DETAILS[code].nativeName}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => onToggleOriginalTranslation(post.id)}
                className="text-xs font-bold text-brand-caribbeanSea hover:underline whitespace-nowrap"
              >
                {translation?.isShowingOriginal ? 'Show Translation' : 'Show Original'}
              </button>
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <div className="relative inline-flex items-center">
              <Globe className="w-3.5 h-3.5 text-brand-mist mr-0.5 shrink-0" />
              <select
                defaultValue=""
                onChange={(e) => {
                  if (e.target.value) {
                    onTranslatePost(post.id, post.content, e.target.value as Locale);
                    e.target.value = '';
                  }
                }}
                aria-label="Translate post to language"
                className="bg-transparent hover:bg-white/[0.04] border border-transparent hover:border-white/[0.08] text-xs font-medium text-brand-mist hover:text-white rounded-lg pl-2 pr-5 py-1 focus:outline-none focus:border-brand-caribbeanSea/50 cursor-pointer transition-colors appearance-none"
              >
                <option value="" disabled>
                  Translate to ▾
                </option>
                {LOCALES.map((code) => (
                  <option key={code} value={code} className="bg-brand-dusk text-slate-200">
                    {LOCALE_DETAILS[code].nativeName} ({LOCALE_DETAILS[code].name})
                  </option>
                ))}
              </select>
            </div>

            {translation?.error && (
              <span className="text-xs text-rose-400 flex items-center gap-1">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{translation.error}</span>
              </span>
            )}
          </div>
        )}
      </div>
      )}

      {/* ────────────────────────────────────────────────────────── */}
      {/* Embedded Repost / Shared Post Card                         */}
      {/* ────────────────────────────────────────────────────────── */}
      {post.sharedPost && (
        <div className="rounded-2xl p-4 bg-white/5 border border-white/12 hover:border-white/20 transition-all space-y-3">
          <div className="flex items-center gap-2.5">
            <Link
              href={
                post.sharedPost.publisherType === 'page'
                  ? `/pages/${post.sharedPost.pageSlug || post.sharedPost.handle || post.sharedPost.pageId}`
                  : post.sharedPost.isOfficial || post.sharedPost.publisherType === 'official'
                  ? `/profile/${post.sharedPost.handle || 'tukubi'}`
                  : `/profile/${post.sharedPost.handle}`
              }
              className="hover:scale-105 transition-transform shrink-0"
            >
              <UserAvatar
                src={post.sharedPost.avatarUrl}
                name={post.sharedPost.author}
                size="sm"
              />
            </Link>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <Link
                  href={
                    post.sharedPost.publisherType === 'page'
                      ? `/pages/${post.sharedPost.pageSlug || post.sharedPost.handle || post.sharedPost.pageId}`
                      : post.sharedPost.isOfficial || post.sharedPost.publisherType === 'official'
                      ? `/profile/${post.sharedPost.handle || 'tukubi'}`
                      : `/profile/${post.sharedPost.handle}`
                  }
                  className="font-bold text-sm text-white hover:text-brand-caribbeanSea transition-colors truncate"
                >
                  {post.sharedPost.author}
                </Link>
                {post.sharedPost.isOfficial || post.sharedPost.publisherType === 'official' ? (
                  <OfficialBadge size="xs" showLabel={false} />
                ) : post.sharedPost.publisherType === 'page' ? (
                  <>
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold text-sky-400 bg-sky-400/10 px-1.5 py-0.5 rounded-full border border-sky-400/20">
                      <Building2 className="w-2.5 h-2.5" />
                      Page
                    </span>
                    {post.sharedPost.verified && <BlueStarBadge size="xs" category="business" />}
                  </>
                ) : post.sharedPost.verified ? (
                  <BlueStarBadge size="xs" />
                ) : null}
                <span className="text-xs text-white/50">@{post.sharedPost.handle}</span>
                <span className="text-white/30">•</span>
                <span className="text-xs text-white/50">{post.sharedPost.time}</span>
              </div>
            </div>
          </div>

          {post.sharedPost.content && (
            <p className="text-sm text-slate-200 leading-relaxed font-normal whitespace-pre-wrap">
              {post.sharedPost.content}
            </p>
          )}

          {post.sharedPost.mediaUrls && post.sharedPost.mediaUrls.length > 0 && (
            <TukubiGallery
              mediaUrls={post.sharedPost.mediaUrls}
              mediaItems={post.sharedPost.mediaItems}
              altText={`Media from ${post.sharedPost.author}`}
              authorName={post.sharedPost.author}
              className="w-full rounded-xl overflow-hidden"
            />
          )}
        </div>
      )}

      {/* ────────────────────────────────────────────────────────── */}
      {/* 3. POST MEDIA GALLERY (With Mobile Double-Tap to Like)    */}
      {/* ────────────────────────────────────────────────────────── */}
      {post.mediaUrls && post.mediaUrls.length > 0 && (
        <div
          className="relative w-full rounded-2xl overflow-hidden select-none cursor-pointer"
          onClick={handleMediaDoubleTap}
        >
          <TukubiGallery
            mediaUrls={post.mediaUrls}
            mediaItems={post.mediaItems}
            altText={`Post by ${post.author}`}
            authorName={post.author}
            className="w-full"
          />

          {/* Animated Heart Burst on Double-Tap */}
          {showHeartBurst && (
            <div
              className="absolute inset-0 z-30 pointer-events-none flex items-center justify-center bg-black/15 backdrop-blur-[1px]"
              aria-hidden="true"
            >
              <Heart className="w-24 h-24 text-rose-500 fill-rose-500 drop-shadow-[0_4px_24px_rgba(244,63,94,0.7)] animate-heartBurst" />
            </div>
          )}
        </div>
      )}

      {/* Universal Content & Rich Media Preview */}
      {(post.linkPreviews?.length || post.linkPreview) && (
        <MultiLinkContainer
          previews={post.linkPreviews?.length ? post.linkPreviews : post.linkPreview ? [post.linkPreview] : []}
          className="w-full pt-1"
        />
      )}

      {/* Shoppable Tagged Product Widget */}
      {post.taggedProduct && <ShoppablePostWidget product={post.taggedProduct} />}

      {/* Interactive Poll Widget */}
      {post.poll && <InteractivePollWidget initialPoll={post.poll} currentUserId={currentUserId} />}

      {/* Embedded Quote Post Card */}
      {(post.sharedPost || post.sharedPostId) && (
        <QuotePostCard quotedPost={post.sharedPost} />
      )}

      {/* ────────────────────────────────────────────────────────── */}
      {/* 4. INTERACTION BAR                                        */}
      {/* ────────────────────────────────────────────────────────── */}
      {/* 4. INTERACTION BAR (Standardized Mobile & Desktop 5-Action Social Bar) */}
      <div className="flex items-center justify-between pt-2 border-t border-white/[0.06] text-brand-mist text-[12.5px] sm:text-[13px]">
        {/* Left Action Cluster: Like, Comment, Repost, Share */}
        <div className="flex items-center gap-1 sm:gap-3">
          {/* 1. Like / Reactions */}
          <div className="flex items-center">
            <ReactionPicker
              currentReaction={currentReaction}
              onSelect={(type) => onToggleReaction(post.id, type)}
            />
            <span className="text-[12px] sm:text-[13px] font-medium text-[#C3CCDA] tabular-nums ml-1">
              {likeCount && likeCount > 0 ? likeCount : 'Like'}
            </span>
          </div>

          {/* 2. Comments */}
          <button
            type="button"
            aria-label={`View comments (${post.comments})`}
            onClick={() => onToggleComments(post.id)}
            className={`flex items-center gap-1.5 hover:text-white hover:bg-white/[0.04] transition-colors px-2 py-1.5 sm:px-2.5 sm:py-2 min-h-[40px] rounded-lg font-medium select-none ${
              isCommentsExpanded ? 'text-white' : ''
            }`}
          >
            <MessageCircle className="w-4 h-4 sm:w-[18px] sm:h-[18px]" />
            <span className="text-[12px] sm:text-[13px] font-medium text-[#C3CCDA] tabular-nums">
              {post.comments > 0 ? post.comments : 'Comment'}
            </span>
          </button>

          {/* 3. Repost */}
          <button
            type="button"
            aria-label={`Repost (${post.reposts})`}
            onClick={() => (onRepost ? onRepost(post) : onShare(post))}
            className="flex items-center gap-1.5 hover:text-white hover:bg-white/[0.04] transition-colors px-2 py-1.5 sm:px-2.5 sm:py-2 min-h-[40px] rounded-lg font-medium select-none"
          >
            <Repeat className="w-4 h-4 sm:w-[18px] sm:h-[18px]" />
            <span className="text-[12px] sm:text-[13px] font-medium text-[#C3CCDA] tabular-nums">
              {post.reposts > 0 ? post.reposts : 'Repost'}
            </span>
          </button>

          {/* 4. Share */}
          <button
            type="button"
            aria-label="Share post"
            onClick={() => onShare(post)}
            className="flex items-center gap-1.5 hover:text-white hover:bg-white/[0.04] transition-colors px-2 py-1.5 sm:px-2.5 sm:py-2 min-h-[40px] rounded-lg font-medium select-none"
          >
            <Share2 className="w-4 h-4 sm:w-[18px] sm:h-[18px]" />
            <span className="hidden xs:inline text-[12px] sm:text-[13px] font-medium text-[#C3CCDA]">
              Share
            </span>
          </button>
        </div>

        {/* Right Action Cluster: Bookmark / Save */}
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onSavePost(post.id)}
            className={`p-2 sm:p-2.5 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl transition-colors ${
              isSaved ? 'text-[#00C2A8]' : 'text-slate-400 hover:text-white'
            }`}
            title={isSaved ? 'Unsave post' : 'Save post'}
            aria-label={isSaved ? 'Unsave post' : 'Save post'}
          >
            <Bookmark className={`w-4 h-4 sm:w-[18px] sm:h-[18px] ${isSaved ? 'fill-[#00C2A8]' : ''}`} />
          </button>
        </div>
      </div>

      {/* ────────────────────────────────────────────────────────── */}
      {/* 5. INLINE THREADED COMMENTS SECTION                       */}
      {/* ────────────────────────────────────────────────────────── */}
      {isCommentsExpanded && (
        <div className="pt-3 border-t border-slate-800/80 space-y-3 animate-fadeIn">
          {/* List of Comments & Threaded Replies */}
          <div className="space-y-3 max-h-80 overflow-y-auto pr-1">
            {commentList.length === 0 ? (
              <p className="text-xs sm:text-sm text-brand-sandstone/50 italic py-2">
                No comments yet. Start the conversation across the Caribbean!
              </p>
            ) : (
              rootComments.map((c, i) => {
                const cProfile = Array.isArray(c.profiles) ? c.profiles[0] : c.profiles;
                const isCommentAuthor = Boolean(currentUserId && c.author_id === currentUserId);
                const replies = commentList.filter((r) => r.parent_id === c.id);

                return (
                  <div key={c.id || i} className="space-y-2">
                    {/* Root Comment Card */}
                    <div className="p-3.5 rounded-2xl bg-black/30 border border-white/8 space-y-1.5 group hover:border-white/15 transition-colors">
                      <div className="flex items-center justify-between">
                        {cProfile?.username ? (
                          <Link
                            href={`/profile/${cProfile.username}`}
                            className="text-xs sm:text-sm font-bold text-slate-200 hover:text-brand-caribbeanSea transition-colors"
                          >
                            {cProfile?.display_name || 'Caribbean Member'}
                          </Link>
                        ) : (
                          <span className="text-xs sm:text-sm font-bold text-slate-200">
                            {cProfile?.display_name || 'Caribbean Member'}
                          </span>
                        )}

                        <div className="flex items-center gap-2.5">
                          <button
                            type="button"
                            onClick={() =>
                              onSetReplyingTo(post.id, {
                                commentId: c.id,
                                authorName: cProfile?.display_name || 'Member',
                              })
                            }
                            className="text-xs text-brand-caribbeanSea hover:underline font-semibold min-h-[32px] flex items-center"
                          >
                            Reply
                          </button>

                          {!isCommentAuthor && cProfile?.username && (
                            <Link
                              href={`/messages?u=${encodeURIComponent(cProfile.username)}`}
                              className="text-xs text-slate-400 hover:text-brand-caribbeanSea font-semibold flex items-center gap-1 min-h-[32px]"
                              title="Direct message author"
                            >
                              <MessageSquare className="w-3.5 h-3.5 text-brand-caribbeanSea" />
                              <span className="hidden sm:inline">Msg</span>
                            </Link>
                          )}

                          <span className="text-xs text-brand-sandstone/40">just now</span>

                          {isCommentAuthor && (
                            <button
                              type="button"
                              onClick={() => onDeleteComment(c.id, post.id)}
                              className="opacity-0 group-hover:opacity-100 text-rose-400 hover:text-rose-300 transition-opacity p-1 min-w-[32px] min-h-[32px] flex items-center justify-center"
                              title="Delete comment"
                              aria-label="Delete comment"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">{c.content}</p>
                      <CommentLinkPreview text={c.content} />
                    </div>

                    {/* Threaded Nested Replies */}
                    {replies.length > 0 && (
                      <div className="ml-5 pl-3.5 border-l-2 border-brand-caribbeanSea/25 space-y-2">
                        {replies.map((r, ri) => {
                          const rProfile = Array.isArray(r.profiles) ? r.profiles[0] : r.profiles;
                          const isReplyAuthor = Boolean(currentUserId && r.author_id === currentUserId);
                          return (
                            <div
                              key={r.id || ri}
                              className="p-3 rounded-xl bg-black/20 border border-white/5 space-y-1 group"
                            >
                              <div className="flex items-center justify-between">
                                {rProfile?.username ? (
                                  <Link
                                    href={`/profile/${rProfile.username}`}
                                    className="text-xs font-bold text-brand-sandstone hover:text-brand-caribbeanSea transition-colors"
                                  >
                                    {rProfile?.display_name || 'Caribbean Member'}
                                  </Link>
                                ) : (
                                  <span className="text-xs font-bold text-brand-sandstone">
                                    {rProfile?.display_name || 'Caribbean Member'}
                                  </span>
                                )}

                                <div className="flex items-center gap-2">
                                  {!isReplyAuthor && rProfile?.username && (
                                    <Link
                                      href={`/messages?u=${encodeURIComponent(rProfile.username)}`}
                                      className="text-[11px] text-slate-400 hover:text-brand-caribbeanSea font-semibold flex items-center gap-0.5"
                                      title="Direct message author"
                                    >
                                      <MessageSquare className="w-3 h-3 text-brand-caribbeanSea" />
                                      <span>Msg</span>
                                    </Link>
                                  )}
                                  <span className="text-[11px] text-brand-sandstone/40">reply</span>
                                  {isReplyAuthor && (
                                    <button
                                      type="button"
                                      onClick={() => onDeleteComment(r.id, post.id)}
                                      className="opacity-0 group-hover:opacity-100 text-rose-400 hover:text-rose-300 transition-opacity p-0.5"
                                      title="Delete reply"
                                      aria-label="Delete reply"
                                    >
                                      <Trash2 className="w-3 h-3" />
                                    </button>
                                  )}
                                </div>
                              </div>
                              <p className="text-xs sm:text-sm text-slate-300">{r.content}</p>
                              <CommentLinkPreview text={r.content} />
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* Reply Target Indicator */}
          {replyingTo && (
            <div className="flex items-center justify-between px-3.5 py-2 rounded-xl bg-brand-caribbeanSea/10 border border-brand-caribbeanSea/20 text-xs">
              <span className="text-brand-caribbeanSea font-medium">
                Replying to <strong>@{replyingTo.authorName}</strong>
              </span>
              <button
                type="button"
                onClick={() => onSetReplyingTo(post.id, null)}
                className="text-brand-sandstone/60 hover:text-brand-sandstone p-1"
                aria-label="Cancel reply"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Comment Ingest Input Form */}
          <form onSubmit={(e) => onSubmitComment(e, post.id)} className="flex items-center gap-2 relative pt-1">
            <input
              type="text"
              value={commentInput}
              onChange={(e) => onCommentInputChange(post.id, e.target.value)}
              placeholder={
                replyingTo
                  ? `Write a reply to @${replyingTo.authorName}...`
                  : 'Write a supportive reply or feedback...'
              }
              className="flex-1 bg-white/8 border border-white/12 rounded-2xl pl-4 pr-10 py-2.5 min-h-[44px] text-xs sm:text-sm text-white placeholder-white/40 focus:outline-none focus:border-brand-caribbeanSea focus:ring-1 focus:ring-brand-caribbeanSea transition-all"
            />

            {/* Comment Emoji Picker */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setIsCommentEmojiPickerOpen(!isCommentEmojiPickerOpen)}
                className="p-2.5 text-slate-400 hover:text-amber-300 hover:bg-white/10 rounded-xl transition-colors min-w-[44px] min-h-[44px] flex items-center justify-center"
                title="Add emoji to comment"
                aria-label="Add emoji to comment"
              >
                <Smile className="w-5 h-5" />
              </button>

              <EmojiPickerPopover
                isOpen={isCommentEmojiPickerOpen}
                onClose={() => setIsCommentEmojiPickerOpen(false)}
                onSelectEmoji={(emoji) => {
                  onCommentInputChange(post.id, commentInput + emoji);
                  setIsCommentEmojiPickerOpen(false);
                }}
                position="top"
              />
            </div>

            <button
              type="submit"
              aria-label="Submit comment"
              disabled={isSubmittingComment || !commentInput.trim()}
              className="bg-brand-caribbeanSea hover:bg-[#38BDF8] text-slate-950 font-black px-4 py-2.5 min-h-[44px] rounded-xl text-xs sm:text-sm flex items-center justify-center gap-1.5 transition-all disabled:opacity-40 cursor-pointer active:scale-95"
            >
              {isSubmittingComment ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
            </button>
          </form>
        </div>
      )}
    </article>
  );
}
