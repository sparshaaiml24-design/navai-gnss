import { useMemo } from "react";
import { useAuth } from "@clerk/react";

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;

async function errorMessage(res: Response) {
  try {
    const body = await res.json();
    if (typeof body.detail === "string") return body.detail;
    if (Array.isArray(body.detail)) return body.detail.map((d: any) => `${(d.loc || []).slice(-1)[0]}: ${d.msg}`).join("; ");
  } catch {}
  return `Request failed with status ${res.status}.`;
}

export function useApi() {
  const { getToken } = useAuth();
  return useMemo(() => {
    const req = async (path: string, init: RequestInit = {}) => {
      const token = await getToken();
      let res: Response;
      try {
        res = await fetch(API + path, { ...init, headers: { ...(init.headers || {}), Authorization: `Bearer ${token}` } });
      } catch {
        throw new Error("The NavAI Python backend is unreachable. Check that the service is running.");
      }
      if (!res.ok) throw new Error(await errorMessage(res));
      return res;
    };
    return {
      get: (p: string) => req(p).then((r) => r.json()),
      post: (p: string, body: unknown) =>
        req(p, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json()),
      put: (p: string, body: unknown) =>
        req(p, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json()),
      del: (p: string) => req(p, { method: "DELETE" }).then((r) => r.json()),
      upload: (p: string, form: FormData) => req(p, { method: "POST", body: form }).then((r) => r.json()),
      download: async (p: string, fallback: string) => {
        const res = await req(p);
        const blob = await res.blob();
        const match = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") || "");
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = match ? match[1] : fallback;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      },
    };
  }, [getToken]);
}

export const healthUrl = `${API}/health`;
