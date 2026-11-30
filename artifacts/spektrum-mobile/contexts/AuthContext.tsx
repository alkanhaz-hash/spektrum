import React, { createContext, useContext, useEffect, useState } from "react";
import { User } from "firebase/auth";
import { onAuthChange, getUserProfile, watchUserProfile, UserProfile } from "@/lib/auth-service";
import { firebaseReady } from "@/lib/firebase";
import { clearImportRecovery } from "@/lib/book-import-recovery";

interface AuthContextType {
  user: User | null;
  profile: UserProfile | null;
  loading: boolean;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  profile: null,
  loading: true,
  refreshProfile: async () => {},
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshProfile = async () => {
    if (!user) return;
    try {
      const p = await getUserProfile(user.uid);
      setProfile(p);
    } catch {
      setProfile(null);
    }
  };

  useEffect(() => {
    if (!firebaseReady) {
      setLoading(false);
      return;
    }
    try {
      let previousUid: string | null = null;
      let stopProfile: (() => void) | undefined;
      let generation = 0;
      let stopped = false;
      const unsub = onAuthChange((u) => {
        const currentGeneration = ++generation;
        stopProfile?.();
        stopProfile = undefined;
        const oldUid = previousUid;
        previousUid = u?.uid ?? null;
        if (oldUid && oldUid !== previousUid) {
          void clearImportRecovery(oldUid).catch(() => console.warn("Aktarımın cihaz kurtarma kaydı temizlenemedi."));
        }
        setUser(u);
        setProfile(null);
        if (u) {
          setLoading(true);
          // Firebase emits the user before a first Google profile has been
          // written. Keep listening so that initial "missing" isn't permanent.
          stopProfile = watchUserProfile(u.uid, (p) => {
            if (stopped || generation !== currentGeneration) return;
            setProfile(p);
            setLoading(false);
          }, () => {
            if (stopped || generation !== currentGeneration) return;
            setLoading(false);
          });
        } else {
          setLoading(false);
        }
      });
      return () => {
        stopped = true;
        ++generation;
        stopProfile?.();
        unsub();
      };
    } catch {
      setLoading(false);
      return;
    }
  }, []);

  return (
    <AuthContext.Provider value={{ user, profile, loading, refreshProfile }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
