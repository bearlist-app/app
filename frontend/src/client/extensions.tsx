import type { LucideIcon } from "lucide-react";
import type { Item } from "./model";
import type { PlannerProps } from "./PlannerShared";
export const extensionModules: [string, string, LucideIcon][] = [];
export function startWorkspace() {}
export const plannerShortcut = (_page: string) => false;
export function ExtraFields(_props: { r: Item }) {
  return null;
}
export function SettingsExtension() {
  return null;
}
export function ExtensionBadge(_props: { page: string }) {
  return null;
}
export function ExtensionView(_props: PlannerProps) {
  return null;
}
