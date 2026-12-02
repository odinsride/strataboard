import {
  Download,
  FileText,
  Paperclip,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import {
  AttachmentItem,
  BoardDetail,
  TaskDetailPayload,
  TaskPriority,
  User,
  formatActionLabel,
  formatBytes,
  formatTimestamp,
} from '../types';
import { AuthImage } from './AuthImage';
import { Avatar } from './Avatar';
import { MarkdownRenderer } from './MarkdownRenderer';
import { TaskCommentsSection } from './TaskCommentsSection';

interface TaskDetailDrawerProps {
  taskId: string;
  boardDetail: BoardDetail;
  currentUser: User;
  canEdit: boolean;
  isBoardAdmin: boolean;
  onClose: () => void;
  onChanged: () => Promise<void>;
  onToast: (message: string, tone?: 'info' | 'error') => void;
}

export function TaskDetailDrawer({
  taskId,
  boardDetail,
  currentUser,
  canEdit,
  isBoardAdmin,
  onClose,
  onChanged,
  onToast,
}: TaskDetailDrawerProps) {
  const [payload, setPayload] = useState<TaskDetailPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'details' | 'comments' | 'activity'>('details');

  // Form states
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [columnId, setColumnId] = useState('');
  const [swimlaneId, setSwimlaneId] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('medium');
  const [dueDate, setDueDate] = useState('');
  const [assigneeId, setAssigneeId] = useState('');
  const [saving, setSaving] = useState(false);
  const [isEditingDescription, setIsEditingDescription] = useState(false);
  const descTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  // Attachments
  const [uploading, setUploading] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [lightboxAtt, setLightboxAtt] = useState<AttachmentItem | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Delete confirmation
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  async function loadDetail() {
    setLoading(true);
    try {
      const data = await api.getTaskDetail(taskId);
      setPayload(data);
      setTitle(data.task.title);
      setDescription(data.task.description);
      setColumnId(data.task.columnId);
      setSwimlaneId(data.task.swimlaneId);
      setPriority(data.task.priority);
      setDueDate(data.task.dueDate ?? '');
      setAssigneeId(data.task.assigneeId ?? '');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to load work item', 'error');
      onClose();
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    setIsEditingDescription(false);
    loadDetail();
  }, [taskId]);

  useEffect(() => {
    if (isEditingDescription && descTextareaRef.current) {
      const el = descTextareaRef.current;
      el.focus();
      const len = el.value.length;
      el.setSelectionRange(len, len);
    }
  }, [isEditingDescription]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        if (lightboxAtt) {
          setLightboxAtt(null);
        } else if (isEditingDescription) {
          setIsEditingDescription(false);
        } else {
          const activeTag = (document.activeElement as HTMLElement | null)?.tagName;
          if (activeTag === 'TEXTAREA' || activeTag === 'INPUT') return;
          onClose();
        }
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxAtt, isEditingDescription, onClose]);

  async function handleDescriptionBlur() {
    setIsEditingDescription(false);
    if (!canEdit || !payload) return;
    const trimmed = description.trim();
    if (trimmed === payload.task.description) return;
    try {
      await api.updateTask(taskId, { description: trimmed });
      setPayload((prev) =>
        prev ? { ...prev, task: { ...prev.task, description: trimmed } } : prev
      );
      await onChanged();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not save description', 'error');
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!canEdit || !title.trim()) return;
    setSaving(true);
    try {
      await api.updateTask(taskId, {
        title: title.trim(),
        description: description.trim(),
        columnId,
        swimlaneId,
        priority,
        dueDate: dueDate || null,
        assigneeId: assigneeId || null,
      });
      await Promise.all([loadDetail(), onChanged()]);
      onToast('Work item saved');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not save changes', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleFileUpload(file: File | undefined) {
    if (!file || !canEdit) return;
    setUploading(true);
    try {
      await api.uploadAttachment(taskId, file);
      await Promise.all([loadDetail(), onChanged()]);
      onToast(`Uploaded ${file.name}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Upload failed', 'error');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  async function handleDeleteAttachment(att: AttachmentItem) {
    if (!canEdit) return;
    try {
      await api.deleteAttachment(att.id);
      await Promise.all([loadDetail(), onChanged()]);
      onToast(`Removed ${att.originalName}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not remove attachment', 'error');
    }
  }

  async function handleDownload(att: AttachmentItem) {
    try {
      await api.downloadAttachment(att.id, att.originalName);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Download failed', 'error');
    }
  }

  async function handleDeleteTask() {
    if (!canEdit) return;
    setDeleting(true);
    try {
      await api.deleteTask(taskId);
      await onChanged();
      onToast('Work item deleted');
      onClose();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not delete task', 'error');
    } finally {
      setDeleting(false);
    }
  }

  const imageAttachments = payload?.attachments.filter((a) => a.isImage) ?? [];
  const docAttachments = payload?.attachments.filter((a) => !a.isImage) ?? [];

  return (
    <>
      <div
        className="fixed inset-0 z-40 bg-slate-950/50 backdrop-blur-[1px] flex justify-end"
        onClick={onClose}
      >
        <aside
          role="dialog"
          aria-modal="true"
          aria-label="Work item details"
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-2xl h-full bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden"
        >
          {/* Drawer Header */}
          <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <span className="font-mono text-xs font-medium tabular-nums text-indigo-600 dark:text-indigo-400">
                {payload?.task.taskKey ?? 'Loading...'}
              </span>
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                /
              </span>
              <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => setActiveTab('details')}
                  className={`px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    activeTab === 'details'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  Details & Files
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('comments')}
                  className={`px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    activeTab === 'comments'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  Comments ({payload?.comments.length ?? 0})
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('activity')}
                  className={`px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    activeTab === 'activity'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  History ({payload?.activity.length ?? 0})
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close drawer"
              className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Drawer Body */}
          {loading || !payload ? (
            <div className="p-6 space-y-4">
              <div className="h-7 w-2/3 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
              <div className="h-24 w-full rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
              <div className="grid grid-cols-2 gap-4">
                <div className="h-10 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
                <div className="h-10 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
              </div>
            </div>
          ) : activeTab === 'details' ? (
            <div className="flex-1 overflow-y-auto strata-scroll p-6 space-y-8">
              <form onSubmit={handleSave} className="space-y-5">
                <div>
                  <label
                    htmlFor="task-title"
                    className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5"
                  >
                    Title
                  </label>
                  <input
                    id="task-title"
                    type="text"
                    required
                    disabled={!canEdit}
                    maxLength={160}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-base font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:bg-slate-50 dark:disabled:bg-slate-900/60 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                  />
                </div>

                {/* Move across horizontal swimlanes & status columns cleanly (accessible non-drag control) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="task-swimlane"
                      className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5"
                    >
                      Project phase (swimlane)
                    </label>
                    <select
                      id="task-swimlane"
                      disabled={!canEdit}
                      value={swimlaneId}
                      onChange={(e) => setSwimlaneId(e.target.value)}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-75 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                    >
                      {boardDetail.swimlanes.map((lane) => (
                        <option key={lane.id} value={lane.id}>
                          {lane.title}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="task-column"
                      className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5"
                    >
                      Status column
                    </label>
                    <select
                      id="task-column"
                      disabled={!canEdit}
                      value={columnId}
                      onChange={(e) => setColumnId(e.target.value)}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-75 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                    >
                      {boardDetail.columns.map((col) => (
                        <option key={col.id} value={col.id}>
                          {col.title}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="task-priority"
                      className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5"
                    >
                      Priority
                    </label>
                    <select
                      id="task-priority"
                      disabled={!canEdit}
                      value={priority}
                      onChange={(e) => setPriority(e.target.value as TaskPriority)}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-75 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                    >
                      <option value="low">Low</option>
                      <option value="medium">Medium</option>
                      <option value="high">High</option>
                      <option value="urgent">Urgent</option>
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="task-due"
                      className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5"
                    >
                      Due date
                    </label>
                    <input
                      id="task-due"
                      type="date"
                      disabled={!canEdit}
                      value={dueDate}
                      onChange={(e) => setDueDate(e.target.value)}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-75 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label
                      htmlFor="task-assignee"
                      className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5"
                    >
                      Assignee
                    </label>
                    <select
                      id="task-assignee"
                      disabled={!canEdit}
                      value={assigneeId}
                      onChange={(e) => setAssigneeId(e.target.value)}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-75 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                    >
                      <option value="">Unassigned</option>
                      {boardDetail.members.map((m) => (
                        <option key={m.userId} value={m.userId}>
                          {m.name} ({m.email})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <label
                      htmlFor="task-description"
                      className="block text-xs font-medium text-slate-600 dark:text-slate-400"
                    >
                      Description
                    </label>
                    {canEdit && (
                      <span className="text-[11px] text-slate-400 dark:text-slate-500">
                        {isEditingDescription
                          ? 'Markdown supported · Click outside to render'
                          : 'Click to edit Markdown'}
                      </span>
                    )}
                  </div>

                  {isEditingDescription && canEdit ? (
                    <textarea
                      ref={descTextareaRef}
                      id="task-description"
                      rows={7}
                      maxLength={5000}
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      onBlur={handleDescriptionBlur}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                          e.stopPropagation();
                          descTextareaRef.current?.blur();
                        }
                      }}
                      placeholder="Write Markdown: **bold**, *italic*, headings, - [ ] checklists, `code`, or [links](https://...)"
                      className="w-full px-3.5 py-2.5 font-mono text-[13px] rounded-lg border border-indigo-400 dark:border-indigo-500 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/40 leading-relaxed"
                    />
                  ) : (
                    <div
                      id="task-description"
                      role={canEdit ? 'button' : undefined}
                      tabIndex={canEdit ? 0 : undefined}
                      aria-label={canEdit ? 'Edit Markdown description' : 'Task description'}
                      onClick={(e) => {
                        if (!canEdit) return;
                        if ((e.target as HTMLElement).closest('a')) return;
                        setIsEditingDescription(true);
                      }}
                      onKeyDown={(e) => {
                        if (!canEdit) return;
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setIsEditingDescription(true);
                        }
                      }}
                      className={`w-full min-h-[112px] px-3.5 py-3 rounded-lg border border-slate-200 dark:border-slate-700/90 bg-slate-50/70 dark:bg-slate-950/60 transition-colors ${
                        canEdit
                          ? 'hover:border-slate-300 dark:hover:border-slate-600 cursor-text focus-visible:outline-2 focus-visible:outline-indigo-500'
                          : ''
                      }`}
                    >
                      {description.trim() ? (
                        <MarkdownRenderer content={description} />
                      ) : (
                        <p className="text-sm text-slate-400 dark:text-slate-500">
                          {canEdit
                            ? 'Click to add a Markdown description (supports headings, lists, checklists, code blocks, and links)...'
                            : 'No description provided.'}
                        </p>
                      )}
                    </div>
                  )}
                </div>

                {canEdit && (
                  <div className="flex items-center justify-between gap-3 pt-1">
                    <button
                      type="submit"
                      disabled={saving || !title.trim()}
                      className="px-4 py-2 text-xs font-medium rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                    >
                      {saving ? 'Saving...' : 'Save changes'}
                    </button>

                    {!confirmDelete ? (
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(true)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete item</span>
                      </button>
                    ) : (
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-red-600 dark:text-red-400">Delete permanently?</span>
                        <button
                          type="button"
                          disabled={deleting}
                          onClick={handleDeleteTask}
                          className="px-3 py-1.5 text-xs font-medium rounded-md bg-red-600 hover:bg-red-700 text-white cursor-pointer"
                        >
                          {deleting ? 'Deleting...' : 'Confirm'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDelete(false)}
                          className="px-2 py-1.5 text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </form>

              {/* Attachments Section */}
              <div className="border-t border-slate-200 dark:border-slate-800 pt-6 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Paperclip className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                    <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Attachments
                    </h3>
                    <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                      {payload.attachments.length}
                    </span>
                  </div>
                  {canEdit && (
                    <button
                      type="button"
                      disabled={uploading}
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>{uploading ? 'Uploading...' : 'Upload file'}</span>
                    </button>
                  )}
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".jpg,.jpeg,.png,.webp,.gif,.pdf,.txt,.md,.csv,.json,.doc,.docx,.xls,.xlsx"
                    className="hidden"
                    onChange={(e) => handleFileUpload(e.target.files?.[0])}
                  />
                </div>

                {canEdit && (
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragActive(true);
                    }}
                    onDragLeave={() => setDragActive(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDragActive(false);
                      handleFileUpload(e.dataTransfer.files?.[0]);
                    }}
                    className={`rounded-lg border border-dashed px-4 py-5 text-center transition-colors ${
                      dragActive
                        ? 'border-indigo-500 bg-indigo-50/60 dark:bg-indigo-950/30'
                        : 'border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/40'
                    }`}
                  >
                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      Drop an image or document here (PNG, JPG, WebP, PDF, MD, TXT, CSV, DOCX — up to 10 MB)
                    </p>
                  </div>
                )}

                {/* Image Attachments Grid */}
                {imageAttachments.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {imageAttachments.map((att) => (
                      <div
                        key={att.id}
                        className="rounded-lg border border-slate-200 dark:border-slate-800 overflow-hidden bg-slate-50 dark:bg-slate-950"
                      >
                        <button
                          type="button"
                          onClick={() => setLightboxAtt(att)}
                          className="block w-full aspect-[16/10] overflow-hidden bg-slate-100 dark:bg-slate-800 cursor-pointer"
                        >
                          <AuthImage
                            attachmentId={att.id}
                            alt={att.originalName}
                            className="w-full h-full object-cover hover:scale-[1.02] transition-transform duration-150"
                          />
                        </button>
                        <div className="px-3 py-2.5 flex items-center justify-between gap-2 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800">
                          <div className="min-w-0">
                            <div className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                              {att.originalName}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                              {formatBytes(att.sizeBytes)} · {att.uploaderName}
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleDownload(att)}
                              aria-label={`Download ${att.originalName}`}
                              className="p-1.5 rounded text-slate-500 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              <Download className="w-3.5 h-3.5" />
                            </button>
                            {canEdit && (
                              <button
                                type="button"
                                onClick={() => handleDeleteAttachment(att)}
                                aria-label={`Delete ${att.originalName}`}
                                className="p-1.5 rounded text-slate-500 hover:text-red-600 dark:hover:text-red-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Document Attachments List */}
                {docAttachments.length > 0 && (
                  <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                    {docAttachments.map((att) => (
                      <div
                        key={att.id}
                        className="px-3.5 py-2.5 bg-white dark:bg-slate-900 flex items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <FileText className="w-4 h-4 text-slate-400 shrink-0" />
                          <div className="min-w-0">
                            <div className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                              {att.originalName}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                              {formatBytes(att.sizeBytes)} · {att.uploaderName} · {formatTimestamp(att.createdAt)}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleDownload(att)}
                            aria-label={`Download ${att.originalName}`}
                            className="p-1.5 rounded text-slate-500 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => handleDeleteAttachment(att)}
                              aria-label={`Delete ${att.originalName}`}
                              className="p-1.5 rounded text-slate-500 hover:text-red-600 dark:hover:text-red-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {payload.attachments.length === 0 && (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    No files attached to this work item yet.
                  </p>
                )}
              </div>

              {/* GitHub-style Threaded Comments & Emoji Reactions */}
              <TaskCommentsSection
                taskId={taskId}
                taskAuthorId={payload.task.createdBy}
                comments={payload.comments}
                currentUser={currentUser}
                isBoardAdmin={isBoardAdmin}
                onCommentsChange={(nextComments) =>
                  setPayload((prev) => (prev ? { ...prev, comments: nextComments } : prev))
                }
                onBoardSync={onChanged}
                onToast={onToast}
              />
            </div>
          ) : activeTab === 'comments' ? (
            <div className="flex-1 overflow-y-auto strata-scroll p-6">
              <div className="mb-4">
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  {payload.task.title}
                </h2>
              </div>
              <TaskCommentsSection
                taskId={taskId}
                taskAuthorId={payload.task.createdBy}
                comments={payload.comments}
                currentUser={currentUser}
                isBoardAdmin={isBoardAdmin}
                onCommentsChange={(nextComments) =>
                  setPayload((prev) => (prev ? { ...prev, comments: nextComments } : prev))
                }
                onBoardSync={onChanged}
                onToast={onToast}
              />
            </div>
          ) : (
            <div className="flex-1 overflow-y-auto strata-scroll p-6">
              {payload.activity.length === 0 ? (
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  No recorded activity for this work item yet.
                </p>
              ) : (
                <ol className="divide-y divide-slate-200 dark:divide-slate-800">
                  {payload.activity.map((entry) => (
                    <li key={entry.id} className="py-3.5 flex items-start gap-3">
                      <Avatar name={entry.actorName} avatarUrl={entry.actorAvatar} size="sm" />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm text-slate-800 dark:text-slate-200">
                          <span className="font-medium text-slate-900 dark:text-slate-100">
                            {entry.actorName}
                          </span>{' '}
                          — {entry.summary}
                        </p>
                        <div className="mt-1 flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                          <span>{formatActionLabel(entry.action)}</span>
                          <span aria-hidden="true">·</span>
                          <time className="font-mono tabular-nums">{formatTimestamp(entry.createdAt)}</time>
                        </div>
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          )}
        </aside>
      </div>

      {/* Image Lightbox Preview */}
      {lightboxAtt && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={lightboxAtt.originalName}
          onClick={() => setLightboxAtt(null)}
          className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-xs flex items-center justify-center p-4 sm:p-8"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-w-5xl w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden flex flex-col max-h-[90vh]"
          >
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <div className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                  {lightboxAtt.originalName}
                </div>
                <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {formatBytes(lightboxAtt.sizeBytes)} · Uploaded by {lightboxAtt.uploaderName}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => handleDownload(lightboxAtt)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download</span>
                </button>
                <button
                  type="button"
                  onClick={() => setLightboxAtt(null)}
                  aria-label="Close preview"
                  className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-auto bg-slate-950 flex items-center justify-center p-4">
              <AuthImage
                attachmentId={lightboxAtt.id}
                alt={lightboxAtt.originalName}
                className="max-h-[75vh] max-w-full object-contain rounded"
              />
            </div>
          </div>
        </div>
      )}
    </>
  );
}
