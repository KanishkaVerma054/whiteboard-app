import Link from "next/link";
import { Pencil, Square, Circle, Diamond, ArrowUpRight, Type, Eraser, MousePointer2 } from "lucide-react";
import { GithubIcon } from "@/components/GithubIcon";
import { HeroSketch } from "@/components/landing/HeroSketch";
import { AuthModalProvider, HeroActions, NavActions } from "@/components/landing/AuthLinks";

// what the app actually does today; keep this list honest when features change
const FEATURES = [
  {
    title: "Neat or hand-drawn",
    body: "Switch any shape between crisp lines and a sketchy, hand-drawn look. Rectangles, ellipses, diamonds, arrows, freehand and text.",
  },
  {
    title: "Rooms that keep your work",
    body: "With an account, every board lives in a room. Close the tab, come back tomorrow, and it's where you left it.",
  },
  {
    title: "Share a live link",
    body: "Start a session and anyone with the link draws with you in real time. Stop it, and the link stops working.",
  },
];

// mirrors the real toolbar in components/Toolbar.tsx, so the preview looks like the app
const TOOLBAR = [MousePointer2, Pencil, Square, Circle, Diamond, ArrowUpRight, Type, Eraser];

function Logo() {
  return (
    <Link
      href="/"
      className="flex items-center gap-2 rounded-md focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#6ea2f8]"
    >
      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-white">
        <Pencil className="h-4 w-4 text-[#121a2e]" />
      </span>
      <span className="font-display text-xl font-bold tracking-tight text-[#e8ecf6]">thinkdraw</span>
    </Link>
  );
}

export default function Home() {
  return (
    <AuthModalProvider>
      <div className="landing-board min-h-dvh text-[#e8ecf6]">
        <header className="mx-auto flex max-w-6xl items-center justify-between px-5 py-5 sm:px-8">
          <Logo />
          <NavActions />
        </header>

        <main>
          <section className="mx-auto grid max-w-6xl items-center gap-12 px-5 pb-16 pt-8 sm:px-8 sm:pb-20 sm:pt-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-14 lg:pt-16">
            <div>
              <h1 className="font-display max-lg:text-balance text-[clamp(2.5rem,12.5vw,3.75rem)] font-extrabold leading-[0.95] tracking-[-0.035em] lg:text-[4.5rem]">
                Sketch it out before you build it.
              </h1>
              <p className="mt-6 max-w-md text-base sm:text-lg leading-relaxed text-[#9aa8c7]">
                A whiteboard for diagrams that look drawn by hand. Start on a blank canvas right now, no account needed.
              </p>
              <div className="mt-9">
                <HeroActions />
              </div>
              <p className="mt-4 text-sm text-[#9aa8c7]">Without an account, your drawing stays in this browser.</p>
            </div>

            {/* a window onto the real (dark) canvas */}
            <div className="overflow-hidden rounded-2xl bg-[#121216] shadow-[0_30px_60px_-30px_rgba(2,6,20,0.75)] ring-1 ring-white/10">
              <div className="flex items-center justify-center border-b border-white/5 py-3">
                <div
                  className="flex items-center gap-0.5 rounded-xl border border-white/5 bg-[#232329] p-1"
                  aria-hidden="true"
                >
                  {TOOLBAR.map((Icon, i) => (
                    <span
                      key={i}
                      className={`flex h-7 w-7 items-center justify-center rounded-lg sm:h-8 sm:w-8 ${
                        i === 2 ? "bg-[#4a8cf7] text-white" : "text-neutral-300"
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                    </span>
                  ))}
                </div>
              </div>
              <div className="canvas-dots px-2 py-5 sm:py-6 sm:px-6">
                <HeroSketch />
              </div>
            </div>
          </section>

          <section className="border-t border-white/10 bg-[#0c1326]/60">
            <div className="mx-auto grid max-w-6xl gap-10 px-5 py-12 sm:py-16 sm:px-8 md:grid-cols-3 md:gap-12">
              {FEATURES.map((f) => (
                <div key={f.title}>
                  <h2 className="font-display text-xl font-bold tracking-tight">{f.title}</h2>
                  <p className="mt-2 max-w-sm leading-relaxed text-[#9aa8c7]">{f.body}</p>
                </div>
              ))}
            </div>
          </section>
        </main>

        <footer className="border-t border-white/10">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-8 text-sm text-[#9aa8c7] sm:px-8">
            <p>thinkdraw, a whiteboard for thinking out loud.</p>
            <a
              href="https://github.com/KanishkaVerma054/whiteboard-app"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="GitHub repository"
              className="rounded-md p-1 transition-colors hover:text-[#e8ecf6] focus-visible:outline-2 focus-visible:outline-[#6ea2f8]"
            >
              <GithubIcon className="h-5 w-5" />
            </a>
          </div>
        </footer>
      </div>
    </AuthModalProvider>
  );
}
