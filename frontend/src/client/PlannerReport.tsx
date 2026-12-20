import { useEffect, useState } from "react";
import { get, requestAccount } from "./store";
import { refreshMember } from "./extensionStore";

// Key each answer to the exact inputs. Never render a stale report after
// switching accounts, filters or date ranges.
export function useReport<T>(payload: object) {
  const { user, member } = get();
  const body = JSON.stringify(payload);
  const key = JSON.stringify([user, member.revision, body]);
  const [attempt, retry] = useState(0);
  const [answer, setAnswer] = useState<{
    key: string;
    result?: T;
    error?: string;
  }>();
  useEffect(() => {
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const result = await requestAccount(
          "",
          "member/planner",
          JSON.parse(body),
        );
        if (active) setAnswer({ key, result });
      } catch (e) {
        if (!active) return;
        setAnswer({
          key,
          error: e instanceof Error ? e.message : "无法验证权限",
        });
        void refreshMember();
      }
    }, 100);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [key, body, attempt]);
  const current = answer?.key === key ? answer : undefined;
  const notice = (
    <div className="pl-empty" role="status">
      {current?.error || "正在加载…"}
      {current?.error && (
        <button
          className="blue"
          onClick={() => {
            setAnswer(undefined);
            retry((n) => n + 1);
          }}
        >
          重试
        </button>
      )}
    </div>
  );
  return { result: current?.result, notice };
}
