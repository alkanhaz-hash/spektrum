import { useEffect, useState } from "react";
import { Link } from "wouter";
import { BarChart3, PenLine } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { getMe, type AuthorStatus } from "@/lib/monetization";

export default function AuthorMenuLinks({ onNavigate }: { onNavigate: () => void }) {
  const { user } = useAuth();
  const [status, setStatus] = useState<AuthorStatus | null>(null);
  useEffect(() => {
    if (!user) return;
    getMe().then(me => setStatus(me.authorStatus)).catch(() => {});
  }, [user?.uid]);
  const Icon = status === "approved" ? BarChart3 : PenLine;
  return (
    <Link href="/yazar-paneli" onClick={onNavigate}>
      <div className="flex items-center gap-2 px-4 py-3 text-sm hover:bg-muted transition-colors cursor-pointer border-t border-border">
        <Icon className="w-4 h-4 text-primary" />
        <span>{status === "approved" ? "Yazar Paneli" : status === "pending" ? "Yazar başvurun inceleniyor" : "Yazar Ol"}</span>
      </div>
    </Link>
  );
}
