import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api } from "./client";
import type {
  ApiKeyInfo,
  BodyweightEntry,
  Exercise,
  ExerciseHistoryEntry,
  ExercisePRs,
  ExerciseSetupEntry,
  ExerciseTrendPoint,
  Routine,
  WeekVolume,
  Workout,
  WorkoutSet,
  WorkoutSummary,
} from "./types";

// --- exercises ---

export function useExercises(search?: string, muscleGroup?: string) {
  const params = new URLSearchParams();
  if (search) params.set("search", search);
  if (muscleGroup) params.set("muscle_group", muscleGroup);
  const qs = params.toString();
  return useQuery<Exercise[]>({
    queryKey: ["exercises", search ?? "", muscleGroup ?? ""],
    queryFn: () => api(`/exercises${qs ? `?${qs}` : ""}`),
    // Each keystroke in the search box is a new query key. Without this the
    // screen fell back to its full-page spinner on every letter, which unmounted
    // the search input and closed the keyboard mid-word.
    placeholderData: keepPreviousData,
  });
}

export function useExercise(exerciseId: number | undefined) {
  return useQuery<Exercise>({
    queryKey: ["exercise", exerciseId],
    queryFn: () => api(`/exercises/${exerciseId}`),
    enabled: exerciseId !== undefined,
  });
}

export function useExerciseHistory(exerciseId: number | undefined, limit = 5) {
  return useQuery<ExerciseHistoryEntry[]>({
    queryKey: ["exercise-history", exerciseId, limit],
    queryFn: () => api(`/exercises/${exerciseId}/history?limit=${limit}`),
    enabled: exerciseId !== undefined,
  });
}

export function useCreateExercise() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { name: string; muscle_group: string; equipment: string }) =>
      api<Exercise>("/exercises", { method: "POST", body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["exercises"] }),
  });
}

/**
 * Attach or clear an exercise's form-demo video link. The exercise is embedded in
 * routine, workout and PR payloads, so every one of those caches is stale after
 * a change — invalidate broadly rather than surgically.
 */
export function useSetExerciseVideo() {
  const qc = useQueryClient();
  return useMutation({
    meta: { reportsError: true },
    mutationFn: ({ id, videoUrl }: { id: number; videoUrl: string | null }) =>
      api<Exercise>(`/exercises/${id}`, { method: "PATCH", body: { video_url: videoUrl } }),
    onSuccess: () => qc.invalidateQueries(),
  });
}

/**
 * Replace an exercise's machine-setup rows. The whole list is sent every time —
 * there is no per-row endpoint — and the same broad invalidation applies as for
 * the video link, since the exercise rides along in every nested payload.
 */
export function useSetExerciseSetup() {
  const qc = useQueryClient();
  return useMutation({
    meta: { reportsError: true },
    mutationFn: ({ id, setup }: { id: number; setup: ExerciseSetupEntry[] }) =>
      api<Exercise>(`/exercises/${id}`, { method: "PATCH", body: { setup } }),
    onSuccess: () => qc.invalidateQueries(),
  });
}

// --- routines ---

export interface RoutineExerciseInput {
  exercise_id: number;
  order: number;
  superset_group: number | null;
  target_sets: number;
  target_reps_min: number;
  target_reps_max: number;
}

export function useRoutines() {
  return useQuery<Routine[]>({ queryKey: ["routines"], queryFn: () => api("/routines") });
}

export function useSaveRoutine() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      name,
      exercises,
    }: {
      id?: number;
      name: string;
      exercises: RoutineExerciseInput[];
    }) =>
      id !== undefined
        ? api<Routine>(`/routines/${id}`, { method: "PUT", body: { name, exercises } })
        : api<Routine>("/routines", { method: "POST", body: { name, exercises } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["routines"] }),
  });
}

export function useDeleteRoutine() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api(`/routines/${id}`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["routines"] }),
  });
}

// --- workouts ---

export function useActiveWorkout() {
  return useQuery<Workout | null>({
    queryKey: ["active-workout"],
    queryFn: () => api("/workouts/active"),
  });
}

export function useWorkoutHistory(limit = 20) {
  return useQuery<WorkoutSummary[]>({
    queryKey: ["workouts", limit],
    queryFn: () => api(`/workouts?limit=${limit}`),
  });
}

export function useWorkout(id: number | undefined) {
  return useQuery<Workout>({
    queryKey: ["workout", id],
    queryFn: () => api(`/workouts/${id}`),
    enabled: id !== undefined,
  });
}

function useWorkoutMutation<TArgs>(fn: (args: TArgs) => Promise<unknown>, meta?: { reportsError: boolean }) {
  const qc = useQueryClient();
  return useMutation({
    meta,
    mutationFn: fn,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["active-workout"] });
      qc.invalidateQueries({ queryKey: ["workouts"] });
    },
  });
}

export function useStartWorkout() {
  return useWorkoutMutation((body: { routine_id?: number }) =>
    api<Workout>("/workouts", { method: "POST", body }),
  );
}

export function useUpdateWorkout() {
  return useWorkoutMutation(({ id, notes }: { id: number; notes: string | null }) =>
    api<Workout>(`/workouts/${id}`, { method: "PATCH", body: { notes } }),
  );
}

export function useFinishWorkout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api<Workout>(`/workouts/${id}/finish`, { method: "POST" }),
    onSuccess: () => {
      qc.invalidateQueries();
    },
  });
}

