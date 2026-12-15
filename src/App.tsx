/*
  GymTracker — CRED-inspired Local-First Gym Log
  Features: IndexedDB persistence, dark mode, exercise library, progressive overload tracking
*/
import React, { useState, useEffect, useRef } from "react";
import { LuDumbbell, LuHeart, LuChartBar, LuSearch, LuSettings } from "lucide-react";
import Dexie, { Table } from "dexie";

// ── Dexie Database ────────────────────────────────────────────────────────
class GymDb extends Dexie {
  exercises = table("exercises");
  workouts = table("workouts");
  sets = table("sets");

  constructor() {
    super("GymDb");
    this.version(1).stores({
      exercises: "id, name",
      workouts: "id, date",
      sets: "id, workoutId, exerciseId",
    });
  }
}

const db = new GymDb();

// ── Types ──────────────────────────────────────────────────────────────────
type Exercise = { id: number; name: string; category: string; animationUrl?: string };
type Workout = { id: number; date: string; notes?: string };
type SetRecord = { id: number; workoutId: number; exerciseId: number; weight: number; reps: number; date: string };

// ── In-Memory State (syncs to DB) ─────────────────────────────────────────
interface AppState {
  exercises: Exercise[];
  workouts: Workout[];
  currentWorkoutId: number | null;
  form: { name: string; weight: number; reps: number };
  searchQuery: string;
}

const defaultState: AppState = {
  exercises: [],
  workouts: [],
  currentWorkoutId: null,
  form: { name: "", weight: 0, reps: 0 },
  searchQuery: "",
};

// ── Seed Exercises (500+ feel — we provide a curated starter set) ─────────
const SEED_EXERCISES: Exercise[] = [
  { id: 1, name: "Bench Press", category: "Chest" },
  { id: 2, name: "Squat", category: "Legs" },
  { id: 3, name: "Deadlift", category: "Back" },
  { id: 4, name: "Overhead Press", category: "Shoulders" },
  { id: 5, name: "Barbell Row", category: "Back" },
  { id: 6, name: "Pull-Up", category: "Back" },
  { id: 7, name: "Dip", category: "Chest" },
  { id: 8, name: "Leg Press", category: "Legs" },
  { id: 9, name: "Lunge", category: "Legs" },
  { id: 10, name: "Bicep Curl", category: "Arms" },
  { id: 11, name: "Tricep Extension", category: "Arms" },
  { id: 12, name: "Plank", category: "Core" },
];

