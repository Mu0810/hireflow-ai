"use client";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { loginSchema, LoginInput } from "@hireflow/shared";
import { api } from "@/lib/api";
import { useAuthStore } from "@/stores/auth-store";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { OAuthButtons } from "@/components/auth/oauth-buttons";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

export default function LoginPage() {
  const router = useRouter();
  const setAuth = useAuthStore((s) => s.setAuth);
  const [error, setError] = useState<string | null>(null);
  const registrationEnabled =
    process.env.NEXT_PUBLIC_REGISTRATION_ENABLED !== "false";
  const demoRecruiterEmail = process.env.NEXT_PUBLIC_DEMO_RECRUITER_EMAIL;
  const demoCandidateEmail = process.env.NEXT_PUBLIC_DEMO_CANDIDATE_EMAIL;
  const passwordResetEnabled =
    process.env.NEXT_PUBLIC_PASSWORD_RESET_ENABLED !== "false";

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<LoginInput>({
    resolver: zodResolver(loginSchema),
  });

  const onSubmit = async (data: LoginInput) => {
    try {
      setError(null);
      const res = await api.post("/api/auth/login", data);
      const { user, accessToken } = res.data.data;
      setAuth(user, accessToken);
      router.push("/dashboard");
    } catch (err: any) {
      setError(err.response?.data?.error || "Login failed");
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center p-6">
      <div className="w-full max-w-md space-y-6 rounded-lg border p-8 shadow-sm">
        <h1 className="text-2xl font-bold">Sign in to HireFlow</h1>
        {(demoRecruiterEmail || demoCandidateEmail) && (
          <div className="rounded-md border bg-muted/40 p-4">
            <p className="text-sm font-medium">Demo accounts</p>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              {demoRecruiterEmail && (
                <button
                  type="button"
                  className="rounded-md border bg-background p-2 text-left text-xs hover:bg-muted"
                  onClick={() => setValue("email", demoRecruiterEmail)}
                >
                  <span className="block font-medium">Recruiter</span>
                  <span className="break-all text-muted-foreground">{demoRecruiterEmail}</span>
                </button>
              )}
              {demoCandidateEmail && (
                <button
                  type="button"
                  className="rounded-md border bg-background p-2 text-left text-xs hover:bg-muted"
                  onClick={() => setValue("email", demoCandidateEmail)}
                >
                  <span className="block font-medium">Candidate</span>
                  <span className="break-all text-muted-foreground">{demoCandidateEmail}</span>
                </button>
              )}
            </div>
            <p className="mt-3 text-xs text-muted-foreground">
              The demo runs on free servers that sleep when idle, so the first sign-in after a
              while can take up to two minutes.
            </p>
          </div>
        )}
        {error && <p className="text-sm text-red-500">{error}</p>}
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div>
            <Label htmlFor="email">Email</Label>
            <Input id="email" type="email" {...register("email")} />
            {errors.email && <p className="text-xs text-red-500">{errors.email.message}</p>}
          </div>
          <div>
            <Label htmlFor="password">Password</Label>
            <Input id="password" type="password" {...register("password")} />
            {errors.password && <p className="text-xs text-red-500">{errors.password.message}</p>}
          </div>
          <Button type="submit" className="w-full" disabled={isSubmitting}>
            {isSubmitting ? "Signing in..." : "Sign in"}
          </Button>
        </form>
        <OAuthButtons />
        {registrationEnabled && (
          <p className="text-center text-sm">
            Don&apos;t have an account?{" "}
            <Link href="/register" className="text-primary underline">
              Sign up
            </Link>
          </p>
        )}
        {passwordResetEnabled && (
          <p className="text-center text-sm">
            <Link href="/forgot-password" className="text-muted-foreground underline">
              Forgot password?
            </Link>
          </p>
        )}
      </div>
    </div>
  );
}
