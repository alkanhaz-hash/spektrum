import { ref, uploadBytes, getDownloadURL } from "firebase/storage";
import { storage } from "./firebase";
import { uploadProfilePhoto } from "./profile-photo";

export async function uploadUserAvatar(uid: string, localUri: string): Promise<string> {
  return uploadProfilePhoto(uid, "avatar", localUri);
}

export async function uploadUserCover(uid: string, localUri: string): Promise<string> {
  return uploadProfilePhoto(uid, "cover", localUri);
}

export async function uploadStoryCover(uid: string, storyId: string, localUri: string): Promise<string> {
  const response = await fetch(localUri);
  const blob = await response.blob();
  const storageRef = ref(storage, `story-covers/${uid}/${storyId}.jpg`);
  await uploadBytes(storageRef, blob, { contentType: "image/jpeg" });
  return getDownloadURL(storageRef);
}

export async function uploadMessageMedia(conversationId: string, uid: string, localUri: string): Promise<string> {
  const response = await fetch(localUri);
  const blob = await response.blob();
  const storageRef = ref(storage, `messages/${conversationId}/${uid}/${Date.now()}.jpg`);
  await uploadBytes(storageRef, blob, { contentType: "image/jpeg" });
  return getDownloadURL(storageRef);
}

export async function uploadStatusImage(uid: string, localUri: string): Promise<string> {
  const response = await fetch(localUri);
  const blob = await response.blob();
  const storageRef = ref(storage, `statuses/${uid}/${Date.now()}.jpg`);
  await uploadBytes(storageRef, blob, { contentType: "image/jpeg" });
  return getDownloadURL(storageRef);
}
