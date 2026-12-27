"use client";
import { useState } from "react";
import axios from "axios";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Eye, EyeOff, Loader2, Pencil, X } from "lucide-react";
import { HTTP_BACKEND } from "@/config";
import { safeCallbackUrl, setToken } from "@/lib/auth";

// "navy": the home page and /signin, /signup. "neutral": the near-black look of the canvas dialogs
// (ShareDialogs' Modal: neutral-900 card, indigo accents), used by the canvas share popup.
export type AuthTheme = "navy" | "neutral";

const THEMES = {
  navy: {
    card: "border-white/10 bg-[#18223a] text-[#e8ecf6] shadow-[0_30px_60px_-30px_rgba(2,6,20,0.8)]",
    input:
      "border-white/15 bg-[#0f1628] text-[#e8ecf6] placeholder:text-[#6f7c99] focus:border-[#6ea2f8] focus:ring-[#6ea2f8]",
    label: "text-[#d5dcec]",
    muted: "text-[#9aa8c7]",
    title: "",
    submit: "bg-[#2f6fe0] hover:bg-[#245bc0]",
    link: "text-[#6ea2f8] hover:text-[#9cc0fb]",
  },
  neutral: {
    card: "border-neutral-800 bg-neutral-900 text-white shadow-2xl",
    input:
      "border-neutral-700 bg-neutral-950 text-white placeholder:text-neutral-500 focus:border-indigo-500 focus:ring-indigo-500",
    label: "text-neutral-200",
    muted: "text-neutral-400",
    title: "text-indigo-300",
    submit: "bg-indigo-500 hover:bg-indigo-400",
    link: "text-indigo-400 hover:text-indigo-300",
  },
} satisfies Record<AuthTheme, Record<string, string>>;

type AuthCardProps = {
  isSignin: boolean;
  callbackUrl: string;
  onClose: () => void;
  // when given (the popup on the home page), "Create one" / "Sign in" swaps the form in place
  // instead of navigating to the other auth page
  onSwitch?: () => void;
  // id for the heading, so a dialog can point aria-labelledby at it
  titleId?: string;
  // replaces the logo + welcome text above the form (the canvas share popup puts "Live collaboration" here)
  header?: { title: string; description: string };
  // called after a successful sign-in instead of navigating to callbackUrl
  onSuccess?: () => void;
  theme?: AuthTheme;
};

