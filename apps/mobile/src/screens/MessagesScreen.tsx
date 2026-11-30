import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  StyleSheet,
  Text,
  View,
  FlatList,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Alert,
  Modal,
  SafeAreaView,
} from 'react-native';
import { TOKENS } from '../theme/tokens';
import { Ionicons } from '../components/Icon';
import { profileLabel, profileHandle, initialsOf } from '../lib/format';
import { supabase } from '../lib/supabase';
import { SafetyActionSheet } from '../components/SafetyActionSheet';
import { BlueStarBadge } from '../components/BlueStarBadge';
import { UgcTermsModal } from '../components/UgcTermsModal';
import {
  UGC_TERMS_VERSION,
  acceptMobileUgcTerms,
  buildExcludedAuthorIdSet,
  ensureUgcTermsAccepted,
  fetchBlockedAndMutedIds,
  screenMobilePublishText,
  type MobileReportTargetType,
} from '../lib/safety';

// ─── Types ────────────────────────────────────────────────────────────────────

interface ConversationItem {
  id: string;
  name: string;
  preview: string;
  unread: number;
  lastMessageAt?: string | null;
  kind?: string;
  otherUserId?: string | null;
  communityId?: string | null;
}

interface MessageItem {
  id: string;
  sender_id: string;
  body: string;
  content?: string;
  created_at: string;
  sequence_number?: number;
}

