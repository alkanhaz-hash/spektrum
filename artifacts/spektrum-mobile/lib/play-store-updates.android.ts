import { Alert, Platform } from "react-native";
import * as Application from "expo-application";
import type {
  AndroidNeedsUpdateResponse,
  StatusUpdateEvent,
} from "sp-react-native-in-app-updates";

const PLAY_PACKAGE_ID = "com.alkanhaz.spektrum";
let hasCheckedForUpdate = false;

export async function checkForPlayStoreUpdate(): Promise<void> {
  if (hasCheckedForUpdate) return;
  hasCheckedForUpdate = true;

  if (Platform.OS !== "android" || Application.applicationId !== PLAY_PACKAGE_ID) {
    return;
  }

  const currentBuildCode = Number(Application.nativeBuildVersion);
  if (!Number.isSafeInteger(currentBuildCode) || currentBuildCode < 1) {
    return;
  }

  // Expo Go does not include this native module. Only load it in the signed
  // Play Store app, after checking the actual installed application ID.
  const {
    default: SpInAppUpdates,
    IAUAvailabilityStatus,
    IAUInstallStatus,
    IAUUpdateKind,
  } = await import("sp-react-native-in-app-updates");
  const updates = new SpInAppUpdates(false);
  let installPromptShown = false;
  const onStatusUpdate = (event: StatusUpdateEvent) => {
    if (event.status !== IAUInstallStatus.DOWNLOADED || installPromptShown) return;
    installPromptShown = true;
    Alert.alert(
      "Güncelleme hazır",
      "Yeni sürüm indirildi. Güncellemeyi tamamlamak için uygulama yeniden başlatılacak.",
      [
        { text: "Daha sonra", style: "cancel" },
        {
          text: "Şimdi yeniden başlat",
          onPress: () => updates.installUpdate(),
        },
      ],
    );
  };

  updates.addStatusUpdateListener(onStatusUpdate);

  try {
    // Android compares Play's versionCode, not the human-readable version name.
    const result = (await updates.checkNeedsUpdate({
      curVersion: String(currentBuildCode),
    })) as AndroidNeedsUpdateResponse;

    if (!result.shouldUpdate) {
      // Keep listening if Play says an update flow was already started.
      if (result.other.updateAvailability !== IAUAvailabilityStatus.DEVELOPER_TRIGGERED) {
        updates.removeStatusUpdateListener(onStatusUpdate);
      }
      return;
    }

    const { other } = result;
    const updateType =
      other.updatePriority >= 4 && other.isImmediateUpdateAllowed
        ? IAUUpdateKind.IMMEDIATE
        : other.isFlexibleUpdateAllowed
          ? IAUUpdateKind.FLEXIBLE
          : other.isImmediateUpdateAllowed
            ? IAUUpdateKind.IMMEDIATE
            : null;

    if (updateType === null) {
      updates.removeStatusUpdateListener(onStatusUpdate);
      return;
    }

    await updates.startUpdate({ updateType });
  } catch (error) {
    updates.removeStatusUpdateListener(onStatusUpdate);
    console.warn("[PlayStoreUpdate] Güncelleme kontrolü başlatılamadı:", error);
  }
}