// The sign-in / sign-up card on its own: used by the /signin and /signup pages and by AuthModal.
export const AuthCard = ({
  isSignin,
  callbackUrl,
  onClose,
  onSwitch,
  titleId,
  header,
  onSuccess,
  theme = "navy",
}: AuthCardProps) => {
  const router = useRouter();
  const t = THEMES[theme];
  const inputClass = `w-full rounded-lg border px-4 py-2.5 text-base outline-none transition focus:ring-1 disabled:opacity-60 md:text-sm ${t.input}`; // 16px on phones: iOS zooms the page into smaller inputs
  const labelClass = `mb-1.5 block text-sm font-semibold ${t.label}`;
  const switchClass = `font-semibold hover:underline ${t.link}`;
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The other auth page, keeping callbackUrl so the user still lands where they started
  // (e.g. /canvas?share=1 reopens the share dialog after creating an account).
  const switchHref = `${isSignin ? "/signup" : "/signin"}?callbackUrl=${encodeURIComponent(callbackUrl)}`;

  // Same limits as CreateUserSchema / SigninSchema in packages/common, checked here so the user
  // gets a specific message instead of the server's generic "Incorrect inputs".
  const validate = (): string | null => {
    if (!isSignin && (name.trim().length < 3 || name.trim().length > 20)) return "Name must be 3–20 characters";
    if (username.trim().length < 3 || username.trim().length > 50) return "Enter a valid email address";
    if (!password) return "Enter your password";
    return null;
  };

  const signin = async () => {
    const res = await axios.post(`${HTTP_BACKEND}/signin`, { username: username.trim(), password });
    // /signin answers 200 with { message } (no token) when the inputs fail validation
    if (!res.data.token) throw new Error(res.data.message ?? "Sign in failed");
    setToken(res.data.token);
    if (onSuccess) onSuccess();
    else router.push(callbackUrl);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const invalid = validate();
    if (invalid) {
      setError(invalid);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (!isSignin) {
        const res = await axios.post(`${HTTP_BACKEND}/signup`, {
          username: username.trim(),
          password,
          name: name.trim(),
        });
        if (!res.data.userId) throw new Error(res.data.message ?? "Sign up failed");
      }
      // after signup, sign straight in so the user goes back to callbackUrl without retyping
      await signin();
    } catch (e) {
      // 403 (wrong password / no user) and 411 (user exists) land here as AxiosErrors
      if (axios.isAxiosError(e)) setError(e.response?.data?.message ?? "Request failed");
      else setError(e instanceof Error ? e.message : "Request failed");
      setBusy(false);
    }
    // on success busy stays true: the page is navigating away
  };

  const handleSwitch = () => {
    setError(null);
    onSwitch?.();
  };

  return (
    <div className={`relative w-full max-w-md rounded-2xl border px-5 py-8 sm:px-10 sm:py-10 ${t.card}`}>
      <button
        type="button"
        onClick={onClose}
        aria-label="Close"
        className={`absolute right-4 top-4 rounded-md p-1 transition hover:bg-white/10 hover:text-white ${t.muted}`}
      >
        <X className="h-5 w-5" />
      </button>

      {header ? (
        <>
          <h2 id={titleId} className={`font-display mb-3 text-center text-2xl font-bold tracking-tight ${t.title}`}>
            {header.title}
          </h2>
          <p className={`mx-auto mb-8 max-w-xs text-center text-sm leading-relaxed ${t.muted}`}>{header.description}</p>
        </>
      ) : (
        <>
          {/* Logo */}
          <Link href="/" className="mb-6 flex items-center justify-center gap-2">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-white">
              <Pencil className="h-5 w-5 text-[#121a2e]" />
            </span>
            <span id={titleId} className="font-display text-2xl font-bold tracking-tight">
              thinkdraw
            </span>
          </Link>

          <p className={`mx-auto mb-8 max-w-xs text-center text-sm ${t.muted}`}>
            {isSignin
              ? "Welcome back! Sign in to save your drawings and share them with others."
              : "Create a free account to save your drawings and collaborate in real time."}
          </p>
        </>
      )}

      {/* O-Auth buttons go here later, followed by an "or" divider */}

      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        {!isSignin && (
          <div>
            <label htmlFor="name" className={labelClass}>
              Name
            </label>
            <input
              id="name"
              type="text"
              autoComplete="name"
              placeholder="Enter your name"
              value={name}
              disabled={busy}
              onChange={(e) => setName(e.target.value)}
              className={inputClass}
            />
          </div>
        )}

        <div>
          <label htmlFor="email" className={labelClass}>
            Email address
          </label>
          <input
            id="email"
            type="email"
            autoComplete="email"
            placeholder="Enter your email address"
            value={username}
            disabled={busy}
            onChange={(e) => setUsername(e.target.value)}
            className={inputClass}
          />
        </div>

        <div>
          <label htmlFor="password" className={labelClass}>
            Password
          </label>
          <div className="relative">
            <input
              id="password"
              type={showPassword ? "text" : "password"}
              autoComplete={isSignin ? "current-password" : "new-password"}
              placeholder={isSignin ? "Enter your password" : "Create a password"}
              value={password}
              disabled={busy}
              onChange={(e) => setPassword(e.target.value)}
              className={`${inputClass} pr-11`}
            />
            <button
              type="button"
              onClick={() => setShowPassword((s) => !s)}
              aria-label={showPassword ? "Hide password" : "Show password"}
              className={`absolute right-2 top-1/2 -translate-y-1/2 rounded p-1.5 hover:text-white ${t.muted}`}
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {error && (
          <p role="alert" className="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-400">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={busy}
          className={`flex w-full items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold text-white transition disabled:opacity-60 ${t.submit}`}
        >
          {busy && <Loader2 className="h-4 w-4 animate-spin" />}
          {isSignin ? (busy ? "Signing in..." : "Sign in") : busy ? "Creating account..." : "Create account"}
        </button>
      </form>

      <p className={`mt-6 text-center text-sm ${t.muted}`}>
        {isSignin ? "Don't have an account? " : "Already have an account? "}
        {onSwitch ? (
          <button type="button" onClick={handleSwitch} className={switchClass}>
            {isSignin ? "Create one" : "Sign in"}
          </button>
        ) : (
          <Link href={switchHref} className={switchClass}>
            {isSignin ? "Create one" : "Sign in"}
          </Link>
        )}
      </p>
    </div>
  );
};

// /signin and /signup: the card centred on the navy page
export const AuthPage = ({ isSignin }: { isSignin: boolean }) => {
  const router = useRouter();
  // where to go after sign-in, e.g. the room that sent us here (like CollabyDraw's signin-form.tsx:27)
  const searchParams = useSearchParams();
  const callbackUrl = safeCallbackUrl(searchParams.get("callbackUrl"));

  const handleClose = () => {
    if (window.history.length > 1) router.back();
    else router.push("/");
  };

  return (
    <div className="flex min-h-dvh w-full items-center justify-center landing-board px-4 py-8">
      <AuthCard isSignin={isSignin} callbackUrl={callbackUrl} onClose={handleClose} />
    </div>
  );
};
