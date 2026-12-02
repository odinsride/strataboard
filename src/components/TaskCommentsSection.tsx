import {
  ChevronDown,
  ChevronRight,
  CornerDownRight,
  MessageSquare,
  Pencil,
  Send,
  SmilePlus,
  Trash2,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import {
  REACTION_EMOJIS,
  ROLE_LABELS,
  TaskComment,
  User,
  formatTimestamp,
} from '../types';
import { Avatar } from './Avatar';
import { MarkdownRenderer } from './MarkdownRenderer';

interface TaskCommentsSectionProps {
  taskId: string;
  taskAuthorId?: string | null;
  comments: TaskComment[];
  currentUser: User;
  isBoardAdmin: boolean;
  onCommentsChange: (nextComments: TaskComment[]) => void;
  onBoardSync: () => Promise<void>;
  onToast: (message: string, tone?: 'info' | 'error') => void;
}

interface MarkdownComposerProps {
  value: string;
  onChange: (val: string) => void;
  onSubmit: () => void;
  onCancel?: () => void;
  placeholder: string;
  submitLabel: string;
  busy: boolean;
  autoFocus?: boolean;
  rows?: number;
  compact?: boolean;
}

function MarkdownComposer({
  value,
  onChange,
  onSubmit,
  onCancel,
  placeholder,
  submitLabel,
  busy,
  autoFocus = false,
  rows = 3,
  compact = false,
}: MarkdownComposerProps) {
  const [mode, setMode] = useState<'write' | 'preview'>('write');
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (autoFocus && mode === 'write' && textareaRef.current) {
      const el = textareaRef.current;
      el.focus();
      const len = el.value.length;
      el.setSelectionRange(len, len);
    }
  }, [autoFocus, mode]);

  return (
    <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 overflow-hidden focus-within:border-indigo-400 dark:focus-within:border-indigo-500 transition-colors">
      {/* GitHub-style Write / Preview header bar */}
      <div className="px-2.5 pt-2 flex items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/70">
        <div className="flex items-center gap-1" role="tablist" aria-label="Editor mode">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'write'}
            onClick={() => setMode('write')}
            className={`px-2.5 py-1.5 text-xs font-medium rounded-t-md border border-b-0 -mb-px transition-colors cursor-pointer ${
              mode === 'write'
                ? 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            Write
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'preview'}
            onClick={() => setMode('preview')}
            className={`px-2.5 py-1.5 text-xs font-medium rounded-t-md border border-b-0 -mb-px transition-colors cursor-pointer ${
              mode === 'preview'
                ? 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            Preview
          </button>
        </div>
        <span className="text-[11px] text-slate-400 dark:text-slate-500 pb-1.5 hidden sm:inline">
          Markdown supported
        </span>
      </div>

      {/* Body area */}
      <div className={compact ? 'p-2.5' : 'p-3'}>
        {mode === 'write' ? (
          <textarea
            ref={textareaRef}
            rows={rows}
            maxLength={5000}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && value.trim() && !busy) {
                e.preventDefault();
                onSubmit();
              } else if (e.key === 'Escape' && onCancel) {
                e.stopPropagation();
                onCancel();
              }
            }}
            placeholder={placeholder}
            className="w-full text-sm font-mono bg-transparent text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none resize-y leading-relaxed"
          />
        ) : (
          <div className="min-h-[72px] py-1">
            {value.trim() ? (
              <MarkdownRenderer content={value} />
            ) : (
              <p className="text-sm text-slate-400 dark:text-slate-500">Nothing to preview yet.</p>
            )}
          </div>
        )}
      </div>

      {/* Footer action bar */}
      <div className="px-3 py-2 border-t border-slate-100 dark:border-slate-800/80 bg-slate-50/50 dark:bg-slate-900/40 flex items-center justify-between gap-2">
        <span className="text-[11px] text-slate-400 dark:text-slate-500">
          Ctrl/⌘ + Enter to submit
        </span>
        <div className="flex items-center gap-2">
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              disabled={busy}
              className="px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 rounded-md transition-colors cursor-pointer"
            >
              Cancel
            </button>
          )}
          <button
            type="button"
            disabled={busy || !value.trim()}
            onClick={onSubmit}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-indigo-600 hover:bg-indigo-700 text-white transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            <Send className="w-3 h-3" />
            <span>{busy ? 'Saving...' : submitLabel}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

