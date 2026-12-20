import type { ComponentType } from "react";
import type { Schedule } from "./PlannerCalendar";
export function extraSchedule(
  _page: string,
):
  | { modes: string[]; initial: string; View: ComponentType<Schedule> }
  | undefined {
  return undefined;
}
