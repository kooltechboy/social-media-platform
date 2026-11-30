import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

export async function GET() {
  const rawFingerprints = process.env.ANDROID_SHA256_FINGERPRINTS?.trim() || '';
  const fingerprints = rawFingerprints
    .split(',')
    .map((fp) => fp.trim())
    .filter(Boolean);

  const headers = {
    'Content-Type': 'application/json',
    'Cache-Control': 'public, max-age=300',
  };

  if (fingerprints.length === 0) {
    return NextResponse.json([], { headers });
  }

  return NextResponse.json(
    [
      {
        relation: ['delegate_permission/common.handle_all_urls'],
        target: {
          namespace: 'android_app',
          package_name: 'com.tukubi.app',
          sha256_cert_fingerprints: fingerprints,
        },
      },
    ],
    { headers }
  );
}
