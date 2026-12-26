import { useEffect, useMemo, useState } from "react";
import { ListChecks, Plus, Search, SlidersHorizontal } from "lucide-react";
import "./taskFilters.css";
import type { Transcript } from "../../api/transcripts";
import type { MeetingTask } from "../../types/intelligence";
import { Button, LoadingSpinner, Skeleton } from "../ui/UI";
import ActionChecklist from "./ActionChecklist";

const defaults = { search: "", status: "All", owner: "", priority: "", deadline: "", sort: "Default" };
const rank = { High: 0, Medium: 1, Low: 2 };

function ownerKey(task: MeetingTask) {
  if (task.assignee_label) return "label:" + task.assignee_label;
  return "name:" + (task.assignee?.trim().toLowerCase() || "unassigned");
}

// Structured dates are calendar days, independent of UTC and free-form deadline text.
function localDay() {
  const now = new Date();
  return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0")].join("-");
}

function filterTasks(tasks: MeetingTask[], filters: typeof defaults, today: string) {
  const query = filters.search.trim().toLowerCase();
  const result = tasks.filter(task => {
    if (filters.status === "Pending" && task.completed) return false;
    if (filters.status === "Completed" && !task.completed) return false;
    if (filters.owner && ownerKey(task) !== filters.owner) return false;
    if (filters.priority && task.priority !== filters.priority) return false;
    if (query && ![task.text, task.assignee, task.due, task.due_date]
      .some(value => value?.toLowerCase().includes(query))) return false;
    const date = task.due_date;
    switch (filters.deadline) {
      case "Overdue": return !task.completed && !!date && date < today;
      case "Today": return date === today;
      case "Upcoming": return !!date && date > today;
      case "No deadline": return !date && !task.due?.trim();
      case "Text only": return !date && !!task.due?.trim();
      default: return true;
    }
  });
  // Sort the filtered copy without changing the shared Insights query.
  if (filters.sort === "Priority") result.sort((a, b) => rank[a.priority] - rank[b.priority]);
  if (filters.sort === "Due date") result.sort((a, b) =>
    (a.due_date || "9999-12-31").localeCompare(b.due_date || "9999-12-31"));
  if (filters.sort === "Newest") result.sort((a, b) =>
    (Date.parse(b.created_at ?? "") || 0) - (Date.parse(a.created_at ?? "") || 0));
  return result;
}

function Choices({ label, values, selected, change }: {
  label: string; values: string[]; selected: string; change: (value: string) => void;
}) {
  return <div className="vox-task-choices" role="group" aria-label={label}>
    {values.map(value => <button type="button" key={value} aria-pressed={selected === value}
      onClick={() => change(value)}>{value || "Any"}</button>)}
  </div>;
}

type Props = {
  tasks: MeetingTask[] | undefined;
  loading: boolean;
  loadError: Error | null;
  taskBusy: boolean;
  taskError: string | null;
  segments: Transcript["segments"];
  onRetry: () => void;
  onCreate: () => void;
  onEdit: (task: MeetingTask) => void;
  onToggle: (task: MeetingTask, completed: boolean) => void;
  onJump: (reference: number) => void;
};

