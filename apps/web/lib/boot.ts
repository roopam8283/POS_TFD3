import { clearSessionToken } from "./session";
import { errorMessage, isUnauthorizedError } from "./errors";

export function handleBootFailure(
  error: unknown,
  router: { replace: (path: string) => void },
  setError: (message: string) => void,
): void {
  if (isUnauthorizedError(error)) {
    clearSessionToken();
    router.replace("/");
    return;
  }
  setError(errorMessage(error, "Cannot reach the local POS server."));
}
