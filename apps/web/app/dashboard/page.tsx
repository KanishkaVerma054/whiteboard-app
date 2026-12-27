"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { getToken } from "@/lib/auth";
import { RoomsSidebar } from "@/components/RoomsSidebar";

export default function DashboardPage() {
  const router = useRouter();
  const [authed, setAuthed] = useState(false);

  useEffect(() => {
    if (!getToken()) {
      router.push(`/signin?callbackUrl=${encodeURIComponent("/dashboard")}`);
      return;
    }
    setAuthed(true);
  }, [router]);

  if (!authed) return <div>Loading...</div>;

  return (
    <div className="flex h-dvh bg-neutral-950">
      {/* on a phone the room list is the whole page */}
      <div className="h-full w-full shrink-0 md:w-72">
        <RoomsSidebar />
      </div>
      <main className="hidden flex-1 items-center justify-center px-6 text-center text-neutral-500 md:flex">
        Select a room, or click the pen icon to create one.
      </main>
    </div>
  );
}
