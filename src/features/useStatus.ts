import { useEffect, useState } from "react";
import { watchStatus, watchVisible } from "../services/engine";
import type { StatusSnapshot } from "../services/types";

/** Live numbers, read only while this window can be seen. */
export function useStatus() {
  const [status, setStatus] = useState<StatusSnapshot>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    let stop: (() => void) | undefined;
    const end = () => { stop?.(); stop = undefined; };
    const unwatch = watchVisible(visible => {
      if (!visible) end();
      else stop ??= watchStatus(value => { setStatus(value); setError(undefined); }, setError);
    });
    return () => { unwatch(); end(); };
  }, []);
  return { status, error };
}
