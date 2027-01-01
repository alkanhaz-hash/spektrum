const { getDefaultConfig } = require("expo/metro-config");
const path = require("path");
const fs = require("node:fs");
const { createHash } = require("node:crypto");

const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, "../..");

const config = getDefaultConfig(projectRoot);

// pnpm workspace: Expo'nun varsayılan watchFolders listesi paketleri ve kök
// node_modules'ü zaten kapsar. Tüm kökü izleme: .local altındaki kısa ömürlü
// klasörler Metro'yu (ve onunla /api vekilini) çökertiyor.

// A local compiler change must invalidate already-transformed screen modules.
config.cacheVersion = createHash("sha256")
  .update(config.cacheVersion ?? "")
  .update(fs.readFileSync(path.join(workspaceRoot, "lib/spektrum-i18n/babel.cjs")))
  .digest("hex");

config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, "node_modules"),
  path.resolve(workspaceRoot, "node_modules"),
];

// The Play in-app update wrapper only needs DeviceInfo's app version. Use
// Expo's native application module instead of linking a second device-info
// native package into the Play build.
config.resolver.extraNodeModules = {
  ...(config.resolver.extraNodeModules ?? {}),
  "react-native-device-info": path.resolve(
    projectRoot,
    "lib/react-native-device-info-shim.js",
  ),
};

// Test evidence is copied through short-lived .copy-* directories. Metro's
// fallback watcher can crash if one disappears between directory scan/watch.
config.resolver.blockList = [
  ...[].concat(config.resolver.blockList ?? []),
  /[/\\]attached_assets[/\\]testing_screenshot(?:[/\\].*)?$/,
];

module.exports = config;
