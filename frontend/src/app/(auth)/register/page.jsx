"use client";

import { useState } from "react";
import Link from "next/link";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle, Building2, CheckCircle2, Eye, EyeOff } from "lucide-react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { AuthSplitLayout } from "@/components/auth/AuthSplitLayout";
import { FormField } from "@/components/form-field";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { apiRequest } from "@/services/apiClient";

const registerSchema = z.object({
  fullName: z.string().trim().min(2, "Enter your full name."),
  email: z.string().trim().email("Enter a valid work email address."),
  organizationName: z.string().trim().optional(),
  password: z.string().min(10, "Password must be at least 10 characters long."),
});

export default function RegisterPage() {
  const [showPassword, setShowPassword] = useState(false);
  const [serverError, setServerError] = useState("");
  const [created, setCreated] = useState(null);

  const form = useForm({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      fullName: "",
      email: "",
      organizationName: "",
      password: "",
    },
  });

  async function onSubmit(values) {
    setServerError("");
    try {
      const res = await apiRequest("/auth/register", {
        method: "POST",
        skipAuth: true,
        organizationId: null,
        body: JSON.stringify({
          full_name: values.fullName,
          email: values.email,
          password: values.password,
          organization_name: values.organizationName || null,
        }),
      });
      setCreated(res);
    } catch (err) {
      setServerError(err.message || "Registration failed.");
    }
  }

  return (
    <AuthSplitLayout>
      {created ? (
        <div className="space-y-4">
          <div className="flex size-10 items-center justify-center rounded-lg bg-success-subtle text-success">
            <CheckCircle2 className="size-5" />
          </div>
          <h1 className="text-2xl font-semibold tracking-[-0.025em] text-foreground">
            Verify your email address
          </h1>
          <p className="text-sm leading-relaxed text-muted-foreground">
            We sent a verification link to{" "}
            <span className="font-medium text-foreground">{created.user.email}</span>.
            Confirm your email address to activate your workspace and sign in.
          </p>
          <Button asChild size="lg" className="w-full">
            <Link href="/login">Proceed to Sign In</Link>
          </Button>
        </div>
      ) : (
        <div>
          <div className="space-y-1.5">
            <h1 className="text-2xl font-semibold tracking-[-0.025em] text-foreground">
              Create your workspace
            </h1>
            <p className="text-sm text-muted-foreground">
              Set up an isolated organization workspace with role-based permissions and configurable workflows.
            </p>
          </div>

          {serverError ? (
            <Alert variant="destructive" className="mt-5">
              <AlertCircle className="size-4" />
              <AlertDescription>{serverError}</AlertDescription>
            </Alert>
          ) : null}

          <form
            className="mt-6 space-y-4"
            onSubmit={form.handleSubmit(onSubmit)}
            noValidate
          >
            <FormField
              label="Full name"
              htmlFor="full-name"
              error={form.formState.errors.fullName?.message}
            >
              <Input
                id="full-name"
                placeholder="Priya Sharma"
                className="h-9"
                aria-invalid={Boolean(form.formState.errors.fullName) || undefined}
                {...form.register("fullName")}
              />
            </FormField>

            <FormField
              label="Work email"
              htmlFor="reg-email"
              error={form.formState.errors.email?.message}
            >
              <Input
                id="reg-email"
                type="email"
                placeholder="priya@acme.legal"
                className="h-9"
                aria-invalid={Boolean(form.formState.errors.email) || undefined}
                {...form.register("email")}
              />
            </FormField>

            <FormField
              label="Organization name"
              htmlFor="org-name"
              error={form.formState.errors.organizationName?.message}
            >
              <Input
                id="org-name"
                placeholder="Acme Legal Ops"
                className="h-9"
                aria-invalid={Boolean(form.formState.errors.organizationName) || undefined}
                {...form.register("organizationName")}
              />
            </FormField>

            <FormField
              label="Password"
              htmlFor="reg-password"
              description="Minimum 10 characters."
              error={form.formState.errors.password?.message}
            >
              <div className="relative">
                <Input
                  id="reg-password"
                  type={showPassword ? "text" : "password"}
                  placeholder="Create a strong password"
                  className="h-9 pr-10"
                  aria-invalid={Boolean(form.formState.errors.password) || undefined}
                  {...form.register("password")}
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

            <Button
              type="submit"
              className="w-full"
              size="lg"
              loading={form.formState.isSubmitting}
            >
              <Building2 className="size-4" />
              Create Account & Workspace
            </Button>
          </form>

          <p className="mt-6 border-t border-border pt-5 text-center text-xs text-muted-foreground">
            Already have an account?{" "}
            <Link
              href="/login"
              className="font-semibold text-foreground underline-offset-4 hover:underline"
            >
              Sign in
            </Link>
          </p>
        </div>
      )}
    </AuthSplitLayout>
  );
}
