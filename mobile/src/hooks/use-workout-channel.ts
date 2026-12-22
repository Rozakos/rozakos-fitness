import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { WS_URL } from "@/api/config";
import type { LiveMessage } from "@/api/types";
import { useAuth } from "@/store/auth";

export interface LiveRep {
  exerciseId: number;
  count: number;
  at: number;
}

/** Keeps the connection open through proxies and shows a dead one. */
const PING_MS = 30_000;

/**
 * Joins the live channel of the active workout. Device-logged sets arrive as
 * `set_logged` (we refetch the workout); in-progress reps arrive as `rep`
 * events and are surfaced for the live rep badge.
 */
export function useWorkoutChannel(workoutId: number | undefined) {
  const token = useAuth((s) => s.token);
  const qc = useQueryClient();
  const [liveRep, setLiveRep] = useState<LiveRep | null>(null);
  const [connected, setConnected] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);

  useEffect(() => {
    if (workoutId === undefined || !token) return;
    let closed = false;
    let attempts = 0;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let ping: ReturnType<typeof setInterval> | undefined;

    const connect = () => {
      const ws = new WebSocket(`${WS_URL}/ws/workout/${workoutId}?token=${token}`);
      wsRef.current = ws;

      ws.onopen = () => {
        setConnected(true);
        // sets a device logged while we were away
        if (attempts > 0) qc.invalidateQueries({ queryKey: ["active-workout"] });
        attempts = 0;
        ping = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "ping" }));
        }, PING_MS);
      };
      ws.onclose = (event) => {
        clearInterval(ping);
        if (closed) return;
        setConnected(false);
        // 4401 and 4404: signed out or not our workout, trying again cannot help
        if (event.code === 4401 || event.code === 4404) return;
        retry = setTimeout(connect, Math.min(30_000, 2_000 * 2 ** attempts));
        attempts += 1;
      };
      ws.onmessage = (event) => {
        let msg: LiveMessage;
        try {
          msg = JSON.parse(event.data as string);
        } catch {
          return;
        }
        if (msg.type === "rep") {
          setLiveRep({ exerciseId: msg.exercise_id, count: msg.count, at: Date.now() });
        } else if (msg.type === "set_logged") {
          setLiveRep(null);
          qc.invalidateQueries({ queryKey: ["active-workout"] });
        }
      };
    };
    connect();

    return () => {
      closed = true;
      clearTimeout(retry);
      clearInterval(ping);
      setConnected(false);
      wsRef.current?.close();
    };
  }, [workoutId, token, qc]);

  return { liveRep, connected };
}
