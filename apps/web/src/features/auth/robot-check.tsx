"use client";

import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  ROBOT_CHECK_PAGE_PATH,
  ROBOT_CHECK_SECONDS,
  RobotCheckMessageSchema,
  type RobotCheckMessage,
} from "@cellr/domain";
import { Button } from "@/ui/button";
import { cn } from "@/ui/cn";
import { useRobotCheckOn } from "./robot-check-on";

/** The person stopped the check, or left the screen it was for: nothing to send, and nothing to say about it. */
export class RobotCheckStopped extends Error {
  constructor() {
    super("The robot check was stopped.");
    this.name = "RobotCheckStopped";
  }
}

interface Run {
  id: number;
  passed: (token: string | undefined) => void;
  stopped: () => void;
}

export interface RobotCheck {
  /** Where the check is drawn. Nothing at all, unless a check is running; nothing to see, unless Cloudflare asks. */
  box: ReactNode;
  /**
   * A fresh token, for one request for a code. Undefined when there is no check here, or when it could not be done (no
   * network, blocked, refused): ask for the code all the same, Supabase Auth decides, and its refusal is put in words
   * (CHECK_FAILED). Rejects with RobotCheckStopped.
   */
  token: () => Promise<string | undefined>;
  /** Gives up on a check that is running. */
  stop: () => void;
}

/** The robot check before a code is e-mailed (docs/OPEN-SIGNUP.md), for a form that asks for one. */
export function useRobotCheck(): RobotCheck {
  const on = useRobotCheckOn();
  const [run, setRun] = useState<Run | null>(null);
  const running = useRef<Run | null>(null);
  const count = useRef(0);

  const end = useCallback((which: Run | null) => {
    if (running.current !== which) return;
    running.current = null;
    setRun(null);
  }, []);
  const stop = useCallback(() => {
    const current = running.current;
    end(current);
    current?.stopped();
  }, [end]);
  // the form gone: what waited for a token does not go on
  useEffect(() => () => running.current?.stopped(), []);

  const token = useCallback(async () => {
    if (!on || !navigator.onLine) return undefined;
    stop();
    return new Promise<string | undefined>((resolve, reject) => {
      const next: Run = {
        id: ++count.current,
        passed: (value) => {
          end(next);
          resolve(value);
        },
        stopped: () => reject(new RobotCheckStopped()),
      };
      running.current = next;
      setRun(next);
    });
  }, [on, stop, end]);

  return { box: run && <RobotCheckBox key={run.id} run={run} onStop={stop} />, token, stop };
}

/** The message in an event of the check's own frame, or null: anything else that arrives in this window. */
export function robotCheckMessage(
  event: Pick<MessageEvent, "origin" | "source" | "data">,
  frame: MessageEventSource | null | undefined,
  origin: string,
): RobotCheckMessage | null {
  if (!frame || event.source !== frame || event.origin !== origin) return null;
  const parsed = RobotCheckMessageSchema.safeParse(
    (event.data as { cellrRobotCheck?: unknown } | null)?.cellrRobotCheck,
  );
  return parsed.success ? parsed.data : null;
}

function RobotCheckBox({ run, onStop }: { run: Run; onStop: () => void }) {
  const t = useTranslations("pin");
  const tc = useTranslations("common");
  const locale = useLocale();
  const frame = useRef<HTMLIFrameElement>(null);
  const [asks, setAsks] = useState(false);
  const ready = useRef(false);
  const theme = document.documentElement.dataset.theme ?? "auto";

  useEffect(() => {
    // it takes a second or two; a check that never comes must not keep anybody waiting
    const late = window.setTimeout(() => run.passed(undefined), ROBOT_CHECK_SECONDS * 1000);
    const hear = (event: MessageEvent) => {
      const message = robotCheckMessage(
        event,
        frame.current?.contentWindow,
        window.location.origin,
      );
      if (!message) return;
      ready.current = true;
      if (message.type === "token") run.passed(message.token);
      else if (message.type === "failed") run.passed(undefined);
      else if (message.type === "asks") {
        window.clearTimeout(late); // a person may take their time
        setAsks(true);
      }
    };
    window.addEventListener("message", hear);
    return () => {
      window.clearTimeout(late);
      window.removeEventListener("message", hear);
    };
  }, [run]);

  useEffect(() => {
    if (asks) frame.current?.scrollIntoView({ block: "nearest" });
  }, [asks]);

  return (
    <div className={cn("relative", asks && "mt-6 flex flex-col items-center gap-3")}>
      <p role="status" className="text-center text-small text-ink-2">
        {asks && t("checkAsks")}
      </p>
      <iframe
        ref={frame}
        src={`${ROBOT_CHECK_PAGE_PATH}?lang=${locale}&theme=${theme}`}
        title={t("checkTitle")}
        // Full size but out of sight until it asks for something: a frame without a size may not be run by the browser.
        className={cn(
          "h-[75px] w-full min-w-[300px] border-0",
          !asks && "pointer-events-none absolute top-0 left-0 opacity-0",
        )}
        aria-hidden={!asks}
        tabIndex={asks ? undefined : -1}
        // The browser's own error page says nothing: then the check is not coming, and there is no use in waiting.
        onLoad={() => window.setTimeout(() => ready.current || run.passed(undefined), 500)}
      />
      {asks && (
        <Button variant="ghost" size="sm" onClick={onStop}>
          {tc("cancel")}
        </Button>
      )}
    </div>
  );
}
