"use client";

/**
 * The "Log out" button of the staff tools, and the 15-minute idle log-out.
 *
 * In simple words: if a staff member does nothing (no click, key or scroll)
 * for 15 minutes, this logs them out and goes back to the staff log-in. The
 * server refuses after 15 minutes anyway (staff_activity, migration 8); this
 * only makes the screen follow, so no customer data stays on an unattended screen.
 */

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { ROUTES } from "@/config/routes";
import { STAFF_IDLE_MS, staffLogOut } from "./opsService";

const ACTIVITY_EVENTS = ["pointerdown", "keydown", "scroll", "wheel", "touchstart"] as const;

export function StaffSessionBar() {
  const router = useRouter();
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const lastActivity = useRef(0);

  const logOut = useCallback(async () => {
    setIsLoggingOut(true);
    await staffLogOut();
    router.replace(ROUTES.opsLogIn);
  }, [router]);

  useEffect(() => {
    lastActivity.current = Date.now();
    const noteActivity = () => {
      lastActivity.current = Date.now();
    };
    for (const name of ACTIVITY_EVENTS) window.addEventListener(name, noteActivity, { passive: true });
    const timer = window.setInterval(() => {
      if (Date.now() - lastActivity.current >= STAFF_IDLE_MS) void logOut();
    }, 30_000);
    return () => {
      for (const name of ACTIVITY_EVENTS) window.removeEventListener(name, noteActivity);
      window.clearInterval(timer);
    };
  }, [logOut]);

  return (
    <Button variant="ghost" className="whitespace-nowrap" onClick={() => void logOut()} isLoading={isLoggingOut} loadingLabel="Logging out">
      Log out
    </Button>
  );
}
