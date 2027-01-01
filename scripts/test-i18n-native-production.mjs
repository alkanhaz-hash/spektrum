import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const mobileRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../artifacts/spektrum-mobile");
const mobileRequire = createRequire(path.join(mobileRoot, "package.json"));
const nativeRequire = createRequire(mobileRequire.resolve("react-native/package.json"));
const babel = mobileRequire("@babel/core");
const translations = {
  "Her hikâyenin bir yeri vardır.": "Every story has a place.",
  Profil: "Profile",
};

function productionModule(source, filename, locale = "tr") {
  const translate = value => locale === "en" ? translations[value] ?? value : value;
  const code = babel.transformSync(source, {
    filename,
    configFile: path.join(mobileRoot, "babel.config.js"),
    babelrc: false,
    envName: "production",
    caller: { name: "metro", platform: "android", supportsStaticESM: false },
  }).code;
  const mocks = {
    "@/contexts/LocaleContext": {
      useLocale: () => ({ locale, t: translate }),
      useUiTranslation: () => ({ locale, ui: translate }),
    },
    "react-native": {
      View: "View", Text: "Text", TouchableOpacity: "TouchableOpacity",
      FlatList: "FlatList", Image: "Image", RefreshControl: "RefreshControl",
      ActivityIndicator: "ActivityIndicator", ScrollView: "ScrollView",
      StyleSheet: { create: value => value },
      Dimensions: { get: () => ({ width: 400, height: 800 }) },
    },
    "expo-linear-gradient": { LinearGradient: "LinearGradient" },
    "react-native-safe-area-context": { useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) },
    "expo-router": { router: { push() {} } },
    "@expo/vector-icons": { Feather: "Feather" },
    "@/hooks/useColors": { useColors: () => ({ primary: "#000", border: "#ddd" }) },
    "@/contexts/AuthContext": { useAuth: () => ({ user: null }) },
    "@/lib/firestore-service": { GENRES: [] },
    "@/lib/genre-images": { getGenreImage: () => null },
    "@/lib/monetization": { getBoostedStories: async () => ({ stories: [] }) },
    "@/lib/weekly-voting": { getWeeklyLeaderboard: async () => null },
    "@/components/BoostedStories": { __esModule: true, default: "BoostedStories" },
    "@/components/MobileStatusBar": { __esModule: true, default: "MobileStatusBar" },
    "@/components/AudioBadge": { __esModule: true, default: "AudioBadge" },
    "@workspace/spektrum-i18n": { translateGenre: (_locale, genre) => genre },
  };
  const result = { exports: {} };
  new Function("require", "module", "exports", code)(
    id => Object.hasOwn(mocks, id) ? mocks[id] :
      id.startsWith("@babel/runtime/") ? nativeRequire(id) : mobileRequire(id),
    result,
    result.exports,
  );
  return result.exports;
}

function textOf(element) {
  if (element == null || typeof element === "boolean") return "";
  if (typeof element !== "object") return String(element);
  if (Array.isArray(element)) return element.map(textOf).join("");
  return textOf(element.props?.children);
}

test("real home screen renders after the full Expo production transform", () => {
  const filename = path.join(mobileRoot, "src/home-bookshelf/MobileBookshelfHome.tsx");
  const source = readFileSync(filename, "utf8");
  const React = mobileRequire("react");
  const { renderToStaticMarkup } = mobileRequire("react-dom/server");
  console.error = () => {}; // Host-element casing warnings from the string mocks.
  for (const [locale, title] of [["tr", /Her hikâyenin bir yeri vardır\./], ["en", /Every story has a place\./]]) {
    const Home = productionModule(source, filename, locale).default;
    assert.match(renderToStaticMarkup(React.createElement(Home)), title);
  }
});

test("injected translation hook survives Expo CommonJS and destructuring transforms", () => {
  const filename = path.join(mobileRoot, "app/i18n-production-fixture.tsx");
  const { Screen } = productionModule(`
    import { Text } from "react-native";
    export function Screen() { return <Text>Profil</Text>; }
  `, filename, "en");
  assert.equal(textOf(Screen()), "Profile");
});
