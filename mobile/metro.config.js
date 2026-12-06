// Metro per web: expo-sqlite (localStorage i sesionit ne telefon) ka edhe nje skedar .wasm per web.
// Pa kete rresht, `npx expo start` + `w` ndalet me "Unable to resolve ./wa-sqlite/wa-sqlite.wasm".
// Marre nga projekti fillestar i J6 (hyrja-fillestare). Udhezimi i Expo: docs.expo.dev/versions/latest/sdk/sqlite (Web setup).
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
config.resolver.assetExts.push('wasm');

module.exports = config;
