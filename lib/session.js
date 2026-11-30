import "server-only";
import { verify } from "@/lib/auth";

// Username of the logged-in user, or null if the cookie is missing/invalid/unknown.
export function getUsername(request) {
  try {
    const token = request.cookies.get("telefinance_token")?.value;
    if (!token) return null;
    const payload = verify(token);
    const credentials = JSON.parse(process.env.CREDENTIALS || "{}");
    return payload?.username && Object.hasOwn(credentials, payload.username) ? payload.username : null;
  } catch {
    return null;
  }
}
