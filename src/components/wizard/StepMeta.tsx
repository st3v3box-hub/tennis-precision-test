import React, { useState, useMemo } from 'react';
import type { WizardState, WizardPlayerData, TestType } from '../../types';
import type { PlayerProfile } from '../../types';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { ConditionsPicker } from './ConditionsPicker';
import { similarProfiles, profileName, normName, byRegistryName, splitName, joinName } from '../../lib/playerMatch';
import { PlayerNameFields } from '../player/PlayerNameFields';
import {
  CATEGORY_OPTIONS, MODULE_STEP_ORDER, MODULE_LABELS, DEFAULT_MODULES, MODULE_SERIES, EXCLUSIVE_WITH, MODULE_OPTIONS, MODULE_FAMILY,
  FAMILY_META, FAMILY_ORDER, isOptionModule, moduleOption, type OptionModule,
} from '../../lib/protocol';
import { useAppData } from '../../contexts/AppDataContext';
import { ZonePicker } from '../zones/ZonePicker';

const MODULE_HINT: Partial<Record<TestType, string>> = {
  groundstrokes: 'Alterna una serie di dritto e una di rovescio incrociati',
  forehand: '20 serie solo di dritto',
  backhand: '20 serie solo di rovescio',
  insideout: 'Gira intorno al rovescio e colpisce di dritto',
  slice: 'Back di dritto o di rovescio, incrociato o lungolinea',
  putaway: 'Palla corta e alta da chiudere di dritto',
  combined: 'Lungolinea e diagonale alternati',
  return: 'Destra e sinistra alternate, solo da destra o solo da sinistra',
  serve: '1ª da destra e 2ª da sinistra, con la striscia',
  volley: 'Dritto e rovescio alternati, solo dritto o solo rovescio',
  approach: 'Attacco e volée a coppie, dritto e rovescio alternati',
  smash_volo: 'Smash al volo da pallonetto',
  smash_rimbalzo: 'Smash dopo il rimbalzo',
  dropshot: 'Nel quadrato vicino alla rete, dritto e rovescio alternati',
};

interface Props {
  state: WizardState;
  update: (patch: Partial<WizardState>) => void;
  updatePlayer: (idx: number, patch: Partial<WizardPlayerData>) => void;
  setPlayerCount: (count: 1 | 2 | 3 | 4) => void;
  onNext: () => void;
}

