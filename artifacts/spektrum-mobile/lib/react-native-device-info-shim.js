import * as Application from "expo-application";

export const getVersion = () => Application.nativeApplicationVersion ?? "";
export const getBundleId = () => Application.applicationId ?? "";

export default {
  getVersion,
  getBundleId,
};
