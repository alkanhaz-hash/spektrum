import React from "react";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import MobileBookshelfHome from "../../src/home-bookshelf/MobileBookshelfHome";

export default function HomeScreen() {
  const insets = useSafeAreaInsets();
  return <MobileBookshelfHome topInset={insets.top} bottomInset={insets.bottom} />;
}
