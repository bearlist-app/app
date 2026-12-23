import {
  ChartGantt,
  ChartNoAxesCombined,
  UsersRound,
  Link2,
  Sparkles,
  type LucideIcon,
} from "lucide-react";
import { Membership } from "./Membership";
import { Integrations } from "./Integrations";
import { Team, TeamHistory } from "./Team";
import { Assistant } from "./Assistant";
import { Planner } from "./Planner";
import type { PlannerProps } from "./PlannerShared";
import { mobile } from "../mobile/mobile";
import { get } from "./store";
export { TeamFields as ExtraFields, startTeam as startWorkspace } from "./Team";
export { Membership as SettingsExtension } from "./Membership";

export const extensionModules: [string, string, LucideIcon][] = [
  ["timeline", "时间线", ChartGantt],
  ["stats", "数据统计", ChartNoAxesCombined],
];
if (!mobile) extensionModules.push(["team", "共享协作", UsersRound]);
extensionModules.push(["assistant", "AI 助手", Sparkles]);
if (!mobile) extensionModules.push(["integrations", "第三方关联", Link2]);
export const plannerShortcut = (page: string) => page === "timeline";
function locked(page: string) {
  const { member } = get();
  return Object.hasOwn(member.vipOnly, page) && member.allowed[page] !== true;
}
export function ExtensionBadge({ page }: { page: string }) {
  return locked(page) && get().member.vipOnly[page] ? (
    <small aria-hidden="true" className="vipLabel">
      VIP
    </small>
  ) : null;
}
export function ExtensionView(props: PlannerProps & { voiceSetup?: boolean }) {
  if (locked(props.page))
    return (
      <>
        <Membership expanded />
        {props.page === "team" && (
          <TeamHistory lists={props.lists} open={props.open} />
        )}
      </>
    );
  if (props.page === "integrations") return <Integrations />;
  if (props.page === "assistant")
    return <Assistant open={props.open} voiceSetup={props.voiceSetup} />;
  if (props.page === "team")
    return <Team lists={props.lists} open={props.open} />;
  return <Planner {...props} />;
}