export function TaskCommentsSection({
  taskId,
  taskAuthorId,
  comments,
  currentUser,
  isBoardAdmin,
  onCommentsChange,
  onBoardSync,
  onToast,
}: TaskCommentsSectionProps) {
  const [newCommentBody, setNewCommentBody] = useState('');
  const [postingNew, setPostingNew] = useState(false);

  // Thread reply state (keyed by root comment id)
  const [activeReplyThreadId, setActiveReplyThreadId] = useState<string | null>(null);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [postingReply, setPostingReply] = useState(false);
  const [collapsedThreads, setCollapsedThreads] = useState<Record<string, boolean>>({});

  // Inline comment edit state
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  // Inline delete confirmation state
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Open emoji reaction picker popover (stores commentId)
  const [openPickerId, setOpenPickerId] = useState<string | null>(null);

  // Reset transient state when switching tasks
  useEffect(() => {
    setNewCommentBody('');
    setActiveReplyThreadId(null);
    setReplyDrafts({});
    setEditingCommentId(null);
    setConfirmDeleteId(null);
    setOpenPickerId(null);
  }, [taskId]);

  // Close reaction picker on outside click or Escape
  useEffect(() => {
    if (!openPickerId) return;
    function onDocClick(e: MouseEvent) {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-reaction-picker-root]')) return;
      setOpenPickerId(null);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpenPickerId(null);
    }
    document.addEventListener('mousedown', onDocClick);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('keydown', onKey);
    };
  }, [openPickerId]);

  // Group into root threads + ordered replies
  const { rootComments, repliesByRoot } = useMemo(() => {
    const roots: TaskComment[] = [];
    const byRoot = new Map<string, TaskComment[]>();

    for (const c of comments) {
      if (!c.parentId) {
        roots.push(c);
      } else {
        const list = byRoot.get(c.parentId) ?? [];
        list.push(c);
        byRoot.set(c.parentId, list);
      }
    }
    return { rootComments: roots, repliesByRoot: byRoot };
  }, [comments]);

  async function handlePostRootComment() {
    const trimmed = newCommentBody.trim();
    if (!trimmed) return;
    setPostingNew(true);
    try {
      const { comments: updated } = await api.createComment(taskId, trimmed, null);
      onCommentsChange(updated);
      setNewCommentBody('');
      await onBoardSync();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to post comment', 'error');
    } finally {
      setPostingNew(false);
    }
  }

  async function handlePostReply(rootId: string) {
    const draft = (replyDrafts[rootId] ?? '').trim();
    if (!draft) return;
    setPostingReply(true);
    try {
      const { comments: updated } = await api.createComment(taskId, draft, rootId);
      onCommentsChange(updated);
      setReplyDrafts((prev) => ({ ...prev, [rootId]: '' }));
      setActiveReplyThreadId(null);
      setCollapsedThreads((prev) => ({ ...prev, [rootId]: false }));
      await onBoardSync();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to post reply', 'error');
    } finally {
      setPostingReply(false);
    }
  }

  async function handleSaveEdit(commentId: string) {
    const trimmed = editDraft.trim();
    if (!trimmed) return;
    setSavingEdit(true);
    try {
      const { comments: updated } = await api.updateComment(commentId, trimmed);
      onCommentsChange(updated);
      setEditingCommentId(null);
      setEditDraft('');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to update comment', 'error');
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleDeleteComment(commentId: string) {
    setDeletingId(commentId);
    try {
      const { comments: updated } = await api.deleteComment(commentId);
      onCommentsChange(updated);
      setConfirmDeleteId(null);
      await onBoardSync();
      onToast('Comment removed');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to delete comment', 'error');
    } finally {
      setDeletingId(null);
    }
  }

  async function handleToggleReaction(commentId: string, emoji: string) {
    setOpenPickerId(null);

    // Optimistic reaction toggle
    const previousComments = comments;
    const optimistic = comments.map((c) => {
      if (c.id !== commentId) return c;
      const existing = c.reactions.find((r) => r.emoji === emoji);
      if (existing) {
        if (existing.reactedByMe) {
          const nextCount = existing.count - 1;
          const nextUsers = existing.users.filter((u) => u !== currentUser.name);
          return {
            ...c,
            reactions:
              nextCount <= 0
                ? c.reactions.filter((r) => r.emoji !== emoji)
                : c.reactions.map((r) =>
                    r.emoji === emoji
                      ? { ...r, count: nextCount, reactedByMe: false, users: nextUsers }
                      : r
                  ),
          };
        }
        return {
          ...c,
          reactions: c.reactions.map((r) =>
            r.emoji === emoji
              ? {
                  ...r,
                  count: r.count + 1,
                  reactedByMe: true,
                  users: [...r.users, currentUser.name],
                }
              : r
          ),
        };
      }
      return {
        ...c,
        reactions: [
          ...c.reactions,
          { emoji, count: 1, reactedByMe: true, users: [currentUser.name] },
        ],
      };
    });

    onCommentsChange(optimistic);

    try {
      const { comments: serverComments } = await api.toggleCommentReaction(commentId, emoji);
      onCommentsChange(serverComments);
    } catch (err) {
      onCommentsChange(previousComments);
      onToast(err instanceof Error ? err.message : 'Unable to update reaction', 'error');
    }
  }

  function openReplyTo(rootId: string, mentionName?: string) {
    setCollapsedThreads((prev) => ({ ...prev, [rootId]: false }));
    setActiveReplyThreadId(rootId);
    if (mentionName) {
      setReplyDrafts((prev) => {
        const current = prev[rootId] ?? '';
        if (current.trim().length > 0) return prev;
        return { ...prev, [rootId]: `@${mentionName} ` };
      });
    }
  }

  function renderCommentCard(comment: TaskComment, isReply: boolean, rootId: string) {
    const isAuthor = comment.authorId === currentUser.id;
    const canDelete = isAuthor || isBoardAdmin;
    const isEditing = editingCommentId === comment.id;
    const isTaskCreator = Boolean(taskAuthorId && comment.authorId === taskAuthorId);
    const pickerOpen = openPickerId === comment.id;

    return (
      <article
        key={comment.id}
        className={`rounded-lg border transition-colors ${
          isReply
            ? 'border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900/90'
            : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
        }`}
      >
        {/* Comment Header Bar (GitHub style) */}
        <div className="px-3.5 py-2 border-b border-slate-100 dark:border-slate-800/90 bg-slate-50/75 dark:bg-slate-950/60 rounded-t-lg flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0 flex-wrap">
            <Avatar
              name={comment.authorName}
              avatarUrl={comment.authorAvatar}
              size="xs"
            />
            <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
              {comment.authorName}
            </span>
            {comment.authorRole && (
              <>
                <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                  ·
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  {ROLE_LABELS[comment.authorRole]}
                </span>
              </>
            )}
            {isTaskCreator && (
              <>
                <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                  ·
                </span>
                <span className="text-[11px] font-medium text-indigo-600 dark:text-indigo-400">
                  Author
                </span>
              </>
            )}
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
              ·
            </span>
            <time
              dateTime={comment.createdAt}
              className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap"
            >
              {formatTimestamp(comment.createdAt)}
            </time>
            {comment.editedAt && (
              <span className="text-[11px] text-slate-400 dark:text-slate-500 italic">
                (edited)
              </span>
            )}
          </div>

          {/* Comment Actions */}
          <div className="flex items-center gap-0.5 shrink-0">
            {confirmDeleteId === comment.id ? (
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] text-red-600 dark:text-red-400">Delete?</span>
                <button
                  type="button"
                  disabled={deletingId === comment.id}
                  onClick={() => handleDeleteComment(comment.id)}
                  className="px-2 py-0.5 text-[11px] font-medium rounded bg-red-600 hover:bg-red-700 text-white cursor-pointer"
                >
                  {deletingId === comment.id ? '...' : 'Yes'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteId(null)}
                  className="px-1.5 py-0.5 text-[11px] text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                >
                  No
                </button>
              </div>
            ) : (
              <>
                <div className="relative" data-reaction-picker-root>
                  <button
                    type="button"
                    aria-label="Add emoji reaction"
                    aria-expanded={pickerOpen}
                    onClick={() => setOpenPickerId(pickerOpen ? null : comment.id)}
                    className="p-1.5 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                    title="React"
                  >
                    <SmilePlus className="w-3.5 h-3.5" />
                  </button>
                  {pickerOpen && (
                    <div
                      role="menu"
                      aria-label="Choose a reaction"
                      className="absolute right-0 top-full mt-1 z-30 p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg flex items-center gap-0.5"
                    >
                      {REACTION_EMOJIS.map((item) => {
                        const active = comment.reactions.some(
                          (r) => r.emoji === item.emoji && r.reactedByMe
                        );
                        return (
                          <button
                            key={item.emoji}
                            type="button"
                            role="menuitem"
                            title={item.label}
                            aria-label={`${item.label} reaction`}
                            onClick={() => handleToggleReaction(comment.id, item.emoji)}
                            className={`w-7 h-7 rounded-md flex items-center justify-center text-sm transition-colors cursor-pointer ${
                              active
                                ? 'bg-indigo-100 dark:bg-indigo-950 ring-1 ring-indigo-400 dark:ring-indigo-500'
                                : 'hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                          >
                            {item.emoji}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => openReplyTo(rootId, isReply ? comment.authorName : undefined)}
                  aria-label="Reply in thread"
                  title="Reply in thread"
                  className="p-1.5 rounded text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  <CornerDownRight className="w-3.5 h-3.5" />
                </button>

                {isAuthor && !isEditing && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingCommentId(comment.id);
                      setEditDraft(comment.body);
                    }}
                    aria-label="Edit comment"
                    title="Edit comment"
                    className="p-1.5 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                )}

                {canDelete && (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(comment.id)}
                    aria-label="Delete comment"
                    title="Delete comment"
                    className="p-1.5 rounded text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </>
            )}
          </div>
        </div>

        {/* Comment Body or Inline Edit Composer */}
        <div className="px-3.5 py-3">
          {isEditing ? (
            <MarkdownComposer
              value={editDraft}
              onChange={setEditDraft}
              onSubmit={() => handleSaveEdit(comment.id)}
              onCancel={() => {
                setEditingCommentId(null);
                setEditDraft('');
              }}
              placeholder="Edit your comment..."
              submitLabel="Update comment"
              busy={savingEdit}
              autoFocus
              rows={3}
              compact
            />
          ) : (
            <MarkdownRenderer content={comment.body} />
          )}
        </div>

        {/* Interactive Emoji Reactions Footer */}
        {!isEditing && (comment.reactions.length > 0 || !isReply) && (
          <div className="px-3.5 pb-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {comment.reactions.map((reaction) => {
                const tooltip = `${reaction.users.join(', ')} reacted with ${reaction.emoji}`;
                return (
                  <button
                    key={reaction.emoji}
                    type="button"
                    title={tooltip}
                    aria-pressed={reaction.reactedByMe}
                    aria-label={`${reaction.emoji} ${reaction.count} — ${tooltip}`}
                    onClick={() => handleToggleReaction(comment.id, reaction.emoji)}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-xs transition-colors cursor-pointer ${
                      reaction.reactedByMe
                        ? 'border-indigo-300 dark:border-indigo-500/70 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-medium'
                        : 'border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-950/60 text-slate-600 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-600 hover:bg-slate-100/80 dark:hover:bg-slate-800/70'
                    }`}
                  >
                    <span className="leading-none">{reaction.emoji}</span>
                    <span className="font-mono text-[11px] tabular-nums">{reaction.count}</span>
                  </button>
                );
              })}

              {comment.reactions.length > 0 && (
                <div className="relative" data-reaction-picker-root>
                  <button
                    type="button"
                    aria-label="Add another reaction"
                    onClick={() =>
                      setOpenPickerId(openPickerId === `inline-${comment.id}` ? null : `inline-${comment.id}`)
                    }
                    className="inline-flex items-center justify-center w-6 h-6 rounded-md border border-dashed border-slate-300 dark:border-slate-700 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:border-slate-400 dark:hover:border-slate-600 transition-colors cursor-pointer"
                    title="Add reaction"
                  >
                    <SmilePlus className="w-3.5 h-3.5" />
                  </button>
                  {openPickerId === `inline-${comment.id}` && (
                    <div
                      role="menu"
                      aria-label="Choose a reaction"
                      className="absolute left-0 bottom-full mb-1.5 z-30 p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg flex items-center gap-0.5"
                    >
                      {REACTION_EMOJIS.map((item) => {
                        const active = comment.reactions.some(
                          (r) => r.emoji === item.emoji && r.reactedByMe
                        );
                        return (
                          <button
                            key={item.emoji}
                            type="button"
                            role="menuitem"
                            title={item.label}
                            aria-label={`${item.label} reaction`}
                            onClick={() => handleToggleReaction(comment.id, item.emoji)}
                            className={`w-7 h-7 rounded-md flex items-center justify-center text-sm transition-colors cursor-pointer ${
                              active
                                ? 'bg-indigo-100 dark:bg-indigo-950 ring-1 ring-indigo-400 dark:ring-indigo-500'
                                : 'hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                          >
                            {item.emoji}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>

            {!isReply && activeReplyThreadId !== rootId && (repliesByRoot.get(rootId)?.length ?? 0) === 0 && (
              <button
                type="button"
                onClick={() => openReplyTo(rootId)}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors cursor-pointer"
              >
                <CornerDownRight className="w-3 h-3" />
                <span>Reply</span>
              </button>
            )}
          </div>
        )}
      </article>
    );
  }

  return (
    <section
      id="task-comments"
      aria-label="Comments and discussion"
      className="border-t border-slate-200 dark:border-slate-800 pt-6 space-y-5"
    >
      {/* Section Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <MessageSquare className="w-4 h-4 text-slate-500 dark:text-slate-400" />
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
            Discussion
          </h3>
          <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
            {comments.length}
          </span>
        </div>
        <span className="text-[11px] text-slate-400 dark:text-slate-500">
          Threaded replies · Emoji reactions
        </span>
      </div>

      {/* Comments Timeline */}
      {rootComments.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-200 dark:border-slate-800 px-4 py-6 text-center">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            No comments yet. Start a thread below with Markdown notes, questions, or review feedback.
          </p>
        </div>
      ) : (
        <div className="relative space-y-5">
          {/* Subtle GitHub-style vertical timeline connector */}
          {rootComments.length > 1 && (
            <div
              aria-hidden="true"
              className="absolute left-4 top-6 bottom-6 w-px bg-slate-200 dark:bg-slate-800 pointer-events-none"
            />
          )}

          {rootComments.map((root) => {
            const replies = repliesByRoot.get(root.id) ?? [];
            const isCollapsed = collapsedThreads[root.id] ?? false;
            const isReplyingHere = activeReplyThreadId === root.id;

            return (
              <div key={root.id} className="relative space-y-2.5">
                {renderCommentCard(root, false, root.id)}

                {/* Threaded Replies Container */}
                {(replies.length > 0 || isReplyingHere) && (
                  <div className="ml-4 sm:ml-6 pl-4 border-l border-slate-200 dark:border-slate-800 space-y-2.5">
                    {replies.length > 0 && (
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setCollapsedThreads((prev) => ({
                              ...prev,
                              [root.id]: !isCollapsed,
                            }))
                          }
                          aria-expanded={!isCollapsed}
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 transition-colors cursor-pointer"
                        >
                          {isCollapsed ? (
                            <ChevronRight className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5" />
                          )}
                          <span className="font-mono tabular-nums">
                            {replies.length} {replies.length === 1 ? 'reply' : 'replies'}
                          </span>
                        </button>

                        {!isReplyingHere && (
                          <button
                            type="button"
                            onClick={() => openReplyTo(root.id)}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                          >
                            <CornerDownRight className="w-3 h-3" />
                            <span>Reply in thread</span>
                          </button>
                        )}
                      </div>
                    )}

                    {!isCollapsed &&
                      replies.map((reply) => renderCommentCard(reply, true, root.id))}

                    {/* Inline Thread Reply Composer */}
                    {isReplyingHere && (
                      <div className="flex items-start gap-2.5 pt-1">
                        <div className="pt-1 hidden sm:block">
                          <Avatar
                            name={currentUser.name}
                            avatarUrl={currentUser.avatarUrl}
                            size="xs"
                          />
                        </div>
                        <div className="flex-1 min-w-0">
                          <MarkdownComposer
                            value={replyDrafts[root.id] ?? ''}
                            onChange={(val) =>
                              setReplyDrafts((prev) => ({ ...prev, [root.id]: val }))
                            }
                            onSubmit={() => handlePostReply(root.id)}
                            onCancel={() => setActiveReplyThreadId(null)}
                            placeholder={`Reply to ${root.authorName}'s thread...`}
                            submitLabel="Reply"
                            busy={postingReply}
                            autoFocus
                            rows={2}
                            compact
                          />
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* New Top-Level Comment Composer */}
      <div className="flex items-start gap-3 pt-1">
        <div className="pt-1 hidden sm:block">
          <Avatar
            name={currentUser.name}
            avatarUrl={currentUser.avatarUrl}
            size="sm"
          />
        </div>
        <div className="flex-1 min-w-0">
          <MarkdownComposer
            value={newCommentBody}
            onChange={setNewCommentBody}
            onSubmit={handlePostRootComment}
            placeholder="Add a comment... Supports Markdown, code blocks, checklists, and links."
            submitLabel="Comment"
            busy={postingNew}
            rows={3}
          />
        </div>
      </div>
    </section>
  );
}
