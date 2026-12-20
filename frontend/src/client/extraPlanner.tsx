import type { ReactNode } from "react";
import type { Plan } from "./PlannerShared";
import { Statistics } from "./PlannerStats";
import "./extendedPlanner.css";
export function extraPlanner(plan: Plan, filter: ReactNode) {
  return plan.page === "stats" ? (
    <Statistics plan={plan} filter={filter} />
  ) : null;
}
