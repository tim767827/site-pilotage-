import React, { useEffect, useRef, useState } from 'react';
import {
  Bell,
  CheckCheck,
  ClipboardList,
  Megaphone,
  Target,
  UserCheck,
} from 'lucide-react';
import { AppNotification, AppSection } from '../types/activity.ts';
import {
  markAllNotificationsRead,
  markNotificationRead,
} from '../lib/activityService.ts';

interface NotificationBellProps {
  notifications: AppNotification[];
  isAdmin: boolean;
  onNavigate: (section: AppSection) => void;
}

export function NotificationBell({
  notifications,
  isAdmin,
  onNavigate,
}: NotificationBellProps) {
  const [open, setOpen] = useState(false);
  const panelRef = useRef<HTMLDivElement | null>(null);

  const unreadCount = notifications.filter((n) => !n.read).length;

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    if (open) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [open]);

  const handleNotificationClick = async (notif: AppNotification) => {
    if (!notif.read) {
      await markNotificationRead(notif.id);
    }
    setOpen(false);

    if (notif.type === 'account_pending') {
      if (isAdmin) onNavigate('team_management');
    } else if (notif.type === 'announcement') {
      onNavigate('announcements');
    } else if (notif.type === 'mission_new' || notif.type === 'mission_updated') {
      onNavigate(isAdmin ? 'team_management' : 'agent_missions');
    } else if (notif.type === 'goal_new') {
      onNavigate(isAdmin ? 'team_management' : 'agent_home');
    }
  };

  const getIcon = (type: AppNotification['type']) => {
    if (type === 'announcement') return Megaphone;
    if (type === 'goal_new') return Target;
    if (type === 'account_pending' || type === 'account_status') return UserCheck;
    return ClipboardList;
  };

  return (
    <div className="relative" ref={panelRef}>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-label={`Notifications (${unreadCount} non lue(s))`}
        className="relative p-2 rounded-lg border border-slate-200 bg-white text-[#0B162C] hover:bg-slate-50 transition-colors cursor-pointer"
      >
        <Bell className="w-4 h-4" />
        {unreadCount > 0 && (
          <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#C9A24D] text-[#0B162C] text-[10px] font-bold font-mono tabular-nums flex items-center justify-center border border-white">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-white border border-slate-200 rounded-xl shadow-xl z-50 overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 bg-[#0B162C] text-white flex items-center justify-between gap-2">
            <div>
              <p className="text-sm font-semibold">Notifications</p>
              <p className="text-[11px] text-[#E5C97B]">
                {unreadCount} non lue(s)
              </p>
            </div>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={() => void markAllNotificationsRead(notifications)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-white/10 hover:bg-white/20 text-[11px] font-medium text-white transition-colors cursor-pointer whitespace-nowrap"
              >
                <CheckCheck className="w-3.5 h-3.5 text-[#E5C97B]" />
                <span>Tout marquer lu</span>
              </button>
            )}
          </div>

          <div className="max-h-96 overflow-y-auto divide-y divide-slate-100">
            {notifications.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400">
                Aucune notification pour le moment.
              </div>
            ) : (
              notifications.slice(0, 25).map((notif) => {
                const Icon = getIcon(notif.type);
                return (
                  <button
                    key={notif.id}
                    type="button"
                    onClick={() => void handleNotificationClick(notif)}
                    className={`w-full text-left px-4 py-3 flex items-start gap-3 hover:bg-slate-50 transition-colors cursor-pointer ${
                      notif.read ? 'bg-white' : 'bg-[#FAF6EC]/60'
                    }`}
                  >
                    <div
                      className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                        notif.read
                          ? 'bg-slate-100 text-slate-500'
                          : 'bg-[#0B162C] text-[#E5C97B]'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p
                          className={`text-xs truncate ${
                            notif.read
                              ? 'font-medium text-slate-700'
                              : 'font-semibold text-[#0B162C]'
                          }`}
                        >
                          {notif.title}
                        </p>
                        {!notif.read && (
                          <span className="text-[10px] font-semibold text-[#9A7524] shrink-0">
                            Nouveau
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5 line-clamp-2 leading-relaxed">
                        {notif.body}
                      </p>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
