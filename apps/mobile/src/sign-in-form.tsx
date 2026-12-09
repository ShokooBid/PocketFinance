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
  signInFailureMessage,
  signInFeatures
} from "./sign-in-data";
import { useSession } from "./session";
import { StateNotice } from "./ui";
import {
  FeatureIcon,
  GoogleMark,
  SignInBanner,
  SignInFooterArt,
  SignInHeroIllustration,
  WalletMark
} from "./sign-in-artwork";
import { theme } from "./theme";

// Google is the only way to sign in. Builds that cannot use it (web preview,
// Expo Go, missing client IDs) offer the demo with a short explanation.
export function SignInForm() {
  const { session, controller, enterDemo } = useSession();
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { height, width } = useWindowDimensions();
  const compact = height < 740;
  // The card is at most 480 wide with 24px side padding.
  const heroWidth = Math.min(Math.min(width, 480) - 48, compact ? 250 : 320);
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
          <View style={styles.footerArt} pointerEvents="none">
            <SignInFooterArt />
          </View>
          <View style={[styles.content, compact && styles.compactContent]}>
            <View style={styles.hero}>
              <SignInHeroIllustration width={heroWidth} />
              <Text
                accessibilityRole="header"
                accessibilityLabel="Sign in screen"
                style={[styles.title, compact && styles.compactTitle]}
              >
                Sign In
              </Text>
              <Text style={styles.subtitle}>
                Take control of your finances with PocketFinance
              </Text>
            </View>
            <View
              accessibilityRole="list"
              accessibilityLabel="What you can do"
              style={[styles.features, compact && styles.compactFeatures]}
            >
              {signInFeatures.map((feature) => (
                <View key={feature.icon} style={styles.feature}>
                  <View style={styles.featureIcon}>
                    <FeatureIcon icon={feature.icon} />
                  </View>
                  <Text numberOfLines={1} style={styles.featureText}>
                    {feature.label}
                  </Text>
                </View>
              ))}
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
            {availability === "google" && (
              <View style={styles.divider} accessible={false}>
                <View style={styles.dividerLine} />
                <Text
                  style={styles.dividerText}
                  importantForAccessibility="no"
                  accessibilityElementsHidden
                >
                  or
                </Text>
                <View style={styles.dividerLine} />
              </View>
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
  // flexGrow + center spreads spare height above and below the content
  // instead of leaving it all at the bottom of tall screens.
  content: {
    flexGrow: 1,
    justifyContent: "center",
    paddingHorizontal: 24,
    paddingTop: 4,
    paddingBottom: 32,
    gap: 12
  },
  compactContent: { paddingTop: 0, paddingBottom: 24, gap: 10 },
  footerArt: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: 130
  },
  features: {
    gap: 10,
    marginBottom: 4,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: theme.radius,
    borderWidth: 1,
    borderColor: theme.color.softBorder,
    backgroundColor: theme.color.surface
  },
  compactFeatures: { gap: 6, paddingVertical: 10 },
  feature: { flexDirection: "row", alignItems: "center", gap: 14 },
  featureIcon: {
    width: 34,
    height: 34,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: theme.color.primarySoft
  },
  featureText: { flex: 1, color: theme.color.text, fontSize: 15 },
  divider: { flexDirection: "row", alignItems: "center", gap: 12 },
  dividerLine: { flex: 1, height: 1, backgroundColor: theme.color.softBorder },
  dividerText: { color: theme.color.muted, fontSize: 14 },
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
  demoText: { fontSize: 16, color: theme.color.primary, fontWeight: "700" },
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
