import { Ionicons } from "@expo/vector-icons";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { RoutineExerciseInput, useDeleteRoutine, useRoutines, useSaveRoutine } from "@/api/hooks";
import type { Exercise } from "@/api/types";
import { ExercisePicker } from "@/components/exercise-picker";
import { Button, Card, Input, SectionTitle } from "@/components/ui";
import { colors, spacing } from "@/theme/colors";
import { useLayout } from "@/theme/layout";

interface EditableExercise extends RoutineExerciseInput {
  exercise: Exercise;
}

export default function RoutineEditor() {
  const insets = useSafeAreaInsets(); // the phone's navigation bar covers the bottom edge
  const { id } = useLocalSearchParams<{ id: string }>();
  const isNew = id === "new";
  const router = useRouter();
  const { data: routines } = useRoutines();
  const saveRoutine = useSaveRoutine();
  const deleteRoutine = useDeleteRoutine();
  const { compact } = useLayout();

  const [name, setName] = useState("");
  const [items, setItems] = useState<EditableExercise[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [loadedId, setLoadedId] = useState<number | null>(null);

  // Seed the editor from the fetched routine as soon as it arrives. Done during
  // render (React's "adjust state when data changes" pattern) rather than in an
  // effect: an effect would commit the empty form first and cascade a second
  // render on top of it. The loadedId guard keeps it to once per routine, so
  // later edits are never clobbered by a background refetch.
  const routine = isNew ? undefined : routines?.find((r) => r.id === Number(id));
  if (routine && loadedId !== routine.id) {
    setLoadedId(routine.id);
    setName(routine.name);
    setItems(
      routine.exercises.map((re) => ({
        exercise: re.exercise,
        exercise_id: re.exercise.id,
        order: re.order,
        superset_group: re.superset_group,
        target_sets: re.target_sets,
        target_reps_min: re.target_reps_min,
        target_reps_max: re.target_reps_max,
      })),
    );
  }

  const updateItem = (index: number, patch: Partial<RoutineExerciseInput>) => {
    setItems((prev) => prev.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  };

  const move = (index: number, delta: number) => {
    setItems((prev) => {
      const next = [...prev];
      const target = index + delta;
      if (target < 0 || target >= next.length) return prev;
      [next[index], next[target]] = [next[target], next[index]];
      return next.map((item, i) => ({ ...item, order: i }));
    });
  };

  const save = () => {
    saveRoutine.mutate(
      {
        id: isNew ? undefined : Number(id),
        name: name.trim(),
        exercises: items.map(({ exercise, ...rest }, i) => ({ ...rest, order: i })),
      },
      { onSuccess: () => router.back() },
    );
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{ padding: spacing.md, paddingBottom: spacing.xl + insets.bottom }}
      // the name and target boxes live here, so without "handled" the first tap
      // on Save (or on a reorder chevron) after typing is eaten by the keyboard
      keyboardShouldPersistTaps="handled"
    >
      <Stack.Screen options={{ title: isNew ? "New routine" : "Edit routine" }} />
      <Input placeholder="Routine name (e.g. Push Day A)" value={name} onChangeText={setName} />

      <SectionTitle>Exercises</SectionTitle>
      {items.map((item, index) => (
        <Card key={`${item.exercise_id}-${index}`}>
          <View style={styles.headerRow}>
            <Text style={styles.name}>{item.exercise.name}</Text>
            <View style={styles.iconRow}>
              <Pressable
                onPress={() => move(index, -1)}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel={`Move ${item.exercise.name} up`}
              >
                <Ionicons name="chevron-up" size={18} color={colors.textMuted} />
              </Pressable>
              <Pressable
                onPress={() => move(index, 1)}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel={`Move ${item.exercise.name} down`}
              >
                <Ionicons name="chevron-down" size={18} color={colors.textMuted} />
              </Pressable>
              <Pressable
                onPress={() => setItems((prev) => prev.filter((_, i) => i !== index))}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel={`Remove ${item.exercise.name} from routine`}
              >
                <Ionicons name="trash-outline" size={18} color={colors.textFaint} />
              </Pressable>
            </View>
          </View>
          {/* four across is ~68dp a field on a 360dp phone, which cannot hold
              "Superset #" or a two-digit value; on compact screens they go 2×2 */}
          <View style={styles.targetRow}>
            <Field
              label="Sets"
              compact={compact}
              value={item.target_sets}
              onChange={(v) => updateItem(index, { target_sets: v })}
            />
            <Field
              label="Reps min"
              compact={compact}
              value={item.target_reps_min}
              onChange={(v) => updateItem(index, { target_reps_min: v })}
            />
            <Field
              label="Reps max"
              compact={compact}
              value={item.target_reps_max}
              onChange={(v) => updateItem(index, { target_reps_max: v })}
            />
            <Field
              label="Superset #"
              compact={compact}
              value={item.superset_group ?? 0}
              onChange={(v) => updateItem(index, { superset_group: v || null })}
            />
          </View>
        </Card>
      ))}

      <Button title="+ Add exercise" variant="secondary" onPress={() => setPickerOpen(true)} />
      <View style={{ height: spacing.md }} />
      <Button
        title="Save routine"
        onPress={save}
        disabled={!name.trim() || items.length === 0}
        loading={saveRoutine.isPending}
      />
      {!isNew ? (
        <>
          <View style={{ height: spacing.sm }} />
          <Button
            title="Delete routine"
            variant="danger"
            onPress={() =>
              deleteRoutine.mutate(Number(id), { onSuccess: () => router.back() })
            }
          />
        </>
      ) : null}

      <ExercisePicker
        visible={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onPick={(exercise) => {
          setPickerOpen(false);
          setItems((prev) => [
            ...prev,
            {
              exercise,
              exercise_id: exercise.id,
              order: prev.length,
              superset_group: null,
              target_sets: 3,
              target_reps_min: 8,
              target_reps_max: 12,
            },
          ]);
        }}
      />
    </ScrollView>
  );
}

function Field({
  label,
  value,
  compact,
  onChange,
}: {
  label: string;
  value: number;
  compact: boolean;
  onChange: (value: number) => void;
}) {
  return (
    // 45% basis means exactly two fit per row once the parent wraps; on a wider
    // phone flexBasis 0 restores the original four-across row.
    <View style={{ flexGrow: 1, flexBasis: compact ? "45%" : 0 }}>
      <Text style={styles.fieldLabel} numberOfLines={1}>
        {label}
      </Text>
      <Input
        keyboardType="number-pad"
        value={value ? String(value) : ""}
        onChangeText={(t) => onChange(parseInt(t, 10) || 0)}
        style={{ textAlign: "center", paddingVertical: 6, paddingHorizontal: spacing.sm }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  headerRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  iconRow: { flexDirection: "row", gap: spacing.md },
  name: { color: colors.text, fontSize: 15, fontWeight: "700", flex: 1 },
  targetRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
    rowGap: spacing.sm,
    marginTop: spacing.sm,
  },
  fieldLabel: { color: colors.textFaint, fontSize: 10, marginBottom: 2, textAlign: "center" },
});
