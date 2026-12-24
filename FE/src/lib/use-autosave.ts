import { type QueryClient, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

export type SaveState = "saved" | "dirty" | "saving" | "error";

const warnBeforeUnload = (e: BeforeUnloadEvent) => {
  e.preventDefault();
  e.returnValue = ""; // 예전 Chromium·웹뷰는 이 값이 있어야 확인 창을 띄운다.
};

/**
 * 화면을 떠났다 돌아와도 이어지는 저장 상태. QueryClient(앱 세션)와 문서마다 하나다.
 * queue: 모든 PUT을 한 줄로 보내 늦게 보낸 저장이 먼저 도착하지 않게 한다.
 * left: 떠날 때 저장하지 못한 초안. 돌아오면 이것으로 시작해 다시 저장한다.
 * warn: left가 있는 동안의 탭 닫기 경고. 문서마다 따로 지우도록 별도 함수로 둔다.
 */
interface Session {
  queue: Promise<unknown>;
  left: unknown;
  warn: (e: BeforeUnloadEvent) => void;
}
const sessions = new WeakMap<QueryClient, Map<string, Session>>();
function saveSession(qc: QueryClient, key: string) {
  let byKey = sessions.get(qc);
  if (!byKey) sessions.set(qc, (byKey = new Map()));
  let session = byKey.get(key);
  if (!session) {
    session = { queue: Promise.resolve(), left: null, warn: (e) => warnBeforeUnload(e) };
    byKey.set(key, session);
  }
  return session;
}
function queueSave<T>(session: Session, save: (input: T) => Promise<unknown>, input: T) {
  const request = session.queue.then(() => save(input));
  session.queue = request.catch(() => undefined);
  return request;
}

/**
 * 문서 하나를 초안으로 고치고 0.6초 뒤 통째로 저장한다. 저장이 끝나면 쿼리 캐시 [key]를 바꾼다.
 * loaded는 서버에서 받은 값이다. 저장할 초안이 없으면 다시 받은 값(다른 기기에서 고친 내용)으로 초안을 바꾼다. save는 렌더마다 바뀌지 않는 함수여야 한다.
 */
export function useAutosave<T extends object>(
  key: string,
  loaded: T | undefined,
  save: (input: T) => Promise<unknown>,
) {
  const qc = useQueryClient();
  const [draft, setDraft] = useState<T | null>(null);
  const [state, setState] = useState<SaveState>("saved");
  const [error, setError] = useState<string | null>(null);
  const version = useRef(0);
  // 아직 서버에 저장하지 못한 최신 초안. 페이지를 떠날 때 마저 저장한다.
  const unsaved = useRef<T | null>(null);

  useEffect(() => {
    if (unsaved.current) return;
    const session = saveSession(qc, key);
    const left = session.left as T | null;
    if (left) {
      // 떠날 때 보낸 저장이 끝나지 않았거나 실패했으면 그 초안으로 시작해 다시 저장한다.
      session.left = null;
      window.removeEventListener("beforeunload", session.warn);
      version.current += 1;
      unsaved.current = left;
      setDraft(left);
      setState("dirty");
    } else if (loaded) setDraft(loaded);
  }, [loaded, qc, key]);

  const change = (next: T) => {
    version.current += 1;
    unsaved.current = next;
    setDraft(next);
    setError(null);
    // 저장 중이면 끝난 뒤 다시 저장해 요청 순서가 뒤바뀌지 않게 한다.
    setState((s) => (s === "saving" ? s : "dirty"));
  };

  useEffect(() => {
    if (state !== "dirty" || !draft) return;
    const timer = setTimeout(async () => {
      const saving = version.current;
      setState("saving");
      try {
        await queueSave(saveSession(qc, key), save, draft);
        // 저장 전에 시작한 조회가 늦게 끝나 옛 값으로 되돌리지 않게 한다. [key, …]인 다른 조회는 그대로 둔다.
        await qc.cancelQueries({ queryKey: [key], exact: true });
        // 그사이 고친 초안이 있으면 캐시를 옛 초안으로 덮지 않는다.
        if (saving === version.current) {
          unsaved.current = null;
          qc.setQueryData([key], draft);
        }
        setState(saving === version.current ? "saved" : "dirty");
      } catch (e) {
        setError(e instanceof Error ? e.message : "저장하지 못했습니다.");
        setState("error");
      }
    }, 600);
    return () => clearTimeout(timer);
  }, [state, draft, qc, key, save]);

  // 다른 메뉴로 이동하면 기다리던 자동 저장을 앞선 저장 뒤에 바로 보낸다. 캐시는 저장이 끝난 뒤에만
  // 바꾸고, 끝나기 전에 돌아오거나 실패하면 session.left로 다시 저장한다.
  useEffect(
    () => () => {
      const pending = unsaved.current;
      if (!pending) return;
      const session = saveSession(qc, key);
      session.left = pending;
      window.addEventListener("beforeunload", session.warn);
      queueSave(session, save, pending)
        .then(async () => {
          await qc.cancelQueries({ queryKey: [key], exact: true });
          qc.setQueryData([key], pending);
          if (session.left !== pending) return;
          session.left = null;
          window.removeEventListener("beforeunload", session.warn);
        })
        .catch(() => undefined);
    },
    [qc, key, save],
  );
  // 저장되지 않은 채로 탭을 닫거나 새로고침하면 브라우저 확인 창을 띄운다.
  useEffect(() => {
    if (state === "saved") return;
    // 떠날 때 등록한 경고와 따로 지우도록 별도 함수로 등록한다.
    const warn = (e: BeforeUnloadEvent) => warnBeforeUnload(e);
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [state]);

  return { draft, change, state, error, retry: () => setState("dirty") };
}
