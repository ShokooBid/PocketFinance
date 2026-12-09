// Rendering-free rules for the sign-in screen. Google is the only sign-in
// method; web previews and Expo Go can only open the demo.
import { ClientFailure, failureMessage } from "./auth/transport";

export type SignInAvailability = "google" | "google-missing" | "preview";

export function signInAvailability(input: {
  platform: string;
  apiUrl: string | undefined;
  googleConfigured: boolean;
}): SignInAvailability {
  if (input.platform === "web" || !input.apiUrl) return "preview";
  return input.googleConfigured ? "google" : "google-missing";
}

export const availabilityNotice: Record<
  Exclude<SignInAvailability, "google">,
  string
> = {
  preview:
    "Sign-in isn’t available in this preview. You can explore the demo above.",
  "google-missing":
    "Google sign-in isn’t set up in this build. You can explore the demo above."
};

export type SignInFeatureIcon = "entry" | "transfer" | "report";

// Highlights shown on the sign-in screen. Each one must describe a shipped
// feature, not a planned one.
export const signInFeatures: readonly {
  icon: SignInFeatureIcon;
  // Short enough for one line on a 320pt-wide phone.
  label: string;
}[] = [
  { icon: "entry", label: "Log income and expenses in seconds" },
  { icon: "transfer", label: "Move money between accounts" },
  { icon: "report", label: "See your spending by category" }
];

// The API answers every refused Google sign-in (unverified email, an email
// already used by another account, a disabled user) with the same 401, so
// accounts cannot be probed. Say something true for all of them.
export function signInFailureMessage(error: unknown) {
  if (error instanceof ClientFailure && error.kind === "invalid")
    return "We couldn’t sign you in with this Google account. Try again or use a different account.";
  return failureMessage(error);
}
