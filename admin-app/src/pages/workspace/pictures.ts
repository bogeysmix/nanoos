import { api } from '@nanoos/shared';

// The picture of one version of a dashboard never changes, so it is read once.
const read = new Map<string, Promise<string | null>>();

export function readPicture(workspaceId: string, turnId: string) {
  if (!read.has(turnId)) {
    read.set(turnId, api.get<{ picture: string | null }>(`/admin/workspaces/${workspaceId}/pictures/${turnId}`)
      .then((got) => {
        if (!got.picture) read.delete(turnId); // there may be one the next time
        return got.picture;
      }, () => {
        read.delete(turnId);
        return null;
      }));
  }
  return read.get(turnId)!;
}

/** Nobody waits for this one, and without it the card shows waves. */
export function keepPicture(workspaceId: string, turnId: string, picture: string) {
  read.set(turnId, Promise.resolve(picture));
  api.post(`/admin/workspaces/${workspaceId}/pictures`, { turnId, picture }).catch(() => read.delete(turnId));
}
