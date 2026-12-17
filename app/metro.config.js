// Expo's default Metro config, plus the debug IDs Sentry needs to match errors to source maps.
const { getSentryExpoConfig } = require('@sentry/react-native/metro');

module.exports = getSentryExpoConfig(__dirname);