export function useDeleteWorkout() {
  return useWorkoutMutation((id: number) => api(`/workouts/${id}`, { method: "DELETE" }));
}

export function useAddWorkoutExercise() {
  return useWorkoutMutation(
    ({ workoutId, exerciseId, supersetGroup }: {
      workoutId: number;
      exerciseId: number;
      supersetGroup?: number | null;
    }) =>
      api(`/workouts/${workoutId}/exercises`, {
        method: "POST",
        body: { exercise_id: exerciseId, superset_group: supersetGroup ?? null },
      }),
  );
}

export function useUpdateWorkoutExercise() {
  return useWorkoutMutation(
    ({ workoutId, weId, ...body }: {
      workoutId: number;
      weId: number;
      exercise_id?: number;
      order?: number;
      superset_group?: number | null;
    }) => api(`/workouts/${workoutId}/exercises/${weId}`, { method: "PATCH", body }),
  );
}

export function useRemoveWorkoutExercise() {
  return useWorkoutMutation(({ workoutId, weId }: { workoutId: number; weId: number }) =>
    api(`/workouts/${workoutId}/exercises/${weId}`, { method: "DELETE" }),
  );
}

export function useLogSet() {
  return useWorkoutMutation(
    ({ workoutId, weId, ...body }: {
      workoutId: number;
      weId: number;
      reps: number;
      weight_kg: number;
      rpe?: number | null;
      is_warmup?: boolean;
    }) => api<WorkoutSet>(`/workouts/${workoutId}/exercises/${weId}/sets`, { method: "POST", body }),
    { reportsError: true },
  );
}

export function useUpdateSet() {
  return useWorkoutMutation(
    ({ workoutId, weId, setId, ...body }: {
      workoutId: number;
      weId: number;
      setId: number;
      reps?: number;
      weight_kg?: number;
      rpe?: number | null;
      is_warmup?: boolean;
    }) =>
      api<WorkoutSet>(`/workouts/${workoutId}/exercises/${weId}/sets/${setId}`, {
        method: "PATCH",
        body,
      }),
  );
}

export function useDeleteSet() {
  return useWorkoutMutation(
    ({ workoutId, weId, setId }: { workoutId: number; weId: number; setId: number }) =>
      api(`/workouts/${workoutId}/exercises/${weId}/sets/${setId}`, { method: "DELETE" }),
  );
}

// --- stats & bodyweight ---

export function usePRs() {
  return useQuery<ExercisePRs[]>({ queryKey: ["prs"], queryFn: () => api("/stats/prs") });
}

/**
 * The phone's IANA time zone, so the server buckets weeks on the same calendar
 * the phone does (it used UTC, which moved a late-Sunday workout a week).
 */
function deviceTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

function volumePath(weeks: number): string {
  return `/stats/volume?weeks=${weeks}&tz=${encodeURIComponent(deviceTimeZone())}`;
}

export function useWeeklyVolume(weeks = 12) {
  return useQuery<WeekVolume[]>({
    queryKey: ["volume", weeks],
    queryFn: () => api(volumePath(weeks)),
  });
}

/** Calendar day on the phone; `toISOString()` would give the UTC day. */
export function localDay(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function mondayOf(date: Date): string {
  const d = new Date(date);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return localDay(d);
}

/**
 * The last `weeks` weeks, oldest first, ending with the current week, with the
 * weeks the API omits (no training) filled in as zero. `/stats/volume` only
 * lists weeks that have sets, so its last entry is not necessarily this week.
 * The clock is read here in the query function, never during render.
 */
export function useRecentWeeks(weeks = 8) {
  return useQuery<{ week_start: string; total_volume_kg: number }[]>({
    queryKey: ["volume", weeks, "dense"],
    queryFn: async () => {
      const data = await api<WeekVolume[]>(volumePath(weeks));
      const byWeek = new Map(data.map((w) => [w.week_start, w.total_volume_kg]));
      const now = new Date();
      return Array.from({ length: weeks }, (_, i) => {
        const day = new Date(now);
        day.setDate(day.getDate() - (weeks - 1 - i) * 7);
        const week_start = mondayOf(day);
        return { week_start, total_volume_kg: byWeek.get(week_start) ?? 0 };
      });
    },
  });
}

export function useExerciseTrend(exerciseId: number | undefined) {
  return useQuery<ExerciseTrendPoint[]>({
    queryKey: ["trend", exerciseId],
    queryFn: () => api(`/stats/exercise/${exerciseId}`),
    enabled: exerciseId !== undefined,
  });
}

export function useBodyweight() {
  return useQuery<BodyweightEntry[]>({
    queryKey: ["bodyweight"],
    queryFn: () => api("/bodyweight"),
  });
}

export function useLogBodyweight() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { date: string; weight_kg: number }) =>
      api<BodyweightEntry>("/bodyweight", { method: "POST", body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["bodyweight"] }),
  });
}

// --- devices ---

export function useDevices() {
  return useQuery<ApiKeyInfo[]>({ queryKey: ["devices"], queryFn: () => api("/devices") });
}

export function useCreateDevice() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (name: string) => api<ApiKeyInfo>("/devices", { method: "POST", body: { name } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["devices"] }),
  });
}

export function useRevokeDevice() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api(`/devices/${id}`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["devices"] }),
  });
}
