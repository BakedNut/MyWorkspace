import type { SaveState } from "@/lib/use-autosave";

/** useAutosave의 저장 상태와 실패 안내. */
export function SaveStatus({
  state,
  error,
  onRetry,
}: {
  state: SaveState;
  error: string | null;
  onRetry(): void;
}) {
  return (
    <>
      <p className="mt-2 min-h-5 text-sm text-muted-foreground" aria-live="polite">
        {state === "saving" ? "저장 중…" : state === "dirty" ? "변경 사항 저장 대기" : ""}
      </p>
      {error && (
        <p role="alert" className="mt-1 text-sm text-destructive">
          {error} 입력한 내용은 유지됩니다.{" "}
          <button type="button" className="underline" onClick={onRetry}>
            다시 저장
          </button>
        </p>
      )}
    </>
  );
}
