import { create } from "zustand";
import type { WidgetDataScope } from "./data-api";

export interface WidgetConsentRequest {
  id: string;
  instanceId: string;
  widgetName: string;
  scopes: WidgetDataScope[];
}

interface WidgetConsentState {
  active: WidgetConsentRequest | null;
  queue: WidgetConsentRequest[];
  requestConsent: (request: Omit<WidgetConsentRequest, "id">) => Promise<boolean>;
  respond: (granted: boolean) => void;
}

const resolvers = new Map<string, (granted: boolean) => void>();
let sequence = 0;

export const useWidgetConsentStore = create<WidgetConsentState>((set, get) => ({
  active: null,
  queue: [],

  requestConsent: (request) => {
    const id = `widget-consent-${++sequence}`;
    return new Promise<boolean>((resolve) => {
      resolvers.set(id, resolve);
      const next = { ...request, id };
      set((state) =>
        state.active
          ? { queue: [...state.queue, next] }
          : { active: next, queue: state.queue }
      );
    });
  },

  respond: (granted) => {
    const { active, queue } = get();
    if (!active) return;
    resolvers.get(active.id)?.(granted);
    resolvers.delete(active.id);
    set({ active: queue[0] ?? null, queue: queue.slice(1) });
  },
}));
