import { useId } from "react";
import Svg, {
  Circle,
  Defs,
  G,
  LinearGradient,
  Path,
  Rect,
  Stop
} from "react-native-svg";
import type { SignInFeatureIcon } from "./sign-in-data";
import { theme } from "./theme";

const decorative = {
  accessible: false,
  accessibilityElementsHidden: true,
  importantForAccessibility: "no-hide-descendants" as const
};

export function SignInBanner() {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  return (
    <Svg
      width="100%"
      height="100%"
      viewBox="0 0 400 140"
      preserveAspectRatio="none"
      {...decorative}
    >
      <Defs>
        <LinearGradient id={id} x1="0%" y1="0%" x2="100%" y2="80%">
          <Stop offset="0%" stopColor="#F63898" />
          <Stop offset="55%" stopColor="#B346DE" />
          <Stop offset="100%" stopColor="#7654FF" />
        </LinearGradient>
      </Defs>
      <Path
        d="M0 0H400V128C354 91 300 117 230 126C146 137 94 77 0 126Z"
        fill={`url(#${id})`}
      />
      <Path
        d="M225 0H400V29C337 49 278 43 225 0Z"
        fill="#F63898"
        opacity={0.35}
      />
    </Svg>
  );
}

export function WalletMark() {
  return (
    <Svg width={30} height={32} viewBox="0 0 32 34" {...decorative}>
      <Path
        d="M5 10V8c0-2 1-3 3-4l12-3c2 0 3 1 3 3v5M25 13V9H7c-3 0-5 2-5 5v13c0 3 2 5 5 5h18c3 0 5-2 5-5v-5M29 14h-7c-2 0-3 2-3 4s1 4 3 4h7V14Z"
        fill="none"
        stroke="#FFF"
        strokeWidth={2.5}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

// Four-point sparkle centred on (x, y) with arm length s.
function sparkle(x: number, y: number, s: number) {
  return `M${x} ${y - s}Q${x} ${y} ${x + s} ${y}Q${x} ${y} ${x} ${y + s}Q${x} ${y} ${x - s} ${y}Q${x} ${y} ${x} ${y - s}Z`;
}

const heroLilac = "#F0E3FA";
const heroLine = "#E4D8FA";
const heroStroke = "#8A63F0";

// Phone with a rising chart, flanked by a card, a pie chart and a receipt.
// The aspect ratio is 320:200; pass the width and the height follows.
export const heroAspectRatio = 200 / 320;

export function SignInHeroIllustration({ width }: { width: number }) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const card = `${id}card`;
  const bar = `${id}bar`;
  return (
    <Svg
      width={width}
      height={width * heroAspectRatio}
      viewBox="0 0 320 200"
      {...decorative}
    >
      <Defs>
        <LinearGradient id={card} x1="0%" y1="0%" x2="100%" y2="100%">
          <Stop offset="0%" stopColor={theme.color.gradientEnd} />
          <Stop offset="100%" stopColor={theme.color.primary} />
        </LinearGradient>
        <LinearGradient id={bar} x1="0%" y1="0%" x2="0%" y2="100%">
          <Stop offset="0%" stopColor="#B79BFF" />
          <Stop offset="100%" stopColor={theme.color.primary} />
        </LinearGradient>
      </Defs>
      <Path
        d="M30 150C10 120 30 70 80 62C110 20 190 10 230 50C280 45 315 85 300 130C292 168 250 182 200 178H90C60 180 40 170 30 150Z"
        fill={heroLilac}
      />
      <Circle cx={58} cy={170} r={16} fill="#F8F2FE" />
      <Circle cx={80} cy={162} r={21} fill="#F8F2FE" />
      <Circle cx={104} cy={172} r={13} fill="#F8F2FE" />
      {[
        [104, 34, 6],
        [228, 28, 5],
        [300, 52, 4],
        [24, 112, 5],
        [292, 150, 4]
      ].map(([x = 0, y = 0, s = 0]) => (
        <Path key={`${x}-${y}`} d={sparkle(x, y, s)} fill="#C9B3F5" />
      ))}
      <G transform="rotate(-14 62 95)">
        <Rect
          x={26}
          y={72}
          width={72}
          height={46}
          rx={8}
          fill={`url(#${card})`}
        />
        <Rect
          x={26}
          y={82}
          width={72}
          height={8}
          fill="#5A2FB8"
          opacity={0.55}
        />
        <Rect
          x={34}
          y={101}
          width={16}
          height={6}
          rx={3}
          fill="#FFF"
          opacity={0.75}
        />
        <Rect
          x={72}
          y={101}
          width={18}
          height={6}
          rx={3}
          fill="#FFF"
          opacity={0.75}
        />
      </G>
      <Rect
        x={118}
        y={22}
        width={84}
        height={150}
        rx={16}
        fill="#FFF"
        stroke={heroStroke}
        strokeWidth={6}
      />
      <Rect x={146} y={30} width={28} height={5} rx={2.5} fill={heroStroke} />
      <Rect x={132} y={46} width={36} height={6} rx={3} fill={heroLine} />
      <Rect x={132} y={58} width={24} height={5} rx={2.5} fill="#EFE7FC" />
      <Rect
        x={134}
        y={128}
        width={12}
        height={28}
        rx={3}
        fill={`url(#${bar})`}
      />
      <Rect
        x={152}
        y={114}
        width={12}
        height={42}
        rx={3}
        fill={`url(#${bar})`}
      />
      <Rect
        x={170}
        y={98}
        width={12}
        height={58}
        rx={3}
        fill={`url(#${bar})`}
      />
      <Rect x={130} y={160} width={60} height={3} rx={1.5} fill={heroLine} />
      <Path
        d="M130 112L150 92L162 100L205 60"
        fill="none"
        stroke={theme.color.primary}
        strokeWidth={5}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path d="M214 52L208 67L199 56Z" fill={theme.color.primary} />
      <Circle cx={262} cy={84} r={28} fill={heroStroke} />
      <Path d="M262 84V56A28 28 0 0 1 290 84Z" fill={theme.color.accent} />
      <Path d="M262 84H290A28 28 0 0 1 276 108.2Z" fill="#C9B3F5" />
      <G transform="rotate(10 250 150)">
        <Path
          d="M228 124h44v52l-7-4-7 4-7-4-7 4-7-4-9 4Z"
          fill="#FFF"
          stroke={heroLine}
          strokeWidth={2}
          strokeLinejoin="round"
        />
        <Rect x={236} y={134} width={28} height={4} rx={2} fill="#D9C9F7" />
        <Rect x={236} y={144} width={20} height={4} rx={2} fill="#D9C9F7" />
        <Rect x={236} y={154} width={26} height={4} rx={2} fill="#D9C9F7" />
      </G>
    </Svg>
  );
}

// Soft waves along the bottom edge of the sign-in card.
export function SignInFooterArt() {
  return (
    <Svg
      width="100%"
      height="100%"
      viewBox="0 0 400 120"
      preserveAspectRatio="none"
      {...decorative}
    >
      <Path
        d="M0 34C60 12 120 62 200 72C260 80 330 64 400 84V120H0Z"
        fill={heroLilac}
        opacity={0.75}
      />
      <Path
        d="M290 120C312 82 356 60 400 50V120Z"
        fill={theme.color.accent}
        opacity={0.16}
      />
    </Svg>
  );
}

const featurePaths: Record<SignInFeatureIcon, string> = {
  entry: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM12 8v8M8 12h8",
  transfer: "M4 8h15l-4-4M20 16H5l4 4",
  report: "M11 4a8 8 0 1 0 9 9h-9ZM14 3.5A7 7 0 0 1 20.5 10H14Z"
};

export function FeatureIcon({ icon }: { icon: SignInFeatureIcon }) {
  return (
    <Svg width={18} height={18} viewBox="0 0 24 24" {...decorative}>
      <Path
        d={featurePaths[icon]}
        fill="none"
        stroke={theme.color.primary}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function GoogleMark() {
  return (
    <Svg width={24} height={24} viewBox="0 0 24 24" {...decorative}>
      <Path
        fill="#4285F4"
        d="M21.6 12.23c0-.71-.06-1.39-.18-2.05H12v3.88h5.38a4.6 4.6 0 0 1-2 3.02v2.51h3.24c1.9-1.75 2.98-4.33 2.98-7.36Z"
      />
      <Path
        fill="#34A853"
        d="M12 22c2.7 0 4.96-.9 6.62-2.41l-3.24-2.51c-.9.6-2.05.97-3.38.97-2.6 0-4.8-1.76-5.59-4.12H3.07v2.59A10 10 0 0 0 12 22Z"
      />
      <Path
        fill="#FBBC05"
        d="M6.41 13.93a6 6 0 0 1 0-3.86V7.48H3.07a10 10 0 0 0 0 9.04l3.34-2.59Z"
      />
      <Path
        fill="#EA4335"
        d="M12 5.95c1.47 0 2.79.51 3.83 1.51l2.87-2.87A9.6 9.6 0 0 0 12 2a10 10 0 0 0-8.93 5.48l3.34 2.59A5.99 5.99 0 0 1 12 5.95Z"
      />
    </Svg>
  );
}
