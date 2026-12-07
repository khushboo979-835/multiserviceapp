const { expo } = require("./app.json");

module.exports = () => {
  const config = { ...expo, android: { ...expo.android } };
  const googleMapsKey = process.env.GOOGLE_MAPS_ANDROID_API_KEY;

  if (googleMapsKey) {
    config.android.config = {
      ...config.android.config,
      googleMaps: { apiKey: googleMapsKey },
    };
  }

  return { expo: config };
};
