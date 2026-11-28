import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";

export type SaveResult = { path: string; bytes: number };

const b64ToBytes = (base64: string): Uint8Array => {
  const raw = atob(base64);
  const bytes = new Uint8Array(raw.length);
  for (let index = 0; index < raw.length; index += 1) bytes[index] = raw.charCodeAt(index);
  return bytes;
};

const bytesToB64 = (bytes: Uint8Array): string => {
  let binary = "";
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
};

export const readBytes = async (path: string): Promise<Uint8Array> => {
  const base64 = await invoke<string>("read_file_base64", { path });
  return b64ToBytes(base64);
};

export const writeBytes = (path: string, bytes: Uint8Array): Promise<SaveResult> =>
  invoke<SaveResult>("write_file_base64", { path, data: bytesToB64(bytes) });

export const writeText = (path: string, text: string): Promise<SaveResult> =>
  invoke<SaveResult>("write_text_file", { path, text });

export const exportPdf = (html: string, path: string): Promise<SaveResult> =>
  invoke<SaveResult>("export_pdf", { html, output: path });

export const openPresenter = (): Promise<void> => invoke<void>("open_presenter");

export const closePresenter = (label: string): Promise<void> => invoke<void>("close_presenter", { label });

export const pickPptx = async (): Promise<string | null> => {
  const result = await open({ multiple: false, directory: false, filters: [{ name: "演示文稿", extensions: ["pptx"] }] });
  return typeof result === "string" ? result : null;
};

export const pickSavePptx = async (title: string): Promise<string | null> => {
  const result = await save({ defaultPath: `${title || "未命名演示"}.pptx`, filters: [{ name: "演示文稿", extensions: ["pptx"] }] });
  return typeof result === "string" ? result : null;
};

export const pickExport = async (title: string, extension: string, label: string): Promise<string | null> => {
  const result = await save({ defaultPath: `${title || "演示"}.${extension}`, filters: [{ name: label, extensions: [extension] }] });
  return typeof result === "string" ? result : null;
};

export const pickFolder = async (): Promise<string | null> => {
  const result = await open({ directory: true, multiple: false });
  return typeof result === "string" ? result : null;
};

export const pickImage = async (): Promise<string | null> => {
  const result = await open({ multiple: false, directory: false, filters: [{ name: "图片", extensions: ["png", "jpg", "jpeg", "webp"] }] });
  return typeof result === "string" ? result : null;
};

export type Recent = { path: string; title: string; slides: number; theme: string; at: number };

export const loadRecent = (): Recent[] => {
  try {
    const raw = JSON.parse(localStorage.getItem("lanterna:recents") ?? "[]") as Recent[];
    return raw.filter((item) => item.path).slice(0, 12);
  } catch {
    return [];
  }
};

export const remember = (deckTitle: string, path: string, slides: number, theme: string) => {
  const item: Recent = { path, title: deckTitle, slides, theme, at: Date.now() };
  const recents = [item, ...loadRecent().filter((entry) => entry.path !== path)].slice(0, 12);
  localStorage.setItem("lanterna:recents", JSON.stringify(recents));
  return recents;
};

export const titleFromPath = (path: string) => path.split(/[\\/]/).pop()?.replace(/\.pptx$/i, "") || "未命名演示";
