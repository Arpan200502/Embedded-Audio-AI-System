import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Mic, Upload } from "lucide-react";
import {
  deleteMeeting,
  finishMeeting,
  historyList,
  renameMeeting,
} from "../api/meetings";
import type { Meeting } from "../types/meeting";
import { useAudioUpload } from "../hooks/useAudioUpload";
import { isProcessingStatus } from "../utils/processing";
import { Button } from "../components/ui/UI";
import MeetingDialogs from "../components/meetings/MeetingDialogs";
import MeetingList from "../components/meetings/MeetingList";
import MeetingPagination from "../components/meetings/MeetingPagination";
import MeetingRecoveryBanner from "../components/meetings/MeetingRecoveryBanner";
import MeetingToolbar from "../components/meetings/MeetingToolbar";
import { usePinnedMeetings } from "../hooks/usePinnedMeetings";

const PAGE_SIZE = 10;
const PINNED_VIEW_BATCH_SIZE = 500;
const VIEWS = ["all", "recordings", "uploads", "interrupted", "pinned"] as const;
type View = (typeof VIEWS)[number];
type DialogState = { mode: "rename" | "delete"; meeting: Meeting } | null;

const viewTitles: Record<View, string> = {
  all: "All meetings",
  recordings: "Recordings",
  uploads: "Uploads",
  interrupted: "Interrupted",
  pinned: "Pinned",
};

function getView(params: URLSearchParams): View {
  const value = params.get("view");
  if (VIEWS.includes(value as View)) {
    return value as View;
  }
  const legacyFilter = params.get("filter");
  if (legacyFilter === "Uploads") return "uploads";
  if (legacyFilter === "Interrupted") return "interrupted";
  if (legacyFilter === "Recordings") return "recordings";
  return "all";
}

function getPage(value: string | null) {
  const page = Number(value);
  return Number.isSafeInteger(page) && page > 0 ? page : 0;
}

function getSort(value: string | null) {
  return ["newest", "oldest", "duration_desc", "duration_asc", "title"].includes(value ?? "")
    ? value!
    : "newest";
}

async function fetchAllPinnedMeetings(
  pinnedIds: string[],
  search: string,
  source: string,
  status: string,
  sort: string,
  signal: AbortSignal,
) {
  if (!pinnedIds.length) {
    return [];
  }

  const pinned = new Set(pinnedIds);
  const matches: Meeting[] = [];
  for (let offset = 0; ; offset += PINNED_VIEW_BATCH_SIZE) {
    const batch = await historyList(
      search,
      source,
      status,
      PINNED_VIEW_BATCH_SIZE,
      offset,
      sort,
      signal,
    );
    matches.push(...batch.filter((meeting) => pinned.has(meeting.id)));
    if (batch.length < PINNED_VIEW_BATCH_SIZE) {
      return matches;
    }
  }
}

