import React, { useMemo, useState } from 'react';
import { AlertTriangle, Megaphone, Plus, Trash2 } from 'lucide-react';
import {
  Announcement,
  AnnouncementImportance,
  getTeamFilterLabel,
  normalizeTeam,
  TeamFilter,
  TeamUser,
} from '../types/activity.ts';
import { formatFullDateFr } from '../lib/dateUtils.ts';
import {
  adminCreateAnnouncement,
  adminDeleteAnnouncement,
} from '../lib/activityService.ts';

interface AnnouncementsViewProps {
  isAdmin: boolean;
  currentUser: TeamUser;
  allUsers: TeamUser[];
  announcements: Announcement[];
  adminTeamFilter?: TeamFilter;
}

export function AnnouncementsView({
  isAdmin,
  currentUser,
  allUsers,
  announcements,
  adminTeamFilter = 'all',
}: AnnouncementsViewProps) {
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [importance, setImportance] = useState<AnnouncementImportance>('normal');
  const [targetTeam, setTargetTeam] = useState<TeamFilter>('all');
  const [publishing, setPublishing] = useState(false);

  const visibleAnnouncements = useMemo(() => {
    if (!isAdmin) {
      const myTeam = normalizeTeam(currentUser.team);
      return announcements.filter(
        (ann) => !ann.targetTeam || ann.targetTeam === 'all' || ann.targetTeam === myTeam
      );
    }
    if (adminTeamFilter === 'all') return announcements;
    return announcements.filter(
      (ann) =>
        !ann.targetTeam ||
        ann.targetTeam === 'all' ||
        ann.targetTeam === adminTeamFilter
    );
  }, [announcements, isAdmin, currentUser.team, adminTeamFilter]);

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !message.trim()) return;
    setPublishing(true);
    try {
      await adminCreateAnnouncement({
        title,
        message,
        importance,
        targetTeam,
        authorUid: currentUser.uid,
        authorName: currentUser.fullName,
        mandataires: allUsers,
      });
      setTitle('');
      setMessage('');
      setImportance('normal');
      setTargetTeam('all');
    } finally {
      setPublishing(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      {isAdmin && (
        <section className="bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex items-center gap-2.5 mb-4">
            <Megaphone className="w-4 h-4 text-[#9A7524]" />
            <div>
              <h2 className="text-base font-semibold text-[#0B162C]">
                Publier une actualité d'équipe
              </h2>
              <p className="text-xs text-slate-500">
                Diffusion ciblée vers Tours, Rouen ou les deux équipes avec notification immédiate.
              </p>
            </div>
          </div>

          <form onSubmit={handlePublish} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
              <div className="sm:col-span-2">
                <label
                  htmlFor="news-title"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Titre de l'annonce
                </label>
                <input
                  id="news-title"
                  type="text"
                  required
                  maxLength={160}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Ex. Réunion hebdomadaire d'agence · Jeudi 9h30"
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-200 text-sm text-[#0B162C] focus:outline-none focus:ring-2 focus:ring-[#C9A24D]"
                />
              </div>

              <div>
                <label
                  htmlFor="news-team"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Équipe cible
                </label>
                <select
                  id="news-team"
                  value={targetTeam}
                  onChange={(e) => setTargetTeam(e.target.value as TeamFilter)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-sm text-[#0B162C] focus:outline-none focus:ring-2 focus:ring-[#C9A24D]"
                >
                  <option value="all">Tours + Rouen</option>
                  <option value="tours">Équipe Tours</option>
                  <option value="rouen">Équipe Rouen</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="news-importance"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Importance
                </label>
                <select
                  id="news-importance"
                  value={importance}
                  onChange={(e) =>
                    setImportance(e.target.value as AnnouncementImportance)
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-sm text-[#0B162C] focus:outline-none focus:ring-2 focus:ring-[#C9A24D]"
                >
                  <option value="normal">Normale</option>
                  <option value="important">Importante</option>
                </select>
              </div>
            </div>

            <div>
              <label
                htmlFor="news-message"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Message
              </label>
              <textarea
                id="news-message"
                rows={3}
                required
                maxLength={3000}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Rédigez votre communication pour les équipes..."
                className="w-full px-3.5 py-2 rounded-lg border border-slate-200 text-sm text-[#0B162C] focus:outline-none focus:ring-2 focus:ring-[#C9A24D]"
              />
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={publishing}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#0B162C] text-white text-sm font-medium hover:bg-[#162A4D] transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
              >
                <Plus className="w-4 h-4 text-[#E5C97B]" />
                <span>
                  {publishing ? 'Publication...' : "Publier l'actualité"}
                </span>
              </button>
            </div>
          </form>
        </section>
      )}

      <section className="space-y-3">
        {visibleAnnouncements.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-400">
            Aucune actualité n'a encore été publiée.
          </div>
        ) : (
          visibleAnnouncements.map((ann) => {
            const isImportant = ann.importance === 'important';
            const audience = ann.targetTeam ?? 'all';
            return (
              <article
                key={ann.id}
                className={`rounded-xl border p-6 ${
                  isImportant
                    ? 'bg-[#FAF6EC]/70 border-[#C9A24D]'
                    : 'bg-white border-slate-200'
                }`}
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="space-y-2 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span
                        className={`inline-flex items-center gap-1 font-semibold ${
                          isImportant ? 'text-[#9A7524]' : 'text-slate-500'
                        }`}
                      >
                        {isImportant && <AlertTriangle className="w-3.5 h-3.5" />}
                        {isImportant ? 'Annonce importante' : 'Actualité'}
                      </span>
                      <span aria-hidden="true" className="text-slate-300">
                        ·
                      </span>
                      <span className="font-medium text-[#0B162C]">
                        {getTeamFilterLabel(audience)}
                      </span>
                      <span aria-hidden="true" className="text-slate-300">
                        ·
                      </span>
                      <span className="text-slate-500">
                        Publiée le {formatFullDateFr(ann.publishedDate)}
                      </span>
                      <span aria-hidden="true" className="text-slate-300">
                        ·
                      </span>
                      <span className="text-slate-500">{ann.authorName}</span>
                    </div>

                    <h3 className="text-base font-semibold text-[#0B162C]">
                      {ann.title}
                    </h3>
                    <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">
                      {ann.message}
                    </p>
                  </div>

                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => void adminDeleteAnnouncement(ann.id)}
                      title="Supprimer l'annonce"
                      className="p-2 rounded-lg border border-slate-200 bg-white text-slate-500 hover:text-red-700 hover:bg-red-50 cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </article>
            );
          })
        )}
      </section>
    </div>
  );
}
