"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle, ArrowLeft, Eye, EyeOff, Globe, Lock, ShieldCheck } from "lucide-react";
import { Controller, useForm } from "react-hook-form";
import { z } from "zod";
import { AuthSplitLayout } from "@/components/auth/AuthSplitLayout";
import { FormField } from "@/components/form-field";
import { useToast } from "@/components/toast-provider";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/services/apiClient";

const loginSchema = z.object({
  email: z.string().trim().email("Enter a valid work email address."),
  password: z.string().min(1, "Password is required."),
  rememberSession: z.boolean().optional(),
});

const mfaSchema = z.object({
  code: z.string().trim().min(6, "Enter your 6-digit authenticator or recovery code."),
});

export default function LoginPage() {
  const router = useRouter();
  const { completeAuthSession } = useAuth();
  const { notify } = useToast();

  const [showPassword, setShowPassword] = useState(false);
  const [mfaChallengeToken, setMfaChallengeToken] = useState(null);
  const [serverError, setServerError] = useState("");

  const loginForm = useForm({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      email: "",
      password: "",
      rememberSession: true,
    },
  });

  const mfaForm = useForm({
    resolver: zodResolver(mfaSchema),
    defaultValues: {
      code: "",
    },
  });

  async function onSubmitCredentials(values) {
    setServerError("");
    try {
      const data = await apiRequest("/auth/login", {
        method: "POST",
        skipAuth: true,
        organizationId: null,
        body: JSON.stringify({
          email: values.email,
          password: values.password,
        }),
      });

      if (typeof window !== "undefined") {
        window.localStorage.setItem(
          "pactforge_remember_session",
          values.rememberSession ? "1" : "0"
        );
      }

      if (data.status === "mfa_required") {
        setMfaChallengeToken(data.mfa_challenge_token);
        notify({
          title: "Two-factor verification required",
          description: "Enter the 6-digit code from your authenticator app.",
          tone: "info",
        });
      } else {
        completeAuthSession(data);
        notify({ title: "Signed in", tone: "success" });
        router.push("/dashboard");
      }
    } catch (err) {
      setServerError(err.message || "Unable to sign in. Check your credentials and try again.");
    }
  }

  async function onSubmitMfa(values) {
    setServerError("");
    try {
      const data = await apiRequest("/auth/mfa/verify", {
        method: "POST",
        skipAuth: true,
        organizationId: null,
        body: JSON.stringify({
          mfa_challenge_token: mfaChallengeToken,
          code: values.code.trim(),
        }),
      });
      completeAuthSession(data);
      notify({ title: "Verification successful", tone: "success" });
      router.push("/dashboard");
    } catch (err) {
      setServerError(err.message || "Invalid verification code.");
    }
  }

  async function handleGoogleSignIn() {
    setServerError("");
    try {
      const res = await apiRequest("/auth/oauth/google/start", {
        method: "GET",
        skipAuth: true,
        organizationId: null,
      });
      if (res?.authorization_url) {
        window.location.href = res.authorization_url;
      }
    } catch (err) {
      setServerError(err.message || "Google sign-in is currently unavailable.");
    }
  }

  return (
    <AuthSplitLayout>
      <div>
        <div className="space-y-1.5">
          <h1 className="text-2xl font-semibold tracking-[-0.025em] text-foreground">
            {mfaChallengeToken ? "Verify two-factor code" : "Sign in to your workspace"}
          </h1>
          <p className="text-sm text-muted-foreground">
            {mfaChallengeToken
              ? "Enter a 6-digit authenticator code or single-use recovery code to continue."
              : "Access your organization contracts, approvals, and documents."}
          </p>
        </div>

        {serverError ? (
          <Alert variant="destructive" className="mt-5">
            <AlertCircle className="size-4" />
            <AlertDescription>{serverError}</AlertDescription>
          </Alert>
        ) : null}

        {!mfaChallengeToken ? (
          <form
            className="mt-6 space-y-4"
            onSubmit={loginForm.handleSubmit(onSubmitCredentials)}
            noValidate
          >
            <FormField
              label="Work email"
              htmlFor="email"
              error={loginForm.formState.errors.email?.message}
            >
              <Input
                id="email"
                type="email"
                autoComplete="email"
                placeholder="counsel@company.com"
                className="h-9"
                aria-invalid={Boolean(loginForm.formState.errors.email) || undefined}
                {...loginForm.register("email")}
              />
            </FormField>

            <FormField
              label="Password"
              htmlFor="password"
              error={loginForm.formState.errors.password?.message}
              rightSlot={
                <Link
                  href="/forgot-password"
                  className="text-xs font-medium text-muted-foreground transition-colors hover:text-foreground hover:underline"
                >
                  Forgot password?
                </Link>
              }
            >
              <div className="relative">
                <Input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  placeholder="Enter your password"
                  className="h-9 pr-10"
                  aria-invalid={Boolean(loginForm.formState.errors.password) || undefined}
                  {...loginForm.register("password")}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Hide input" : "Reveal input"}
                  title={showPassword ? "Hide password" : "Show password"}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground transition-colors hover:text-foreground"
                >
                  {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
            </FormField>

            <Controller
              name="rememberSession"
              control={loginForm.control}
              render={({ field }) => (
                <label className="flex cursor-pointer select-none items-center gap-2 text-xs text-muted-foreground">
                  <Checkbox
                    checked={Boolean(field.value)}
                    onCheckedChange={(checked) => field.onChange(Boolean(checked))}
                  />
                  <span>Remember this session on this device</span>
                </label>
              )}
            />

            <Button
              type="submit"
              className="w-full"
              size="lg"
              loading={loginForm.formState.isSubmitting}
            >
              <Lock className="size-3.5" />
              Sign In
            </Button>

            <div className="relative flex items-center py-1">
              <Separator className="flex-1" />
              <span className="px-3 text-[11px] uppercase tracking-wider text-muted-foreground">
                Or
              </span>
              <Separator className="flex-1" />
            </div>

            <Button
              type="button"
              variant="outline"
              size="lg"
              className="w-full"
              onClick={handleGoogleSignIn}
            >
              <Globe className="size-4 text-muted-foreground" strokeWidth={1.75} />
              Continue with Google
            </Button>
          </form>
        ) : (
          <form
            className="mt-6 space-y-4"
            onSubmit={mfaForm.handleSubmit(onSubmitMfa)}
            noValidate
          >
            <FormField
              label="Authenticator or Recovery Code"
              htmlFor="mfa-code"
              error={mfaForm.formState.errors.code?.message}
            >
              <Input
                id="mfa-code"
                autoFocus
                placeholder="123456 or ABCD-EFGH"
                className="h-9 font-mono-meta tracking-wider"
                aria-invalid={Boolean(mfaForm.formState.errors.code) || undefined}
                {...mfaForm.register("code")}
              />
            </FormField>

            <Button
              type="submit"
              className="w-full"
              size="lg"
              loading={mfaForm.formState.isSubmitting}
            >
              <ShieldCheck className="size-4" />
              Verify & Sign In
            </Button>

            <Button
              type="button"
              variant="ghost"
              className="w-full"
              onClick={() => {
                setMfaChallengeToken(null);
                mfaForm.reset();
                setServerError("");
              }}
            >
              Use another account
            </Button>
          </form>
        )}

        <div className="mt-7 space-y-2.5 border-t border-border pt-5 text-center text-xs text-muted-foreground">
          <div>
            New to Clausen?{" "}
            <Link
              href="/register"
              className="font-semibold text-foreground underline-offset-4 hover:underline"
            >
              Create an organization
            </Link>
          </div>
          <div>
            <Link
              href="/"
              className="inline-flex items-center gap-1 text-muted-foreground transition-colors hover:text-foreground"
            >
              <ArrowLeft className="size-3" />
              Back to product overview
            </Link>
          </div>
        </div>
      </div>
    </AuthSplitLayout>
  );
}
