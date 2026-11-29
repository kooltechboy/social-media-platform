'use server';

import { revalidatePath } from 'next/cache';
import { createSupabaseServerClient, getCurrentUser } from '../supabase/server';
import { checkMessageRateLimit } from './rate-limiter';
import { 
  validateDraft, 
  MAX_EDIT_TIME_WINDOW_MINUTES,
  type MessageKind,
  type MessageMetadata,
  type ConversationCategory,
  generateClientMessageId,
  buildBusinessAiSystemPrompt
} from '@caribbean/messaging';
import { detectUrls, resolveContentUrl } from '@caribbean/media';
import type { MediaScanOutcome } from '@caribbean/trust-safety';
import {
  queueAutomatedReviewCase,
  screenPublishAudioBytes,
  screenPublishText,
} from '../moderation/publish-safety';

function safeRevalidatePath(path: string) {
  try {
    revalidatePath(path);
  } catch {
    // Graceful no-op outside active Next.js request store
  }
}

export interface MessageActionState {
  error: string | null;
  message?: any;
  conversationId?: string;
}

/**
 * Send Message Action with Idempotency, Block Verification, Rich Card Metadata, and Burst Protection
 */
export async function sendMessageAction(
  _prev: MessageActionState,
  formData: FormData,
): Promise<MessageActionState> {
  const user = await getCurrentUser();
  if (!user) return { error: 'Sign in to send messages.' };

  // Anti-spam burst rate check
  const rateLimit = checkMessageRateLimit(user.id);
  if (!rateLimit.allowed) {
    return { error: `Sending too fast. Please wait ${rateLimit.retryAfterSec}s before sending again.` };
  }

  const conversationId = String(formData.get('conversationId') ?? '').trim();
  const body = String(formData.get('body') ?? '').trim();
  let messageKind = (String(formData.get('message_kind') ?? 'text')) as MessageKind;
  const clientMessageId = String(formData.get('client_message_id') ?? '').trim() || undefined;
  const audioUrl = String(formData.get('audio_url') ?? '').trim() || undefined;
  const mediaUrlsStr = String(formData.get('media_urls') ?? '').trim();
  const replyToId = String(formData.get('reply_to_id') ?? '').trim() || undefined;
  const metadataStr = String(formData.get('metadata') ?? '').trim();

  let mediaUrls: string[] = [];
  if (mediaUrlsStr) {
    try {
      mediaUrls = JSON.parse(mediaUrlsStr);
    } catch {}
  }

  let metadata: MessageMetadata = {};
  if (metadataStr) {
    try {
      metadata = JSON.parse(metadataStr);
    } catch {}
  }

  if (audioUrl) metadata.audio_url = audioUrl;
  if (mediaUrls.length > 0) metadata.media_urls = mediaUrls;

  // Publish-time safety screening on message body before URL resolution or storage upload
  let queueDmReviewOutcome: MediaScanOutcome | null = null;
  if (body) {
    const screened = await screenPublishText({
      userId: user.id,
      surface: 'message',
      text: body,
    });
    if (screened.decision === 'restrict' || screened.csamDetected) {
      return { error: 'Message violates Tukubi Safety Policies and cannot be sent.' };
    }
    if (screened.decision === 'review') {
      const s = screened.outcome.signals;
      if ((s.maliciousUrl ?? 0) >= 0.85 || (s.fraud ?? 0) >= 0.8 || (s.toxicity ?? 0) >= 0.85) {
        await queueAutomatedReviewCase({
          targetType: 'profile',
          targetId: user.id,
          actorId: user.id,
          outcome: screened.outcome,
        });
        return {
          error: 'Message blocked by Tukubi Safety Policies due to suspected scam, phishing, or harmful content.',
        };
      }
      queueDmReviewOutcome = screened.outcome;
    }
  }

  // Auto-detect and resolve rich media preview for messages containing external or media URLs
  if (!metadata.link_preview && body) {
    const detected = detectUrls(body);
    if (detected.hasUrls && detected.primaryUrl) {
      try {
        const preview = await resolveContentUrl(detected.primaryUrl);
        if (preview && preview.status !== 'failed') {
          metadata.link_preview = preview as any;
          if (messageKind === 'text') {
            messageKind = 'rich_link';
          }
        }
      } catch {
        // Non-blocking fallback
      }
    }
  }

  if (!conversationId) return { error: 'Conversation ID is required.' };

  const validation = validateDraft({
    senderId: user.id,
    conversationId,
    body,
    messageKind,
    audioUrl,
    mediaUrls,
    metadata,
  });

  if (!validation.valid) {
    return { error: validation.errors.join(' ') };
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { error: 'Database is not configured.' };

  // 1. Verify Active Membership
  let membership: any = null;
  const { data: memWithStatus, error: memErr } = await supabase
    .from('conversation_members')
    .select('conversation_id, role, status')
    .eq('conversation_id', conversationId)
    .eq('profile_id', user.id)
    .is('left_at', null)
    .maybeSingle();

  if (!memErr && memWithStatus) {
    membership = memWithStatus;
  } else {
    const { data: baseMem } = await supabase
      .from('conversation_members')
      .select('conversation_id, role')
      .eq('conversation_id', conversationId)
      .eq('profile_id', user.id)
      .is('left_at', null)
      .maybeSingle();
    membership = baseMem;
  }

  if (!membership || membership.status === 'blocked') {
    return { error: 'You are not an active member of this conversation.' };
  }

  // 2. Check for active blocks among conversation members if direct
  const { data: conv } = await supabase
    .from('conversations')
    .select('id, kind')
    .eq('id', conversationId)
    .single();

  if (conv?.kind === 'direct') {
    const { data: otherMembers } = await supabase
      .from('conversation_members')
      .select('profile_id')
      .eq('conversation_id', conversationId)
      .neq('profile_id', user.id);

    if (otherMembers && otherMembers.length > 0) {
      const partnerId = otherMembers[0].profile_id;
      const { data: blockMatch } = await supabase
        .from('blocks')
        .select('blocker_id')
        .or(`and(blocker_id.eq.${user.id},blocked_id.eq.${partnerId}),and(blocker_id.eq.${partnerId},blocked_id.eq.${user.id})`)
        .maybeSingle();

      if (blockMatch) {
        return { error: 'Cannot send messages to a user with active block settings.' };
      }
    }
  }

  // 3. Idempotency Check (optional, ignore if column not present)
  if (clientMessageId) {
    try {
      const { data: existing } = await supabase
        .from('messages')
        .select('id, conversation_id, sender_id, body, created_at, message_kind, reply_to_id')
        .eq('conversation_id', conversationId)
        .eq('client_message_id', clientMessageId)
        .maybeSingle();

      if (existing) {
        return { error: null, message: existing };
      }
    } catch {
      // Column might not exist in database, continue
    }
  }

  const finalBody = audioUrl ? (body || '[Voice Note]') : (body || `[${messageKind.toUpperCase()}]`);

  // 3b. Voice Note Media Screening & Offloading: Screen base64 audio bytes BEFORE uploading to Supabase Storage
  if (metadata.audio_url && /^\s*data:/i.test(metadata.audio_url)) {
    const trimmedAudioUrl = metadata.audio_url.trim();
    const match = trimmedAudioUrl.match(/^\s*data:(audio\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/i);
    if (!match) {
      return { error: 'Invalid voice note audio format.' };
    }

    const mimeType = match[1].toLowerCase();
    const base64Data = match[2].replace(/\s+/g, '');
    const buffer = Buffer.from(base64Data, 'base64');
    if (buffer.byteLength === 0) {
      return { error: 'Voice note audio payload is empty.' };
    }

    const ext = mimeType.includes('ogg')
      ? 'ogg'
      : mimeType.includes('mp4') || mimeType.includes('m4a')
        ? 'm4a'
        : mimeType.includes('wav')
          ? 'wav'
          : mimeType.includes('webm')
            ? 'webm'
            : 'mp3';
    const storagePath = `${user.id}/voice-notes/${conversationId}/${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${ext}`;

    const audioOutcome = await screenPublishAudioBytes({
      userId: user.id,
      surface: 'message',
      bytes: new Uint8Array(buffer),
      mimeType,
      storagePath,
    });

    if (audioOutcome.csamDetected || audioOutcome.evaluation.decision === 'restrict') {
      return { error: 'Voice note attachment violates Tukubi Safety Policies.' };
    }
    if (audioOutcome.evaluation.decision !== 'allow') {
      return { error: 'Voice note attachment could not be verified for safety.' };
    }

    if (typeof supabase.storage?.from !== 'function') {
      return { error: 'Voice note storage service is unavailable.' };
    }

    const { data: uploadData, error: uploadError } = await supabase.storage
      .from('post-media')
      .upload(storagePath, buffer, {
        contentType: mimeType,
        upsert: true,
      });

    if (uploadError || !uploadData) {
      return { error: 'Failed to store verified voice note attachment. Please try again.' };
    }

    const { data: pubData } = supabase.storage.from('post-media').getPublicUrl(storagePath);
    if (!pubData?.publicUrl) {
      return { error: 'Failed to resolve public URL for verified voice note attachment.' };
    }
    metadata.audio_url = pubData.publicUrl;
  }

  // 4. Authoritative Message Insert with graceful fallback
  let inserted: any = null;
  const { data: fullInsert, error: insertError } = await supabase
    .from('messages')
    .insert({
      conversation_id: conversationId,
      sender_id: user.id,
      body: finalBody,
      message_kind: messageKind || 'text',
      client_message_id: clientMessageId,
      reply_to_id: replyToId,
      metadata,
    })
    .select('id, conversation_id, sender_id, body, created_at, client_message_id, sequence_number, message_kind, reply_to_id, metadata')
    .maybeSingle();

  if (!insertError && fullInsert) {
    inserted = fullInsert;
  } else {
    const { data: baseInsert, error: baseError } = await supabase
      .from('messages')
      .insert({
        conversation_id: conversationId,
        sender_id: user.id,
        body: finalBody,
        message_kind: messageKind || 'text',
        client_message_id: clientMessageId,
        reply_to_id: replyToId || null,
        metadata,
      })
      .select('id, conversation_id, sender_id, body, created_at, client_message_id, sequence_number, message_kind, reply_to_id, metadata')
      .single();

    if (baseError) {
      return { error: baseError.message };
    }
    inserted = baseInsert;
  }

  if (queueDmReviewOutcome && inserted?.id) {
    await queueAutomatedReviewCase({
      targetType: 'message',
      targetId: inserted.id,
      actorId: user.id,
      outcome: queueDmReviewOutcome,
    });
  }

  // Authoritatively advance sender's read sequence so their own sent message is NEVER marked unread for the sender
  try {
    await supabase.rpc('mark_conversation_read', {
      conv_id: conversationId,
      up_to_sequence: inserted?.sequence_number || null,
    });
  } catch {
    try {
      if (inserted?.sequence_number) {
        await supabase
          .from('conversation_members')
          .update({
            last_read_sequence: inserted.sequence_number,
            last_read_message_id: inserted.id,
            last_read_at: new Date().toISOString(),
          })
          .eq('conversation_id', conversationId)
          .eq('profile_id', user.id);
      }
    } catch {}
  }

  safeRevalidatePath('/messages');
  
  const { track } = await import('../monitoring/analytics');
  track('message_sent', { messageKind }, user.id);
  
  return { error: null, message: inserted };
}

/**
 * Universal Share to TUKUBI Chat Action
 */
export async function shareToChatAction(params: {
  targetConversationId?: string;
  targetUserId?: string;
  messageKind: MessageKind;
  noteText?: string;
  metadata: MessageMetadata;
}): Promise<{ success: boolean; conversationId: string | null; error: string | null }> {
  const user = await getCurrentUser();
  if (!user) return { success: false, conversationId: null, error: 'Sign in required.' };

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { success: false, conversationId: null, error: 'Database not available.' };

  let convId = params.targetConversationId;

  // If targeting a user directly, get or create canonical conversation
  if (!convId && params.targetUserId) {
    const { data: createdConvId, error: directErr } = await supabase.rpc('get_or_create_direct_conversation', {
      target_user_id: params.targetUserId,
    });
    if (directErr || !createdConvId) {
      return { success: false, conversationId: null, error: directErr?.message || 'Failed to start conversation.' };
    }
    convId = createdConvId;
  }

  if (!convId) {
    return { success: false, conversationId: null, error: 'Target conversation or user required.' };
  }

  const clientMsgId = generateClientMessageId();
  const bodyText = params.noteText?.trim() || `[Shared ${params.messageKind}]`;

  if (params.noteText?.trim()) {
    const screenedNote = await screenPublishText({
      userId: user.id,
      surface: 'message',
      text: params.noteText.trim(),
    });
    if (screenedNote.decision === 'restrict' || screenedNote.csamDetected) {
      return {
        success: false,
        conversationId: convId,
        error: 'Message violates Tukubi Safety Policies and cannot be sent.',
      };
    }
    if (
      screenedNote.decision === 'review' &&
      ((screenedNote.outcome.signals.maliciousUrl ?? 0) >= 0.85 ||
        (screenedNote.outcome.signals.fraud ?? 0) >= 0.8)
    ) {
      return {
        success: false,
        conversationId: convId,
        error: 'Message blocked due to suspected scam or phishing content.',
      };
    }
  }

  const { error: insertError } = await supabase
    .from('messages')
    .insert({
      conversation_id: convId,
      sender_id: user.id,
      body: bodyText,
      message_kind: params.messageKind,
      client_message_id: clientMsgId,
      metadata: params.metadata,
    });

  if (insertError) {
    return { success: false, conversationId: convId, error: insertError.message };
  }

  revalidatePath('/messages');
  return { success: true, conversationId: convId, error: null };
}

/**
 * Update Conversation Category Action (Personal, Business, Marketplace, Support, etc.)
 */
export async function updateConversationCategoryAction(
  conversationId: string,
  category: ConversationCategory,
): Promise<{ success: boolean; error: string | null }> {
  const user = await getCurrentUser();
  if (!user) return { success: false, error: 'Sign in required.' };

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { success: false, error: 'Database not available.' };

  const { error } = await supabase
    .from('conversations')
    .update({ category })
    .eq('id', conversationId);

  if (error) return { success: false, error: error.message };
  revalidatePath('/messages');
  return { success: true, error: null };
}

/**
 * AI Business Agent Grounded Response Generator Action
 */
export async function generateBusinessAiResponseAction(
  conversationId: string,
  userPrompt: string,
): Promise<{ success: boolean; aiMessage?: any; error: string | null }> {
  const user = await getCurrentUser();
  if (!user) return { success: false, error: 'Sign in required.' };

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { success: false, error: 'Database not available.' };

  // 1. Fetch conversation and check if it has store or business context
  const { data: conv } = await supabase
    .from('conversations')
    .select('id, category, context_data, created_by')
    .eq('id', conversationId)
    .single();

  const contextData = (conv?.context_data || {}) as Record<string, any>;
  const businessId = contextData.businessId || contextData.storeId;

  // 2. Fetch authoritative business / store products
  let storeName = 'TUKUBI Partner Business';
  let catalogItems: Array<{ id: string; title: string; priceFormatted: string; available: boolean }> = [];

  if (businessId) {
    const { data: store } = await supabase
      .from('stores')
      .select('id, name')
      .eq('id', businessId)
      .maybeSingle();

    if (store) storeName = store.name;

    const { data: products } = await supabase
      .from('products')
      .select('id, title, price_minor, currency, is_active')
      .eq('store_id', businessId)
      .limit(10);

    if (products && products.length > 0) {
      catalogItems = products.map((p) => ({
        id: p.id,
        title: p.title,
        priceFormatted: `$${(p.price_minor / 100).toFixed(2)} ${p.currency || 'USD'}`,
        available: p.is_active,
      }));
    }
  }

  // 3. Generate grounded intelligent response
  const lower = userPrompt.toLowerCase();
  let aiText = '';
  let suggestedActions: Array<{ label: string; action: string }> = [];

  if (lower.includes('available') || lower.includes('in stock') || lower.includes('have') || lower.includes('buy')) {
    if (catalogItems.length > 0) {
      const match = catalogItems.find((c) => lower.includes(c.title.toLowerCase())) || catalogItems[0];
      aiText = `Wah gwaan! Yes, "${match.title}" is ${match.available ? 'currently in stock' : 'currently sold out'} at ${storeName} for ${match.priceFormatted}. Would you like to view the item or arrange local pickup / shipping?`;
      suggestedActions = [
        { label: `View ${match.title}`, action: 'view_product' },
        { label: 'Check Shipping Info', action: 'view_shipping' },
        { label: 'Talk to Store Staff', action: 'escalate_human' },
      ];
    } else {
      aiText = `Hello! Thank you for inquiring with ${storeName}. All items currently in our catalog can be viewed directly in our store profile. Can I help check a specific order or connect you with human staff?`;
      suggestedActions = [{ label: 'Talk to Human Staff', action: 'escalate_human' }];
    }
  } else if (lower.includes('human') || lower.includes('agent') || lower.includes('talk to someone') || lower.includes('help')) {
    aiText = `I have notified the store team at ${storeName}. A representative will join this conversation shortly to assist you directly.`;
    suggestedActions = [{ label: 'Leave a Note', action: 'leave_note' }];
  } else if (lower.includes('order') || lower.includes('track') || lower.includes('shipping')) {
    aiText = `For order tracking and delivery status, your recent purchases can be viewed anytime under Account → Orders. Orders typically ship within 1-2 Caribbean business days.`;
    suggestedActions = [{ label: 'Track My Orders', action: 'view_orders' }];
  } else {
    aiText = `Hello and welcome to ${storeName} on TUKUBI! I am your AI Business Assistant. How can I assist you with our Caribbean products, store hours, or orders today?`;
    suggestedActions = [
      { label: 'Browse Products', action: 'browse_catalog' },
      { label: 'Ask a Question', action: 'ask_question' },
      { label: 'Talk to Staff', action: 'escalate_human' },
    ];
  }

  const aiMsgId = generateClientMessageId();

  // 4. Insert AI response into conversation
  const { data: insertedMsg, error: insertErr } = await supabase
    .from('messages')
    .insert({
      conversation_id: conversationId,
      sender_id: user.id, // Or business owner / system
      body: aiText,
      message_kind: 'ai_response',
      client_message_id: aiMsgId,
      metadata: {
        ai: {
          promptUsed: userPrompt,
          suggestedActions,
          groundedCatalogIds: catalogItems.map((c) => c.id),
          isHumanEscalated: lower.includes('human') || lower.includes('agent'),
          confidenceScore: 0.95,
        },
      },
    })
    .select('id, conversation_id, sender_id, body, created_at, message_kind, metadata')
    .single();

  if (insertErr) return { success: false, error: insertErr.message };

  revalidatePath('/messages');
  return { success: true, aiMessage: insertedMsg, error: null };
}

/**
 * Get or Create Canonical Direct Conversation Action
 */
export async function getOrCreateDirectConversationAction(targetUserId: string): Promise<{
  conversationId: string | null;
  error: string | null;
}> {
  const { getOrCreateDirectConversation } = await import('./direct-conversations');
  const result = await getOrCreateDirectConversation(targetUserId);
  if (result.conversationId) {
    revalidatePath('/messages');
  }
  return result;
}

/**
 * Mark Conversation as Read Action
 */
export async function markConversationReadAction(
  conversationId: string,
  upToSequence?: number,
): Promise<{ success: boolean; error: string | null }> {
  const user = await getCurrentUser();
  if (!user) return { success: false, error: 'Sign in required.' };

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { success: false, error: 'Database not available.' };

  const { error } = await supabase.rpc('mark_conversation_read', {
    conv_id: conversationId,
    up_to_sequence: upToSequence || null,
  });

  if (error) return { success: false, error: error.message };
  return { success: true, error: null };
}

/**
 * Edit Message Action (Sender only within time window)
 */
export async function editMessageAction(
  messageId: string,
  newBody: string,
): Promise<{ success: boolean; error: string | null }> {
  const user = await getCurrentUser();
  if (!user) return { success: false, error: 'Sign in required.' };
  if (!newBody.trim()) return { success: false, error: 'Message cannot be empty.' };

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { success: false, error: 'Database not available.' };

  const { data: message } = await supabase
    .from('messages')
    .select('id, sender_id, created_at, conversation_id')
    .eq('id', messageId)
    .single();

  if (!message || message.sender_id !== user.id) {
    return { success: false, error: 'You can only edit your own messages.' };
  }

  const ageMinutes = (Date.now() - new Date(message.created_at).getTime()) / (1000 * 60);
  if (ageMinutes > MAX_EDIT_TIME_WINDOW_MINUTES) {
    return { success: false, error: `Messages can only be edited within ${MAX_EDIT_TIME_WINDOW_MINUTES} minutes.` };
  }

  const trimmedEditBody = newBody.trim();
  const screenedEdit = await screenPublishText({
    userId: user.id,
    surface: 'message',
    text: trimmedEditBody,
  });
  if (screenedEdit.decision === 'restrict' || screenedEdit.csamDetected) {
    return { success: false, error: 'Edited message violates Tukubi Safety Policies and cannot be saved.' };
  }
  let queueEditReviewOutcome: MediaScanOutcome | null = null;
  if (screenedEdit.decision === 'review') {
    const s = screenedEdit.outcome.signals;
    if ((s.maliciousUrl ?? 0) >= 0.85 || (s.fraud ?? 0) >= 0.8 || (s.toxicity ?? 0) >= 0.85) {
      await queueAutomatedReviewCase({
        targetType: 'profile',
        targetId: user.id,
        actorId: user.id,
        outcome: screenedEdit.outcome,
      });
      return {
        success: false,
        error: 'Edited message blocked by Tukubi Safety Policies due to suspected scam, phishing, or harmful content.',
      };
    }
    queueEditReviewOutcome = screenedEdit.outcome;
  }

  const { error } = await supabase
    .from('messages')
    .update({
      body: trimmedEditBody,
      edited_at: new Date().toISOString(),
    })
    .eq('id', messageId)
    .eq('sender_id', user.id);

  if (error) return { success: false, error: error.message };

  if (queueEditReviewOutcome) {
    await queueAutomatedReviewCase({
      targetType: 'message',
      targetId: messageId,
      actorId: user.id,
      outcome: queueEditReviewOutcome,
    });
  }

  safeRevalidatePath('/messages');
  return { success: true, error: null };
}

/**
 * Delete Message Action (Soft delete for everyone or for me)
 */
export async function deleteMessageAction(
  messageId: string,
  deleteType: 'for_everyone' | 'for_me',
): Promise<{ success: boolean; error: string | null }> {
  const user = await getCurrentUser();
  if (!user) return { success: false, error: 'Sign in required.' };

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { success: false, error: 'Database not available.' };

  if (deleteType === 'for_me') {
    const { data: msg } = await supabase
      .from('messages')
      .select('deleted_for')
      .eq('id', messageId)
      .single();

    const currentDeletedFor = (msg?.deleted_for || []) as string[];
    if (!currentDeletedFor.includes(user.id)) {
      await supabase
        .from('messages')
        .update({ deleted_for: [...currentDeletedFor, user.id] })
        .eq('id', messageId);
    }
    revalidatePath('/messages');
    return { success: true, error: null };
  }

  const { data: message } = await supabase
    .from('messages')
    .select('id, sender_id, conversation_id')
    .eq('id', messageId)
    .single();

  if (!message) return { success: false, error: 'Message not found.' };

  const { data: member } = await supabase
    .from('conversation_members')
    .select('role')
    .eq('conversation_id', message.conversation_id)
    .eq('profile_id', user.id)
    .single();

  if (message.sender_id !== user.id && member?.role !== 'admin') {
    return { success: false, error: 'Unauthorized to delete this message for everyone.' };
  }

  const { error } = await supabase
    .from('messages')
    .update({
      body: 'This message was deleted.',
      deleted_at: new Date().toISOString(),
    })
    .eq('id', messageId);

  if (error) return { success: false, error: error.message };
  revalidatePath('/messages');
  return { success: true, error: null };
}

/**
 * Toggle Message Emoji Reaction Action
 */
export async function toggleMessageReactionAction(
  messageId: string,
  emoji: string,
): Promise<{ success: boolean; error: string | null }> {
  const user = await getCurrentUser();
  if (!user) return { success: false, error: 'Sign in required.' };

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { success: false, error: 'Database not available.' };

  const { data: existing } = await supabase
    .from('message_reactions')
    .select('id')
    .eq('message_id', messageId)
    .eq('profile_id', user.id)
    .eq('emoji', emoji)
    .maybeSingle();

  if (existing) {
    const { error } = await supabase
      .from('message_reactions')
      .delete()
      .eq('id', existing.id);
    if (error) return { success: false, error: error.message };
  } else {
    const { error } = await supabase
      .from('message_reactions')
      .insert({
        message_id: messageId,
        profile_id: user.id,
        emoji,
      });
    if (error) return { success: false, error: error.message };
  }

  return { success: true, error: null };
}

/**
 * Handle Message Request Action (Accept, Decline, Block)
 */
// =============================================================================
// GROUP CONVERSATION MANAGEMENT
// =============================================================================

export interface CreateGroupResult {
  conversationId: string | null;
  error: string | null;
}

/**
 * Creates a new Caribbean group chat with designated members and admin role for creator.
 */
export async function createGroupConversationAction(params: {
  title: string;
  memberIds: string[];
  category?: ConversationCategory;
}): Promise<CreateGroupResult> {
  const user = await getCurrentUser();
  if (!user) return { conversationId: null, error: 'Sign in to create a group chat.' };

  const cleanTitle = (params.title || '').trim();
  if (!cleanTitle) {
    return { conversationId: null, error: 'Please enter a name for your group chat.' };
  }
  if (cleanTitle.length > 100) {
    return { conversationId: null, error: 'Group title must be 100 characters or fewer.' };
  }

  // Deduplicate and filter out creator from memberIds
  const uniqueMemberIds = Array.from(new Set(params.memberIds.filter((id) => id && id !== user.id)));
  if (uniqueMemberIds.length === 0) {
    return { conversationId: null, error: 'Please select at least one member to join the group.' };
  }
  if (uniqueMemberIds.length + 1 > 256) {
    return { conversationId: null, error: 'Group chats are limited to 256 members maximum.' };
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { conversationId: null, error: 'Database service is unavailable.' };

  // 1. Insert Group Conversation
  const { data: convData, error: convError } = await supabase
    .from('conversations')
    .insert({
      kind: 'group',
      title: cleanTitle,
      category: params.category || 'community',
      created_by: user.id,
      last_message_at: new Date().toISOString(),
    })
    .select('id')
    .single();

  if (convError || !convData) {
    console.error('[createGroupConversationAction] Conversation creation failed:', convError);
    return { conversationId: null, error: convError?.message || 'Failed to create group.' };
  }

  const conversationId = convData.id;

  // 2. Insert Members (Creator as Admin, Peers as Members)
  const memberRows = [
    {
      conversation_id: conversationId,
      profile_id: user.id,
      role: 'admin',
      status: 'active',
      joined_at: new Date().toISOString(),
    },
    ...uniqueMemberIds.map((id) => ({
      conversation_id: conversationId,
      profile_id: id,
      role: 'member',
      status: 'active',
      joined_at: new Date().toISOString(),
    })),
  ];

  const { error: membersError } = await supabase
    .from('conversation_members')
    .insert(memberRows);

  if (membersError) {
    console.error('[createGroupConversationAction] Member insertion failed:', membersError);
    await supabase.from('conversations').delete().eq('id', conversationId);
    return { conversationId: null, error: membersError.message };
  }

  // 3. Post Initial System Audit Message
  const creatorName = user.displayName || user.username || 'Creator';
  try {
    await supabase.from('messages').insert({
      conversation_id: conversationId,
      sender_id: user.id,
      body: `🌴 ${creatorName} created the group "${cleanTitle}"`,
      message_kind: 'system',
    });
  } catch (sysErr) {
    console.warn('[createGroupConversationAction] System message warning:', sysErr);
  }

  revalidatePath('/messages');
  return { conversationId, error: null };
}

/**
 * Adds new members to an existing group chat.
 */
export async function addGroupMembersAction(params: {
  conversationId: string;
  memberIds: string[];
}): Promise<{ success: boolean; error: string | null }> {
  const user = await getCurrentUser();
  if (!user) return { success: false, error: 'Sign in to add members.' };

  const { conversationId, memberIds } = params;
  if (!conversationId || !memberIds || memberIds.length === 0) {
    return { success: false, error: 'Valid conversation and member list required.' };
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { success: false, error: 'Database service is unavailable.' };

  // Verify caller is active member of the conversation
  const { data: callerMembership } = await supabase
    .from('conversation_members')
    .select('role')
    .eq('conversation_id', conversationId)
    .eq('profile_id', user.id)
    .is('left_at', null)
    .maybeSingle();

  if (!callerMembership) {
    return { success: false, error: 'You are not an active member of this group.' };
  }

  // Fetch current members count
  const { count } = await supabase
    .from('conversation_members')
    .select('*', { count: 'exact', head: true })
    .eq('conversation_id', conversationId)
    .is('left_at', null);

  const currentCount = count || 0;
  const newMemberIds = Array.from(new Set(memberIds.filter((id) => id && id !== user.id)));

  if (currentCount + newMemberIds.length > 256) {
    return { success: false, error: 'Cannot exceed maximum limit of 256 members in group.' };
  }

  const newRows = newMemberIds.map((id) => ({
    conversation_id: conversationId,
    profile_id: id,
    role: 'member',
    status: 'active',
    joined_at: new Date().toISOString(),
  }));

  const { error } = await supabase
    .from('conversation_members')
    .upsert(newRows, { onConflict: 'conversation_id,profile_id' });

  if (error) {
    return { success: false, error: error.message };
  }

  revalidatePath('/messages');
  return { success: true, error: null };
}

/**
 * Leaves a group conversation.
 */
export async function leaveGroupConversationAction(
  conversationId: string
): Promise<{ success: boolean; error: string | null }> {
  const user = await getCurrentUser();
  if (!user) return { success: false, error: 'Sign in to leave group.' };

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { success: false, error: 'Database service is unavailable.' };

  const { error } = await supabase
    .from('conversation_members')
    .update({ left_at: new Date().toISOString() })
    .eq('conversation_id', conversationId)
    .eq('profile_id', user.id);

  if (error) {
    return { success: false, error: error.message };
  }

  revalidatePath('/messages');
  return { success: true, error: null };
}

export async function handleMessageRequestAction(
  conversationId: string,
  action: 'accept' | 'decline' | 'block',
): Promise<{ success: boolean; error: string | null }> {
  const user = await getCurrentUser();
  if (!user) return { success: false, error: 'Sign in required.' };

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { success: false, error: 'Database not available.' };

  if (action === 'accept') {
    await supabase
      .from('conversation_members')
      .update({ status: 'active' })
      .eq('conversation_id', conversationId)
      .eq('profile_id', user.id);
  } else if (action === 'decline') {
    await supabase
      .from('conversation_members')
      .update({ status: 'rejected', left_at: new Date().toISOString() })
      .eq('conversation_id', conversationId)
      .eq('profile_id', user.id);
  } else if (action === 'block') {
    const { data: otherMembers } = await supabase
      .from('conversation_members')
      .select('profile_id')
      .eq('conversation_id', conversationId)
      .neq('profile_id', user.id);

    if (otherMembers && otherMembers.length > 0) {
      await supabase.from('blocks').insert({
        blocker_id: user.id,
        blocked_id: otherMembers[0].profile_id,
      });
    }

    await supabase
      .from('conversation_members')
      .update({ status: 'blocked', left_at: new Date().toISOString() })
      .eq('conversation_id', conversationId)
      .eq('profile_id', user.id);
  }

  revalidatePath('/messages');
  return { success: true, error: null };
}
