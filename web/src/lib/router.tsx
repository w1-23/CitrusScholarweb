import { useCallback, useEffect, useState, type ReactNode } from "react";

export function usePath(): string {
  const [path, setPath] = useState(() => window.location.pathname);
  useEffect(() => {
    const onChange = () => setPath(window.location.pathname);
    window.addEventListener("popstate", onChange);
    return () => window.removeEventListener("popstate", onChange);
  }, []);
  return path;
}

export function navigate(to: string): void {
  if (window.location.pathname !== to) {
    window.history.pushState({}, "", to);
    window.dispatchEvent(new PopStateEvent("popstate"));
  }
  window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
}

export function Link({ to, children, className, onClick, style }: { to: string; children: ReactNode; className?: string; onClick?: () => void; style?: React.CSSProperties }) {
  const handle = useCallback(
    (event: React.MouseEvent<HTMLAnchorElement>) => {
      event.preventDefault();
      onClick?.();
      navigate(to);
    },
    [to, onClick],
  );
  return (
    <a href={to} className={className} style={style} onClick={handle}>
      {children}
    </a>
  );
}
