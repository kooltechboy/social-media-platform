import React from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'Account & Data Deletion — TUKUBI',
  description:
    'Learn how to request permanent deletion of your TUKUBI account and personal data on mobile or web, including our 30-day grace window and statutory retention disclosures.',
};

export default function DeleteAccountPage() {
  return (
    <div className="min-h-screen bg-[#080D18] py-12 px-4 sm:px-6 lg:px-8">
      <article className="max-w-3xl mx-auto prose prose-invert prose-sm">
        <h1 className="text-3xl font-extrabold text-white tracking-tight mb-2">
          Account &amp; Data Deletion
        </h1>
        <p className="text-sm text-[#E8EDF5]/50 mb-8">
          Effective Date: September 15, 2026 &middot; Last Updated: November 30, 2026
        </p>

        <section className="space-y-4 text-[#E8EDF5]/80 text-sm leading-relaxed">
          <div className="bg-[#0D1628] border border-[#00C2A8]/25 rounded-xl p-5 space-y-3">
            <h2 className="text-lg font-bold text-white mt-0">
              How to Delete Your TUKUBI Account
            </h2>
            <p>
              You can request account deletion directly inside the TUKUBI mobile app or from your web account settings. All deletion requests follow a{' '}
              <strong className="text-white">30 days</strong> grace period before permanent erasure completes.
            </p>
            <div className="grid gap-3 sm:grid-cols-2 pt-1">
              <div className="bg-[#070D1A] border border-[#15213A] rounded-lg p-4">
                <p className="text-xs font-bold uppercase tracking-wider text-[#00C2A8] mb-1.5">
                  On TUKUBI Mobile (iOS &amp; Android)
                </p>
                <ol className="list-decimal pl-4 space-y-1 text-xs text-[#E8EDF5]/80 m-0">
                  <li>Open the TUKUBI app and sign in.</li>
                  <li>Navigate to <strong className="text-white">Profile</strong>.</li>
                  <li>Scroll to <strong className="text-white">Account, Legal &amp; Privacy</strong>.</li>
                  <li>Tap <strong className="text-white">Delete Account</strong> and confirm both prompts.</li>
                </ol>
              </div>
              <div className="bg-[#070D1A] border border-[#15213A] rounded-lg p-4">
                <p className="text-xs font-bold uppercase tracking-wider text-[#0EA5E9] mb-1.5">
                  On TUKUBI Web
                </p>
                <ol className="list-decimal pl-4 space-y-1 text-xs text-[#E8EDF5]/80 m-0">
                  <li>Sign in at <strong className="text-white">tukubi.com</strong>.</li>
                  <li>Open <strong className="text-white">Settings &rarr; Account Management</strong>.</li>
                  <li>Select <strong className="text-white">Delete Account</strong> and confirm.</li>
                  <li>Cancel anytime during the 30-day window if you change your mind.</li>
                </ol>
              </div>
            </div>
            <div className="pt-2">
              <Link
                href="/settings"
                className="inline-flex items-center justify-center min-h-[44px] px-5 rounded-xl bg-[#0EA5E9] text-[#070D1A] font-bold text-sm no-underline hover:bg-[#38BDF8] transition-colors"
              >
                Manage Account Deletion in Settings
              </Link>
            </div>
          </div>

          <h2 className="text-lg font-bold text-white mt-8">1. 30-Day Grace Period</h2>
          <p>
            When you submit a deletion request, your profile is immediately placed in a{' '}
            <code className="text-[#00C2A8]">pending_deletion</code> state and scheduled for permanent removal after{' '}
            <strong className="text-white">30 days</strong>. During this recovery window, you may sign back in and cancel your scheduled deletion from Mobile Profile or Web Settings.
          </p>

          <h2 className="text-lg font-bold text-white mt-8">2. Data Permanently Deleted</h2>
          <p>Once the 30-day grace window expires, TUKUBI permanently deletes or irreversibly anonymizes:</p>
          <ul className="list-disc pl-5 space-y-1">
            <li>Account credentials, email association, and OAuth provider links</li>
            <li>Profile details (display name, bio, avatar, banner, optional heritage/location settings)</li>
            <li>User-generated posts, reels/shorts, stories, comments, likes, and bookmarks</li>
            <li>Uploaded media files and notification preferences</li>
          </ul>

          <h2 className="text-lg font-bold text-white mt-8">3. Data Temporarily or Statutorily Retained</h2>
          <p>Certain narrow categories of records cannot be immediately purged due to legal, safety, or accounting obligations:</p>
          <ul className="list-disc pl-5 space-y-1">
            <li>
              <strong className="text-white">30-Day Recovery Window:</strong> Account deletion requests remain reversible for 30 days following submission.
            </li>
            <li>
              <strong className="text-white">Child Safety &amp; Legal Preservation:</strong> Evidence and preservation logs related to CSAM/CSAE enforcement or mandatory legal holds are preserved for at least 90 days as required under <strong className="text-white">18 U.S.C. &sect; 2258A</strong> and applicable law.
            </li>
            <li>
              <strong className="text-white">Financial Ledger &amp; Tax Compliance:</strong> Immutable double-entry payment ledger entries, marketplace order receipts, and payout audit records are retained as mandated by tax, anti-fraud, and financial regulations.
            </li>
          </ul>

          <h2 className="text-lg font-bold text-white mt-8">4. Privacy &amp; Deletion Support</h2>
          <p>
            If you cannot access your account or need assistance submitting a verified deletion request, contact our Data Protection team at{' '}
            <a href="mailto:privacy@tukubi.com" className="text-[#0EA5E9] underline underline-offset-2">
              privacy@tukubi.com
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
            <Link href="/safety" className="text-[#0EA5E9] hover:underline">
              Safety &amp; Child Protection
            </Link>
          </nav>
        </footer>
      </article>
    </div>
  );
}
