// What the sphere opens (entries 82, 84, 119 and 129): the settings, beside the column, with a menu of modules on the
// left, Central | Perfil | Modos | Conexiones, as in the mockups pista-v2.html and pista-v3.html (.settings / .s-nav).
// They stay in the invisible overlay: the window widens while they are open and goes back to its width when they close.
import { useEffect, useMemo, useState } from 'react';
import type { KeyName, MeetingSummary, OverlayState, SettingsModule } from '../../shared/ipc';
import { Central } from './Central';
import { Conexiones } from './Conexiones';
import { Modos } from './Modos';
import { Perfil } from './Perfil';
import { api } from './ui';

export interface SettingsTarget {
  meetingId?: number;
  key?: KeyName;
  /** Changes on every request, so asking twice for the same thing still works. */
  n: number;
}

export function Settings(props: {
  state: OverlayState;
  module: SettingsModule;
  setModule: (m: SettingsModule) => void;
  close: () => void;
  /** «Conectar» from the Central: Conexiones › Claude. */
  connectClaude: () => void;
  now: number;
  tick: number;
  /** Goes up when the profile changed (a summary arrived): Perfil reads again. */
  profileTick: number;
  target: SettingsTarget | null;
  height: number;
}) {
  const { module } = props;
  // The list is read here: the menu shows how many meetings there are, whatever module is open.
  const [list, setList] = useState<MeetingSummary[] | null>(null);
  useEffect(() => {
    let stale = false;
    void api.central.list().then((l) => !stale && setList(l));
    return () => void (stale = true);
  }, [props.tick]);
  // One object per request (not per render): Central and Conexiones act on it once.
  const t = props.target;
  const openMeeting = useMemo(() => (t?.meetingId !== undefined ? { meetingId: t.meetingId, n: t.n } : null), [t]);
  const editKey = useMemo(() => (t?.key ? { key: t.key, n: t.n } : null), [t]);
  // «Perfil › Marca» from the sheet of the Central (Phase 10b): Perfil opens on that tab.
  const [brandAsked, setBrandAsked] = useState(0);
  return (
    <aside className="settings glass" aria-label="Ajustes" style={{ height: props.height }}>
      <nav className="s-nav" role="tablist" aria-label="Módulos de los ajustes" aria-orientation="vertical">
        <div className="s-brand">
          <span className="sphere" />
          Pista
        </div>
        {(
          [
            ['central', 'Central'],
            ['perfil', 'Perfil'],
            ['modos', 'Modos'],
            ['conexiones', 'Conexiones'],
          ] as const
        ).map(([id, name]) => (
          <button key={id} className="s-tab" role="tab" data-module={id} aria-selected={module === id} onClick={() => props.setModule(id)}>
            {name}
            {id === 'central' && list && <span className="count">{list.length}</span>}
          </button>
        ))}
        <span className="grow" />
        <button className="s-close" onClick={props.close}>
          Cerrar <kbd>Esc</kbd>
        </button>
      </nav>
      <div className="s-body">
        {module === 'central' ? (
          <Central
            list={list}
            now={props.now}
            tick={props.tick}
            target={openMeeting}
            liveId={props.state.meeting?.id ?? null}
            connectClaude={props.connectClaude}
            profileTick={props.profileTick}
            openBrand={() => (setBrandAsked((n) => n + 1), props.setModule('perfil'))}
          />
        ) : module === 'perfil' ? (
          <Perfil tick={props.profileTick} connectClaude={props.connectClaude} brandAsked={brandAsked} />
        ) : module === 'modos' ? (
          <Modos />
        ) : (
          <Conexiones state={props.state} editFirst={editKey} />
        )}
      </div>
    </aside>
  );
}
