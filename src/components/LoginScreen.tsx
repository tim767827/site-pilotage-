import React, { useState } from 'react';
import { signInWithPopup } from 'firebase/auth';
import { Building2, Lock, ShieldCheck, Table2, UserPlus } from 'lucide-react';
import { auth, googleAuthProvider } from '../lib/firebase.ts';
import { RegistrationPayload } from '../lib/activityService.ts';
import { TEAM_OPTIONS, TeamId } from '../types/activity.ts';

interface LoginScreenProps {
  onPrepareRegistration: (payload: RegistrationPayload | null) => void;
}

export function LoginScreen({ onPrepareRegistration }: LoginScreenProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [fullName, setFullName] = useState('');
  const [requestedTeam, setRequestedTeam] = useState<TeamId>('tours');
  const [sector, setSector] = useState('Tours Centre');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [imgFailed, setImgFailed] = useState(false);

  const handleSelectTeam = (team: TeamId) => {
    setRequestedTeam(team);
    if (team === 'rouen' && (sector === 'Tours Centre' || !sector.trim())) {
      setSector('Rouen Centre');
    } else if (team === 'tours' && (sector === 'Rouen Centre' || !sector.trim())) {
      setSector('Tours Centre');
    }
  };

  const handleGoogleAuth = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setError(null);

    if (mode === 'register') {
      if (!fullName.trim()) {
        setError('Veuillez saisir votre nom complet avant de continuer.');
        return;
      }
      onPrepareRegistration({
        fullName: fullName.trim(),
        requestedTeam,
        sector:
          sector.trim() ||
          (requestedTeam === 'rouen' ? 'Rouen Centre' : 'Tours Centre'),
      });
    } else {
      onPrepareRegistration(null);
    }

    setLoading(true);
    try {
      await signInWithPopup(auth, googleAuthProvider);
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Connexion impossible pour le moment.';
      if (!msg.includes('popup-closed-by-user')) {
        setError(msg);
      }
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0B162C] flex flex-col lg:flex-row">
      {/* Left Architectural Showcase */}
      <div className="relative lg:w-1/2 min-h-[300px] lg:min-h-screen overflow-hidden bg-[#0F1E38] flex flex-col justify-between p-8 lg:p-12">
        {!imgFailed ? (
          <img
            src="/src/assets/images/tours_architecture_hero_1796581382250.jpg"
            alt="Façade immobilière à Tours en Val de Loire au crépuscule"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="absolute inset-0 w-full h-full object-cover"
          />
        ) : (
          <div className="absolute inset-0 bg-gradient-to-br from-[#0B162C] via-[#132547] to-[#1D355E]" />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-[#0B162C]/95 via-[#0B162C]/55 to-[#0B162C]/45" />

        <div className="relative z-10 flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-[#C9A24D] flex items-center justify-center text-[#0B162C]">
            <Building2 className="w-5 h-5" />
          </div>
          <div>
            <p className="text-white font-semibold tracking-tight text-base">
              Valoire Pilotage
            </p>
            <p className="text-[#E5C97B] text-xs">Tours & Rouen · Immobilier</p>
          </div>
        </div>

        <div className="relative z-10 max-w-lg mt-12 lg:mt-0">
          <p className="text-xs font-medium tracking-widest uppercase text-[#E5C97B] mb-3">
            Cabinet Immobilier · Équipes Tours & Rouen
          </p>
          <h1
            className="text-3xl sm:text-4xl lg:text-5xl font-semibold text-white leading-tight mb-4"
            style={{ fontFamily: 'var(--font-display)', textWrap: 'balance' }}
          >
            Pilotage d'activité quotidienne pour mandataires d'exception.
          </h1>
          <p className="text-sm sm:text-base text-slate-200 leading-relaxed max-w-md">
            Tableau de suivi interactif, gestion des missions, objectifs individuels et pilotage analytique des équipes de Tours et Rouen.
          </p>
        </div>
      </div>

      {/* Right Sign-In & Registration Panel */}
      <div className="lg:w-1/2 bg-[#F8FAFC] flex items-center justify-center p-6 sm:p-12">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-8 sm:p-10">
          {/* Segmented Login / Register Switch */}
          <div className="grid grid-cols-2 p-1 bg-slate-100 rounded-lg border border-slate-200 mb-7">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`py-2 px-3 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                mode === 'login'
                  ? 'bg-[#0B162C] text-white'
                  : 'text-slate-600 hover:text-[#0B162C]'
              }`}
            >
              Connexion
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError(null);
              }}
              className={`py-2 px-3 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                mode === 'register'
                  ? 'bg-[#0B162C] text-white'
                  : 'text-slate-600 hover:text-[#0B162C]'
              }`}
            >
              Créer un compte
            </button>
          </div>

          <div className="mb-6">
            <p className="text-xs font-medium text-[#9A7524] mb-1.5">
              {mode === 'login'
                ? 'Accès sécurisé · Espace Personnel & Direction'
                : 'Inscription Mandataire · Validation requise'}
            </p>
            <h2 className="text-2xl font-semibold text-[#0B162C] tracking-tight mb-2">
              {mode === 'login'
                ? 'Connexion à votre espace'
                : 'Rejoindre une équipe'}
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              {mode === 'login'
                ? 'Identifiez-vous avec votre compte Google professionnel pour accéder à votre espace.'
                : 'Renseignez vos informations puis associez votre compte Google. Votre équipe et votre accès seront confirmés par un administrateur.'}
            </p>
          </div>

          {error && (
            <div className="mb-5 p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
              {error}
            </div>
          )}

          {mode === 'register' ? (
            <form onSubmit={handleGoogleAuth} className="space-y-4">
              <div>
                <label
                  htmlFor="reg-fullname"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Nom et prénom
                </label>
                <input
                  id="reg-fullname"
                  type="text"
                  required
                  maxLength={100}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Ex. Camille Moreau"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-200 text-sm text-[#0B162C] focus:outline-none focus:ring-2 focus:ring-[#C9A24D]"
                />
              </div>

              <div>
                <span className="block text-xs font-medium text-slate-700 mb-1.5">
                  Équipe souhaitée
                </span>
                <div className="grid grid-cols-2 gap-2">
                  {TEAM_OPTIONS.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => handleSelectTeam(t.id)}
                      className={`py-2 px-3 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                        requestedTeam === t.id
                          ? 'bg-[#0B162C] text-[#E5C97B] border-[#0B162C]'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label
                  htmlFor="reg-sector"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Secteur d'intervention
                </label>
                <input
                  id="reg-sector"
                  type="text"
                  maxLength={80}
                  value={sector}
                  onChange={(e) => setSector(e.target.value)}
                  placeholder={
                    requestedTeam === 'rouen'
                      ? 'Ex. Rouen Centre · Rive Droite'
                      : 'Ex. Tours Centre · Prébendes'
                  }
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-200 text-sm text-[#0B162C] focus:outline-none focus:ring-2 focus:ring-[#C9A24D]"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full flex items-center justify-center gap-2.5 px-5 py-3.5 rounded-lg bg-[#0B162C] text-white text-sm font-medium hover:bg-[#162A4D] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C9A24D] transition-colors disabled:opacity-60 cursor-pointer whitespace-nowrap"
              >
                <UserPlus className="w-4 h-4 text-[#E5C97B]" />
                <span>
                  {loading
                    ? 'Création en cours...'
                    : 'Créer mon compte avec Google'}
                </span>
              </button>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => void handleGoogleAuth()}
              disabled={loading}
              className="w-full flex items-center justify-center gap-3 px-5 py-3.5 rounded-lg bg-[#0B162C] text-white text-sm font-medium hover:bg-[#162A4D] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C9A24D] focus-visible:ring-offset-2 transition-colors disabled:opacity-60 cursor-pointer whitespace-nowrap"
            >
              <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#FFFFFF"
                  d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27 3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10 5.35 0 9.25-3.67 9.25-9.09 0-1.15-.15-1.81-.15-1.81Z"
                />
              </svg>
              <span>
                {loading ? 'Connexion en cours...' : 'Continuer avec Google'}
              </span>
            </button>
          )}

          <div className="mt-8 pt-6 border-t border-slate-200 space-y-4">
            <div className="flex items-start gap-3">
              <Table2 className="w-4 h-4 text-[#9A7524] mt-0.5 shrink-0" />
              <div>
                <p className="text-xs font-semibold text-[#0B162C]">
                  Mandataires immobiliers
                </p>
                <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                  Tableau de bord personnel, missions, objectifs, actualités et grille de saisie quotidienne.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <ShieldCheck className="w-4 h-4 text-[#9A7524] mt-0.5 shrink-0" />
              <div>
                <p className="text-xs font-semibold text-[#0B162C]">
                  Validation sécurisée par la direction
                </p>
                <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                  Tout nouveau compte reste en attente de validation jusqu'à l'accord de l'administrateur.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 text-xs text-slate-400 pt-1">
              <Lock className="w-3.5 h-3.5 shrink-0" />
              <span>Cloisonnement strict garanti par règles de sécurité serveur</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
