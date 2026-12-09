/**
 * TanStack Query bindings for the API catalog (./endpoints.ts).
 *
 * Server state lives exclusively in the query cache — components never copy
 * it into local state. Cache keys are produced only by the key factories
 * (`todoKeys`, `authKeys`) so invalidation stays consistent.
 */
import type { Page } from '@shared/api/pagination';
import type { FilePurpose } from '@shared/domain/file';
import type { Todo, TodoStatus } from '@shared/domain/todo';
import type {
  ProfilePictures,
  SetPictureInput,
  SignInResult,
  SignUpInput,
  User,
} from '@shared/domain/user';
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { useEffect } from 'react';

import { authApi, filesApi, sitemapApi, todosApi, type TodoListQueryInput } from './endpoints';
import { ApiRequestError } from './http';

const todoKeys = {
  all: ['todos'] as const,
  lists: () => [...todoKeys.all, 'list'] as const,
  list: (query: TodoListQueryInput) => [...todoKeys.lists(), query] as const,
};

export const authKeys = {
  me: ['auth', 'me'] as const,
  pictures: ['auth', 'me', 'pictures'] as const,
};

/**
 * The signed-in user: `User`, or `null` when signed out. The query errors
 * (404 `NOT_FOUND`) when the server runs without sign-in (`AUTH_DRIVER=none`).
 */
export function useMe() {
  return useQuery({ queryKey: authKeys.me, queryFn: () => authApi.me() });
}

/**
 * Who the visitor is, for deciding what the UI offers — mirrors the server's
 * `Caller` (src/server/auth/session.ts):
 *   - `member`  — signed in
 *   - `guest`   — sign-in exists but the visitor is not signed in
 *   - `anyone`  — the server runs without sign-in, so there is no split
 *   - `unknown` — `me` is still loading, or failed for another reason
 */
export function useCaller(): 'member' | 'guest' | 'anyone' | 'unknown' {
  const me = useMe();
  if (me.isSuccess) return me.data ? 'member' : 'guest';
  if (me.error instanceof ApiRequestError && me.error.code === 'NOT_FOUND') return 'anyone';
  return 'unknown';
}

/**
 * Puts who is signed in now into the cache after signing in or out. A `me`
 * fetch still in flight went out with the old cookie and would overwrite this
 * when it lands — /logged-out loads `me` and signs out at the same moment —
 * so it is cancelled first.
 */
export async function replaceMe(queryClient: QueryClient, user: User | null) {
  await queryClient.cancelQueries({ queryKey: authKeys.me });
  queryClient.setQueryData<User | null>(authKeys.me, user);
}

/**
 * Where a finished sign-in goes: back to the service that asked (a full page
 * load — it is another site), or nowhere when the visitor came on their own.
 */
function followSignIn(result: SignInResult) {
  if (result.redirectTo !== null) window.location.assign(result.redirectTo);
}

/** Registers and signs in; the new user becomes the cached `me` directly. */
export function useSignUp() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: SignUpInput) => authApi.signUp(input),
    onSuccess: async (result) => {
      await replaceMe(queryClient, result.user);
      followSignIn(result);
    },
  });
}

/** Signs in by a registered id; the user becomes the cached `me` directly. */
export function useLogin() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { userId: string; loginChallenge?: string }) => authApi.login(input),
    onSuccess: async (result) => {
      await replaceMe(queryClient, result.user);
      followSignIn(result);
    },
  });
}

/**
 * A service sent the visitor to sign in: goes straight back when they are
 * already signed in; otherwise the page shows the form for that service.
 */
export function useResumeLogin() {
  return useMutation({
    mutationFn: (loginChallenge: string) => authApi.resumeLogin(loginChallenge),
    onSuccess: (resumption) => {
      if (resumption.redirectTo !== null) window.location.replace(resumption.redirectTo);
    },
  });
}

/** Who a service's sign-out request is for (null challenge: no request). */
export function useLogoutRequest(logoutChallenge: string | null) {
  return useQuery({
    queryKey: ['auth', 'logout-request', logoutChallenge],
    queryFn: () => authApi.logoutRequest(logoutChallenge ?? ''),
    enabled: logoutChallenge !== null,
    staleTime: Infinity,
  });
}

/** The member's profile pictures: their own and each joined service's. */
export function useProfilePictures() {
  return useQuery({ queryKey: authKeys.pictures, queryFn: () => authApi.pictures() });
}