export default function TasksTab({
  tasks,
  loading,
  loadError,
  taskBusy,
  taskError,
  segments,
  onRetry,
  onCreate,
  onEdit,
  onToggle,
  onJump,
}: Props) {
  const [filters, setFilters] = useState(defaults);
  const [expanded, setExpanded] = useState(false);
  const [today, setToday] = useState(localDay);
  useEffect(() => {
    if (!filters.deadline) return;
    const refresh = () => setToday(localDay());
    refresh();
    const timer = window.setInterval(refresh, 60000);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [filters.deadline]);
  const owners = useMemo(() => {
    const map = new Map<string, string>();
    for (const task of tasks ?? []) {
      const name = task.assignee?.trim() || "Unassigned";
      map.set(ownerKey(task), task.assignee_label ? name + " · " + task.assignee_label : name);
    }
    return Array.from(map).sort((a, b) => a[1].localeCompare(b[1]));
  }, [tasks]);
  const visible = useMemo(() => filterTasks(tasks ?? [], filters, today), [tasks, filters, today]);
  const advanced = [filters.owner, filters.priority, filters.deadline, filters.sort !== "Default"].filter(Boolean).length;
  const changed = !!advanced || filters.status !== "All" || !!filters.search;
  function update(field: keyof typeof defaults, value: string) {
    setFilters(previous => ({ ...previous, [field]: value }));
  }

  if (loading && !tasks) {
    return (
      <div className="vox-tab-skeleton" aria-label="Loading tasks">
        <Skeleton className="h-6 w-2/5 rounded-md" />
        <Skeleton className="h-20 rounded-xl" />
        <LoadingSpinner label="Loading checklist…" />
      </div>
    );
  }

  return (
    <div className="vox-tasks-tab">
      <header className="vox-tab-heading">
        <div>
          <span className="vox-eyebrow">Meeting workspace</span>
          <h2><ListChecks size={19} aria-hidden="true" /> Tasks</h2>
        </div>
        <Button
          variant="primary"
          size="small"
          disabled={taskBusy}
          onClick={onCreate}
        >
          <Plus size={15} aria-hidden="true" />
          Add task
        </Button>
      </header>

      {loadError && (
        <div className="vox-inline-error" role="alert">
          <span>{loadError.message}</span>
          <Button variant="secondary" size="small" onClick={onRetry}>
            Retry
          </Button>
        </div>
      )}

      {!!tasks?.length && <div className="vox-task-filters">
        <div className="vox-task-filter-line">
          <label className="vox-task-find">
            <Search size={15} aria-hidden />
            <input type="search" aria-label="Search this meeting’s tasks" placeholder="Search tasks or assignees"
              value={filters.search} onChange={event => update("search", event.target.value)} />
          </label>
          <Button size="small" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
            <SlidersHorizontal size={14} aria-hidden />Filters{advanced ? " · " + advanced : ""}
          </Button>
        </div>
        <Choices label="Task status" selected={filters.status} values={["All", "Pending", "Completed"]}
          change={value => update("status", value)} />
        {expanded && <div className="vox-task-options">
          <label>Assignee
            <select className="vox-input" value={filters.owner} onChange={event => update("owner", event.target.value)}>
              <option value="">All assignees</option>
              {filters.owner && !owners.some(([key]) => key === filters.owner) &&
                <option value={filters.owner}>Previous assignee</option>}
              {owners.map(([key, name]) => <option value={key} key={key}>{name}</option>)}
            </select>
          </label>
          Priority
          <Choices label="Priority" selected={filters.priority} values={["", "High", "Medium", "Low"]}
            change={value => update("priority", value)} />
          Deadline
          <Choices label="Deadline" selected={filters.deadline}
            values={["", "Overdue", "Today", "Upcoming", "No deadline", "Text only"]}
            change={value => update("deadline", value)} />
          Sort by
          <Choices label="Sort by" selected={filters.sort} values={["Default", "Due date", "Priority", "Newest"]}
            change={value => update("sort", value)} />
        </div>}
        <div className="vox-task-filter-line">
          <span role="status">Showing {visible.length} of {tasks.length} tasks</span>
          {changed && <Button size="small" variant="ghost" onClick={() => setFilters(defaults)}>Clear filters</Button>}
        </div>
      </div>}

      {tasks && (tasks.length > 0 && !visible.length ? (
        <div className="vox-empty-tab">
          {taskError && <p className="vox-form-error" role="alert">{taskError}</p>}
          <p>No tasks match these filters in this meeting.</p>
        </div>
      ) : (
        <ActionChecklist
          tasks={visible}
          segments={segments}
          busy={taskBusy}
          error={taskError}
          onToggle={onToggle}
          onEdit={onEdit}
          onJump={onJump}
        />
      ))}
    </div>
  );
}
