import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { copyAudioFile } from "./audio-file";

const fake = vi.hoisted(() => ({
  get: vi.fn(), upload: vi.fn(), remove: vi.fn(), toast: vi.fn(),
  saved: new Map<string, File>(), savePending: vi.fn(), restorePending: vi.fn(), clearPending: vi.fn(),
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { uid: "writer" } }) }));
vi.mock("@/contexts/LocaleContext", () => ({ useLocale: () => ({ t: (text: string) => text }) }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: fake.toast }) }));
vi.mock("@/lib/chapter-audio", () => ({
  getChapterAudioState: fake.get, uploadChapterAudio: fake.upload, removeChapterAudio: fake.remove,
}));
vi.mock("@/lib/pending-audio", () => ({
  savePendingAudio: fake.savePending, restorePendingAudio: fake.restorePending, clearPendingAudio: fake.clearPending,
}));
import ChapterAudioSection from "@/components/ChapterAudioSection";

let root: Root, container: HTMLDivElement;
function makeFile(name = "hikaye.mp3", type = "application/octet-stream") {
  const file = new File([new Uint8Array(1024)], name, { type });
  Object.defineProperty(file, "arrayBuffer", { value: vi.fn(async () => new ArrayBuffer(1024)) });
  return file;
}
beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  fake.get.mockResolvedValue({ audio: null, canUpload: true });
  fake.saved.clear();
  fake.savePending.mockImplementation(async (key: string, file: File) => { fake.saved.set(key, file); });
  fake.restorePending.mockImplementation(async (key: string) => fake.saved.get(key) ?? null);
  fake.clearPending.mockImplementation(async (key: string) => { fake.saved.delete(key); });
  fake.upload.mockResolvedValue({ id: "audio-1", fileName: "hikaye.mp3", sizeBytes: 1024, playbackUrl: "/audio" });
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: vi.fn(() => "blob:test"), revokeObjectURL: vi.fn() }));
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});
async function choose() {
  const input = container.querySelector<HTMLInputElement>('[data-testid="input-audio-file"]')!;
  Object.defineProperty(input, "files", { configurable: true, value: [makeFile()] });
  await act(async () => input.dispatchEvent(new Event("change", { bubbles: true })));
}
function button(id: string) { return container.querySelector<HTMLButtonElement>(`[data-testid="${id}"]`)!; }

it("normalizes Android picker MIME without reading the whole file into phone memory", async () => {
  const original = makeFile();
  const copied = await copyAudioFile(original);
  expect(copied).not.toBe(original);
  expect(copied.size).toBe(1024);
  expect(copied.type).toBe("audio/mpeg");
  expect(original.arrayBuffer).not.toHaveBeenCalled();
  await expect(copyAudioFile(makeFile("recording.3gp"))).rejects.toThrow("Ses kaydet");
  await expect(copyAudioFile(new File([], "empty.mp3"))).rejects.toThrow("boş");
});
it("keeps selected audio visible until rights approval, uploads it, then shows the saved audio", async () => {
  const pending = vi.fn();
  await act(async () => root.render(<ChapterAudioSection chapterId="chapter" canManage onPendingChange={pending} />));
  await choose();
  expect(container.querySelector('[data-testid="text-audio-pending-name"]')?.textContent).toBe("hikaye.mp3");
  expect(pending).toHaveBeenLastCalledWith(true);
  expect(button("button-audio-upload").disabled).toBe(true);
  await act(async () => container.querySelector<HTMLInputElement>('[data-testid="checkbox-audio-rights"]')!.click());
  expect(button("button-audio-upload").disabled).toBe(false);
  await act(async () => button("button-audio-upload").click());
  expect(fake.upload).toHaveBeenCalledOnce();
  expect(fake.clearPending).toHaveBeenCalledWith("writer:chapter");
  expect(container.querySelector('[data-testid="text-audio-filename"]')?.textContent).toContain("hikaye.mp3");
  expect(pending).toHaveBeenLastCalledWith(false);
});
it("restores the selected file after remount without restoring rights approval", async () => {
  await act(async () => root.render(<ChapterAudioSection chapterId="chapter" canManage />));
  await choose();
  await act(async () => container.querySelector<HTMLInputElement>('[data-testid="checkbox-audio-rights"]')!.click());
  expect(fake.savePending).toHaveBeenCalledWith("writer:chapter", expect.any(File));
  await act(async () => root.render(null));
  await act(async () => root.render(<ChapterAudioSection chapterId="chapter" canManage />));
  expect(container.querySelector('[data-testid="text-audio-pending-name"]')?.textContent).toBe("hikaye.mp3");
  expect(container.textContent).toContain("geri getirildi");
  expect(button("button-audio-upload").disabled).toBe(true);
});
it("clears recovery on explicit cancellation and isolates chapters and readers", async () => {
  fake.saved.set("writer:other", makeFile("other.mp3"));
  await act(async () => root.render(<ChapterAudioSection chapterId="chapter" canManage />));
  expect(container.querySelector('[data-testid="panel-audio-upload"]')).toBeNull();
  await choose();
  await act(async () => button("button-audio-cancel-pick").click());
  await act(async () => root.render(null));
  await act(async () => root.render(<ChapterAudioSection chapterId="chapter" canManage />));
  expect(container.querySelector('[data-testid="panel-audio-upload"]')).toBeNull();
  await act(async () => root.render(<ChapterAudioSection chapterId="other" />));
  expect(container.querySelector('[data-testid="panel-audio-upload"]')).toBeNull();
});
it("retains the chosen file and displays the actual upload failure for retry", async () => {
  fake.upload.mockRejectedValueOnce(new Error("Hesabını doğrulamalısın."));
  await act(async () => root.render(<ChapterAudioSection chapterId="chapter" canManage />));
  await choose();
  await act(async () => container.querySelector<HTMLInputElement>('[data-testid="checkbox-audio-rights"]')!.click());
  await act(async () => button("button-audio-upload").click());
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("Hesabını doğrulamalısın.");
  expect(container.querySelector('[data-testid="text-audio-pending-name"]')?.textContent).toBe("hikaye.mp3");
  expect(fake.get).toHaveBeenCalledOnce();
});
it("shows the save-first instruction for a new chapter", async () => {
  await act(async () => root.render(<ChapterAudioSection canManage />));
  expect(container.textContent).toContain("önce taslağı kaydet");
});
it("finishes a browser recording into the visible rights-confirmation panel", async () => {
  const stopTrack = vi.fn();
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: vi.fn(async () => ({ getTracks: () => [{ stop: stopTrack }] })) } });
  class Recorder {
    static isTypeSupported(type: string) { return type.startsWith("audio/webm"); }
    state = "inactive";
    ondataavailable?: (event: { data: Blob }) => void;
    onstop?: () => void;
    start() { this.state = "recording"; }
    stop() {
      this.state = "inactive";
      this.ondataavailable?.({ data: new Blob([new Uint8Array(1024)], { type: "audio/webm" }) });
      this.onstop?.();
    }
  }
  vi.stubGlobal("MediaRecorder", Recorder);
  await act(async () => root.render(<ChapterAudioSection chapterId="chapter" canManage />));
  await act(async () => button("button-audio-record").click());
  expect(button("button-audio-record").textContent).toBe("Kaydı bitir");
  await act(async () => button("button-audio-record").click());
  expect(container.querySelector('[data-testid="text-audio-pending-name"]')?.textContent).toMatch(/\.webm$/);
  expect(container.querySelector('audio[controls]')).not.toBeNull();
  expect(stopTrack).toHaveBeenCalled();
});
