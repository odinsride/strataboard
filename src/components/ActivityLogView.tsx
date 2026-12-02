import { Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  ActivityEntry,
  formatActionLabel,
  formatTimestamp,
} from '../types';
import { Avatar } from './Avatar';

interface ActivityLogViewProps {
  entries: ActivityEntry[];
  loading: boolean;
  showBoardName?: boolean;
  title?: string;
  subtitle?: string;
}

type CategoryFilter = 'all' | 'tasks' | 'moves' | 'files' | 'access';

function matchesCategory(action: string, cat: CategoryFilter): boolean {
  if (cat === 'all') return true;
  if (cat === 'moves') return action === 'task.moved';
  if (cat === 'tasks') return action.startsWith('task.');
  if (cat === 'files') return action.startsWith('attachment.');
  if (cat === 'access') {
    return (
      action.startsWith('member.') ||
      action.startsWith('board.') ||
      action.startsWith('column.') ||
      action.startsWith('swimlane.')
    );
  }
  return true;
}

export function ActivityLogView({
  entries,
  loading,
  showBoardName = false,
  title = 'Activity Log',
  subtitle = 'Chronological audit trail of work item moves, uploads, structure updates, and access changes.',
}: ActivityLogViewProps) {
  const [category, setCategory] = useState<CategoryFilter>('all');
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return entries.filter((entry) => {
      if (!matchesCategory(entry.action, category)) return false;
      if (q) {
        const hay = `${entry.actorName} ${entry.summary} ${entry.boardTitle ?? ''} ${entry.action}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [entries, category, query]);

  const categories: Array<{ id: CategoryFilter; label: string }> = [
    { id: 'all', label: 'All' },
    { id: 'moves', label: 'Moves' },
    { id: 'tasks', label: 'Tasks' },
    { id: 'files', label: 'Attachments' },
    { id: 'access', label: 'Access & Structure' },
  ];

  return (
    <div className="flex-1 overflow-auto strata-scroll p-4 sm:p-6">
      <div className="max-w-5xl mx-auto space-y-5">
        <div>
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
            {title}
          </h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-x-auto max-w-full">
            {categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategory(cat.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  category === cat.id
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter activity..."
              className="w-full pl-8 pr-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
            />
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          {loading ? (
            <div className="p-6 space-y-4">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="h-10 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <div className="py-12 px-6 text-center text-sm text-slate-500 dark:text-slate-400">
              No activity entries match your current filter.
            </div>
          ) : (
            <ol className="divide-y divide-slate-200 dark:divide-slate-800">
              {filtered.map((entry) => (
                <li
                  key={entry.id}
                  className="px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <Avatar name={entry.actorName} avatarUrl={entry.actorAvatar} size="sm" />
                    <div className="min-w-0">
                      <p className="text-sm text-slate-800 dark:text-slate-200 leading-snug">
                        <span className="font-medium text-slate-900 dark:text-slate-100">
                          {entry.actorName}
                        </span>{' '}
                        — {entry.summary}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-x-1.5 text-xs text-slate-500 dark:text-slate-400">
                        <span>{formatActionLabel(entry.action)}</span>
                        {showBoardName && entry.boardTitle && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-indigo-600 dark:text-indigo-400">
                              {entry.boardTitle}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                  <time className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap sm:text-right pl-9 sm:pl-0">
                    {formatTimestamp(entry.createdAt)}
                  </time>
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>
    </div>
  );
}
