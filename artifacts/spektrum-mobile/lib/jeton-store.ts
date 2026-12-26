import { Platform } from "react-native";
import { syncPurchases } from "./monetization";

// Loaded on demand so the billing SDK never takes part in app startup.
let configuredUser: string | null = null;

async function store(apiKey: string, uid: string) {
  const Purchases = require("react-native-purchases").default as typeof import("react-native-purchases").default;
  if (!(await Purchases.isConfigured())) Purchases.configure({ apiKey, appUserID: uid });
  else if (configuredUser !== uid) await Purchases.logIn(uid);
  configuredUser = uid;
  return Purchases;
}

export async function loadJetonProducts(apiKey: string, uid: string, ids: string[]) {
  if (Platform.OS !== "android") return [];
  const Purchases = await store(apiKey, uid);
  const { PRODUCT_CATEGORY } = require("react-native-purchases") as typeof import("react-native-purchases");
  return Purchases.getProducts(ids, PRODUCT_CATEGORY.NON_SUBSCRIPTION);
}

/** Returns false when the reader closes the Play sheet. */
export async function buyJetons(apiKey: string, uid: string, product: Awaited<ReturnType<typeof loadJetonProducts>>[number]) {
  const Purchases = await store(apiKey, uid);
  try {
    await Purchases.purchaseStoreProduct(product);
  } catch (error) {
    if ((error as { userCancelled?: boolean }).userCancelled) return false;
    throw new Error("Satın alma tamamlanamadı. Ücret alındıysa jetonların bu ekran yeniden açıldığında yüklenir.");
  }
  await syncPurchases();
  return true;
}
