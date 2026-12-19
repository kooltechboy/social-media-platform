# Mobile Push Notifications Setup Guide (FCM v1 + APNs)

## 1. Current Verified State
- **Database table LIVE:** `public.mobile_push_tokens` (`00129`) with `FORCE ROW LEVEL SECURITY` and owner-only policies.
- **Flutter client READY:** `NotificationsRepository.registerPushToken` & `deactivatePushToken` in `tukubi_mobile/lib/features/notifications/data/notifications_repository.dart`.
- **Edge Function scaffolded:** `supabase/functions/send-mobile-push/index.ts` (service-role authenticated; **not yet deployed**).
- **Cost tier:** Firebase Cloud Messaging (FCM) and Apple Push Notification service (APNs) are **$0 / free tier**.

## 2. Android Setup (Firebase Cloud Messaging v1)
1. Create a free Firebase project for TUKUBI (`com.tukubi.app`).
2. Download `google-services.json` into `tukubi_mobile/android/app/` (already **gitignored**!).
3. Generate a Firebase Service Account JSON key; store credentials strictly in Supabase Edge Function secrets (never inside the app or Git).
4. Add `firebase_core`, `firebase_messaging`, and `flutter_local_notifications` to `tukubi_mobile/pubspec.yaml`, call `registerPushToken(token)` after login/token refresh, and `deactivatePushToken(token)` on logout.

## 3. iOS Setup (APNs)
1. In Apple Developer Portal, create an APNs Auth Key (`.p8`).
2. Upload the `.p8` key to Firebase Cloud Messaging (or store `APNS_KEY_ID`, `APNS_TEAM_ID`, `APNS_PRIVATE_KEY` in Supabase Edge Function secrets).
3. Request notification permission gently after sign-in, never immediately on first cold frame.

## 4. Deploy Edge Function (After Credentials Approved)
```bash
supabase functions deploy send-mobile-push --project-ref qixlaqwohhrynownvqwp
```

## 5. Lock-Screen Privacy Rule
Never place private DM bodies verbatim in lock-screen payloads when the user has preview privacy enabled. Default message push notifications to `"New message on TUKUBI"` with deep-link `route: "/messages/<conversation_id>"`.
