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
    <div className="flex h-screen bg-neutral-950">
      <RoomsSidebar />
      <main className="flex-1 flex items-center justify-center text-neutral-500">
        Select a room, or click the pen icon to create one.
      </main>
    </div>
  );
}
