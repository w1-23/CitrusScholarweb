import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

import { api } from "./api";
import { useAuth } from "./auth";
import type { Conversation } from "./types";

interface ConversationsValue {
  conversations: Conversation[];
  activeId: string | null;
  setActiveId: (id: string | null) => void;
  reload: () => Promise<void>;
  removeAll: () => Promise<number>;
  newChat: () => void;
  resetToken: number;
}

const ConversationsContext = createContext<ConversationsValue | null>(null);

export function ConversationsProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [resetToken, setResetToken] = useState(0);

  const reload = useCallback(async () => {
    if (!user) {
      setConversations([]);
      return;
    }
    try {
      const out = await api.conversations();
      setConversations(out.conversations);
    } catch {
      /* keep the previous list */
    }
  }, [user]);

  useEffect(() => {
    void reload();
    if (!user) setActiveId(null);
  }, [user, reload]);

  const removeAll = useCallback(async () => {
    const out = await api.deleteAll();
    setConversations([]);
    setActiveId(null);
    return out.deleted;
  }, []);

  const newChat = useCallback(() => {
    setActiveId(null);
    setResetToken((value) => value + 1);
  }, []);

  const value = useMemo(
    () => ({ conversations, activeId, setActiveId, reload, removeAll, newChat, resetToken }),
    [conversations, activeId, reload, removeAll, newChat, resetToken],
  );

  return <ConversationsContext.Provider value={value}>{children}</ConversationsContext.Provider>;
}

export function useConversations(): ConversationsValue {
  const value = useContext(ConversationsContext);
  if (!value) throw new Error("useConversations 必须在 ConversationsProvider 内使用");
  return value;
}
