"use client";

import { MembersTab } from "../settings/components/members-tab";

/**
 * The workspace member list in the Team space. Keeping it off `/settings`
 * lets the Team panel stay visible while the content area switches.
 */
export function MembersPage() {
  return (
    <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-background">
      <div className="mx-auto w-full max-w-[56rem] px-4 py-6 sm:px-6 md:px-10 md:py-8">
        <MembersTab />
      </div>
    </main>
  );
}
