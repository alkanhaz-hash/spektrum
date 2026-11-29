import { Redirect } from "expo-router";

// Preserve old links without exposing purchases during the free launch.
export default function DisabledTokenRoute() {
  return <Redirect href="/(tabs)/profile" />;
}
