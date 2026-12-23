"use client";

import { useEffect } from "react";
import { useMe } from "@/lib/use-me";

// Someone signed in who opens /settings goes on to their own.
export default function OwnSettings() {
  const me = useMe();
  useEffect(() => {
    if (me) location.replace("/settings/profile");
  }, [me]);
  return null;
}
