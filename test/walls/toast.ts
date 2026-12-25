// The messages a virtual tab shows (world.ts), in place of components/ui/toast.tsx.
import { cur, type Toast } from "./world.ts";

export const toastManager = {
  add(t: Toast) {
    cur().toasts.push(t);
    cur().b.told.push(t);
    return t;
  },
  close(t: Toast) {
    cur().toasts = cur().toasts.filter((x) => x !== t);
  },
};
