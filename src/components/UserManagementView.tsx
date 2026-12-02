import { KeyRound, Plus, Shield, UserCheck, UserX, X } from 'lucide-react';
import React, { useState } from 'react';
import { api } from '../api';
import { User, WorkspaceRole, formatTimestamp } from '../types';
import { Avatar } from './Avatar';

interface UserManagementViewProps {
  currentUser: User;
  users: User[];
  onRefreshUsers: () => Promise<void>;
  onToast: (message: string, tone?: 'info' | 'error') => void;
}

export function UserManagementView({
  currentUser,
  users,
  onRefreshUsers,
  onToast,
}: UserManagementViewProps) {
  const isWorkspaceAdmin = currentUser.workspaceRole === 'admin';
  const [showAddForm, setShowAddForm] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [workspaceRole, setWorkspaceRole] = useState<WorkspaceRole>('member');
  const [resetTarget, setResetTarget] = useState<User | null>(null);
  const [resetPasswordVal, setResetPasswordVal] = useState('');
  const [busy, setBusy] = useState(false);

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api.createUser({ name: name.trim(), email: email.trim(), password, workspaceRole });
      setName('');
      setEmail('');
      setPassword('');
      setWorkspaceRole('member');
      setShowAddForm(false);
      await onRefreshUsers();
      onToast('User account created');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to create user', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleRole(user: User) {
    setBusy(true);
    try {
      const nextRole: WorkspaceRole = user.workspaceRole === 'admin' ? 'member' : 'admin';
      await api.updateUser(user.id, { workspaceRole: nextRole });
      await onRefreshUsers();
      onToast(`${user.name} is now a Workspace ${nextRole === 'admin' ? 'Admin' : 'Member'}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to update role', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleActive(user: User) {
    setBusy(true);
    try {
      await api.updateUser(user.id, { isActive: !user.isActive });
      await onRefreshUsers();
      onToast(user.isActive ? `${user.name} deactivated` : `${user.name} reactivated`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to update account status', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handleResetPassword(e: React.FormEvent) {
    e.preventDefault();
    if (!resetTarget || resetPasswordVal.length < 8) return;
    setBusy(true);
    try {
      await api.resetUserPassword(resetTarget.id, resetPasswordVal);
      onToast(`Password updated for ${resetTarget.name}`);
      setResetTarget(null);
      setResetPasswordVal('');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to reset password', 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex-1 overflow-auto strata-scroll p-4 sm:p-6">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
              Team & User Management
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Manage workspace accounts here and configure granular Admin, Editor, or Viewer access per board.
            </p>
          </div>
          {isWorkspaceAdmin && (
            <button
              type="button"
              onClick={() => setShowAddForm((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white transition-colors cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add user</span>
            </button>
          )}
        </div>

        {showAddForm && isWorkspaceAdmin && (
          <form
            onSubmit={handleCreateUser}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
          >
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Create Workspace Account
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Full name
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={80}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Taylor Brooks"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Email address
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="taylor@company.com"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Initial password (min. 8 characters)
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Temporary password"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Workspace role
                </label>
                <select
                  value={workspaceRole}
                  onChange={(e) => setWorkspaceRole(e.target.value as WorkspaceRole)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  <option value="member">Member (per-board permissions)</option>
                  <option value="admin">Workspace Admin (full access)</option>
                </select>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 text-xs font-medium rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer disabled:opacity-50"
              >
                {busy ? 'Creating...' : 'Create account'}
              </button>
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                className="px-3 py-2 text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </form>
        )}

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/80 text-xs font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-3 pl-5 pr-3">User</th>
                  <th className="py-3 px-3">Workspace tier</th>
                  <th className="py-3 px-3">Account status</th>
                  <th className="py-3 px-3">Joined</th>
                  {isWorkspaceAdmin && <th className="py-3 pl-3 pr-5 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                {users.map((u) => (
                  <tr key={u.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                    <td className="py-3 pl-5 pr-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <Avatar name={u.name} avatarUrl={u.avatarUrl} size="md" />
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                            {u.name}
                            {u.id === currentUser.id && (
                              <span className="ml-1.5 text-xs font-normal text-slate-500 dark:text-slate-400">
                                (You)
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                            {u.email}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-3 text-xs text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      {u.workspaceRole === 'admin' ? (
                        <span className="inline-flex items-center gap-1.5 font-medium text-indigo-600 dark:text-indigo-400">
                          <Shield className="w-3.5 h-3.5" />
                          Workspace Admin
                        </span>
                      ) : (
                        'Member'
                      )}
                    </td>
                    <td className="py-3 px-3 text-xs whitespace-nowrap">
                      <span
                        className={
                          u.isActive
                            ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                            : 'text-red-600 dark:text-red-400 font-medium'
                        }
                      >
                        {u.isActive ? 'Active' : 'Deactivated'}
                      </span>
                    </td>
                    <td className="py-3 px-3 font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {formatTimestamp(u.createdAt)}
                    </td>
                    {isWorkspaceAdmin && (
                      <td className="py-3 pl-3 pr-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              setResetTarget(u);
                              setResetPasswordVal('');
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50"
                          >
                            <KeyRound className="w-3.5 h-3.5" />
                            <span>Set password</span>
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleToggleRole(u)}
                            className="px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50"
                          >
                            {u.workspaceRole === 'admin' ? 'Make Member' : 'Make Admin'}
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleToggleActive(u)}
                            aria-label={u.isActive ? `Deactivate ${u.name}` : `Activate ${u.name}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50"
                          >
                            {u.isActive ? (
                              <>
                                <UserX className="w-3.5 h-3.5 text-red-500" />
                                <span>Deactivate</span>
                              </>
                            ) : (
                              <>
                                <UserCheck className="w-3.5 h-3.5 text-emerald-500" />
                                <span>Activate</span>
                              </>
                            )}
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {resetTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/55 flex items-center justify-center p-4"
          onClick={() => setResetTarget(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Set password for ${resetTarget.name}`}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Set Password — {resetTarget.name}
              </h3>
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                aria-label="Close"
                className="p-1 rounded text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleResetPassword} className="p-5 space-y-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Set a new sign-in password for <span className="font-medium text-slate-800 dark:text-slate-200">{resetTarget.email}</span>.
              </p>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  New password (minimum 8 characters)
                </label>
                <input
                  type="password"
                  required
                  autoFocus
                  minLength={8}
                  value={resetPasswordVal}
                  onChange={(e) => setResetPasswordVal(e.target.value)}
                  placeholder="Enter new password"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setResetTarget(null)}
                  className="px-3 py-1.5 text-xs text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy || resetPasswordVal.length < 8}
                  className="px-4 py-2 text-xs font-medium rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer disabled:opacity-50"
                >
                  {busy ? 'Saving...' : 'Save password'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
