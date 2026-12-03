# React — Hooks, Effects, Transitions & Rendering Discipline

> Read this reference only when auditing `useEffect` race conditions, React 19 form Actions/Transitions (`useActionState`, `useOptimistic`, `useTransition`), or profiling re-render bottlenecks.

## 1. Replacing Unnecessary `useEffect` Patterns (`react.dev`)
| Anti-Pattern (`useEffect`) | Idiomatic React Replacement |
|----------------------------|-----------------------------|
| Computing derived value (`setFiltered(items.filter(...))`) | Compute directly during render (`const filtered = items.filter(...)`); wrap in `useMemo` only if profiled as slow |
| Resetting child state when `userId` prop changes | Pass `<ProfileEditor key={userId} userId={userId} />` so React remounts clean state automatically |
| Triggering POST / submit side effect in `useEffect` on state toggle | Execute the mutation directly inside the `onSubmit` / `onClick` event handler or React 19 Form Action |
| Notifying parent inside Effect after local state changes | Lift state to parent or invoke `onChange(nextValue)` inside the same event handler that calls `setState` |

## 2. Race-Safe Async `useEffect` Cleanup Pattern
When fetching inside an Effect (e.g., standalone React SPA without a query library):
```tsx
useEffect(() => {
  const controller = new AbortController();
  let ignore = false;
  setStatus({ kind: "loading" });

  fetchUser(userId, { signal: controller.signal })
    .then((data) => { if (!ignore) setStatus({ kind: "ready", data }); })
    .catch((err) => {
      if (!ignore && !controller.signal.aborted) setStatus({ kind: "error", err });
    });

  return () => {
    ignore = true;
    controller.abort();
  };
}, [userId]);
```

## 3. React 18/19 Concurrency & Form Actions
- **`useTransition`**: Mark non-urgent UI updates (filtering large lists, switching tabs) with `startTransition` so typing remains responsive and `isPending` gives built-in loading feedback.
- **`useActionState` (React 19)**: Manage async form submissions cleanly (`[state, submitAction, isPending] = useActionState(actionFn, initialState)`) instead of manual `isSubmitting`/`error` state juggling.
- **`useOptimistic` (React 19)**: Show immediate optimistic UI state during an async action with automatic rollback to canonical server state when the transition settles.
- **Performance Rule**: Measure with React DevTools Profiler before adding `useMemo`/`useCallback`/`React.memo`; remember that breaking memoization via inline object/handler props makes `React.memo` dead weight unless profiled and paired intentionally.
