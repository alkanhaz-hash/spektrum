import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
  onAuthStateChanged,
  sendPasswordResetEmail,
  sendEmailVerification,
  User,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  EmailAuthProvider,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
} from "firebase/auth";
import { doc, setDoc, getDoc, updateDoc, deleteField, serverTimestamp, collection, query, where, limit, getDocs, onSnapshot, runTransaction } from "firebase/firestore";
import { auth, db } from "./firebase";

// Mobil cihaz tespiti (User-Agent tabanlı)
const isMobileDevice = () => /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);

/** Verilen takma adın başka bir kullanıcı tarafından kullanılıp kullanılmadığını kontrol eder. */
export async function isNicknameTaken(displayName: string, excludeUid?: string): Promise<boolean> {
  const q = query(
    collection(db, "users"),
    where("displayName", "==", displayName.trim()),
    limit(2)
  );
  const snap = await getDocs(q);
  if (snap.empty) return false;
  // Kendi UID'si hariç başka biri kullanıyorsa alınmış sayılır
  if (excludeUid) {
    return snap.docs.some(d => d.id !== excludeUid);
  }
  return !snap.empty;
}

/** Yaş doğrulama — 13 yaşından küçükse hata fırlatır. */
function validateAge(birthDate: string): void {
  const minDate = new Date();
  minDate.setFullYear(minDate.getFullYear() - 13);
  if (new Date(birthDate) > minDate) {
    const err = new Error("13 yaşından küçük kullanıcılar kayıt olamaz.");
    (err as any).code = "auth/underage";
    throw err;
  }
}

// GÜVENLİK NOTU: e-posta (ve emailVerified) artık Firestore `users` belgesinde
// TUTULMAZ. `users` belgeleri herkese açık okunabilir (profil ad/avatar/bio için);
// e-posta bir PII olduğundan oraya yazılmaz. Kullanıcının kendi e-postası her zaman
// Firebase Auth üzerinden (auth.currentUser.email) erişilebilir.
export interface UserProfile {
  uid: string;
  displayName: string;
  bio: string;
  avatarUrl: string;
  coverUrl: string;
  genre: string;
  followerCount: number;
  followingCount: number;
  storyCount: number;
  readCount: number;
  createdAt: unknown;
  role: "user" | "moderator" | "admin";
  status?: string;
  instagram?: string;
  tiktok?: string;
  website?: string;
  pinterest?: string;
  snapchat?: string;
  banned?: boolean;
  accountDeletionPending?: boolean;
  banReason?: string;
  accountFrozen?: boolean;
  accountFrozenAt?: unknown;
  birthDate?: string;
  gender?: string;
  termsAcceptedAt?: unknown;
  kvkkNoticeAcknowledgedAt?: unknown;
  /** false → yeni Google kullanıcısı, takma ad henüz seçilmedi. undefined/true → tamam. */
  nicknameSet?: boolean;
  /** Kullanıcının mevcut jeton bakiyesi. Varsayılan: 0 */
  jetonBalance?: number;
}

// Üretim URL'si — e-posta linklerinin gideceği yer
function appUrl() {
  return typeof window !== "undefined" ? window.location.origin : "";
}

export async function registerUser(
  email: string,
  password: string,
  displayName: string,
  birthDate: string,
  gender: string,
  consent: { termsAccepted: boolean; kvkkAcknowledged: boolean }
): Promise<User> {
  if (!consent.termsAccepted || !consent.kvkkAcknowledged) {
    throw new Error("Kullanıcı Sözleşmesi ve KVKK Aydınlatma Metni onayı gereklidir.");
  }
  // Sunucu tarafı yaş doğrulaması
  validateAge(birthDate);
  // Sunucu tarafı nickname benzersizlik kontrolü
  const taken = await isNicknameTaken(displayName);
  if (taken) {
    const err = new Error("Bu takma ad zaten kullanılıyor. Farklı bir isim dene.");
    (err as any).code = "auth/nickname-taken";
    throw err;
  }
  const credential = await createUserWithEmailAndPassword(auth, email, password);
  await updateProfile(credential.user, { displayName });
  await setDoc(doc(db, "users", credential.user.uid), {
    uid: credential.user.uid,
    displayName,
    bio: "",
    avatarUrl: "",
    coverUrl: "",
    genre: "",
    followerCount: 0,
    followingCount: 0,
    storyCount: 0,
    readCount: 0,
    createdAt: serverTimestamp(),
    role: "user",
    nicknameSet: true,
    birthDate,
    gender,
    termsAcceptedAt: serverTimestamp(),
    termsVersion: "2025-06",
    kvkkNoticeAcknowledgedAt: serverTimestamp(),
    kvkkNoticeVersion: "2025-06",
  });
  // E-posta doğrulama zorunlu — hata olursa kayıt başarısız sayılır
  await sendEmailVerification(credential.user, {
    url: appUrl() + "/auth",
    handleCodeInApp: false,
  });
  return credential.user;
}

