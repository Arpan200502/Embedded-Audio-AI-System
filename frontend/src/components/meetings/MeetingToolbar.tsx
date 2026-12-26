import { Search, SlidersHorizontal, X } from "lucide-react";
import type { Ref } from "react";
import { SearchInput } from "../ui/UI";

type Props = {
  inputRef: Ref<HTMLInputElement>;
  search: string;
  source: string;
  status: string;
  sort: string;
  onSearch: (value: string) => void;
  onSource: (value: string) => void;
  onStatus: (value: string) => void;
  onSort: (value: string) => void;
  onClearFilters: () => void;
  onClear: () => void;
};

const statuses = [
  ["", "All statuses"],
  ["uploaded", "Uploaded"],
  ["recording", "Recording"],
  ["interrupted", "Interrupted"],
  ["recorded", "Recorded"],
  ["submitting", "Submitting"],
  ["submission_unknown", "Submission unconfirmed"],
  ["queued", "Queued"],
  ["transcribing", "Transcribing"],
  ["processing", "Processing"],
  ["transcribed", "Transcribed"],
  ["failed", "Failed"],
];

export default function MeetingToolbar({
  inputRef,
  search,
  source,
  status,
  sort,
  onSearch,
  onSource,
  onStatus,
  onSort,
  onClearFilters,
  onClear,
}: Props) {
  const hasFilters = Boolean(search || source || status);

  return (
    <section className="vox-meeting-toolbar" aria-label="Meeting filters">
      <div className="vox-dashboard-search">
        <Search size={17} aria-hidden="true" />
        <SearchInput
          inputRef={inputRef}
          aria-label="Search meeting titles and transcripts"
          placeholder="Search meetings"
          value={search}
          onChange={(event) => onSearch(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              onSearch("");
            }
          }}
        />
        <kbd aria-hidden="true">Ctrl / ⌘ K</kbd>
        {search && (
          <button
            type="button"
            className="vox-search-clear"
            aria-label="Clear search"
            onClick={() => onSearch("")}
          >
            <X size={14} aria-hidden="true" />
          </button>
        )}
      </div>
      <div className="vox-meeting-toolbar-controls">
        <details className="vox-meeting-filter">
          <summary>
            <SlidersHorizontal size={15} aria-hidden="true" />
            Filters
            {(source || status) && <span className="vox-filter-count">●</span>}
          </summary>
          <div className="vox-meeting-filter-popover">
            <label>
              Source
              <select
                value={source}
                onChange={(event) => onSource(event.target.value)}
              >
                <option value="">All sources</option>
                <option value="microphone">Recordings</option>
                <option value="upload">Uploads</option>
              </select>
            </label>
            <label>
              Status
              <select
                value={status}
                onChange={(event) => onStatus(event.target.value)}
              >
                {statuses.map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </label>
            {(source || status) && (
              <button
                type="button"
                className="vox-filter-clear"
                onClick={onClearFilters}
              >
                Clear filters
              </button>
            )}
          </div>
        </details>
        <label className="vox-sort-control">
          <span>Sort</span>
          <select value={sort} onChange={(event) => onSort(event.target.value)}>
            <option value="newest">Newest</option>
            <option value="oldest">Oldest</option>
            <option value="duration_desc">Longest</option>
            <option value="duration_asc">Shortest</option>
            <option value="title">Title</option>
          </select>
        </label>
        {hasFilters && (
          <button type="button" className="vox-filter-clear" onClick={onClear}>
            Clear all
          </button>
        )}
      </div>
    </section>
  );
}
