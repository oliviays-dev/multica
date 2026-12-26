"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { defaultStorage } from "../platform/storage";

export interface KnowledgePageContext {
  type: "knowledge";
  id: string;
  label: string;
  description?: string;
}

export interface ActivePageContext extends KnowledgePageContext {
  ownerId: string;
  route: string;
}

interface PageContextState {
  byWorkspace: Record<string, ActivePageContext>;
  routesByDocument: Record<string, string>;
  setPageContext: (
    wsId: string,
    ownerId: string,
    context: KnowledgePageContext,
    route: string,
  ) => void;
  clearPageContext: (wsId: string, ownerId: string) => void;
}

function documentKey(wsId: string, documentId: string): string {
  return `${wsId}:${documentId}`;
}

const EMPTY_ACTIVE: ActivePageContext | null = null;

/**
 * Transient page context published by workspace-page plugins.
 *
 * The active entry powers the next chat message. The route registry outlives
 * the page so a semantic document link in chat history can still navigate
 * back to the plugin surface during the current app session.
 */
export const usePageContextStore = create<PageContextState>()(
  persist(
    (set) => ({
      byWorkspace: {},
      routesByDocument: {},
      setPageContext: (wsId, ownerId, context, route) => set((state) => {
        const active: ActivePageContext = { ...context, ownerId, route };
        const key = documentKey(wsId, context.id);
        if (
          state.byWorkspace[wsId]?.ownerId === ownerId
          && state.byWorkspace[wsId]?.id === active.id
          && state.byWorkspace[wsId]?.label === active.label
          && state.byWorkspace[wsId]?.description === active.description
          && state.byWorkspace[wsId]?.route === active.route
          && state.routesByDocument[key] === route
        ) return state;
        return {
          byWorkspace: { ...state.byWorkspace, [wsId]: active },
          routesByDocument: { ...state.routesByDocument, [key]: route },
        };
      }),
      clearPageContext: (wsId, ownerId) => set((state) => {
        if (state.byWorkspace[wsId]?.ownerId !== ownerId) return state;
        const { [wsId]: _, ...rest } = state.byWorkspace;
        return { byWorkspace: rest };
      }),
    }),
    {
      name: "multica_knowledge_document_routes",
      storage: createJSONStorage(() => defaultStorage),
      partialize: (state) => ({ routesByDocument: state.routesByDocument }),
      version: 1,
    },
  ),
);

export function selectPageContext(wsId: string | null) {
  return (state: PageContextState): ActivePageContext | null =>
    wsId ? (state.byWorkspace[wsId] ?? EMPTY_ACTIVE) : EMPTY_ACTIVE;
}

export function selectPageContextRoute(wsId: string | null, documentId: string) {
  return (state: PageContextState): string | null =>
    wsId ? (state.routesByDocument[documentKey(wsId, documentId)] ?? null) : null;
}