export async function resendVerificationEmail(): Promise<void> {
  const currentUser = auth.currentUser;
  if (!currentUser) throw new Error("Oturum bulunamadı.");
  await sendEmailVerification(currentUser, {
    url: appUrl() + "/auth",
    handleCodeInApp: false,
  });
}

export async function resetPassword(email: string): Promise<void> {
  await sendPasswordResetEmail(auth, email, {
    url: appUrl() + "/auth",
    handleCodeInApp: false,
  });
}

export async function loginUser(email: string, password: string): Promise<User> {
  const credential = await signInWithEmailAndPassword(auth, email, password);
  if (!credential.user.emailVerified) {
    // signOut YAPMIYORUZ — kullanıcı oturumda kalıyor ki "Tekrar Gönder" çalışsın.
    const err = new Error("E-posta adresin henüz doğrulanmamış. Lütfen gelen kutunu kontrol et.");
    (err as any).code = "auth/email-not-verified";
    throw err;
  }
  const userRef = doc(db, "users", credential.user.uid);
  const snap = await getDoc(userRef);
  // Askıya alınmış kullanıcılar giriş yapabilir; içerik üretimi Firestore
  // kuralları ve istemci kontrolü ile engellenir (profil sayfasında banner gösterilir).
  if (!snap.exists()) {
    await setDoc(userRef, {
      uid: credential.user.uid,
      displayName: credential.user.displayName || credential.user.email?.split("@")[0] || "Kullanıcı",
      bio: "",
      avatarUrl: credential.user.photoURL || "",
      coverUrl: "",
      genre: "",
      followerCount: 0,
      followingCount: 0,
      storyCount: 0,
      readCount: 0,
      createdAt: serverTimestamp(),
      role: "user",
    });
  } else if (snap.data().accountFrozen === true) {
    await updateDoc(userRef, {
      accountFrozen: false,
      accountFrozenAt: deleteField(),
    });
  }
  return credential.user;
}

async function ensureGoogleProfile(user: User): Promise<void> {
  await ensureUserProfile(user);
}

export async function loginWithGoogle(): Promise<User | null> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  const credential = await signInWithPopup(auth, provider);
  // Askıya alınmış kullanıcılar Google ile de giriş yapabilir; içerik üretimi
  // Firestore kuralları ve istemci kontrolü ile engellenir.
  await ensureGoogleProfile(credential.user);
  return credential.user;
}

// Artık redirect kullanmıyoruz — geriye dönük uyumluluk için boş bırakıldı
export async function getGoogleRedirectResult(): Promise<User | null> {
  return null;
}

export async function logoutUser(): Promise<void> {
  await signOut(auth);
}

export async function getUserProfile(uid: string): Promise<UserProfile | null> {
  const snap = await getDoc(doc(db, "users", uid));
  if (!snap.exists()) return null;
  return { ...snap.data(), uid: snap.id } as UserProfile;
}

export function watchUserProfile(
  uid: string,
  onProfile: (profile: UserProfile | null) => void,
  onError: (error: Error) => void,
): () => void {
  return onSnapshot(doc(db, "users", uid), snap => {
    onProfile(snap.exists() ? { ...snap.data(), uid: snap.id } as UserProfile : null);
  }, onError);
}

