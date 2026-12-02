import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Plus,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import React, { useState } from 'react';
import { api } from '../api';
import type { BoardDetail, BoardRole, User } from '../types';
import { Avatar } from './Avatar';

interface BoardSettingsModalProps {
  boardDetail: BoardDetail;
  allUsers: User[];
  initialTab?: 'members' | 'structure' | 'details';
  onClose: () => void;
  onRefreshBoard: () => Promise<void>;
  onBoardDeleted: () => Promise<void>;
  onToast: (message: string, tone?: 'info' | 'error') => void;
}

export function BoardSettingsModal({
  boardDetail,
  allUsers,
  initialTab = 'members',
  onClose,
  onRefreshBoard,
  onBoardDeleted,
  onToast,
}: BoardSettingsModalProps) {
  const [tab, setTab] = useState<'members' | 'structure' | 'details'>(initialTab);

  // Members state
  const memberIds = new Set(boardDetail.members.map((m) => m.userId));
  const availableUsers = allUsers.filter((u) => u.isActive && !memberIds.has(u.id));
  const [selectedUserId, setSelectedUserId] = useState(availableUsers[0]?.id ?? '');
  const [selectedRole, setSelectedRole] = useState<BoardRole>('editor');
  const [busy, setBusy] = useState(false);

  // Structure state
  const [newColumnTitle, setNewColumnTitle] = useState('');
  const [newColumnWip, setNewColumnWip] = useState('');
  const [newLaneTitle, setNewLaneTitle] = useState('');
  const [newLaneDesc, setNewLaneDesc] = useState('');
  const [editingColId, setEditingColId] = useState<string | null>(null);
  const [editingColTitle, setEditingColTitle] = useState('');
  const [editingColWip, setEditingColWip] = useState('');
  const [editingLaneId, setEditingLaneId] = useState<string | null>(null);
  const [editingLaneTitle, setEditingLaneTitle] = useState('');
  const [editingLaneDesc, setEditingLaneDesc] = useState('');

  // Details state
  const [boardTitle, setBoardTitle] = useState(boardDetail.board.title);
  const [boardDesc, setBoardDesc] = useState(boardDetail.board.description);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const boardId = boardDetail.board.id;

  async function handleAddMember(e: React.FormEvent) {
    e.preventDefault();
    const targetId = selectedUserId || availableUsers[0]?.id;
    if (!targetId) return;
    setBusy(true);
    try {
      await api.addBoardMember(boardId, targetId, selectedRole);
      await onRefreshBoard();
      setSelectedUserId('');
      onToast('Board member added');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to add member', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handleRoleChange(userId: string, role: BoardRole) {
    setBusy(true);
    try {
      await api.updateBoardMemberRole(boardId, userId, role);
      await onRefreshBoard();
      onToast('Member role updated');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to update role', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handleRemoveMember(userId: string) {
    setBusy(true);
    try {
      await api.removeBoardMember(boardId, userId);
      await onRefreshBoard();
      onToast('Member removed from board');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to remove member', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handleAddColumn(e: React.FormEvent) {
    e.preventDefault();
    if (!newColumnTitle.trim()) return;
    setBusy(true);
    try {
      const wip = newColumnWip.trim() ? Number(newColumnWip) : null;
      await api.createColumn(boardId, newColumnTitle.trim(), wip);
      setNewColumnTitle('');
      setNewColumnWip('');
      await onRefreshBoard();
      onToast('Column added');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to add column', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveColumn(columnId: string) {
    if (!editingColTitle.trim()) return;
    setBusy(true);
    try {
      const wip = editingColWip.trim() ? Number(editingColWip) : null;
      await api.updateColumn(boardId, columnId, {
        title: editingColTitle.trim(),
        wipLimit: wip,
      });
      setEditingColId(null);
      await onRefreshBoard();
      onToast('Column updated');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to update column', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handleMoveColumn(columnId: string, moveDirection: 'left' | 'right') {
    setBusy(true);
    try {
      await api.updateColumn(boardId, columnId, { moveDirection });
      await onRefreshBoard();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to reorder column', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteColumn(columnId: string) {
    setBusy(true);
    try {
      await api.deleteColumn(boardId, columnId);
      await onRefreshBoard();
      onToast('Column removed');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to remove column', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handleAddSwimlane(e: React.FormEvent) {
    e.preventDefault();
    if (!newLaneTitle.trim()) return;
    setBusy(true);
    try {
      await api.createSwimlane(boardId, newLaneTitle.trim(), newLaneDesc.trim());
      setNewLaneTitle('');
      setNewLaneDesc('');
      await onRefreshBoard();
      onToast('Phase swimlane added');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to add swimlane', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveSwimlane(swimlaneId: string) {
    if (!editingLaneTitle.trim()) return;
    setBusy(true);
    try {
      await api.updateSwimlane(boardId, swimlaneId, {
        title: editingLaneTitle.trim(),
        description: editingLaneDesc.trim(),
      });
      setEditingLaneId(null);
      await onRefreshBoard();
      onToast('Phase swimlane updated');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to update swimlane', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handleMoveSwimlane(swimlaneId: string, moveDirection: 'up' | 'down') {
    setBusy(true);
    try {
      await api.updateSwimlane(boardId, swimlaneId, { moveDirection });
      await onRefreshBoard();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to reorder swimlane', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteSwimlane(swimlaneId: string) {
    setBusy(true);
    try {
      await api.deleteSwimlane(boardId, swimlaneId);
      await onRefreshBoard();
      onToast('Phase swimlane removed');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to remove swimlane', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveDetails(e: React.FormEvent) {
    e.preventDefault();
    if (boardTitle.trim().length < 2) return;
    setBusy(true);
    try {
      await api.updateBoard(boardId, {
        title: boardTitle.trim(),
        description: boardDesc.trim(),
      });
      await onRefreshBoard();
      onToast('Board details saved');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to update board', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteBoard() {
    setBusy(true);
    try {
      await api.deleteBoard(boardId);
      onToast('Board deleted');
      await onBoardDeleted();
      onClose();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to delete board', 'error');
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
        aria-label="Board settings and access control"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[88vh] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl flex flex-col overflow-hidden"
      >
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
              Board Settings — {boardDetail.board.title}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Manage per-board access roles, status columns, and horizontal phase swimlanes.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close board settings"
            className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Modal Tab Switcher */}
        <div className="px-6 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 shrink-0">
          <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-200/70 dark:bg-slate-800">
            {[
              { id: 'members', label: 'Members & Roles' },
              { id: 'structure', label: 'Columns & Phases' },
              { id: 'details', label: 'Board Details' },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id as 'members' | 'structure' | 'details')}
                className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  tab === item.id
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        {/* Tab Body */}
        <div className="flex-1 overflow-y-auto strata-scroll p-6 space-y-6">
          {tab === 'members' && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs border border-slate-200 dark:border-slate-800 rounded-lg p-3.5 bg-slate-50/70 dark:bg-slate-950/40">
                <div>
                  <div className="font-medium text-slate-900 dark:text-slate-100">Admin</div>
                  <p className="text-slate-500 dark:text-slate-400 mt-0.5">
                    Configure columns, phases, board settings, and member access.
                  </p>
                </div>
                <div>
                  <div className="font-medium text-slate-900 dark:text-slate-100">Editor</div>
                  <p className="text-slate-500 dark:text-slate-400 mt-0.5">
                    Create, drag-and-drop, edit tasks, and upload attachments.
                  </p>
                </div>
                <div>
                  <div className="font-medium text-slate-900 dark:text-slate-100">Viewer</div>
                  <p className="text-slate-500 dark:text-slate-400 mt-0.5">
                    Read-only access to boards, list view, files, and logs.
                  </p>
                </div>
              </div>

              {availableUsers.length > 0 && (
                <form onSubmit={handleAddMember} className="flex flex-wrap items-center gap-2.5">
                  <select
                    aria-label="Select user to grant board access"
                    value={selectedUserId || availableUsers[0]?.id || ''}
                    onChange={(e) => setSelectedUserId(e.target.value)}
                    className="flex-1 min-w-[200px] px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                  >
                    {availableUsers.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name} ({u.email})
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Select board role"
                    value={selectedRole}
                    onChange={(e) => setSelectedRole(e.target.value as BoardRole)}
                    className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                  >
                    <option value="admin">Admin</option>
                    <option value="editor">Editor</option>
                    <option value="viewer">Viewer</option>
                  </select>
                  <button
                    type="submit"
                    disabled={busy}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer whitespace-nowrap disabled:opacity-50"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>Add member</span>
                  </button>
                </form>
              )}

              <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                {boardDetail.members.map((member) => (
                  <div
                    key={member.userId}
                    className="px-4 py-3 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Avatar name={member.name} avatarUrl={member.avatarUrl} size="md" />
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                          {member.name}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          {member.email}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <select
                        aria-label={`Role for ${member.name}`}
                        disabled={busy}
                        value={member.role}
                        onChange={(e) =>
                          handleRoleChange(member.userId, e.target.value as BoardRole)
                        }
                        className="px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                      >
                        <option value="admin">Admin</option>
                        <option value="editor">Editor</option>
                        <option value="viewer">Viewer</option>
                      </select>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleRemoveMember(member.userId)}
                        aria-label={`Remove ${member.name}`}
                        className="p-1.5 rounded-md text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          {tab === 'structure' && (
            <div className="space-y-8">
              {/* Status Columns Section */}
              <section className="space-y-3">
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Status Columns
                </h3>
                <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                  {boardDetail.columns.map((col, idx) => (
                    <div
                      key={col.id}
                      className="px-3.5 py-2.5 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-2"
                    >
                      {editingColId === col.id ? (
                        <div className="flex flex-wrap items-center gap-2 flex-1">
                          <input
                            type="text"
                            value={editingColTitle}
                            onChange={(e) => setEditingColTitle(e.target.value)}
                            maxLength={40}
                            className="flex-1 min-w-[140px] px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                          />
                          <input
                            type="number"
                            min={1}
                            placeholder="WIP"
                            value={editingColWip}
                            onChange={(e) => setEditingColWip(e.target.value)}
                            className="w-20 px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                          />
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleSaveColumn(col.id)}
                            className="px-2.5 py-1.5 text-xs font-medium rounded bg-indigo-600 text-white cursor-pointer"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingColId(null)}
                            className="px-2 py-1.5 text-xs text-slate-500 cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <>
                          <div className="min-w-0">
                            <span className="text-sm font-medium text-slate-900 dark:text-slate-100">
                              {col.title}
                            </span>
                            {col.wipLimit !== null && (
                              <span className="ml-2 font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                                WIP limit: {col.wipLimit}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              disabled={busy || idx === 0}
                              onClick={() => handleMoveColumn(col.id, 'left')}
                              aria-label={`Move ${col.title} left`}
                              className="p-1.5 rounded text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowLeft className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={busy || idx === boardDetail.columns.length - 1}
                              onClick={() => handleMoveColumn(col.id, 'right')}
                              aria-label={`Move ${col.title} right`}
                              className="p-1.5 rounded text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowRight className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingColId(col.id);
                                setEditingColTitle(col.title);
                                setEditingColWip(col.wipLimit ? String(col.wipLimit) : '');
                              }}
                              className="px-2 py-1 text-xs text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400 cursor-pointer"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              disabled={busy || boardDetail.columns.length <= 1}
                              onClick={() => handleDeleteColumn(col.id)}
                              aria-label={`Delete ${col.title}`}
                              className="p-1.5 rounded text-slate-400 hover:text-red-600 dark:hover:text-red-400 disabled:opacity-30 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  ))}
                </div>

                <form onSubmit={handleAddColumn} className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={newColumnTitle}
                    onChange={(e) => setNewColumnTitle(e.target.value)}
                    placeholder="New column title (e.g., QA Testing)"
                    maxLength={40}
                    className="flex-1 min-w-[180px] px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                  <input
                    type="number"
                    min={1}
                    value={newColumnWip}
                    onChange={(e) => setNewColumnWip(e.target.value)}
                    placeholder="WIP (opt.)"
                    className="w-24 px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                  <button
                    type="submit"
                    disabled={busy || !newColumnTitle.trim()}
                    className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer disabled:opacity-50 whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add</span>
                  </button>
                </form>
              </section>

              {/* Horizontal Phase Swimlanes Section */}
              <section className="space-y-3 border-t border-slate-200 dark:border-slate-800 pt-6">
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Horizontal Project Phase Swimlanes
                </h3>
                <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                  {boardDetail.swimlanes.map((lane, idx) => (
                    <div
                      key={lane.id}
                      className="px-3.5 py-2.5 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-2"
                    >
                      {editingLaneId === lane.id ? (
                        <div className="w-full space-y-2">
                          <input
                            type="text"
                            value={editingLaneTitle}
                            onChange={(e) => setEditingLaneTitle(e.target.value)}
                            maxLength={60}
                            className="w-full px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                          />
                          <input
                            type="text"
                            value={editingLaneDesc}
                            onChange={(e) => setEditingLaneDesc(e.target.value)}
                            maxLength={240}
                            placeholder="Description (optional)"
                            className="w-full px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                          />
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleSaveSwimlane(lane.id)}
                              className="px-2.5 py-1.5 text-xs font-medium rounded bg-indigo-600 text-white cursor-pointer"
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingLaneId(null)}
                              className="px-2 py-1.5 text-xs text-slate-500 cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className="min-w-0 flex-1">
                            <div className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                              {lane.title}
                            </div>
                            {lane.description && (
                              <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                                {lane.description}
                              </div>
                            )}
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              disabled={busy || idx === 0}
                              onClick={() => handleMoveSwimlane(lane.id, 'up')}
                              aria-label={`Move ${lane.title} up`}
                              className="p-1.5 rounded text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={busy || idx === boardDetail.swimlanes.length - 1}
                              onClick={() => handleMoveSwimlane(lane.id, 'down')}
                              aria-label={`Move ${lane.title} down`}
                              className="p-1.5 rounded text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingLaneId(lane.id);
                                setEditingLaneTitle(lane.title);
                                setEditingLaneDesc(lane.description);
                              }}
                              className="px-2 py-1 text-xs text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400 cursor-pointer"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              disabled={busy || boardDetail.swimlanes.length <= 1}
                              onClick={() => handleDeleteSwimlane(lane.id)}
                              aria-label={`Delete ${lane.title}`}
                              className="p-1.5 rounded text-slate-400 hover:text-red-600 dark:hover:text-red-400 disabled:opacity-30 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  ))}
                </div>

                <form onSubmit={handleAddSwimlane} className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={newLaneTitle}
                      onChange={(e) => setNewLaneTitle(e.target.value)}
                      placeholder="New phase swimlane title"
                      maxLength={60}
                      className="flex-1 min-w-[200px] px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                    />
                    <button
                      type="submit"
                      disabled={busy || !newLaneTitle.trim()}
                      className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer disabled:opacity-50 whitespace-nowrap"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add phase</span>
                    </button>
                  </div>
                  <input
                    type="text"
                    value={newLaneDesc}
                    onChange={(e) => setNewLaneDesc(e.target.value)}
                    placeholder="Optional phase summary"
                    maxLength={240}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </form>
              </section>
            </div>
          )}

          {tab === 'details' && (
            <div className="space-y-6">
              <form onSubmit={handleSaveDetails} className="space-y-4">
                <div>
                  <label
                    htmlFor="board-title-edit"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Board title
                  </label>
                  <input
                    id="board-title-edit"
                    type="text"
                    required
                    minLength={2}
                    maxLength={80}
                    value={boardTitle}
                    onChange={(e) => setBoardTitle(e.target.value)}
                    className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label
                    htmlFor="board-desc-edit"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Description
                  </label>
                  <textarea
                    id="board-desc-edit"
                    rows={3}
                    maxLength={400}
                    value={boardDesc}
                    onChange={(e) => setBoardDesc(e.target.value)}
                    className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy || boardTitle.trim().length < 2}
                  className="px-4 py-2 text-xs font-medium rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer disabled:opacity-50"
                >
                  Save board details
                </button>
              </form>

              <div className="border-t border-slate-200 dark:border-slate-800 pt-5 space-y-3">
                <h3 className="font-display text-sm font-semibold text-red-600 dark:text-red-400">
                  Delete Board
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Permanently deletes this board, all its swimlanes, tasks, uploaded attachments,
                  and board activity logs.
                </p>
                {!confirmDelete ? (
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-red-200 dark:border-red-900 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete this board</span>
                  </button>
                ) : (
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleDeleteBoard}
                      className="px-3.5 py-2 text-xs font-medium rounded-lg bg-red-600 hover:bg-red-700 text-white cursor-pointer"
                    >
                      Confirm permanent delete
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(false)}
                      className="px-3 py-2 text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
