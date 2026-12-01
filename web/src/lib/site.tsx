import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

import { api } from "./api";
import type { DownloadRow, SiteConfig } from "./types";

interface SiteValue {
  config: SiteConfig | null;
  downloads: DownloadRow[];
  loading: boolean;
}

const SiteContext = createContext<SiteValue>({ config: null, downloads: [], loading: true });

export function SiteProvider({ children }: { children: ReactNode }) {
  const [config, setConfig] = useState<SiteConfig | null>(null);
  const [downloads, setDownloads] = useState<DownloadRow[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const [nextConfig, nextDownloads] = await Promise.all([api.siteConfig(), api.downloads()]);
        if (cancelled) return;
        setConfig(nextConfig);
        setDownloads(nextDownloads.downloads || []);
      } catch {
        /* the site still works with built-in defaults */
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const value = useMemo(() => ({ config, downloads, loading }), [config, downloads, loading]);
  return <SiteContext.Provider value={value}>{children}</SiteContext.Provider>;
}

export function useSite(): SiteValue {
  return useContext(SiteContext);
}
