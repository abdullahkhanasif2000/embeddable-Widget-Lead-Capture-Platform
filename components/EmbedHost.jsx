import { useEffect, useRef } from "react";

// Acts like a customer's page: injects the one-line snippet.
export default function EmbedHost({ widgetId }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    const s = document.createElement("script");
    s.src = `${window.location.origin}/api/public-routes/widget/v1.js?id=${encodeURIComponent(widgetId)}`;
    el.appendChild(s);
    return () => {
      el.innerHTML = "";
      document.querySelectorAll("[data-lead-widget]").forEach((n) => n.remove());
    };
  }, [widgetId]);
  return <div ref={ref} />;
}