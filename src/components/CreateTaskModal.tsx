import { X } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import type { BoardDetail, TaskPriority } from '../types';
import { MarkdownRenderer } from './MarkdownRenderer';

interface CreateTaskModalProps {
  boardDetail: BoardDetail;
  onClose: () => void;
  onCreated: () => Promise<void>;
  onToast: (message: string, tone?: 'info' | 'error') => void;
}

export function CreateTaskModal({
  boardDetail,
  onClose,
  onCreated,
  onToast,
}: CreateTaskModalProps) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [isEditingDescription, setIsEditingDescription] = useState(false);
  const descTextareaRef = useRef<HTMLTextAreaElement>(null);
  const [swimlaneId, setSwimlaneId] = useState(boardDetail.swimlanes[0]?.id ?? '');
  const [columnId, setColumnId] = useState(boardDetail.columns[0]?.id ?? '');
  const [priority, setPriority] = useState<TaskPriority>('medium');
  const [dueDate, setDueDate] = useState('');
  const [assigneeId, setAssigneeId] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (isEditingDescription && descTextareaRef.current) {
      const el = descTextareaRef.current;
      el.focus();
      const len = el.value.length;
      el.setSelectionRange(len, len);
    }
  }, [isEditingDescription]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || !columnId || !swimlaneId) return;
    setBusy(true);
    try {
      const created = await api.createTask(boardDetail.board.id, {
        title: title.trim(),
        description: description.trim(),
        columnId,
        swimlaneId,
        priority,
        dueDate: dueDate || null,
        assigneeId: assigneeId || null,
      });
      onToast(`Created ${created.taskKey}`);
      await onCreated();
      onClose();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to create task', 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-[1px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Create work item"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
      >
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            New Work Item
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Title
            </label>
            <input
              type="text"
              required
              autoFocus
              maxLength={160}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Summarize the work item..."
              className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Phase swimlane
              </label>
              <select
                value={swimlaneId}
                onChange={(e) => setSwimlaneId(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                {boardDetail.swimlanes.map((lane) => (
                  <option key={lane.id} value={lane.id}>
                    {lane.title}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Status column
              </label>
              <select
                value={columnId}
                onChange={(e) => setColumnId(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                {boardDetail.columns.map((col) => (
                  <option key={col.id} value={col.id}>
                    {col.title}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Priority
              </label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as TaskPriority)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="urgent">Urgent</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Due date
              </label>
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Assignee
            </label>
            <select
              value={assigneeId}
              onChange={(e) => setAssigneeId(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            >
              <option value="">Unassigned</option>
              {boardDetail.members.map((m) => (
                <option key={m.userId} value={m.userId}>
                  {m.name} ({m.email})
                </option>
              ))}
            </select>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor={isEditingDescription ? 'create-task-description' : undefined}
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Description
              </label>
              <span className="text-[11px] text-slate-400 dark:text-slate-500">
                {isEditingDescription
                  ? 'Markdown supported — click outside to preview'
                  : 'Click to edit Markdown'}
              </span>
            </div>
            {isEditingDescription ? (
              <textarea
                ref={descTextareaRef}
                id="create-task-description"
                rows={4}
                maxLength={5000}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                onBlur={() => setIsEditingDescription(false)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.stopPropagation();
                    setIsEditingDescription(false);
                  }
                }}
                placeholder="Supports Markdown: **bold**, *italic*, `code`, - [ ] checklists, headings, links..."
                className="w-full px-3.5 py-2.5 text-sm font-mono rounded-lg border border-indigo-400 dark:border-indigo-500 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/25 resize-y leading-relaxed"
              />
            ) : (
              <div
                role="button"
                tabIndex={0}
                aria-label="Edit description in Markdown"
                onClick={(e) => {
                  if ((e.target as HTMLElement).closest('a')) return;
                  setIsEditingDescription(true);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setIsEditingDescription(true);
                  }
                }}
                className="min-h-[88px] max-h-48 overflow-y-auto w-full px-3.5 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-950/60 hover:border-slate-300 dark:hover:border-slate-600 hover:bg-white dark:hover:bg-slate-950 transition-colors cursor-text focus:outline-none focus:ring-2 focus:ring-indigo-500/25"
              >
                {description.trim() ? (
                  <MarkdownRenderer content={description} />
                ) : (
                  <p className="text-sm text-slate-400 dark:text-slate-500">
                    Click to add Markdown notes, checklists, or acceptance criteria...
                  </p>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy || !title.trim()}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              {busy ? 'Creating...' : 'Create work item'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
