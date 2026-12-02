"use client";

import { Button } from "@/components/ui/button";

export function OAuthButtons() {
  const googleEnabled = process.env.NEXT_PUBLIC_GOOGLE_OAUTH_ENABLED === "true";
  const githubEnabled = process.env.NEXT_PUBLIC_GITHUB_OAUTH_ENABLED === "true";

  if (!googleEnabled && !githubEnabled) return null;

  return (
    <div className="grid grid-cols-2 gap-4">
      {googleEnabled && (
        <Button
          variant="outline"
          type="button"
          onClick={() => (window.location.href = "/api/auth/google")}
        >
          Google
        </Button>
      )}
      {githubEnabled && (
        <Button
          variant="outline"
          type="button"
          onClick={() => (window.location.href = "/api/auth/github")}
        >
          GitHub
        </Button>
      )}
    </div>
  );
}
