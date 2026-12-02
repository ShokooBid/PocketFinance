import { useRef, useState } from "react";
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions
} from "react-native";
import {
  SafeAreaView,
  useSafeAreaInsets
} from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { googleConfigured } from "./auth/google";
import {
  availabilityNotice,
  signInAvailability,
  signInFailureMessage
} from "./sign-in-data";
import { useSession } from "./session";
import { StateNotice } from "./ui";
import {
  GoogleMark,
  SignInBanner,
  WalletIllustration,
  WalletMark
} from "./sign-in-artwork";
import { theme } from "./theme";

// Google is the only way to sign in. Builds that cannot use it (web preview,
// Expo Go, missing client IDs) offer the demo with a short explanation.
export function SignInForm() {
  const { session, controller, enterDemo } = useSession();
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { height } = useWindowDimensions();
  const compact = height < 740;
  const insets = useSafeAreaInsets();
  const locked = useRef(false);
  const availability = signInAvailability({
    platform: Platform.OS,
    apiUrl: process.env.EXPO_PUBLIC_API_URL,
    googleConfigured: googleConfigured()
  });

  async function submit() {
    if (locked.current) return;
    locked.current = true;
    setNotice(null);
    setBusy(true);
    try {
      await controller.signIn();
    } catch (error) {
      setNotice(signInFailureMessage(error));
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={styles.surface} edges={["left", "right", "bottom"]}>
      <StatusBar style="light" />
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.card}>
          <View
            style={[
              styles.banner,
              { height: insets.top + (compact ? 76 : 84) }
            ]}
          >
            <View style={StyleSheet.absoluteFill} pointerEvents="none">
              <SignInBanner />
            </View>
            <View style={[styles.brand, { paddingTop: insets.top + 12 }]}>
              <WalletMark />
              <Text style={styles.brandName}>PocketFinance</Text>
            </View>
          </View>
          <View style={[styles.content, compact && styles.compactContent]}>
            <View style={styles.hero}>
              <WalletIllustration size={compact ? 82 : 96} />
              <Text
                accessibilityRole="header"
                accessibilityLabel="Sign in screen"
                style={[styles.title, compact && styles.compactTitle]}
              >
                Sign In
              </Text>
              <Text style={styles.subtitle}>
                Track income, spending, and your monthly summary.
              </Text>
            </View>
            {session.status === "signed-out" && session.notice && (
              <Text accessibilityLiveRegion="polite" style={styles.feedback}>
                {session.notice}
              </Text>
            )}
            {availability === "google" && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Continue with Google"
                accessibilityHint="Signs in, or creates your account the first time."
                accessibilityState={{ disabled: busy, busy }}
                disabled={busy}
                onPress={() => {
                  void submit();
                }}
                style={({ pressed }) => [
                  styles.google,
                  pressed && styles.pressed,
                  busy && styles.disabled
                ]}
              >
                {busy ? (
                  <ActivityIndicator
                    accessible={false}
                    color={theme.color.primary}
                  />
                ) : (
                  <GoogleMark />
                )}
                <Text style={styles.googleText}>
                  {busy ? "Signing in…" : "Continue with Google"}
                </Text>
              </Pressable>
            )}
            {notice && (
              <StateNotice
                kind="error"
                title="Sign-in unavailable"
                message={notice}
              />
            )}
            {busy && (
              <StateNotice
                kind="loading"
                title="Signing in…"
                message="Please wait while your session is verified."
              />
            )}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Explore demo screens without signing in"
              accessibilityHint="Explore the app without creating an account."
              accessibilityState={{ disabled: busy }}
              onPress={enterDemo}
              disabled={busy}
              style={styles.demo}
            >
              <Text style={styles.demoText}>Explore demo</Text>
            </Pressable>
            {availability !== "google" && (
              <Text style={styles.previewNotice}>
                {availabilityNotice[availability]}
              </Text>
            )}
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  surface: { flex: 1, backgroundColor: "#F4EDFF" },
  scroll: { flexGrow: 1 },
  card: {
    width: "100%",
    maxWidth: 480,
    alignSelf: "center",
    flexGrow: 1,
    backgroundColor: "#FCF9FF",
    borderBottomLeftRadius: 32,
    borderBottomRightRadius: 32,
    overflow: "hidden"
  },
  banner: { width: "100%" },
  brand: {
    flexDirection: "row",
    gap: 10,
    justifyContent: "center",
    alignItems: "center"
  },
  brandName: { color: "#FFF", fontSize: 25, fontWeight: "700" },
  content: { paddingHorizontal: 24, paddingTop: 4, paddingBottom: 24, gap: 12 },
  compactContent: { paddingTop: 0, gap: 10 },
  hero: { alignItems: "center", marginTop: -4, marginBottom: 10, gap: 6 },
  title: {
    color: "#542185",
    fontSize: 36,
    fontWeight: "800",
    textAlign: "center"
  },
  compactTitle: { fontSize: 32 },
  subtitle: {
    color: theme.color.text,
    fontSize: 16,
    lineHeight: 23,
    textAlign: "center",
    maxWidth: 310
  },
  google: {
    marginTop: 8,
    minHeight: 52,
    padding: 12,
    borderRadius: theme.pillRadius,
    borderWidth: 1,
    borderColor: theme.color.softBorder,
    backgroundColor: "#F1E8FC",
    flexDirection: "row",
    gap: 14,
    alignItems: "center",
    justifyContent: "center"
  },
  googleText: {
    color: "#4E2874",
    fontSize: 17,
    fontWeight: "600",
    flexShrink: 1,
    textAlign: "center"
  },
  demo: { minHeight: 48, alignItems: "center", justifyContent: "center" },
  demoText: { fontSize: 14, color: theme.color.primary, fontWeight: "600" },
  previewNotice: {
    fontSize: 13,
    lineHeight: 19,
    color: theme.color.muted,
    textAlign: "center"
  },
  feedback: {
    color: theme.color.text,
    fontSize: 14,
    lineHeight: 20,
    textAlign: "center"
  },
  pressed: { opacity: 0.8 },
  disabled: { opacity: 0.65 }
});
