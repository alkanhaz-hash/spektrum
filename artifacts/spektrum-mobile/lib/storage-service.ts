import { ref, uploadBytes, getDownloadURL } from "firebase/storage";
import { storage } from "./firebase";
import { manipulateAsync, SaveFormat } from "expo-image-manipulator";

async function prepareProfilePhoto(localUri: string, width: number): Promise<Blob> {
  const image = await manipulateAsync(localUri, [{ resize: { width } }], {
    compress: 0.8,
    format: SaveFormat.JPEG,
  });
  const response = await fetch(image.uri);
  if (!response.ok) throw new Error("Fotoğraf okunamadı.");
  return response.blob();
}

export async function uploadUserAvatar(uid: string, localUri: string): Promise<string> {
  const blob = await prepareProfilePhoto(localUri, 512);
  const storageRef = ref(storage, `avatars/${uid}/avatar.jpg`);
  await uploadBytes(storageRef, blob, { contentType: "image/jpeg" });
  return getDownloadURL(storageRef);
}

export async function uploadUserCover(uid: string, localUri: string): Promise<string> {
  const blob = await prepareProfilePhoto(localUri, 1280);
  const storageRef = ref(storage, `covers/users/${uid}/cover.jpg`);
  await uploadBytes(storageRef, blob, { contentType: "image/jpeg" });
  return getDownloadURL(storageRef);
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
