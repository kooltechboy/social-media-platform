import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

const UNIVERSAL_LINK_PATHS = [
  { '/': '/home*' },
  { '/': '/explore*' },
  { '/': '/post*' },
  { '/': '/user*' },
  { '/': '/profile*' },
  { '/': '/messages*' },
  { '/': '/notifications*' },
  { '/': '/friends*' },
  { '/': '/communities*' },
  { '/': '/pages*' },
  { '/': '/events*' },
  { '/': '/reels*' },
  { '/': '/shorts*' },
  { '/': '/podcasts*' },
  { '/': '/live*' },
  { '/': '/creator-studio*' },
  { '/': '/marketplace*' },
  { '/': '/financial-center*' },
  { '/': '/finance*' },
  { '/': '/auth/callback*' },
];

export async function GET() {
  const teamId = process.env.APPLE_TEAM_ID?.trim();
  const headers = {
    'Content-Type': 'application/json',
    'Cache-Control': 'public, max-age=300',
  };

  if (!teamId) {
    return NextResponse.json(
      {
        applinks: { apps: [], details: [] },
        status: 'unconfigured',
        message: 'Set APPLE_TEAM_ID environment variable to enable iOS Universal Links.',
      },
      { headers }
    );
  }

  return NextResponse.json(
    {
      applinks: {
        apps: [],
        details: [
          {
            appIDs: [`${teamId}.com.tukubi.app`],
            components: UNIVERSAL_LINK_PATHS,
          },
        ],
      },
    },
    { headers }
  );
}