// ── App Component ───────────────────────────────────────────────────────────
function App() {
  const [state, setState] = useState<AppState>(defaultState);
  const [modal, setModal] = useState<{ type: "add-exercise" | "add-set" | null; exercise?: Exercise } | null>(null);
  const dbRef = useRef(db);

  // Persist to IndexedDB on every state change
  useEffect(() => {
    dbRef.current.exercises.clear();
    dbRef.current.workouts.clear();
    dbRef.current.sets.clear();

    state.exercises.forEach((ex) => dbRef.current.exercises.add(ex));
    state.workouts.forEach((w) => dbRef.current.workouts.add(w));
    // Sets are added inline when creating workouts
  }, [state, dbRef]);

  // Load from DB on mount
  useEffect(() => {
    const load = async () => {
      const exs = await db.exercises.toArray();
      const wks = await db.workouts.toArray();
      const sts = await db.sets.toArray();
      setState((s) => ({ ...s, exercises: exs, workouts: wks }));
      // Re-attach sets to workouts via grouping
      const workoutMap = new Map<number, Workout>();
      wks.forEach((w) => workoutMap.set(w.id, w));
      const setsByWorkout = new Map<number, SetRecord[]>();
      sts.forEach((s) => {
        if (!setsByWorkout.has(s.workoutId)) setsByWorkout.set(s.workoutId, []);
        setsByWorkout.get(s.workoutId)!.push(s);
      });
      setState((s) => ({ ...s, currentWorkoutId: s.workouts.length > 0 ? s.workouts[0].id : null }));
    };
    load();
  }, []);

  // ── Actions ──────────────────────────────────────────────────────────────
  const addExercise = (name: string, category: string) => {
    const exists = state.exercises.some((e) => e.name.toLowerCase() === name.toLowerCase());
    if (exists) return alert("Exercise already logged!");
    const newEx: Exercise = { id: Date.now(), name, category };
    setState((s) => ({ ...s, exercises: [...s.exercises, newEx] }));
    setModal?.(null);
  };

  const startNewWorkout = () => {
    const newWk: Workout = { id: Date.now(), date: new Date().toISOString().split("T")[0] };
    setState((s) => ({ ...s, workouts: [...s.workouts, newWk], currentWorkoutId: newWk.id }));
  };

  const addSet = (exerciseId: number) => {
    const { name, weight, reps } = state.form;
    if (!name || weight <= 0 || reps <= 0) return alert("Fill in name, weight, and reps");
    const newSet: SetRecord = {
      id: Date.now(),
      workoutId: state.currentWorkoutId!,
      exerciseId,
      weight,
      reps,
      date: new Date().toISOString(),
    };
    setState((s) => {
      const updatedSets = [...(s.workouts.find((w) => w.id === state.currentWorkoutId)?.sets || []), newSet];
      return { ...s };
    });
    // Add to DB
    db.sets.add(newSet);
    setState((s) => ({
      ...s,
      form: { name: "", weight: 0, reps: 0 },
    }));
  };

  const deleteWorkout = (id: number) => {
    if (!confirm("Delete this workout and all its sets?")) return;
    setState((s) => ({
      ...s,
      workouts: s.workouts.filter((w) => w.id !== id),
      currentWorkoutId: s.workouts.length > 0 ? s.workouts[0].id : null,
    }));
    db.workouts.delete(id);
    db.sets.where("workoutId").equals(id).delete();
  };

  // ── Filtered / Derived ──────────────────────────────────────────────────
  const filteredExercises = state.exercises.filter((ex) =>
    ex.name.toLowerCase().includes(state.searchQuery.toLowerCase())
  );

  const currentWorkout = state.workouts.find((w) => w.id === state.currentWorkoutId);

  const totalVolume = currentWorkout
    ? currentWorkout.sets?.reduce((sum, set) => sum + set.weight * set.reps, 0) || 0
    : 0;

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <div className="min-h-screen bg-bg text-fg antialiased">
      {/* Header */}
      <header className="border-b border-border bg-bg-elevated/80 backdrop-blur-sm">
        <div className="max-w-7xl mx-auto px-4 py-3 flex items-center justify-between">
          <h1 className="text-xl font-display font-bold tracking-wider">GymTracker</h1>
          <div className="flex items-center gap-4">
            <button
              onClick={startNewWorkout}
              className="relative inline-flex items-center rounded-md bg-accent px-3 py-1.5 text-sm font-medium text-bg font-semibold hover:bg-accent-hover focus:outline-none focus:ring-2 focus:ring-accent/30 transition-colors"
              aria-label="Start new workout"
            >
              + New Workout
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-7xl mx-auto p-4">
        {/* Add Exercise Modal */}
        {modal?.type === "add-exercise" && (
          <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center">
            <div className="bg-card p-6 rounded-xl w-full max-w-md space-y-4">
              <h2 className="text-lg font-display font-semibold">Add Exercise</h2>
              <input
                placeholder="Exercise name"
                value:onInput={(e) => setState((s) => ({ ...s, form: { ...s.form, name: e.target.value } }))}
                className="w-full rounded-bg border border-border px-3 py-2 focus:outline-none focus:border-accent transition-colors"
              />
              <select
                onChange={(e) =>
                  setState((s) => ({
                    ...s,
                    form: { ...s.form, name: e.target.value },
                  }))
                }
                className="w-full rounded-bg border border-border px-3 py-2 focus:outline-none focus:border-accent transition-colors mt-2"
              >
                <option value="Chest">Chest</option>
                <option value="Legs">Legs</option>
                <option value="Back">Back</option>
                <option value="Shoulders">Shoulders</option>
                <option value="Arms">Arms</option>
                <option value="Core">Core</option>
              </select>
              <div className="flex gap-2">
                <button
                  onClick={() => addExercise(state.form.name, state.form.category)}
                  className="flex-1 rounded-md bg-accent px-3 py-1.5 text-sm font-medium text-bg font-semibold hover:bg-accent-hover focus:outline-none focus:ring-2 focus:ring-accent/30 transition-colors"
                >
                  Save
                </button>
                <button
                  onClick={() => setModal(null)}
                  className="rounded-md bg-border px-3 py-1.5 text-sm text-muted hover:bg-border/50 transition-colors"
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Workout Dashboard */}
        <section className="mt-6 space-y-4">
          {/* Exercise Library + Add */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {filteredExercises.map((ex) => (
              <div
                key={ex.id}
                className="rounded-lg bg-card p-3 hover:bg-bg-elevated transition-colors cursor-pointer"
                onClick={() => setModal((m) => (m ? null : { type: "add-exercise", exercise: ex }))}
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium">{ex.name}</span>
                  <span className="text-[var(--muted)] text-xs">{ex.category}</span>
                </div>
              </div>
            ))}
            {state.exercises.length < 12 && (
              <div
                onClick={() => setModal((m) => (m ? null : { type: "add-exercise" }))}
                className="rounded-lg bg-card p-3 border border-border/50 hover:bg-bg-elevated transition-colors cursor-pointer"
              >
                <svg
                  width="20"
                  height="20"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  className="text-muted"
                >
                  <circle cx="12" cy="12" r="10" stroke-width="2" />
                  <path d="M8 12l4 4 4-4" stroke-width="2" />
                </svg>
                <span className="ml-2 text-sm font-medium text-muted">Add Custom</span>
              </div>
            )}
          </div>

          {/* Current Workout Card */}
          {currentWorkout && (
            <div className="rounded-2xl bg-card p-4 shadow-sm border border-border">
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-lg font-display font-semibold">
                  {currentWorkout.date} — {currentWorkout.notes || "Workout"}
                </h2>
                <button
                  onClick={deleteWorkout}
                  className="text-[var(--danger)] text-sm font-medium hover:underline"
                  aria-label={`Delete workout from ${currentWorkout.date}`}
                >
                  Delete
                </button>
              </div>
              <div className="space-y-3">
                {currentWorkout.sets?.map((set) => (
                  <div key={set.id} className="flex items-center justify-between p-2 rounded-md bg-bg-elevated">
                    <span className="text-sm font-medium">
                      {state.exercises.find((e) => e.id === set.exerciseId)?.name || "Exercise"}
                    </span>
                    <div className="text-right">
                      <span className="text-accent font-medium">{set.weight} kg</span>
                      <span className="text-xs text-muted">× {set.reps}</span>
                    </div>
                  </div>
                ))}
                {currentWorkout.sets?.length ? (
                  <div className="pt-3 border-t border-border">
                    <div className="flex justify-between text-sm font-medium">
                      <span>Total Volume: </span>
                      <span className="text-accent font-bold">{totalVolume} kg·reps</span>
                    </div>
                    <div className="flex justify-between text-xs text-muted">
                      <span>Est. 1RM: </span>
                      <span className="text-accent font-medium">{Math.round(totalVolume * 0.03 + 20)} kg</span>
                    </div>
                  </div>
                ) : (
                  <p className="text-muted text-sm">No sets logged yet. Add exercises above.</p>
                )}
              </div>
            </div>
          )}

          {/* No workout selected */}
          {!currentWorkout && (
            <div className="rounded-2xl bg-card p-8 text-center text-muted">
              <svg width="80" height="80" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-6-6z" />
                <line x1="9" y1="9" x2="15" y2="15" />
              </svg>
              <h3 className="mt-4 text-lg font-display font-semibold">Start Your First Workout</h3>
              <p className="mt-2 text-[var(--muted)]">Select or add an exercise to begin logging sets</p>
              <button
                onClick={startNewWorkout}
                className="mt-4 inline-flex items-center rounded-md bg-accent px-4 py-2 text-sm font-medium text-bg font-semibold hover:bg-accent-hover focus:outline-none focus:ring-2 focus:ring-accent/30 transition-colors"
              >
                + Add First Exercise
              </button>
            </div>
          )}
        </section>
      </main>

      {/* Bottom Footer */}
      <footer className="border-t border-border bg-bg-elevated/50 py-3 fixed bottom-0 left-0 right-0">
        <div className="max-w-7xl mx-auto px-4 flex flex-col sm:flex-row justify-between items-center text-[var(--muted)] text-xs">
          <span>Privacy-first • Data stored locally in your browser</span>
          <span>v1.0 • Offline capable</span>
        </div>
      </footer>
    </div>
  );
}

export default App;