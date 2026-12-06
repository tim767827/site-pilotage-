import React from 'react';
import {
  BarChart3,
  CalendarDays,
  FileCheck2,
  FileUp,
  PieChart,
  Building2,
  ClipboardList,
  FileSpreadsheet,
  Grid3X3,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Table2,
  UserCircle2,
  Users,
  X,
} from 'lucide-react';
import { AppSection, getTeamLabel, TeamUser } from '../types/activity.ts';

interface SidebarProps {
  profile: TeamUser;
  activeSection: AppSection;
  onSelectSection: (section: AppSection) => void;
  onSignOut: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  pendingCount?: number;
}

export function Sidebar({
  profile,
  activeSection,
  onSelectSection,
  onSignOut,
  mobileOpen,
  onCloseMobile,
  pendingCount = 0,
}: SidebarProps) {
  const isAdmin = profile.role === 'admin';

  const navItems: Array<{
    id: AppSection;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    count?: number;
  }> = isAdmin
    ? [
        { id: 'overview', label: 'Vue Globale', icon: BarChart3 },
        {
          id: 'team_management',
          label: "Gestion de l'équipe",
          icon: Users,
          count: pendingCount,
        },
        { id: 'matrix', label: 'Tableau Équipe', icon: Grid3X3 },
        { id: 'spreadsheet', label: 'Saisie Individuelle', icon: Table2 },
        { id: 'rdv_dashboard', label: 'Pilotage RDV & R2', icon: PieChart },
        { id: 'rdv_agenda', label: 'Agenda et suivi des RDV', icon: CalendarDays },
        { id: 'r2_tracking', label: 'Suivi des R2', icon: FileCheck2 },
        { id: 'rdv_imports', label: 'Imports Excel RDV', icon: FileUp },
        { id: 'announcements', label: 'Actualités', icon: Megaphone },
        { id: 'team_exports', label: 'Exports Excel', icon: FileSpreadsheet },
        { id: 'profile', label: 'Mon Profil', icon: UserCircle2 },
      ]
    : [
        { id: 'agent_home', label: 'Mon Espace', icon: LayoutDashboard },
        { id: 'rdv_agenda', label: 'Agenda et suivi des RDV', icon: CalendarDays },
        { id: 'r2_tracking', label: 'Suivi des R2', icon: FileCheck2 },
        { id: 'spreadsheet', label: 'Mon Tableau', icon: Table2 },
        { id: 'agent_missions', label: 'Mes Missions', icon: ClipboardList },
        { id: 'announcements', label: 'Actualités', icon: Megaphone },
        { id: 'profile', label: 'Mon Profil', icon: UserCircle2 },
      ];

  const handleSelect = (id: AppSection) => {
    onSelectSection(id);
    onCloseMobile();
  };

  const sidebarContent = (
    <div className="flex flex-col h-full bg-[#0B162C] text-white w-64 select-none">
      {/* Brand Header */}
      <div className="px-6 py-6 border-b border-white/10 flex items-center justify-between">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-lg bg-[#C9A24D] flex items-center justify-center text-[#0B162C] shrink-0">
            <Building2 className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="font-semibold text-sm tracking-tight text-white truncate">
              Valoire Pilotage
            </p>
            <p className="text-xs text-[#E5C97B] truncate">
              {isAdmin ? 'Tours & Rouen' : `${getTeamLabel(profile.team, true)} · Immobilier`}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Fermer le menu"
          className="lg:hidden p-1.5 rounded-md text-slate-300 hover:text-white hover:bg-white/10"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Navigation Links */}
      <nav className="flex-1 px-3 py-5 space-y-1 overflow-y-auto">
        <p className="px-3 pb-2 text-xs font-medium text-slate-400">
          {isAdmin ? 'Direction & Pilotage' : 'Espace Mandataire'}
        </p>
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelect(item.id)}
              className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                active
                  ? 'bg-[#162A4D] text-[#E5C97B]'
                  : 'text-slate-300 hover:text-white hover:bg-white/5'
              }`}
            >
              <span className="flex items-center gap-3 min-w-0">
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    active ? 'text-[#C9A24D]' : 'text-slate-400'
                  }`}
                />
                <span className="truncate">{item.label}</span>
              </span>
              {item.count !== undefined && item.count > 0 && (
                <span className="text-xs font-mono tabular-nums font-semibold text-[#E5C97B] shrink-0">
                  ({item.count})
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Account Footer */}
      <div className="p-4 border-t border-white/10">
        <div className="px-2 py-2 mb-2">
          <p className="text-sm font-medium text-white truncate">
            {profile.fullName}
          </p>
          <div className="flex items-center gap-1.5 text-xs text-slate-400 mt-0.5 truncate">
            <span>
              {isAdmin
                ? 'Administrateur'
                : `${getTeamLabel(profile.team, true)}`}
            </span>
            <span aria-hidden="true">·</span>
            <span className="truncate">{profile.sector}</span>
          </div>
        </div>
        <button
          type="button"
          onClick={onSignOut}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer whitespace-nowrap"
        >
          <LogOut className="w-4 h-4 shrink-0" />
          <span>Déconnexion</span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:flex lg:shrink-0 border-r border-[#0B162C]">
        {sidebarContent}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-[#0B162C]/60 backdrop-blur-xs"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 flex h-full shadow-2xl">
            {sidebarContent}
          </aside>
        </div>
      )}
    </>
  );
}
