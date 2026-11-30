import React from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'Safety & Child Protection Standards (CSAE) — TUKUBI',
  description:
    'TUKUBI Child Safety Standards (CSAE/CSAM zero-tolerance policy), quarantine-first media safety, in-app reporting, and 18 U.S.C. § 2258A compliance.',
};

export default function SafetyStandardsPage() {
  return (
    <div className="min-h-screen bg-[#080D18] py-12 px-4 sm:px-6 lg:px-8">
      <article className="max-w-3xl mx-auto prose prose-invert prose-sm">
        <h1 className="text-3xl font-extrabold text-white tracking-tight mb-2">
          Safety &amp; Child Protection Standards (CSAE)
        </h1>
        <p className="text-sm text-[#E8EDF5]/50 mb-8">
          Effective Date: September 15, 2026 &middot; Last Updated: November 30, 2026
        </p>

        <section className="space-y-4 text-[#E8EDF5]/80 text-sm leading-relaxed">
          <div className="bg-[#0D1628] border border-[#00C2A8]/25 rounded-xl p-5">
            <p className="text-[#00C2A8] font-bold text-sm mb-2 mt-0">
              Zero-Tolerance Policy Against Child Sexual Abuse &amp; Exploitation (CSAE / CSAM)
            </p>
            <p className="m-0">
              TUKUBI strictly prohibits Child Sexual Abuse Material (CSAM), Child Sexual Exploitation and Abuse (CSAE), grooming, sextortion, non-consensual intimate imagery, and any content that endangers minors. Any account engaging in, promoting, or facilitating CSAE is permanently terminated immediately upon detection.
            </p>
          </div>

          <h2 className="text-lg font-bold text-white mt-8">1. Minimum Age Requirement (16+)</h2>
          <p>
            Consistent with our Terms of Service (&sect;3) and Privacy Policy (&sect;10), TUKUBI is strictly for individuals aged{' '}
            <strong className="text-white">16 years or older</strong>. Accounts belonging to individuals under 16 are removed immediately upon discovery.
          </p>

          <h2 className="text-lg font-bold text-white mt-8">2. Quarantine-First Media Safety Pipeline</h2>
          <p>
            Every image and video uploaded across TUKUBI Web and Mobile passes through a quarantine-first ingestion pipeline (<code className="text-[#00C2A8]">media-quarantine</code>) prior to public distribution:
          </p>
          <ul className="list-disc pl-5 space-y-1">
            <li>Automated perceptual-hash and visual safety screening before content becomes publicly visible</li>
            <li>Text and metadata safety screening across posts, comments, profiles, and marketplace listings</li>
            <li>Automatic hold and priority Trust &amp; Safety escalation for flagged uploads</li>
          </ul>

          <h2 className="text-lg font-bold text-white mt-8">3. In-App Reporting &amp; Instant Blocking</h2>
          <p>
            Members on iOS, Android, and Web can report any post, short/reel, comment, message, livestream, product listing, or profile directly via the{' '}
            <strong className="text-white">&bull;&bull;&bull;</strong> safety menu, including dedicated{' '}
            <strong className="text-white">Child Safety (CSAE / CSAM)</strong> escalation. Blocking a member immediately hides all content from that account and severs active follow/friend connections. Our Trust &amp; Safety team reviews reports within 24 hours, with immediate triage for child-safety incidents.
          </p>

          <h2 className="text-lg font-bold text-white mt-8">4. Mandatory Legal Reporting (18 U.S.C. &sect; 2258A)</h2>
          <p>
            TUKUBI complies fully with <strong className="text-white">18 U.S.C. &sect; 2258A</strong> and applicable international child protection laws. Confirmed CSAM/CSAE incidents are promptly reported to the National Center for Missing &amp; Exploited Children (NCMEC) and relevant law enforcement authorities, with evidence preserved strictly as required by statute.
          </p>

          <h2 className="text-lg font-bold text-white mt-8">5. Child Safety Point of Contact</h2>
          <p>
            To report child safety concerns, escalate CSAE/CSAM violations, or contact TUKUBI&rsquo;s designated Trust &amp; Safety Compliance Officer, email{' '}
            <a href="mailto:safety@tukubi.com" className="text-[#0EA5E9] underline underline-offset-2">
              safety@tukubi.com
            </a>
            .
          </p>
        </section>

        <footer className="mt-12 pt-6 border-t border-[#15213A] flex flex-wrap items-center justify-between gap-4 text-xs text-[#E8EDF5]/50">
          <p className="m-0">TUKUBI — The Caribbean Connected.</p>
          <nav aria-label="Legal and safety links" className="flex flex-wrap gap-4">
            <Link href="/privacy" className="text-[#0EA5E9] hover:underline">
              Privacy Policy
            </Link>
            <Link href="/terms" className="text-[#0EA5E9] hover:underline">
              Terms of Service
            </Link>
            <Link href="/delete-account" className="text-[#0EA5E9] hover:underline">
              Account Deletion
            </Link>
          </nav>
        </footer>
      </article>
    </div>
  );
}
