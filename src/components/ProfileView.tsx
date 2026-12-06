import React, { useState } from 'react';
import { Building2, Check, MapPin, Shield, User } from 'lucide-react';
import { getTeamLabel, normalizeTeam, TeamUser } from '../types/activity.ts';
import { updateMyProfileFields } from '../lib/activityService.ts';

interface ProfileViewProps {
  profile: TeamUser;
}

export function ProfileView({ profile }: ProfileViewProps) {
  const [fullName, setFullName] = useState(profile.fullName);
  const [sector, setSector] = useState(profile.sector);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const teamLabel = getTeamLabel(profile.team);
  const shortTeam = getTeamLabel(profile.team, true);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim()) return;
    setSaving(true);
    setSaved(false);
    setError(null);
    try {
      await updateMyProfileFields(profile.uid, fullName, sector);
      setSaved(true);
    } catch {
      setError('Impossible de mettre à jour votre profil pour le moment.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-2xl bg-white border border-slate-200 rounded-xl p-6 sm:p-8">
      <div className="border-b border-slate-200 pb-5 mb-6">
        <h2 className="text-lg font-semibold text-[#0B162C]">
          Informations personnelles
        </h2>
        <p className="text-sm text-slate-500 mt-1">
          Vos coordonnées, votre équipe de rattachement et votre secteur d'intervention à {shortTeam}.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label
              htmlFor="profile-email"
              className="block text-xs font-medium text-slate-600 mb-1.5"
            >
              Adresse e-mail (compte Google)
            </label>
            <input
              id="profile-email"
              type="email"
              value={profile.email}
              disabled
              className="w-full px-3.5 py-2.5 rounded-lg border border-slate-200 bg-slate-50 text-sm text-slate-500 cursor-not-allowed"
            />
          </div>

          <div>
            <label
              htmlFor="profile-team"
              className="block text-xs font-medium text-slate-600 mb-1.5"
            >
              Équipe de rattachement
            </label>
            <div className="relative">
              <Building2 className="w-4 h-4 text-[#9A7524] absolute left-3.5 top-3" />
              <input
                id="profile-team"
                type="text"
                value={profile.role === 'admin' ? 'Direction · Tours & Rouen' : teamLabel}
                disabled
                className="w-full pl-10 pr-3.5 py-2.5 rounded-lg border border-slate-200 bg-slate-50 text-sm font-medium text-[#0B162C] cursor-not-allowed"
              />
            </div>
          </div>
        </div>

        <div>
          <label
            htmlFor="profile-fullname"
            className="block text-xs font-medium text-slate-700 mb-1.5"
          >
            Nom complet
          </label>
          <div className="relative">
            <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
            <input
              id="profile-fullname"
              type="text"
              required
              maxLength={100}
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full pl-10 pr-3.5 py-2.5 rounded-lg border border-slate-200 text-sm text-[#0B162C] focus:outline-none focus:ring-2 focus:ring-[#C9A24D]"
            />
          </div>
        </div>

        <div>
          <label
            htmlFor="profile-sector"
            className="block text-xs font-medium text-slate-700 mb-1.5"
          >
            Secteur d'intervention ({shortTeam} & Agglomération)
          </label>
          <div className="relative">
            <MapPin className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
            <input
              id="profile-sector"
              type="text"
              maxLength={80}
              value={sector}
              onChange={(e) => setSector(e.target.value)}
              placeholder={
                normalizeTeam(profile.team) === 'rouen'
                  ? 'Ex. Rouen Centre · Rive Droite'
                  : 'Ex. Tours Centre · Prébendes'
              }
              className="w-full pl-10 pr-3.5 py-2.5 rounded-lg border border-slate-200 text-sm text-[#0B162C] focus:outline-none focus:ring-2 focus:ring-[#C9A24D]"
            />
          </div>
        </div>

        <div className="pt-2 flex items-center justify-between gap-4 border-t border-slate-100">
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <Shield className="w-4 h-4 text-[#9A7524]" />
            <span>
              Rôle :{' '}
              <strong className="text-[#0B162C]">
                {profile.role === 'admin' ? 'Administrateur' : 'Mandataire'}
              </strong>
            </span>
          </div>

          <div className="flex items-center gap-3">
            {saved && (
              <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                <Check className="w-3.5 h-3.5" />
                Enregistré
              </span>
            )}
            {error && <span className="text-xs text-red-700">{error}</span>}
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-lg bg-[#0B162C] text-white text-sm font-medium hover:bg-[#162A4D] transition-colors disabled:opacity-60 cursor-pointer whitespace-nowrap"
            >
              {saving ? 'Enregistrement...' : 'Mettre à jour'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
