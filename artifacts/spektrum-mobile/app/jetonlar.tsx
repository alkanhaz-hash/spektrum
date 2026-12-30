import React, { useCallback, useState } from "react";
import { ActivityIndicator, Alert, ScrollView, Text, TouchableOpacity, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { Feather } from "@expo/vector-icons";
import { useColors } from "@/hooks/useColors";
import { useAuth } from "@/contexts/AuthContext";
import { Card, Button, ScreenHeader, money } from "@/components/MoneyUi";
import { getMe, getMoneyConfig, syncPurchases, type Me, type MoneyConfig } from "@/lib/monetization";
import { buyJetons, loadJetonProducts } from "@/lib/jeton-store";

type Product = Awaited<ReturnType<typeof loadJetonProducts>>[number];

export default function WalletScreen() {
  const colors = useColors();
  const { user } = useAuth();
  const [me, setMe] = useState<Me | null>(null);
  const [config, setConfig] = useState<MoneyConfig | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [productError, setProductError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!user) return;
    setError(null);
    setProductError(null);
    try {
      const nextConfig = await getMoneyConfig();
      setConfig(nextConfig);
      if (nextConfig.purchaseKey) {
        await syncPurchases().catch(() => {});
        try {
          const availableProducts = await loadJetonProducts(
            nextConfig.purchaseKey,
            user.uid,
            Object.keys(nextConfig.products),
          );
          setProducts(availableProducts);
          if (!availableProducts.length) {
            setProductError("Jeton paketleri şu anda mağazadan alınamıyor. Lütfen daha sonra tekrar dene.");
          }
        } catch {
          setProducts([]);
          setProductError("Jeton paketleri şu anda mağazadan alınamıyor. Lütfen daha sonra tekrar dene.");
        }
      } else {
        setProducts([]);
        setProductError("Jeton satışı henüz yapılandırılmadı. Lütfen daha sonra tekrar dene.");
      }
      setMe(await getMe());
    } catch (e) { setError((e as Error).message); }
  }, [user?.uid]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const buy = async (product: Product) => {
    if (!user || !config?.purchaseKey || busy) return;
    setBusy(product.identifier);
    try {
      if (await buyJetons(config.purchaseKey, user.uid, product)) await load();
    } catch (e) { Alert.alert("Jeton", (e as Error).message); }
    finally { setBusy(null); }
  };

  const text = { color: colors.foreground, fontFamily: "Inter_600SemiBold" } as const;
  const muted = { color: colors.mutedForeground, fontSize: 12, lineHeight: 17 } as const;
  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <ScreenHeader title="Jetonlarım" />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 60 }}>
        {!user ? (
          <Button label="Giriş yap" onPress={() => router.push("/auth")} />
        ) : error ? (
          <Card><Text style={text}>{error}</Text><Button label="Tekrar dene" onPress={() => void load()} /></Card>
        ) : !me || !config ? (
          <ActivityIndicator color={colors.primary} />
        ) : (
          <>
            <Card>
              <Text style={muted}>Toplam bakiye</Text>
              <Text style={[text, { fontSize: 34 }]}>{money(me.wallet.purchased + me.wallet.earned)} jeton</Text>
              <Text style={muted}>Satın alınan {money(me.wallet.purchased)} · Kazanılan {money(me.wallet.earned)}</Text>
            </Card>
            <Text style={[text, { fontSize: 17 }]}>Jeton paketleri</Text>
            {Object.entries(config.products).map(([id, jetons]) => {
              const product = products.find(item => item.identifier === id);
              return (
                <TouchableOpacity key={id} disabled={!product || !!busy} onPress={() => product && void buy(product)} accessibilityRole="button">
                  <Card>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                      <Feather name="disc" size={22} color={colors.primary} />
                      <Text style={[text, { flex: 1, fontSize: 16 }]}>{money(jetons)} jeton</Text>
                      {busy === id ? <ActivityIndicator color={colors.primary} />
                        : <Text style={[text, { color: product ? colors.primary : colors.mutedForeground }]}>
                          {product?.priceString ?? (productError ? "Kullanılamıyor" : "Yakında")}
                        </Text>}
                    </View>
                  </Card>
                </TouchableOpacity>
              );
            })}
            {!products.length && productError && <Text style={muted}>{productError}</Text>}
            <Text style={muted}>Satın alınan jetonlar ücretli bölüm açmak ve öne çıkarmak içindir; nakde çevrilmez.</Text>
            <Text style={[text, { fontSize: 17 }]}>Hareketler</Text>
            {!me.transactions.length && <Text style={muted}>Henüz hareket yok.</Text>}
            {me.transactions.map(item => (
              <Card key={item.id}>
                <View style={{ flexDirection: "row", gap: 10 }}>
                  <Text style={[muted, { flex: 1, color: colors.foreground }]}>{item.title ?? item.type}</Text>
                  <Text style={[text, { color: item.amount > 0 ? "#22c55e" : colors.foreground }]}>{item.amount > 0 ? "+" : ""}{money(item.amount)}</Text>
                </View>
              </Card>
            ))}
          </>
        )}
      </ScrollView>
    </View>
  );
}
