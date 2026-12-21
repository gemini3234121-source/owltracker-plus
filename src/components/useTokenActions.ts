import { useCallback, useState } from "react";
import { dispatchOp, dispatchUserOp } from "../features/resources/actions";
import type { TokenOp } from "../features/resources/logic";
import type { UserOp } from "../features/resources/users";
import { t } from "../strings";

/**
 * Sends operations for one token (and user operations) and keeps the last error message.
 * Each resolves true when nothing was refused.
 */
export function useTokenActions(tokenId: string) {
  const [error, setError] = useState<string | null>(null);

  const send = useCallback(
    async (op: TokenOp): Promise<boolean> => {
      setError(null);
      try {
        const failure = await dispatchOp(tokenId, op);
        if (failure) {
          setError(t.failure[failure]);
          return false;
        }
        return true;
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
        return false;
      }
    },
    [tokenId],
  );

  const sendUser = useCallback(async (op: UserOp): Promise<boolean> => {
    setError(null);
    try {
      const failure = await dispatchUserOp(op);
      if (failure) {
        setError(t.userFailure[failure]);
        return false;
      }
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return false;
    }
  }, []);

  return { send, sendUser, error };
}
