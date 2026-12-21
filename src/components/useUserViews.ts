import { useMemo } from "react";
import { buildUserViews, type UserView } from "../features/resources/users";
import { useUsersStore } from "../store/usersStore";

/** Everyone a token can be linked to: players online, players seen before, and virtual players. */
export function useUserViews(): UserView[] {
  const users = useUsersStore((s) => s.users);
  const live = useUsersStore((s) => s.live);
  return useMemo(() => buildUserViews(users, live), [users, live]);
}

/** A user's name for display; the viewer's own id reads as "you" when the list does not have it. */
export function userNameOf(views: readonly UserView[], id: string, myId: string | null, you: string, unknown: string): string {
  const view = views.find((v) => v.id === id);
  if (view) return view.name;
  return id === myId ? you : unknown;
}
