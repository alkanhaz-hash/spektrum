import Constants from "expo-constants";
import { Platform } from "react-native";
import { GoogleSignin, statusCodes } from "@react-native-google-signin/google-signin";
import { loginWithGoogleCredential } from "./auth-service";

export function googleSignInError(error: unknown): string {
  const code = String((error as { code?: unknown } | null)?.code ?? "");
  switch (code) {
    case "google/cancelled":
    case statusCodes.SIGN_IN_CANCELLED:
      return "Google girişi tamamlanmadı. Hesabını seçtiğin hâlde buraya döndüysen bu bir bağlantı veya Google giriş ayarı sorunu olabilir. Lütfen yeniden dene.";
    case statusCodes.PLAY_SERVICES_NOT_AVAILABLE:
      return "Google Play Hizmetleri güncel değil veya kullanılamıyor. Güncelleyip tekrar dene.";
    case "10":
    case "DEVELOPER_ERROR":
      return "Google, bu Android sürümünün giriş ayarlarını kabul etmedi (G10). Lütfen uygulama sürümünü ve bu kodu destek ekibine ilet.";
    case statusCodes.IN_PROGRESS:
      return "Google giriş işlemi zaten sürüyor. Lütfen tamamlanmasını bekle.";
    case "auth/account-exists-with-different-credential":
      return "Bu e-posta başka bir giriş yöntemiyle kayıtlı. Mevcut giriş yöntemini kullan.";
    case "auth/user-disabled":
      return "Bu hesabın girişi devre dışı bırakılmış.";
    case "auth/network-request-failed":
    case "7":
      return "Google girişi sırasında bağlantı kurulamadı. İnternet bağlantını kontrol edip yeniden dene.";
    case "auth/too-many-requests":
      return "Çok fazla giriş denemesi yapıldı. Biraz bekleyip yeniden dene.";
    case "google/not-configured":
      return "Google girişi bu sürümde yapılandırılmamış. Uygulamayı güncelle.";
    case "google/missing-token":
      return "Google hesabından giriş bilgisi alınamadı (G-TOKEN). Lütfen yeniden dene.";
    case "permission-denied":
    case "firestore/permission-denied":
      return "Google hesabı doğrulandı ancak profil kaydedilemedi (G-PROFILE). Lütfen destek ekibine bu kodu ilet.";
    default:
      return "Google ile giriş tamamlanamadı (G-UNKNOWN). Lütfen yeniden dene; sorun sürerse destek ekibine bildir.";
  }
}

/** A cancellation is not evidence of success; never reuse a previous account's tokens. */
export async function signInWithGoogle() {
  if (Platform.OS !== "android") {
    throw new Error("Google ile giriş şu anda yalnızca Android uygulamasında kullanılabilir.");
  }
  const webClientId = Constants.expoConfig?.extra?.googleWebClientId
    ?? process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
  if (typeof webClientId !== "string" || !webClientId.trim()) {
    throw Object.assign(new Error("Missing Google web client"), { code: "google/not-configured" });
  }
  GoogleSignin.configure({ webClientId: webClientId.trim(), offlineAccess: false });
  await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
  // Reset only the provider's cached selection, not the persistent Firebase
  // session. Each explicit press of the Google button must offer account choice.
  await GoogleSignin.signOut();
  const response = await GoogleSignin.signIn();
  if (response.type !== "success") {
    throw Object.assign(new Error("Google sign-in did not complete"), { code: "google/cancelled" });
  }
  // Some Play Services versions omit the token from the account response.
  // Only recover tokens after an explicitly successful account selection.
  const idToken = response.data.idToken ?? (await GoogleSignin.getTokens()).idToken;
  if (!idToken) {
    throw Object.assign(new Error("Google ID token missing"), { code: "google/missing-token" });
  }
  return loginWithGoogleCredential(idToken);
}