export const StepMeta: React.FC<Props> = ({ state, update, updatePlayer, setPlayerCount, onNext }) => {
  const [pickerOpenIdx, setPickerOpenIdx] = useState<number | null>(null);
  const [pickerSearch, setPickerSearch] = useState('');
  const { players: profiles, settings } = useAppData();

  // A linked profile, or a new player with both name and surname
  const nameOk = (p: WizardPlayerData) => (p.profileId
    ? p.name.trim().length > 0
    : !!(p.firstName ?? splitName(p.name).firstName).trim() && !!(p.lastName ?? splitName(p.name).lastName).trim());
  const canContinue =
    state.players.every(nameOk) &&
    state.date.length > 0 &&
    state.coach.trim().length > 0 &&
    state.selectedModules.length > 0;

  // `single` kept for readability of the module list below
  const toggleModule = (m: TestType) => {
    const current = state.selectedModules;
    if (current.includes(m)) {
      update({ selectedModules: current.filter(x => x !== m) });
    } else {
      // Groundstrokes alternating and single-stroke modules exclude each other
      const blocked = EXCLUSIVE_WITH[m] ?? [];
      update({ selectedModules: [...current.filter(x => !blocked.includes(x)), m] });
    }
  };

  const setOption = (m: OptionModule, id: string) =>
    update({ strokeDirections: { ...state.strokeDirections, [m]: id } });

  const linkProfile = (playerIdx: number, profile: PlayerProfile) => {
    updatePlayer(playerIdx, {
      profileId: profile.id,
      name: `${profile.firstName} ${profile.lastName}`.trim(),
      dateOfBirth: profile.dateOfBirth || undefined,
    });
    setPickerOpenIdx(null);
    setPickerSearch('');
  };

  const unlinkProfile = (playerIdx: number) => {
    const p = state.players[playerIdx];
    updatePlayer(playerIdx, { profileId: undefined, ...splitName(p.name) });
  };

  const setNames = (playerIdx: number, firstName: string, lastName: string) =>
    updatePlayer(playerIdx, { firstName, lastName, name: joinName(firstName, lastName) });

  const canChallenge = state.playerCount >= 2;

  const getCardTitle = (idx: number): string => {
    if (state.challengeMode === '1v1') {
      return idx === 0 ? '🔴 Giocatore A' : '🔵 Giocatore B';
    }
    if (state.challengeMode === '2v2') {
      const labels = ['🔴 Team 1 · P1', '🔴 Team 1 · P2', '🔵 Team 2 · P1', '🔵 Team 2 · P2'];
      return labels[idx] ?? `Giocatore ${idx + 1}`;
    }
    if (state.challengeMode === 'ffa') {
      return `⚔️ Giocatore ${idx + 1}`;
    }
    return state.playerCount > 1 ? `Giocatore ${idx + 1}` : 'Dati Giocatore';
  };

  // Alphabetical by surname, as in the registry
  const filteredProfiles = useMemo(() => {
    const q = normName(pickerSearch);
    return profiles
      .filter(p => !q || normName(`${p.firstName} ${p.lastName}`).includes(q) || normName(`${p.lastName} ${p.firstName}`).includes(q) ||
        normName(p.club ?? '').includes(q))
      .sort(byRegistryName);
  }, [profiles, pickerSearch]);

  return (
    <div className="space-y-4">
      {/* Player count */}
      <Card title="Numero di Giocatori">
        <p className="text-xs text-gray-500 mb-3">Seleziona quanti giocatori partecipano al test</p>
        <div className="grid grid-cols-4 gap-2">
          {([1, 2, 3, 4] as const).map(n => (
            <button
              key={n}
              type="button"
              onClick={() => setPlayerCount(n)}
              className={`py-3 rounded-xl border-2 text-xl font-bold transition-all
                ${state.playerCount === n
                  ? 'bg-brand-600 border-brand-600 text-white'
                  : 'bg-white border-gray-300 text-gray-700 hover:border-brand-400'
                }`}
            >
              {n}
            </button>
          ))}
        </div>
      </Card>

      {/* Module selection, grouped and coloured by family */}
      <Card title="Moduli del test" subtitle="Scegli solo quello che fai oggi. Groundstrokes e solo dritto / solo rovescio non si fanno nella stessa sessione.">
        <div className="flex flex-wrap gap-2 mb-4">
          <button type="button" onClick={() => update({ selectedModules: [...DEFAULT_MODULES] })}
            className="px-3 py-1.5 rounded-full border border-brand-300 bg-brand-50 text-xs font-semibold text-brand-800">
            Protocollo completo (56 serie)
          </button>
          {state.selectedModules.length > 0 && (
            <button type="button" onClick={() => update({ selectedModules: [] })}
              className="px-3 py-1.5 rounded-full border border-gray-300 bg-white text-xs font-semibold text-gray-600">
              Deseleziona tutto
            </button>
          )}
        </div>
        <div className="space-y-4">
          {FAMILY_ORDER.map(fam => {
            const meta = FAMILY_META[fam];
            const mods = MODULE_STEP_ORDER.filter(m => MODULE_FAMILY[m] === fam);
            return (
              <div key={fam}>
                <p className={`flex items-center gap-2 text-xs font-bold mb-1.5 ${meta.ink}`}>
                  <span className={`w-2.5 h-2.5 rounded-full ${meta.dot}`} aria-hidden />
                  {meta.label}
                </p>
                <div className="space-y-2">
                  {mods.map(m => {
                    const selected = state.selectedModules.includes(m);
                    const excludedBy = (EXCLUSIVE_WITH[m] ?? []).find(x => state.selectedModules.includes(x));
                    const options = isOptionModule(m) ? MODULE_OPTIONS[m] : [];
                    const current = isOptionModule(m) ? moduleOption(m, state.strokeDirections[m]).id : '';
                    return (
                      <div key={m} className={`rounded-xl border-2 transition-colors ${selected ? meta.selected : meta.idle}`}>
                        <button
                          type="button"
                          onClick={() => toggleModule(m)}
                          aria-pressed={selected}
                          className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left"
                        >
                          <span className="min-w-0">
                            <span className={`block text-sm font-semibold ${selected ? 'text-white' : 'text-ink'}`}>{MODULE_LABELS[m]}</span>
                            {MODULE_HINT[m] && (
                              <span className={`block text-xs ${selected ? 'text-white/80' : 'text-gray-500'}`}>
                                {!selected && excludedBy ? `Sostituisce ${MODULE_LABELS[excludedBy]}` : MODULE_HINT[m]}
                              </span>
                            )}
                          </span>
                          <span className={`text-xs flex-shrink-0 ${selected ? 'text-white/80' : meta.idleText}`}>{MODULE_SERIES[m]} serie</span>
                        </button>
                        {selected && isOptionModule(m) && (
                          <div className={`px-3 pb-3 grid gap-2 ${options.length > 2 ? 'grid-cols-2' : options.some(o => o.label.length > 16) ? 'grid-cols-1' : 'grid-cols-2'}`}>
                            {options.map(o => {
                              const on = current === o.id;
                              return (
                                <button key={o.id} type="button" onClick={() => setOption(m, o.id)} aria-pressed={on}
                                  className={`py-2 px-2 rounded-lg text-xs font-semibold border ${on ? 'bg-white text-ink border-white' : 'bg-transparent text-white border-white/40 hover:border-white'}`}>
                                  {o.label}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
        {state.selectedModules.length === 0 && (
          <p className="mt-2 text-xs text-red-600">Scegli almeno un modulo per iniziare.</p>
        )}
      </Card>

      {/* Challenge mode toggle */}
      {canChallenge && (
        <Card title="Modalità">
          <p className="text-xs text-gray-500 mb-3">
            {state.playerCount === 2 && 'Con 2 giocatori puoi attivare la sfida 1 vs 1.'}
            {state.playerCount === 3 && 'Con 3 giocatori puoi giocare tutti contro tutti (round-robin).'}
            {state.playerCount === 4 && 'Con 4 giocatori puoi giocare 2 vs 2 o tutti contro tutti.'}
          </p>
          <div className={`grid gap-2 ${state.playerCount === 4 ? 'grid-cols-3' : 'grid-cols-2'}`}>
            <button
              type="button"
              onClick={() => update({ challengeMode: 'none' })}
              className={`py-3 rounded-xl border-2 text-sm font-semibold transition-all
                ${state.challengeMode === 'none'
                  ? 'bg-brand-600 border-brand-600 text-white'
                  : 'bg-white border-gray-300 text-gray-700 hover:border-brand-400'
                }`}
            >
              Normale
            </button>
            {state.playerCount === 2 && (
              <button
                type="button"
                onClick={() => update({ challengeMode: '1v1' })}
                className={`py-3 rounded-xl border-2 text-sm font-semibold transition-all
                  ${state.challengeMode === '1v1'
                    ? 'bg-orange-500 border-orange-500 text-white'
                    : 'bg-white border-gray-300 text-gray-700 hover:border-orange-400'
                  }`}
              >
                🏆 1 vs 1
              </button>
            )}
            {state.playerCount === 3 && (
              <button
                type="button"
                onClick={() => update({ challengeMode: 'ffa' })}
                className={`py-3 rounded-xl border-2 text-sm font-semibold transition-all
                  ${state.challengeMode === 'ffa'
                    ? 'bg-orange-500 border-orange-500 text-white'
                    : 'bg-white border-gray-300 text-gray-700 hover:border-orange-400'
                  }`}
              >
                🔄 Tutti vs Tutti
              </button>
            )}
            {state.playerCount === 4 && (
              <>
                <button
                  type="button"
                  onClick={() => update({ challengeMode: '2v2' })}
                  className={`py-3 rounded-xl border-2 text-sm font-semibold transition-all
                    ${state.challengeMode === '2v2'
                      ? 'bg-orange-500 border-orange-500 text-white'
                      : 'bg-white border-gray-300 text-gray-700 hover:border-orange-400'
                    }`}
                >
                  👥 2 vs 2
                </button>
                <button
                  type="button"
                  onClick={() => update({ challengeMode: 'ffa' })}
                  className={`py-3 rounded-xl border-2 text-sm font-semibold transition-all
                    ${state.challengeMode === 'ffa'
                      ? 'bg-orange-500 border-orange-500 text-white'
                      : 'bg-white border-gray-300 text-gray-700 hover:border-orange-400'
                    }`}
                >
                  🔄 Tutti vs Tutti
                </button>
              </>
            )}
          </div>
        </Card>
      )}

      {/* Per-player inputs */}
      {state.players.map((p, i) => (
        <Card key={i} title={getCardTitle(i)}>
          <div className="space-y-3">

            {/* Profile linked: show badge + delink */}
            {p.profileId ? (
              <div className="flex items-center justify-between bg-brand-50 rounded-xl px-3 py-2.5 border border-brand-200">
                <div>
                  <p className="text-xs text-ok-600 font-semibold mb-0.5">✓ Profilo collegato</p>
                  <p className="text-sm font-bold text-gray-900">{p.name}</p>
                  {p.dateOfBirth && (
                    <p className="text-xs text-gray-500 mt-0.5">{p.dateOfBirth}</p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => unlinkProfile(i)}
                  className="text-gray-400 hover:text-red-500 text-lg leading-none px-2 py-1"
                  title="Scollega profilo"
                >
                  ×
                </button>
              </div>
            ) : (
              /* Registry first (prominent), then a new player with name and surname */
              <div>
                {profiles.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setPickerOpenIdx(pickerOpenIdx === i ? null : i);
                      setPickerSearch('');
                    }}
                    aria-expanded={pickerOpenIdx === i}
                    className={`w-full flex items-center justify-between gap-3 px-4 py-3.5 rounded-xl border-2 text-left transition-colors ${
                      pickerOpenIdx === i ? 'border-brand-600 bg-brand-600 text-white' : 'border-brand-600 bg-brand-50 text-brand-800'}`}
                  >
                    <span className="min-w-0">
                      <span className="block font-bold">Scegli dall'anagrafica</span>
                      <span className={`block text-xs ${pickerOpenIdx === i ? 'text-white/80' : 'text-brand-700'}`}>{profiles.length} giocatori, in ordine alfabetico</span>
                    </span>
                    <span className="text-lg" aria-hidden>{pickerOpenIdx === i ? '▲' : '▼'}</span>
                  </button>
                )}

                {/* Inline profile picker */}
                {pickerOpenIdx === i && (
                  <div className="mt-2 border border-gray-200 rounded-xl overflow-hidden shadow-sm bg-white">
                    <div className="p-2 border-b border-gray-100">
                      <input
                        type="search"
                        value={pickerSearch}
                        onChange={e => setPickerSearch(e.target.value)}
                        placeholder="Cerca per nome, cognome o circolo…"
                        className="w-full text-base px-3 py-2 border border-gray-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-brand-500"
                        autoFocus
                      />
                    </div>
                    <div className="max-h-72 overflow-y-auto overscroll-contain">
                      {filteredProfiles.length === 0 ? (
                        <p className="text-xs text-gray-400 text-center py-4">Nessun profilo trovato</p>
                      ) : (
                        filteredProfiles.map(profile => (
                          <button
                            key={profile.id}
                            type="button"
                            onClick={() => linkProfile(i, profile)}
                            className="w-full text-left px-3 py-3 hover:bg-brand-50 active:bg-brand-100 border-b border-gray-50 last:border-0 transition-colors"
                          >
                            <p className="text-sm font-semibold text-gray-800">
                              {profile.lastName} {profile.firstName}
                              {profile.autoCreated && (
                                <span className="ml-1 text-xs text-amber-500 font-normal">⚠ incompleto</span>
                              )}
                            </p>
                            <p className="text-xs text-gray-400">
                              {profile.dateOfBirth && `${profile.dateOfBirth} · `}
                              {profile.club ?? ''}
                            </p>
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                )}

                <p className="text-xs text-gray-500 mt-4 mb-2">{profiles.length > 0 ? 'Oppure nuovo giocatore:' : 'Nuovo giocatore:'}</p>
                <PlayerNameFields
                  firstName={p.firstName ?? splitName(p.name).firstName}
                  lastName={p.lastName ?? splitName(p.name).lastName}
                  onChange={(f, l) => setNames(i, f, l)}
                />

                {/* Same or similar name already in the registry: link it instead of creating a duplicate */}
                {similarProfiles(p.name, profiles).length > 0 && (
                  <div className="mt-2 rounded-xl border-2 border-amber-300 bg-amber-50 px-3 py-2.5">
                    <p className="text-xs font-semibold text-amber-900">È già in anagrafica? Tocca per collegarlo ed evitare un doppione</p>
                    <div className="flex flex-wrap gap-2 mt-2">
                      {similarProfiles(p.name, profiles).map(sp => (
                        <button key={sp.id} type="button" onClick={() => linkProfile(i, sp)}
                          className="px-3 py-1.5 rounded-lg bg-white border border-amber-300 text-sm font-semibold text-ink">
                          {profileName(sp)}{sp.club ? <span className="text-gray-400 font-normal"> · {sp.club}</span> : null}
                        </button>
                      ))}
                    </div>
                    <p className="text-[11px] text-amber-800 mt-1.5">Se è un'altra persona, continua pure.</p>
                  </div>
                )}
              </div>
            )}

            {/* Category selector */}
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Categoria / Livello</label>
              <div className="grid grid-cols-4 gap-2">
                {CATEGORY_OPTIONS.map(opt => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => updatePlayer(i, { category: opt.value })}
                    className={`py-2 rounded-xl border-2 text-xs font-semibold transition-all
                      ${p.category === opt.value
                        ? 'bg-brand-600 border-brand-600 text-white'
                        : 'bg-white border-gray-300 text-gray-700 hover:border-brand-400'
                      }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <ZonePicker
              category={p.category}
              value={p.zones}
              onChange={z => updatePlayer(i, { zones: z ? { ...z, standard: false } : undefined })}
              defaults={settings.zoneDefaults}
            />

            {/* DOB (only for unlinked players) */}
            {!p.profileId && (
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Data di Nascita</label>
                <input
                  type="date"
                  value={p.dateOfBirth ?? ''}
                  onChange={e => updatePlayer(i, { dateOfBirth: e.target.value || undefined })}
                  className="w-full border border-gray-300 rounded-xl px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
                />
              </div>
            )}

            {/* Note */}
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Nota <span className="text-gray-400 font-normal">(opzionale)</span>
              </label>
              <textarea
                value={p.note ?? ''}
                onChange={e => updatePlayer(i, { note: e.target.value || undefined })}
                placeholder="Es. stato di forma, osservazioni tecniche..."
                rows={2}
                className="w-full border border-gray-300 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500 resize-none"
              />
            </div>
          </div>
        </Card>
      ))}

      {/* Session info */}
      <Card title="Dati Sessione">
        <div className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Coach *</label>
            <input
              type="text"
              value={state.coach}
              onChange={e => update({ coach: e.target.value })}
              placeholder="Es. Luigi Bianchi"
              className="w-full border border-gray-300 rounded-xl px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Data</label>
            <input
              type="date"
              value={state.date}
              onChange={e => update({ date: e.target.value })}
              className="w-full border border-gray-300 rounded-xl px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
            />
          </div>
          <ConditionsPicker value={state.conditions} onChange={conditions => update({ conditions })} />
        </div>
      </Card>

      <Button size="lg" className="w-full" disabled={!canContinue} onClick={onNext}>
        {state.challengeMode === 'ffa'
          ? '🔄 Inizia Tutti vs Tutti →'
          : state.challengeMode !== 'none'
            ? `🏆 Inizia Sfida ${state.challengeMode.toUpperCase()} →`
            : 'Inizia Test →'}
      </Button>
    </div>
  );
};