interface SearchProfileItem {
  id: string;
  display_name: string;
  username: string;
  avatar_url?: string | null;
  country?: string | null;
  is_verified?: boolean;
  is_official?: boolean;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function generateClientMessageId(): string {
  return `msg_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
}

function formatTime(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

// ─── Main Component ───────────────────────────────────────────────────────────

export function MessagesScreen({ route }: any) {
  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [loadingConversations, setLoadingConversations] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedName, setSelectedName] = useState<string>('');
  const [selectedKind, setSelectedKind] = useState<string | null>(null);
  const [selectedOtherUserId, setSelectedOtherUserId] = useState<string | null>(null);
  const [selectedCommunityId, setSelectedCommunityId] = useState<string | null>(null);
  const [messages, setMessages] = useState<MessageItem[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [typingUsers, setTypingUsers] = useState<string[]>([]);
  const [blockedUserIds, setBlockedUserIds] = useState<Set<string>>(new Set());
  const [excludedSenderIds, setExcludedSenderIds] = useState<Set<string>>(new Set());
  const [safetyFilterError, setSafetyFilterError] = useState<string | null>(null);
  const [ugcModalVisible, setUgcModalVisible] = useState(false);
  const [pendingUserId, setPendingUserId] = useState<string | null>(null);
  const [safetyTarget, setSafetyTarget] = useState<{
    targetType: MobileReportTargetType;
    targetId: string;
    targetAuthorId?: string | null;
    targetAuthorName?: string | null;
  } | null>(null);

  // New Chat User Search state
  const [newChatModalOpen, setNewChatModalOpen] = useState(false);
  const [userSearchQuery, setUserSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SearchProfileItem[]>([]);
  const [searchingUsers, setSearchingUsers] = useState(false);
  const [startingChatId, setStartingChatId] = useState<string | null>(null);

  const flatListRef = useRef<FlatList>(null);
  const realtimeChannelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const excludedSenderIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    excludedSenderIdsRef.current = excludedSenderIds;
  }, [excludedSenderIds]);

  // ── Load current user ──────────────────────────────────────────────────────
  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (user) setCurrentUserId(user.id);
    });
  }, []);

  // ── Load conversations list ────────────────────────────────────────────────
  const loadConversations = useCallback(async () => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        setLoadingConversations(false);
        return;
      }

      const [membersRes, safetyFilters] = await Promise.all([
        supabase
          .from('conversation_members')
          .select('conversation_id, last_read_sequence, conversations(id, kind, title, community_id, last_message_at, last_sequence_number)')
          .eq('profile_id', user.id)
          .is('left_at', null)
          .order('last_message_at', { ascending: false, foreignTable: 'conversations' }),
        fetchBlockedAndMutedIds(supabase, user.id),
      ]);

      if (membersRes.error) throw membersRes.error;
      if (safetyFilters.error) {
        setSafetyFilterError(
          `Safety filters could not be loaded (${safetyFilters.error}). Conversations are paused until block & mute preferences are verified.`
        );
        setConversations([]);
        return;
      }
      setSafetyFilterError(null);
      const members = membersRes.data || [];

      const blockedSet = new Set(safetyFilters.blockedIds);
      const excludedSet = buildExcludedAuthorIdSet(
        safetyFilters.blockedIds,
        safetyFilters.mutedIds
      );
      setBlockedUserIds(blockedSet);
      excludedSenderIdsRef.current = excludedSet;
      setExcludedSenderIds(excludedSet);

      const directConvIds = members
        .filter((m: any) => m.conversations?.kind === 'direct')
        .map((m: any) => m.conversations?.id || m.conversation_id)
        .filter(Boolean);
      const otherByConvId = new Map<string, { id: string; name: string }>();

      if (directConvIds.length > 0) {
        const { data: peerRows, error: peerError } = await supabase
          .from('conversation_members')
          .select('conversation_id, profile_id, profiles:profile_id(id, display_name, username)')
          .in('conversation_id', directConvIds)
          .neq('profile_id', user.id)
          .is('left_at', null);

        if (peerError) throw peerError;

        for (const row of (peerRows || []) as any[]) {
          if (!otherByConvId.has(row.conversation_id)) {
            const prof = Array.isArray(row.profiles) ? row.profiles[0] : row.profiles;
            otherByConvId.set(row.conversation_id, {
              id: row.profile_id,
              name: prof?.display_name || prof?.username || 'Direct Message',
            });
          }
        }
      }

      const items: ConversationItem[] = members
        .map((m: any) => {
          const conv = m.conversations;
          const convId = conv?.id || m.conversation_id;
          const isDirect = conv?.kind === 'direct';
          const peer = isDirect ? otherByConvId.get(convId) : undefined;
          const unread = Math.max(0, (conv?.last_sequence_number || 0) - (m.last_read_sequence || 0));
          return {
            id: convId,
            name: conv?.title || peer?.name || (conv?.kind === 'group' ? 'Group Chat' : 'Direct Message'),
            preview: 'Tap to open conversation',
            unread,
            lastMessageAt: conv?.last_message_at,
            kind: conv?.kind,
            otherUserId: isDirect ? (peer?.id ?? null) : null,
            communityId: conv?.community_id ?? null,
          };
        })
        .filter((item: ConversationItem) => {
          if (item.kind === 'direct' && item.otherUserId && blockedSet.has(item.otherUserId)) {
            return false;
          }
          return true;
        });
      setConversations(items);
    } catch (err: any) {
      console.warn('[MessagesScreen] loadConversations error:', err);
      setSafetyFilterError(err?.message || 'Unable to load conversations safely.');
    } finally {
      setLoadingConversations(false);
    }
  }, []);

  useEffect(() => {
    loadConversations();
  }, [loadConversations]);

  // ── Load messages for selected conversation ───────────────────────────────
  const loadMessages = useCallback(async (conversationId: string) => {
    setLoadingMessages(true);
    try {
      const { data, error } = await supabase
        .from('messages')
        .select('id, sender_id, body, created_at, sequence_number')
        .eq('conversation_id', conversationId)
        .is('deleted_at', null)
        .order('sequence_number', { ascending: true })
        .limit(50);

      if (error) throw error;
      const normalized: MessageItem[] = (data || [])
        .filter((m: any) => !m.sender_id || !excludedSenderIdsRef.current.has(m.sender_id))
        .map((m: any) => ({
          ...m,
          body: m.body || m.content || '',
          content: m.body || m.content || '',
        }));
      setMessages(normalized);
      setTimeout(() => flatListRef.current?.scrollToEnd({ animated: false }), 100);
    } catch (err) {
      console.warn('[MessagesScreen] loadMessages error:', err);
    } finally {
      setLoadingMessages(false);
    }
  }, []);

  // ── Handle conversation selection ─────────────────────────────────────────
  const handleSelectConversation = useCallback((item: ConversationItem) => {
    if (realtimeChannelRef.current) {
      supabase.removeChannel(realtimeChannelRef.current);
      realtimeChannelRef.current = null;
    }
    setSelectedId(item.id);
    setSelectedName(item.name);
    setSelectedKind(item.kind ?? null);
    setSelectedOtherUserId(item.kind === 'group' ? null : (item.otherUserId ?? null));
    setSelectedCommunityId(item.communityId ?? null);
    setMessages([]);
    loadMessages(item.id);

    const channel = supabase
      .channel(`conversation:${item.id}:messages`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages', filter: `conversation_id=eq.${item.id}` },
        (payload) => {
          const newMsg = payload.new as MessageItem;
          if (newMsg.sender_id && excludedSenderIdsRef.current.has(newMsg.sender_id)) {
            return;
          }
          setMessages((prev) => {
            if (prev.some((m) => m.id === newMsg.id)) return prev;
            return [...prev, newMsg];
          });
          setTimeout(() => flatListRef.current?.scrollToEnd({ animated: true }), 100);
        }
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'messages', filter: `conversation_id=eq.${item.id}` },
        (payload) => {
          const updated = payload.new as MessageItem;
          setMessages((prev) =>
            prev.map((m) => (m.id === updated.id ? { ...m, ...updated } : m))
          );
        }
      )
      .on(
        'postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'messages', filter: `conversation_id=eq.${item.id}` },
        (payload) => {
          const deleted = payload.old as { id: string };
          setMessages((prev) =>
            prev.map((m) =>
              m.id === deleted.id
                ? ({ ...m, content: 'This message was deleted.', deleted_at: new Date().toISOString() } as any)
                : m
            )
          );
        }
      )
      .on('broadcast', { event: 'typing' }, (payload) => {
        if (payload.payload?.userId !== currentUserId) {
          const name = payload.payload?.userName || item.name;
          setTypingUsers((prev) => (prev.includes(name) ? prev : [...prev, name]));
          setTimeout(() => {
            setTypingUsers((prev) => prev.filter((u) => u !== name));
          }, 3000);
        }
      })
      .subscribe();

    realtimeChannelRef.current = channel;

    supabase.auth.getUser().then(({ data: { user } }) => {
      if (!user) return;
      Promise.resolve(supabase.rpc('mark_conversation_read', { conv_id: item.id })).catch(() => {});
    });
  }, [loadMessages, currentUserId]);

  // ── Check route params for direct conversation deep link ──────────────────
  useEffect(() => {
    const deepLinkConvId = route?.params?.conversationId;
    if (!deepLinkConvId) return;

    let cancelled = false;
    (async () => {
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user || cancelled) return;

        const [convRes, safetyFilters] = await Promise.all([
          supabase
            .from('conversations')
            .select('id, kind, title, community_id')
            .eq('id', deepLinkConvId)
            .maybeSingle(),
          fetchBlockedAndMutedIds(supabase, user.id),
        ]);

        if (cancelled) return;
        if (safetyFilters.error) {
          setSafetyFilterError(
            `Safety filters could not be loaded (${safetyFilters.error}). Thread access is paused until block & mute preferences are verified.`
          );
          return;
        }
        if (convRes.error || !convRes.data) {
          setSafetyFilterError(
            convRes.error?.message ||
              'Conversation could not be verified or is no longer available.'
          );
          return;
        }
        setSafetyFilterError(null);

        const blockedSet = new Set(safetyFilters.blockedIds);
        const excludedSet = buildExcludedAuthorIdSet(
          safetyFilters.blockedIds,
          safetyFilters.mutedIds
        );
        setBlockedUserIds(blockedSet);
        excludedSenderIdsRef.current = excludedSet;
        setExcludedSenderIds(excludedSet);

        const conv = convRes.data as {
          id: string;
          kind?: string;
          title?: string | null;
          community_id?: string | null;
        };

        let resolvedOtherUserId: string | null = null;
        let resolvedName: string = route?.params?.targetName || conv.title || 'Direct Message';

        if (conv.kind === 'direct') {
          const { data: peerRow, error: peerError } = await supabase
            .from('conversation_members')
            .select('profile_id, profiles:profile_id(id, display_name, username)')
            .eq('conversation_id', deepLinkConvId)
            .neq('profile_id', user.id)
            .is('left_at', null)
            .limit(1)
            .maybeSingle();

          if (cancelled) return;
          if (peerError) {
            setSafetyFilterError(peerError.message || 'Unable to verify conversation participants.');
            return;
          }

          if (peerRow) {
            resolvedOtherUserId = peerRow.profile_id;
            const prof = Array.isArray((peerRow as any).profiles)
              ? (peerRow as any).profiles[0]
              : (peerRow as any).profiles;
            resolvedName =
              route?.params?.targetName ||
              conv.title ||
              prof?.display_name ||
              prof?.username ||
              'Direct Message';
          }

          if (resolvedOtherUserId && blockedSet.has(resolvedOtherUserId)) {
            Alert.alert('Conversation Unavailable', 'This user is blocked.');
            return;
          }
        } else if (conv.kind === 'group') {
          resolvedName = route?.params?.targetName || conv.title || 'Group Chat';
        }

        if (cancelled) return;
        handleSelectConversation({
          id: deepLinkConvId,
          name: resolvedName,
          preview: 'Conversation opened',
          unread: 0,
          kind: conv.kind,
          otherUserId: resolvedOtherUserId,
          communityId: conv.community_id ?? null,
        });
      } catch (err: any) {
        if (!cancelled) {
          setSafetyFilterError(err?.message || 'Unable to open conversation safely.');
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [route?.params?.conversationId, route?.params?.targetName, handleSelectConversation]);

  // Cleanup realtime on unmount
  useEffect(() => {
    return () => {
      if (realtimeChannelRef.current) {
        supabase.removeChannel(realtimeChannelRef.current);
      }
    };
  }, []);

  // ── Search users to start new conversation ────────────────────────────────
  const handleSearchUsers = async (query: string) => {
    setUserSearchQuery(query);
    if (!query.trim()) {
      setSearchResults([]);
      return;
    }

    setSearchingUsers(true);
    try {
      const sanitized = query.replace(/^@/, '').trim();
      const { data, error } = await supabase
        .from('profiles')
        .select('id, display_name, username, avatar_url, country, is_verified, is_official')
        .or(`display_name.ilike.%${sanitized}%,username.ilike.%${sanitized}%`)
        .limit(15);

      if (!error && data) {
        const filtered = data.filter(
          (p: any) => p.id !== currentUserId && !blockedUserIds.has(p.id)
        );
        setSearchResults(filtered);
      }
    } catch (err) {
      console.warn('Error searching users:', err);
    } finally {
      setSearchingUsers(false);
    }
  };

  // ── Start conversation with a user ────────────────────────────────────────
  const handleStartChatWithUser = async (targetUser: SearchProfileItem) => {
    setStartingChatId(targetUser.id);
    try {
      const { data: convId, error } = await supabase.rpc('get_or_create_direct_conversation', {
        target_user_id: targetUser.id,
      });

      if (error) {
        Alert.alert('Could Not Start Chat', error.message);
        return;
      }

      setNewChatModalOpen(false);
      setUserSearchQuery('');
      setSearchResults([]);

      handleSelectConversation({
        id: convId,
        name: targetUser.display_name || targetUser.username,
        preview: 'Conversation started',
        unread: 0,
        kind: 'direct',
        otherUserId: targetUser.id,
      });

      loadConversations();
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Could not start conversation');
    } finally {
      setStartingChatId(null);
    }
  };

  const sendScreenedMessage = useCallback(
    async (actorId: string, convId: string, text: string) => {
      const screenRes = await screenMobilePublishText({ surface: 'message', text });
      if (!screenRes.ok) {
        if (screenRes.termsRequired) {
          setPendingUserId(actorId);
          setUgcModalVisible(true);
          return;
        }
        Alert.alert(
          'Message Blocked',
          screenRes.error || 'Message violates Tukubi Safety Policies.'
        );
        return;
      }

      const clientMessageId = generateClientMessageId();
      setDraft('');

      const optimistic: MessageItem = {
        id: clientMessageId,
        sender_id: actorId,
        body: text,
        content: text,
        created_at: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, optimistic]);
      setTimeout(() => flatListRef.current?.scrollToEnd({ animated: true }), 50);

      const { error } = await supabase.from('messages').insert({
        conversation_id: convId,
        sender_id: actorId,
        body: text,
        client_message_id: clientMessageId,
      });

      if (error) {
        setMessages((prev) => prev.filter((m) => m.id !== clientMessageId));
        Alert.alert('Send Failed', error.message || 'Could not send message. Please try again.');
      }
    },
    []
  );

  // ── Send message ──────────────────────────────────────────────────────────
  const handleSend = useCallback(async () => {
    const text = draft.trim();
    if (!text || !selectedId || !currentUserId || sending) return;
    if (selectedOtherUserId && blockedUserIds.has(selectedOtherUserId)) {
      Alert.alert('User Blocked', 'Unblock this user before sending messages.');
      return;
    }

    setSending(true);
    try {
      const termsStatus = await ensureUgcTermsAccepted(supabase, currentUserId);
      if (termsStatus.error) {
        Alert.alert('Safety Verification Failed', termsStatus.error);
        return;
      }
      if (!termsStatus.accepted) {
        setPendingUserId(currentUserId);
        setUgcModalVisible(true);
        return;
      }

      await sendScreenedMessage(currentUserId, selectedId, text);
    } catch {
      Alert.alert('Send Failed', 'Could not send message. Please try again.');
    } finally {
      setSending(false);
    }
  }, [draft, selectedId, currentUserId, sending, selectedOtherUserId, blockedUserIds, sendScreenedMessage]);

  const handleAcceptUgcTerms = useCallback(async () => {
    const actorId = pendingUserId || currentUserId;
    if (!actorId) {
      return { success: false, error: 'Please sign in to accept the Community Guidelines.' };
    }
    const res = await acceptMobileUgcTerms(supabase, actorId, UGC_TERMS_VERSION);
    if (!res.success) {
      return { success: false, error: res.error || 'Could not save acceptance.' };
    }
    setUgcModalVisible(false);
    setPendingUserId(null);

    const text = draft.trim();
    if (text && selectedId) {
      setSending(true);
      try {
        await sendScreenedMessage(actorId, selectedId, text);
      } finally {
        setSending(false);
      }
    }
    return { success: true };
  }, [pendingUserId, currentUserId, draft, selectedId, sendScreenedMessage]);

  const safetyActionSheet = (
    <>
      <SafetyActionSheet
        visible={Boolean(safetyTarget)}
        onClose={() => setSafetyTarget(null)}
        targetType={safetyTarget?.targetType || 'message'}
        targetId={safetyTarget?.targetId || ''}
        targetAuthorId={safetyTarget?.targetAuthorId}
        targetAuthorName={safetyTarget?.targetAuthorName}
        currentUserId={currentUserId}
        onReported={({ targetType, targetId }) => {
          if (targetType === 'message') {
            setMessages((prev) => prev.filter((m) => m.id !== targetId));
          }
        }}
        onBlocked={(blockedId) => {
          setBlockedUserIds((prev) => {
            const next = new Set(prev);
            next.add(blockedId);
            return next;
          });
          setExcludedSenderIds((prev) => {
            const next = new Set(prev);
            next.add(blockedId);
            return next;
          });
          setMessages((prev) => prev.filter((m) => m.sender_id !== blockedId));
          setConversations((prev) =>
            prev.filter((c) => !(c.kind === 'direct' && c.otherUserId === blockedId))
          );
          if (selectedOtherUserId === blockedId) {
            setSelectedId(null);
            setSelectedName('');
            setSelectedKind(null);
            setSelectedOtherUserId(null);
            setSelectedCommunityId(null);
          }
        }}
      />
      <UgcTermsModal
        visible={ugcModalVisible}
        onAccept={handleAcceptUgcTerms}
        onCancel={() => {
          setUgcModalVisible(false);
          setPendingUserId(null);
        }}
      />
    </>
  );

  // ─── Render ────────────────────────────────────────────────────────────────

  if (loadingConversations) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color={TOKENS.teal} />
        <Text style={styles.loadingText}>Syncing encrypted inbox…</Text>
      </View>
    );
  }

  // ── Thread View ────────────────────────────────────────────────────────────
  if (selectedId) {
    return (
      <KeyboardAvoidingView
        style={styles.container}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={80}
      >
        {/* Thread Header */}
        <View style={styles.threadHeader}>
          <TouchableOpacity
            onPress={() => {
              setSelectedId(null);
              setSelectedName('');
              setSelectedKind(null);
              setSelectedOtherUserId(null);
              setSelectedCommunityId(null);
              setMessages([]);
              if (realtimeChannelRef.current) {
                supabase.removeChannel(realtimeChannelRef.current);
                realtimeChannelRef.current = null;
              }
            }}
            style={styles.backBtn}
            accessibilityRole="button"
            accessibilityLabel="Back to conversations"
          >
            <Ionicons name="chevron-back" size={18} color={TOKENS.teal} />
            <Text style={styles.backBtnText}>Back</Text>
          </TouchableOpacity>

          <View style={styles.threadAvatarSmall}>
            <Text style={styles.threadAvatarSmallText}>
              {(selectedName || 'DM').slice(0, 2).toUpperCase()}
            </Text>
          </View>

          <View style={styles.threadHeaderMeta}>
            <Text style={styles.threadTitle} numberOfLines={1}>{selectedName}</Text>
            <Text style={styles.threadSubtitle}>
              {selectedKind === 'group' ? 'Group Thread' : 'Direct Thread'}
            </Text>
          </View>

          <TouchableOpacity
            style={styles.safetyTriggerBtn}
            onPress={() => {
              const incomingMessage = [...messages]
                .reverse()
                .find((m) => m.sender_id && m.sender_id !== currentUserId);
              if (selectedKind !== 'group' && selectedOtherUserId) {
                setSafetyTarget({
                  targetType: 'profile',
                  targetId: selectedOtherUserId,
                  targetAuthorId: selectedOtherUserId,
                  targetAuthorName: selectedName,
                });
              } else if (selectedKind === 'group' && selectedCommunityId) {
                setSafetyTarget({
                  targetType: 'community',
                  targetId: selectedCommunityId,
                  targetAuthorId: null,
                  targetAuthorName: selectedName,
                });
              } else if (incomingMessage) {
                setSafetyTarget({
                  targetType: 'message',
                  targetId: incomingMessage.id,
                  targetAuthorId: incomingMessage.sender_id,
                  targetAuthorName: selectedName,
                });
              } else {
                Alert.alert(
                  'No Reportable Content Yet',
                  selectedKind === 'group'
                    ? 'Tap ••• next to any member message to report it or block that sender.'
                    : 'Wait for a message or reload the thread to report or block this participant.'
                );
              }
            }}
            accessibilityRole="button"
            accessibilityLabel={`Safety options for ${selectedName}`}
          >
            <Ionicons name="ellipsis-horizontal" size={18} color={TOKENS.textMuted} />
          </TouchableOpacity>
        </View>

        {safetyFilterError ? (
          <View style={styles.safetyErrorBanner}>
            <Ionicons name="alert-circle-outline" size={18} color={TOKENS.danger} />
            <Text style={styles.safetyErrorText}>{safetyFilterError}</Text>
            <TouchableOpacity
              style={styles.safetyRetryBtn}
              onPress={() => {
                setLoadingConversations(true);
                loadConversations();
              }}
              accessibilityRole="button"
              accessibilityLabel="Retry loading safety filters"
            >
              <Text style={styles.safetyRetryText}>Retry</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {/* Messages */}
        {loadingMessages ? (
          <View style={styles.centered}>
            <ActivityIndicator size="small" color={TOKENS.teal} />
          </View>
        ) : messages.length === 0 ? (
          <View style={styles.centered}>
            <View style={styles.emptyIconCircle}>
              <Ionicons name="chatbubble-ellipses-outline" size={26} color={TOKENS.teal} />
            </View>
            <Text style={styles.emptyTitle}>No messages yet</Text>
            <Text style={styles.emptySubtitle}>Send a note below to begin the conversation.</Text>
          </View>
        ) : (
          <FlatList
            ref={flatListRef}
            data={messages}
            keyExtractor={(item) => item.id}
            contentContainerStyle={styles.messageListContent}
            renderItem={({ item }) => {
              const isMine = item.sender_id === currentUserId;
              return (
                <View style={[styles.bubbleRow, isMine && styles.bubbleRowMine]}>
                  <View style={[styles.bubble, isMine ? styles.bubbleMine : styles.bubbleTheirs]}>
                    <Text style={[styles.bubbleText, isMine && styles.bubbleTextMine]}>
                      {item.body || item.content}
                    </Text>
                    <Text style={[styles.bubbleTime, isMine && styles.bubbleTimeMine]}>
                      {formatTime(item.created_at)}
                    </Text>
                  </View>
                  {!isMine ? (
                    <TouchableOpacity
                      style={styles.safetyTriggerBtn}
                      onPress={() =>
                        setSafetyTarget({
                          targetType: 'message',
                          targetId: item.id,
                          targetAuthorId: item.sender_id,
                          targetAuthorName: selectedName,
                        })
                      }
                      accessibilityRole="button"
                      accessibilityLabel="Report message or block sender"
                    >
                      <Ionicons name="ellipsis-horizontal" size={16} color={TOKENS.textDim} />
                    </TouchableOpacity>
                  ) : null}
                </View>
              );
            }}
          />
        )}

        {typingUsers.length > 0 && (
          <View style={styles.typingBar}>
            <Text style={styles.typingText}>
              {typingUsers.join(', ')} is typing…
            </Text>
          </View>
        )}

        {/* Composer */}
        <View style={styles.composerBar}>
          <TextInput
            style={styles.input}
            placeholder="Write a message…"
            placeholderTextColor={TOKENS.textDim}
            value={draft}
            onChangeText={(text) => {
              setDraft(text);
              if (realtimeChannelRef.current && !typingTimeoutRef.current) {
                realtimeChannelRef.current.send({
                  type: 'broadcast',
                  event: 'typing',
                  payload: { userId: currentUserId, userName: 'User' },
                });
                typingTimeoutRef.current = setTimeout(() => {
                  typingTimeoutRef.current = null;
                }, 2500);
              }
            }}
            multiline
            maxLength={2000}
            onSubmitEditing={handleSend}
          />
          <TouchableOpacity
            style={[styles.sendBtn, (!draft.trim() || sending) && styles.sendBtnDisabled]}
            disabled={!draft.trim() || sending}
            onPress={handleSend}
            accessibilityRole="button"
            accessibilityLabel="Send message"
          >
            {sending ? (
              <ActivityIndicator size="small" color={TOKENS.actionText} />
            ) : (
              <Ionicons name="send" size={16} color={TOKENS.actionText} />
            )}
          </TouchableOpacity>
        </View>
        {safetyActionSheet}
      </KeyboardAvoidingView>
    );
  }

  // ── Conversation List ──────────────────────────────────────────────────────
  return (
    <View style={styles.container}>
      {/* Header with New Message CTA */}
      <View style={styles.listHeader}>
        <View>
          <Text style={styles.listHeaderTitle}>Messages</Text>
          <Text style={styles.listHeaderSubtitle}>Direct threads &amp; creator channels</Text>
        </View>
        <TouchableOpacity
          style={styles.newChatBtn}
          onPress={() => setNewChatModalOpen(true)}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel="Start a new message"
        >
          <Ionicons name="create-outline" size={16} color={TOKENS.actionText} />
          <Text style={styles.newChatBtnText}>New Message</Text>
        </TouchableOpacity>
      </View>

      {safetyFilterError ? (
        <View style={styles.safetyErrorBanner}>
          <Ionicons name="alert-circle-outline" size={18} color={TOKENS.danger} />
          <Text style={styles.safetyErrorText}>{safetyFilterError}</Text>
          <TouchableOpacity
            style={styles.safetyRetryBtn}
            onPress={() => {
              setLoadingConversations(true);
              loadConversations();
            }}
            accessibilityRole="button"
            accessibilityLabel="Retry loading safety filters"
          >
            <Text style={styles.safetyRetryText}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {conversations.length === 0 ? (
        <View style={styles.centered}>
          <View style={styles.emptyIconCircle}>
            <Ionicons name="chatbubbles-outline" size={28} color={TOKENS.teal} />
          </View>
          <Text style={styles.emptyTitle}>No Conversations Yet</Text>
          <Text style={styles.emptySubtitle}>
            Connect directly with friends, verified merchants, and creator communities across the Caribbean diaspora.
          </Text>
          <TouchableOpacity
            style={styles.findPeopleBtn}
            onPress={() => setNewChatModalOpen(true)}
            activeOpacity={0.85}
          >
            <Ionicons name="search-outline" size={16} color={TOKENS.actionText} />
            <Text style={styles.findPeopleBtnText}>Find Members to Message</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <FlatList
          data={conversations}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContent}
          renderItem={({ item }) => (
            <TouchableOpacity
              style={[styles.chatCard, item.unread > 0 && styles.chatCardUnread]}
              onPress={() => handleSelectConversation(item)}
              activeOpacity={0.78}
            >
              <View style={styles.chatAvatar}>
                <Text style={styles.chatAvatarText}>{item.name.slice(0, 2).toUpperCase()}</Text>
              </View>
              <View style={styles.chatCardBody}>
                <View style={styles.chatCardRow}>
                  <Text style={styles.chatName} numberOfLines={1}>{item.name}</Text>
                  <Text style={styles.chatTime}>{formatTime(item.lastMessageAt)}</Text>
                </View>
                <View style={styles.chatCardPreviewRow}>
                  <Text style={styles.chatPreview} numberOfLines={1}>{item.preview}</Text>
                  {item.unread > 0 && (
                    <View style={styles.unreadBadge}>
                      <Text style={styles.unreadText}>{item.unread > 99 ? '99+' : item.unread}</Text>
                    </View>
                  )}
                </View>
              </View>
              <Ionicons name="chevron-forward" size={16} color={TOKENS.textDim} />
            </TouchableOpacity>
          )}
        />
      )}

      {/* New Chat / User Search Modal */}
      <Modal
        visible={newChatModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setNewChatModalOpen(false)}
      >
        <SafeAreaView style={styles.modalSafe}>
          <View style={styles.modalContent}>
            {/* Modal Header */}
            <View style={styles.modalHeader}>
              <Text style={styles.modalHeaderTitle}>New Message</Text>
              <TouchableOpacity
                onPress={() => {
                  setNewChatModalOpen(false);
                  setUserSearchQuery('');
                  setSearchResults([]);
                }}
                style={styles.modalCloseBtn}
                accessibilityRole="button"
                accessibilityLabel="Close new message search"
              >
                <Ionicons name="close" size={22} color={TOKENS.textMuted} />
              </TouchableOpacity>
            </View>

            {/* Search Input */}
            <View style={styles.modalSearchBox}>
              <View style={styles.modalSearchInputWrap}>
                <Ionicons name="search-outline" size={18} color={TOKENS.textDim} />
                <TextInput
                  style={styles.modalSearchInput}
                  placeholder="Search by name or @username…"
                  placeholderTextColor={TOKENS.textDim}
                  value={userSearchQuery}
                  onChangeText={handleSearchUsers}
                  autoFocus
                  autoCapitalize="none"
                />
              </View>
            </View>

            {/* Results */}
            {searchingUsers ? (
              <View style={styles.modalCentered}>
                <ActivityIndicator size="small" color={TOKENS.teal} />
                <Text style={styles.searchStatusText}>Searching directory…</Text>
              </View>
            ) : searchResults.length === 0 ? (
              <View style={styles.modalCentered}>
                <Ionicons name="people-outline" size={38} color={TOKENS.textDim} style={{ marginBottom: 10 }} />
                <Text style={styles.searchEmptyTitle}>
                  {userSearchQuery.trim() ? 'No members found' : 'Search TUKUBI Members'}
                </Text>
                <Text style={styles.searchEmptySubtitle}>
                  {userSearchQuery.trim()
                    ? 'Check the spelling or search by exact @username.'
                    : 'Enter a name or handle to start a direct conversation.'}
                </Text>
              </View>
            ) : (
              <FlatList
                data={searchResults}
                keyExtractor={(item) => item.id}
                contentContainerStyle={{ padding: 16 }}
                renderItem={({ item }) => {
                  const isStarting = startingChatId === item.id;
                  return (
                    <TouchableOpacity
                      style={styles.userResultCard}
                      onPress={() => handleStartChatWithUser(item)}
                      disabled={isStarting}
                      activeOpacity={0.78}
                    >
                      <View style={styles.userResultAvatar}>
                        <Text style={styles.userResultAvatarText}>
                          {(item.display_name || item.username).slice(0, 2).toUpperCase()}
                        </Text>
                      </View>
                      <View style={{ flex: 1 }}>
                        <View style={styles.userNameRow}>
                          <Text style={styles.userResultName}>{item.display_name || item.username}</Text>
                          {(item.is_verified || item.is_official) && (
                            <BlueStarBadge isOfficial={Boolean(item.is_official)} size={14} />
                          )}
                        </View>
                        <Text style={styles.userResultHandle}>@{item.username}</Text>
                        {item.country ? (
                          <View style={styles.userCountryRow}>
                            <Ionicons name="location-outline" size={11} color={TOKENS.teal} />
                            <Text style={styles.userResultCountry}>{item.country}</Text>
                          </View>
                        ) : null}
                      </View>
                      {isStarting ? (
                        <ActivityIndicator size="small" color={TOKENS.teal} />
                      ) : (
                        <View style={styles.startChatPill}>
                          <Text style={styles.startChatAction}>Message</Text>
                          <Ionicons name="arrow-forward" size={12} color={TOKENS.teal} />
                        </View>
                      )}
                    </TouchableOpacity>
                  );
                }}
              />
            )}
          </View>
        </SafeAreaView>
      </Modal>
    </View>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: TOKENS.canvas },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  loadingText: { color: TOKENS.textMuted, fontSize: 13, marginTop: 12, fontWeight: '600' },

  // Conversation list header
  listHeader: {
    paddingHorizontal: 18,
    paddingTop: 14,
    paddingBottom: 14,
    backgroundColor: TOKENS.surface,
    borderBottomWidth: 1,
    borderBottomColor: TOKENS.border,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  listHeaderTitle: {
    color: TOKENS.textPrimary,
    fontSize: 21,
    fontWeight: '800',
    letterSpacing: -0.4,
  },
  listHeaderSubtitle: {
    color: TOKENS.textMuted,
    fontSize: 12,
    marginTop: 2,
  },
  newChatBtn: {
    backgroundColor: TOKENS.teal,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 999,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  newChatBtnText: {
    color: TOKENS.actionText,
    fontSize: 12,
    fontWeight: '800',
  },

  // Inbox cards
  listContent: { padding: 16, paddingBottom: 32 },
  chatCard: {
    backgroundColor: TOKENS.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: TOKENS.border,
    padding: 14,
    marginBottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  chatCardUnread: {
    borderColor: TOKENS.borderActive,
    backgroundColor: TOKENS.oceanDepth,
  },
  chatAvatar: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: TOKENS.tealSoft,
    borderWidth: 1,
    borderColor: TOKENS.borderActive,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chatAvatarText: { color: TOKENS.teal, fontWeight: '800', fontSize: 13, letterSpacing: 0.4 },
  chatCardBody: { flex: 1 },
  chatCardRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  chatCardPreviewRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 },
  chatName: { color: TOKENS.textPrimary, fontSize: 14, fontWeight: '700', flex: 1, marginRight: 8 },
  chatTime: { color: TOKENS.textDim, fontSize: 11, fontWeight: '500' },
  chatPreview: { color: TOKENS.textMuted, fontSize: 12, flex: 1 },
  unreadBadge: {
    backgroundColor: TOKENS.teal,
    borderRadius: 999,
    minWidth: 20,
    height: 20,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
    marginLeft: 8,
  },
  unreadText: { color: TOKENS.actionText, fontSize: 10, fontWeight: '800' },

  // Empty state
  emptyIconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: TOKENS.tealSoft,
    borderWidth: 1,
    borderColor: TOKENS.borderActive,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  emptyTitle: { color: TOKENS.textPrimary, fontSize: 16, fontWeight: '800', marginBottom: 6 },
  emptySubtitle: {
    color: TOKENS.textMuted,
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 19,
    maxWidth: 290,
    marginBottom: 18,
  },
  findPeopleBtn: {
    backgroundColor: TOKENS.teal,
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 999,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  findPeopleBtnText: { color: TOKENS.actionText, fontSize: 13, fontWeight: '800' },

  // Thread view
  threadHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: TOKENS.border,
    backgroundColor: TOKENS.surface,
    gap: 10,
  },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
    paddingRight: 8,
    gap: 2,
  },
  backBtnText: { color: TOKENS.teal, fontWeight: '700', fontSize: 14 },
  threadAvatarSmall: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: TOKENS.tealSoft,
    borderWidth: 1,
    borderColor: TOKENS.borderActive,
    alignItems: 'center',
    justifyContent: 'center',
  },
  threadAvatarSmallText: { color: TOKENS.teal, fontSize: 12, fontWeight: '800' },
  threadHeaderMeta: { flex: 1 },
  threadTitle: { color: TOKENS.textPrimary, fontSize: 15, fontWeight: '800' },
  threadSubtitle: { color: TOKENS.textDim, fontSize: 11, marginTop: 1 },

  messageListContent: { padding: 16, paddingBottom: 10 },
  bubbleRow: { flexDirection: 'row', marginBottom: 10, justifyContent: 'flex-start' },
  bubbleRowMine: { justifyContent: 'flex-end' },
  bubble: {
    maxWidth: '78%',
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: TOKENS.raised,
    borderWidth: 1,
    borderColor: TOKENS.border,
  },
  bubbleMine: {
    backgroundColor: TOKENS.action,
    borderColor: TOKENS.action,
    borderBottomRightRadius: 4,
  },
  bubbleTheirs: {
    backgroundColor: TOKENS.raised,
    borderColor: TOKENS.borderStrong,
    borderBottomLeftRadius: 4,
  },
  bubbleText: { color: TOKENS.textPrimary, fontSize: 14, lineHeight: 20 },
  bubbleTextMine: { color: TOKENS.actionText, fontWeight: '600' },
  bubbleTime: { color: TOKENS.textDim, fontSize: 10, marginTop: 4, textAlign: 'right' },
  bubbleTimeMine: { color: TOKENS.actionText, opacity: 0.72 },

  typingBar: { paddingHorizontal: 16, paddingBottom: 8 },
  typingText: { color: TOKENS.teal, fontSize: 12, fontStyle: 'italic', fontWeight: '600' },

  // Composer
  composerBar: {
    flexDirection: 'row',
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: TOKENS.surface,
    borderTopWidth: 1,
    borderTopColor: TOKENS.border,
    gap: 10,
    alignItems: 'flex-end',
  },
  input: {
    flex: 1,
    backgroundColor: TOKENS.raised,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: TOKENS.borderStrong,
    paddingHorizontal: 16,
    paddingVertical: 10,
    color: TOKENS.textPrimary,
    fontSize: 14,
    maxHeight: 100,
  },
  sendBtn: {
    backgroundColor: TOKENS.teal,
    borderRadius: 21,
    width: 42,
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendBtnDisabled: {
    opacity: 0.45,
  },

  // User Search Modal
  modalSafe: { flex: 1, backgroundColor: TOKENS.canvas },
  modalContent: { flex: 1 },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 14,
    backgroundColor: TOKENS.surface,
    borderBottomWidth: 1,
    borderBottomColor: TOKENS.border,
  },
  modalHeaderTitle: { color: TOKENS.textPrimary, fontSize: 17, fontWeight: '800' },
  modalCloseBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: TOKENS.raised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalSearchBox: { paddingHorizontal: 16, paddingVertical: 12 },
  modalSearchInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: TOKENS.surface,
    borderWidth: 1,
    borderColor: TOKENS.borderStrong,
    borderRadius: 14,
    paddingHorizontal: 14,
    gap: 8,
  },
  modalSearchInput: {
    flex: 1,
    paddingVertical: 12,
    color: TOKENS.textPrimary,
    fontSize: 14,
  },
  modalCentered: { padding: 40, alignItems: 'center' },
  searchStatusText: { color: TOKENS.textMuted, fontSize: 13, marginTop: 10 },
  searchEmptyTitle: { color: TOKENS.textPrimary, fontSize: 15, fontWeight: '700' },
  searchEmptySubtitle: { color: TOKENS.textMuted, fontSize: 12, textAlign: 'center', marginTop: 4, lineHeight: 18 },
  userResultCard: {
    backgroundColor: TOKENS.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: TOKENS.border,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 10,
  },
  userResultAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: TOKENS.tealSoft,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: TOKENS.borderActive,
  },
  userResultAvatarText: { color: TOKENS.teal, fontSize: 13, fontWeight: '800' },
  userNameRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  userResultName: { color: TOKENS.textPrimary, fontSize: 14, fontWeight: '700' },
  userResultHandle: { color: TOKENS.textMuted, fontSize: 12, marginTop: 1 },
  userCountryRow: { flexDirection: 'row', alignItems: 'center', gap: 3, marginTop: 3 },
  userResultCountry: { color: TOKENS.teal, fontSize: 11, fontWeight: '600' },
  startChatPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: TOKENS.tealSoft,
    borderWidth: 1,
    borderColor: TOKENS.borderActive,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
  },
  startChatAction: { color: TOKENS.teal, fontSize: 12, fontWeight: '700' },
  safetyTriggerBtn: {
    minWidth: 44,
    minHeight: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  safetyErrorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: 14,
    marginTop: 10,
    padding: 12,
    borderRadius: 14,
    backgroundColor: 'rgba(244, 63, 94, 0.12)',
    borderWidth: 1,
    borderColor: TOKENS.danger,
  },
  safetyErrorText: {
    flex: 1,
    color: TOKENS.textPrimary,
    fontSize: 12.5,
    lineHeight: 17,
  },
  safetyRetryBtn: {
    minWidth: 44,
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: 10,
    backgroundColor: TOKENS.teal,
    alignItems: 'center',
    justifyContent: 'center',
  },
  safetyRetryText: {
    color: TOKENS.actionText,
    fontSize: 12.5,
    fontWeight: '800',
  },
});
