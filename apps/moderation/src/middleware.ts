import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';

export async function middleware(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const isApiRoute = request.nextUrl.pathname.startsWith('/api/');

  if (!url || !anonKey) {
    if (process.env.NODE_ENV === 'production') {
      return isApiRoute
        ? NextResponse.json({ error: 'Service Unavailable' }, { status: 503 })
        : new NextResponse('Service Unavailable', { status: 503 });
    }
    return NextResponse.next();
  }

  let response = NextResponse.next({ request });
  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll() { return request.cookies.getAll(); },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });

  const { data: { user } } = await supabase.auth.getUser();
  const isLoginRoute = request.nextUrl.pathname.startsWith('/login');

  if (!user) {
    if (isApiRoute) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    if (!isLoginRoute) {
      return NextResponse.redirect(new URL('/login', request.url));
    }
    return response;
  }

  // Defense-in-depth: Verify moderator role authorization in middleware
  const { data: account } = await supabase
    .from('accounts')
    .select('role, status')
    .or(`profile_id.eq.${user.id},id.eq.${user.id}`)
    .maybeSingle();

  const isAuthorized = account && account.status === 'active' && ['moderator', 'admin', 'management', 'superadmin', 'super_admin'].includes(account.role);

  if (!isAuthorized) {
    if (isApiRoute) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    if (!isLoginRoute) {
      return NextResponse.redirect(new URL('/login?error=unauthorized', request.url));
    }
  } else if (isLoginRoute) {
    return NextResponse.redirect(new URL('/', request.url));
  }

  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
