import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest
} from "@jest/globals";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import Constants, { ExecutionEnvironment } from "expo-constants";
import { Platform } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import SignInScreen from "../src/app/sign-in";
import * as session from "../src/session";
import { ClientFailure } from "../src/auth/transport";
import { deferred, harness } from "./auth-fixtures";

const publicEnv = [
  "EXPO_PUBLIC_API_URL",
  "EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID",
  "EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID"
] as const;
const originalEnv = publicEnv.map((key) => process.env[key]);
beforeEach(() => {
  // Baseline: a configured iOS development build with Google client IDs.
  process.env.EXPO_PUBLIC_API_URL = "https://api.example.invalid";
  process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID =
    "synthetic-web.apps.googleusercontent.com";
  process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID =
    "synthetic-ios.apps.googleusercontent.com";
  jest.replaceProperty(Platform, "OS", "ios");
  jest.replaceProperty(
    Constants,
    "executionEnvironment",
    ExecutionEnvironment.Bare
  );
});
afterEach(() => {
  publicEnv.forEach((key, index) => {
    const value = originalEnv[index];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  });
  jest.restoreAllMocks();
});
const googleButton = () =>
  screen.queryByRole("button", { name: "Continue with Google" });
const setupNotice =
  "Google sign-in isn’t set up in this build. You can explore the demo above.";
const previewNotice =
  "Sign-in isn’t available in this preview. You can explore the demo above.";

async function open() {
  const controller = harness(null).controller;
  const signIn = jest.spyOn(controller, "signIn").mockResolvedValue(undefined);
  const enterDemo = jest.fn();
  jest.spyOn(session, "useSession").mockReturnValue({
    session: { status: "signed-out" },
    controller,
    enterDemo,
    exitDemo: jest.fn()
  });
  await render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 24, right: 0, bottom: 34, left: 0 }
      }}
    >
      <SignInScreen />
    </SafeAreaProvider>
  );
  return { signIn, enterDemo };
}
async function press(name: string) {
  await act(async () => fireEvent.press(screen.getByRole("button", { name })));
}

describe("sign-in screen", () => {
  it("highlights shipped features on one line each", async () => {
    await open();
    expect(
      screen.getByText("Take control of your finances with PocketFinance")
    ).toBeVisible();
    expect(screen.getByLabelText("What you can do")).toBeVisible();
    for (const label of [
      "Log income and expenses in seconds",
      "Move money between accounts",
      "See your spending by category"
    ])
      expect(screen.getByText(label)).toHaveProp("numberOfLines", 1);
  });

  it("offers only Google sign-in and the demo, with no password fields or sign-up link", async () => {
    const { signIn, enterDemo } = await open();
    expect(screen.getByText("PocketFinance")).toBeVisible();
    expect(
      screen.getByRole("header", { name: "Sign in screen" })
    ).toBeVisible();
    expect(screen.queryByLabelText("Email address")).toBeNull();
    expect(screen.queryByLabelText("Password")).toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.queryByText(/create account/i)).toBeNull();
    await press("Continue with Google");
    expect(signIn).toHaveBeenCalledTimes(1);
    expect(signIn).toHaveBeenCalledWith();
    await press("Explore demo screens without signing in");
    expect(enterDemo).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["the web client ID is missing", "EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID"],
    ["the iOS client ID is missing on iOS", "EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID"],
    ["it runs in Expo Go", null]
  ] as const)(
    "explains that Google isn't set up, keeping the demo, when %s",
    async (_reason, missing) => {
      if (missing) delete process.env[missing];
      else
        jest.replaceProperty(
          Constants,
          "executionEnvironment",
          ExecutionEnvironment.StoreClient
        );
      const { enterDemo } = await open();
      expect(googleButton()).toBeNull();
      expect(screen.getByText(setupNotice)).toBeVisible();
      await press("Explore demo screens without signing in");
      expect(enterDemo).toHaveBeenCalledTimes(1);
    }
  );

  it("shows Google on Android without an iOS client ID", async () => {
    delete process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;
    jest.replaceProperty(Platform, "OS", "android");
    await open();
    expect(googleButton()).toBeEnabled();
    expect(screen.queryByText(setupNotice)).toBeNull();
  });

  it.each([
    ["on web", () => jest.replaceProperty(Platform, "OS", "web")],
    ["without an API URL", () => delete process.env.EXPO_PUBLIC_API_URL]
  ] as const)(
    "offers only the demo with a preview note %s",
    async (_reason, configure) => {
      configure();
      const { enterDemo } = await open();
      expect(googleButton()).toBeNull();
      expect(screen.getByText(previewNotice)).toBeVisible();
      await press("Explore demo screens without signing in");
      expect(enterDemo).toHaveBeenCalledTimes(1);
    }
  );

  it("explains a refused Google sign-in without revealing why", async () => {
    const { signIn } = await open();
    signIn.mockRejectedValueOnce(new ClientFailure("invalid"));
    await press("Continue with Google");
    expect(screen.getByText("Sign-in unavailable")).toBeVisible();
    expect(
      screen.getByText(
        "We couldn’t sign you in with this Google account. Try again or use a different account."
      )
    ).toBeVisible();
    signIn.mockRejectedValueOnce(new ClientFailure("network"));
    await press("Continue with Google");
    expect(
      screen.getByText(
        "Cannot reach PocketFinance. Check your connection and try again."
      )
    ).toBeVisible();
  });

  it("locks while signing in and prevents duplicate requests", async () => {
    const pending = deferred<void>();
    const { signIn } = await open();
    signIn.mockReturnValueOnce(pending.promise);
    await press("Continue with Google");
    expect(
      screen.getByRole("button", { name: "Continue with Google" })
    ).toBeDisabled();
    expect(
      screen.getByRole("button", {
        name: "Explore demo screens without signing in"
      })
    ).toBeDisabled();
    await press("Continue with Google");
    expect(signIn).toHaveBeenCalledTimes(1);
    await act(async () => pending.resolve());
    expect(googleButton()).toBeEnabled();
  });
});