/** Changing a picture answers with all of them; `me` carries the member's own, so it refetches. */
function usePictureMutation<T>(mutationFn: (input: T) => Promise<ProfilePictures>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: async (pictures) => {
      queryClient.setQueryData(authKeys.pictures, pictures);
      await queryClient.invalidateQueries({ queryKey: authKeys.me, exact: true });
    },
  });
}

/** Sets the member's own picture, or one service's. */
export function useSetPicture() {
  return usePictureMutation((input: SetPictureInput) => authApi.setPicture(input));
}

/** Puts a service back on the member's own picture. */
export function useClearServicePicture() {
  return usePictureMutation((service: string) => authApi.clearServicePicture(service));
}

/**
 * Signs out; `me` becomes `null` without a refetch. With a service's logout
 * challenge, the browser then follows Hydra to sign every service out.
 */
export function useLogout() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (logoutChallenge?: string) => authApi.logout(logoutChallenge),
    onSuccess: async (result) => {
      await replaceMe(queryClient, null);
      if (result) window.location.assign(result.redirectTo);
    },
  });
}

/** Paginated list; keeps the previous page rendered while the next one loads. */
export function useTodoList(query: TodoListQueryInput) {
  return useQuery({
    queryKey: todoKeys.list(query),
    queryFn: () => todosApi.list(query),
    placeholderData: keepPreviousData,
  });
}

/** Creates a todo, then invalidates every cached list page. */
export function useCreateTodo() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (title: string) => todosApi.create({ title }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: todoKeys.lists() }),
  });
}

/**
 * Toggles open/done with an OPTIMISTIC UPDATE: every cached list page is
 * patched immediately, rolled back from the snapshot on error, and re-synced
 * with the server on settle.
 */
export function useToggleTodoStatus() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, status }: { id: string; status: TodoStatus }) =>
      todosApi.update(id, { status }),

    onMutate: async ({ id, status }) => {
      await queryClient.cancelQueries({ queryKey: todoKeys.lists() });
      const snapshot = queryClient.getQueriesData<Page<Todo>>({ queryKey: todoKeys.lists() });
      queryClient.setQueriesData<Page<Todo>>({ queryKey: todoKeys.lists() }, (page) =>
        page
          ? {
              ...page,
              items: page.items.map((todo) => (todo.id === id ? { ...todo, status } : todo)),
            }
          : page,
      );
      return { snapshot };
    },

    onError: (_error, _variables, context) => {
      for (const [key, data] of context?.snapshot ?? []) queryClient.setQueryData(key, data);
    },

    onSettled: () => queryClient.invalidateQueries({ queryKey: todoKeys.lists() }),
  });
}

/** Deletes a todo, then invalidates every cached list page. */
export function useDeleteTodo() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => todosApi.remove(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: todoKeys.lists() }),
  });
}

/**
 * Uploads a file, for `purpose` (the folder it goes into in the store;
 * `attachments` when left out). There is no list of files on the server to
 * invalidate: the caller keeps the returned `StoredFile` wherever the file
 * belongs (a post's body, an avatar field).
 */
export function useUploadFile(purpose?: FilePurpose) {
  return useMutation({ mutationFn: (file: File) => filesApi.upload(file, purpose) });
}

export function useDeleteFile() {
  return useMutation({ mutationFn: (id: string) => filesApi.remove(id) });
}

/**
 * Live updates: subscribes to the server's WebSocket (`/ws`) and invalidates
 * the todo lists whenever ANY instance mutates a todo — including changes
 * made by other users/tabs (fan-out crosses instances via the pub/sub bus).
 */
export function useTodoLiveUpdates(): void {
  const queryClient = useQueryClient();
  useEffect(() => {
    const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
    const socket = new WebSocket(`${protocol}://${window.location.host}/ws`);
    socket.onmessage = () => {
      void queryClient.invalidateQueries({ queryKey: todoKeys.lists() });
    };
    return () => socket.close();
  }, [queryClient]);
}

/**
 * Service directory for the footer. It is a deploy-time-ish document, so it
 * is fetched once and kept fresh for the session rather than re-validated on
 * every mount; failures stay silent (the footer degrades to no column).
 */
export function useSitemap() {
  return useQuery({
    queryKey: ['sitemap'] as const,
    queryFn: () => sitemapApi.get(),
    staleTime: 5 * 60_000,
  });
}
