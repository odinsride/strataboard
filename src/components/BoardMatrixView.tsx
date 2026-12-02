import {
  ChevronDown,
  ChevronRight,
  GripVertical,
  MessageSquare,
  Paperclip,
  Plus,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import {
  BoardDetail,
  PRIORITY_META,
  TaskItem,
  formatDueDate,
} from '../types';
import { AuthImage } from './AuthImage';
import { Avatar } from './Avatar';

interface BoardMatrixViewProps {
  boardDetail: BoardDetail;
  searchQuery: string;
  priorityFilter: string;
  assigneeFilter: string;
  canEdit: boolean;
  isAdmin: boolean;
  onSelectTask: (taskId: string) => void;
  onMoveTask: (
    taskId: string,
    targetColumnId: string,
    targetSwimlaneId: string,
    targetPosition: number
  ) => Promise<void>;
  onQuickCreateTask: (
    columnId: string,
    swimlaneId: string,
    title: string
  ) => Promise<void>;
  onAddColumn: (title: string) => Promise<void>;
  onAddSwimlane: (title: string, description: string) => Promise<void>;
  onOpenBoardSettings: (tab?: 'members' | 'structure' | 'details') => void;
}

export function BoardMatrixView({
  boardDetail,
  searchQuery,
  priorityFilter,
  assigneeFilter,
  canEdit,
  isAdmin,
  onSelectTask,
  onMoveTask,
  onQuickCreateTask,
  onAddColumn,
  onAddSwimlane,
  onOpenBoardSettings,
}: BoardMatrixViewProps) {
  const { columns, swimlanes, tasks } = boardDetail;

  const [collapsedLanes, setCollapsedLanes] = useState<Record<string, boolean>>({});
  const [draggingTaskId, setDraggingTaskId] = useState<string | null>(null);
  const [dropCellKey, setDropCellKey] = useState<string | null>(null);
  const [dropBeforeTaskId, setDropBeforeTaskId] = useState<string | null>(null);

  // Inline quick add task state
  const [addingCellKey, setAddingCellKey] = useState<string | null>(null);
  const [quickTitle, setQuickTitle] = useState('');
  const [quickBusy, setQuickBusy] = useState(false);

  // Inline add column / swimlane forms
  const [showAddColumn, setShowAddColumn] = useState(false);
  const [newColTitle, setNewColTitle] = useState('');
  const [showAddLane, setShowAddLane] = useState(false);
  const [newLaneTitle, setNewLaneTitle] = useState('');
  const [newLaneDesc, setNewLaneDesc] = useState('');
  const [structureBusy, setStructureBusy] = useState(false);

  const filteredTasks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tasks.filter((t) => {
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
  }, [tasks, searchQuery, priorityFilter, assigneeFilter]);

  // Group tasks by `${swimlaneId}::${columnId}` sorted by position
  const tasksByCell = useMemo(() => {
    const map = new Map<string, TaskItem[]>();
    for (const task of filteredTasks) {
      const key = `${task.swimlaneId}::${task.columnId}`;
      const list = map.get(key) ?? [];
      list.push(task);
      map.set(key, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.position - b.position);
    }
    return map;
  }, [filteredTasks]);

  const columnCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const t of filteredTasks) {
      counts.set(t.columnId, (counts.get(t.columnId) ?? 0) + 1);
    }
    return counts;
  }, [filteredTasks]);

  const laneCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const t of filteredTasks) {
      counts.set(t.swimlaneId, (counts.get(t.swimlaneId) ?? 0) + 1);
    }
    return counts;
  }, [filteredTasks]);

  function toggleLane(laneId: string) {
    setCollapsedLanes((prev) => ({ ...prev, [laneId]: !prev[laneId] }));
  }

  function handleDragStart(e: React.DragEvent, taskId: string) {
    if (!canEdit) return;
    setDraggingTaskId(taskId);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', taskId);
  }

  function handleDragEnd() {
    setDraggingTaskId(null);
    setDropCellKey(null);
    setDropBeforeTaskId(null);
  }

  function handleCellDragOver(e: React.DragEvent, cellKey: string) {
    if (!canEdit || !draggingTaskId) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dropCellKey !== cellKey) setDropCellKey(cellKey);
  }

  function handleCardDragOver(e: React.DragEvent, cellKey: string, targetTaskId: string) {
    if (!canEdit || !draggingTaskId || draggingTaskId === targetTaskId) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'move';
    if (dropCellKey !== cellKey) setDropCellKey(cellKey);
    if (dropBeforeTaskId !== targetTaskId) setDropBeforeTaskId(targetTaskId);
  }

  async function handleCellDrop(
    e: React.DragEvent,
    columnId: string,
    swimlaneId: string
  ) {
    e.preventDefault();
    if (!canEdit) return;
    const taskId = draggingTaskId || e.dataTransfer.getData('text/plain');
    if (!taskId) return;

    const cellKey = `${swimlaneId}::${columnId}`;
    const cellTasks = (tasksByCell.get(cellKey) ?? []).filter((t) => t.id !== taskId);
    let targetPos = cellTasks.length;

    if (dropBeforeTaskId) {
      const idx = cellTasks.findIndex((t) => t.id === dropBeforeTaskId);
      if (idx >= 0) targetPos = idx;
    }

    setDraggingTaskId(null);
    setDropCellKey(null);
    setDropBeforeTaskId(null);

    await onMoveTask(taskId, columnId, swimlaneId, targetPos);
  }

  async function handleQuickSubmit(
    e: React.FormEvent,
    columnId: string,
    swimlaneId: string
  ) {
    e.preventDefault();
    const trimmed = quickTitle.trim();
    if (!trimmed) return;
    setQuickBusy(true);
    try {
      await onQuickCreateTask(columnId, swimlaneId, trimmed);
      setQuickTitle('');
      setAddingCellKey(null);
    } finally {
      setQuickBusy(false);
    }
  }

  async function handleCreateColumnSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = newColTitle.trim();
    if (!trimmed) return;
    setStructureBusy(true);
    try {
      await onAddColumn(trimmed);
      setNewColTitle('');
      setShowAddColumn(false);
    } finally {
      setStructureBusy(false);
    }
  }

  async function handleCreateLaneSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = newLaneTitle.trim();
    if (!trimmed) return;
    setStructureBusy(true);
    try {
      await onAddSwimlane(trimmed, newLaneDesc.trim());
      setNewLaneTitle('');
      setNewLaneDesc('');
      setShowAddLane(false);
    } finally {
      setStructureBusy(false);
    }
  }

  const colCount = Math.max(columns.length, 1);
  const adminColWidth = isAdmin ? 132 : 0;
  const colMinWidth = 232;
  const colMaxWidth = 320;
  const gapPx = 14;
  const colsAreaMin = colCount * colMinWidth + Math.max(colCount - 1, 0) * gapPx;
  const colsAreaMax = colCount * colMaxWidth + Math.max(colCount - 1, 0) * gapPx;
  const matrixMinWidth =
    colsAreaMin + (isAdmin ? adminColWidth + gapPx : 0) + 48;
  const gridTemplate = `repeat(${colCount}, minmax(0, 1fr))`;

  return (
    <div className="flex-1 overflow-auto strata-scroll">
      <div
        className="w-full p-4 sm:p-6 space-y-5"
        style={{ minWidth: `${matrixMinWidth}px` }}
      >
        {/* Sticky status columns header row */}
        <div className="sticky top-0 z-20 -mx-4 sm:-mx-6 px-4 sm:px-6 bg-slate-50/95 dark:bg-[#0B1120]/95 backdrop-blur-xs pb-2.5 pt-1 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-3.5 w-full">
            <div
              className="grid gap-3.5 flex-1 min-w-0"
              style={{
                maxWidth: `${colsAreaMax}px`,
                gridTemplateColumns: gridTemplate,
              }}
            >
              {columns.map((col) => {
                const count = columnCounts.get(col.id) ?? 0;
                const overWip = col.wipLimit !== null && count > col.wipLimit;
                return (
                  <div
                    key={col.id}
                    className="min-w-0 flex items-center justify-between px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <h3 className="font-display text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {col.title}
                      </h3>
                      <span
                        className={`font-mono text-xs tabular-nums shrink-0 ${
                          overWip
                            ? 'text-red-600 dark:text-red-400 font-medium'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {count}
                        {col.wipLimit ? `/${col.wipLimit}` : ''}
                      </span>
                    </div>
                    {overWip && (
                      <span className="text-[11px] font-medium text-red-600 dark:text-red-400 whitespace-nowrap shrink-0 ml-2">
                        Over WIP
                      </span>
                    )}
                  </div>
                );
              })}
            </div>

            {isAdmin && (
              <div className="w-[132px] shrink-0">
                {showAddColumn ? (
                  <form onSubmit={handleCreateColumnSubmit} className="flex items-center gap-1">
                    <input
                      type="text"
                      autoFocus
                      value={newColTitle}
                      onChange={(e) => setNewColTitle(e.target.value)}
                      placeholder="Column name"
                      maxLength={40}
                      className="w-full min-w-0 px-2 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                    />
                    <button
                      type="submit"
                      disabled={structureBusy}
                      className="px-2 py-1.5 text-xs font-medium rounded-md bg-indigo-600 text-white hover:bg-indigo-700 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      Add
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowAddColumn(false);
                        setNewColTitle('');
                      }}
                      className="px-1.5 py-1.5 text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer shrink-0"
                    >
                      ✕
                    </button>
                  </form>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowAddColumn(true)}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-dashed border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:border-indigo-400 dark:hover:border-indigo-500 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add column</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Horizontal Swimlanes (Collapsible Project Phases) */}
        <div className="space-y-6">
          {swimlanes.map((lane) => {
            const isCollapsed = collapsedLanes[lane.id] ?? lane.isCollapsed;
            const totalInLane = laneCounts.get(lane.id) ?? 0;

            return (
              <section
                key={lane.id}
                aria-label={lane.title}
                className="space-y-2.5"
              >
                {/* Sticky left-aligned swimlane header bar */}
                <div className="flex items-center justify-between gap-4 px-1">
                  <div className="sticky left-4 sm:left-6 inline-flex items-center gap-2.5 min-w-0 max-w-[calc(100vw-4rem)]">
                    <button
                      type="button"
                      onClick={() => toggleLane(lane.id)}
                      aria-expanded={!isCollapsed}
                      className="inline-flex items-center gap-2 text-left group cursor-pointer focus-visible:outline-2 focus-visible:outline-indigo-500 rounded-md py-1 pr-2 min-w-0"
                    >
                      {isCollapsed ? (
                        <ChevronRight className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
                      )}
                      <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors truncate">
                        {lane.title}
                      </h2>
                    </button>
                    <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
                      {totalInLane} {totalInLane === 1 ? 'item' : 'items'}
                    </span>
                    {lane.description && (
                      <>
                        <span aria-hidden="true" className="text-slate-300 dark:text-slate-700 hidden md:inline shrink-0">
                          ·
                        </span>
                        <span className="text-xs text-slate-500 dark:text-slate-400 truncate max-w-md hidden md:inline">
                          {lane.description}
                        </span>
                      </>
                    )}
                  </div>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => onOpenBoardSettings('structure')}
                      className="text-xs text-slate-500 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Manage phases
                    </button>
                  )}
                </div>

                {/* Matrix Grid Cells for this Swimlane */}
                {!isCollapsed && (
                  <div className="flex items-stretch gap-3.5 w-full">
                    <div
                      className="grid gap-3.5 flex-1 min-w-0"
                      style={{
                        maxWidth: `${colsAreaMax}px`,
                        gridTemplateColumns: gridTemplate,
                      }}
                    >
                      {columns.map((col) => {
                        const cellKey = `${lane.id}::${col.id}`;
                        const cellTasks = tasksByCell.get(cellKey) ?? [];
                        const isOverCell = dropCellKey === cellKey;
                        const isAddingHere = addingCellKey === cellKey;

                        return (
                          <div
                            key={cellKey}
                            onDragOver={(e) => handleCellDragOver(e, cellKey)}
                            onDragLeave={(e) => {
                              if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                                if (dropCellKey === cellKey) {
                                  setDropCellKey(null);
                                  setDropBeforeTaskId(null);
                                }
                              }
                            }}
                            onDrop={(e) => handleCellDrop(e, col.id, lane.id)}
                            className={`min-w-0 rounded-xl p-2.5 min-h-[104px] flex flex-col gap-2.5 transition-colors border ${
                              isOverCell
                                ? 'bg-indigo-50/70 dark:bg-indigo-950/35 border-indigo-400 dark:border-indigo-500'
                                : 'bg-slate-100/70 dark:bg-slate-900/50 border-slate-200/80 dark:border-slate-800/80'
                            }`}
                          >
                            {cellTasks.map((task) => {
                              const priorityInfo = PRIORITY_META[task.priority];
                              const dueInfo = formatDueDate(task.dueDate);
                              const isBeingDragged = draggingTaskId === task.id;
                              const isDropTargetAbove =
                                isOverCell && dropBeforeTaskId === task.id && draggingTaskId !== task.id;

                              return (
                                <div key={task.id} className="relative min-w-0">
                                  {isDropTargetAbove && (
                                    <div className="h-0.5 rounded-full bg-indigo-500 mb-2" />
                                  )}
                                  <article
                                    draggable={canEdit}
                                    onDragStart={(e) => handleDragStart(e, task.id)}
                                    onDragEnd={handleDragEnd}
                                    onDragOver={(e) => handleCardDragOver(e, cellKey, task.id)}
                                    onClick={() => onSelectTask(task.id)}
                                    role="button"
                                    tabIndex={0}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter' || e.key === ' ') {
                                        e.preventDefault();
                                        onSelectTask(task.id);
                                      }
                                    }}
                                    className={`group rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3 text-left transition-all duration-150 hover:border-slate-300 dark:hover:border-slate-700 focus-visible:outline-2 focus-visible:outline-indigo-500 cursor-pointer overflow-hidden ${
                                      isBeingDragged ? 'opacity-40 scale-[0.98]' : 'opacity-100'
                                    }`}
                                  >
                                    <div className="flex items-start gap-2.5 min-w-0">
                                      {task.coverAttachmentId && (
                                        <div className="w-12 h-10 shrink-0 rounded-md overflow-hidden border border-slate-200/80 dark:border-slate-800 bg-slate-100 dark:bg-slate-800 mt-0.5">
                                          <AuthImage
                                            attachmentId={task.coverAttachmentId}
                                            alt={`${task.taskKey} attachment thumbnail`}
                                            className="w-full h-full object-cover"
                                          />
                                        </div>
                                      )}

                                      <div className="flex-1 min-w-0">
                                        <div className="flex items-start justify-between gap-1.5">
                                          <h4 className="text-sm font-medium text-slate-900 dark:text-slate-100 leading-snug group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors break-words line-clamp-2">
                                            {task.title}
                                          </h4>
                                          {canEdit && (
                                            <GripVertical
                                              aria-hidden="true"
                                              className="w-4 h-4 text-slate-400 dark:text-slate-600 opacity-0 group-hover:opacity-100 transition-opacity shrink-0 mt-0.5 cursor-grab"
                                            />
                                          )}
                                        </div>
                                      </div>
                                    </div>

                                    {/* Clean unboxed inline metadata — zero pill boxes */}
                                    <div className="mt-2.5 flex items-center justify-between gap-2 min-w-0">
                                      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400 min-w-0">
                                        <span className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                                          {task.taskKey}
                                        </span>
                                        <span aria-hidden="true">·</span>
                                        <span className={priorityInfo.textClass}>{priorityInfo.label}</span>
                                        {dueInfo && (
                                          <>
                                            <span aria-hidden="true">·</span>
                                            <span
                                              className={`tabular-nums ${
                                                dueInfo.overdue
                                                  ? 'text-red-600 dark:text-red-400 font-medium'
                                                  : ''
                                              }`}
                                            >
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
                                            <span
                                              className="inline-flex items-center gap-0.5 tabular-nums"
                                              title={`${task.commentCount} ${task.commentCount === 1 ? 'comment' : 'comments'}`}
                                            >
                                              <MessageSquare className="w-3 h-3" />
                                              {task.commentCount}
                                            </span>
                                          </>
                                        )}
                                      </div>
                                      {task.assignee && (
                                        <Avatar
                                          name={task.assignee.name}
                                          avatarUrl={task.assignee.avatarUrl}
                                          size="xs"
                                        />
                                      )}
                                    </div>
                                  </article>
                                </div>
                              );
                            })}

                            {cellTasks.length === 0 && !isAddingHere && (
                              <div className="flex-1 flex items-center justify-center py-3 text-xs text-slate-400 dark:text-slate-600 select-none">
                                {isOverCell ? 'Drop task here' : 'No items'}
                              </div>
                            )}

                            {canEdit && (
                              <div className="mt-auto pt-1">
                                {isAddingHere ? (
                                  <form
                                    onSubmit={(e) => handleQuickSubmit(e, col.id, lane.id)}
                                    className="space-y-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg p-2.5"
                                  >
                                    <input
                                      type="text"
                                      autoFocus
                                      value={quickTitle}
                                      onChange={(e) => setQuickTitle(e.target.value)}
                                      placeholder="Work item title..."
                                      maxLength={160}
                                      className="w-full text-xs bg-transparent text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
                                    />
                                    <div className="flex items-center gap-1.5">
                                      <button
                                        type="submit"
                                        disabled={quickBusy || !quickTitle.trim()}
                                        className="px-2.5 py-1 text-xs font-medium rounded-md bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                                      >
                                        {quickBusy ? 'Saving...' : 'Add task'}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setAddingCellKey(null);
                                          setQuickTitle('');
                                        }}
                                        className="px-2 py-1 text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                                      >
                                        Cancel
                                      </button>
                                    </div>
                                  </form>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setAddingCellKey(cellKey);
                                      setQuickTitle('');
                                    }}
                                    className="w-full inline-flex items-center gap-1.5 px-2 py-1.5 text-xs text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800/70 rounded-md transition-colors cursor-pointer"
                                  >
                                    <Plus className="w-3.5 h-3.5" />
                                    <span>Add task</span>
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {isAdmin && <div className="w-[132px] shrink-0" aria-hidden="true" />}
                  </div>
                )}
              </section>
            );
          })}
        </div>

        {/* Add horizontal phase swimlane control for Board Admins */}
        {isAdmin && (
          <div className="pt-2">
            {showAddLane ? (
              <form
                onSubmit={handleCreateLaneSubmit}
                className="max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3"
              >
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  New Horizontal Phase Swimlane
                </div>
                <input
                  type="text"
                  autoFocus
                  required
                  maxLength={60}
                  value={newLaneTitle}
                  onChange={(e) => setNewLaneTitle(e.target.value)}
                  placeholder="e.g., Phase 4: Post-Launch Optimization"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                />
                <input
                  type="text"
                  maxLength={240}
                  value={newLaneDesc}
                  onChange={(e) => setNewLaneDesc(e.target.value)}
                  placeholder="Short phase description (optional)"
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                />
                <div className="flex items-center gap-2">
                  <button
                    type="submit"
                    disabled={structureBusy || !newLaneTitle.trim()}
                    className="px-3.5 py-2 text-xs font-medium rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                  >
                    {structureBusy ? 'Creating...' : 'Create phase'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowAddLane(false);
                      setNewLaneTitle('');
                      setNewLaneDesc('');
                    }}
                    className="px-3 py-2 text-xs text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => setShowAddLane(true)}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium rounded-lg border border-dashed border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:border-indigo-400 dark:hover:border-indigo-500 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add horizontal phase swimlane</span>
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
