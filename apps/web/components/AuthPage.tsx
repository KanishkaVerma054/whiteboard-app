"use client";
import { useState } from "react";
import axios from "axios";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Eye, EyeOff, Loader2, Pencil, X } from "lucide-react";
import { HTTP_BACKEND } from "@/config";
import { safeCallbackUrl, setToken } from "@/lib/auth";

const inputClass =
  "w-full rounded-lg border border-neutral-700 bg-neutral-900 px-4 py-2.5 text-sm text-white placeholder:text-neutral-500 outline-none transition focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 disabled:opacity-60";

const labelClass = "mb-1.5 block text-sm font-semibold text-neutral-200";

export const AuthPage = ({ isSignin }: { isSignin: boolean }) => {
  const router = useRouter();
  // where to go after sign-in, e.g. the room that sent us here (like CollabyDraw's signin-form.tsx:27)
  const searchParams = useSearchParams();
  const callbackUrl = safeCallbackUrl(searchParams.get("callbackUrl"));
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
    router.push(callbackUrl);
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

  const handleClose = () => {
    if (window.history.length > 1) router.back();
    else router.push("/");
  };

  return (
    <div className="flex min-h-screen w-screen items-center justify-center bg-neutral-950 px-4">
      <div className="relative w-full max-w-md rounded-xl border border-neutral-800 bg-neutral-900 px-6 py-10 text-white shadow-2xl sm:px-10">
        <button
          type="button"
          onClick={handleClose}
          aria-label="Close"
          className="absolute right-4 top-4 rounded-md p-1 text-neutral-400 transition hover:bg-neutral-800 hover:text-white"
        >
          <X className="h-5 w-5" />
        </button>

        {/* Logo */}
        <Link href="/" className="mb-6 flex items-center justify-center gap-2">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-white">
            <Pencil className="h-5 w-5 text-neutral-900" />
          </span>
          <span className="text-2xl font-bold tracking-tight">Whiteboard</span>
        </Link>

        <p className="mx-auto mb-8 max-w-xs text-center text-sm text-neutral-300">
          {isSignin
            ? "Welcome back! Sign in to save your drawings and share them with others."
            : "Create a free account to save your drawings and collaborate in real time."}
        </p>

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
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1.5 text-neutral-400 hover:text-white"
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
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-500 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-400 disabled:opacity-60"
          >
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            {isSignin ? (busy ? "Signing in..." : "Sign in") : busy ? "Creating account..." : "Create account"}
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-neutral-400">
          {isSignin ? "Don't have an account? " : "Already have an account? "}
          <Link href={switchHref} className="font-semibold text-indigo-400 hover:text-indigo-300 hover:underline">
            {isSignin ? "Create one" : "Sign in"}
          </Link>
        </p>
      </div>
    </div>
  );
};
