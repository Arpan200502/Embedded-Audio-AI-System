import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "../ui/UI";

type Props = {
  page: number;
  pageSize: number;
  visibleCount: number;
  hasPrevious: boolean;
  hasNext: boolean;
  onPrevious: () => void;
  onNext: () => void;
};

export default function MeetingPagination({
  page,
  pageSize,
  visibleCount,
  hasPrevious,
  hasNext,
  onPrevious,
  onNext,
}: Props) {
  const start = visibleCount ? page * pageSize + 1 : 0;
  const end = page * pageSize + visibleCount;

  return (
    <footer className="vox-pagination" aria-label="Meeting pages">
      <span>
        {visibleCount ? `${start}–${end} meetings` : "No meetings"}
        {hasNext ? " · More available" : ""}
      </span>
      <div>
        <Button
          variant="secondary"
          size="small"
          disabled={!hasPrevious}
          onClick={onPrevious}
          aria-label="Previous page"
        >
          <ChevronLeft size={15} aria-hidden="true" />
          Previous
        </Button>
        <span className="vox-pagination-page" aria-live="polite">
          Page {page + 1}
        </span>
        <Button
          variant="secondary"
          size="small"
          disabled={!hasNext}
          onClick={onNext}
          aria-label="Next page"
        >
          Next
          <ChevronRight size={15} aria-hidden="true" />
        </Button>
      </div>
    </footer>
  );
}
