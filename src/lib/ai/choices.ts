// The services and models a use of AI can be set to: Settings → AI → Uses
// picks from these, and so does the menu in a conversation with the
// reviewer (ReviewThread.tsx), where the model can be changed between
// messages. On-device lists the downloaded GGUFs; Anthropic and OpenAI
// list what Test found for the account, or the price table before Test.
import { invoke } from "../tauri";
import type { KeyStatus, Provider } from "../types";
import { localLabel } from "./localModels";
import { ONLINE_MODELS, modelLabel } from "./models";

export type Online = Exclude<Provider, "local">;

export interface Listed {
  id: string;
  label: string;
}

export const LIST_KEY = (p: Online) => `nudge-ai-models.${p}`;

/** The models Test found for a service's account. */
export function listedModels(p: Online): Listed[] {
  try {
    return JSON.parse(localStorage.getItem(LIST_KEY(p)) ?? "[]") as Listed[];
  } catch {
    return [];
  }
}

export function servicesFor(keys: KeyStatus, installed: string[]): Provider[] {
  return [
    ...(installed.length ? (["local"] as Provider[]) : []),
    ...(keys.anthropic ? (["anthropic"] as Provider[]) : []),
    ...(keys.openai ? (["openai"] as Provider[]) : []),
  ];
}

export function modelsFor(p: Provider, installed: string[]): Listed[] {
  if (p === "local") return installed.map((f) => ({ id: f, label: localLabel(f) }));
  const listed = listedModels(p);
  return listed.length ? listed : ONLINE_MODELS.filter((m) => m.provider === p).map((m) => ({ id: m.id, label: m.label }));
}

/** The downloaded on-device models' file names. */
export async function installedLocal(): Promise<string[]> {
  try {
    const st = await invoke<{ installed: { file: string }[] }>("local_status", { files: [] });
    return st.installed.map((m) => m.file);
  } catch {
    return [];
  }
}

/** A model's name as a menu or a reply's foot shows it. */
export function choiceLabel(provider: Provider | undefined, model: string | undefined): string {
  if (provider === "local") return localLabel(model ?? "");
  return model ? modelLabel(model) : "";
}
