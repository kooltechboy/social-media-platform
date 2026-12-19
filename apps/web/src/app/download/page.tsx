import React from 'react';
import { createSupabaseServerClient } from '../../lib/supabase/server';
import {
  DownloadAppChooser,
  type MobileReleaseMeta,
} from '../../components/pwa/download-app-chooser';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Get TUKUBI — Download Android APK or Install Web App (PWA)',
  description:
    'Install TUKUBI on your mobile device. Choose the native Android APK or the instant Web App (PWA) for iOS, Android, and desktop.',
};

export default async function DownloadPage() {
  let androidRelease: MobileReleaseMeta | null = null;
  try {
    const supabase = await createSupabaseServerClient();
    if (supabase) {
      const { data } = await supabase
        .from('mobile_app_releases')
        .select(
          'latest_version, latest_build_number, download_url, sha256_checksum, release_notes'
        )
        .eq('platform', 'android')
        .eq('channel', 'production')
        .eq('is_active', true)
        .maybeSingle();
      if (data) {
        androidRelease = data as MobileReleaseMeta;
      }
    }
  } catch {
    androidRelease = null;
  }

  return <DownloadAppChooser androidRelease={androidRelease} />;
}
