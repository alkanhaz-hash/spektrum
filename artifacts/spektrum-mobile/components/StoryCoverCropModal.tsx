import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Dimensions,
  Image,
  Modal,
  PanResponder,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";
import * as ImageManipulator from "expo-image-manipulator";
import { useColors } from "@/hooks/useColors";
import { getCoverCropRect } from "@/lib/cover-crop-geometry";

type Props = {
  visible: boolean;
  uri: string;
  width: number;
  height: number;
  onCancel: () => void;
  onSave: (uri: string) => void;
};

type CropSource = { uri: string; width: number; height: number };
type Offset = { x: number; y: number };

const frameWidth = Math.min(320, Dimensions.get("window").width - 56);
const frameHeight = frameWidth * 1.5;
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

function clampOffset(offset: Offset, imageWidth: number, imageHeight: number): Offset {
  return {
    x: clamp(offset.x, -(imageWidth - frameWidth) / 2, (imageWidth - frameWidth) / 2),
    y: clamp(offset.y, -(imageHeight - frameHeight) / 2, (imageHeight - frameHeight) / 2),
  };
}

export default function StoryCoverCropModal({ visible, uri, width, height, onCancel, onSave }: Props) {
  const colors = useColors();
  const [source, setSource] = useState<CropSource>({ uri, width, height });
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState<Offset>({ x: 0, y: 0 });
  const [busy, setBusy] = useState(false);
  const offsetRef = useRef(offset);
  const dragOrigin = useRef<Offset>({ x: 0, y: 0 });
  offsetRef.current = offset;

  useEffect(() => {
    if (!visible) return;
    setSource({ uri, width, height });
    setZoom(1);
    setOffset({ x: 0, y: 0 });
    setBusy(false);
  }, [visible, uri, width, height]);

  const baseScale = Math.max(frameWidth / source.width, frameHeight / source.height);
  const imageWidth = source.width * baseScale * zoom;
  const imageHeight = source.height * baseScale * zoom;

  const panResponder = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_event, gesture) => Math.abs(gesture.dx) > 2 || Math.abs(gesture.dy) > 2,
    onPanResponderGrant: () => { dragOrigin.current = offsetRef.current; },
    onPanResponderMove: (_event, gesture) => {
      setOffset(clampOffset({
        x: dragOrigin.current.x + gesture.dx,
        y: dragOrigin.current.y + gesture.dy,
      }, imageWidth, imageHeight));
    },
  }), [imageWidth, imageHeight]);

  const changeZoom = (amount: number) => {
    const next = clamp(zoom + amount, 1, 3);
    const nextWidth = source.width * baseScale * next;
    const nextHeight = source.height * baseScale * next;
    setZoom(next);
    setOffset(current => clampOffset(current, nextWidth, nextHeight));
  };

  const rotate = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const rotated = await ImageManipulator.manipulateAsync(
        source.uri,
        [{ rotate: 90 }],
        { compress: 0.96, format: ImageManipulator.SaveFormat.JPEG },
      );
      setSource({ uri: rotated.uri, width: rotated.width, height: rotated.height });
      setZoom(1);
      setOffset({ x: 0, y: 0 });
    } catch {
      Alert.alert("Döndürülemedi", "Görselin yönü değiştirilemedi. Başka bir görsel deneyebilirsin.");
    } finally {
      setBusy(false);
    }
  };

  const saveCrop = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const crop = getCoverCropRect({
        sourceWidth: source.width,
        sourceHeight: source.height,
        frameWidth,
        frameHeight,
        zoom,
        offset,
      });
      const cropped = await ImageManipulator.manipulateAsync(
        source.uri,
        [
          { crop },
          { resize: { width: 800, height: 1200 } },
        ],
        { compress: 0.88, format: ImageManipulator.SaveFormat.JPEG },
      );
      onSave(cropped.uri);
    } catch {
      Alert.alert("Kapak kaydedilemedi", "Kadraj oluşturulamadı. Lütfen tekrar dene.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onCancel}>
      <SafeAreaView style={[styles.screen, { backgroundColor: colors.background }]}>
        <View style={[styles.header, { borderBottomColor: colors.border }]}>
          <TouchableOpacity onPress={onCancel} accessibilityRole="button" accessibilityLabel="Kadrajlamayı iptal et">
            <Feather name="x" size={24} color={colors.foreground} />
          </TouchableOpacity>
          <Text style={[styles.title, { color: colors.foreground }]}>Kapak kadrajı</Text>
          <View style={{ width: 24 }} />
        </View>

        <View style={styles.content}>
          <Text style={[styles.help, { color: colors.mutedForeground }]}>
            Dikey çerçeveyi dolduracak şekilde görseli sürükle. Yakınlaştırıp yönünü değiştirebilirsin.
          </Text>
          <View
            style={[styles.cropFrame, { width: frameWidth, height: frameHeight, borderColor: colors.primary }]}
            {...panResponder.panHandlers}
          >
            <Image
              source={{ uri: source.uri }}
              style={{
                position: "absolute",
                width: imageWidth,
                height: imageHeight,
                left: (frameWidth - imageWidth) / 2 + offset.x,
                top: (frameHeight - imageHeight) / 2 + offset.y,
              }}
              resizeMode="stretch"
            />
            <View pointerEvents="none" style={styles.frameGuide} />
          </View>

          <View style={styles.controls}>
            <TouchableOpacity
              style={[styles.controlButton, { borderColor: colors.border }]}
              onPress={() => changeZoom(-0.2)}
              disabled={busy || zoom <= 1}
              accessibilityRole="button"
              accessibilityLabel="Uzaklaştır"
            >
              <Feather name="minus" size={18} color={colors.foreground} />
            </TouchableOpacity>
            <Text style={[styles.zoomLabel, { color: colors.mutedForeground }]}>{Math.round(zoom * 100)}%</Text>
            <TouchableOpacity
              style={[styles.controlButton, { borderColor: colors.border }]}
              onPress={() => changeZoom(0.2)}
              disabled={busy || zoom >= 3}
              accessibilityRole="button"
              accessibilityLabel="Yakınlaştır"
            >
              <Feather name="plus" size={18} color={colors.foreground} />
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.controlButton, styles.rotateButton, { borderColor: colors.border }]}
              onPress={rotate}
              disabled={busy}
              accessibilityRole="button"
              accessibilityLabel="Görseli döndür"
            >
              <Feather name="rotate-cw" size={17} color={colors.foreground} />
              <Text style={[styles.rotateText, { color: colors.foreground }]}>Döndür</Text>
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            style={[styles.saveButton, { backgroundColor: colors.primary }]}
            onPress={saveCrop}
            disabled={busy}
            accessibilityRole="button"
          >
            {busy
              ? <ActivityIndicator color="#fff" />
              : <Text style={styles.saveText}>Bu kapağı kullan</Text>}
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: {
    minHeight: 54,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  title: { fontSize: 17, fontFamily: "Inter_700Bold" },
  content: { flex: 1, alignItems: "center", justifyContent: "center", padding: 20, gap: 18 },
  help: { maxWidth: 340, fontSize: 14, lineHeight: 20, textAlign: "center" },
  cropFrame: {
    overflow: "hidden",
    borderWidth: 2,
    borderRadius: 12,
    backgroundColor: "#101018",
  },
  frameGuide: {
    ...StyleSheet.absoluteFillObject,
    borderColor: "rgba(255,255,255,0.25)",
    borderWidth: 1,
  },
  controls: { flexDirection: "row", alignItems: "center", gap: 12 },
  controlButton: {
    minWidth: 42,
    height: 42,
    paddingHorizontal: 10,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: 6,
  },
  zoomLabel: { minWidth: 46, textAlign: "center", fontSize: 13, fontFamily: "Inter_600SemiBold" },
  rotateButton: { marginLeft: 8 },
  rotateText: { fontSize: 12, fontFamily: "Inter_500Medium" },
  saveButton: { width: "100%", maxWidth: 360, minHeight: 50, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  saveText: { color: "#fff", fontSize: 15, fontFamily: "Inter_700Bold" },
});
