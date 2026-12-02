import {
  Activity,
  Columns3,
  FolderKanban,
  KeyRound,
  Layers,
  List,
  LogOut,
  Menu,
  Moon,
  Plus,
  Search,
  Settings,
  Sun,
  Users,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { api, setAuthToken } from './api';
import { ActivityLogView } from './components/ActivityLogView';
import { AuthScreen } from './components/AuthScreen';
import { Avatar } from './components/Avatar';
import { BoardMatrixView } from './components/BoardMatrixView';
import { BoardSettingsModal } from './components/BoardSettingsModal';
import { CreateBoardModal } from './components/CreateBoardModal';
import { CreateTaskModal } from './components/CreateTaskModal';
import { ListView } from './components/ListView';
import { TaskDetailDrawer } from './components/TaskDetailDrawer';
import { UserManagementView } from './components/UserManagementView';
import {
  ActivityEntry,
  BoardDetail,
  BoardSummary,
  ROLE_LABELS,
  TaskPriority,
  User,
} from './types';

type WorkspaceSection = 'board' | 'users' | 'global-activity';
type BoardSubView = 'matrix' | 'list' | 'activity';

interface ToastMessage {
  id: number;
  text: string;
  tone: 'info' | 'error';
}

function getInitialTheme(): 'light' | 'dark' {
  try {
    const saved = localStorage.getItem('strataboard-theme');
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // Ignore storage access errors
  }
  return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light';
}

export default function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(getInitialTheme);
  const [user, setUser] = useState<User | null>(null);

  // Navigation state
  const [section, setSection] = useState<WorkspaceSection>('board');
  const [boardSubView, setBoardSubView] = useState<BoardSubView>('matrix');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  // Workspace data
  const [boards, setBoards] = useState<BoardSummary[]>([]);
  const [activeBoardId, setActiveBoardId] = useState<string | null>(null);
  const [boardDetail, setBoardDetail] = useState<BoardDetail | null>(null);
  const [boardLoading, setBoardLoading] = useState(false);
  const [users, setUsers] = useState<User[]>([]);

  // Activity data
  const [boardActivity, setBoardActivity] = useState<ActivityEntry[]>([]);
  const [globalActivity, setGlobalActivity] = useState<ActivityEntry[]>([]);
  const [activityLoading, setActivityLoading] = useState(false);

  // Board toolbar filters
  const [searchQuery, setSearchQuery] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('all');
  const [assigneeFilter, setAssigneeFilter] = useState('all');

  // Overlays
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [showCreateBoard, setShowCreateBoard] = useState(false);
  const [showCreateTask, setShowCreateTask] = useState(false);
  const [boardSettingsTab, setBoardSettingsTab] = useState<'members' | 'structure' | 'details' | null>(null);
  const [showChangePassword, setShowChangePassword] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [pwBusy, setPwBusy] = useState(false);

  // Toast notifications
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const pushToast = useCallback((text: string, tone: 'info' | 'error' = 'info') => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev.slice(-3), { id, text, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3400);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');
    try {
      localStorage.setItem('strataboard-theme', theme);
    } catch {
      // Ignore storage access errors
    }
  }, [theme]);

  const loadBoards = useCallback(async (): Promise<BoardSummary[]> => {
    const { boards: list } = await api.getBoards();
    setBoards(list);
    return list;
  }, []);

  const loadUsers = useCallback(async () => {
    const { users: list } = await api.getUsers();
    setUsers(list);
  }, []);

  const loadBoardDetail = useCallback(
    async (boardId: string, silent = false) => {
      if (!silent) setBoardLoading(true);
      try {
        const detail = await api.getBoard(boardId);
        setBoardDetail(detail);
      } catch (err) {
        pushToast(err instanceof Error ? err.message : 'Unable to load board', 'error');
      } finally {
        if (!silent) setBoardLoading(false);
      }
    },
    [pushToast]
  );

  const loadBoardActivity = useCallback(async (boardId: string) => {
    setActivityLoading(true);
    try {
      const { activity } = await api.getBoardActivity(boardId);
      setBoardActivity(activity);
    } finally {
      setActivityLoading(false);
    }
  }, []);

  const loadGlobalActivity = useCallback(async () => {
    setActivityLoading(true);
    try {
      const { activity } = await api.getGlobalActivity();
      setGlobalActivity(activity);
    } finally {
      setActivityLoading(false);
    }
  }, []);

  // Bootstrap workspace data after sign-in
  useEffect(() => {
    if (!user) return;
    Promise.all([loadBoards(), loadUsers()])
      .then(([boardList]) => {
        if (boardList.length > 0) {
          setActiveBoardId((prev) =>
            prev && boardList.some((b) => b.id === prev) ? prev : boardList[0].id
          );
        } else {
          setActiveBoardId(null);
          setBoardDetail(null);
        }
      })
      .catch((err) => {
        pushToast(err instanceof Error ? err.message : 'Failed to load workspace', 'error');
      });
  }, [user, loadBoards, loadUsers, pushToast]);

  // Load selected board
  useEffect(() => {
    if (!user || !activeBoardId) return;
    loadBoardDetail(activeBoardId);
  }, [user, activeBoardId, loadBoardDetail]);

  // Load activity when viewing board activity or global activity
  useEffect(() => {
    if (!user) return;
    if (section === 'board' && boardSubView === 'activity' && activeBoardId) {
      loadBoardActivity(activeBoardId);
    } else if (section === 'global-activity') {
      loadGlobalActivity();
    }
  }, [user, section, boardSubView, activeBoardId, loadBoardActivity, loadGlobalActivity]);

  function handleAuthenticated(token: string, authedUser: User) {
    setAuthToken(token);
    setUser(authedUser);
    setSection('board');
    setBoardSubView('matrix');
  }

  async function handleLogout() {
    try {
      await api.logout();
    } catch {
      // Proceed to clear local memory session regardless
    }
    setAuthToken(null);
    setUser(null);
    setBoards([]);
    setActiveBoardId(null);
    setBoardDetail(null);
    setSelectedTaskId(null);
  }

  async function refreshCurrentBoard() {
    if (!activeBoardId) return;
    await Promise.all([loadBoardDetail(activeBoardId, true), loadBoards()]);
    if (boardSubView === 'activity') {
      await loadBoardActivity(activeBoardId);
    }
  }

  async function handleMoveTask(
    taskId: string,
    targetColumnId: string,
    targetSwimlaneId: string,
    targetPosition: number
  ) {
    if (!boardDetail) return;
    const prevDetail = boardDetail;

    // Optimistic reorder
    const moving = prevDetail.tasks.find((t) => t.id === taskId);
    if (!moving) return;

    const othersInTarget = prevDetail.tasks
      .filter(
        (t) =>
          t.id !== taskId &&
          t.columnId === targetColumnId &&
          t.swimlaneId === targetSwimlaneId
      )
      .sort((a, b) => a.position - b.position);

    const clamped = Math.max(0, Math.min(targetPosition, othersInTarget.length));
    const updatedTarget = [...othersInTarget];
    updatedTarget.splice(clamped, 0, {
      ...moving,
      columnId: targetColumnId,
      swimlaneId: targetSwimlaneId,
    });

    const targetPosMap = new Map(updatedTarget.map((t, idx) => [t.id, idx]));

    const nextTasks = prevDetail.tasks.map((t) => {
      if (t.id === taskId) {
        return {
          ...t,
          columnId: targetColumnId,
          swimlaneId: targetSwimlaneId,
          position: targetPosMap.get(taskId) ?? clamped,
        };
      }
      if (targetPosMap.has(t.id)) {
        return { ...t, position: targetPosMap.get(t.id)! };
      }
      return t;
    });

    setBoardDetail({ ...prevDetail, tasks: nextTasks });

    try {
      await api.moveTask(taskId, targetColumnId, targetSwimlaneId, clamped);
      await loadBoardDetail(prevDetail.board.id, true);
    } catch (err) {
      setBoardDetail(prevDetail);
      pushToast(err instanceof Error ? err.message : 'Unable to move task', 'error');
    }
  }

  async function handleQuickCreateTask(columnId: string, swimlaneId: string, title: string) {
    if (!activeBoardId) return;
    try {
      const created = await api.createTask(activeBoardId, { title, columnId, swimlaneId });
      pushToast(`Created ${created.taskKey}`);
      await refreshCurrentBoard();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Unable to create task', 'error');
    }
  }

  async function handleInlineUpdateTask(
    taskId: string,
    patch: { columnId?: string; swimlaneId?: string; priority?: TaskPriority }
  ) {
    try {
      await api.updateTask(taskId, patch);
      await refreshCurrentBoard();
      pushToast('Work item updated');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Update failed', 'error');
    }
  }

  async function handleAddColumn(title: string) {
    if (!activeBoardId) return;
    try {
      await api.createColumn(activeBoardId, title);
      await refreshCurrentBoard();
      pushToast(`Added column "${title}"`);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Unable to add column', 'error');
    }
  }

  async function handleAddSwimlane(title: string, description: string) {
    if (!activeBoardId) return;
    try {
      await api.createSwimlane(activeBoardId, title, description);
      await refreshCurrentBoard();
      pushToast(`Added phase "${title}"`);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Unable to add phase', 'error');
    }
  }

  if (!user) {
    return (
      <AuthScreen
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  const myBoardRole = boardDetail?.board.myRole ?? 'viewer';
  const canEditBoard = myBoardRole === 'admin' || myBoardRole === 'editor';
  const isBoardAdmin = myBoardRole === 'admin';

  const sidebarContent = (
    <div className="h-full flex flex-col bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800">
      <div className="px-4 h-14 flex items-center justify-between border-b border-slate-200 dark:border-slate-800 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-7 h-7 rounded-md bg-indigo-600 text-white inline-flex items-center justify-center shrink-0">
            <Layers className="w-4 h-4" />
          </span>
          <span className="font-display text-base font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap">
            StrataBoard
          </span>
        </div>
        <button
          type="button"
          onClick={() => setMobileNavOpen(false)}
          aria-label="Close navigation"
          className="lg:hidden p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto strata-scroll p-3 space-y-6">
        {/* Project Boards List */}
        <div>
          <div className="px-2 mb-2 flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Project Boards
            </span>
            <button
              type="button"
              onClick={() => {
                setShowCreateBoard(true);
                setMobileNavOpen(false);
              }}
              aria-label="Create project board"
              className="p-1 rounded text-slate-500 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>

          <nav className="space-y-1">
            {boards.map((b) => {
              const isSelected = section === 'board' && activeBoardId === b.id;
              return (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => {
                    setActiveBoardId(b.id);
                    setSection('board');
                    setMobileNavOpen(false);
                  }}
                  className={`w-full text-left px-2.5 py-2 rounded-lg transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                    isSelected
                      ? 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 font-medium'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <FolderKanban className="w-4 h-4 shrink-0 opacity-75" />
                    <span className="text-sm truncate">{b.title}</span>
                  </div>
                  <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                    {ROLE_LABELS[b.myRole]}
                  </span>
                </button>
              );
            })}

            {boards.length === 0 && (
              <button
                type="button"
                onClick={() => setShowCreateBoard(true)}
                className="w-full text-left px-2.5 py-2 text-xs text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
              >
                Create your first board
              </button>
            )}
          </nav>
        </div>

        {/* Workspace Management */}
        <div>
          <div className="px-2 mb-2 text-xs font-medium text-slate-500 dark:text-slate-400">
            Workspace
          </div>
          <nav className="space-y-1">
            <button
              type="button"
              onClick={() => {
                setSection('users');
                setMobileNavOpen(false);
              }}
              className={`w-full text-left px-2.5 py-2 rounded-lg transition-colors flex items-center gap-2.5 text-sm cursor-pointer ${
                section === 'users'
                  ? 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 font-medium'
                  : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
              }`}
            >
              <Users className="w-4 h-4 shrink-0 opacity-75" />
              <span className="whitespace-nowrap">Team & Access</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setSection('global-activity');
                setMobileNavOpen(false);
              }}
              className={`w-full text-left px-2.5 py-2 rounded-lg transition-colors flex items-center gap-2.5 text-sm cursor-pointer ${
                section === 'global-activity'
                  ? 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 font-medium'
                  : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
              }`}
            >
              <Activity className="w-4 h-4 shrink-0 opacity-75" />
              <span className="whitespace-nowrap">Audit Log</span>
            </button>
          </nav>
        </div>
      </div>

      {/* Signed-in user footer */}
      <div className="p-3 border-t border-slate-200 dark:border-slate-800 shrink-0">
        <div className="flex items-center justify-between gap-2 px-1.5 py-1">
          <div className="flex items-center gap-2.5 min-w-0">
            <Avatar name={user.name} avatarUrl={user.avatarUrl} size="md" />
            <div className="min-w-0">
              <div className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                {user.name}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {user.workspaceRole === 'admin' ? 'Workspace Admin' : 'Workspace Member'}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setCurrentPassword('');
                setNewPassword('');
                setShowChangePassword(true);
              }}
              title="Change password"
              aria-label="Change password"
              className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <KeyRound className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleLogout}
              title="Sign out or switch account"
              aria-label="Sign out"
              className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div className="h-screen w-screen overflow-hidden flex bg-slate-50 dark:bg-[#0B1120] text-slate-900 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 h-full">{sidebarContent}</aside>

      {/* Mobile Navigation Drawer */}
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden bg-slate-950/50 flex"
          onClick={() => setMobileNavOpen(false)}
        >
          <aside className="w-72 max-w-[85vw] h-full" onClick={(e) => e.stopPropagation()}>
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content Column */}
      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        {/* Clean 3-Zone Top Header Bar */}
        <header className="h-14 px-4 sm:px-6 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 shrink-0">
          {/* Zone 1: Menu toggle + Breadcrumb */}
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 -ml-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 min-w-0 text-sm">
              <span className="text-slate-400 dark:text-slate-500 hidden sm:inline whitespace-nowrap">
                Workspace
              </span>
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-700 hidden sm:inline">
                /
              </span>
              <h1 className="font-display font-semibold text-slate-900 dark:text-slate-100 truncate">
                {section === 'board'
                  ? boardDetail?.board.title ?? 'Boards'
                  : section === 'users'
                  ? 'Team & Access'
                  : 'Audit Log'}
              </h1>
            </div>
          </div>

          {/* Zone 2: View Switcher (only on board section) */}
          {section === 'board' && boardDetail && (
            <nav
              aria-label="Board view switcher"
              className="hidden md:inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 shrink-0"
            >
              <button
                type="button"
                onClick={() => setBoardSubView('matrix')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  boardSubView === 'matrix'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <Columns3 className="w-3.5 h-3.5" />
                <span>Swimlane Board</span>
              </button>
              <button
                type="button"
                onClick={() => setBoardSubView('list')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  boardSubView === 'list'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <List className="w-3.5 h-3.5" />
                <span>List View</span>
              </button>
              <button
                type="button"
                onClick={() => setBoardSubView('activity')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  boardSubView === 'activity'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <Activity className="w-3.5 h-3.5" />
                <span>Activity</span>
              </button>
            </nav>
          )}

          {/* Zone 3: Theme toggle + Primary Action */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            {section === 'board' && boardDetail && isBoardAdmin && (
              <button
                type="button"
                onClick={() => setBoardSettingsTab('members')}
                aria-label="Board settings and access"
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Settings className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Access & Settings</span>
              </button>
            )}

            {section === 'board' && boardDetail && canEditBoard && (
              <button
                type="button"
                onClick={() => setShowCreateTask(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>New task</span>
              </button>
            )}
          </div>
        </header>

        {/* Contextual Board Toolbar (Filters + Mobile View Switcher + Role note) */}
        {section === 'board' && boardDetail && (
          <div className="px-4 sm:px-6 py-2.5 bg-white dark:bg-slate-900/70 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0">
            {/* Mobile view switcher */}
            <div className="flex md:hidden items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setBoardSubView('matrix')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer ${
                  boardSubView === 'matrix'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Board
              </button>
              <button
                type="button"
                onClick={() => setBoardSubView('list')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer ${
                  boardSubView === 'list'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                List
              </button>
              <button
                type="button"
                onClick={() => setBoardSubView('activity')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer ${
                  boardSubView === 'activity'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Activity
              </button>
            </div>

            {/* Search & Filters (shown for Matrix & List views) */}
            {boardSubView !== 'activity' ? (
              <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-0">
                <div className="relative w-full sm:w-56">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search tasks..."
                    className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                  />
                </div>

                <select
                  aria-label="Filter by priority"
                  value={priorityFilter}
                  onChange={(e) => setPriorityFilter(e.target.value)}
                  className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300"
                >
                  <option value="all">All priorities</option>
                  <option value="urgent">Urgent</option>
                  <option value="high">High</option>
                  <option value="medium">Medium</option>
                  <option value="low">Low</option>
                </select>

                <select
                  aria-label="Filter by assignee"
                  value={assigneeFilter}
                  onChange={(e) => setAssigneeFilter(e.target.value)}
                  className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300"
                >
                  <option value="all">All assignees</option>
                  <option value="unassigned">Unassigned</option>
                  {boardDetail.members.map((m) => (
                    <option key={m.userId} value={m.userId}>
                      {m.name}
                    </option>
                  ))}
                </select>

                {(searchQuery || priorityFilter !== 'all' || assigneeFilter !== 'all') && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setPriorityFilter('all');
                      setAssigneeFilter('all');
                    }}
                    className="text-xs text-indigo-600 dark:text-indigo-400 hover:underline px-1 cursor-pointer whitespace-nowrap"
                  >
                    Clear filters
                  </button>
                )}
              </div>
            ) : (
              <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {boardDetail.board.description}
              </div>
            )}

            {/* Quiet unboxed board metadata */}
            <div className="hidden xl:flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 shrink-0 whitespace-nowrap">
              <span>Role: {ROLE_LABELS[myBoardRole]}</span>
              {!canEditBoard && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Read-only access</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{boardDetail.members.length} members</span>
            </div>
          </div>
        )}

        {/* Active Viewport Content */}
        {section === 'board' ? (
          boardLoading || !boardDetail ? (
            boards.length === 0 && !boardLoading ? (
              <div className="flex-1 flex items-center justify-center p-6">
                <div className="max-w-sm text-center space-y-3">
                  <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                    No boards available
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Create a customizable project board with status columns and horizontal phase swimlanes to get started.
                  </p>
                  <button
                    type="button"
                    onClick={() => setShowCreateBoard(true)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Create board</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex-1 p-6 grid grid-cols-1 md:grid-cols-3 gap-4">
                {[0, 1, 2].map((i) => (
                  <div
                    key={i}
                    className="h-64 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse"
                  />
                ))}
              </div>
            )
          ) : boardSubView === 'matrix' ? (
            <BoardMatrixView
              boardDetail={boardDetail}
              searchQuery={searchQuery}
              priorityFilter={priorityFilter}
              assigneeFilter={assigneeFilter}
              canEdit={canEditBoard}
              isAdmin={isBoardAdmin}
              onSelectTask={(id) => setSelectedTaskId(id)}
              onMoveTask={handleMoveTask}
              onQuickCreateTask={handleQuickCreateTask}
              onAddColumn={handleAddColumn}
              onAddSwimlane={handleAddSwimlane}
              onOpenBoardSettings={(tab = 'structure') => setBoardSettingsTab(tab)}
            />
          ) : boardSubView === 'list' ? (
            <ListView
              boardDetail={boardDetail}
              searchQuery={searchQuery}
              priorityFilter={priorityFilter}
              assigneeFilter={assigneeFilter}
              canEdit={canEditBoard}
              onSelectTask={(id) => setSelectedTaskId(id)}
              onInlineUpdateTask={handleInlineUpdateTask}
              onOpenNewTask={() => setShowCreateTask(true)}
            />
          ) : (
            <ActivityLogView
              entries={boardActivity}
              loading={activityLoading}
              title={`${boardDetail.board.title} — Activity`}
              subtitle="All task creations, cross-swimlane drag-and-drop moves, attachment uploads, and role updates on this board."
            />
          )
        ) : section === 'users' ? (
          <UserManagementView
            currentUser={user}
            users={users}
            onRefreshUsers={loadUsers}
            onToast={pushToast}
          />
        ) : (
          <ActivityLogView
            entries={globalActivity}
            loading={activityLoading}
            showBoardName
            title="Workspace Audit Log"
            subtitle="Cross-board chronological activity across every project board you can access."
          />
        )}
      </div>

      {/* Modals & Drawers */}
      {selectedTaskId && boardDetail && (
        <TaskDetailDrawer
          taskId={selectedTaskId}
          boardDetail={boardDetail}
          currentUser={user}
          canEdit={canEditBoard}
          isBoardAdmin={isBoardAdmin}
          onClose={() => setSelectedTaskId(null)}
          onChanged={refreshCurrentBoard}
          onToast={pushToast}
        />
      )}

      {showCreateBoard && (
        <CreateBoardModal
          onClose={() => setShowCreateBoard(false)}
          onCreated={async (created) => {
            await loadBoards();
            setActiveBoardId(created.id);
            setSection('board');
            setBoardSubView('matrix');
          }}
          onToast={pushToast}
        />
      )}

      {showCreateTask && boardDetail && (
        <CreateTaskModal
          boardDetail={boardDetail}
          onClose={() => setShowCreateTask(false)}
          onCreated={refreshCurrentBoard}
          onToast={pushToast}
        />
      )}

      {boardSettingsTab && boardDetail && (
        <BoardSettingsModal
          boardDetail={boardDetail}
          allUsers={users}
          initialTab={boardSettingsTab}
          onClose={() => setBoardSettingsTab(null)}
          onRefreshBoard={refreshCurrentBoard}
          onBoardDeleted={async () => {
            const nextBoards = await loadBoards();
            if (nextBoards.length > 0) setActiveBoardId(nextBoards[0].id);
            else {
              setActiveBoardId(null);
              setBoardDetail(null);
            }
          }}
          onToast={pushToast}
        />
      )}

      {showChangePassword && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/55 flex items-center justify-center p-4"
          onClick={() => setShowChangePassword(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Change your password"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Update Password
              </h2>
              <button
                type="button"
                onClick={() => setShowChangePassword(false)}
                aria-label="Close"
                className="p-1 rounded text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form
              onSubmit={async (e: React.FormEvent) => {
                e.preventDefault();
                setPwBusy(true);
                try {
                  await api.changePassword(currentPassword, newPassword);
                  pushToast('Password updated successfully');
                  setShowChangePassword(false);
                } catch (err) {
                  pushToast(err instanceof Error ? err.message : 'Unable to update password', 'error');
                } finally {
                  setPwBusy(false);
                }
              }}
              className="p-5 space-y-4"
            >
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Current password (optional for demo accounts)
                </label>
                <input
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="Enter current password"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  New password (minimum 8 characters)
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Enter new password"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowChangePassword(false)}
                  className="px-3 py-1.5 text-xs text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={pwBusy || newPassword.length < 8}
                  className="px-4 py-2 text-xs font-medium rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer disabled:opacity-50"
                >
                  {pwBusy ? 'Updating...' : 'Save password'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Subtle Toast Stack */}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm pointer-events-none"
        >
          {toasts.map((t) => (
            <div
              key={t.id}
              className={`px-4 py-2.5 rounded-lg text-xs font-medium border shadow-sm pointer-events-auto ${
                t.tone === 'error'
                  ? 'bg-red-50 dark:bg-red-950 text-red-800 dark:text-red-200 border-red-200 dark:border-red-900'
                  : 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-slate-800 dark:border-slate-200'
              }`}
            >
              {t.text}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
