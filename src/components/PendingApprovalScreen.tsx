import React from 'react';
import { Building2, Clock, LogOut, ShieldAlert } from 'lucide-react';
import { getTeamLabel, TeamUser } from '../types/activity.ts';

interface PendingApprovalScreenProps {
  profile: TeamUser;
  onSignOut: () => void;
}

export function PendingApprovalScreen({
  profile,
  onSignOut,
}: PendingApprovalScreenProps) {
  const isRejected = profile.approvalStatus === 'rejected';
  const isDisabled = profile.approvalStatus === 'approved' && !profile.active;

  return (
    <div className="min-h-screen bg-[#0B162C] flex items-center justify-center p-6">
      <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-8">
        <div className="flex items-center gap-3 pb-5 border-b border-slate-200 mb-6">
          <div className="w-10 h-10 rounded-lg bg-[#C9A24D] flex items-center justify-center text-[#0B162C]">
            <Building2 className="w-5 h-5" />
          </div>
          <div>
            <p className="text-sm font-semibold text-[#0B162C]">
              Valoire Pilotage
            </p>
            <p className="text-xs text-slate-500">Tours & Rouen · Immobilier</p>
          </div>
        </div>

        <div className="flex items-start gap-3.5 mb-5">
          <div
            className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${
              isRejected || isDisabled
                ? 'bg-red-50 text-red-700 border border-red-200'
                : 'bg-[#FAF6EC] text-[#9A7524] border border-[#E5C97B]'
            }`}
          >
            {isRejected || isDisabled ? (
              <ShieldAlert className="w-5 h-5" />
            ) : (
              <Clock className="w-5 h-5" />
            )}
          </div>
          <div>
            <h1 className="text-lg font-semibold text-[#0B162C]">
              {isRejected
                ? 'Demande non retenue'
                : isDisabled
                ? 'Compte temporairement désactivé'
                : 'En attente de validation'}
            </h1>
            <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
              {isRejected
                ? "Votre demande d'accès à l'espace de l'équipe n'a pas été validée par l'administrateur."
                : isDisabled
                ? "Votre accès a été suspendu par l'administrateur. Contactez la direction pour le réactiver."
                : "Votre inscription a bien été enregistrée. Un administrateur a été notifié et doit valider votre compte avant que vous puissiez accéder aux données de l'application."}
            </p>
          </div>
        </div>

        <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 mb-6 space-y-1.5 text-xs">
          <div className="flex justify-between gap-2">
            <span className="text-slate-500">Nom</span>
            <span className="font-medium text-[#0B162C]">{profile.fullName}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-slate-500">E-mail</span>
            <span className="font-medium text-[#0B162C] truncate">{profile.email}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-slate-500">Équipe</span>
            <span className="font-medium text-[#0B162C]">
              {getTeamLabel(profile.team)}
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-slate-500">Secteur</span>
            <span className="font-medium text-[#0B162C]">{profile.sector}</span>
          </div>
          <div className="flex justify-between gap-2 pt-1 border-t border-slate-200">
            <span className="text-slate-500">Statut</span>
            <span
              className={`font-semibold ${
                isRejected || isDisabled ? 'text-red-700' : 'text-[#9A7524]'
              }`}
            >
              {isRejected
                ? 'Refusé'
                : isDisabled
                ? 'Désactivé'
                : 'En attente de validation'}
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={onSignOut}
          className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#0B162C] text-white text-sm font-medium hover:bg-[#162A4D] transition-colors cursor-pointer"
        >
          <LogOut className="w-4 h-4" />
          <span>Se déconnecter</span>
        </button>
      </div>
    </div>
  );
}
