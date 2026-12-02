import { ArrowUpDown, MessageSquare, Paperclip, Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  BoardDetail,
  PRIORITY_META,
  TaskPriority,
  formatDueDate,
} from '../types';
import { Avatar } from './Avatar';

interface ListViewProps {
  boardDetail: BoardDetail;
  searchQuery: string;
  priorityFilter: string;
  assigneeFilter: string;
  canEdit: boolean;
  onSelectTask: (taskId: string) => void;
  onInlineUpdateTask: (
    taskId: string,
    patch: { columnId?: string; swimlaneId?: string; priority?: TaskPriority }
  ) => Promise<void>;
  onOpenNewTask: () => void;
}

type SortKey = 'key' | 'priority' | 'dueDate' | 'updated';

export function ListView({
  boardDetail,
  searchQuery,
  priorityFilter,
  assigneeFilter,
  canEdit,
  onSelectTask,
  onInlineUpdateTask,
  onOpenNewTask,
}: ListViewProps) {
  const { columns, swimlanes, tasks } = boardDetail;
  const [columnFilter, setColumnFilter] = useState<string>('all');
  const [laneFilter, setLaneFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<SortKey>('updated');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  const colMap = useMemo(() => new Map(columns.map((c) => [c.id, c])), [columns]);
  const laneMap = useMemo(() => new Map(swimlanes.map((s) => [s.id, s])), [swimlanes]);

  const rows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = tasks.filter((t) => {
      if (columnFilter !== 'all' && t.columnId !== columnFilter) return false;
      if (laneFilter !== 'all' && t.swimlaneId !== laneFilter) return false;
      if (priorityFilter !== 'all' && t.priority !== priorityFilter) return false;
      if (assigneeFilter === 'unassigned' && t.assigneeId !== null) return false;
      if (assigneeFilter !== 'all' && assigneeFilter !== 'unassigned' && t.assigneeId !== assigneeFilter) {
        return false;
      }
      if (q) {
        const hay = `${t.taskKey} ${t.title} ${t.description} ${t.assignee?.name ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const mult = sortDir === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      if (sortBy === 'priority') {
        return (PRIORITY_META[a.priority].sortWeight - PRIORITY_META[b.priority].sortWeight) * mult;
      }
      if (sortBy === 'dueDate') {
        const da = a.dueDate ?? '9999-12-31';
        const db = b.dueDate ?? '9999-12-31';
        return da.localeCompare(db) * mult;
      }
      if (sortBy === 'key') {
        const na = Number(a.taskKey.split('-')[1] ?? 0);
        const nb = Number(b.taskKey.split('-')[1] ?? 0);
        return (na - nb) * mult;
      }
      return a.updatedAt.localeCompare(b.updatedAt) * mult;
    });
  }, [tasks, columnFilter, laneFilter, priorityFilter, assigneeFilter, searchQuery, sortBy, sortDir]);

  function toggleSort(nextKey: SortKey) {
    if (sortBy === nextKey) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(nextKey);
      setSortDir(nextKey === 'priority' || nextKey === 'updated' ? 'desc' : 'asc');
    }
  }

  return (
    <div className="flex-1 overflow-auto strata-scroll p-4 sm:p-6 space-y-4">
      {/* Secondary list filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <select
            aria-label="Filter by project phase"
            value={laneFilter}
            onChange={(e) => setLaneFilter(e.target.value)}
            className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
          >
            <option value="all">All phases ({swimlanes.length})</option>
            {swimlanes.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by status column"
            value={columnFilter}
            onChange={(e) => setColumnFilter(e.target.value)}
            className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
          >
            <option value="all">All statuses ({columns.length})</option>
            {columns.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>

          {(columnFilter !== 'all' || laneFilter !== 'all') && (
            <button
              type="button"
              onClick={() => {
                setColumnFilter('all');
                setLaneFilter('all');
              }}
              className="text-xs text-indigo-600 dark:text-indigo-400 hover:underline px-1.5 py-1 cursor-pointer"
            >
              Reset list filters
            </button>
          )}
        </div>

        <div className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
          {rows.length} {rows.length === 1 ? 'work item' : 'work items'}
        </div>
      </div>

      {rows.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl py-14 px-6 text-center space-y-3">
          <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
            No matching work items
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
            Adjust your active filters or create a new task to populate this view.
          </p>
          {canEdit && (
            <button
              type="button"
              onClick={onOpenNewTask}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Create task</span>
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Desktop high-density table */}
          <div className="hidden md:block bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/80 text-xs font-medium text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 pl-4 pr-3 w-24">
                      <button
                        type="button"
                        onClick={() => toggleSort('key')}
                        className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                      >
                        <span>Key</span>
                        <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="py-2.5 px-3">Work item</th>
                    <th className="py-2.5 px-3 w-48">Phase swimlane</th>
                    <th className="py-2.5 px-3 w-36">Status</th>
                    <th className="py-2.5 px-3 w-28">
                      <button
                        type="button"
                        onClick={() => toggleSort('priority')}
                        className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                      >
                        <span>Priority</span>
                        <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="py-2.5 px-3 w-36">Assignee</th>
                    <th className="py-2.5 px-3 w-32 text-right">
                      <button
                        type="button"
                        onClick={() => toggleSort('dueDate')}
                        className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                      >
                        <span>Due</span>
                        <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="py-2.5 pl-3 pr-4 w-24 text-right">Activity</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                  {rows.map((task) => {
                    const dueInfo = formatDueDate(task.dueDate);
                    const priorityInfo = PRIORITY_META[task.priority];
                    const lane = laneMap.get(task.swimlaneId);
                    const col = colMap.get(task.columnId);

                    return (
                      <tr
                        key={task.id}
                        className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                      >
                        <td className="py-2.5 pl-4 pr-3 font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                          {task.taskKey}
                        </td>
                        <td className="py-2.5 px-3 min-w-[220px]">
                          <button
                            type="button"
                            onClick={() => onSelectTask(task.id)}
                            className="text-left text-sm font-medium text-slate-900 dark:text-slate-100 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors cursor-pointer line-clamp-1"
                          >
                            {task.title}
                          </button>
                        </td>
                        <td className="py-2.5 px-3">
                          {canEdit ? (
                            <select
                              aria-label={`Phase for ${task.taskKey}`}
                              value={task.swimlaneId}
                              onChange={(e) =>
                                onInlineUpdateTask(task.id, { swimlaneId: e.target.value })
                              }
                              className="w-full text-xs bg-transparent border border-transparent hover:border-slate-200 dark:hover:border-slate-700 rounded px-1.5 py-1 text-slate-700 dark:text-slate-300 focus:outline-none focus:border-indigo-500"
                            >
                              {swimlanes.map((s) => (
                                <option key={s.id} value={s.id} className="bg-white dark:bg-slate-900">
                                  {s.title}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span className="text-xs text-slate-600 dark:text-slate-400 truncate block max-w-[180px]">
                              {lane?.title ?? '—'}
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3">
                          {canEdit ? (
                            <select
                              aria-label={`Status for ${task.taskKey}`}
                              value={task.columnId}
                              onChange={(e) =>
                                onInlineUpdateTask(task.id, { columnId: e.target.value })
                              }
                              className="w-full text-xs bg-transparent border border-transparent hover:border-slate-200 dark:hover:border-slate-700 rounded px-1.5 py-1 text-slate-700 dark:text-slate-300 focus:outline-none focus:border-indigo-500"
                            >
                              {columns.map((c) => (
                                <option key={c.id} value={c.id} className="bg-white dark:bg-slate-900">
                                  {c.title}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span className="text-xs text-slate-700 dark:text-slate-300">
                              {col?.title ?? '—'}
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3">
                          {canEdit ? (
                            <select
                              aria-label={`Priority for ${task.taskKey}`}
                              value={task.priority}
                              onChange={(e) =>
                                onInlineUpdateTask(task.id, {
                                  priority: e.target.value as TaskPriority,
                                })
                              }
                              className={`text-xs bg-transparent border border-transparent hover:border-slate-200 dark:hover:border-slate-700 rounded px-1.5 py-1 focus:outline-none focus:border-indigo-500 ${priorityInfo.textClass}`}
                            >
                              <option value="low" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
                                Low
                              </option>
                              <option value="medium" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
                                Medium
                              </option>
                              <option value="high" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
                                High
                              </option>
                              <option value="urgent" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
                                Urgent
                              </option>
                            </select>
                          ) : (
                            <span className={`text-xs ${priorityInfo.textClass}`}>
                              {priorityInfo.label}
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3">
                          {task.assignee ? (
                            <div className="flex items-center gap-2 min-w-0">
                              <Avatar
                                name={task.assignee.name}
                                avatarUrl={task.assignee.avatarUrl}
                                size="xs"
                              />
                              <span className="text-xs text-slate-700 dark:text-slate-300 truncate">
                                {task.assignee.name}
                              </span>
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400 dark:text-slate-500">
                              Unassigned
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          {dueInfo ? (
                            <span
                              className={`text-xs tabular-nums ${
                                dueInfo.overdue
                                  ? 'text-red-600 dark:text-red-400 font-medium'
                                  : 'text-slate-600 dark:text-slate-400'
                              }`}
                            >
                              {dueInfo.text}
                            </span>
                          ) : (
                            <span className="text-xs text-slate-400 dark:text-slate-600">—</span>
                          )}
                        </td>
                        <td className="py-2.5 pl-3 pr-4 text-right font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-2.5">
                            {task.commentCount > 0 && (
                              <span
                                className="inline-flex items-center gap-1"
                                title={`${task.commentCount} ${task.commentCount === 1 ? 'comment' : 'comments'}`}
                              >
                                <MessageSquare className="w-3 h-3" />
                                {task.commentCount}
                              </span>
                            )}
                            {task.attachmentCount > 0 && (
                              <span
                                className="inline-flex items-center gap-1"
                                title={`${task.attachmentCount} ${task.attachmentCount === 1 ? 'attachment' : 'attachments'}`}
                              >
                                <Paperclip className="w-3 h-3" />
                                {task.attachmentCount}
                              </span>
                            )}
                            {task.commentCount === 0 && task.attachmentCount === 0 && (
                              <span className="text-slate-400 dark:text-slate-600">—</span>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile responsive stacked list */}
          <div className="md:hidden divide-y divide-slate-200 dark:divide-slate-800 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            {rows.map((task) => {
              const dueInfo = formatDueDate(task.dueDate);
              const priorityInfo = PRIORITY_META[task.priority];
              const lane = laneMap.get(task.swimlaneId);
              const col = colMap.get(task.columnId);

              return (
                <button
                  key={task.id}
                  type="button"
                  onClick={() => onSelectTask(task.id)}
                  className="w-full text-left p-4 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors space-y-2 cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-sm font-medium text-slate-900 dark:text-slate-100">
                      {task.title}
                    </span>
                    {task.assignee && (
                      <Avatar
                        name={task.assignee.name}
                        avatarUrl={task.assignee.avatarUrl}
                        size="xs"
                      />
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-mono tabular-nums">{task.taskKey}</span>
                    <span aria-hidden="true">·</span>
                    <span>{col?.title}</span>
                    <span aria-hidden="true">·</span>
                    <span className="truncate max-w-[160px]">{lane?.title}</span>
                    <span aria-hidden="true">·</span>
                    <span className={priorityInfo.textClass}>{priorityInfo.label}</span>
                    {dueInfo && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className={dueInfo.overdue ? 'text-red-600 dark:text-red-400 font-medium' : ''}>
                          {dueInfo.text}
                        </span>
                      </>
                    )}
                    {task.attachmentCount > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-0.5 tabular-nums">
                          <Paperclip className="w-3 h-3" />
                          {task.attachmentCount}
                        </span>
                      </>
                    )}
                    {task.commentCount > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-0.5 tabular-nums">
                          <MessageSquare className="w-3 h-3" />
                          {task.commentCount}
                        </span>
                      </>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