export default function HomePage() {
  const navigate = useNavigate();
  const cache = useQueryClient();
  const { openDialog: openUploadDialog } = useAudioUpload();
  const [searchParams, setSearchParams] = useSearchParams();
  const searchInput = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const {
    ids: pinnedIds,
    error: pinnedStorageError,
    toggle: togglePinned,
    unpin,
    clearError: clearPinnedStorageError,
  } = usePinnedMeetings();
  const [searchDraft, setSearchDraft] = useState(searchParams.get("search") ?? "");
  const [dialog, setDialog] = useState<DialogState>(null);
  const [dialogError, setDialogError] = useState<string | null>(null);

  const view = getView(searchParams);
  const page = getPage(searchParams.get("page"));
  const sort = getSort(searchParams.get("sort"));
  const search = searchParams.get("search") ?? "";
  const requestedSource = searchParams.get("source") ?? "";
  const requestedStatus = searchParams.get("status") ?? "";
  const source = requestedSource || (
    view === "recordings" ? "microphone" :
      view === "uploads" ? "upload" : ""
  );
  const status = requestedStatus || (view === "interrupted" ? "interrupted" : "");

  const updateParams = useCallback((
    updates: Record<string, string | null>,
    replace = true,
  ) => {
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      for (const [key, value] of Object.entries(updates)) {
        if (value === null || value === "") next.delete(key);
        else next.set(key, value);
      }
      return next;
    }, { replace });
  }, [setSearchParams]);

  const [lastSearch, setLastSearch] = useState(search);
  if (search !== lastSearch) {
    setLastSearch(search);
    setSearchDraft(search);
  }

  useEffect(() => {
    if (searchDraft === search) {
      return;
    }
    const timer = window.setTimeout(() => {
      updateParams({
        search: searchDraft.trim() || null,
        view: view === "all" ? null : view,
        page: null,
        filter: null,
      });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchDraft, search, updateParams, view]);

  useEffect(() => {
    function handleShortcut(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchInput.current?.focus();
      }
    }
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, []);

  useEffect(() => {
    if (searchParams.get("focus") !== "search") {
      return;
    }
    searchInput.current?.focus();
    updateParams({ focus: null });
  }, [searchParams, updateParams]);

  useEffect(() => {
    listRef.current?.scrollTo({ top: 0 });
  }, [page]);

  const meetingsQuery = useQuery({
    queryKey: [
      "meetings",
      view,
      search,
      source,
      status,
      sort,
      page,
      pinnedIds,
    ],
    queryFn: async ({ signal }) => {
      if (view === "pinned") {
        const allPinned = await fetchAllPinnedMeetings(
          pinnedIds,
          search,
          source,
          status,
          sort,
          signal,
        );
        const start = page * PAGE_SIZE;
        return {
          meetings: allPinned.slice(start, start + PAGE_SIZE),
          hasNext: allPinned.length > start + PAGE_SIZE,
          total: allPinned.length,
        };
      }
      const batch = await historyList(
        search,
        source,
        status,
        PAGE_SIZE + 1,
        page * PAGE_SIZE,
        sort,
        signal,
      );
      return {
        meetings: batch.slice(0, PAGE_SIZE),
        hasNext: batch.length > PAGE_SIZE,
        total: null,
      };
    },
    refetchOnMount: "always",
    refetchInterval: (query) => {
      const data = query.state.data;
      if (!data) {
        return false;
      }
      return data.meetings.some((meeting) => isProcessingStatus(meeting.status))
        ? 4000
        : false;
    },
  });

  const recoveryQuery = useQuery({
    queryKey: ["meeting-recovery"],
    queryFn: async ({ signal }) => {
      const rows = await historyList(
        "",
        "microphone",
        "interrupted",
        500,
        0,
        "newest",
        signal,
      );
      return rows.find((meeting) => meeting.can_resume) ?? rows[0] ?? null;
    },
    refetchOnMount: "always",
  });

  const invalidateMeeting = useCallback(async (meetingId?: string) => {
    const invalidations = [
      cache.invalidateQueries({ queryKey: ["meetings"] }),
      cache.invalidateQueries({ queryKey: ["meeting-recovery"] }),
    ];
    if (meetingId) {
      invalidations.push(
        cache.invalidateQueries({ queryKey: ["meeting", meetingId] }),
        cache.invalidateQueries({ queryKey: ["insights", meetingId] }),
        cache.invalidateQueries({ queryKey: ["tasks", meetingId] }),
        cache.invalidateQueries({ queryKey: ["task-suggestions", meetingId] }),
        cache.invalidateQueries({ queryKey: ["analysis-status", meetingId] }),
      );
    }
    await Promise.all(invalidations);
  }, [cache]);

  const rename = useMutation({
    mutationFn: ({ id, title }: { id: string; title: string }) => renameMeeting(id, title),
    onSuccess: async (_meeting, variables) => {
      await invalidateMeeting(variables.id);
      setDialog(null);
      setDialogError(null);
    },
    onError: (error) => {
      setDialogError(error instanceof Error ? error.message : "Could not rename the meeting.");
    },
  });

  const remove = useMutation({
    mutationFn: deleteMeeting,
    onSuccess: async (_result, meetingId) => {
      unpin(meetingId);
      cache.removeQueries({ queryKey: ["meeting", meetingId] });
      cache.removeQueries({ queryKey: ["insights", meetingId] });
      cache.removeQueries({ queryKey: ["tasks", meetingId] });
      cache.removeQueries({ queryKey: ["task-suggestions", meetingId] });
      await invalidateMeeting(meetingId);
      setDialog(null);
      setDialogError(null);
    },
    onError: (error) => {
      setDialogError(error instanceof Error ? error.message : "Could not delete the meeting.");
    },
  });

  const finish = useMutation({
    mutationFn: finishMeeting,
    onSuccess: async (meeting) => invalidateMeeting(meeting.id),
  });

  const rows = meetingsQuery.data?.meetings ?? [];
  const hasNext = meetingsQuery.data?.hasNext ?? false;
  const visibleCount = rows.length;
  const activeFinishError = finish.error && typeof finish.variables === "string"
    ? { id: finish.variables, message: finish.error.message }
    : null;
  const recoveryError = recoveryQuery.error instanceof Error
    ? recoveryQuery.error.message
    : null;

  useEffect(() => {
    if (meetingsQuery.isSuccess && rows.length === 0 && page > 0) {
      updateParams({ page: page > 1 ? String(page - 1) : null });
    }
  }, [meetingsQuery.isSuccess, page, rows.length, updateParams]);

  function setView(nextView: View) {
    updateParams({
      view: nextView === "all" ? null : nextView,
      filter: null,
      source: null,
      status: null,
      page: null,
    }, false);
  }

  function setSourceFilter(value: string) {
    updateParams({
      view: view === "pinned" ? "pinned" : null,
      filter: null,
      source: value || null,
      page: null,
    }, false);
  }

  function setStatusFilter(value: string) {
    updateParams({
      view: view === "pinned" ? "pinned" : null,
      filter: null,
      status: value || null,
      page: null,
    }, false);
  }

  function openDialog(mode: "rename" | "delete", meeting: Meeting) {
    setDialogError(null);
    rename.reset();
    remove.reset();
    setDialog({ mode, meeting });
  }

  function handleResume(meeting: Meeting) {
    navigate(`/record?resume=${encodeURIComponent(meeting.id)}`);
  }

  const emptyTitle = search
    ? "No meetings match your search"
    : view === "pinned" && !source && !status
      ? "No pinned meetings yet"
      : view === "uploads"
        ? "No uploads yet"
        : view === "recordings"
          ? "No recordings yet"
          : view === "interrupted"
            ? "No interrupted recordings"
            : source || status
              ? "No meetings match these filters"
              : "Your workspace is ready";
  const emptyDescription = search
    ? "Try a different title or transcript search."
    : view === "pinned" && !source && !status
      ? "Pin meetings from the action menu to keep them here."
      : view === "uploads"
        ? "Upload an audio file to add it to your history."
        : view === "recordings"
          ? "Start a new recording to see it here."
          : view === "interrupted"
            ? "Interrupted recordings that can be recovered will appear here."
            : source || status
              ? "Change or clear the filters to see more meetings."
              : "Record a meeting or upload an audio file.";

  return (
    <div className="vox-page vox-dashboard">
      <header className="vox-page-header">
        <div>
          <p className="vox-page-meta">Your workspace</p>
          <h1 className="vox-page-title">{viewTitles[view]}</h1>
          <p className="vox-page-subtitle">
            Search, organize, and revisit your conversations.
          </p>
        </div>
        <div className="vox-header-actions">
          <Button variant="secondary" onClick={openUploadDialog}>
            <Upload size={17} aria-hidden="true" />
            Upload audio
          </Button>
          <Link to="/record" className="vox-button vox-button-primary vox-button-medium">
            <Mic size={17} aria-hidden="true" />
            New recording
          </Link>
        </div>
      </header>

      <nav className="vox-dashboard-tabs" aria-label="Meeting views">
        {VIEWS.map((item) => (
          <button
            type="button"
            key={item}
            aria-current={view === item ? "page" : undefined}
            className={view === item ? "is-active" : ""}
            onClick={() => setView(item)}
          >
            {viewTitles[item]}
            {item === "pinned" && pinnedIds.length > 0 && (
              <span className="vox-dashboard-tab-count">{pinnedIds.length}</span>
            )}
          </button>
        ))}
      </nav>

      {pinnedStorageError && (
        <div className="vox-dashboard-alert" role="alert">
          <span>{pinnedStorageError}</span>
          <button type="button" onClick={clearPinnedStorageError}>Dismiss</button>
        </div>
      )}

      <MeetingRecoveryBanner
        meeting={recoveryQuery.data ?? null}
        loading={recoveryQuery.isPending}
        error={recoveryError}
        finishError={activeFinishError && activeFinishError.id === recoveryQuery.data?.id
          ? activeFinishError.message
          : null}
        finishing={finish.isPending && finish.variables === recoveryQuery.data?.id}
        onRetry={() => void recoveryQuery.refetch()}
        onResume={handleResume}
        onFinish={(meeting) => finish.mutate(meeting.id)}
      />

      <MeetingToolbar
        inputRef={searchInput}
        search={searchDraft}
        source={source}
        status={status}
        sort={sort}
        onSearch={setSearchDraft}
        onSource={setSourceFilter}
        onStatus={setStatusFilter}
        onSort={(value) => updateParams({ sort: value, page: null }, false)}
        onClearFilters={() => updateParams({
          view: view === "pinned" ? "pinned" : null,
          source: null,
          status: null,
          filter: null,
          page: null,
        }, false)}
        onClear={() => {
          setSearchDraft("");
          updateParams({
            search: null,
            source: null,
            status: null,
            view: null,
            filter: null,
            page: null,
          }, false);
        }}
      />

      <div className="vox-meeting-list-scroll" ref={listRef}>
        <MeetingList
          meetings={rows}
          loading={meetingsQuery.isPending || meetingsQuery.isFetching}
          error={meetingsQuery.isError
            ? meetingsQuery.error instanceof Error
              ? meetingsQuery.error.message
              : "Could not load your meetings."
            : null}
          search={search}
          groupByDate={sort === "newest" || sort === "oldest"}
          pinnedIds={pinnedIds}
          finishingId={finish.isPending ? String(finish.variables) : null}
          finishError={activeFinishError}
          emptyTitle={emptyTitle}
          emptyDescription={emptyDescription}
          onRetry={() => void meetingsQuery.refetch()}
          onTogglePin={(meeting) => togglePinned(meeting.id)}
          onRename={(meeting) => openDialog("rename", meeting)}
          onDelete={(meeting) => openDialog("delete", meeting)}
          onResume={handleResume}
          onFinish={(meeting) => finish.mutate(meeting.id)}
        />
      </div>

      {meetingsQuery.isSuccess && (
        <MeetingPagination
          page={page}
          pageSize={PAGE_SIZE}
          visibleCount={visibleCount}
          hasPrevious={page > 0}
          hasNext={hasNext}
          onPrevious={() => updateParams({ page: page > 1 ? String(page - 1) : null }, false)}
          onNext={() => updateParams({ page: String(page + 1) }, false)}
        />
      )}

      <MeetingDialogs
        meeting={dialog?.meeting ?? null}
        mode={dialog?.mode ?? null}
        pending={rename.isPending || remove.isPending}
        error={dialogError}
        onClose={() => {
          if (!rename.isPending && !remove.isPending) setDialog(null);
        }}
        onRename={(title) => {
          if (dialog?.mode === "rename") {
            rename.mutate({ id: dialog.meeting.id, title });
          }
        }}
        onDelete={() => {
          if (dialog?.mode === "delete") {
            remove.mutate(dialog.meeting.id);
          }
        }}
      />
    </div>
  );
}