export async function ensureUserProfile(user: User): Promise<UserProfile> {
  const userRef = doc(db, "users", user.uid);
  const snap = await getDoc(userRef);
  if (snap.exists()) {
    const data = snap.data();
    const patch: Record<string, unknown> = {};
    // GÜVENLİK: eski belgelerde e-posta/emailVerified herkese açık okunabiliyordu.
    // Kullanıcı her oturum açtığında bu PII alanlarını Firestore'dan temizle.
    if ("email" in data) patch.email = deleteField();
    if ("emailVerified" in data) patch.emailVerified = deleteField();
    // BUG FIX: Eski (role alanı olmayan) belgelerde güvenlik kuralı tüm profil
    // güncellemelerini reddediyordu (fotoğraf/kapak/bio kaydedilemiyordu).
    // Eksik zorunlu alanları burada tamamla.
    if (!("role" in data)) patch.role = "user";
    if (!("followerCount" in data)) patch.followerCount = 0;
    if (!("followingCount" in data)) patch.followingCount = 0;
    if (!("storyCount" in data)) patch.storyCount = 0;
    if (!("readCount" in data)) patch.readCount = 0;
    if (!("bio" in data)) patch.bio = "";
    if (!("avatarUrl" in data)) patch.avatarUrl = "";
    if (!("coverUrl" in data)) patch.coverUrl = "";
    if (!("genre" in data)) patch.genre = "";
    if (Object.keys(patch).length > 0) {
      await updateDoc(userRef, patch);
      const fresh = await getDoc(userRef);
      return fresh.data() as UserProfile;
    }
    return data as UserProfile;
  }
  // BUG FIX: setDoc sonrası getDoc yapılıyor — serverTimestamp() sentinel değil,
  // Firestore'un çözülmüş gerçek değeri döndürülüyor.
  // Auth state and popup completion can both initialize a new account.
  // A transaction prevents the later initializer overwriting a saved profile.
  const isGoogleUser = user.providerData.some(provider => provider.providerId === "google.com");
  await runTransaction(db, async transaction => {
    if ((await transaction.get(userRef)).exists()) return;
    transaction.set(userRef, {
      uid: user.uid,
      displayName: user.displayName || user.email?.split("@")[0] || "Kullanıcı",
      bio: "",
      avatarUrl: isGoogleUser ? "" : user.photoURL || "",
      coverUrl: "",
      genre: "",
      followerCount: 0,
      followingCount: 0,
      storyCount: 0,
      readCount: 0,
      createdAt: serverTimestamp(),
      role: "user",
      ...(isGoogleUser ? { nicknameSet: false } : {}),
    });
  });
  const freshSnap = await getDoc(userRef);
  return freshSnap.data() as UserProfile;
}

export async function updateUserProfile(
  uid: string,
  data: Partial<Pick<UserProfile, "displayName" | "bio" | "genre" | "status" | "instagram" | "tiktok" | "website" | "pinterest" | "snapchat" | "avatarUrl" | "coverUrl">>
): Promise<void> {
  await updateDoc(doc(db, "users", uid), { ...data });
}

export function onAuthChange(callback: (user: User | null) => void) {
  return onAuthStateChanged(auth, callback);
}

export async function deleteAccount(password?: string): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.email) throw new Error("Oturum bulunamadı.");
  const hasPasswordProvider = user.providerData.some(provider => provider.providerId === "password");
  const hasGoogleProvider = user.providerData.some(provider => provider.providerId === "google.com");
  if (hasPasswordProvider) {
    if (!password) throw new Error("Hesabını doğrulamak için şifreni gir.");
    const credential = EmailAuthProvider.credential(user.email, password);
    await reauthenticateWithCredential(user, credential);
  } else if (hasGoogleProvider) {
    await reauthenticateWithPopup(user, new GoogleAuthProvider());
  } else {
    throw new Error("Bu giriş yöntemiyle hesap doğrulanamıyor. Lütfen destek ekibiyle iletişime geç.");
  }
  const idToken = await user.getIdToken(true);
  const response = await fetch("/api/account", {
    method: "DELETE",
    headers: { Authorization: `Bearer ${idToken}` },
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { error?: string } | null;
    throw new Error(body?.error ?? "Hesap silme servisine ulaşılamadı. Lütfen tekrar dene.");
  }
  await signOut(auth);
}

export async function freezeAccount(password: string): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.email) throw new Error("Oturum bulunamadı.");
  if (!user.providerData.some(provider => provider.providerId === "password")) {
    throw new Error("Hesap dondurma şu anda e-posta ve şifreyle açılan hesaplarda kullanılabilir.");
  }
  const credential = EmailAuthProvider.credential(user.email, password);
  await reauthenticateWithCredential(user, credential);
  await updateDoc(doc(db, "users", user.uid), {
    accountFrozen: true,
    accountFrozenAt: serverTimestamp(),
  });
  await signOut(auth);
}
